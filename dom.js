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
