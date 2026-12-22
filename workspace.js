// Layout controller: 12-column spaces, keep-alive Active Space Surface Deck,
// Stage & OS Fullscreen modes, keyboard capture, right drawer/rail, popovers,
// Workbench + Local Explorer directory trees, clock, and keyboard shortcuts.
import { $, clamp, el, icon, notice } from "./dom.js";
import { createInlineBanner, resolveSurface } from "./surfaces/registry.js";
import { createArtifactSource, createLocalFileSource, createWorkbenchFileSource } from "./surfaces/sources.js";
import "./surfaces/markdown_surface.js";
import "./surfaces/asciidoc_surface.js";
import "./surfaces/json_surface.js";
import "./surfaces/html_surface.js";
import "./surfaces/pdf_surface.js";
import "./surfaces/code_surface.js";
import "./surfaces/terminal_surface.js";
import "./surfaces/browser_surface.js";

const MAX_LOCAL_FILE_BYTES = 32 * 1024 * 1024;

export function createWorkspace({
  field,
  getSession,
  onDrawerOpen,
  onStageChange,
  onDomainRequest,
  onSendToChat,
}) {
  const slots = new Map();
  const tabs = new Map();
  const popovers = [];
  const deck = $("stage-deck");
  const reader = $("reader");
  const tree = $("tree");
  const wbTree = $("wb-tree");
  const fileStatus = $("file-status");
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");

  let linked = false;
  let current = null;
  let staged = null;
  let activeDrawer = "";
  let stageMaximized = false;

  function isOsFullscreen() {
    return document.fullscreenElement === $("active");
  }

  function syncFullscreenUI() {
    const osFull = isOsFullscreen();
    document.body.classList.toggle("stage-max", stageMaximized);
    const label = stageMaximized ? "Restore Active Space" : "Maximize Active Space";
    $("enlarge").setAttribute("aria-pressed", String(stageMaximized));
    $("enlarge").setAttribute("aria-label", label);
    $("enlarge").title = label + " (F / Ctrl+Shift+F)";
    $("enlarge").querySelector("use").setAttribute("href", stageMaximized ? "#shrink" : "#expand");
    for (const entry of tabs.values()) {
      entry.instance?.syncFullscreen?.(stageMaximized, osFull);
    }
    requestAnimationFrame(() => field.syncAnchors());
  }

  function toggleStageFullscreen(forceState) {
    if ($("tuning").matches(":popover-open")) $("tuning").hidePopover();
    if (document.body.classList.contains("focus")) toggleTerrainFocus(false);
    stageMaximized = typeof forceState === "boolean" ? forceState : !stageMaximized;
    if (stageMaximized) {
      sideOpen(false);
      openDrawer("");
    }
    syncFullscreenUI();
  }

  async function toggleOsFullscreen() {
    try {
      if (isOsFullscreen()) {
        await document.exitFullscreen();
      } else {
        if (!stageMaximized) toggleStageFullscreen(true);
        await $("active").requestFullscreen();
      }
    } catch {
      notice("Browser fullscreen unavailable in this context.");
    }
  }

  document.addEventListener("fullscreenchange", () => {
    syncFullscreenUI();
  });

  function toggleTerrainFocus(forceState) {
    if ($("tuning").matches(":popover-open")) $("tuning").hidePopover();
    const next = typeof forceState === "boolean" ? forceState : !document.body.classList.contains("focus");
    if (next && stageMaximized) toggleStageFullscreen(false);
    const focused = document.body.classList.toggle("focus", next);
    const label = focused ? "Return to desk" : "Expand terrain";
    $("focus-mode").firstChild.nodeValue = label + " ";
    if (focused) sideOpen(false);
    field.rebuild();
  }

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
      if (next === "Explorer") refreshWorkbenchTree();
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
    staged = name || null;
    sideOpen(false);
    if (getComputedStyle($("drawer")).position === "fixed") openDrawer("");
    const atHome = current === null;
    const activeEntry = current ? tabs.get(current) : null;
    const isSurfaceTab = Boolean(activeEntry && !activeEntry.space && activeEntry.pane);
    $("welcome").hidden = Boolean(linked || staged || !atHome);
    $("home").hidden = Boolean(!linked || staged || !atHome);
    deck.hidden = !isSurfaceTab;
    reader.hidden = Boolean(staged || atHome || isSurfaceTab);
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
      if (tabs.has(tabId)) closeTab(tabId, { force: true });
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

  // Tabs (Home is the top '+' button; #tabs holds open spaces & surface tabs)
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
    const entry = { tab, label, title, dirty: false, ...meta };
    tabs.set(id, entry);
    $("tabs").append(tab);
    return entry;
  }

  function setTabDirty(id, dirty) {
    const entry = tabs.get(id);
    if (!entry) return;
    entry.dirty = Boolean(dirty);
    entry.tab.classList.toggle("dirty", entry.dirty);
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

  function destroyTab(id) {
    const item = tabs.get(id);
    if (!item) return;
    if (item.space) {
      const slot = slots.get(item.space);
      if (slot) slot.folded = false;
    }
    try {
      item.instance?.unmount?.();
    } catch { /* ignore unmount error */ }
    item.pane?.remove();
    item.tab.remove();
    tabs.delete(id);
    if (current === id) {
      const remaining = Array.from(tabs.keys());
      select(remaining.length ? remaining[remaining.length - 1] : null);
      if (!remaining.length) $("home-btn").focus();
    }
  }

  function closeTab(id, { force = false } = {}) {
    const item = tabs.get(id);
    if (!item) return;
    const dirty = !force && Boolean(item.dirty || item.instance?.isDirty?.());
    if (dirty && item.pane) {
      select(id);
      if (item.pane.querySelector(".close-confirm-banner")) return;
      const banner = createInlineBanner("Unsaved changes in this tab. Save before closing?", {
        kind: "warn",
        actions: [
          {
            label: "Save & close",
            accent: true,
            onClick: async b => {
              b.remove();
              const ok = await item.instance?.save?.();
              if (ok) destroyTab(id);
            },
          },
          {
            label: "Discard",
            danger: true,
            onClick: b => {
              b.remove();
              destroyTab(id);
            },
          },
          {
            label: "Cancel",
            onClick: b => b.remove(),
          },
        ],
      });
      banner.classList.add("close-confirm-banner");
      item.pane.prepend(banner);
      return;
    }
    destroyTab(id);
  }

  function select(id, stage = null) {
    const prev = current ? tabs.get(current) : null;
    const next = id && tabs.has(id) ? id : null;
    const item = next ? tabs.get(next) : null;
    const targetStage = item?.space || stage || null;

    if (prev && prev !== item) {
      prev.instance?.onDeactivate?.();
    }
    current = next;
    for (const [key, entry] of tabs) {
      const isCurrent = key === next;
      entry.tab.classList.toggle("current", isCurrent);
      entry.tab.firstChild.setAttribute("aria-current", isCurrent ? "page" : "false");
      if (entry.pane) entry.pane.hidden = !isCurrent;
    }
    for (const b of document.querySelectorAll("#tree button, #wb-tree button")) {
      if (b.dataset.file === next) b.setAttribute("aria-current", "true");
      else b.removeAttribute("aria-current");
    }
    showStage(targetStage);
    if (!next || !item) return;
    item.tab.scrollIntoView({ block: "nearest", inline: "nearest" });
    if (item.space) return;
    if (item.pane) {
      item.instance?.syncFullscreen?.(stageMaximized, isOsFullscreen());
      item.instance?.onActivate?.();
      return;
    }
    // Legacy non-surface document fallback
    reader.replaceChildren();
    reader.scrollTop = 0;
    if (typeof item.render === "function") {
      item.render(reader);
    } else if (Array.isArray(item.nodes)) {
      reader.append(el("h3", item.title), ...item.nodes);
    }
  }

  $("home-btn").onclick = () => select(null);

  function openDocument(id, title, renderOrNodes, opts = {}) {
    const isFn = typeof renderOrNodes === "function";
    let entry = tabs.get(id);
    if (!entry) {
      const pane = el("section", null, "surface-pane doc-pane");
      pane.dataset.tabId = id;
      pane.hidden = true;
      deck.append(pane);
      entry = addTab(id, title, {
        tooltip: opts.tooltip || title,
        sessionOwned: opts.sessionOwned !== false,
        pane,
        instance: null,
      });
    } else {
      entry.title = title;
      entry.label.textContent = title;
      entry.label.title = opts.tooltip || title;
    }
    entry.pane.replaceChildren();
    const head = el("div", null, "doc-pane-head");
    const maxBtn = el("button", null, "icon");
    maxBtn.type = "button";
    maxBtn.append(icon(stageMaximized ? "shrink" : "expand"));
    maxBtn.title = "Maximize Active Space (F)";
    maxBtn.setAttribute("aria-label", "Maximize Active Space");
    maxBtn.onclick = () => toggleStageFullscreen();
    const osBtn = el("button", null, "icon");
    osBtn.type = "button";
    osBtn.append(icon("os-full"));
    osBtn.title = "Browser fullscreen";
    osBtn.setAttribute("aria-label", "Browser fullscreen");
    osBtn.onclick = () => toggleOsFullscreen();
    head.append(el("span", title, "doc-pane-title"), maxBtn, osBtn);

    const body = el("article", null, "doc-pane-body");
    body.tabIndex = 0;
    if (isFn) renderOrNodes(body);
    else if (Array.isArray(renderOrNodes)) body.append(el("h3", title), ...renderOrNodes);
    entry.pane.append(head, body);
    entry.instance = {
      captureKeys: false,
      syncFullscreen(max) {
        maxBtn.querySelector("use")?.setAttribute("href", max ? "#shrink" : "#expand");
      },
      unmount() {},
    };
    select(id);
  }

  function openSurface(id, title, descriptor, opts = {}) {
    if (tabs.has(id)) {
      select(id);
      return tabs.get(id);
    }
    const spec = resolveSurface(descriptor);
    if (!spec) {
      notice("Unsupported surface type: " + title);
      return null;
    }
    const pane = el("section", null, "surface-pane");
    pane.dataset.tabId = id;
    pane.dataset.surface = spec.id;
    pane.hidden = true;
    deck.append(pane);

    const entry = addTab(id, title, {
      tooltip: opts.tooltip || descriptor?.source?.path || title,
      sessionOwned: opts.sessionOwned ?? descriptor?.source?.originType !== "local",
      localSource: descriptor?.source?.originType === "local",
      pane,
      instance: null,
    });

    const ctx = {
      ...descriptor,
      id,
      title,
      tooltip: entry.tooltip,
      getSession,
      setDirty: dirty => setTabDirty(id, dirty),
      setTitle(nextTitle) {
        entry.title = nextTitle;
        entry.label.textContent = nextTitle;
      },
      toggleStageFullscreen,
      toggleOsFullscreen,
      closeSelf: () => closeTab(id, { force: true }),
      sendToChat(payload) {
        onSendToChat?.(payload);
      },
    };
    entry.instance = spec.mount(pane, ctx);
    entry.instance?.syncFullscreen?.(stageMaximized, isOsFullscreen());
    select(id);
    return entry;
  }

  function openArtifact(artifact, sessionGetter = getSession) {
    const src = createArtifactSource(sessionGetter, artifact);
    openSurface("artifact:" + artifact.id, src.name, { source: src }, { tooltip: `Artifact · ${src.name}`, sessionOwned: true });
  }

  function openWorkbenchFile(workbench, relPath, meta = {}) {
    const src = createWorkbenchFileSource(getSession, workbench, relPath, meta);
    const id = `wb:${workbench}:${relPath}`;
    openSurface(id, src.name, { source: src }, { tooltip: `${workbench}/${relPath}`, sessionOwned: true });
  }

  // ---- Explorer: Mounted Workbenches (EVI-core /api/v1/files/tree) ----
  async function loadWbDirectory(parent, workbench, relPath = "") {
    const sess = getSession?.();
    if (!sess?.online) return;
    parent.append(el("p", "Loading…", "caption wb-loading"));
    try {
      const q = `files/tree?workbench=${encodeURIComponent(workbench)}&path=${encodeURIComponent(relPath)}`;
      const res = await sess.api(q);
      parent.querySelector(".wb-loading")?.remove();
      const entries = Array.isArray(res?.entries) ? res.entries : [];
      if (!entries.length) {
        parent.append(el("p", "Empty directory.", "caption"));
        return;
      }
      for (const item of entries) {
        if (item.kind === "dir") {
          const nested = directory(parent, item.name);
          nested.addEventListener("toggle", () => {
            if (nested.open) loadWbDirectory(nested, workbench, item.rel_path);
          }, { once: true });
        } else {
          const btn = el("button", item.name);
          btn.type = "button";
          btn.prepend(icon("page"));
          const id = `wb:${workbench}:${item.rel_path}`;
          btn.dataset.file = id;
          btn.onclick = () => openWorkbenchFile(workbench, item.rel_path, item);
          parent.append(btn);
        }
      }
      if (res.truncated) {
        parent.append(el("p", "Directory truncated at 400 entries.", "caption"));
      }
    } catch (err) {
      parent.querySelector(".wb-loading")?.remove();
      parent.append(el("p", err?.message || "Cannot read workbench directory.", "caption"));
    }
  }

  async function refreshWorkbenchTree() {
    const sec = $("wb-explorer-section");
    const sess = getSession?.();
    const mounts = sess?.state?.mounts || [];
    if (!sess?.online || !mounts.length) {
      sec.hidden = true;
      wbTree.replaceChildren();
      return;
    }
    sec.hidden = false;
    wbTree.replaceChildren();
    for (const wbId of mounts) {
      const rootDir = directory(wbTree, wbId, mounts.length === 1);
      if (mounts.length === 1) {
        loadWbDirectory(rootDir, wbId, "");
      } else {
        rootDir.addEventListener("toggle", () => {
          if (rootDir.open) loadWbDirectory(rootDir, wbId, "");
        }, { once: true });
      }
    }
  }

  $("refresh-wb-tree").onclick = () => refreshWorkbenchTree();

  // ---- Explorer: Local device folder/files (readwrite where supported) ----
  function fileRow(parent, name, id, source) {
    const button = el("button", name);
    button.type = "button";
    button.prepend(icon("page"));
    button.dataset.file = id;
    button.onclick = () => {
      const docSource = createLocalFileSource(source, id.replace(/^local:/, ""));
      openSurface(id, name, { source: docSource }, { tooltip: docSource.path, sessionOwned: false });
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
      if (item.localSource) destroyTab(key);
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
      parent.append(el("p", "Folder unavailable. Check permission.", "caption"));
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
      let root;
      try {
        root = await window.showDirectoryPicker({ mode: "readwrite" });
      } catch (err) {
        if (err?.name === "AbortError") return;
        root = await window.showDirectoryPicker({ mode: "read" });
      }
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
    let firstFile = null;
    for (const file of files) {
      if (file.size > MAX_LOCAL_FILE_BYTES) {
        notice("File exceeds 32 MiB preview limit: " + file.name);
        continue;
      }
      const id = "local:file:" + file.name + ":" + file.lastModified;
      if (!tree.querySelector(`[data-file="${CSS.escape(id)}"]`)) {
        fileRow(tree, file.name, id, file);
      }
      if (!firstFile) firstFile = { id, file };
    }
    if (firstFile) {
      const docSource = createLocalFileSource(firstFile.file, firstFile.file.name);
      openSurface(firstFile.id, firstFile.file.name, { source: docSource }, { tooltip: firstFile.file.name, sessionOwned: false });
    }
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

  $("enlarge").onclick = () => toggleStageFullscreen();
  $("focus-mode").onclick = () => toggleTerrainFocus();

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

  function isActiveSurfaceCapturing(target) {
    const activeEntry = current ? tabs.get(current) : null;
    if (!activeEntry?.instance?.captureKeys || !activeEntry.pane) return false;
    return activeEntry.pane.contains(target);
  }

  document.addEventListener("keydown", e => {
    if (e.isComposing || e.defaultPrevented) return;
    if (document.body.classList.contains("onboarding-active")) return;

    if (e.ctrlKey || e.metaKey) {
      if (e.code === "KeyK" && !e.shiftKey) {
        e.preventDefault();
        tuning.togglePopover();
        return;
      }
      if (e.code === "KeyS" && !e.shiftKey) {
        const activeEntry = current ? tabs.get(current) : null;
        if (activeEntry?.instance?.save) {
          e.preventDefault();
          activeEntry.instance.save();
          return;
        }
      }
      if (e.code === "KeyF" && e.shiftKey) {
        e.preventDefault();
        toggleStageFullscreen();
        return;
      }
      return;
    }

    if (e.altKey && e.code === "KeyF" && !e.repeat && !e.target.matches("input,textarea,select")) {
      e.preventDefault();
      toggleTerrainFocus();
      return;
    }

    const captured = isActiveSurfaceCapturing(e.target);

    if (e.key === "Escape" && !captured && !popovers.some(p => p.matches(":popover-open"))) {
      if (isOsFullscreen()) document.exitFullscreen().catch(() => {});
      else if (stageMaximized) toggleStageFullscreen(false);
      else if (document.body.classList.contains("focus")) toggleTerrainFocus(false);
      else if (!$("drawer").hidden) openDrawer("");
      else if ($("side").classList.contains("visible")) sideOpen(false);
      else if (staged) closeTab("space:" + staged, { force: true });
      else select(null);
      return;
    }

    if (!e.altKey && !captured && e.code === "KeyF" && !e.repeat && !e.target.matches("input,textarea,select")) {
      toggleStageFullscreen();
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
    openSurface,
    openArtifact,
    openWorkbenchFile,
    openSpace,
    closeTab,
    select,
    showStage: name => (name ? openSpace(name) : select(null)),
    openDrawer,
    sideOpen,
    toggleStageFullscreen,
    toggleOsFullscreen,
    refreshWorkbenchTree,
    updateClock,
    resetExplorer() {
      resetTree("");
      wbTree.replaceChildren();
      $("wb-explorer-section").hidden = true;
    },
    setLinked(value) {
      linked = Boolean(value);
      if (!linked) {
        for (const [id, entry] of Array.from(tabs.entries())) {
          if (entry.sessionOwned) destroyTab(id);
        }
        openDrawer("");
        wbTree.replaceChildren();
        $("wb-explorer-section").hidden = true;
        notice("");
      } else {
        refreshWorkbenchTree();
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
      if (stageMaximized) toggleStageFullscreen(false);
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
