#!/usr/bin/env python3
"""Zero-dependency loopback HTTP server for EVI Active Space (`EVI-ui`).

Serves static assets strictly on 127.0.0.1 so browsers send a valid loopback
Origin (`http://127.0.0.1:<port>`) accepted by `evi up --ui`.
"""

from __future__ import annotations

import argparse
import contextlib
import datetime
import errno
import functools
import http.server
import json
import logging
import logging.handlers
import os
import re
import shutil
import signal
import stat
import subprocess
import sys
import threading
import tomllib
import webbrowser
from pathlib import Path
from urllib.parse import urlencode, urlsplit

ROOT = Path(__file__).resolve().parent
TRACE_PATH = "/_ui/verbose"
BOOTSTRAP_PATH = "/_ui/bootstrap"
DEFAULT_NODE_ORIGIN = "http://127.0.0.1:7700"
PROFILE_DEFAULTS: dict[str, tuple[str, int]] = {
    "personal": (".evi", 7700),
    "work": (".evi-work", 7701),
}
MAX_TOKEN_BYTES = 4096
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
    "setup_completed",
    "config_reloaded",
    "error",
    "worker_error",
}
SOURCES = frozenset(
    p.name
    for base in (ROOT, ROOT / "surfaces")
    if base.is_dir()
    for p in base.iterdir()
    if p.is_file() and p.suffix in {".js", ".html"}
)
ERROR_NAMES = frozenset({
    "Error",
    "TypeError",
    "ReferenceError",
    "RangeError",
    "SyntaxError",
    "URIError",
    "EvalError",
    "DOMException",
    "AbortError",
    "NetworkError",
    "SecurityError",
    "QuotaExceededError",
    "UnhandledRejection",
    "WorkerError",
})
ROUTES = {
    "state",
    "events",
    "messages",
    "tasks",
    "diffs",
    "memory",
    "skills",
    "skills/run",
    "skills/distill",
    "skills/share",
    "workbenches",
    "workbenches/install",
    "workbenches/create",
    "workbenches/mount",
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
    "setup/complete",
    "setup/chatgpt/start",
    "setup/chatgpt/poll",
    "capabilities",
    "attachments",
    "artifacts",
    "files",
    "files/tree",
    "files/read",
    "files/raw",
    "files/write",
    "terminal",
    "terminal/sessions",
    "browser",
    "browser/tabs",
    "bug",
    "client/surface",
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
    "line",
    "col",
}


def validate_node_origin(raw: str) -> str:
    """Validate and normalize --node to a loopback HTTP or trusted HTTPS origin."""
    text = raw.strip()
    if not text:
        return DEFAULT_NODE_ORIGIN
    parsed = urlsplit(text)
    if (
        parsed.username
        or parsed.password
        or parsed.query
        or parsed.fragment
        or parsed.path not in {"", "/"}
    ):
        raise ValueError("Node URL must be an origin without path, query, fragment, or credentials")
    try:
        _ = parsed.port
    except ValueError as exc:
        raise ValueError("Node URL has an invalid port") from exc
    host = (parsed.hostname or "").lower()
    if parsed.scheme == "http" and host in {"127.0.0.1", "localhost"}:
        return f"http://{parsed.netloc}"
    if parsed.scheme == "https" and host:
        return f"https://{parsed.netloc}"
    raise ValueError("Node URL must be http://127.0.0.1:<port>, http://localhost:<port>, or https://<host>")


def read_default_node_profile() -> str:
    """Read ~/.config/evi/default_node (or XDG_CONFIG_HOME) safely without following leaf symlinks."""
    xdg = os.environ.get("XDG_CONFIG_HOME", "").strip()
    base = (Path(xdg).expanduser() if xdg else (Path.home() / ".config")).resolve()
    path = base / "evi" / "default_node"
    if path.parent.is_symlink() or path.is_symlink() or not path.exists():
        return "personal"
    flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0)
    try:
        fd = os.open(path, flags)
    except OSError:
        return "personal"
    try:
        st = os.fstat(fd)
        if not stat.S_ISREG(st.st_mode) or st.st_size <= 0 or st.st_size > 64:
            return "personal"
        with os.fdopen(fd, "rb", closefd=True) as fh:
            fd = -1
            raw = fh.read(65)
    except OSError:
        return "personal"
    finally:
        if fd >= 0:
            os.close(fd)
    value = raw.decode("utf-8", errors="ignore").strip().lower()
    return value if value in PROFILE_DEFAULTS else "personal"


_SAFE_LOOPBACK_URL_RE = re.compile(r"^http://127\.0\.0\.1:\d+/[A-Za-z0-9._:/?=%-]*$")


def _is_wsl() -> bool:
    if os.environ.get("WSL_DISTRO_NAME") or os.environ.get("WSL_INTEROP"):
        return True
    try:
        return "microsoft" in Path("/proc/version").read_text(encoding="utf-8", errors="ignore").lower()
    except OSError:
        return False


def _open_browser(url: str) -> bool:
    """Open a loopback UI URL in the user's browser, including Windows browser from WSL2."""
    if not _SAFE_LOOPBACK_URL_RE.fullmatch(url):
        return False
    if _is_wsl():
        for candidate in (
            shutil.which("wslview"),
            shutil.which("explorer.exe"),
            "/mnt/c/Windows/explorer.exe",
        ):
            if candidate and os.access(candidate, os.X_OK):
                try:
                    subprocess.Popen(
                        [candidate, url],
                        stdin=subprocess.DEVNULL,
                        stdout=subprocess.DEVNULL,
                        stderr=subprocess.DEVNULL,
                        start_new_session=True,
                    )
                    return True
                except OSError:
                    continue
    try:
        return bool(webbrowser.open(url))
    except (webbrowser.Error, OSError):
        return False


def profile_home(profile: str) -> Path:
    folder, _ = PROFILE_DEFAULTS[profile]
    return (Path.home() / folder).resolve()


def infer_node_origin(evi_home: Path, fallback_port: int = 7700) -> str:
    """Read [node].listen port from kernel.toml safely (no symlinks) or fall back to default loopback port."""
    cfg_path = evi_home / "kernel.toml"
    if cfg_path.is_symlink() or not cfg_path.is_file():
        return f"http://127.0.0.1:{fallback_port}"
    flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0)
    try:
        fd = os.open(cfg_path, flags)
    except OSError:
        return f"http://127.0.0.1:{fallback_port}"
    try:
        st = os.fstat(fd)
        if not stat.S_ISREG(st.st_mode) or st.st_size > 131072:
            return f"http://127.0.0.1:{fallback_port}"
        with os.fdopen(fd, "rb", closefd=True) as fh:
            fd = -1
            parsed = tomllib.loads(fh.read().decode("utf-8"))
    except (OSError, UnicodeDecodeError, tomllib.TOMLDecodeError):
        return f"http://127.0.0.1:{fallback_port}"
    finally:
        if fd >= 0:
            os.close(fd)
    node_tb = parsed.get("node")
    if isinstance(node_tb, dict):
        listen = str(node_tb.get("listen", "")).strip()
        _, _, raw_port = listen.rpartition(":")
        if raw_port.isdigit() and 1 <= int(raw_port) <= 65535:
            return f"http://127.0.0.1:{int(raw_port)}"
    return f"http://127.0.0.1:{fallback_port}"


def read_ui_token(evi_home: Path) -> str | None:
    """Safely read <evi_home>/runtime/ui.token without following symlinks."""
    runtime_dir = evi_home / "runtime"
    token_path = runtime_dir / "ui.token"
    if runtime_dir.is_symlink() or not runtime_dir.is_dir():
        return None
    if token_path.is_symlink() or not token_path.exists():
        return None
    flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0)
    try:
        fd = os.open(token_path, flags)
    except OSError:
        return None
    try:
        st = os.fstat(fd)
        if not stat.S_ISREG(st.st_mode) or st.st_size <= 0 or st.st_size > MAX_TOKEN_BYTES:
            return None
        with os.fdopen(fd, "rb", closefd=True) as fh:
            fd = -1
            raw = fh.read(MAX_TOKEN_BYTES + 1)
    except OSError:
        return None
    finally:
        if fd >= 0:
            os.close(fd)
    if len(raw) > MAX_TOKEN_BYTES:
        return None
    try:
        token = raw.decode("utf-8").strip()
    except UnicodeDecodeError:
        return None
    if not token or len(token) > 512 or any(ch.isspace() for ch in token):
        return None
    return token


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
        if event.get("source") in SOURCES:
            row["source"] = event["source"]
        if event.get("error_name") in ERROR_NAMES:
            row["error_name"] = event["error_name"]
        for key in COUNTERS:
            value = event.get(key)
            if type(value) is int and 0 <= value <= 2**53 - 1:
                row[key] = value
        rows.append(json.dumps(row, separators=(",", ":")))
    return rows


class _HUDHandler(http.server.SimpleHTTPRequestHandler):
    trace: logging.Logger | None = None
    evi_home: Path | None = None
    no_auto_link: bool = False
    node_origin: str = DEFAULT_NODE_ORIGIN
    allow_profile_switch: bool = False
    default_profile: str = "personal"

    def _send_json(self, status: int, payload: dict[str, object]) -> None:
        raw = json.dumps(payload, separators=(",", ":")).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def _reject_method(self) -> None:
        self._send_json(405, {"error": "method_not_allowed"})

    do_PUT = _reject_method
    do_DELETE = _reject_method
    do_PATCH = _reject_method
    do_TRACE = _reject_method
    do_OPTIONS = _reject_method

    def do_GET(self) -> None:
        clean_path = self.path.split("?", 1)[0]
        if clean_path == BOOTSTRAP_PATH:
            self._reject_method()
            return
        if any(seg.startswith(".") for seg in clean_path.split("/") if seg):
            self.send_error(404)
            return
        if self.path != TRACE_PATH:
            return super().do_GET()
        # A static host might also return 200 (an HTML fallback). Only 204 opts in.
        trace = getattr(self.server, "trace", self.trace)
        self.send_response(204 if trace else 200)
        self.send_header("Content-Length", "0")
        self.end_headers()

    def _handle_bootstrap(self) -> None:
        host = self.headers.get("Host", "")
        port = self.server.server_address[1]
        sec_fetch_site = self.headers.get("Sec-Fetch-Site")
        if (
            host not in {f"127.0.0.1:{port}", f"localhost:{port}"}
            or self.headers.get("Origin") != f"http://{host}"
            or (sec_fetch_site is not None and sec_fetch_site != "same-origin")
            or self.headers.get("X-EVI-Bootstrap") != "1"
        ):
            self._send_json(403, {"error": "forbidden"})
            return
        if "Transfer-Encoding" in self.headers:
            self._send_json(400, {"error": "invalid_request"})
            return
        raw_body = b""
        raw_len = self.headers.get("Content-Length", "0").strip()
        if raw_len:
            if not raw_len.isdigit():
                self._send_json(400, {"error": "invalid_length"})
                return
            size = int(raw_len)
            if size > 1024:
                self._send_json(413, {"error": "payload_too_large"})
                return
            if size > 0:
                try:
                    self.connection.settimeout(3)
                    raw_body = self.rfile.read(size)
                except TimeoutError:
                    self._send_json(400, {"error": "timeout"})
                    return
        requested_profile = ""
        if raw_body.strip():
            try:
                parsed_body = json.loads(raw_body.decode("utf-8"))
            except (UnicodeDecodeError, ValueError):
                self._send_json(400, {"error": "invalid_json"})
                return
            if isinstance(parsed_body, dict) and parsed_body.get("profile") is not None:
                cand = str(parsed_body.get("profile") or "").strip().lower()
                if cand not in PROFILE_DEFAULTS:
                    self._send_json(400, {"error": "invalid_profile"})
                    return
                requested_profile = cand

        no_auto_link = bool(getattr(self.server, "no_auto_link", self.no_auto_link))
        evi_home = getattr(self.server, "evi_home", self.evi_home)
        node_origin = str(getattr(self.server, "node_origin", self.node_origin) or DEFAULT_NODE_ORIGIN)
        allow_switch = bool(getattr(self.server, "allow_profile_switch", self.allow_profile_switch))
        resolved_profile = str(getattr(self.server, "default_profile", self.default_profile) or "personal")

        if no_auto_link or not isinstance(evi_home, Path):
            self._send_json(404, {"available": False})
            return
        if requested_profile:
            if allow_switch:
                _, default_port = PROFILE_DEFAULTS[requested_profile]
                evi_home = profile_home(requested_profile)
                node_origin = infer_node_origin(evi_home, fallback_port=default_port)
                resolved_profile = requested_profile
            elif requested_profile != resolved_profile:
                self._send_json(404, {"available": False})
                return
        token = read_ui_token(evi_home)
        if not token:
            self._send_json(404, {"available": False})
            return
        self._send_json(200, {"origin": node_origin, "token": token, "profile": resolved_profile})

    def do_POST(self) -> None:
        if self.path == BOOTSTRAP_PATH:
            self._handle_bootstrap()
            return
        trace = getattr(self.server, "trace", self.trace)
        if not trace or self.path != TRACE_PATH:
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
            trace.info(row)
        self.send_response(204)
        self.end_headers()

    def end_headers(self) -> None:
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
        clean_p = self.path.split("?", 1)[0]
        if clean_p.endswith("hud.html"):
            self.send_header(
                "Content-Security-Policy",
                "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; "
                "img-src 'self' data: blob:; connect-src 'self' http://127.0.0.1:* http://localhost:* https:; "
                "frame-ancestors 'none'; base-uri 'none'",
            )
        elif clean_p in {"/", "/index.html"}:
            self.send_header(
                "Content-Security-Policy",
                "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; "
                "font-src 'self' data:; worker-src 'self' blob:; frame-src 'self' blob:; "
                "manifest-src 'self'; "
                "connect-src 'self' http://127.0.0.1:* http://localhost:* ws://127.0.0.1:* ws://localhost:* https: wss:; "
                "form-action 'none'; frame-ancestors 'none'; base-uri 'none'",
            )
        super().end_headers()

    def log_message(self, format: str, *args: object) -> None:
        return


class _SafeUIDailyRotatingHandler(logging.handlers.TimedRotatingFileHandler):
    """UTC midnight rotating UI metadata log handler with 7-day retention, 0600 mode, and daily byte cap."""

    def __init__(self, path: Path, *, backup_count: int = 7, max_daily_bytes: int = 8 * 1024 * 1024) -> None:
        self._log_path = path
        self._max_daily_bytes = max_daily_bytes
        if path.is_symlink():
            raise ValueError(f"Refusing to log to symlink: {path}")
        super().__init__(
            str(path),
            when="midnight",
            interval=1,
            backupCount=backup_count,
            encoding="utf-8",
            utc=True,
        )
        with contextlib.suppress(OSError):
            path.chmod(0o600)

    def _open(self) -> object:
        if self._log_path.is_symlink():
            raise ValueError(f"Refusing to log to symlink: {self._log_path}")
        stream = super()._open()
        with contextlib.suppress(OSError):
            self._log_path.chmod(0o600)
        return stream

    def emit(self, record: logging.LogRecord) -> None:
        try:
            if self._log_path.exists() and self._log_path.stat().st_size >= self._max_daily_bytes:
                return
        except OSError:
            return
        super().emit(record)


def create_server(
    port: int,
    *,
    evi_home: Path,
    no_auto_link: bool = False,
    node_origin: str = DEFAULT_NODE_ORIGIN,
    trace: logging.Logger | None = None,
    allow_profile_switch: bool = False,
    default_profile: str = "personal",
) -> http.server.ThreadingHTTPServer:
    handler = functools.partial(_HUDHandler, directory=str(ROOT))
    server = http.server.ThreadingHTTPServer(("127.0.0.1", port), handler)
    server.evi_home = evi_home  # type: ignore[attr-defined]
    server.no_auto_link = no_auto_link  # type: ignore[attr-defined]
    server.node_origin = node_origin  # type: ignore[attr-defined]
    server.trace = trace  # type: ignore[attr-defined]
    server.allow_profile_switch = allow_profile_switch  # type: ignore[attr-defined]
    server.default_profile = default_profile  # type: ignore[attr-defined]
    return server


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Serve EVI Active Space locally on 127.0.0.1.")
    parser.add_argument("--port", type=int, default=8787, help="Loopback port (default: 8787)")
    parser.add_argument("--open", action="store_true", help="Open the HUD in the default browser")
    parser.add_argument(
        "--verbose",
        "-verbose",
        action="store_true",
        help="Print UI log location (7-day rotated EVI_HOME/logs/evi-ui-log.txt is enabled by default)",
    )
    parser.add_argument(
        "--no-ui-log",
        action="store_true",
        help="Disable automatic local UI metadata logging to EVI_HOME/logs/evi-ui-log.txt",
    )
    parser.add_argument(
        "--evi-home",
        default="",
        help="EVI home directory (defaults to EVI_HOME or remembered default node)",
    )
    prof_group = parser.add_mutually_exclusive_group()
    prof_group.add_argument(
        "--personal",
        dest="profile",
        action="store_const",
        const="personal",
        default="",
        help="Target the Personal node (~/.evi · port 7700)",
    )
    prof_group.add_argument(
        "--work",
        dest="profile",
        action="store_const",
        const="work",
        default="",
        help="Target the Work node (~/.evi-work · port 7701)",
    )
    parser.add_argument(
        "--no-auto-link",
        action="store_true",
        help="Disable automatic local loopback session bootstrap via /_ui/bootstrap",
    )
    parser.add_argument(
        "--node",
        default="",
        help="Optional EVI UI API base URL to pre-fill and bootstrap (e.g. http://127.0.0.1:7700)",
    )
    args = parser.parse_args(argv)
    if not (1 <= args.port <= 65535):
        print("Error: --port must be in 1..65535", file=sys.stderr)
        return 2
    if args.evi_home and args.profile:
        print("Error: cannot combine --evi-home with --personal/--work", file=sys.stderr)
        return 2

    explicit_home = bool(args.evi_home or os.environ.get("EVI_HOME", "").strip())
    if args.profile:
        chosen_profile = args.profile
        evi_home = profile_home(chosen_profile)
        fallback_port = PROFILE_DEFAULTS[chosen_profile][1]
    elif explicit_home:
        evi_home = Path(args.evi_home or os.environ.get("EVI_HOME", "")).expanduser().resolve()
        chosen_profile = "work" if evi_home == profile_home("work") else "personal"
        fallback_port = PROFILE_DEFAULTS[chosen_profile][1]
    else:
        chosen_profile = read_default_node_profile()
        evi_home = profile_home(chosen_profile)
        fallback_port = PROFILE_DEFAULTS[chosen_profile][1]

    try:
        node_origin = (
            validate_node_origin(args.node)
            if args.node.strip()
            else infer_node_origin(evi_home, fallback_port=fallback_port)
        )
    except ValueError as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 2

    logger: logging.Logger | None = None
    if not args.no_ui_log:
        logs = evi_home / "logs"
        if logs.is_relative_to(ROOT):
            parser.error("Choose an EVI_HOME outside the static asset directory")
        if logs.is_symlink():
            parser.error("Refusing to log inside a symlink directory")
        logs.mkdir(mode=0o700, parents=True, exist_ok=True)
        path = logs / "evi-ui-log.txt"
        if path.is_symlink():
            parser.error("Refusing to log to a symlink")
        logger = logging.getLogger("evi.ui")
        logger.setLevel(logging.INFO)
        logger.propagate = False
        for old_handler in list(logger.handlers):
            logger.removeHandler(old_handler)
            old_handler.close()
        handler = _SafeUIDailyRotatingHandler(path, backup_count=7, max_daily_bytes=8 * 1024 * 1024)
        logger.addHandler(handler)
        _HUDHandler.trace = logger
        if args.verbose:
            print(f"UI log: {path}", flush=True)
    else:
        _HUDHandler.trace = None

    try:
        server = create_server(
            args.port,
            evi_home=evi_home,
            no_auto_link=bool(args.no_auto_link),
            node_origin=node_origin,
            trace=logger,
            allow_profile_switch=not (explicit_home or bool(args.profile) or bool(args.node.strip())),
            default_profile=chosen_profile,
        )
    except OSError as exc:
        if exc.errno == errno.EADDRINUSE:
            print(
                f"Error: 127.0.0.1:{args.port} is already in use. "
                "Stop the existing EVI-ui instance (e.g. `evi-app stop`) or pass --port.",
                file=sys.stderr,
            )
        else:
            print(f"Error: failed to bind 127.0.0.1:{args.port}: {exc}", file=sys.stderr)
        return 1

    ui_pid_path: Path | None = None
    try:
        rt_dir = evi_home / "runtime"
        if not rt_dir.is_symlink():
            rt_dir.mkdir(mode=0o700, parents=True, exist_ok=True)
            cand = rt_dir / "ui.pid"
            if not cand.is_symlink():
                payload = json.dumps({"pid": os.getpid(), "port": int(server.server_address[1])}) + "\n"
                fd = os.open(cand, os.O_WRONLY | os.O_CREAT | os.O_TRUNC | getattr(os, "O_NOFOLLOW", 0), 0o600)
                with os.fdopen(fd, "w", encoding="utf-8") as fh:
                    fh.write(payload)
                ui_pid_path = cand
    except OSError:
        ui_pid_path = None

    stop_started = threading.Event()

    def _request_shutdown(*_args: object) -> None:
        if stop_started.is_set():
            return
        stop_started.set()
        threading.Thread(target=server.shutdown, daemon=True).start()

    signal.signal(signal.SIGTERM, _request_shutdown)
    signal.signal(signal.SIGINT, _request_shutdown)
    if hasattr(signal, "SIGHUP"):
        signal.signal(signal.SIGHUP, _request_shutdown)
    if logger:
        logger.info(
            json.dumps(
                {
                    "ts": datetime.datetime.now(datetime.UTC).isoformat(timespec="milliseconds"),
                    "kind": "server_start",
                },
                separators=(",", ":"),
            )
        )
    url = f"http://127.0.0.1:{args.port}/"
    if args.node.strip():
        url += "?" + urlencode({"node": node_origin})

    print(f"EVI Active Space listening on {url}", flush=True)
    if args.no_auto_link:
        print("  Auto-link: disabled (--no-auto-link)", flush=True)
        print("  1. Start EVI UI API:  evi up --ui", flush=True)
        print("  2. Read session token:    cat ~/.evi/runtime/ui.token", flush=True)
        print("  3. Paste the token and click Link node (token kept in RAM only).", flush=True)
    else:
        print("  Auto-link: enabled on same-origin loopback (token kept in RAM only)", flush=True)
        print("  Start EVI UI API:  evi up --ui", flush=True)
    if args.open and not _open_browser(url):
        print(f"  Could not auto-open browser. Open manually: {url}", flush=True)
    try:
        server.serve_forever(poll_interval=0.2)
    except KeyboardInterrupt:
        print("\nStopped EVI-ui.", flush=True)
    finally:
        server.server_close()
        if ui_pid_path is not None:
            with contextlib.suppress(OSError):
                if ui_pid_path.is_file() and f'"pid": {os.getpid()}' in ui_pid_path.read_text(encoding="utf-8"):
                    ui_pid_path.unlink(missing_ok=True)
    return 0


if __name__ == "__main__":
    os.umask(0o077)
    raise SystemExit(main())
