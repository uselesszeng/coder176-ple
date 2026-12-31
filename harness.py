"""coder176 harness for the PLE serve protocol.

Runs one headless coder176 CLI session per task. The CLI runs in the serve
container while the task's files live in the task container: the vendored core's
relay mode (agent/cli/lib/relay.mjs, enabled by TASK_RELAY_URL) routes
file_read / file_write / file_edit / grep / glob / run_command through
taskbridge.Relay, so every tool acts on the task container at TASK_WORKDIR.

The model endpoint is injected by the evaluator (MODEL_BASE_URL / MODEL_API_KEY /
MODEL_NAME) and mapped to the coder176 core's env provider (CODER176_BASE_URL /
CODER176_API_KEY / CODER176_MODEL); no config file or stored credential is used.
CODER176_HOME isolates config/session/log files into a per-task scratch directory.
"""

from __future__ import annotations

import json
import os
import pathlib
import tempfile

import taskbridge

HERE = pathlib.Path(__file__).resolve().parent
CLI = HERE / "agent" / "cli" / "coder176.mjs"
# Node 22 ships with the builder image (/opt/harness/node/bin on PATH).
NODE = os.environ.get("CODER176_NODE_BIN") or "node"
# Stop the CLI this long before the deadline (less on short tasks) so its final
# JSON arrives before the evaluator cancels.
STOP_BEFORE_SEC = 90
# ---- verify-before-done gate (round 6) ----
# Only run a verification pass when at least this much time remains, so the pass
# has a meaningful budget to re-check deliverables / re-run validators / fix gaps.
VERIFY_MIN_SEC = 1200
# At most this many verification passes after the initial round (total = 1 + N).
MAX_VERIFY_ROUNDS = 1
# Reserve this many seconds off the remaining budget for the verification round's
# own --timeout, so it emits its final JSON before run_process's stop_before_sec.
VERIFY_RESERVE_SEC = 180
# Appended to the CLI's system prompt via CODER176_SYSTEM_NOTE (see
# agent/cli/lib/agent.mjs). Engineering workflow note (round 6 upgrade).
NOTE = (
    "You are working on an engineering task. Your tools act on the task's Linux"
    " container, whose working directory is {workdir}; it has no internet access.\n"
    "Workflow:\n"
    "- First inventory ALL input files (list the directory and read the files the"
    " instruction points to) before making any change.\n"
    "- Check units and conversions explicitly; state the units of every quantity.\n"
    "- When the task references a code/standard, cite the provision by clause number.\n"
    "- Put every deliverable exactly at the path, in the format and with the naming"
    " the instruction asks.\n"
    "- Recompute each quantitative conclusion once more against the inputs before"
    " finalizing.\n"
    "- Actually RUN any validator the instruction names (e.g. ifcopenshell with"
    " express_rules=True, a headless script within its stated time limit such as"
    " 300s); do not merely assert that it passes.\n"
    "- Do not stop early: while budget remains, finish the work and self-check before"
    " summarizing.\n"
    "- For drawing/image inputs (PNG etc.), read them with file_read — the vision"
    " channel shows them to you.\n"
    "When you are done, reply with a short summary of what you delivered and where."
)
TIME_NOTE = (
    " You have about {minutes} minutes in all; leave time to finish the"
    " deliverables."
)
# Verification-pass prompt (round 6): an engineering self-check checklist run via
# --resume so the model still has the original instruction and its work in context.
VERIFY_PROMPT = (
    "Verification pass before finishing. Do NOT stop early — use the remaining time"
    " to self-check and fix.\n"
    "1) Re-list EVERY deliverable the original instruction requires (exact path,"
    " format, naming). For each, list the directory / read the file back to confirm"
    " it exists at the exact required path and in the required format.\n"
    "2) Recompute the key quantitative results from the inputs and compare against"
    " what you delivered; fix any mismatch.\n"
    "3) Actually RUN any validator the instruction names (e.g. ifcopenshell with"
    " express_rules=True, a headless script under its time limit such as 300s, unit"
    " checks). Do not just claim it passes.\n"
    "4) If anything is missing, wrong, or fails validation, fix it now and re-verify.\n"
    "5) When everything checks out, reply with the final summary of what you"
    " delivered and where."
)
VERIFY_TIME_NOTE = " You have about {minutes} minutes left for this verification pass."


def note(session: taskbridge.Session) -> str:
  """Returns the engineering-task note appended to the coder176 system prompt."""
  left = session.time_left()
  text = NOTE.format(workdir=session.workdir)
  if left is None:
    return text
  return text + TIME_NOTE.format(minutes=int(left // 60))


def _parse_result(result):
  """Extracts (answer, status, toolCalls, outputTokens, sessionId) from a CLI result."""
  if not isinstance(result, dict):
    return "", "", 0, 0, ""
  tokens = result.get("tokens") or {}
  return (
      str(result.get("answer") or "").strip(),
      str(result.get("status") or ""),
      int(result.get("toolCalls") or 0),
      int(tokens.get("output", 0) or 0),
      str(result.get("sessionId") or ""),
  )


async def _report_usage(session: taskbridge.Session, result) -> None:
  """Reports one round's token usage (each round is reported, so they accumulate)."""
  if not isinstance(result, dict):
    return
  tokens = result.get("tokens") or {}
  await session.usage(
      os.environ["MODEL_NAME"],
      input_tokens=tokens.get("input", 0),
      output_tokens=tokens.get("output", 0),
      cache_read_tokens=tokens.get("cached", 0),
  )


async def _run_round(session, env, work, prompt, resume, minutes, log_prefix):
  """Runs one headless CLI round; returns (result_dict_or_None, Finished).

  `resume` (a sessionId) switches the CLI to --resume so the round continues the
  same session. Both rounds must share CODER176_HOME (session JSONL lives under
  <CODER176_HOME>/sessions), which the caller guarantees by reusing `env`.
  """
  argv = [NODE, str(CLI)]
  if resume:
    argv += ["--resume", resume]
  argv += ["-p", prompt, "--yolo", "--json", "--timeout", str(minutes), "--cwd", str(work)]
  captured: dict = {}

  async def on_line(line: bytes) -> None:
    # The CLI prints exactly one result JSON line on stdout at the end.
    try:
      obj = json.loads(line)
    except ValueError:
      return
    if isinstance(obj, dict) and "status" in obj and "sessionId" in obj:
      captured["result"] = obj

  done = await taskbridge.run_process(
      argv,
      session,
      env=env,
      cwd=str(work),
      on_line=on_line,
      stop_before_sec=STOP_BEFORE_SEC,
      log_prefix=log_prefix,
  )
  return captured.get("result"), done


async def solve(session: taskbridge.Session) -> str:
  """Runs the coder176 CLI on a task, then a verify-before-done pass, and returns
  the final message.

  Creates an isolated scratch home, starts the local Relay, and runs the vendored
  CLI with --yolo --json. If the first round produced output and enough budget
  remains (VERIFY_MIN_SEC), a second --resume round runs an engineering self-check
  (VERIFY_PROMPT); its usage is added and its answer preferred. Both rounds share
  the same scratch/CODER176_HOME so --resume finds the session JSONL.

  Args:
    session: Active task session.

  Returns:
    The final message produced by the agent.

  Raises:
    RuntimeError: If the first round exits with zero model output (not started).
  """
  with tempfile.TemporaryDirectory(
      prefix="coder176-",
      dir=os.environ.get("HOME") or None,
      ignore_cleanup_errors=True,
  ) as scratch:
    home = pathlib.Path(scratch) / "home"  # CODER176_HOME: config/session/logs
    work = pathlib.Path(scratch) / "work"  # CLI cwd (local scratch; tools act remotely)
    home.mkdir()
    work.mkdir()
    async with taskbridge.Relay(session) as relay:
      env = relay.env()
      env.update(
          CODER176_BASE_URL=os.environ["MODEL_BASE_URL"],
          CODER176_API_KEY=os.environ["MODEL_API_KEY"],
          CODER176_MODEL=os.environ["MODEL_NAME"],
          CODER176_HOME=str(home),
          TASK_WORKDIR=session.workdir,
          CODER176_SYSTEM_NOTE=note(session),
          NODE_NO_WARNINGS="1",
      )
      # ---- Round 1: the task itself ----
      # CLI hard timeout: remaining minutes minus a 2-minute reserve, so the CLI
      # exits with its JSON before run_process's stop_before_sec cutoff.
      left = session.time_left()
      minutes = max(1, int((left - 120) // 60)) if left is not None else 30
      result, done = await _run_round(
          session, env, work, session.instruction, None, minutes, "coder176: ")
      answer, status, tool_calls, output_tokens, session_id = _parse_result(result)
      await _report_usage(session, result)
      if answer:
        session.final_message = answer
      if isinstance(result, dict) and result.get("error"):
        await session.log(f"coder176: {result['error']}"[:2000])
      # M2：超时（exit=4 / status=timeout）—— 只要有任何模型输出（部分摘要或工具活动），
      # 就以 done + 累计 usage + 最佳部分摘要收尾；仅当模型零输出（无任何 assistant 回复 /
      # 工具活动，eval 规则视为 not-started 可重跑）才抛 RuntimeError 发 error 帧。
      timed_out = status == "timeout" or done.code == 4
      # D4：started 纳入 output_tokens>0 —— 对齐 eval 的 output_tokens 规则（reasoning-only
      # 边缘：模型仅产 reasoning_content、无 content/tool_calls 但 output_tokens>0 时按已启动）。
      started = bool(answer) or tool_calls > 0 or output_tokens > 0
      if timed_out and not started:
        raise RuntimeError(
            f"coder176 timed out with zero model output (not started):"
            f" {done.stderr[-2000:]}"
        )
      if done.code != 0 and not answer and not timed_out:
        raise RuntimeError(
            f"coder176 exited with {done.code} without an answer:"
            f" {done.stderr[-2000:]}"
        )
      final_answer = (
          answer or session.final_message
          or "(coder176 stopped without a final message)"
      )

      # ---- Verify-before-done gate (round 6) ----
      # Run a --resume self-check pass only when the first round produced output and
      # enough budget remains. A failed/zero-output verify pass never turns the task
      # into an error: we keep the first round's answer and finish with done.
      cur_status, cur_started, cur_timed_out, cur_sid = (
          status, started, timed_out, session_id)
      verify_rounds = 0
      while (
          verify_rounds < MAX_VERIFY_ROUNDS
          and cur_sid
          and (cur_status == "success" or (cur_timed_out and cur_started))
      ):
        left = session.time_left()
        # Grace re-check right before launching: skip if the budget no longer covers
        # a meaningful verification pass (also leaves stop_before_sec headroom).
        if left is None or left <= VERIFY_MIN_SEC:
          break
        vminutes = max(1, int((left - VERIFY_RESERVE_SEC) // 60))
        vprompt = VERIFY_PROMPT + VERIFY_TIME_NOTE.format(minutes=int(left // 60))
        await session.log(
            f"coder176: verification pass (resume {cur_sid}, ~{vminutes} min budget)")
        result2, done2 = await _run_round(
            session, env, work, vprompt, cur_sid, vminutes, "coder176-verify: ")
        verify_rounds += 1
        answer2, status2, tc2, ot2, sid2 = _parse_result(result2)
        await _report_usage(session, result2)  # accumulate on top of round 1
        if isinstance(result2, dict) and result2.get("error"):
          await session.log(f"coder176-verify: {result2['error']}"[:2000])
        started2 = bool(answer2) or tc2 > 0 or ot2 > 0
        timed_out2 = status2 == "timeout" or done2.code == 4
        # Prefer the verify pass's answer when non-empty; a timed-out verify pass
        # contributes its partial summary the same way. Zero-output verify keeps the
        # first round's answer (done, not error).
        if answer2:
          final_answer = answer2
          session.final_message = answer2
        if not started2:
          break
        cur_status, cur_started, cur_timed_out = status2, started2, timed_out2
        cur_sid = sid2 or cur_sid
      return final_answer
