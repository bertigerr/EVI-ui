#!/usr/bin/env python3
"""Zero-dependency loopback HTTP server for EVI Active Space (`EVI-ui`).

Serves static assets strictly on 127.0.0.1 so browsers send a valid loopback
Origin (`http://127.0.0.1:<port>`) accepted by `evi up --ui`.
"""

from __future__ import annotations

import argparse
import datetime
import functools
import http.server
import json
import logging
import logging.handlers
import os
import signal
import sys
import threading
import webbrowser
from pathlib import Path

ROOT = Path(__file__).resolve().parent
TRACE_PATH = "/_ui/verbose"
EVENTS = {
    "open",
    "perf",
    "api",
    "stream_closed",
    "snapshot",
    "turn_start",
    "thinking_delta",
    "first_text",
    "turn_done",
    "turn_error",
    "tool_start",
    "tool_end",
    "epoch_rotated",
    "model_switched",
    "error",
    "worker_error",
}
ROUTES = {
    "state",
    "events",
    "messages",
    "tasks",
    "diffs",
    "memory",
    "skills",
    "skills/run",
    "chat",
    "chat/cancel",
    "models",
    "models/probe",
    "models/select",
    "rotate",
    "session/rotate",
    "pilot-log",
    "workers",
    "setup",
    "capabilities",
    "attachments",
    "artifacts",
    "egress/grant",
}
COUNTERS = {
    "at",
    "ms",
    "status",
    "event_id",
    "width",
    "height",
    "moving",
    "long_tasks",
    "max_task_ms",
    "slow_frames",
    "max_frame_ms",
    "max_input_ms",
}


def trace_rows(raw: bytes) -> list[str]:
    # Never serialize arbitrary client fields, URLs, exception text or payloads.
    events = json.loads(raw)
    if not isinstance(events, list) or not 1 <= len(events) <= 24:
        raise ValueError("Invalid trace batch")
    ts = datetime.datetime.now(datetime.UTC).isoformat(timespec="milliseconds")
    rows = []
    for event in events:
        if not isinstance(event, dict) or event.get("kind") not in EVENTS:
            raise ValueError("Invalid trace event")
        row: dict[str, object] = {"ts": ts, "kind": event["kind"]}
        if event.get("route") in ROUTES:
            row["route"] = event["route"]
        for key in COUNTERS:
            value = event.get(key)
            if type(value) is int and 0 <= value <= 2**53 - 1:
                row[key] = value
        rows.append(json.dumps(row, separators=(",", ":")))
    return rows


class _HUDHandler(http.server.SimpleHTTPRequestHandler):
    trace: logging.Logger | None = None

    def do_GET(self) -> None:
        if self.path != TRACE_PATH:
            return super().do_GET()
        # A static host might also return 200 (an HTML fallback). Only 204 opts in.
        self.send_response(204 if self.trace else 200)
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_POST(self) -> None:
        if not self.trace or self.path != TRACE_PATH:
            return self.send_error(404)
        host = self.headers.get("Host", "")
        port = self.server.server_address[1]
        if (
            host not in {f"127.0.0.1:{port}", f"localhost:{port}"}
            or self.headers.get("Origin") != f"http://{host}"
        ):
            return self.send_error(403)
        if self.headers.get_content_type() != "application/json" or "Transfer-Encoding" in self.headers:
            return self.send_error(415)
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if not 1 <= size <= 8192:
                return self.send_error(413)
            self.connection.settimeout(3)
            rows = trace_rows(self.rfile.read(size))
        except (ValueError, TypeError, RecursionError, TimeoutError):
            return self.send_error(400)
        for row in rows:
            self.trace.info(row)
        self.send_response(204)
        self.end_headers()

    def end_headers(self) -> None:
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("X-Frame-Options", "DENY")
        if self.path.split("?", 1)[0].endswith("hud.html"):
            self.send_header(
                "Content-Security-Policy",
                "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; "
                "img-src 'self' data: blob:; connect-src 'self' http://127.0.0.1:* http://localhost:* https:; "
                "frame-ancestors 'none'; base-uri 'none'",
            )
        super().end_headers()

    def log_message(self, format: str, *args: object) -> None:
        return


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Serve EVI Active Space locally on 127.0.0.1.")
    parser.add_argument("--port", type=int, default=8787, help="Loopback port (default: 8787)")
    parser.add_argument("--open", action="store_true", help="Open the HUD in the default browser")
    parser.add_argument(
        "--verbose",
        "-verbose",
        action="store_true",
        help="Log local UI timings to EVI_HOME/logs/ui-verbose.jsonl",
    )
    parser.add_argument(
        "--node",
        default="",
        help="Optional EVI UI API base URL to pre-fill in LINK NODE (e.g. http://127.0.0.1:7700)",
    )
    args = parser.parse_args(argv)
    if not (1 <= args.port <= 65535):
        print("Error: --port must be in 1..65535", file=sys.stderr)
        return 2

    if args.verbose:
        logs = Path(os.environ.get("EVI_HOME") or "~/.evi").expanduser().resolve() / "logs"
        if logs.is_relative_to(ROOT):
            parser.error("Choose an EVI_HOME outside the static asset directory")
        logs.mkdir(mode=0o700, parents=True, exist_ok=True)
        path = logs / "ui-verbose.jsonl"
        if path.is_symlink():
            parser.error("Refusing to log to a symlink")
        logger = logging.getLogger("evi.ui")
        logger.setLevel(logging.INFO)
        logger.propagate = False
        logger.addHandler(
            logging.handlers.RotatingFileHandler(
                path, maxBytes=4 * 1024 * 1024, backupCount=1, encoding="utf-8"
            )
        )
        path.chmod(0o600)
        _HUDHandler.trace = logger
        print(f"UI timings: {path}", flush=True)

    handler = functools.partial(_HUDHandler, directory=str(ROOT))
    server = http.server.ThreadingHTTPServer(("127.0.0.1", args.port), handler)
    stop_started = threading.Event()

    def _request_shutdown(*_args: object) -> None:
        if stop_started.is_set():
            return
        stop_started.set()
        threading.Thread(target=server.shutdown, daemon=True).start()

    signal.signal(signal.SIGTERM, _request_shutdown)
    signal.signal(signal.SIGINT, _request_shutdown)
    if _HUDHandler.trace:
        _HUDHandler.trace.info(
            json.dumps(
                {"ts": datetime.datetime.now(datetime.UTC).isoformat(), "kind": "server_start"}
            )
        )
    url = f"http://127.0.0.1:{args.port}/"
    if args.node.strip():
        from urllib.parse import urlencode

        url += "?" + urlencode({"node": args.node.strip()})

    print(f"EVI Active Space listening on {url}", flush=True)
    print("  1. Start EVI UI API:  evi up --ui", flush=True)
    print("  2. Read session token:    cat ~/.evi/runtime/ui.token", flush=True)
    print("  3. Paste the token and click Link node (token kept in RAM only).", flush=True)
    if args.open:
        webbrowser.open(url)
    try:
        server.serve_forever(poll_interval=0.2)
    except KeyboardInterrupt:
        print("\nStopped EVI-ui.", flush=True)
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    os.umask(0o077)
    raise SystemExit(main())
