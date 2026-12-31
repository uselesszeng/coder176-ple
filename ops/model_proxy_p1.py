#!/usr/bin/env python3
"""Local dev-only model proxy for PLE kit checks (P1 extended).

Extends model_proxy_local.py with an Anthropic Messages passthrough so the Pi
coding agent (native `anthropic` provider, anthropic-messages API) can be
calibrated locally against the personal anker gateway.

Two upstream routes, both streaming responses through unchanged:
  * POST /v1/chat/completions  -> OpenAI-compatible (coder176 ablation baseline)
  * POST /v1/messages          -> Anthropic Messages (Pi adapter); forwards
                                  x-api-key + anthropic-version, passes SSE through.

Any google-cloud/<id> (or bare / anthropic-prefixed) model name is mapped to the
personal upstream model (default anthropic/v_model/qwen-max; PROXY_UPSTREAM_MODEL
overrides, e.g. anthropic/v_model/deepseek-v4-flash). Allowed by docs/models.md:
"Any other LiteLLM or OpenAI-compatible proxy that serves those names works too".
NEVER used in Stage 2 (Google supplies the real gateway). The upstream key is read
from local.env at startup; nothing is logged or stored.

Respects the read-only ~/ple checkout: the key file is read from PROXY_ENV_FILE
(default ~/ple/local.env) rather than requiring a local copy next to this script.
"""
import http.client
import http.server
import json
import os
import ssl

UPSTREAM_HOST = "ai-router.anker-in.com"
UPSTREAM_PATH = "/v1/chat/completions"
UPSTREAM_MESSAGES_PATH = "/v1/messages"
UPSTREAM_MODEL = os.environ.get("PROXY_UPSTREAM_MODEL", "anthropic/v_model/qwen-max")
PORT = int(os.environ.get("PROXY_PORT", "4000"))
ENV_FILE = os.environ.get("PROXY_ENV_FILE", os.path.expanduser("~/ple/local.env"))


def load_key():
    with open(ENV_FILE, "r", encoding="utf-8") as f:
        for line in f:
            if line.startswith("MODEL_API_KEY="):
                return line.strip().split("=", 1)[1]
    raise SystemExit("MODEL_API_KEY not found in " + ENV_FILE)


KEY = load_key()


class Handler(http.server.BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt, *args):
        print("[proxy]", fmt % args, flush=True)

    def _models(self):
        names = [
            "google-cloud/gemini-4-neon", "google-cloud/gemini-4-carbon",
            "google-cloud/gemini-4-hydrogen", "google-cloud/gemini-4-argon",
            "google-cloud/gemini-3.8-flash", "google-cloud/gemini-3.1-pro-preview",
            "google-cloud/gemini-helium", "google-cloud/claude-opus-5-5",
            "google-cloud/gpt-oss-120b", "google-cloud/glm-5.2",
            "google-cloud/gemma-4-26b", "google-cloud/llama-4-maverick",
        ]
        body = json.dumps({"object": "list", "data": [{"id": n, "object": "model"} for n in names]}).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path.rstrip("/").endswith("/models"):
            self._models()
        else:
            self.send_error(404)

    def _stream(self, upstream_path, body, headers):
        ctx = ssl.create_default_context()
        conn = http.client.HTTPSConnection(UPSTREAM_HOST, timeout=1800, context=ctx)
        try:
            conn.request("POST", upstream_path, body=body, headers=headers)
            resp = conn.getresponse()
            self.send_response(resp.status)
            ct = resp.getheader("Content-Type") or "application/json"
            self.send_header("Content-Type", ct)
            self.send_header("Transfer-Encoding", "chunked")
            self.end_headers()
            while True:
                chunk = resp.read(8192)
                if not chunk:
                    break
                self.wfile.write(b"%x\r\n" % len(chunk) + chunk + b"\r\n")
                self.wfile.flush()
            self.wfile.write(b"0\r\n\r\n")
            self.wfile.flush()
        except (OSError, http.client.HTTPException) as e:
            print("[proxy] upstream error:", e, flush=True)
            try:
                self.send_error(502, "upstream error")
            except OSError:
                pass
        finally:
            conn.close()

    def do_POST(self):
        # Pi appends a query string (e.g. /v1/messages?beta=true); route on the path only.
        path = self.path.split("?", 1)[0].rstrip("/")
        length = int(self.headers.get("Content-Length", 0))
        raw = self.rfile.read(length)
        try:
            payload = json.loads(raw)
        except ValueError:
            self.send_error(400, "bad json")
            return
        # Dev-only proxy: map every model name to the personal upstream model.
        if payload.get("model") != UPSTREAM_MODEL:
            payload["model"] = UPSTREAM_MODEL
        body = json.dumps(payload).encode()
        if path.endswith("/messages"):
            # Anthropic Messages: x-api-key + anthropic-version; pass through any
            # anthropic-beta the client sent, and stream the SSE response unchanged.
            headers = {
                "Content-Type": "application/json",
                "x-api-key": KEY,
                "anthropic-version": self.headers.get("anthropic-version", "2023-06-01"),
                "Accept": "text/event-stream" if payload.get("stream") else "application/json",
            }
            beta = self.headers.get("anthropic-beta")
            if beta:
                headers["anthropic-beta"] = beta
            self._stream(UPSTREAM_MESSAGES_PATH, body, headers)
        elif path.endswith("/chat/completions"):
            headers = {
                "Content-Type": "application/json",
                "Authorization": "Bearer " + KEY,
                "Accept": "text/event-stream" if payload.get("stream") else "application/json",
            }
            self._stream(UPSTREAM_PATH, body, headers)
        else:
            self.send_error(404)


class Server(http.server.ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True


if __name__ == "__main__":
    print(f"[proxy] listening on 0.0.0.0:{PORT}, google-cloud/* -> {UPSTREAM_MODEL} (chat/completions + messages)", flush=True)
    Server(("0.0.0.0", PORT), Handler).serve_forever()
