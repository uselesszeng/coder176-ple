# coder176-ple

Agent harness entry for the Kaggle competition
[Google - Agent Harness on Physical-Engineering's Last Exam](https://www.kaggle.com/competitions/physical-engineerings-last-exam)
(PLE, deadline 2027-01-05).

The harness drives the **coder176** agent core (嵩码176, a minimalist local-first
AI coding agent) through the PLE serve protocol: a WebSocket server receives each
engineering task, and the agent's file/shell tools act on the isolated task
container through the evaluator's `exec` / `read_file` / `write_file` requests.
Model calls go to the Google-sponsored endpoint injected via `MODEL_BASE_URL`
(OpenAI-compatible, `.../v1`), declared as `google-cloud/gemini-4-neon`.

## How it works

- `serve.py` starts `taskbridge.run(harness.solve)` on `$PORT` (one WebSocket
  session per task).
- `harness.py` creates a per-task scratch home, starts a local `taskbridge.Relay`,
  and runs the vendored CLI headless:
  `node agent/cli/coder176.mjs -p <instruction> --yolo --json --timeout <minutes>`.
  The evaluator's model env (`MODEL_BASE_URL` / `MODEL_API_KEY` / `MODEL_NAME`) is
  mapped to the core's env provider (`CODER176_BASE_URL` / `CODER176_API_KEY` /
  `CODER176_MODEL`); `CODER176_HOME` isolates config/session/logs. No config file
  or stored credential is used, and no key is committed.
- **Relay mode** (`agent/cli/lib/relay.mjs`, enabled by `TASK_RELAY_URL`): the
  core's `file_read` / `file_write` / `file_edit` / `grep` / `glob` / `run_command`
  tools are routed through the Relay to the task container at `TASK_WORKDIR`.
  `run_command` prefixes `cd '<TASK_WORKDIR>'`; `grep`/`glob` list files with a
  remote `find` and reuse the core's local regex/ReDoS-safe matching pipeline.
  The danger gate auto-passes in relay mode (the task container is an isolated
  sandbox); output and timeout clamps are kept. **In local mode (no
  `TASK_RELAY_URL`) the remaining tools' behavior is preserved verbatim** — the
  danger gate, path-boundary gates, permission gate and limits are unchanged;
  `deploy_submit` and `cnb` are trimmed in both modes.
- The CLI's single-line result JSON supplies token usage (reported via
  `session.usage`) and the final answer (returned as `done.final_message`).
- **Model-call reliability** (in `agent/cli/lib/agent.mjs`; applies to **both local
  and relay modes**, since it is the shared model loop): transient failures
  (429 / 408 / 409 / 5xx / network errors / a stream cut before `finish_reason`)
  are retried with exponential backoff (5s→2min, up to 5 times), discarding the
  failed attempt's partial output; a plain 400 is not retried. On a 400 that
  reports the context window is full — recognized across gateway wordings
  (`context length/window`, `Range of input length …`, `input too long`,
  `reduce the length`, `too many tokens`, `context_length_exceeded`, …) — the
  older half of long tool outputs is trimmed to 1000 chars and the call retried
  once; if it still overflows, a no-tools wrap-up summary finishes the task
  (`done`). On timeout the accumulated usage and the best partial summary are
  still emitted (`status=timeout`), and the harness finishes with `done` unless
  the model produced zero output.
- **Vision channel** (`file_read` on images; applies to **both modes**): reading
  an image (`.png` / `.jpg` / `.jpeg` / `.gif` / `.webp`, ≤8MB) queues it and
  returns a short text placeholder instead of base64 garbage; the next model call
  attaches the queued images as an OpenAI multimodal `user` message (`image_url`
  data URIs, ≤16MB total per request). If the model rejects image input (a 400),
  the images are dropped to a text note and the task continues. Set
  `CODER176_VISION=0` to disable the channel (pure text).
- **Engineering system note** (`CODER176_SYSTEM_NOTE`): the harness injects a
  workflow note — inventory all inputs first; check units/conversions explicitly;
  cite standard provisions by clause; deliverables at the exact required
  path/format/name; recompute quantitative results; actually run any named
  validator; don't stop early while budget remains; read drawing/image inputs via
  `file_read` (vision channel).
- **Verify-before-done gate** (`harness.py`): after the first round, if it produced
  output and at least `VERIFY_MIN_SEC` (default 1200s) remains, a second
  `--resume <sessionId>` round runs an engineering self-check (`VERIFY_PROMPT`):
  re-list and read back every required deliverable, recompute key results, actually
  run the instruction's named validators, and fix any gap before the final summary.
  Both rounds share the same scratch `CODER176_HOME` so `--resume` finds the session
  JSONL. The verify round's usage is added on top; its answer is preferred when
  non-empty. A zero-output or timed-out verify pass never turns the task into an
  error — the first round's answer (or the verify partial summary) is kept and the
  task finishes with `done`. At most `MAX_VERIFY_ROUNDS` (default 1) verify passes;
  if the budget is below `VERIFY_MIN_SEC` the gate is skipped.

## Provenance

- The agent core is extracted from [coder176](https://cnb.cool/TJ-coding/Coder176)
  (v0.75.3 line) with the copyright owner's authorization, relicensed here under
  the pure MIT license of this repository. The upstream product repository keeps
  its own license terms; this entry is a competition-specific extraction. The
  `deploy_submit` (root keeper) and `cnb` tools are trimmed from the vendored core
  as they are out of scope for the competition.
- `taskbridge.py` and protocol reference code come from
  [google-research/ple](https://github.com/google-research/ple)
  (`sample_submissions/`), Apache-2.0, headers retained.

## Layout

```
submission.yaml      install + serve commands, declared google-cloud model
serve.py             WebSocket entrypoint (taskbridge.run)
harness.py           per-task coder176 session management (Relay + headless CLI)
taskbridge.py        serve protocol + local HTTP relay (Apache-2.0, Google)
agent/               vendored coder176 agent core (MIT, zero npm dependencies)
  cli/coder176.mjs     headless/interactive entry
  cli/lib/*.mjs        agent loop, tools, relay mode, config, session, proc, ...
  src/shared/toolcore/*.gen.mjs   shared path/edit/danger/limits/glob logic
  src/shared/childEnv.mjs         child-env credential stripping (types stripped)
artifacts/           dev-set outputs exported by eval/run.py (added later)
```

The core needs only Node (>=22.18, provided by the builder image) and the Python
`websockets` package; there is no `npm ci` step.

## Status

- Vendored core extracted, relay mode implemented, Python shell wired.
- Local smoke tests pass (no Docker): a mock OpenAI SSE endpoint plus a mock /
  real `taskbridge.Relay` drive the CLI end-to-end in both local and relay modes;
  all six tools act on the simulated task container and the result JSON is parsed.
- `gitleaks dir` reports no secrets; all files are LF, UTF-8 without BOM.
- Not yet run through `kit check` / the dev set (`artifacts/` pending).

## Local development

See the [PLE kit](https://github.com/google-research/ple) for `kit check` and
`eval/run.py`. On Windows, run the kit inside WSL 2 with the repository on the
Linux filesystem. Model keys and `HF_TOKEN` live in an env file outside this
repository (`--env-file`), never committed.

## License

MIT (this repository). Files carrying an Apache-2.0 header remain Apache-2.0.
