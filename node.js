import { trace } from "./trace.js";

// UI API v1. A session owns all in-flight requests, including the event stream.
export function nodeOrigin(address) {
  const url = new URL(address);
  const local = ["127.0.0.1", "localhost"].includes(url.hostname);
  if (!(url.protocol === "https:" || (local && url.protocol === "http:")) ||
      url.username || url.password || url.search || url.hash || url.pathname !== "/") {
    throw new Error("Use a loopback HTTP or trusted HTTPS origin without a path or credentials.");
  }
  return url.origin;
}

export function link(origin, token) {
  const controller = new AbortController();
  const { signal } = controller;

  async function request(path, body) {
    const headers = { Authorization: "Bearer " + token };
    if (body) headers["Content-Type"] = "application/json";
    const start = performance.now();
    let response;
    try {
      response = await fetch(origin + "/api/v1/" + path, {
        method: body ? "POST" : "GET",
        body: body ? JSON.stringify(body) : undefined,
        headers, signal, credentials: "omit", redirect: "error", cache: "no-store",
        referrerPolicy: "no-referrer"
      });
    } finally {
      const route = path === "chat/cancel" ? path : path.split(/[/?]/, 1)[0];
      trace("api", {route, status: response?.status || 0, ms: Math.round(performance.now() - start)});
    }
    if (!response.ok) {
      const message = response.status === 401 ? "Invalid or expired session token." :
        response.status === 403 ? "This UI origin is not allowed by the node." :
        "Node returned HTTP " + response.status + ".";
      throw Object.assign(new Error(message), { status: response.status });
    }
    return response;
  }

  // Fetch rather than EventSource: credentials never enter a URL.
  async function events(consume) {
    const res = await request("events");
    if (!res.headers.get("content-type")?.startsWith("text/event-stream")) {
      throw new Error("Expected an EVI event stream. Check the node URL.");
    }
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = "";
    let started = 0, eventId, firstText = false;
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
          const data = lines.filter(line => line.startsWith("data:")).map(line => line.slice(5)).join("\n");
          if (!event || !data) continue;
          const payload = JSON.parse(data);
          if (event === "turn_start") {
            started = performance.now();
            eventId = Number.isSafeInteger(payload.event_id) ? payload.event_id : undefined;
            firstText = true;
          }
          if (event === "text_delta" && firstText) {
            trace("first_text", {event_id: eventId, ms: Math.round(performance.now() - started)});
            firstText = false;
          } else if (["turn_start", "tool_start", "tool_end", "turn_error", "turn_done", "snapshot"].includes(event)) {
            trace(event, {event_id: Number.isSafeInteger(payload.event_id) ? payload.event_id : undefined,
              ms: started ? Math.round(performance.now() - started) : 0});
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
    origin, signal, events,
    async api(path, body) { return (await request(path, body)).json(); },
    close() { token = ""; controller.abort(); }
  };
}
