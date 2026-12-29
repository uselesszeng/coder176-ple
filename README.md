# coder176-ple

Agent harness entry for the Kaggle competition
[Google - Agent Harness on Physical-Engineering's Last Exam](https://www.kaggle.com/competitions/physical-engineerings-last-exam)
(PLE, deadline 2027-01-05).

The harness drives the **coder176** agent core (嵩码176, a minimalist local-first
AI coding agent) through the PLE serve protocol: a WebSocket server receives each
engineering task, and the agent's file/shell tools act on the isolated task
container through the evaluator's `exec` / `read_file` / `write_file` / `http`
requests. Model calls go to the Google-sponsored endpoint injected via
`MODEL_BASE_URL` / `OPENAI_BASE_URL` (OpenAI-compatible).

## Provenance

- The agent core is extracted from [coder176](https://cnb.cool/TJ-coding/Coder176)
  (v0.75.3 line) with the copyright owner's authorization, relicensed here under
  the pure MIT license of this repository. The upstream product repository keeps
  its own license terms; this entry is a competition-specific extraction.
- `taskbridge.py` and protocol reference code come from
  [google-research/ple](https://github.com/google-research/ple)
  (`sample_submissions/`), Apache-2.0, headers retained.

## Layout

```
submission.yaml      install + serve commands, declared google-cloud model
serve.py             WebSocket entrypoint (taskbridge.run)
harness.py           per-task coder176 session management
taskbridge.py        serve protocol + local HTTP relay (Apache-2.0, Google)
agent/               vendored coder176 agent core (MIT)
artifacts/           dev-set outputs exported by eval/run.py (committed)
```

## Local development

See the [PLE kit](https://github.com/google-research/ple) for `kit check` and
`eval/run.py`. On Windows, run the kit inside WSL 2 with the repository on the
Linux filesystem. Model keys and `HF_TOKEN` live in an env file outside this
repository (`--env-file`), never committed.

## License

MIT (this repository). Files carrying an Apache-2.0 header remain Apache-2.0.
