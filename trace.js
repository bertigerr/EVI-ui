// Optional, same-origin diagnostics. Sends timings only, never content or credentials.
const endpoint = "/_ui/verbose";
const options = {
  credentials: "omit",
  redirect: "error",
  cache: "no-store",
  referrerPolicy: "no-referrer",
};
const batch = [];
let enabled = false;
let timer = 0;

function flush() {
  clearTimeout(timer);
  timer = 0;
  if (!batch.length) return;
  fetch(endpoint, {
    ...options,
    method: "POST",
    keepalive: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(batch.splice(0)),
  }).catch(() => { /* A missing trace collector must not interrupt a session. */ });
}

const SOURCE_RE = /^[A-Za-z0-9._-]+\.(?:js|html)$/;
const ERROR_NAME_RE = /^[A-Za-z]{1,32}$/;

function safeSource(rawUrl) {
  if (typeof rawUrl !== "string" || !rawUrl) return undefined;
  try {
    const parsed = new URL(rawUrl, location.href);
    if (parsed.origin !== location.origin) return undefined;
    const base = parsed.pathname.split("/").pop() || "";
    return SOURCE_RE.test(base) ? base : undefined;
  } catch {
    return undefined;
  }
}

function safeErrorName(raw, fallback) {
  return typeof raw === "string" && ERROR_NAME_RE.test(raw) ? raw : fallback;
}

function stackLocation(stack) {
  if (typeof stack !== "string" || !stack) return {};
  const prefix = location.origin + "/";
  for (const rawLine of stack.split("\n")) {
    const idx = rawLine.indexOf(prefix);
    if (idx < 0) continue;
    const tail = rawLine.slice(idx + prefix.length).replace(/\)+$/, "");
    const match = tail.match(/^([^?#:\s]+\.(?:js|html)):(\d+):(\d+)/);
    if (!match) continue;
    const file = match[1].split("/").pop() || "";
    const [, , lineStr, colStr] = match;
    if (!SOURCE_RE.test(file)) continue;
    const line = Number(lineStr);
    const col = Number(colStr);
    const loc = { source: file };
    if (Number.isSafeInteger(line) && line > 0) loc.line = line;
    if (Number.isSafeInteger(col) && col > 0) loc.col = col;
    return loc;
  }
  return {};
}

export function errorContext(event, fallbackName = "Error") {
  const fields = { error_name: safeErrorName(event?.error?.name, fallbackName) };
  const source = safeSource(event?.filename);
  if (source) fields.source = source;
  if (Number.isSafeInteger(event?.lineno) && event.lineno > 0) fields.line = event.lineno;
  if (Number.isSafeInteger(event?.colno) && event.colno > 0) fields.col = event.colno;
  if (!fields.source && event?.error?.stack) {
    Object.assign(fields, stackLocation(event.error.stack));
  }
  return fields;
}

function rejectionContext(event) {
  const reason = event?.reason;
  const fields = { error_name: safeErrorName(reason?.name, "UnhandledRejection") };
  if (reason?.stack) Object.assign(fields, stackLocation(reason.stack));
  return fields;
}

export function trace(kind, fields = {}) {
  if (!enabled) return;
  batch.push({ kind, at: Date.now(), ...fields });
  if (batch.length >= 24) flush();
  else if (!timer) timer = setTimeout(flush, 1500);
}

function observe() {
  let metrics = {};
  const max = (key, value) => {
    metrics[key] = Math.max(metrics[key] || 0, Math.round(value));
  };
  function watch(type, count, peak) {
    if (!window.PerformanceObserver?.supportedEntryTypes?.includes(type)) return;
    new PerformanceObserver(list => {
      if (document.hidden) return;
      for (const entry of list.getEntries()) {
        metrics[count] = (metrics[count] || 0) + 1;
        max(peak, entry.duration);
      }
    }).observe({ type });
  }
  watch("longtask", "long_tasks", "max_task_ms");
  watch("long-animation-frame", "slow_frames", "max_frame_ms");
  for (const name of ["pointerdown", "keydown"]) {
    addEventListener(name, e => max("max_input_ms", performance.now() - e.timeStamp), {
      capture: true,
      passive: true,
    });
  }
  addEventListener("error", e => {
    trace("error", errorContext(e, "Error"));
    flush();
  });
  addEventListener("unhandledrejection", e => {
    trace("error", rejectionContext(e));
    flush();
  });
  const screen = () => {
    const animateBox = document.getElementById("animate");
    return {
      width: innerWidth,
      height: innerHeight,
      moving: Number(Boolean(animateBox?.checked) && !matchMedia("(prefers-reduced-motion: reduce)").matches),
    };
  };
  function report() {
    trace("perf", { ...screen(), ...metrics });
    metrics = {};
    flush();
  }
  setInterval(() => {
    if (!document.hidden) report();
  }, 15000);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) report();
  });
  addEventListener("pagehide", flush);
  trace("open", screen());
  flush();
}

if (["127.0.0.1", "localhost"].includes(location.hostname)) {
  fetch(endpoint, options)
    .then(res => {
      enabled = res.status === 204;
      if (enabled) observe();
    })
    .catch(() => { /* Static-only hosting has no collector. */ });
}
