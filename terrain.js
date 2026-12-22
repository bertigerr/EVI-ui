// One bounded pixel buffer, reused across frames. No vector path tessellation.
export function terrain(canvas, fallback = false) {
  const ctx = canvas.getContext("2d", {willReadFrequently: true});
  const state = {hidden: true, working: false, pointer: null};
  const {sin, cos} = Math;
  let timer, image, ink, accent, unit, pitch, ratio;
  let time = 0, last = 0, pressure = 0, pulse = 0, xTouch = -1, yTouch = -1;

  function rgb(css) {
    ctx.fillStyle = css;
    ctx.fillRect(0, 0, 1, 1);
    return ctx.getImageData(0, 0, 1, 1).data;
  }

  function resize() {
    const {width, height} = state;
    // A soft background need not allocate a 4K (or 2x Retina) framebuffer.
    const cap = fallback ? 750000 : 2100000;
    ratio = Math.min(state.ratio, 2, Math.sqrt(cap / (width * height)));
    const w = Math.max(1, Math.round(width * ratio)), h = Math.max(1, Math.round(height * ratio));
    if (!image || image.width !== w || image.height !== h) {
      canvas.width = w;
      canvas.height = h;
      image = ctx.createImageData(w, h);
    }
    unit = Math.max(5.8, Math.sqrt(width * height / 30000));
    pitch = unit * 100 / state.density;
    ink = rgb(state.ink);
    accent = rgb(state.accent);
  }

  function paint() {
    timer = null;
    if (state.hidden || !state.width || !state.height) return;
    const start = performance.now();
    const dt = Math.min((start - last) / 1000, .1);
    last = start;
    const {width, height, animate, working, pointer} = state;
    if (animate) {
      time += dt;
      if (pointer) [xTouch, yTouch] = pointer;
      pressure += (Number(!!pointer) - pressure) * dt * 7;
      pulse += (Number(working) - pulse) * dt * 3;
    } else pressure = pulse = 0;

    const pixels = image.data, w = image.width, h = image.height;
    pixels.fill(0);
    const breeze = time * .16;
    const lift = .115 + .035 * cos(breeze);
    const reach = 800 * unit * unit;
    for (let y = -height * .27; y < height * 1.27; y += pitch) {
      const t = y / height;
      const bend = .068 * sin(t * 6 + breeze);
      const crest = .36 * sin(t * 9 - breeze * 1.4);
      const shade = .52 + .1 * sin(10 * t + breeze);
      for (let x = -width * .11; x < width * 1.12; x += pitch) {
        const u = x / width;
        const fold = sin(u * 7 + t * 5 + crest + breeze);
        const ripple = sin(u * 15 - t * 6 - breeze * 1.3);
        let px = x + width * (bend * sin(u * 4 + breeze) + .025 * ripple);
        let py = y + height * (lift * fold + .044 * ripple + .055 * sin(u * 11 + t * 2 + breeze * .5));
        let touch = 0, wind = 0;
        if (pressure > .001) {
          const dx = px - xTouch, dy = py - yTouch;
          const weight = Math.max(0, 1 - (dx * dx + dy * dy) / reach);
          touch = pressure * weight * weight * weight;
          px += dx * touch * .58;
          py += dy * touch * .58;
        }
        if (pulse > .001 && px > width * .77) {
          wind = pulse * Math.max(0, 1 - Math.hypot(width-px, py-height*.29) / (width*.23));
          px += wind * 22 * cos(py / 56 - time * 2);
        }
        if (px < 0 || px > width || py < 0 || py > height) continue;
        const light = shade + .22 * fold + .16 * ripple;
        const depth = Math.max(.18, Math.min(1, py / height * 4));
        const level = wind > .28 ? 8 : Math.min(7, light * depth * 7 + touch * 5);
        const color = wind > .28 ? accent : ink;
        const alpha = 255 * (.035 + level * .032);
        const radius = ratio * unit * (.074 + .13 * light + .085 * touch + .12 * wind);
        // Pixel coverage at the dot edge, preserving subpixel motion.
        px = px * ratio - .5;
        py = py * ratio - .5;
        const edge = radius + .5;
        const left = Math.max(0, Math.ceil(px - edge)), right = Math.min(w - 1, px + edge);
        const bottom = Math.min(h - 1, py + edge);
        for (let j = Math.max(0, Math.ceil(py - edge)); j <= bottom; j++) {
          const dy2 = (j - py) * (j - py);
          for (let i = left; i <= right; i++) {
            const coverage = edge - Math.sqrt((i - px) * (i - px) + dy2);
            const k = (j * w + i) * 4;
            const a = alpha * Math.min(1, coverage);
            if (a <= pixels[k+3]) continue;
            pixels[k] = color[0];
            pixels[k+1] = color[1];
            pixels[k+2] = color[2];
            pixels[k+3] = a;
          }
        }
      }
    }
    ctx.putImageData(image, 0, 0);
    if (animate) {
      const cost = performance.now() - start;
      const interval = fallback ? 100 : pointer || working ? 42 : 66;
      timer = setTimeout(paint, Math.max(cost * 2, interval - cost));
    }
  }

  return function receive(data) {
    Object.assign(state, data);
    if (data.width === undefined) return;
    clearTimeout(timer);
    if (state.hidden || !state.width || !state.height) return;
    resize();
    timer = setTimeout(paint, 0);
  };
}

if (typeof document === "undefined") {
  self.onmessage = ({data}) => {
    const receive = terrain(data.surface);
    self.onmessage = event => receive(event.data);
  };
}
