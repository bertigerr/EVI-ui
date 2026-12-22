// Off-thread procedural terrain renderer (Living field B-spline weave + Original ridge).
// Runs in a module Web Worker via OffscreenCanvas, with main-thread fallback.

const { sin, cos, PI, exp, min, max, sqrt, ceil, round } = Math;
const clamp = (x, lo = 0, hi = 1) => min(hi, max(lo, x));
const bell = x => exp(-x * x);
const fade = x => {
  const c = clamp(x);
  return c * c * (3 - 2 * c);
};

export function terrain(canvas, fallback = false) {
  const ctx = canvas.getContext("2d");
  const state = {
    width: 0,
    height: 0,
    ratio: 1,
    pattern: "field",
    density: 125,
    dotSize: 100,
    still: 32,
    wind: 65,
    evolution: 1,
    tempo: 9,
    reveal: 72,
    animate: true,
    focus: false,
    hidden: true,
    color: "#c4d6eb",
    accent: "#f1ce65",
    pointer: null,
    lastMove: 0,
    signalVisible: false,
    tx: 0,
    ty: 0,
    sortieRunning: false,
    sx: 0,
    sy: 0,
  };

  const cloth = {
    path: [Array.from({ length: 3 }, () => Math.random() * 2 * PI)],
    t: 0,
  };
  function extendFolds() {
    const start = cloth.path.at(-1);
    const turn = start.map(() => (2 * Math.random() - 1) * PI);
    for (let i = 1; i <= 3; i++) {
      cloth.path.push(start.map((angle, k) => angle + (turn[k] * i) / 3));
    }
  }
  extendFolds();

  const field = {
    points: [],
    evolve: null,
    unit: 1,
    phase: 0,
    hover: 0,
    x: 0,
    y: 0,
    inside: false,
    attention: 0,
    beat: 0,
  };
  const sortie = { power: 0, cycle: 0, x: 0, y: 0 };

  let timer = 0;
  let previous = 0;

  function dotSpacing(pitch) {
    return pitch * sqrt(100 / clamp(state.density, 50, 180));
  }

  function weave(w, h, unit) {
    const points = [];
    const pitch = max(7.2 * unit, sqrt((w * h) / (fallback ? 14000 : 21000)));
    const step = dotSpacing(pitch);
    const cols = ceil(w / step);
    const rows = ceil(h / step);
    const marginY = ceil(0.09 * rows);
    const marginX = ceil(0.09 * cols);
    for (let j = -marginY; j < rows * 1.09; j++) {
      const v = j / rows;
      for (let i = -marginX; i < cols * 1.09; i++) {
        const u = i / cols;
        const phase = 6 * u - 3.1 * v + 0.85 * sin(8 * u + 1.9 * v);
        points.push({ u, v, x: 0, y: 0, r: 0, alpha: 0, s: sin(phase), c: cos(phase), pressure: 0, shear: 0 });
      }
    }

    function sample([a, b, d], out) {
      let k = 0;
      for (const { u, v } of points) {
        const x = u + 0.041 * sin(5.5 * u + 4 * v + a) + 0.014 * cos(12 * u - 5 * v + b) + 0.019 * sin(8 * v - 3 * u + d);
        const swell = 0.107 * sin(7 * x + 3 * v + a) + 0.056 * cos(15 * x - 3 * v + b) + 0.035 * sin(10 * v + 5 * x + d);
        const y = v + sin(PI * v) * (swell - 0.22 * (x - 0.5)) + 0.023 * sin(10 * x + 7 * v + b);
        const ridge = bell((v - 0.52 + 0.105 * sin(6 * x + b)) / 0.185);
        const drift = bell((v - 0.82 + 0.16 * sin(8 * x + a)) / 0.14);
        const light = 0.5 + 0.5 * cos(10 * x - 4 * v + d);
        const crest = clamp(0.15 + 0.65 * ridge + 0.36 * drift + 0.25 * light);
        const quiet = 1 - 0.68 * bell((x - 0.42) / 0.16) * bell((y - 0.37) / 0.24);
        out[k++] = x * w;
        out[k++] = y * h;
        out[k++] = pitch * (0.087 + 0.129 * crest);
        out[k++] = quiet * (0.19 + 0.57 * crest + 0.19 * ridge * light);
      }
      return out;
    }

    const poses = cloth.path.slice(0, 3).map(f => sample(f, new Float32Array(4 * points.length)));
    field.evolve = dt => {
      cloth.t += dt / 8;
      if (cloth.t >= 1) {
        cloth.t -= 1;
        cloth.path.shift();
        if (cloth.path.length < 3) extendFolds();
        poses.push(sample(cloth.path[2], poses.shift()));
      }
      const [a, b, c] = poses;
      const t = cloth.t;
      const l = 0.5 * (1 - t) * (1 - t);
      const r = 0.5 * t * t;
      const m = 1 - l - r;
      let k = 0;
      for (const p of points) {
        p.x = a[k] * l + b[k] * m + c[k] * r; k++;
        p.y = a[k] * l + b[k] * m + c[k] * r; k++;
        p.r = a[k] * l + b[k] * m + c[k] * r; k++;
        p.alpha = a[k] * l + b[k] * m + c[k] * r; k++;
      }
    };
    field.evolve(0);
    return points;
  }

  function ridge(w, h, unit) {
    const full = state.focus;
    const pitch = max(5.53 * unit, sqrt((w * h) / (fallback ? 10500 : 14500)));
    const step = dotSpacing(pitch);
    const cols = ceil((w * 1.25) / step);
    const rows = ceil((h * 0.94) / step);
    const points = [];
    for (let j = 0; j <= rows; j++) {
      const v = j / rows;
      const z = 2 * v - 1;
      const edge = fade(v * 4.6) * fade((1 - v) * 3.1);
      for (let i = 0; i <= cols; i++) {
        const u = (i / cols) * 1.25 - 0.125;
        const x = u - 0.061 * z + 0.026 * sin(5.2 * u + 3.1 * v) + 0.012 * sin(12 * u + 2.6 * z);
        if (!edge || x < -0.02 || x > 1.02) continue;
        const s = x + 0.063 * sin(v * 4.1 + x * 6) - 0.032 * z;
        const peak = bell((s - 0.496 - 0.04 * z) / 0.153);
        const back = bell((s - 0.866 + 0.063 * z) / 0.177);
        const slope = bell((s - 0.236 + 0.043 * z) / 0.109);
        const ripple = sin(14 * s + v * 5) * 0.045 + sin(25 * s - 3.3 * v) * 0.025;
        const lift = 0.255 * peak + 0.276 * back + 0.124 * slope;
        const relief = 0.61 + (0.245 + 0.167 * x) * z - lift * (1 - 0.37 * z * z) + ripple + 0.096 * sin(8 * x - 5.7 * v) - 0.065 * bell((x - 0.93) / 0.2);
        const y = full
          ? relief
          : 0.64 + 0.1 * sin(x * 5 + 0.6) - 0.205 * x + z * (0.203 + 0.123 * x) - 0.65 * lift * (1 - 0.37 * z * z) + 0.64 * ripple + 0.059 * sin(8 * x - 5.7 * v);
        const crest = clamp(0.19 + 0.45 * peak + 0.36 * back + 0.24 * slope + 0.4 * bell((v - 0.43 - 0.17 * sin(10 * s)) / 0.19));
        const quiet = full ? 1 : (0.26 + 0.74 * fade((x - 0.13) / 0.48)) * (0.2 + 0.8 * fade((0.815 - y) / 0.24));
        const alpha = quiet * edge * (0.49 + 0.51 * crest);
        const radius = max(unit, pitch / 6) * (0.51 + 1.15 * crest) * (0.56 + 0.58 * v);
        const phase = 5.1 * x - 2.85 * v + 1.1 * sin(6.7 * x + 1.8 * v);
        points.push({ x: x * w, y: y * h, r: radius, alpha, s: sin(phase), c: cos(phase), pressure: 0, shear: 0 });
      }
    }
    return points;
  }

  function rebuild() {
    const { width: w, height: h } = state;
    if (!w || !h) return;
    const cap = fallback ? 2400000 : 5200000;
    const dpr = min(state.ratio || 1, 2, sqrt(cap / (w * h)));
    const cw = max(1, round(w * dpr));
    const ch = max(1, round(h * dpr));
    if (canvas.width !== cw || canvas.height !== ch) {
      canvas.width = cw;
      canvas.height = ch;
    }
    ctx.setTransform(cw / w, 0, 0, ch / h, 0, 0);
    const global = state.pattern === "field";
    const unit = global ? clamp(min(w / 1440, h / 810), 0.75, 2.4) : clamp(min(w / 980, h / 550), 0.79, 2.35);
    field.evolve = null;
    field.unit = unit;
    field.points = global ? weave(w, h, unit) : ridge(w, h, unit);
    field.hover = 0;
  }

  function sortieWind(dt, wind, advance) {
    if (!wind) {
      sortie.power = 0;
      return 0;
    }
    const active = state.sortieRunning && state.sx > 0;
    if (active) {
      const follow = sortie.power < 0.01 ? 1 : 1 - exp(-dt / 0.16);
      sortie.x += (state.sx - sortie.x) * follow;
      sortie.y += (state.sy - sortie.y) * follow;
      sortie.cycle = (sortie.cycle + 3.6 * advance) % 1;
    }
    sortie.power += ((active ? 1 : 0) - sortie.power) * (1 - exp(-dt / (active ? 0.28 : 0.2)));
    const u = sortie.cycle;
    return sortie.power < 0.001 ? 0 : wind * sortie.power * fade(6 * u) * fade(2.6 * (1 - u));
  }

  function paint(dt) {
    const { width: w, height: h } = state;
    if (!w || !h || !field.points.length) return;
    const motion = state.animate;
    const global = state.pattern === "field";
    const speed = motion ? state.evolution : 0;
    if (speed && dt && field.evolve) field.evolve(dt * speed);

    if (motion && state.signalVisible) field.beat = (field.beat + dt * 2.9) % (20 * PI);
    const attnTarget = motion && global && state.signalVisible ? 1 : 0;
    field.attention = motion ? field.attention + (attnTarget - field.attention) * (1 - exp(-dt / 0.29)) : 0;

    const interactive = motion && field.inside;
    const visibility = state.still / 100;
    const response = state.reveal / 100;
    const gain = interactive ? response : 0;
    field.hover += (gain - field.hover) * (1 - exp(-dt / (interactive ? 0.11 : 0.32)));
    if (!motion) field.hover = 0;

    const advance = motion ? dt / max(1, state.tempo) : 0;
    field.phase += advance * 2 * PI;
    const t = field.phase;
    const a = motion ? sin(t) : 0;
    const b = motion ? cos(t) : 0;
    const unit = field.unit;
    const radius = clamp(h * 0.37, 70 * unit, 170 * unit);
    const attack = 1 - exp(-dt / 0.066);
    const release = 1 - exp(-dt / 0.245);
    const displacement = min(h * 0.095, 48 * unit);
    const opacity = visibility * (0.94 + 0.08 * a);
    const dotSize = state.dotSize / 100;
    const active = field.hover > 0.001 || interactive;
    const wind = motion && global ? state.wind / 100 : 0;
    const wake = sortieWind(dt, wind, advance);
    const wakeRadius = min(w * 0.18, h * 0.145, 120 * unit);
    const wavefront = 0.04 + sortie.cycle * (1.34 - 0.38 * sortie.cycle);
    const gathering = field.attention > 0.01;
    const reach = unit * 225;

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = state.color || "#c4d6eb";

    for (const p of field.points) {
      let x = p.x;
      let y = p.y;
      let sheen = 0;
      if (wind) {
        const { u, v } = p;
        const gust = wind * max(0, 4 * v * (1 - v)) * (0.77 + 0.23 * sin(5 * u + 4 * v - 0.61 * t));
        const front = 9.6 * u - 5.8 * v - t + 1.3 * sin(4.1 * u + 6.5 * v - 0.43 * t);
        const fold = 2.15 * front + 6 * v - 0.19 * t + 1.45 * sin(5.8 * u + 8 * v - 0.61 * t);
        const lift = sin(front);
        const ripple = sin(fold);
        const slope = 0.72 * cos(front) + 0.44 * cos(fold);
        x += w * gust * (0.012 * slope + 0.005 * ripple);
        y -= h * gust * (0.064 * lift + 0.018 * ripple);
        sheen = gust * (0.37 * lift + 0.88 * max(0, slope) ** 2 - 0.17);
      }
      if (x < -10 * unit || x > w + 10 * unit || y < -10 * unit || y > h + displacement + 10 * unit) continue;

      const wave = a * p.c + b * p.s;
      const dx = x - field.x;
      const dy = y - field.y;
      if (active) {
        const r2 = (dx * dx + dy * dy * 1.24) / (radius * radius);
        const target = r2 < 5 ? gain * exp(-r2 * 1.17) : 0;
        const ease = target > p.pressure ? attack : release;
        p.pressure += (target - p.pressure) * ease;
        p.shear += (0.12 * dx * target - p.shear) * ease;
      } else {
        p.pressure = 0;
        p.shear = 0;
      }
      const q = p.pressure;
      x += (b * p.c - a * p.s) * unit * 1.34 + p.shear;
      y -= displacement * (q + 0.046 * field.hover) + unit * (3.25 * wave + 1.18 * a);
      let strength = opacity * (1 + 0.08 * wave + sheen) + (global ? 0.017 : 0.093) * field.hover + (global ? 0.5 : 0.78) * q;
      let tinted = false;

      if (gathering) {
        const rx = x - state.tx;
        const ry = y - state.ty;
        const dist = (rx * rx + ry * ry) / (reach * reach);
        if (dist < 1) {
          const r = sqrt(dist);
          const ring = (0.5 + 0.5 * cos(r * 14 + field.beat)) * field.attention * fade(1 - r);
          x -= rx * 0.28 * ring;
          y -= ry * 0.28 * ring;
          strength += 0.68 * ring;
          if (r < 0.67) {
            tinted = true;
            ctx.fillStyle = state.accent;
          }
        }
      }

      let pulse = 0;
      if (wake && x <= sortie.x && x > sortie.x - wakeRadius && Math.abs(y - sortie.y) < wakeRadius) {
        const rx = x - sortie.x;
        const ry = y - sortie.y;
        const r = sqrt(rx * rx + ry * ry) / wakeRadius;
        pulse = wake * bell((r - wavefront) / 0.15) * fade(5 * (1 - r));
        const push = (0.115 * pulse) / max(0.15, r);
        x += rx * push;
        y += ry * push;
      }

      ctx.globalAlpha = clamp(p.alpha * strength);
      ctx.beginPath();
      ctx.arc(x, y, max(0.35, p.r * dotSize * (1 + 0.035 * wave + 0.15 * sheen + 0.38 * q + 0.42 * pulse)), 0, 2 * PI);
      ctx.fill();

      if (pulse > 0.005) {
        ctx.fillStyle = state.accent;
        ctx.globalAlpha = clamp(pulse * (0.78 + 0.55 * p.alpha));
        ctx.fill();
        tinted = true;
      }
      if (tinted) ctx.fillStyle = state.color;
    }
    ctx.globalAlpha = 1;
  }

  function step() {
    timer = 0;
    if (state.hidden || !state.width || !state.height) {
      previous = 0;
      return;
    }
    const now = performance.now();
    const dt = previous ? min((now - previous) / 1000, 0.09) : 0.033;
    previous = now;
    paint(dt);
    if (!state.animate) return;
    const cost = performance.now() - now;
    const interactive = field.inside && now - state.lastMove < 450;
    const target = fallback ? 55 : interactive || state.signalVisible || state.sortieRunning ? 22 : 36;
    timer = setTimeout(step, max(cost * 1.8, target - cost));
  }

  function schedule(resetClock = false) {
    if (resetClock) previous = 0;
    if (timer) clearTimeout(timer);
    timer = 0;
    if (state.hidden || !state.width || !state.height) return;
    timer = setTimeout(step, 0);
  }

  return function receive(data) {
    const needRebuild =
      (data.width !== undefined && data.width !== state.width) ||
      (data.height !== undefined && data.height !== state.height) ||
      (data.ratio !== undefined && data.ratio !== state.ratio) ||
      (data.pattern !== undefined && data.pattern !== state.pattern) ||
      (data.density !== undefined && data.density !== state.density) ||
      (data.focus !== undefined && data.focus !== state.focus);

    if ("pointer" in data) {
      if (data.pointer) {
        field.x = data.pointer[0];
        field.y = data.pointer[1];
        field.inside = field.x >= 0 && field.x <= state.width && field.y >= 0 && field.y <= state.height;
        state.lastMove = performance.now();
      } else {
        field.inside = false;
      }
    }

    Object.assign(state, data);
    if (needRebuild) rebuild();
    if (needRebuild || "animate" in data || "hidden" in data || "color" in data || "accent" in data || "still" in data || "dotSize" in data || "wind" in data || "evolution" in data || "tempo" in data || "reveal" in data) {
      if (!state.animate && !state.hidden) {
        paint(0);
      } else {
        schedule(true);
      }
    }
  };
}

if (typeof document === "undefined") {
  self.onmessage = ({ data }) => {
    const receive = terrain(data.surface, false);
    self.onmessage = event => receive(event.data);
  };
}
