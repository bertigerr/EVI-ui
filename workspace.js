// Layout controller: 12-column spaces, center tabs, right drawer/rail, popovers,
// local Explorer directory tree + file/image preview, clock, and keyboard shortcuts.
import { $, clamp, el, icon, notice } from "./dom.js";

const MAX_TEXT_BYTES = 1024 * 1024;
const MAX_IMAGE_BYTES = 12 * 1024 * 1024;

export function createWorkspace({ field, onDrawerOpen, onStageChange, onDomainRequest }) {
  const slots = new Map();
  const tabs = new Map();
  const popovers = [];
  const reader = $("reader");
  const tree = $("tree");
  const fileStatus = $("file-status");
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");

  let linked = false;
  let current = null;
  let staged = null;
  let activeDrawer = "";
  let rendered = 0;

  function atThreadEnd() {
    const t = $("thread");
    return t.scrollHeight - t.scrollTop - t.clientHeight < 12;
  }

  function sideOpen(open) {
    const show = Boolean(open) && getComputedStyle($("side-open")).display !== "none";
    $("side").classList.toggle("visible", show);
    $("side-open").setAttribute("aria-expanded", String(show));
    if (show) {
      const t = $("thread");
      if (t.querySelector(".work")) t.scrollTop = t.scrollHeight;
    }
    requestAnimationFrame(() => field.syncAnchors());
  }

  function openDrawer(name) {
    const next = activeDrawer === name ? "" : name || "";
    activeDrawer = next;
    $("drawer").hidden = !next;
    $("drawer-title").textContent = next;
    for (const area of $("drawer").querySelectorAll("section")) {
      area.hidden = area.id !== next;
    }
    for (const btn of document.querySelectorAll(".rail button")) {
      btn.setAttribute("aria-expanded", String(btn.dataset.panel === next));
    }
    if (next) {
      sideOpen(false);
      onDrawerOpen?.(next);
    }
    requestAnimationFrame(() => field.syncAnchors());
  }

  function moveSpaces() {
    const thread = $("thread");
    const offset = thread.scrollTop;
    const pinned = atThreadEnd();
    for (const [name, s] of slots) {
      const active = name === staged;
      const compact = active || s.folded;
      const dest = active ? $("mount") : s.slot;
      if (s.body.parentNode !== dest) {
        const top = s.body.scrollTop;
        dest.append(s.body);
        s.body.scrollTop = top;
        if (active && !reduce.matches) {
          s.body.animate(
            [
              { opacity: 0.48, transform: "translateX(-1.3rem)" },
              { opacity: 1, transform: "translateX(0)" },
            ],
            { duration: 245, easing: "cubic-bezier(.18,.75,.22,1)" }
          );
        }
      }
      s.slot.classList.toggle("compact", compact);
      s.slot.classList.toggle("live-slot", active);
      s.fold.setAttribute("aria-expanded", String(!compact));
      s.fold.title = (compact ? "Expand " : "Collapse ") + name;
      s.promote.replaceChildren(icon(active ? "in" : "out"));
      s.promote.title = active ? "Return " + name + " to the dock" : "Open " + name + " in Active Space";
      s.promote.setAttribute("aria-label", s.promote.title);
      if (active) s.badge.textContent = "In stage";
      else s.badge.textContent = s.rawBadge || "";
    }
    thread.scrollTop = pinned ? thread.scrollHeight : offset;
    requestAnimationFrame(() => field.syncAnchors());
  }

  function showStage(name = null) {
    if (current === null && staged !== name) rendered++;
    staged = name || null;
    sideOpen(false);
    if (getComputedStyle($("drawer")).position === "fixed") openDrawer("");
    const atHome = current === null;
    $("welcome").hidden = Boolean(linked || staged || !atHome);
    $("home").hidden = Boolean(!linked || staged || !atHome);
    reader.hidden = Boolean(staged || atHome);
    $("active").dataset.mode = staged ? "space" : atHome ? "home" : "reading";
    if (staged) $("mount").hidden = false;
    moveSpaces();
    $("mount").hidden = !staged;
    const homeActive = atHome && !staged;
    $("home-btn").classList.toggle("current", homeActive);
    $("home-btn").setAttribute("aria-current", homeActive ? "page" : "false");
    onStageChange?.({ current, staged });
  }

  // Initialize left dock slots
  for (const slot of document.querySelectorAll(".slot")) {
    const name = slot.dataset.space;
    const body = slot.firstElementChild;
    const header = el("div", null, "slot-head");
    const fold = el("button", null, "fold");
    fold.type = "button";
    const badge = el("small");
    const promote = el("button", null, "promote icon");
    promote.type = "button";
    const s = { slot, body, fold, badge, promote, folded: false, rawBadge: "" };
    slots.set(name, s);
    fold.append(icon("down"), el("span", name, "caps"), badge);
    fold.setAttribute("aria-controls", body.id);

    const returnToDock = () => {
      s.folded = false;
      const tabId = "space:" + name;
      if (tabs.has(tabId)) closeTab(tabId);
      else select(null);
      sideOpen(true);
    };
    fold.onclick = () => {
      if (staged === name) returnToDock();
      else {
        s.folded = !s.folded;
        moveSpaces();
      }
    };
    promote.onclick = () => (staged === name ? returnToDock() : openSpace(name));
    header.append(fold, promote);
    slot.prepend(header);
  }

  // Tabs (Home is the top '+' button; #tabs only holds open document/tool tabs)
  function addTab(id, title = id, meta = {}) {
    const tab = el("div", null, "tab");
    const label = el("button", title, "tablabel");
    label.type = "button";
    label.onclick = () => select(id);
    label.title = meta.tooltip || title;
    const close = el("button", null, "close");
    close.type = "button";
    close.append(icon("cross"));
    close.setAttribute("aria-label", "Close " + title);
    close.onclick = () => closeTab(id);
    tab.append(label, close);
    tabs.set(id, { tab, title, ...meta });
    $("tabs").append(tab);
  }

  function openSpace(name) {
    if (!name || !slots.has(name)) {
      select(null);
      return;
    }
    const id = "space:" + name;
    if (!tabs.has(id)) {
      addTab(id, name, { space: name, tooltip: name + " (Active Space)", sessionOwned: true });
    }
    select(id);
  }

  function closeTab(id) {
    const item = tabs.get(id);
    if (!item) return;
    if (item.space) {
      const slot = slots.get(item.space);
      if (slot) slot.folded = false;
    }
    item.tab.remove();
    tabs.delete(id);
    if (current === id) {
      select(null);
      $("home-btn").focus();
    }
  }

  function select(id, stage = null) {
    const next = id && tabs.has(id) ? id : null;
    const item = next ? tabs.get(next) : null;
    const targetStage = item?.space || stage || null;
    current = next;
    rendered++;
    for (const [key, entry] of tabs) {
      entry.tab.classList.toggle("current", key === next);
      entry.tab.firstChild.setAttribute("aria-current", key === next ? "page" : "false");
    }
    for (const b of tree.querySelectorAll("button")) {
      if (b.dataset.file === next) b.setAttribute("aria-current", "true");
      else b.removeAttribute("aria-current");
    }
    showStage(targetStage);
    reader.replaceChildren();
    reader.scrollTop = 0;
    if (!next || !item) return;
    item.tab.scrollIntoView({ block: "nearest", inline: "nearest" });
    if (item.space) return;
    if (item.source) {
      previewLocal(item.source, item.title, rendered);
      return;
    }
    if (typeof item.render === "function") {
      item.render(reader);
    } else if (Array.isArray(item.nodes)) {
      reader.append(el("h3", item.title), ...item.nodes);
    }
  }

  $("home-btn").onclick = () => select(null);

  function openDocument(id, title, renderOrNodes, opts = {}) {
    const isFn = typeof renderOrNodes === "function";
    if (!tabs.has(id)) {
      addTab(id, title, {
        tooltip: opts.tooltip || title,
        sessionOwned: opts.sessionOwned !== false,
        render: isFn ? renderOrNodes : null,
        nodes: isFn ? null : renderOrNodes,
      });
    } else {
      const entry = tabs.get(id);
      entry.title = title;
      entry.tab.firstChild.textContent = title;
      entry.render = isFn ? renderOrNodes : null;
      entry.nodes = isFn ? null : renderOrNodes;
    }
    select(id);
  }

  // Local Explorer (read-only on device; supports folder picker + webkitdirectory + individual files)
  async function previewLocal(source, title, token) {
    reader.append(el("h3", title));
    try {
      const file = source instanceof File ? source : await source.getFile();
      if (token !== rendered) return;
      if (/^image\/(png|jpeg|webp|gif|avif)$/.test(file.type) && file.size <= MAX_IMAGE_BYTES) {
        const img = el("img", null, "preview-img");
        img.alt = title;
        const url = URL.createObjectURL(file);
        img.onload = img.onerror = () => URL.revokeObjectURL(url);
        img.src = url;
        reader.append(img);
        return;
      }
      const bytes = await file.slice(0, MAX_TEXT_BYTES).arrayBuffer();
      if (token !== rendered) return;
      const data = new TextDecoder().decode(bytes);
      if (data.includes("\0") || /^(audio|video|image)\//.test(file.type) || file.type === "application/pdf") {
        reader.append(el("p", "No preview for this file. Select a text file (up to 1 MiB) or an image (up to 12 MiB)."));
        return;
      }
      if (!file.size) reader.append(el("p", "Empty file."));
      if (file.size > MAX_TEXT_BYTES) reader.append(el("p", "Preview truncated to first 1 MiB."));
      reader.append(el("pre", data));
    } catch {
      if (token === rendered) {
        reader.append(el("p", "Cannot read this file. Reopen the folder or file to refresh access."));
      }
    }
  }

  function fileRow(parent, name, id, source) {
    const button = el("button", name);
    button.type = "button";
    button.prepend(icon("page"));
    button.dataset.file = id;
    button.onclick = () => {
      if (!tabs.has(id)) addTab(id, name, { source, tooltip: id.replace(/^local:/, ""), sessionOwned: false });
      select(id);
    };
    parent.append(button);
  }

  function directory(parent, name, open = false) {
    const details = el("details");
    details.open = open;
    details.append(el("summary", name));
    parent.append(details);
    return details;
  }

  function resetTree(title = "") {
    for (const [key, item] of Array.from(tabs.entries())) {
      if (item.source) closeTab(key);
    }
    tree.replaceChildren();
    fileStatus.textContent = "";
    $("disconnect-folder").hidden = !title;
    $("folder-name").textContent = title || "No folder open";
  }

  async function readFolder(parent, entry, path) {
    const rows = [];
    try {
      for await (const child of entry.values()) rows.push(child);
    } catch {
      parent.append(el("p", "Folder unavailable. Check read permission.", "caption"));
      return;
    }
    rows.sort((a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name, undefined, { numeric: true }));
    if (!rows.length) {
      parent.append(el("p", "Empty folder.", "caption"));
      return;
    }
    for (const child of rows) {
      const id = path + "/" + child.name;
      if (child.kind === "directory") {
        const nested = directory(parent, child.name);
        nested.addEventListener("toggle", () => readFolder(nested, child, id), { once: true });
      } else {
        fileRow(parent, child.name, "local:" + id, child);
      }
    }
  }

  $("choose").onclick = async () => {
    if (!window.showDirectoryPicker) {
      $("picker").click();
      return;
    }
    try {
      const root = await window.showDirectoryPicker({ mode: "read" });
      resetTree(root.name);
      await readFolder(directory(tree, root.name, true), root, root.name);
    } catch (error) {
      if (error?.name !== "AbortError") {
        fileStatus.textContent = "Folder picker unavailable. Choose a folder via browser fallback.";
        $("picker").click();
      }
    }
  };

  $("picker").onchange = e => {
    const files = Array.from(e.target.files || []);
    e.target.value = "";
    if (!files.length) return;
    const root = (files[0].webkitRelativePath || "").split("/")[0] || "Local folder";
    resetTree(root);
    const folders = new Map([["", directory(tree, root, true)]]);
    for (const file of files) {
      const path = file.webkitRelativePath || file.name;
      const parts = path.split("/").slice(1, -1);
      let at = "";
      for (const part of parts) {
        const next = at + "/" + part;
        if (!folders.has(next)) folders.set(next, directory(folders.get(at), part));
        at = next;
      }
      fileRow(folders.get(at), file.name, "local:" + path, file);
    }
  };

  $("choose-files").onclick = () => $("file-picker").click();
  $("file-picker").onchange = e => {
    const files = Array.from(e.target.files || []);
    e.target.value = "";
    if (!files.length) return;
    $("disconnect-folder").hidden = false;
    if ($("folder-name").textContent === "No folder open") $("folder-name").textContent = "Selected files";
    let firstId = null;
    for (const file of files) {
      if (file.size > MAX_IMAGE_BYTES) {
        notice("File exceeds preview limit: " + file.name);
        continue;
      }
      const id = "local:file:" + file.name + ":" + file.lastModified;
      if (!tree.querySelector(`[data-file="${CSS.escape(id)}"]`)) {
        fileRow(tree, file.name, id, file);
      }
      if (!tabs.has(id)) addTab(id, file.name, { source: file, tooltip: file.name, sessionOwned: false });
      if (!firstId) firstId = id;
    }
    if (firstId) select(firstId);
  };

  $("disconnect-folder").onclick = () => resetTree("");

  // Popover auto-positioning for top bar controls
  const tuning = $("tuning");
  for (const button of document.querySelectorAll(".top [popovertarget]")) {
    const popup = $(button.getAttribute("popovertarget"));
    if (!popup) continue;
    const position = () => {
      if (popup === tuning || !popup.matches(":popover-open")) return;
      const rect = button.getBoundingClientRect();
      const x = button.id === "model" ? rect.right - popup.offsetWidth : rect.left;
      popup.style.left = clamp(x, 6, innerWidth - popup.offsetWidth - 6) + "px";
      const header = button.closest(".top").getBoundingClientRect();
      const telemetry = button.querySelector(".telemetry");
      const bottom =
        button.id === "model" && telemetry
          ? Math.max(header.bottom, telemetry.getBoundingClientRect().bottom)
          : header.bottom;
      popup.style.top = bottom + 5 + "px";
    };
    popup.addEventListener("toggle", () => {
      const open = popup.matches(":popover-open");
      button.classList.toggle("open", open);
      button.setAttribute("aria-expanded", String(open));
      if (open) position();
    });
    button.addEventListener("click", () => requestAnimationFrame(position));
    window.addEventListener("resize", position);
    popovers.push(popup);
  }

  // Terrain focus mode (F)
  function toggleFocus() {
    if (tuning.matches(":popover-open")) tuning.hidePopover();
    const focused = document.body.classList.toggle("focus");
    const label = focused ? "Return to desk" : "Expand terrain";
    $("enlarge").setAttribute("aria-pressed", String(focused));
    $("enlarge").setAttribute("aria-label", label);
    $("enlarge").title = label + " (F)";
    $("enlarge").querySelector("use").setAttribute("href", focused ? "#shrink" : "#expand");
    $("focus-mode").firstChild.nodeValue = label + " ";
    if (focused) sideOpen(false);
    field.rebuild();
  }
  $("enlarge").onclick = $("focus-mode").onclick = toggleFocus;

  $("side-open").onclick = () => {
    const open = !$("side").classList.contains("visible");
    openDrawer("");
    sideOpen(open);
  };
  $("close-drawer").onclick = () => openDrawer("");

  document.addEventListener("click", e => {
    const btn = e.target.closest("button");
    if (btn?.dataset.panel) openDrawer(btn.dataset.panel);
  });

  document.addEventListener("keydown", e => {
    if (e.isComposing || e.defaultPrevented) return;
    if (document.body.classList.contains("onboarding-active")) return;
    if (e.ctrlKey || e.metaKey) {
      if (e.code === "KeyK") {
        e.preventDefault();
        tuning.togglePopover();
      }
      return;
    }
    if (e.key === "Escape" && !popovers.some(p => p.matches(":popover-open"))) {
      if (document.body.classList.contains("focus")) toggleFocus();
      else if (!$("drawer").hidden) openDrawer("");
      else if ($("side").classList.contains("visible")) sideOpen(false);
      else if (staged) closeTab("space:" + staged);
      else select(null);
    }
    if (!e.altKey && e.code === "KeyF" && !e.repeat && !e.target.matches("input,textarea,select")) {
      toggleFocus();
    }
  });

  // Device clock (local date & time only — no network calls)
  function updateClock() {
    const now = new Date();
    $("local-time").dateTime = now.toISOString();
    $("local-date").textContent = now.toLocaleDateString("en-GB", {
      weekday: "short",
      day: "numeric",
      month: "short",
    });
    $("local-clock").textContent = now.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
    onDomainRequest?.(now);
  }
  function tickClock() {
    updateClock();
    setTimeout(tickClock, 60000 - (Date.now() % 60000));
  }
  tickClock();
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) updateClock();
  });

  // Initial state
  resetTree("");
  select(null);

  return {
    openDocument,
    openSpace,
    closeTab,
    select,
    showStage: name => (name ? openSpace(name) : select(null)),
    openDrawer,
    sideOpen,
    updateClock,
    resetExplorer() {
      resetTree("");
    },
    setLinked(value) {
      linked = Boolean(value);
      if (!linked) {
        for (const [id, entry] of Array.from(tabs.entries())) {
          if (entry.sessionOwned) closeTab(id);
        }
        openDrawer("");
        notice("");
      }
      select(null);
    },
    setSlotBadge(name, value) {
      const s = slots.get(name);
      if (!s) return;
      s.rawBadge = value ? String(value) : "";
      s.badge.textContent = staged === name ? "In stage" : s.rawBadge;
    },
    isSlotFolded(name) {
      return Boolean(slots.get(name)?.folded);
    },
    getStaged() {
      return staged;
    },
    getOpenDrawer() {
      return activeDrawer;
    },
    focusChat(prefill) {
      const chatSlot = slots.get("Chat");
      if (staged !== "Chat" && chatSlot) {
        chatSlot.folded = false;
        moveSpaces();
        sideOpen(true);
      }
      const draft = $("draft");
      if (typeof prefill === "string" && prefill) {
        draft.value = draft.value ? draft.value + "\n" + prefill : prefill;
      }
      if (!draft.disabled) draft.focus();
    },
  };
}
