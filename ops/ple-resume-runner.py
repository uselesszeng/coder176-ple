#!/usr/bin/env python3
"""Resume-aware eval runner (desktop-verified; ship as-is, do not rewrite per machine).
Usage: python3 ple-resume-runner.py <tasks-file> [trials]
Drops already-measured tasks from the latest run, runs the rest via eval/run.py.
"""
import json, os, pathlib, subprocess, sys

home = pathlib.Path.home()
tasks_file = pathlib.Path(sys.argv[1])
trials = sys.argv[2] if len(sys.argv) > 2 else "1"
wanted = [t.strip() for t in tasks_file.read_text().split(",") if t.strip()]

runs = home / "ple" / "runs"
done = set()
if runs.exists():
    latest = max(runs.iterdir(), key=lambda p: p.stat().st_mtime)
    for attempt in sorted(latest.glob("attempt*")):
        for job in (attempt / "jobs" / "dev").glob("*__*"):
            rj = job / "result.json"
            if not rj.exists():
                continue
            try:
                j = json.loads(rj.read_text())
            except ValueError:
                continue
            name = j.get("task_name", "").split("/")[-1]
            rew = (j.get("verifier_result") or {}).get("rewards") or {}
            exc = (j.get("exception_info") or {}).get("exception_type")
            if rew.get("reward") is not None and exc not in ("NonZeroAgentExitCodeError",):
                done.add(name)
remaining = [t for t in wanted if t not in done]
print(f"wanted={len(wanted)} done={len(done & set(wanted))} remaining={remaining}", flush=True)
if not remaining:
    print("ALL_DONE", flush=True)
    sys.exit(0)
env = dict(os.environ)
env["MODEL_PROXY_URL"] = os.environ.get("MODEL_PROXY_URL", "http://host.docker.internal:4000")
env["MODEL_PROXY_KEY"] = os.environ.get("MODEL_PROXY_KEY", "local-dev-proxy-key")
cmd = ["uv", "run", "python", "eval/run.py", str(home / "coder176-ple"),
       "--env-file", str(home / "ple" / "local.env"), "--trials", trials,
       "--tasks", ",".join(remaining)]
sys.exit(subprocess.call(cmd, cwd=str(home / "ple"), env=env))
