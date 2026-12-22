// Active Space Surface Registry & shared Surface Toolbar / inline banner primitives.
// Strictly uses safe DOM creation (zero innerHTML, zero native alert/confirm/prompt).
import { el, icon } from "../dom.js";

const surfaces = [];

export function registerSurface(spec) {
  if (!spec || !spec.id || typeof spec.canHandle !== "function" || typeof spec.mount !== "function") {
    throw new Error("Invalid surface registration.");
  }
  const idx = surfaces.findIndex(s => s.id === spec.id);
  if (idx >= 0) surfaces[idx] = spec;
  else surfaces.push(spec);
}

export function resolveSurface(descriptor) {
  let best = null;
  let bestScore = 0;
  for (const spec of surfaces) {
    const score = Number(spec.canHandle(descriptor) || 0);
    if (score > bestScore) {
      bestScore = score;
      best = spec;
    }
  }
  return best;
}

export function createSurfaceToolbar(
  ctx,
  {
    iconName = "page",
    title = "",
    badge = "",
    modes = [],
    activeMode = "",
    onModeChange,
    canSave = false,
    onSave,
    canAskEvi = true,
    onAskEvi,
    extraActions = [],
  } = {}
) {
  const bar = el("header", null, "surface-toolbar");

  const left = el("div", null, "surface-tb-left");
  left.append(icon(iconName));
  const titleEl = el("span", title, "surface-tb-title");
  titleEl.title = ctx?.tooltip || title;
  left.append(titleEl);
  const badgeEl = badge ? el("span", badge, "pill surface-tb-badge") : null;
  if (badgeEl) left.append(badgeEl);
  const dirtyEl = el("span", "Unsaved", "pill warn surface-dirty-pill");
  dirtyEl.hidden = true;
  left.append(dirtyEl);

  const center = el("div", null, "surface-tb-modes");
  const modeButtons = new Map();
  if (modes.length > 1) {
    center.setAttribute("role", "group");
    center.setAttribute("aria-label", "View mode");
    for (const m of modes) {
      const btn = el("button", m.label, "mode-btn");
      btn.type = "button";
      btn.setAttribute("aria-pressed", String(m.id === activeMode));
      btn.classList.toggle("active", m.id === activeMode);
      btn.onclick = () => {
        for (const [id, b] of modeButtons) {
          const on = id === m.id;
          b.classList.toggle("active", on);
          b.setAttribute("aria-pressed", String(on));
        }
        onModeChange?.(m.id);
      };
      modeButtons.set(m.id, btn);
      center.append(btn);
    }
  }

  const right = el("div", null, "surface-tb-right");
  for (const node of extraActions) {
    if (node) right.append(node);
  }

  let saveBtn = null;
  if (canSave && onSave) {
    saveBtn = el("button", null, "action surface-save-btn");
    saveBtn.type = "button";
    saveBtn.append(icon("save"), el("span", "Save"));
    saveBtn.title = "Save (Ctrl/Cmd+S)";
    saveBtn.disabled = true;
    saveBtn.onclick = () => onSave();
    right.append(saveBtn);
  }

  let askBtn = null;
  if (canAskEvi && ctx?.sendToChat) {
    askBtn = el("button", null, "action surface-ask-btn");
    askBtn.type = "button";
    askBtn.append(icon("send-arrow"), el("span", "Ask EVI"));
    askBtn.title = "Attach this file or selection to Chat";
    askBtn.onclick = () => {
      if (onAskEvi) onAskEvi();
      else ctx.sendToChat();
    };
    right.append(askBtn);
  }

  const maxBtn = el("button", null, "icon surface-max-btn");
  maxBtn.type = "button";
  maxBtn.append(icon("expand"));
  maxBtn.title = "Maximize Active Space (Ctrl+Shift+F)";
  maxBtn.setAttribute("aria-label", "Maximize Active Space");
  maxBtn.onclick = () => ctx?.toggleStageFullscreen?.();
  right.append(maxBtn);

  const osFullBtn = el("button", null, "icon surface-osfull-btn");
  osFullBtn.type = "button";
  osFullBtn.append(icon("os-full"));
  osFullBtn.title = "Toggle browser fullscreen";
  osFullBtn.setAttribute("aria-label", "Toggle browser fullscreen");
  osFullBtn.onclick = () => ctx?.toggleOsFullscreen?.();
  right.append(osFullBtn);

  bar.append(left, center, right);

  return {
    element: bar,
    setTitle(nextTitle) {
      titleEl.textContent = nextTitle;
      titleEl.title = nextTitle;
    },
    setBadge(nextBadge) {
      if (badgeEl) badgeEl.textContent = nextBadge;
    },
    setDirty(dirty) {
      dirtyEl.hidden = !dirty;
      if (saveBtn) saveBtn.disabled = !dirty;
    },
    setSaving(saving) {
      if (!saveBtn) return;
      saveBtn.disabled = Boolean(saving);
      const label = saveBtn.querySelector("span");
      if (label) label.textContent = saving ? "Saving…" : "Save";
    },
    setMode(modeId) {
      for (const [id, b] of modeButtons) {
        const on = id === modeId;
        b.classList.toggle("active", on);
        b.setAttribute("aria-pressed", String(on));
      }
    },
    syncFullscreen(stageMax, osFull) {
      maxBtn.querySelector("use")?.setAttribute("href", stageMax ? "#shrink" : "#expand");
      maxBtn.setAttribute("aria-pressed", String(Boolean(stageMax)));
      maxBtn.title = stageMax ? "Restore Active Space (Ctrl+Shift+F)" : "Maximize Active Space (Ctrl+Shift+F)";
      osFullBtn.setAttribute("aria-pressed", String(Boolean(osFull)));
    },
  };
}

export function createInlineBanner(message, { kind = "warn", actions = [] } = {}) {
  const banner = el("div", null, `surface-banner ${kind}`);
  banner.setAttribute("role", "status");
  banner.append(el("span", message, "surface-banner-text"));
  const row = el("div", null, "surface-banner-actions");
  for (const act of actions) {
    const btn = el("button", act.label, "action" + (act.accent ? " accent" : "") + (act.danger ? " danger" : ""));
    btn.type = "button";
    btn.onclick = () => act.onClick?.(banner);
    row.append(btn);
  }
  banner.append(row);
  return banner;
}
