// Main-thread coordinator for static contours, paper grain, glass beam highlights,
// live chat signal ribbon, and the off-thread terrain Web Worker.
import { $, clamp } from "./dom.js";
import { terrain } from "./terrain.js";
import { errorContext, trace } from "./trace.js";

const { sin, cos, PI, exp } = Math;
const bell = x => exp(-x * x);
const fade = x => {
  const c = clamp(x);
  return c * c * (3 - 2 * c);
};

function initGrain() {
  const grain = $("grain");
  if (!grain) return;
  const tile = document.createElement("canvas");
  tile.width = tile.height = 160;
  const c = tile.getContext("2d");
  const img = c.createImageData(160, 160);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = Math.random();
    img.data[i] = img.data[i + 1] = img.data[i + 2] = n > 0.5 ? 255 : 0;
    img.data[i + 3] = Math.abs(n - 0.5) * 95;
  }
  c.putImageData(img, 0, 0);
  grain.style.backgroundImage = "url(" + tile.toDataURL() + ")";
}

function drawContours(node, lineColor, isLight) {
  const rect = node.getBoundingClientRect();
  const w = rect.width;
  const h = rect.height;
  if (!w || !h) return;
  const d = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(6000000 / (w * h)));
  node.width = Math.max(1, Math.round(w * d));
  node.height = Math.max(1, Math.round(h * d));
  const ctx = node.getContext("2d");
  ctx.setTransform(node.width / w, 0, 0, node.height / h, 0, 0);
  ctx.clearRect(0, 0, w, h);

  const unit = clamp(w / 1080, 0.72, 2.4);
  const ink = ctx.createLinearGradient(0, 0, w, 0);
  if (isLight) {
    ink.addColorStop(0.14, "#49648000");
    ink.addColorStop(0.36, "#49648088");
    ink.addColorStop(0.52, "#4964809e");
    ink.addColorStop(0.72, "#49648024");
    ink.addColorStop(0.86, "#49648000");
  } else {
    ink.addColorStop(0.14, "#a8bdd900");
    ink.addColorStop(0.36, "#a8bdd99c");
    ink.addColorStop(0.52, "#a8bdd9b2");
    ink.addColorStop(0.72, "#a8bdd924");
    ink.addColorStop(0.86, "#a8bdd900");
  }
  ctx.strokeStyle = ink;
  for (let k = 0; k < 29; k++) {
    const z = k / 27;
    ctx.beginPath();
    for (let i = 0; i <= 580; i++) {
      const t = i / 580;
      const u = 0.135 + 0.735 * t;
      const x = u + 0.012 * sin(25 * u + 6 * z) + 0.005 * sin(65 * u - 3 * z) + 0.002 * cos(125 * u + 1.5 * z);
      const arc = 0.38 * bell((u - 0.505) / 0.102) + 0.205 * bell((u - 0.32) / 0.069) + 0.303 * bell((u - 0.708) / 0.081);
      const fold = 0.025 * sin(85 * u + 2 * z) + 0.019 * sin(39 * u + 7 * z) + 0.006 * sin(157 * u + z) + 0.004 * sin(260 * u);
      const y = arc * (0.8 + 0.28 * cos(z * 4.5)) - 0.055 - 0.52 * z + fold + 0.032 * sin(51 * u + 4 * z);
      ctx.lineTo(x * w, y * h);
    }
    ctx.lineWidth = (k % 5 === 0 ? 0.97 : 0.68) * unit;
    ctx.globalAlpha = (k % 5 === 0 ? 0.53 : 0.36) * (1 - z * 0.6);
    ctx.stroke();
  }
  ctx.globalAlpha = 0.53;
  ctx.lineWidth = unit * 0.86;
  ctx.strokeStyle = lineColor || "#b7c8df";
  for (const [u, v] of [[0.335, 0.14], [0.426, 0.125], [0.596, 0.211], [0.699, 0.074]]) {
    const x = u * w;
    const y = v * h;
    const a = 3.45 * unit;
    ctx.beginPath();
    ctx.moveTo(x - a, y);
    ctx.lineTo(x + a, y);
    ctx.moveTo(x, y - a);
    ctx.lineTo(x, y + a);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

function paintSignalRibbon(canvas, t, accent) {
  const c = canvas.getContext("2d");
  if (!c) return;
  c.clearRect(0, 0, canvas.width, canvas.height);
  c.fillStyle = accent;
  for (let i = 0; i < 27; i++) {
    const u = i / 26;
    const weight = sin(PI * u);
    const x = canvas.width / 2 + (i - 13) * 8.75;
    const y = canvas.height / 2 + weight * (18 * sin(9 * u - t) + 9 * cos(14 * u + 1.3 * t));
    const crest = 0.5 + 0.5 * sin(7 * u - t);
    for (let j = -2; j <= 2; j++) {
      c.globalAlpha = (0.46 + 0.54 * crest) * (1 - Math.abs(j) * 0.25) * (0.3 + 0.7 * fade(3 * weight));
      c.beginPath();
      c.arc(x, y + j * (5 + weight * (5 + 2 * cos(t + 7 * u))), 2.1 + 1.6 * crest, 0, 2 * PI);
      c.fill();
    }
  }
  c.globalAlpha = 1;
}

export function createField() {
  initGrain();
  const terrainEl = $("terrain");
  const contoursEl = $("contours");
  const dotsEl = $("dots");
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");

  let send;
  if (dotsEl.transferControlToOffscreen && window.Worker) {
    const worker = new Worker(new URL("./terrain.js", import.meta.url), { type: "module" });
    worker.onerror = e => trace("worker_error", errorContext(e, "WorkerError"));
    const surface = dotsEl.transferControlToOffscreen();
    worker.postMessage({ surface }, [surface]);
    send = data => worker.postMessage(data);
  } else {
    send = terrain(dotsEl, true);
  }

  let visual = {
    pattern: "field",
    density: 125,
    dotSize: 100,
    still: 32,
    wind: 65,
    evolution: 1,
    tempo: 9,
    reveal: 72,
    animate: !reduce.matches,
    color: "#c4d6eb",
    line: "#b7c8df",
    accent: "#f1ce65",
    light: false,
  };
  let signalNode = null;
  let sortieRunning = false;
  let ribbonRaf = 0;
  let ribbonPrev = 0;
  let ribbonBeat = 0;
  let visible = true;

  function syncAnchors() {
    const dotsRect = dotsEl.getBoundingClientRect();
    let signalVisible = false;
    let tx = 0;
    let ty = 0;
    if (signalNode && signalNode.isConnected) {
      const spot = signalNode.getBoundingClientRect();
      const thread = $("thread")?.getBoundingClientRect();
      const y = spot.y + spot.height / 2;
      if (spot.width > 0 && thread && y >= thread.top && y <= thread.bottom && terrainEl.parentNode === document.body) {
        signalVisible = true;
        tx = spot.x + spot.width / 2 - dotsRect.left;
        ty = y - dotsRect.top;
      }
    }
    const sortiePanel = $("Sortie");
    const sortieTab = document.querySelector('.rail [data-panel="Sortie"]');
    const anchor = sortiePanel && !sortiePanel.hidden ? sortiePanel : sortieTab;
    const box = sortieRunning && anchor ? anchor.getBoundingClientRect() : null;
    send({
      signalVisible,
      tx,
      ty,
      sortieRunning: Boolean(sortieRunning && box && box.width > 0),
      sx: box ? box.left - dotsRect.left : 0,
      sy: box ? box.top + box.height / 2 - dotsRect.top : 0,
    });
  }

  function stepRibbon(now) {
    ribbonRaf = 0;
    if (!signalNode || !signalNode.isConnected || document.hidden) {
      ribbonPrev = 0;
      return;
    }
    const dt = ribbonPrev ? Math.min((now - ribbonPrev) / 1000, 0.08) : 0.032;
    ribbonPrev = now;
    if (visual.animate && !reduce.matches) {
      ribbonBeat = (ribbonBeat + dt * 2.9) % (20 * PI);
    }
    paintSignalRibbon(signalNode, ribbonBeat, visual.accent);
    if (visual.animate && !reduce.matches) {
      ribbonRaf = requestAnimationFrame(stepRibbon);
    }
  }

  function scheduleRibbon() {
    if (ribbonRaf || !signalNode || !signalNode.isConnected || document.hidden) return;
    ribbonRaf = requestAnimationFrame(stepRibbon);
  }

  function rebuild() {
    const rect = terrainEl.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    drawContours(contoursEl, visual.line, visual.light);
    send({
      ...visual,
      width: rect.width,
      height: rect.height,
      ratio: window.devicePixelRatio || 1,
      focus: document.body.classList.contains("focus"),
      hidden: document.hidden || !visible,
    });
    syncAnchors();
  }

  let pointerPending = false;
  let lastPointer = null;
  function sendPointer(value) {
    if (!visual.animate || reduce.matches) return;
    lastPointer = value;
    if (pointerPending) return;
    pointerPending = true;
    requestAnimationFrame(() => {
      pointerPending = false;
      send({ pointer: lastPointer });
    });
  }

  function handlePointer(e) {
    const r = dotsEl.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    if (x >= 0 && x <= r.width && y >= 0 && y <= r.height) {
      sendPointer([x, y]);
    } else {
      sendPointer(null);
    }
    if (e.pointerType === "mouse" && document.body.classList.contains("glass") && !reduce.matches) {
      const pane = e.target.closest(".slot, .rail button, .event, .ob-card");
      if (pane) {
        const box = pane.getBoundingClientRect();
        pane.style.setProperty("--beam", e.clientX - box.x + "px " + (e.clientY - box.y) + "px");
      }
    }
  }

  document.body.addEventListener("pointermove", handlePointer, { passive: true });
  document.body.addEventListener("pointerdown", handlePointer, { passive: true });
  document.body.addEventListener("pointerup", e => {
    if (e.pointerType !== "mouse") sendPointer(null);
  }, { passive: true });
  for (const name of ["pointerleave", "pointercancel"]) {
    document.body.addEventListener(name, () => sendPointer(null), { passive: true });
  }
  window.addEventListener("blur", () => sendPointer(null));
  document.addEventListener("visibilitychange", () => {
    sendPointer(null);
    send({ hidden: document.hidden || !visible });
    if (!document.hidden) scheduleRibbon();
  });

  new ResizeObserver(rebuild).observe(terrainEl);
  new IntersectionObserver(entries => {
    visible = entries[0]?.isIntersecting !== false;
    if (!visible) sendPointer(null);
    send({ hidden: document.hidden || !visible });
  }).observe(terrainEl);

  return {
    update(nextVisual) {
      visual = { ...visual, ...nextVisual };
      rebuild();
      if (signalNode && signalNode.isConnected) {
        paintSignalRibbon(signalNode, ribbonBeat, visual.accent);
        scheduleRibbon();
      }
    },
    setSignal(canvas) {
      signalNode = canvas || null;
      if (!signalNode && ribbonRaf) {
        cancelAnimationFrame(ribbonRaf);
        ribbonRaf = 0;
        ribbonPrev = 0;
      }
      syncAnchors();
      if (signalNode) {
        paintSignalRibbon(signalNode, ribbonBeat, visual.accent);
        scheduleRibbon();
      }
    },
    setSortieRunning(running) {
      sortieRunning = Boolean(running);
      syncAnchors();
    },
    syncAnchors,
    rebuild,
  };
}
