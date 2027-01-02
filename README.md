# coder176-ple

Agent harness entry for the Kaggle competition
[Google - Agent Harness on Physical-Engineering's Last Exam](https://www.kaggle.com/competitions/physical-engineerings-last-exam)
(PLE). Target: leaderboard top.

**Engine: the official [pi-opus](https://github.com/google-research/ple) adapter base
(Pi coding agent, `@earendil-works/pi-coding-agent` pinned to `1.1.0`) plus a harness
guard layer.** Declared model `google-cloud/claude-opus-5-5`, which uses Pi's native
`anthropic` provider (it handles `cache_control` and thinking blocks itself, avoiding the
Gemini `UNKNOWN_MODEL` fallback and the Opus cache pitfalls). The earlier in-house
coder176 kernel is retained under [`agent/`](agent/) **only as an ablation baseline**
(batch A mean 0.255); it is not the submitted engine.

## How it works

`serve.py` starts `taskbridge.run(harness.solve)` on `$PORT` (one WebSocket session per
task). For each task, `harness.py`:

1. Starts a local `taskbridge.Relay` so Pi reaches the task container over HTTP.
2. Writes per-task Pi config (`models.json`, `settings.json`, `mcp.json` pointing at the
   relay URLs of the task's MCP servers).
3. Runs Pi headless (`--print --mode json`) with the instruction on stdin. Pi's own loop
   handles model calls, tool execution, retries and context compaction. `task-tools.ts`
   routes Pi's `read`/`write`/`edit`/`bash` tools into the task container (the `read` tool
   shows images natively).
4. Streams Pi's JSON events into `log`/`usage` messages.

### Guard layer (on top of the sample)

- **Engineering system note** (`--append-system-prompt`): inventory inputs first;
  identify governing vs superseded sources and prefer the current as-built record over
  decoys; probe library availability; **feasibility is a hard gate** (enumerate every
  load case/scenario × every hard constraint, feasibility before cost); run any published
  verification example before trusting the analysis; compute with code; read each image
  once and transcribe to disk (never re-read); register every governing hard requirement
  by clause; write a first complete version of every deliverable early (never a stub);
  honor format contracts (xlsx stored values, DXF TEXT, zip flat, docx blocks); actually
  run named validators (bash ≤600s); answer every question with a definite conclusion and
  **disclose what is not established / needs new testing / is not applicable**; restates
  key conclusions + numbers + disclosure in the final message.
- **Round-1 startup retry:** a first round with no real answer (gateway 429/500/400 before
  any token, or an error-only turn) is NOT treated as started — the full instruction is
  retried fresh up to `ROUND1_RETRY_MAX=3` times while budget remains; only truly zero
  output raises (error frame). An empty but successful `end_turn` reply goes to the nudge.
- **Verify-before-done (fresh-context verifier, plan-verify style):** after round 1, up to
  `MAX_VERIFY_ROUNDS=2` passes run as **new Pi sessions** (no `--resume`, so round-1
  assumptions cannot bias them), each fed the original instruction + the deliverable path
  list + a 7-step `VERIFY_PROMPT` (contract read-back → source provenance → per-question
  verdicts + disclosure → hard/register audit → run validators twice for determinism →
  fix-and-reverify loop → upgrade the final message). Budget: round 1 ≥ 65% of total
  (total − min(45min, 15%)); each verify round ≤ its ceiling (30/15min) AND ≤ 20% of the
  time remaining; Pi is stopped 180s before the deadline; default total 6h when no limits.
- **Final message = the longest non-empty answer** across passes (a terse verify diff must
  not overwrite a complete conclusion).
- **Deliverable guard:** parses Pi `write`/`edit` tool calls AND diffs the container workdir
  for new files (so bash/python-written deliverables are detected, not just tool writes),
  AND runs the container-side [`ple_check.py`](ple_check.py) (five deterministic surface
  checks: existence, modified, parseable, named validators, final message). Presence =
  (tracked paths OR new workdir files) AND no declared deliverable missing. If absent and
  budget remains, a force-write pass runs (`FORCE_WRITE_MAX=1`); still empty → `done` with
  the best summary. `ple_check` only does contract / dimensional-sanity / list-reconciliation
  — it never impersonates the grader nor recomputes grader-visible engineering quantities.
  Its parseable/validator-enhancement checks are gated by `PLE_DOMAIN_LAYER` (default off);
  its 120s exec is skipped when < 150s remains. A cancel returns the best answer so far.
- **Empty-turn nudge** (Pi 1.1.0 has none native): bounded continue prompts (≤2).
- **Soft step budget** (~250) via the note + per-round timing caps (Pi has no `maxTurns`).
- **MCP fallback:** if a task MCP server is unreachable, the note directs the model to the
  on-disk files (source of truth) rather than stalling.

`THINKING` defaults to `high` (conservative blind-submit mitigation); `PLE_THINKING`
overrides. `SETTINGS` keeps `cacheWarming: streaming`, 8 retries, and `httpIdleTimeoutMs`
of 15min (a stream silent that long is stuck, not thinking — fail it so retry can recover).
`provider()` routes a Claude model through `anthropic-messages`: it prefers
`ANTHROPIC_BASE_URL`, and falls back to `MODEL_BASE_URL` (stripping the trailing `/v1`,
since Pi appends `/v1/messages`) when only that is injected — so a Claude model never
silently falls through to `openai-completions`. For a model Pi's catalog does not know,
`UNKNOWN_MODEL` declares `reasoning: true` (required — the anthropic provider gates thinking
blocks on `model.reasoning`; without it `--thinking` is clamped to off and the request
carries `thinking=null`, empirically observed) and `input: ["text","image"]` (the read
tool's native vision). With no `thinkingLevelMap`, level `high` stays available while `max`
would be clamped away, so `high` is the robust non-catalog default; the thinking budget
is clamped to `maxTokens-1024` (high → 15360 < 16384, verified sent).

**MCP catalog size (empirically verified through the real `taskbridge.Relay._mcp`):** a
~500KB `tools/list` (444045 bytes, 200 tools) forwards transparently (POST; GET/SSE →
405), well under `MAX_HTTP_BYTES` (10MB) and `MAX_FRAME` (16MiB). Pi's default `codemode`
exposure keeps MCP tools OUT of the model request (only a one-line `mcp_servers` system
section; tools reached via `searchTools()`/`tool_search` on demand): the first
`/v1/messages` request stays ~8KB regardless of catalog size. Setting `exposure: direct`
instead inlines all tools (~454KB for 200 tools) — the risky path. `configure()` therefore
leaves `exposure` unset (codemode) so a large task MCP catalog cannot overflow the first
request/frame.

## Local calibration / disclosure (important)

- The declared model `google-cloud/claude-opus-5-5` is **not run locally** (no high-tier
  gateway access). For local smoke/calibration a dev-only mapping proxy
  ([`ops/model_proxy_p1.py`](ops/model_proxy_p1.py), an Anthropic `/v1/messages` +
  OpenAI `/v1/chat/completions` passthrough) maps the declared name to a personal backend
  (`anthropic/v_model/qwen-max`, or `anthropic/v_model/deepseek-v4-flash` via
  `PROXY_UPSTREAM_MODEL`). The upstream host and key are read from the environment or
  `local.env` (`PROXY_UPSTREAM_HOST`, `MODEL_API_KEY`) — **no internal address is hard-coded
  in the repo**; the proxy refuses to start without `PROXY_UPSTREAM_HOST`. Never used in
  Stage 2 (Google supplies the real gateway).
- The local **judge is `qwen-max`, not the official Opus judge**, so local rubric scores
  are only directional.
- Mitigations for the blind submit: conservative thinking level, and the guard layer is
  kept verbatim-aligned with the official reference where possible.

## Red lines

- The harness **never reads its own `artifacts/`** at build or run time (disk, git history
  or network) — that breaks competition rules (docs/artifacts.md). Dev grader sources are
  for offline diagnosis only and are never copied into the harness.
- `taskbridge.py` is byte-identical to the official sample.

## Release gates (schedule)

| Gate | When (UTC) | Criterion |
|---|---|---|
| A | 01-01 00:00 | cold-build `kit check` → "ready to submit" |
| B | 01-01 12:00 | quick panel ≥5/6 tasks `done` |
| C | 01-02 06:00 | `PLE_DOMAIN_LAYER` switch-group not worse than −0.03 |
| Freeze | 01-02 12:00 | final commit |

## Layout

```
submission.yaml      install (npm ci + uv venv) + serve; declared claude-opus-5-5
serve.py             WebSocket entrypoint (taskbridge.run)
harness.py           Pi config + guard layer (verify / deliverable / nudge / caps)
task-tools.ts        Pi extension routing read/write/edit/bash to the task container
taskbridge.py        serve protocol + local HTTP relay (official, byte-identical)
ple_check.py         container-side deterministic surface checks (written via relay)
package.json / package-lock.json   pinned Pi 1.1.0
requirements.txt     websockets (pinned)
agent/               coder176 ablation baseline (batch A 0.255), NOT the submitted engine
artifacts/           dev-set outputs (coverage-first merge; never drop a task folder)
ops/                 dev/ops tooling (NOT used by the serve container at run time):
  model_proxy_p1.py    local mapping proxy (host/key from local.env, never hard-coded)
  merge-artifacts.py   coverage-first take-higher union merge (fresh OUT_DIR, provenance)
  freeze-check.py      pre-freeze self-audit (files/model_api/domain/secrets/LF; no Docker)
  test_faults.py       mock fault-injection suite (429/500/400/empty/cancel/no-limits/...)
  test_patches.py      unit tests for the P0/P1/P2 patches
  laptop-setup-prompt.md / ple-resume-runner.py / run-tasks.sh  eval-machine ops
```

## Provenance & License

- Base adapter (`serve.py`, `taskbridge.py`, `task-tools.ts`, `package*.json`,
  `requirements.txt`, `submission.yaml` skeleton) from
  [google-research/ple](https://github.com/google-research/ple) `sample_submissions/pi-opus`,
  Apache-2.0, headers retained. The guard layer in `harness.py` and `ple_check.py` are
  this entry's additions.
- `agent/` is extracted from [coder176](https://cnb.cool/TJ-coding/Coder176) (v0.75.3 line)
  with the copyright owner's authorization, under this repository's MIT license; kept only
  as an ablation baseline.
- MIT (this repository). Files carrying an Apache-2.0 header remain Apache-2.0.
