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
# Appended to the CLI's system prompt via CODER176_SYSTEM_NOTE (see
# agent/cli/lib/agent.mjs). Modeled on the pi-opus sample's NOTE / TIME_NOTE.
NOTE = (
    "You are working on an engineering task. Your tools act on the task's Linux"
    " container, whose working directory is {workdir}; it has no internet"
    " access. Read the whole instruction and the files it points to, put every"
    " deliverable exactly where and in the format the instruction asks, and"
    " check what you wrote. When you are done, reply with a short summary of"
    " what you delivered and where."
)
TIME_NOTE = (
    " You have about {minutes} minutes in all; leave time to finish the"
    " deliverables."
)


def note(session: taskbridge.Session) -> str:
  """Returns the engineering-task note appended to the coder176 system prompt."""
  left = session.time_left()
  text = NOTE.format(workdir=session.workdir)
  if left is None:
    return text
  return text + TIME_NOTE.format(minutes=int(left // 60))


async def solve(session: taskbridge.Session) -> str:
  """Runs one headless coder176 session on a task and returns its final answer.

  Creates an isolated scratch home, starts the local Relay, and runs the vendored
  CLI with --yolo --json. The CLI's single-line result JSON supplies token usage
  and the final answer; stderr lines stream to the task log via run_process.

  Args:
    session: Active task session.

  Returns:
    The final message produced by the agent.

  Raises:
    RuntimeError: If the CLI exits non-zero without producing an answer.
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
      # CLI hard timeout: remaining minutes minus a 2-minute reserve, so the CLI
      # exits with its JSON before run_process's stop_before_sec cutoff.
      left = session.time_left()
      minutes = max(1, int((left - 120) // 60)) if left is not None else 30
      argv = [
          NODE,
          str(CLI),
          "-p",
          session.instruction,
          "--yolo",
          "--json",
          "--timeout",
          str(minutes),
          "--cwd",
          str(work),
      ]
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
          log_prefix="coder176: ",
      )
  result = captured.get("result")
  answer = ""
  status = ""
  tool_calls = 0
  output_tokens = 0
  if isinstance(result, dict):
    status = str(result.get("status") or "")
    tool_calls = int(result.get("toolCalls") or 0)
    tokens = result.get("tokens") or {}
    output_tokens = int(tokens.get("output", 0) or 0)
    await session.usage(
        os.environ["MODEL_NAME"],
        input_tokens=tokens.get("input", 0),
        output_tokens=tokens.get("output", 0),
        cache_read_tokens=tokens.get("cached", 0),
    )
    answer = str(result.get("answer") or "").strip()
    if answer:
      session.final_message = answer
    if result.get("error"):
      await session.log(f"coder176: {result['error']}"[:2000])
  # M2：超时（exit=4 / status=timeout）—— 只要有任何模型输出（部分摘要或工具活动），
  # 就以 done + 累计 usage + 最佳部分摘要收尾；仅当模型零输出（无任何 assistant 回复 /
  # 工具活动，eval 规则视为 not-started 可重跑）才抛 RuntimeError 发 error 帧。
  timed_out = status == "timeout" or done.code == 4
  # D4：started 纳入 output_tokens>0 —— 对齐 eval 的 output_tokens 规则（reasoning-only
  # 边缘：模型仅产 reasoning_content、无 content/tool_calls 但 output_tokens>0 时按已启动）。
  started = bool(answer) or tool_calls > 0 or output_tokens > 0
  if timed_out:
    if started:
      return (
          answer
          or session.final_message
          or "(coder176 timed out; partial work is in the task container)"
      )
    raise RuntimeError(
        f"coder176 timed out with zero model output (not started):"
        f" {done.stderr[-2000:]}"
    )
  if done.code != 0 and not answer:
    raise RuntimeError(
        f"coder176 exited with {done.code} without an answer:"
        f" {done.stderr[-2000:]}"
    )
  return answer or session.final_message or "(coder176 stopped without a final message)"
