#!/bin/bash
# Portable eval runner: run-tasks.sh <tasks-csv> [trials]
# Requires: ~/ple (kit clone), ~/coder176-ple (entry clone), ~/ple/local.env (secrets).
set -e
cd "$HOME/ple"
if ! curl -s -o /dev/null -m 2 http://127.0.0.1:4000/v1/models; then
  PROXY_ENV_FILE="$HOME/ple/local.env" nohup python3 "$HOME/coder176-ple/ops/model_proxy_p1.py" > "$HOME/ple/proxy.log" 2>&1 &
  sleep 1
fi
export MODEL_PROXY_URL=http://host.docker.internal:4000
export MODEL_PROXY_KEY=local-dev-proxy-key
exec uv run python eval/run.py "$HOME/coder176-ple" --env-file "$HOME/ple/local.env" --trials "${2:-1}" --tasks "$1"
