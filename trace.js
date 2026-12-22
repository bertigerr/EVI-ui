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
  addEventListener("error", () => trace("error"));
  addEventListener("unhandledrejection", () => trace("error"));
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
