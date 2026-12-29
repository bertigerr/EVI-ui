import { trace } from "./trace.js";

// UI API v1 client. A session owns all in-flight requests, including the SSE event stream.
// Tokens live exclusively in closure memory and are wiped on close().

export function nodeOrigin(address) {
  const url = new URL(address);
  const local = ["127.0.0.1", "localhost"].includes(url.hostname);
  if (
    !(url.protocol === "https:" || (local && url.protocol === "http:")) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== "/"
  ) {
    throw new Error("Use a loopback HTTP or trusted HTTPS origin without a path or credentials.");
  }
  return url.origin;
}

function traceRoute(path) {
  const clean = path.split("?", 1)[0];
  if (
    clean === "chat/cancel" ||
    clean === "client/surface" ||
    clean === "egress/grant" ||
    clean === "models/probe" ||
    clean === "models/select" ||
    clean === "setup/complete" ||
    clean === "setup/chatgpt/start" ||
    clean === "setup/chatgpt/poll" ||
    clean === "skills/run" ||
    clean === "skills/distill" ||
    clean === "skills/share" ||
    clean === "workbenches/install" ||
    clean === "workbenches/create" ||
    clean === "workbenches/mount" ||
    clean === "session/rotate" ||
    clean === "security" ||
    clean === "security/reset" ||
    clean === "files/tree" ||
    clean === "files/read" ||
    clean === "files/raw" ||
    clean === "files/write" ||
    clean === "terminal/sessions" ||
    clean === "browser/tabs"
  ) {
    return clean;
  }
  return clean.split("/", 1)[0];
}

export function link(origin, initialToken) {
  let token = initialToken;
  const controller = new AbortController();
  const { signal } = controller;

  async function request(path, body) {
    const headers = { Authorization: "Bearer " + token };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    const start = performance.now();
    let response;
    try {
      response = await fetch(origin + "/api/v1/" + path, {
        method: body !== undefined ? "POST" : "GET",
        body: body !== undefined ? JSON.stringify(body) : undefined,
        headers,
        signal,
        credentials: "omit",
        redirect: "error",
        cache: "no-store",
        referrerPolicy: "no-referrer",
      });
    } finally {
      trace("api", {
        route: traceRoute(path),
        status: response?.status || 0,
        ms: Math.round(performance.now() - start),
      });
    }
    if (!response.ok) {
      let detail = "";
      let parsed = null;
      try {
        parsed = await response.json();
        if (parsed && typeof parsed.message === "string") detail = parsed.message;
      } catch { /* Ignore non-JSON error body. */ }
      const message =
        response.status === 401
          ? "Invalid or expired session token."
          : response.status === 403 && parsed?.error !== "security_locked"
            ? "This UI origin is not allowed by the node."
            : detail || "Node returned HTTP " + response.status + ".";
      throw Object.assign(new Error(message), {
        status: response.status,
        code: typeof parsed?.error === "string" ? parsed.error : "",
        relaxations: Array.isArray(parsed?.relaxations) ? parsed.relaxations : undefined,
      });
    }
    return response;
  }

  // Fetch + ReadableStream instead of EventSource so Bearer tokens never enter URLs.
  async function events(consume) {
    const res = await request("events");
    if (!res.headers.get("content-type")?.startsWith("text/event-stream")) {
      throw new Error("Expected an EVI event stream. Check the node URL.");
    }
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = "";
    let started = 0;
    let eventId;
    let firstText = false;
    let firstThinking = false;
    try {
      while (!signal.aborted) {
        const { value, done } = await reader.read();
        if (done) return;
        buffer += value;
        const frames = buffer.split(/\r?\n\r?\n/);
        buffer = frames.pop();
        for (const frame of frames) {
          if (signal.aborted) return;
          const lines = frame.split(/\r?\n/);
          const event = lines.find(line => line.startsWith("event:"))?.slice(6).trim();
          const data = lines
            .filter(line => line.startsWith("data:"))
            .map(line => line.slice(5))
            .join("\n");
          if (!event || !data) continue;
          const payload = JSON.parse(data);
          if (event === "turn_start") {
            started = performance.now();
            eventId = Number.isSafeInteger(payload.event_id) ? payload.event_id : undefined;
            firstText = true;
            firstThinking = true;
          }
          if (event === "thinking_delta" && firstThinking) {
            trace("thinking_delta", { event_id: eventId, ms: Math.round(performance.now() - started) });
            firstThinking = false;
          } else if (event === "text_delta" && firstText) {
            trace("first_text", { event_id: eventId, ms: Math.round(performance.now() - started) });
            firstText = false;
          } else if (
            [
              "turn_start",
              "tool_start",
              "tool_end",
              "turn_error",
              "turn_done",
              "snapshot",
              "epoch_rotated",
              "model_switched",
              "setup_completed",
              "config_reloaded",
            ].includes(event)
          ) {
            if (event !== "config_reloaded" || !document.hidden) {
              trace(event, {
                event_id: Number.isSafeInteger(payload.event_id) ? payload.event_id : undefined,
                ms: started ? Math.round(performance.now() - started) : 0,
              });
            }
            if (event === "turn_error" || event === "turn_done") started = 0;
          }
          consume(event, payload);
        }
      }
    } finally {
      if (!signal.aborted) trace("stream_closed");
      await reader.cancel().catch(() => {});
    }
  }

  return {
    origin,
    signal,
    events,
    async api(path, body) {
      return (await request(path, body)).json();
    },
    async apiBlob(path) {
      const res = await request(path);
      return {
        blob: await res.blob(),
        contentType: res.headers.get("content-type") || "application/octet-stream",
      };
    },
    async uploadAttachment(blob, filename) {
      const safeName = String(filename || "attachment.bin").replace(/[\r\n/\\]/g, "_").slice(0, 120) || "attachment.bin";
      const start = performance.now();
      let response;
      try {
        response = await fetch(origin + "/api/v1/attachments", {
          method: "POST",
          body: blob,
          headers: {
            Authorization: "Bearer " + token,
            "Content-Type": blob.type || "application/octet-stream",
            "X-EVI-Filename": safeName,
          },
          signal,
          credentials: "omit",
          redirect: "error",
          cache: "no-store",
          referrerPolicy: "no-referrer",
        });
      } finally {
        trace("api", {
          route: "attachments",
          status: response?.status || 0,
          ms: Math.round(performance.now() - start),
        });
      }
      if (!response.ok) {
        let detail = "";
        try {
          const parsed = await response.json();
          if (parsed && typeof parsed.message === "string") detail = parsed.message;
        } catch { /* ignore */ }
        throw Object.assign(new Error(detail || "Upload failed (HTTP " + response.status + ")."), { status: response.status });
      }
      return response.json();
    },
    wsOrigin() {
      const u = new URL(origin);
      u.protocol = u.protocol === "https:" ? "wss:" : "ws:";
      return u.origin;
    },
    close() {
      token = "";
      controller.abort();
    },
  };
}
