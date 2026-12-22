// Safe DOM primitives. Never assign innerHTML, outerHTML, or raw HTML strings.

export const $ = id => document.getElementById(id);

export const clamp = (x, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x));

export function el(tag, text, cls) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = String(text);
  if (cls) node.className = cls;
  return node;
}

export function icon(name) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  const use = document.createElementNS(ns, "use");
  use.setAttribute("href", "#" + name);
  svg.setAttribute("aria-hidden", "true");
  svg.append(use);
  return svg;
}

const BRAND_WORD_PATHS = [
  "M 0 4 L 3.5 4 L 3.5 36 L 0 36 Z",
  "M 0 4 L 21.8 4 L 21.8 7.25 L 0 7.25 Z",
  "M 6.7 18.32 L 20.4 18.32 L 20.4 21.44 L 6.7 21.44 Z",
  "M 0 32.75 L 21.8 32.75 L 21.8 36 L 0 36 Z",
  "M 26 4 L 29.69 4 L 40.51 36 L 36.82 36 Z",
  "M 47.31 4 L 51 4 L 42.09 30.35 L 40.24 24.89 Z",
  "M 55.6 4 L 59.1 4 L 59.1 36 L 55.6 36 Z",
];
const BRAND_QUAD_PATHS = [
  ["M 78.08 10 L 81.25 10 L 73.47 33 L 70.3 33 Z", "brand-bar-a"],
  ["M 88.07 2 L 91.24 2 L 83.46 25 L 80.29 25 Z", "brand-bar-a"],
  ["M 90.96 15 L 94.13 15 L 86.35 38 L 83.18 38 Z", "brand-bar-b"],
  ["M 100.95 7 L 104.11 7 L 96.34 30 L 93.17 30 Z", "brand-bar-b"],
];

export function brandLogo() {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 105.51 40");
  svg.setAttribute("class", "brand-lockup");
  svg.setAttribute("aria-hidden", "true");
  const word = document.createElementNS(ns, "g");
  word.setAttribute("class", "brand-word");
  for (const d of BRAND_WORD_PATHS) {
    const p = document.createElementNS(ns, "path");
    p.setAttribute("d", d);
    word.append(p);
  }
  svg.append(word);
  for (const [d, cls] of BRAND_QUAD_PATHS) {
    const p = document.createElementNS(ns, "path");
    p.setAttribute("d", d);
    p.setAttribute("class", cls);
    svg.append(p);
  }
  return svg;
}

export function caption(text) {
  return el("p", text, "caption");
}

export function fileRowButton(title, note, onClick, iconName = "page") {
  const button = el("button", null, "file-link");
  button.type = "button";
  const copy = el("span", title);
  if (note) copy.append(el("small", note, "memory-note"));
  button.append(icon(iconName), copy);
  button.onclick = onClick;
  return button;
}

export function safeHttpsUrl(raw) {
  if (typeof raw !== "string" || !raw.trim()) return null;
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === "https:" ? parsed.href : null;
  } catch {
    return null;
  }
}

export function formatPct(n) {
  return Number.isFinite(n) ? String(Math.round(n * 10) / 10) : "—";
}

export function formatTime(ts) {
  if (!ts) return "";
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
}

export function setLamp(lamp, state, label) {
  lamp.dataset.state = String(state);
  lamp.title = label;
  lamp.setAttribute("role", "img");
  lamp.setAttribute("aria-label", label);
}

let noticeTimer = 0;
export function notice(text) {
  const box = $("notice");
  clearTimeout(noticeTimer);
  box.hidden = !text;
  box.textContent = text || "";
  if (text) noticeTimer = setTimeout(() => notice(""), 6000);
}
