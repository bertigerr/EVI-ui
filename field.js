// Screen-space halftone mesh. Geometry in CSS pixels, one canvas for all panes.
export function livingField(canvas) {
  const ctx = canvas.getContext("2d");
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const density = document.querySelector("#density");
  const motion = document.querySelector("#motion");
  let width, height, ink, accent, pitch, ratio;
  let time = 0, last = 0, frame = 0, pressure = 0, active = false;
  let pointerX = -1000, pointerY = -1000;
  let pulse = 0, working = false;
  const { sin, cos, PI } = Math;

  function schedule() {
    if (!frame && !document.hidden) frame = requestAnimationFrame(paint);
  }

  function paint(now) {
    frame = 0;
    const animate = motion.checked && !reduced.matches;
    if (animate && last && now - last < 1000 / 30 - 1) return schedule();
    const dt = Math.min((now - last) / 1000, .08);
    last = now;
    if (animate) {
      time += dt;
      pressure += (Number(active) - pressure) * dt * 7;
      pulse += (Number(working) - pulse) * dt * 3;
    } else {
      pressure = pulse = 0;
    }
    ctx.clearRect(0, 0, width, height);
    // Slowly drifting folds, with a tighter wave travelling along the agent rail.
    const paths = Array.from({length: 9}, () => new Path2D());
    const breeze = time * .24;
    const lift = .115 + .035 * cos(breeze);
    const unit = pitch * Number(density.value) / 100;
    for (let y = -height * .38; y < height * 1.4; y += pitch) {
      const t = y / height;
      const bend = .068 * sin(t * 6 + breeze);
      const crest = .36 * sin(t * 9 - breeze * 1.4);
      for (let x = -width * .11; x < width * 1.12; x += pitch) {
        const u = x / width;
        const ridge = u * 7 + t * 5 + crest + breeze;
        const fold = sin(ridge);
        const ripple = sin(u * 15 - t * 6 - breeze * 1.3);
        let px = x + width * (bend * sin(u * 4 + breeze) + .025 * ripple);
        let py = y + height * (lift * fold + .044 * ripple + .055 * sin(u * 11 + t * 2 + breeze * .5));
        const dx = px - pointerX, dy = py - pointerY;
        const touch = pressure * Math.max(0, 1 - (dx*dx + dy*dy) / (unit*unit*800)) ** 3;
        const wind = pulse * Math.max(0, 1 - Math.hypot(width-px, py-height*.29) / (width*.23));
        px += dx * touch * .58 + wind * 22 * cos(py / 56 - time * 2);
        py += dy * touch * .58;
        if (px < 0 || px > width || py < 0 || py > height) continue;
        const light = (.52 + .22 * fold + .16 * ripple + .1 * sin(10 * t + breeze));
        const depth = Math.max(.18, Math.min(1, py / height * 4));
        const level = Math.min(7, Math.floor(light * depth * 7 + touch * 5));
        const r = unit * (.074 + .13 * light + .085 * touch + .12 * wind);
        const path = paths[wind > .28 ? 8 : level];
        path.moveTo(px + r, py);
        path.arc(px, py, r, 0, 2 * PI);
      }
    }
    for (const [i, path] of paths.entries()) {
      ctx.fillStyle = i === 8 ? accent : ink;
      ctx.globalAlpha = .045 + i * .032;
      ctx.fill(path);
    }
    if (animate) schedule();
  }

  function update() {
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    ratio = Math.min(devicePixelRatio, 2);
    const w = Math.round(width * ratio), h = Math.round(height * ratio);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    }
    const style = getComputedStyle(canvas);
    ink = style.getPropertyValue("--dots");
    accent = style.getPropertyValue("--accent");
    pitch = Math.max(5.8, Math.sqrt(width * height / 30000)) * 100 / Number(density.value);
    motion.disabled = reduced.matches;
    motion.title = reduced.matches ? "Motion reduced by system preference" : "";
    schedule();
  }

  addEventListener("pointermove", e => {
    if (e.pointerType === "touch") return;
    pointerX = e.clientX;
    pointerY = e.clientY;
    active = true;
  });
  document.addEventListener("pointerleave", () => { active = false; });
  document.addEventListener("visibilitychange", schedule);
  reduced.addEventListener("change", update);
  new ResizeObserver(update).observe(canvas);
  update();
  return { update, setWorking(value) { working = value; } };
}
