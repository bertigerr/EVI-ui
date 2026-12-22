import { livingField } from "./field.js";

export const byId = id => document.getElementById(id);
export function make(tag, text, cls) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (cls) node.className = cls;
  return node;
}

function icon(id) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  const use = document.createElementNS(ns, "use");
  use.setAttribute("href", "#" + id);
  svg.append(use);
  return svg;
}

export function row(title, subtitle, select, file = false) {
  const button = make("button", null, "row");
  const label = make("span", title);
  if (subtitle) label.append(make("small", subtitle));
  if (file) button.append(icon("document"));
  button.append(label);
  button.onclick = select;
  return button;
}

const field = livingField(byId("field"));
const root = document.documentElement;
const thread = byId("thread");
const reader = byId("reader");
const center = byId("center");
const compact = matchMedia("(max-width: 770px)");
const narrow = matchMedia("(max-width: 1160px)");
const spaces = new Map(), tabs = new Map();
let linked = false, current = null, staged = null, panel = null;
let noticeTimer;

export function notice(text) {
  const box = byId("notice");
  clearTimeout(noticeTimer);
  box.hidden = !text;
  box.textContent = text;
  if (text) noticeTimer = setTimeout(() => notice(""), 6000);
}

function showDock(open) {
  byId("dock").classList.toggle("open", open);
  byId("show-dock").setAttribute("aria-expanded", String(open));
  if (open) openPanel(null);
}
byId("show-dock").onclick = () => showDock(!byId("dock").classList.contains("open"));
compact.onchange = () => showDock(false);

export function openPanel(id) {
  panel = id;
  byId("drawer").hidden = !id;
  for (const button of document.querySelectorAll("[data-panel]")) {
    button.setAttribute("aria-expanded", String(id === button.dataset.panel));
  }
  if (id) {
    showDock(false);
    refreshPanel();
  }
}

export function refreshPanel() {
  if (!panel) return;
  const items = byId("items");
  const names = {files: "Explorer", diffs: "Artefacts", workers: "Sortie", mounts: "Workbenches"};
  byId("drawer-title").textContent = names[panel];
  items.replaceChildren();
  if (panel === "files") {
    const pick = make("button", "Open local files", "action");
    pick.append(icon("folder"));
    pick.onclick = () => byId("files").click();
    items.append(pick, make("p", "Read-only text preview. Files stay on this device. Limit: 1 MiB per file.", "hint"));
    for (const [key, tab] of tabs) {
      if (key instanceof File) items.append(row(tab.title, "On this device", () => select(key), true));
    }
  } else {
    document.dispatchEvent(new CustomEvent("panel", { detail: { panel, items } }));
  }
}
byId("close").onclick = () => openPanel(null);
for (const button of document.querySelectorAll("[data-panel]")) {
  button.onclick = () => openPanel(button.dataset.panel === panel ? null : button.dataset.panel);
}

function layout(name) {
  const offset = thread.scrollTop;
  const atBottom = thread.scrollHeight - thread.clientHeight - offset < 8;
  staged = name;
  showDock(false);
  if (narrow.matches) openPanel(null);
  byId("welcome").hidden = Boolean(linked || current || name);
  byId("overview").hidden = Boolean(!linked || current || name);
  reader.hidden = !current || Boolean(name);
  center.hidden = !name;
  for (const [title, space] of spaces) {
    const onStage = name === title;
    const dest = onStage ? center : space.slot;
    if (space.body.parentNode !== dest) {
      const scroll = space.body.scrollTop;
      dest.append(space.body);
      space.body.scrollTop = scroll;
      if (onStage && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
        space.body.animate([{opacity: .45, transform: "translateX(-1rem)"}, {opacity: 1, transform: "none"}],
          {duration: 220, easing: "ease-out"});
      }
    }
    const closed = onStage || space.folded;
    space.slot.classList.toggle("folded", closed);
    space.slot.classList.toggle("in-center", onStage);
    space.fold.setAttribute("aria-expanded", String(!closed));
    space.promote.title = onStage ? "Return " + title + " to dock" : "Open " + title + " in Active Space";
    space.promote.setAttribute("aria-label", space.promote.title);
  }
  thread.scrollTop = atBottom ? thread.scrollHeight : offset;
  byId("stage").scrollTop = 0;
}

for (const slot of document.querySelectorAll("[data-space]")) {
  const title = slot.dataset.space;
  const body = slot.firstElementChild;
  const header = make("header", null, "head");
  const fold = make("button", null, "caps fold");
  const count = make("small");
  const promote = make("button", null, "promote");
  const space = {slot, body, fold, count, promote, folded: false};
  spaces.set(title, space);
  fold.append(icon("down"), title, count);
  fold.setAttribute("aria-controls", body.id);
  promote.append(icon("pop"));
  header.append(fold, promote);
  slot.prepend(header);
  promote.onclick = () => {
    if (staged !== title) return layout(title);
    space.folded = false;
    layout(null);
    showDock(compact.matches);
  };
  fold.onclick = () => {
    if (title === staged) return promote.click();
    space.folded = !space.folded;
    const open = byId("dock").classList.contains("open");
    layout(staged);
    if (open) showDock(true);
  };
}
for (const button of document.querySelectorAll("[data-space-link]")) {
  button.onclick = () => layout(button.dataset.spaceLink);
}

function select(key) {
  current = key;
  byId("home-tab").setAttribute("aria-current", key ? "false" : "page");
  for (const [id, tab] of tabs) tab.node.setAttribute("aria-current", id === key ? "page" : "false");
  layout(null);
  const target = tabs.get(key);
  reader.replaceChildren();
  reader.scrollTop = 0;
  if (target) reader.append(make("h1", target.title), ...target.content);
  (target?.node || byId("home-tab")).scrollIntoView({block: "nearest", inline: "nearest"});
}
byId("home-tab").onclick = () => select(null);

export function openDocument(key, title, ...content) {
  if (!tabs.has(key)) {
    const node = make("div", null, "tab");
    const label = make("button", title);
    label.title = title;
    label.onclick = () => select(key);
    const close = make("button");
    close.setAttribute("aria-label", "Close " + title);
    close.append(icon("cross"));
    close.onclick = () => {
      tabs.delete(key);
      node.remove();
      if (current === key) select(null);
      if (panel === "files") refreshPanel();
    };
    node.append(label, close);
    byId("tabs").append(node);
    tabs.set(key, {node, title});
  }
  tabs.get(key).content = content;
  select(key);
}

byId("files").onchange = e => {
  for (const file of e.target.files) {
    if (file.size > 1048576) {
      notice("File over 1 MiB: " + file.name);
      continue;
    }
    const text = make("pre", "Reading…");
    openDocument(file, file.name, text);
    file.text().then(value => {
      text.textContent = value.includes("\0") ? "Binary files cannot be previewed." : value;
    }, () => { text.textContent = "File unavailable. Open it again."; });
  }
  e.target.value = "";
  if (panel === "files") refreshPanel();
};

export function setLinked(value) {
  linked = value;
  if (!value) {
    for (const tab of tabs.values()) tab.node.remove();
    tabs.clear();
    notice("");
    openPanel(null);
  }
  select(null);
}
export function badge(title, value) { spaces.get(title).count.textContent = value || ""; }
export function working(value) { field.setWorking(value); }
export function focusChat() {
  if (staged !== "Chat") {
    spaces.get("Chat").folded = false;
    layout(staged);
    if (compact.matches) showDock(true);
  }
  byId("draft").focus();
}

// No node addresses, tokens, drafts or document contents in persisted settings.
const choices = ["panels", "accent", "motion", "scale", "density"];
let theme = "dark";
try {
  const saved = JSON.parse(localStorage.getItem("evi.appearance") || "{}");
  if (saved.theme === "light") theme = "light";
  for (const id of choices) {
    const input = byId(id);
    if (id === "motion") input.checked = saved.motion !== false;
    else if (input.type === "range" && Number.isFinite(+saved[id])) input.value = saved[id];
    else if (input.options && Array.from(input.options).some(opt => opt.value === saved[id])) input.value = saved[id];
  }
} catch { /* Preferences can be unavailable in private browsing. */ }
function applyStyle() {
  root.dataset.theme = theme;
  document.body.classList.toggle("moving", byId("motion").checked);
  byId("theme").firstElementChild.querySelector("use").setAttribute("href", theme === "dark" ? "#sun" : "#moon");
  byId("theme").setAttribute("aria-label", "Switch to " + (theme === "dark" ? "light" : "dark") + " theme");
  for (const id of ["panels", "accent", "scale"]) root.dataset[id] = byId(id).value;
  field.update();
}
function save() {
  applyStyle();
  const values = {theme};
  for (const id of choices) values[id] = id === "motion" ? byId(id).checked : byId(id).value;
  try { localStorage.setItem("evi.appearance", JSON.stringify(values)); }
  catch { notice("Appearance applies to this page only."); }
}
byId("theme").onclick = () => { theme = theme === "dark" ? "light" : "dark"; save(); };
for (const id of choices) byId(id).onchange = save;
byId("density").oninput = field.update;
applyStyle();

function toggleField() {
  byId("options").hidePopover();
  const full = document.body.classList.toggle("full");
  byId("restore").hidden = !full;
  (full ? byId("restore") : byId("focus")).focus();
}
byId("expand-field").onclick = byId("restore").onclick = byId("focus").onclick = toggleField;
document.addEventListener("keydown", event => {
  if (event.isComposing || event.defaultPrevented) return;
  if ((event.ctrlKey || event.metaKey) && event.code === "KeyK") {
    event.preventDefault();
    byId("options").togglePopover();
    return;
  }
  if (document.querySelector(":popover-open")) return;
  if (event.key === "Escape") {
    if (document.body.classList.contains("full")) toggleField();
    else if (panel) openPanel(null);
    else if (byId("dock").classList.contains("open")) showDock(false);
    else if (staged) layout(null);
    else select(null);
  }
  if (!event.repeat && !event.ctrlKey && !event.metaKey && !event.altKey && event.code === "KeyF" &&
      !event.target.matches("input,textarea,select")) toggleField();
});

function clock() {
  const date = new Date();
  byId("clock").textContent = date.toLocaleDateString("en-GB", {weekday:"short", day:"numeric", month:"short"}) +
    "\n" + date.toLocaleTimeString("en-GB", {hour:"2-digit", minute:"2-digit"});
}
clock();
setInterval(clock, 10000);
