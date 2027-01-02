# Copyright 2026 Google LLC
#
# Licensed under the Apache License, Version 2.0 (the "License");
# you may not use this file except in compliance with the License.
# You may obtain a copy of the License at
#
#     http://www.apache.org/licenses/LICENSE-2.0
#
# Unless required by applicable law or agreed to in writing, software
# distributed under the License is distributed on an "AS IS" BASIS,
# WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
# See the License for the specific language governing permissions and
# limitations under the License.

"""Pi coding agent harness (`@earendil-works/pi-coding-agent`) + guard layer.

Base: the official pi-opus sample adapter. Pi runs in the serve container while the
task's files live in the task container; `task-tools.ts` routes Pi's read/write/edit/
bash tools through `taskbridge.Relay`, and the task's MCP servers are proxied through
the same relay. Pi's own agent loop handles model calls, tool execution, retries and
context compaction.

RED LINE (docs/artifacts.md L96-99): this harness MUST NOT read its own artifacts/ at
build or run time (from disk, git history, or the network) — that breaks competition
rules. Dev grader sources are for offline diagnosis only and are never copied in here.

Guard layer on top of the sample (keeps Relay / event stream / usage reporting):
  * engineering system note (feasibility gate, governing/as-built sources, verification
    example, register audit, definite conclusions + disclosure discipline, early complete
    first version, ...) appended via --append-system-prompt;
  * verify-before-done with a FRESH-context verifier (plan-verify style): each verify
    pass is a NEW Pi session (no --resume, so round-1 assumptions cannot bias it) fed the
    original instruction + the deliverable path list + VERIFY_PROMPT, and independently
    re-reads the deliverables and source files;
  * round-1 budget = total_budget - 45min (fixed reserve) when limits are given, else
    time_left - tail, else a 1 h ceiling; NO default-budget fallback (D4). A first round
    with no real answer (gateway 429/500/400, error-only turn) is retried fresh up to
    ROUND1_RETRY_MAX times while budget remains — only truly zero output raises (error frame);
  * verify1<=30min, verify2<=15min (FIXED ceilings, no remaining-fraction outer loop, D4);
    when time_left is None, verify/force-write are skipped (done with the round-1 answer);
    tail margin 180s; ple_check's 120s exec skipped when < 150s remains; httpIdleTimeoutMs 15min;
  * final message = the LONGEST non-empty answer across passes (a terse verify diff must
    not overwrite a complete conclusion); a cancel returns the best answer so far (done);
  * deliverable guard: parse Pi write/edit tool calls AND diff the container workdir for
    new files (bash/python-written deliverables) AND run the container-side ple_check.py
    (five deterministic surface checks); if no deliverable is present and budget remains,
    run a force-write pass;
  * empty-turn nudge (Pi 1.1.0 has no native one): bounded continue prompts;
  * soft step budget via the note + per-round timing caps (Pi 1.1.0 has no maxTurns).

Pi 1.1.0 source facts (read-only verified, see report): models.json `input:["text",
"image"]` declares modality; the anthropic provider sends thinking={type:enabled,
budget_tokens:...} when reasoning is on; Pi does NOT retry HTTP 400 (shouldRetry =
408/409/429/>=500); custom tools register via pi.registerTool(createXToolDefinition(...))
with toolName read/write/edit/bash. Session resume: run WITHOUT --no-session and with
--session-dir; the first JSON event is a `session` header carrying the session UUID;
--session <id> continues it, while omitting --session starts a FRESH session (used by the
verifier). --continue (most recent for the cwd) also works but --session <id> is explicit.
"""

from __future__ import annotations

import asyncio
import contextlib
import json
import os
import pathlib
import shlex
import shutil
import subprocess
import tempfile
from typing import Any

import taskbridge

HERE = pathlib.Path(__file__).resolve().parent
# npm ci, from package-lock.json
PI = shutil.which("pi") or str(HERE / "node_modules" / ".bin" / "pi")
# pi's --thinking level: off, minimal, low, medium, high, xhigh or max. Default "off":
# Opus 5.5 rejects budget_tokens/temperature/top_p/forced tool_choice with 400; sending no
# thinking level lets the gateway apply the model's default (max for Claude), so reasoning
# strength is not lost. PLE_THINKING overrides for local calibration.
THINKING = os.environ.get("PLE_THINKING", "off")
# stop pi this long before the deadline so its answer arrives. 180 s tail margin (was 90)
# leaves room for the final summary frame + a slow last model call on a long task.
STOP_BEFORE_SEC = 180
CATALOG_TIMEOUT_SEC = 30
# Pi settings: retry failed requests up to 8 times with exponential backoff from 2 s to
# 60 s (~4 minutes total), and `streaming` cache warming to keep Claude's prompt cache warm.
# httpIdleTimeoutMs is 15 min (was 1 h): a stream silent that long is stuck, not thinking —
# fail it so Pi's retry/backoff can recover instead of burning the whole task budget.
SETTINGS = {
    "defaultProjectTrust": "never",
    "quietStartup": True,
    "cacheWarming": "streaming",
    "retry": {"maxRetries": 8, "baseDelayMs": 2000, "maxAgentDelayMs": 60000},
    "httpIdleTimeoutMs": 900_000,
}
# Request features the Google Cloud route for Claude refuses; pi leaves them out.
COMPAT = {
    "supportsStrictTools": False,
    "supportsMidConvoEffort": False,
    "supportsMidConvoSystemMessages": False,
    "supportsMidConvoToolChanges": False,
}
# A model pi's catalog does not know gets these limits. `reasoning: true` is REQUIRED for
# --thinking to actually send thinking blocks: the anthropic provider gates them on
# `model.reasoning` (verified in pi 1.1.0 source: `else if(model.reasoning) if(options.
# thinkingEnabled){params.thinking={type:"enabled",budget_tokens:...}}`); without it
# --thinking is clamped to off and the request carries thinking=null (empirically observed).
# `input:["text","image"]` enables the read tool's native vision (the note relies on it).
# With no thinkingLevelMap, level "high" stays available ("max" would be clamped away), so
# the conservative THINKING="high" default works for a non-catalog model. The thinking
# budget is clamped to maxTokens-1024 (high=16384 -> 15360 < 16384), so maxTokens=16384 fits.
UNKNOWN_MODEL = {
    "input": ["text", "image"],
    "reasoning": True,
    "contextWindow": 128000,
    "maxTokens": 16384,
}

# ---- guard-layer budget constants ----
# D4 (owner final): NO budget fallback and NO remaining-fraction outer loop. When the task
# sends no limits, total_budget stays None and round 1 falls back to time_left (or a 1 h
# ceiling); when time_left is None, verify/force-write are skipped and the task finishes
# `done` with the round-1 answer. Verify rounds use FIXED ceilings, not a fraction of the
# time remaining.
ROUND1_RESERVE_SEC = 2700     # round 1 reserve: total_budget - 45 min (fixed, as the sample)
VERIFY_MIN_SEC = 480          # only verify / force-write when > this much remains
MAX_VERIFY_ROUNDS = 2         # verify1 full review + verify2 re-check changes
VERIFY1_CAP_SEC = 1800        # verify1 fixed ceiling 30 min
VERIFY2_CAP_SEC = 900         # verify2 fixed ceiling 15 min
FORCE_WRITE_MAX = 1           # deliverable guard: at most one force-write pass
FORCE_WRITE_MIN_SEC = 480     # force-write only when > this much remains
EMPTY_NUDGE_MAX = 2           # empty/placeholder continue prompts (Pi has none native)
NUDGE_CAP_SEC = 1200          # per nudge pass cap
ROUND1_RETRY_MAX = 3          # fresh retries of round 1 when it yields no answer (429/500/400)
SOFT_STEP_CAP = 250           # advisory step budget (note + timing caps enforce)
MIN_PASS_SEC = 60             # skip a follow-up pass when less than this remains
PLE_CHECK_MIN_SEC = 150       # skip ple_check's 120 s exec when < this much time remains
# Domain-enhancement gate: ple_check checks 3/4 (parseable / named validators) and any domain
# helper stay OFF until Gate C (01-02 06:00 switch-group not worse than -0.03) passes.
PLE_DOMAIN_LAYER = os.environ.get("PLE_DOMAIN_LAYER", "0") == "1"

# Engineering system note. Base: panel strategist §5; overlaid with analyst Top-8 and the
# disclosure discipline (MiniMax rubric-weight evidence: "state what the records do NOT
# establish / need new testing / is not applicable" is 27% of les-mesh, 43.5% of
# fill-compaction; the judge reads final_message). General methodology, no per-task answers.
NOTE = (
    "You are working on an engineering task. Your tools act on the task's Linux"
    " container, whose working directory is {workdir}; it has no internet access.\n"
    "Workflow:\n"
    "- First inventory ALL input files and read the whole instruction. List every"
    " deliverable (exact path, format, naming, size/count caps) and every question the"
    " instruction asks; keep this list in a NOTES.md file you update as you go.\n"
    "- Establish which documents govern: current vs superseded revisions, order of"
    " precedence, and model-vs-drawing conflicts. Prefer the current as-built record"
    " (e.g. the federated model / scan) over superseded drawings, and this project's"
    " documents over another building's study used as a decoy. Resolve conflicts the way"
    " the documents themselves direct, and record the resolution in your design basis.\n"
    "- Probe the environment before building any pipeline (python3 -c 'import ...',"
    " which pdftotext/libreoffice). Use only libraries that are actually installed.\n"
    "- FEASIBILITY IS A HARD GATE when the task scores cost/objective: a single hard"
    " constraint missed in ANY load case/scenario can zero the entire objective credit."
    " Before finalizing, enumerate ALL load cases/scenarios and ALL hard requirements"
    " (capacity, geometry/set-out, drift, overturning, stability, code limits, agreement"
    " with re-analysis) and verify the design satisfies EVERY hard constraint in EVERY"
    " scenario. Secure feasibility first, then optimize cost.\n"
    "- If the corpus publishes a verification example / worked example / benchmark, run"
    " your implementation on it and align with the published result BEFORE trusting your"
    " analysis; a deviation means your implementation has a bug. Re-derive every reported"
    " quantity from the design YOU submitted and confirm agreement.\n"
    "- Compute with code, not by hand: run python via bash for every quantitative result,"
    " save the calculation scripts, and state the units of every quantity. Watch unit and"
    " convention traps (mm vs m, kV vs V, psf vs kPa, ft vs m, elevation datums, coordinate"
    " origins, compass vs math angles).\n"
    "- For drawing/image inputs (PNG etc.), read them with the read tool — it shows them"
    " to you as images. Read each image ONCE, in plan -> section -> schedule order, and"
    " immediately transcribe every dimension, elevation and note into a notes file; never"
    " re-read an image, and never build an OCR pipeline when the read tool shows images."
    " If you must OCR, cross-check counts against schedules/legends and confirm totals.\n"
    "- Independently re-check every delivered or reported number against the source"
    " documents: confirm which grid/case/revision it belongs to and re-evaluate the stated"
    " formula exactly. Do not adopt a delivered value just because it is on file.\n"
    "- When the task references a code/standard, cite the provision by clause number. If a"
    " constraint register is required, register EVERY governing (especially hard)"
    " requirement you engineered to, one requirement per row, with the exact document,"
    " clause and value; a satisfied-but-unregistered requirement earns no credit, and"
    " citing a superseded document counts against you.\n"
    "- Write a first COMPLETE version of every deliverable early (within the first third"
    " of your budget), even if imperfect, then iterate on it in place: the last version on"
    " disk is what gets graded. NEVER leave a stub/placeholder as a deliverable; no file"
    " scores 0, an early incomplete version earns partial credit.\n"
    "- Put every deliverable exactly at the path, in the format and with the naming the"
    " instruction asks. Mind format contracts: zip files flat at the archive root (regular"
    " files, not symlinks/dirs); xlsx sheet names/headers exact and cells written as stored"
    " VALUES, not formulas; DXF schedules as TEXT/MTEXT entities on the required layers;"
    " docx with every required block (letterhead, stamp, date, units, decimal places)."
    " Re-open each file after writing it to confirm it parses.\n"
    "- Actually RUN any validator the instruction names (e.g. ifcopenshell with"
    " express_rules=True, a headless script within its stated time limit such as 300s); do"
    " not merely assert that it passes. A single bash call may run up to 600 s; use a"
    " generous timeout for long validations.\n"
    "- Answer EVERY question the instruction asks with a definite, evidence-backed"
    " conclusion. For each conclusion state its evidence source and whether it is"
    " established. Explicitly DISCLOSE anything the records do not establish, anything"
    " that needs new measurement/testing, and anything not applicable — do not hide these"
    " behind hedges or defer a decidable question to a reviewer. Distinguish what is"
    " settled/decidable from what cannot be determined from the files (say so plainly, do"
    " not invent missing inputs) from what genuinely needs escalation; identify which"
    " criterion actually governs. State what closes and what stays open.\n"
    "- If a task MCP server is unreachable, fall back to the on-disk files in the task"
    " container (they are the source of truth) rather than stalling.\n"
    "- Keep context lean: prefer targeted reads/greps over whole-file dumps, cap command"
    " output (head/tail), and persist extracted data to disk so it survives compaction."
    " Work efficiently within a bounded step budget (~{steps} tool calls); do not stop"
    " early while budget remains, but do not spin on unproductive micro-edits.\n"
    "- LANGUAGE: write EVERY deliverable, notes file, and your final summary in English"
    " (the instruction's language), using the instruction's terminology, units and clause"
    " citations. The rubric judge and the automated checks read English artifacts; a"
    " non-English deliverable or summary risks losing credit even when technically correct.\n"
    "When you are done, reply with a summary that restates each deliverable's path AND the"
    " key conclusions and numbers AND a disclosure section (what is not established / needs"
    " new testing / is not applicable). Your final message is reviewed too."
)
TIME_NOTE = (
    " You have about {minutes} minutes in all; leave time to finish the deliverables."
)
# Verification pass (7 steps): contract read-back -> source provenance -> per-question
# verdicts + disclosure -> hard/register audit -> run validators twice (determinism) ->
# fix-and-reverify inner loop -> upgrade the final message. Run as a FRESH session.
VERIFY_PROMPT = (
    "Independent verification pass before finishing. You are a fresh reviewer: re-read the"
    " deliverables and the source files yourself; do not assume the prior work is correct."
    " Do NOT stop early — use the remaining time to self-check and fix, in this order.\n"
    "1) CONTRACT: re-list EVERY deliverable the original instruction requires (exact path,"
    " format, naming, caps). List the directory / unzip -l / read each file back with its"
    " library (openpyxl, python-docx, ezdxf, ifcopenshell) to confirm it exists, is"
    " readable, has substantive content (NOT a stub/placeholder), and matches the contract:"
    " sheet names, header rows, stored values not formulas, DXF TEXT/layers, zip root"
    " layout (regular files, no enclosing folder, no symlinks), docx"
    " blocks/dates/units/decimals. If libreoffice is installed, render docx to PDF and"
    " check nothing overflows or is missing.\n"
    "2) SOURCES: re-open the governing source documents (current as-built over superseded,"
    " this project over decoy studies) and re-check every key number's provenance — which"
    " grid/case/revision/convention it belongs to — and re-evaluate the stated formulas"
    " exactly with python. If the corpus gives a verification example, run your"
    " implementation on it and align with the published result. Fix any misattribution or"
    " arithmetic error.\n"
    "3) QUESTIONS: walk through EVERY question the instruction asks and confirm the"
    " deliverables answer it with a definite, evidence-backed conclusion. For each, state"
    " the evidence source and whether it is established. Replace hedges/conditionals with"
    " settled verdicts; explicitly disclose what the records do not establish, what needs"
    " new measurement/testing, and what is not applicable (do not hide these). Remove any"
    " deferral to a reviewer the documents do not actually require.\n"
    "4) FEASIBILITY / HARD REQUIREMENTS / REGISTER: feasibility is a hard gate — enumerate"
    " ALL load cases/scenarios and ALL hard requirements and verify the design satisfies"
    " every hard constraint in every scenario (a single hard miss can zero the objective"
    " credit); secure feasibility before cost. If a constraint register is required, audit"
    " it row by row — every governing (especially hard) requirement both satisfied and"
    " registered, one requirement per row, exact clause and value, no superseded citations."
    " Re-run the engineering checks behind the hard requirements with python.\n"
    "5) VALIDATORS: actually RUN any validator the instruction names (ifcopenshell"
    " express_rules=True, headless script under its time limit, unit checks); record exit"
    " codes. For scripts, run twice to confirm determinism.\n"
    "6) FIX LOOP: fix everything found, then re-run steps 1-5 on the changed files until"
    " they pass. Persist fixes to disk; the last version on disk is graded.\n"
    "7) FINAL MESSAGE: reply in English with a summary restating each deliverable's path, the key"
    " conclusions and numbers, AND a disclosure section (not established / needs new"
    " testing / not applicable) — the final message itself is reviewed."
)
VERIFY2_PROMPT = (
    "Second independent verification pass: re-check the deliverables as they stand now."
    " Re-open each deliverable, confirm it is correct and matches the instruction's"
    " contract (path/format/naming, substantive content), re-run the affected validators"
    " and the engineering checks behind any hard requirement, and confirm every question"
    " has a definite evidence-backed conclusion with a disclosure of what is not"
    " established / needs new testing / is not applicable. Then reply with the final"
    " summary restating each deliverable's path, the key conclusions and numbers, and the"
    " disclosure section."
)
FORCE_WRITE_PROMPT = (
    "No deliverable file was written yet. Write the complete deliverable now at the exact"
    " path(s) the instruction requires, with substantive content (not a stub or"
    " placeholder), in the required format. Then verify it exists and is readable, and"
    " reply with a summary restating the deliverable path(s), the key conclusions and"
    " numbers, and any disclosure (not established / needs new testing / not applicable)."
)
NUDGE_PROMPT = (
    "You stopped without delivering. Continue the task: write the complete deliverable"
    " files now at the exact paths the instruction requires, then reply with a summary of"
    " what you delivered, the key conclusions and numbers, and any disclosure."
)
VERIFY_TIME_NOTE = " You have about {minutes} minutes left for this pass."


def note(session: taskbridge.Session) -> str:
  """Returns the engineering note appended to Pi's system prompt for a task."""
  left = session.time_left()
  text = NOTE.format(workdir=session.workdir, steps=SOFT_STEP_CAP)
  if left is None:
    return text
  return text + TIME_NOTE.format(minutes=int(left // 60))


def provider() -> tuple[str, dict[str, Any]]:
  """Returns the Pi provider name and its `models.json` entry (as the sample)."""
  if os.environ.get("ANTHROPIC_BASE_URL"):
    return "anthropic", {
        "baseUrl": os.environ["ANTHROPIC_BASE_URL"],
        "api": "anthropic-messages",
        "apiKey": "$ANTHROPIC_API_KEY",
        "compat": COMPAT,
    }
  if os.environ.get("GOOGLE_GEMINI_BASE_URL"):
    return "google", {
        "baseUrl": os.environ["GOOGLE_GEMINI_BASE_URL"] + "/v1beta",
        "api": "google-generative-ai",
        "apiKey": "$GEMINI_API_KEY",
    }
  # Fallback (docs/models.md "What your server receives"): a Claude model normally gets
  # ANTHROPIC_BASE_URL, but if only MODEL_BASE_URL (.../v1) is injected, route it through
  # anthropic-messages (Pi handles cache_control + thinking natively) rather than letting
  # it fall through to openai-completions. Pi appends /v1/messages itself, so strip the
  # trailing /v1 from MODEL_BASE_URL to avoid a doubled /v1/v1/messages path.
  if "claude" in os.environ.get("MODEL_NAME", "").lower() and os.environ.get("MODEL_BASE_URL"):
    base = os.environ["MODEL_BASE_URL"].rstrip("/")
    if base.endswith("/v1"):
      base = base[:-3]
    return "anthropic", {
        "baseUrl": base,
        "api": "anthropic-messages",
        "apiKey": "$MODEL_API_KEY",
        "compat": COMPAT,
    }
  return "model", {
      "baseUrl": os.environ["MODEL_BASE_URL"],
      "api": "openai-completions",
      "apiKey": "$MODEL_API_KEY",
  }


def in_catalog(name: str, model: str, env: dict[str, str]) -> bool:
  """Checks whether Pi's built-in model catalog recognizes `model` (as the sample)."""
  try:
    out = subprocess.run(
        [PI, "--offline", "--list-models", model],
        env=env, capture_output=True, text=True,
        timeout=CATALOG_TIMEOUT_SEC, check=False,
    ).stdout
  except (subprocess.TimeoutExpired, OSError):
    return False
  return any(line.split()[:2] == [name, model] for line in out.splitlines())


def configure(
    agent_dir: pathlib.Path,
    relay: taskbridge.Relay,
    session: taskbridge.Session,
    env: dict[str, str],
) -> tuple[str, str]:
  """Writes Pi's model, settings, and MCP configuration files for a task (as sample)."""
  model = os.environ["MODEL_NAME"]
  name, config = provider()
  models = agent_dir / "models.json"
  models.write_text(json.dumps({"providers": {name: config}}))
  if not in_catalog(name, model, env):
    config["models"] = [{"id": model, "name": model, **UNKNOWN_MODEL}]
    models.write_text(json.dumps({"providers": {name: config}}))
  (agent_dir / "settings.json").write_text(json.dumps(SETTINGS))
  # Leave `exposure` unset so Pi uses its default `codemode`: MCP tools are NOT inlined
  # into the model request (only a one-line mcp_servers section in the system prompt);
  # the model reaches them via searchTools()/tool_search on demand. Empirically verified
  # through the real Relay._mcp: a ~500KB tools/list (444045 bytes, 200 tools) keeps the
  # first /v1/messages request at ~8KB with codemode, vs ~454KB (200 tools inlined) with
  # `direct`. The relay forwards tools/list transparently (POST; GET/SSE -> 405), well
  # under MAX_HTTP_BYTES (10MB) and MAX_FRAME (16MiB). So a large task MCP catalog cannot
  # overflow the first request/frame with the default config — do NOT set exposure=direct.
  servers = {
      s["name"]: {"url": relay.mcp_url(s["name"]), "timeout": 300}
      for s in session.mcp_servers
  }
  (agent_dir / "mcp.json").write_text(json.dumps({"mcpServers": servers}))
  return name, model


class Run:
  """Tracks JSON stream events from one Pi subprocess run (sample + guard fields)."""

  def __init__(self, session: taskbridge.Session, model: str):
    self.session, self.model = session, model
    self.replies = 0
    self.error_turns = 0                # assistant turns that ended with stopReason=error
    self.session_id: str | None = None
    self.answers: list[str] = []          # non-empty assistant texts this run
    self.written: set[str] = set()        # deliverable paths written (write/edit tools)
    self._pending_writes: dict[str, str] = {}
    self.steps = 0

  async def on_event(self, event: dict[str, Any]) -> None:
    kind, message = event.get("type"), event.get("message") or {}
    if kind == "session":
      sid = event.get("id")
      # only accept a non-empty session id; an empty/missing id would silently disable
      # nudge/force-write resume (they key off work_sid), so leave session_id unset instead
      if isinstance(sid, str) and sid.strip():
        self.session_id = sid
    elif kind == "message_end" and message.get("role") == "assistant":
      self.replies += 1
      text = "\n".join(
          b.get("text", "")
          for b in message.get("content") or []
          if b.get("type") == "text"
      )
      if text.strip():
        self.answers.append(text.strip())
        self.session.final_message = text.strip()
      if message.get("stopReason") == "error":
        self.error_turns += 1
        await self.session.log(f"pi: model error: {message.get('errorMessage')}")
      u = message.get("usage") or {}
      await self.session.usage(
          self.model,
          input_tokens=u.get("input", 0) + u.get("cacheRead", 0) + u.get("cacheWrite", 0),
          output_tokens=u.get("output", 0),
          cache_read_tokens=u.get("cacheRead", 0),
      )
    elif kind == "tool_execution_start":
      self.steps += 1
      name = event.get("toolName")
      await self.session.log(f"pi: {name} {json.dumps(event.get('args'))[:300]}")
      if name in ("write", "edit"):
        args = event.get("args") or {}
        self._pending_writes[event.get("toolCallId")] = str(args.get("path", ""))
    elif kind == "tool_execution_end":
      cid = event.get("toolCallId")
      if cid in self._pending_writes:
        p = self._pending_writes.pop(cid)
        if p and not event.get("isError"):
          self.written.add(p)
    elif kind in ("auto_retry_start", "compaction_start"):
      await self.session.log(f"pi: {kind} {json.dumps(event)[:300]}")

  async def on_line(self, line: bytes) -> None:
    try:
      event = json.loads(line)
    except ValueError:
      return
    if isinstance(event, dict):
      await self.on_event(event)


def _has_real_answer(answers: list[str]) -> bool:
  return any(a.strip() for a in answers)


def _startup_failed(run: "Run") -> bool:
  """True when a pass never really started: no model reply at all, or an error-only turn
  (gateway 429/500/400) with no answer. An empty but successful end_turn reply is NOT a
  startup failure — the session exists, so the nudge (resume) handles it instead."""
  return run.replies == 0 or (run.error_turns > 0 and not run.answers)


def _best_answer(answers: list[str]) -> str:
  real = [a for a in answers if a.strip()]
  return max(real, key=len) if real else ""


async def _list_workdir_files(session: taskbridge.Session) -> set[str]:
  """Best-effort set of regular files under the task workdir (paths relative to it).

  Used to spot deliverables the agent wrote via bash/python (not the write/edit tools),
  which `Run.written` alone misses. Returns an empty set if the container cannot run find;
  the caller then falls back to write/edit tracking. Surface listing only — no content read.
  """
  try:
    r = await session.exec(
        "find " + shlex.quote(session.workdir) + " -type f -printf '%P\\n'",
        timeout_sec=60,
    )
    if r.get("exit_code") == 0:
      return {ln.strip() for ln in (r.get("output") or "").splitlines() if ln.strip()}
  except Exception:  # noqa: BLE001 - best-effort, never break the task
    pass
  return set()


# Scratch/notes files the NOTE tells the agent to keep are NOT deliverables; counting them
# would mask the force-write safety net (rP0P1 M1). Instruction deliverable list stays authoritative.
SCRATCH_BASENAMES = {"NOTES.md", "notes.md", "NOTES.txt", "notes.txt", "scratch.md", "SCRATCH.md"}


def _deliverable_paths(paths) -> set[str]:
  import pathlib as _pl
  return {p for p in paths if _pl.PurePosixPath(p).name not in SCRATCH_BASENAMES}


async def _run_ple_check(
    session: taskbridge.Session,
    deliverables: set[str],
    final_message: str,
) -> dict | None:
  """Writes ple_check.py + config into the task container and runs it via the relay.

  Returns the parsed JSON report, or None if the container cannot run it (e.g. no
  python3); the caller then falls back to tool-call tracking. Surface checks only.
  Skipped entirely when < PLE_CHECK_MIN_SEC remains, so its 120 s exec cannot eat the
  tail margin needed for the final summary.
  """
  left = session.time_left()
  if left is not None and left < PLE_CHECK_MIN_SEC:
    return None
  try:
    src = (HERE / "ple_check.py").read_text(encoding="utf-8")
    await session.write_file("/tmp/ple_check.py", src)
    cfg = {
        "workdir": session.workdir,
        "deliverables": sorted(deliverables),
        "baseline": {},
        "validators": [],
        "final_message": final_message,
        "domain_layer": PLE_DOMAIN_LAYER,
    }
    await session.write_file("/tmp/ple_check_config.json", json.dumps(cfg))
    r = await session.exec("python3 /tmp/ple_check.py /tmp/ple_check_config.json",
                           timeout_sec=120)
    if r.get("exit_code") != 0:
      return None
    for ln in reversed((r.get("output") or "").splitlines()):
      try:
        return json.loads(ln)
      except ValueError:
        continue
    return None
  except Exception:  # noqa: BLE001 - check is best-effort, never break the task
    return None


async def _run_pi(
    session: taskbridge.Session,
    env: dict[str, str],
    work: pathlib.Path,
    sessions_dir: pathlib.Path,
    name: str,
    model: str,
    prompt: str,
    run: Run,
    cap_sec: float,
    resume_id: str | None = None,
    tag: str = "pi: ",
) -> bool:
  """Runs one Pi pass, capped at cap_sec. Returns True if it timed out (stopped early).

  resume_id=None starts a FRESH session (used by the verifier); a resume_id passes
  --session <id> to continue the work session. Pi runs WITHOUT --no-session and with
  --session-dir so sessions persist. The cap wraps taskbridge.run_process in
  asyncio.wait_for; on timeout run_process's shielded cleanup stops the Pi process group
  and the events captured so far remain on `run`.
  """
  argv = [
      PI, "--print", "--mode", "json",
      "--session-dir", str(sessions_dir),
      "-nc", "-ns", "-np", "-na",
      "-e", str(HERE / "task-tools.ts"),
      "--provider", name, "--model", model,
      "--thinking", THINKING,
      "--append-system-prompt", note(session),
  ]
  if resume_id:
    argv += ["--session", resume_id]
  try:
    await asyncio.wait_for(
        taskbridge.run_process(
            argv, session, env=env, cwd=str(work), on_line=run.on_line,
            stdin=prompt.encode(), stop_before_sec=STOP_BEFORE_SEC, log_prefix=tag,
        ),
        timeout=max(1.0, cap_sec),
    )
    return False
  except asyncio.TimeoutError:
    await session.log(f"{tag}pass stopped at its {int(cap_sec)}s budget cap")
    return True


async def solve(session: taskbridge.Session) -> str:
  """Runs Pi on a task with the guard layer and returns the longest final answer.

  Raises RuntimeError only if round 1 (after fresh retries) produces no model reply at
  all (truly not-started). An error-only turn is retried, not treated as started. A
  cancellation or a later-pass failure returns the best answer so far (done), so the
  task still finishes with a non-empty final message whenever any pass produced one.
  """
  with tempfile.TemporaryDirectory(
      prefix="pi-", dir=os.environ.get("HOME") or None, ignore_cleanup_errors=True,
  ) as scratch:
    agent_dir = pathlib.Path(scratch) / "agent"
    work = pathlib.Path(scratch) / "work"
    sessions_dir = pathlib.Path(scratch) / "sessions"
    agent_dir.mkdir(); work.mkdir(); sessions_dir.mkdir()
    async with taskbridge.Relay(session) as relay:
      env = relay.env()
      env.update(
          PI_CODING_AGENT_DIR=str(agent_dir),
          PI_OFFLINE="1",
          PI_SKIP_VERSION_CHECK="1",
          PI_TELEMETRY="0",
          NODE_NO_WARNINGS="1",
          TASK_WORKDIR=session.workdir,
      )
      name, model = await asyncio.to_thread(configure, agent_dir, relay, session, env)

      # Budget (D4): NO default fallback. total_budget comes only from the task limits;
      # when absent it stays None and round 1 falls back to time_left (or a 1 h ceiling).
      # A fixed 45 min reserve applies only when total_budget is known.
      total_budget = None
      limits = getattr(session, "limits", None)
      if isinstance(limits, dict):
        t = limits.get("agent_timeout_sec")
        if isinstance(t, (int, float)) and t > 0:
          total_budget = t

      all_answers: list[str] = []
      written: set[str] = set()
      work_sid: str | None = None   # the session that holds the task work (round 1)
      baseline_files: set[str] = set()

      def remaining_cap(cap: float) -> float | None:
        left = session.time_left()
        if left is None:
          return cap
        c = min(cap, left - STOP_BEFORE_SEC)
        return c if c >= MIN_PASS_SEC else None

      def best_final() -> str:
        return (_best_answer(all_answers) or session.final_message
                or "(pi stopped without a final message)")

      try:
        # Snapshot the workdir before round 1 so deliverables written via bash/python
        # (not the write/edit tools) can be detected as new files later.
        baseline_files = await _list_workdir_files(session)

        # ---- Round 1: the task itself (total_budget - fixed 45min reserve, else time_left) ----
        left = session.time_left()
        if total_budget is not None:
          cap1 = max(60.0, total_budget - ROUND1_RESERVE_SEC)
        elif left is not None:
          cap1 = max(60.0, left - STOP_BEFORE_SEC)
        else:
          cap1 = 3600.0
        cap1 = remaining_cap(cap1) or cap1
        run1 = Run(session, model)
        await _run_pi(session, env, work, sessions_dir, name, model,
                      session.instruction, run1, cap1, resume_id=None, tag="pi: ")
        all_answers.extend(run1.answers)
        written.update(run1.written)
        work_sid = run1.session_id or work_sid
        any_reply = run1.replies > 0

        # A first round with no real answer (gateway 429/500/400 before any token, or an
        # error-only turn) is NOT "started": retry the full instruction fresh while budget
        # remains. Only exhausting retries with zero reply AND zero answer raises (error).
        retries = 0
        while (not _has_real_answer(all_answers) and retries < ROUND1_RETRY_MAX
               and _startup_failed(run1)):
          left = session.time_left()
          if left is not None and left <= VERIFY_MIN_SEC:
            break
          rcap = remaining_cap(cap1)
          if rcap is None:
            break
          retries += 1
          await session.log(f"pi: round 1 no answer; fresh retry {retries}/{ROUND1_RETRY_MAX}")
          run1 = Run(session, model)
          await _run_pi(session, env, work, sessions_dir, name, model,
                        session.instruction, run1, rcap, resume_id=None, tag="pi-retry: ")
          all_answers.extend(run1.answers)
          written.update(run1.written)
          work_sid = run1.session_id or work_sid
          any_reply = any_reply or run1.replies > 0
        if not any_reply and not _has_real_answer(all_answers):
          raise RuntimeError("pi exited before the model answered (not started)")

        # ---- Empty-turn nudge (Pi has no native nudge): bounded continue prompts ----
        nudges = 0
        while nudges < EMPTY_NUDGE_MAX and work_sid and not _has_real_answer(all_answers):
          cap = remaining_cap(NUDGE_CAP_SEC)
          if cap is None:
            break
          run = Run(session, model)
          await _run_pi(session, env, work, sessions_dir, name, model,
                        NUDGE_PROMPT, run, cap, resume_id=work_sid, tag="pi-nudge: ")
          nudges += 1
          all_answers.extend(run.answers)
          written.update(run.written)
          work_sid = run.session_id or work_sid
          if not run.replies:
            break

        # ---- Verify-before-done: FRESH-context verifier passes (plan-verify style) ----
        # Each verify pass is a NEW session (no --resume) fed the original instruction +
        # the deliverable path list + VERIFY_PROMPT, so it independently re-reads the
        # deliverables and source files without inheriting round-1 assumptions. Each round
        # uses a FIXED ceiling (D4: no remaining-fraction outer loop); skipped when time_left
        # is None or below VERIFY_MIN_SEC.
        verify_rounds = 0
        while verify_rounds < MAX_VERIFY_ROUNDS and _has_real_answer(all_answers):
          left = session.time_left()
          if left is None or left <= VERIFY_MIN_SEC:
            break
          base_cap = VERIFY1_CAP_SEC if verify_rounds == 0 else VERIFY2_CAP_SEC
          cap = remaining_cap(base_cap)
          if cap is None:
            break
          paths = "\n".join(f"- {p}" for p in sorted(written)) or "(none recorded yet)"
          base = VERIFY_PROMPT if verify_rounds == 0 else VERIFY2_PROMPT
          prompt = (
              f"Original task instruction:\n{session.instruction}\n\n"
              f"Deliverable files written so far (in the task container):\n{paths}\n\n"
              + base + VERIFY_TIME_NOTE.format(minutes=int(left // 60))
          )
          run = Run(session, model)
          await _run_pi(session, env, work, sessions_dir, name, model,
                        prompt, run, cap, resume_id=None, tag="pi-verify: ")
          verify_rounds += 1
          all_answers.extend(run.answers)
          written.update(run.written)
          if not run.replies:
            break

        # ---- Deliverable guard: force-write if no deliverable is actually present ----
        # Presence = (write/edit-tracked paths OR new workdir files) AND no declared
        # deliverable reported missing by ple_check. bash/python-written files count via
        # the workdir snapshot diff, so the guard no longer misses them.
        candidates = _deliverable_paths((await _list_workdir_files(session)) - baseline_files)
        written_deliv = _deliverable_paths(written)
        check = await _run_ple_check(session, written_deliv, _best_answer(all_answers))
        missing = check.get("missing") if check is not None else []
        if check is not None:
          await session.log(f"ple_check: missing={missing} ok={check.get('ok')}")
        deliverables_present = bool(written_deliv or candidates) and not missing
        force_writes = 0
        while force_writes < FORCE_WRITE_MAX and work_sid and not deliverables_present:
          left = session.time_left()
          if left is None or left <= FORCE_WRITE_MIN_SEC:
            break
          cap = remaining_cap(VERIFY1_CAP_SEC)
          if cap is None:
            break
          prompt = FORCE_WRITE_PROMPT + VERIFY_TIME_NOTE.format(minutes=int(left // 60))
          run = Run(session, model)
          await _run_pi(session, env, work, sessions_dir, name, model,
                        prompt, run, cap, resume_id=work_sid, tag="pi-force-write: ")
          force_writes += 1
          all_answers.extend(run.answers)
          written.update(run.written)
          work_sid = run.session_id or work_sid
          if not run.replies:
            break
          candidates = (await _list_workdir_files(session)) - baseline_files
          recheck = await _run_ple_check(session, written, _best_answer(all_answers))
          missing = recheck.get("missing") if recheck is not None else []
          deliverables_present = bool(written or candidates) and not missing

        # ---- Final message: the LONGEST non-empty answer across all passes ----
        return best_final()
      except (taskbridge.Cancelled, asyncio.CancelledError):
        # Evaluator cancelled (cancel frame / socket close): still finish with the best
        # summary produced so far so the task ends `done` with a non-empty final message.
        with contextlib.suppress(Exception):
          await session.log("pi: task cancelled; returning best answer so far")
        return best_final()
