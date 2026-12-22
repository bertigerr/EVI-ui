// Keep the full-screen texture off the thread that handles typing and layout.
import { terrain } from "./terrain.js";
import { trace } from "./trace.js";

export function livingField(canvas) {
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const density = document.querySelector("#density");
  const motion = document.querySelector("#motion");
  let send;
  if (canvas.transferControlToOffscreen && window.Worker) {
    const worker = new Worker(new URL("./terrain.js", import.meta.url), {type: "module"});
    worker.onerror = () => trace("worker_error");
    const surface = canvas.transferControlToOffscreen();
    worker.postMessage({surface}, [surface]);
    send = data => worker.postMessage(data);
  } else {
    send = terrain(canvas, true);
  }

  function update() {
    motion.disabled = reduced.matches;
    motion.title = reduced.matches ? "Motion reduced by system preference" : "";
    send({
      width: canvas.clientWidth, height: canvas.clientHeight, ratio: devicePixelRatio,
      ink: getComputedStyle(canvas).getPropertyValue("--dots").trim(),
      accent: getComputedStyle(document.querySelector("#node")).color,
      density: density.valueAsNumber, animate: motion.checked && !reduced.matches,
      hidden: document.hidden
    });
  }

  // Coalesce pointer events; never queue mouse samples faster than the display.
  let pending = false, pointer = null;
  function point(value) {
    if (!motion.checked || reduced.matches) return;
    pointer = value;
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => { pending = false; send({pointer}); });
  }
  addEventListener("pointermove", e => {
    if (e.pointerType !== "touch") point([e.clientX, e.clientY]);
  });
  document.addEventListener("pointerleave", () => point(null));
  document.addEventListener("visibilitychange", update);
  reduced.addEventListener("change", update);
  new ResizeObserver(update).observe(canvas);
  update();
  return { update, setWorking(working) { send({working}); } };
}
