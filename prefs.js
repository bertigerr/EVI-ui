// Visual and non-sensitive node-profile preferences. Never persist tokens or chat content.
import { $, clamp, el, icon } from "./dom.js";

const PREF_KEY = "evi.active.visual.v2";
const SETTINGS_KEYS = ["density", "dot-size", "still", "wind", "tempo", "reveal"];
const DISPLAY_DEFAULTS = { resolution: "auto", diagonal: "27", scale: "100" };
const APPEARANCE_DEFAULTS = { panels: "glass", cursor: "prism" };
const VISUAL_DEFAULTS = { ...DISPLAY_DEFAULTS, ...APPEARANCE_DEFAULTS };
const SWATCHES = {
  Gold: "#f1ce65",
  Violet: "#b19afd",
  Ice: "#86b8f5",
  Mint: "#62cfbb",
  Rose: "#ef96b9",
  Coral: "#ee9879",
};
const BRAND_DUETS = {
  "#f1ce65": "#d97706",
  "#b19afd": "#7c5cff",
  "#86b8f5": "#2563eb",
  "#62cfbb": "#059669",
  "#ef96b9": "#e11d48",
  "#ee9879": "#d95b38",
};
const DEFAULT_PROFILES = {
  personal: { label: "Personal", url: "http://127.0.0.1:7700", color: "#f1ce65", color2: "#d97706", singleStripe: false, customizedLabel: false, customizedColor: false },
  work: { label: "Work", url: "http://127.0.0.1:7701", color: "#b19afd", color2: "#7c5cff", singleStripe: false, customizedLabel: false, customizedColor: false },
};

function defaultPartnerColor(hex) {
  const clean = HEX_RE.test(hex) ? hex.toLowerCase() : "#f1ce65";
  if (BRAND_DUETS[clean]) return BRAND_DUETS[clean];
  const rgb = clean.slice(1).match(/../g).map(c => parseInt(c, 16));
  const darkened = rgb.map(c => clamp(Math.round(c * 0.72), 0, 255));
  return "#" + darkened.map(c => c.toString(16).padStart(2, "0")).join("");
}

const HEX_RE = /^#[0-9a-f]{6}$/i;
const displayRatio = window.devicePixelRatio || 1;

function mixAccentHex(hex, light) {
  const clean = HEX_RE.test(hex) ? hex : "#f1ce65";
  const rgb = clean.slice(1).match(/../g).map(c => parseInt(c, 16));
  const level = 0.213 * rgb[0] + 0.715 * rgb[1] + 0.072 * rgb[2];
  const weight = light
    ? Math.min(0.94, 97 / Math.max(level, 1))
    : Math.min(0.94, 102 / Math.max(255 - level, 1));
  const target = light ? [7, 16, 33] : [255, 255, 255];
  const mixedRgb = rgb.map((c, i) => clamp(Math.round(c * weight + target[i] * (1 - weight)), 0, 255));
  return {
    css: `color-mix(in srgb, ${clean} ${Math.round(100 * weight)}%, ${light ? "#071021" : "white"})`,
    hex: "#" + mixedRgb.map(c => c.toString(16).padStart(2, "0")).join(""),
  };
}

export function createPrefs({ onVisualChange, onProfileSelect, onProfileRequest, onThemeChange, onTuningTab } = {}) {
  const html = document.documentElement;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  const tuning = $("tuning");

  const prefs = {
    theme: "dark",
    pattern: "field",
    evolution: "1",
    showContext: true,
    activeProfile: "personal",
    hiddenServices: [],
    profiles: {
      personal: { ...DEFAULT_PROFILES.personal },
      work: { ...DEFAULT_PROFILES.work },
    },
    density: 125,
    "dot-size": 100,
    still: 32,
    wind: 65,
    tempo: 9,
    reveal: 72,
    animate: true,
    ...VISUAL_DEFAULTS,
  };

  for (const size of [13, 13.3, 14, 15, 15.6, 16, 17, 21.5, 23.8, 24, 25, 27, 28, 31.5, 32, 34, 38, 40, 42, 49]) {
    $("diagonal").add(new Option(size + "″", String(size)));
  }
  for (let pct = 75; pct <= 150; pct += 5) {
    $("scale").add(new Option(pct + "%", String(pct)));
  }

  // Load saved non-sensitive visual settings.
  try {
    const saved = JSON.parse(localStorage.getItem(PREF_KEY) || "null");
    if (saved && typeof saved === "object") {
      if (saved.theme === "light") prefs.theme = "light";
      if (saved.pattern === "ridge") prefs.pattern = "ridge";
      if (["0", "1", "2", "4"].includes(saved.evolution)) prefs.evolution = saved.evolution;
      if (typeof saved.showContext === "boolean") prefs.showContext = saved.showContext;
      if (typeof saved.animate === "boolean") prefs.animate = saved.animate;
      if (saved.activeProfile === "work" || saved.activeProfile === "personal") {
        prefs.activeProfile = saved.activeProfile;
      }
      if (Array.isArray(saved.hiddenServices)) {
        prefs.hiddenServices = saved.hiddenServices.filter(v => typeof v === "string").slice(0, 64);
      }
      for (const key of ["personal", "work"]) {
        const src = saved.profiles?.[key];
        if (!src || typeof src !== "object") continue;
        if (typeof src.label === "string" && src.label.trim()) {
          prefs.profiles[key].label = src.label.trim().slice(0, 24);
          if (typeof src.customizedLabel === "boolean") {
            prefs.profiles[key].customizedLabel = src.customizedLabel;
          } else {
            prefs.profiles[key].customizedLabel = prefs.profiles[key].label !== DEFAULT_PROFILES[key].label;
          }
        }
        if (typeof src.url === "string" && src.url.trim().length <= 200) {
          prefs.profiles[key].url = src.url.trim();
        }
        if (typeof src.color === "string" && HEX_RE.test(src.color)) {
          prefs.profiles[key].color = src.color;
          prefs.profiles[key].color2 = (typeof src.color2 === "string" && HEX_RE.test(src.color2))
            ? src.color2
            : defaultPartnerColor(src.color);
          if (typeof src.singleStripe === "boolean") {
            prefs.profiles[key].singleStripe = src.singleStripe;
          }
          if (typeof src.customizedColor === "boolean") {
            prefs.profiles[key].customizedColor = src.customizedColor;
          } else {
            prefs.profiles[key].customizedColor = src.color.toLowerCase() !== DEFAULT_PROFILES[key].color.toLowerCase();
          }
        }
      }
      for (const key of SETTINGS_KEYS) {
        if (Number.isFinite(saved[key])) {
          const input = $(key);
          input.valueAsNumber = saved[key];
          prefs[key] = input.valueAsNumber;
        }
      }
      for (const key of Object.keys(VISUAL_DEFAULTS)) {
        if (Array.from($(key).options).some(opt => opt.value === saved[key])) {
          prefs[key] = saved[key];
        }
      }
    }
  } catch { /* Private browsing or restricted storage. */ }

  function save() {
    try {
      localStorage.setItem(PREF_KEY, JSON.stringify(prefs));
    } catch { /* Keep preferences in memory only. */ }
  }

  function isLight() {
    return prefs.theme === "light";
  }

  function activeProfile() {
    return prefs.profiles[prefs.activeProfile] || prefs.profiles.personal;
  }

  function resolvedAccent() {
    const color = activeProfile().color;
    return mixAccentHex(HEX_RE.test(color) ? color : DEFAULT_PROFILES[prefs.activeProfile].color, isLight()).hex;
  }

  function setPointer() {
    const custom = prefs.cursor === "prism";
    document.body.classList.toggle("prism", custom);
    if (!custom) return;
    const accent = resolvedAccent();
    const rootPx = parseFloat(html.style.fontSize) || 16;
    const size = clamp(Math.round(rootPx * 1.65), 28, 52);
    const tip = Math.round((size * 3) / 32);
    const dark = !isLight();
    const edge = dark ? "#0c1019" : "#ffffff";
    const face = dark ? "#f4f8ff" : "#172239";
    const outline = "M3 3L21.5 16.5Q22.6 17.4 21.2 17.45L12.5 17.8L7.6 24.3Q6.8 25.4 6.6 24Z";
    const build = action => {
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 32 32">` +
        `<linearGradient id="g" x2=".65" y2="1">` +
        `<stop stop-color="${face}" stop-opacity=".96"/>` +
        `<stop offset=".55" stop-color="${action ? accent : face}" stop-opacity="${action ? .9 : .62}"/>` +
        `<stop offset="1" stop-color="${accent}" stop-opacity="${action ? 1 : .42}"/>` +
        `</linearGradient>` +
        `<g stroke-linejoin="round" stroke-linecap="round">` +
        `<path d="${outline}" stroke="${edge}" stroke-width="2.4" stroke-opacity=".62" fill="url(#g)"/>` +
        `<path d="M3 3L12.5 17.8L7.1 24.6Z" fill="${action ? face : accent}" fill-opacity=".52"/>` +
        `<path d="M4 4.5L12.5 17.8" stroke="${face}" stroke-width=".65" stroke-opacity=".65"/>` +
        `<path d="${outline}" fill="none" stroke="${face}" stroke-width="1"/>` +
        `</g></svg>`;
      return `url("data:image/svg+xml,${encodeURIComponent(svg)}") ${tip} ${tip}, ${action ? "pointer" : "default"}`;
    };
    html.style.setProperty("--prism-tip", build(false));
    html.style.setProperty("--prism-action", build(true));
  }

  function fitDisplay() {
    const auto = prefs.resolution === "auto";
    let base = clamp(Math.min(innerWidth * 0.0074 + 5.7, innerHeight * 0.0132 + 6.2), 14, 34);
    let hint = "Follows the window size. Select your monitor resolution to set its diagonal.";
    if (!auto) {
      const [width, height] = prefs.resolution.split("x").map(Number);
      const ppi = Math.hypot(width, height) / Number(prefs.diagonal);
      base = (30 * ppi) / (Math.hypot(3840, 2160) / 27) / displayRatio;
      hint = Math.round(ppi) + " ppi · Keeps text size steady as panels reflow.";
    }
    const requested = (base * Number(prefs.scale)) / 100;
    const size = clamp(requested, 13, Math.max(14, Math.min(innerWidth / 23, innerHeight / 32)));
    const applied = Math.round((100 * size) / base);
    if (size < requested) hint = `Showing ${applied}% to fit. Enlarge the window to use ${prefs.scale}%.`;
    if (size > requested) hint = `Showing ${applied}% to keep text readable on this display.`;
    html.style.fontSize = size + "px";
    document.body.classList.toggle("glass", prefs.panels === "glass");
    setPointer();
    $("diagonal-row").hidden = auto;
    $("viewport-size").value = innerWidth + " × " + innerHeight;
    $("display-hint").textContent = hint;
  }

  function applyColours(notify = true) {
    html.dataset.theme = prefs.theme;
    for (const key of ["personal", "work"]) {
      const hex = HEX_RE.test(prefs.profiles[key].color) ? prefs.profiles[key].color : DEFAULT_PROFILES[key].color;
      const mixed = mixAccentHex(hex, isLight()).css;
      const btn = $("profile-" + key);
      if (btn) btn.style.setProperty("--profile", mixed);
      if (key === prefs.activeProfile) html.style.setProperty("--profile", mixed);
    }
    const current = activeProfile();
    const cMain = HEX_RE.test(current.color) ? current.color : DEFAULT_PROFILES[prefs.activeProfile].color;
    const cPartner = HEX_RE.test(current.color2) ? current.color2 : defaultPartnerColor(cMain);
    const single = Boolean(current.singleStripe);
    html.style.setProperty("--brand-1", single ? cMain : cPartner);
    html.style.setProperty("--brand-2", cMain);
    $("accent").value = cMain;
    $("accent-value").value = cMain.toUpperCase();
    if ($("accent-2")) {
      $("accent-2").value = single ? cMain : cPartner;
      $("accent-2").disabled = single;
      $("accent-2-value").value = (single ? cMain : cPartner).toUpperCase();
      $("accent-2-row").classList.toggle("is-locked", single);
    }
    if ($("single-stripe")) $("single-stripe").checked = single;
    $("theme").replaceChildren(icon(isLight() ? "moon" : "sun"));
    const themeTitle = "Switch to " + (isLight() ? "dark" : "light") + " theme";
    $("theme").title = themeTitle;
    $("theme").setAttribute("aria-label", themeTitle);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.setAttribute("content", isLight() ? "#dce0e7" : "#141822");
    setPointer();
    onThemeChange?.(isLight());
    if (notify) emitVisual();
  }

  function updateProfileUI() {
    const current = activeProfile();
    $("profile-personal").textContent = prefs.profiles.personal.label;
    $("profile-work").textContent = prefs.profiles.work.label;
    $("profile-personal").setAttribute("aria-pressed", String(prefs.activeProfile === "personal"));
    $("profile-work").setAttribute("aria-pressed", String(prefs.activeProfile === "work"));
    $("profile-label").value = current.label;
    $("profile-url").value = current.url;
    $("accent-label").textContent = current.label + " colour";
    $("scope-name").textContent = current.label;
  }

  function applyPattern(name, notify = true) {
    const global = name === "field";
    prefs.pattern = global ? "field" : "ridge";
    document.body.classList.toggle("field", global);
    $("pattern").value = prefs.pattern;
    $("evolution-row").hidden = $("wind-row").hidden = !global;
    (global ? document.body : $("active")).prepend($("terrain"));
    if (notify) emitVisual();
  }

  function syncSliders(notify = true) {
    for (const key of SETTINGS_KEYS) {
      const val = $(key).valueAsNumber;
      prefs[key] = val;
      $(key + "-out").value = val + (key === "tempo" ? " s" : "%");
    }
    const animate = $("animate").checked && !reduce.matches;
    $("quiet").hidden = !reduce.matches || $("animate").checked;
    $("wind").disabled = $("evolution").disabled = !animate;
    if (notify) emitVisual();
  }

  function emitVisual() {
    const style = getComputedStyle(html);
    onVisualChange({
      pattern: prefs.pattern,
      density: prefs.density,
      dotSize: prefs["dot-size"],
      still: prefs.still,
      wind: prefs.wind,
      evolution: Number(prefs.evolution),
      tempo: prefs.tempo,
      reveal: prefs.reveal,
      animate: $("animate").checked && !reduce.matches,
      color: style.getPropertyValue("--dust").trim() || "#c4d6eb",
      line: style.getPropertyValue("--line").trim() || "#b7c8df",
      accent: resolvedAccent(),
      light: isLight(),
    });
  }

  function showDisplay() {
    for (const key of Object.keys(VISUAL_DEFAULTS)) $(key).value = prefs[key];
    fitDisplay();
  }

  // Tuning tabs
  const views = tuning.querySelectorAll("header [aria-controls]");
  function selectTuningTab(targetId) {
    tuning.scrollTop = 0;
    tuning.classList.toggle("panel-wide", targetId === "access-options" || targetId === "services-options");
    for (const btn of views) {
      const panelId = btn.getAttribute("aria-controls");
      const active = panelId === targetId;
      btn.setAttribute("aria-pressed", String(active));
      $(panelId).hidden = !active;
    }
    onTuningTab?.(targetId);
  }
  for (const choice of views) {
    choice.onclick = () => selectTuningTab(choice.getAttribute("aria-controls"));
  }

  // Swatches (two-tone brand pairs)
  for (const [label, color] of Object.entries(SWATCHES)) {
    const partner = defaultPartnerColor(color);
    const swatch = el("button");
    swatch.type = "button";
    swatch.style.background = `linear-gradient(135deg, ${partner} 50%, ${color} 50%)`;
    swatch.title = label;
    swatch.setAttribute("aria-label", label);
    swatch.onclick = () => {
      activeProfile().color = color;
      activeProfile().color2 = partner;
      activeProfile().customizedColor = true;
      applyColours();
      save();
    };
    $("swatches").append(swatch);
  }

  $("accent").oninput = e => {
    if (!HEX_RE.test(e.target.value)) return;
    activeProfile().color = e.target.value;
    activeProfile().customizedColor = true;
    applyColours();
    save();
  };

  if ($("accent-2")) {
    $("accent-2").oninput = e => {
      if (!HEX_RE.test(e.target.value)) return;
      activeProfile().color2 = e.target.value;
      activeProfile().customizedColor = true;
      applyColours();
      save();
    };
  }

  if ($("single-stripe")) {
    $("single-stripe").onchange = e => {
      activeProfile().singleStripe = Boolean(e.target.checked);
      applyColours();
      save();
    };
  }

  function toggleTheme() {
    prefs.theme = isLight() ? "dark" : "light";
    applyColours();
    save();
  }

  $("theme").onclick = toggleTheme;

  function setActiveProfile(key, { notify = true } = {}) {
    if (key !== "personal" && key !== "work") return;
    prefs.activeProfile = key;
    updateProfileUI();
    applyColours(notify);
    save();
  }

  for (const key of ["personal", "work"]) {
    $("profile-" + key).onclick = () => {
      if (onProfileRequest) {
        onProfileRequest(key, prefs.profiles[key]);
        return;
      }
      setActiveProfile(key);
      onProfileSelect?.(activeProfile(), key);
    };
  }

  $("profile-label").oninput = e => {
    const clean = e.target.value.trim().slice(0, 24);
    activeProfile().label = clean || (prefs.activeProfile === "work" ? "Work" : "Personal");
    activeProfile().customizedLabel = Boolean(clean);
    updateProfileUI();
    save();
  };

  $("profile-url").onchange = e => {
    activeProfile().url = e.target.value.trim().slice(0, 200);
    save();
  };

  // Display + Appearance controls
  tuning.onchange = e => {
    const id = e.target.id;
    if (Object.hasOwn(VISUAL_DEFAULTS, id)) {
      prefs[id] = e.target.value;
      fitDisplay();
      save();
    } else if (id === "pattern") {
      applyPattern(e.target.value);
      save();
    } else if (id === "evolution") {
      prefs.evolution = e.target.value;
      emitVisual();
      save();
    } else if (id === "animate") {
      prefs.animate = e.target.checked;
      syncSliders();
      save();
    } else if (SETTINGS_KEYS.includes(id)) {
      prefs[id] = e.target.valueAsNumber;
      save();
    }
  };

  $("appearance-options").addEventListener("input", e => {
    if (SETTINGS_KEYS.includes(e.target.id) || e.target.id === "animate") syncSliders();
  });

  $("reset-display").onclick = () => {
    Object.assign(prefs, DISPLAY_DEFAULTS);
    showDisplay();
    save();
  };

  $("reset").onclick = () => {
    Object.assign(prefs, APPEARANCE_DEFAULTS);
    showDisplay();
    for (const key of SETTINGS_KEYS) {
      const input = $(key);
      input.value = input.defaultValue;
      prefs[key] = input.valueAsNumber;
    }
    prefs.evolution = "1";
    $("evolution").value = "1";
    prefs.animate = !reduce.matches;
    $("animate").checked = prefs.animate;
    applyPattern("field", false);
    syncSliders();
    save();
  };

  $("show-context").checked = prefs.showContext;
  $("ctx").hidden = !prefs.showContext;
  $("show-context").onchange = e => {
    prefs.showContext = e.target.checked;
    $("ctx").hidden = !prefs.showContext;
    save();
  };

  // Initialize state cleanly
  $("evolution").value = prefs.evolution;
  $("animate").checked = prefs.animate && !reduce.matches;
  for (const key of SETTINGS_KEYS) $(key).valueAsNumber = prefs[key];
  updateProfileUI();
  showDisplay();
  applyPattern(prefs.pattern, false);
  applyColours(false);
  syncSliders(false);

  reduce.addEventListener("change", () => {
    $("animate").checked = prefs.animate && !reduce.matches;
    syncSliders();
  });
  window.addEventListener("resize", fitDisplay);

  function applyNodeSetup({ profile, label, color, url } = {}) {
    if (profile === "personal" || profile === "work") {
      prefs.activeProfile = profile;
    }
    const current = activeProfile();
    if (typeof label === "string" && label.trim()) {
      current.label = label.trim().slice(0, 24);
      current.customizedLabel = true;
    }
    if (typeof color === "string" && HEX_RE.test(color)) {
      current.color = color.toLowerCase();
      current.color2 = defaultPartnerColor(current.color);
      current.customizedColor = true;
    }
    if (typeof url === "string" && url.trim() && url.trim().length <= 200) {
      current.url = url.trim();
    }
    updateProfileUI();
    applyColours();
    save();
  }

  function previewColor(color) {
    if (typeof color !== "string" || !HEX_RE.test(color)) return;
    const mixed = mixAccentHex(color, isLight()).css;
    html.style.setProperty("--profile", mixed);
    html.style.setProperty("--brand-1", defaultPartnerColor(color));
    html.style.setProperty("--brand-2", color);
    setPointer();
    emitVisual();
  }

  function syncNodeFromState(data, origin = "") {
    if (!data || typeof data !== "object") return false;
    let changed = false;
    const targetKey = data.node_profile === "work" ? "work" : data.node_profile === "personal" ? "personal" : null;
    if (targetKey && prefs.activeProfile !== targetKey) {
      prefs.activeProfile = targetKey;
      changed = true;
    }
    const current = activeProfile();
    if (typeof origin === "string" && origin.trim() && origin.trim().length <= 200 && current.url !== origin.trim()) {
      current.url = origin.trim();
      changed = true;
    }
    if (
      typeof data.node_name === "string" &&
      data.node_name.trim() &&
      data.node_name.trim() !== "Workstation Node" &&
      !current.customizedLabel
    ) {
      const clean = data.node_name.trim().slice(0, 24);
      if (current.label !== clean) {
        current.label = clean;
        changed = true;
      }
    }
    if (typeof data.node_accent === "string" && HEX_RE.test(data.node_accent) && !current.customizedColor) {
      const cleanColor = data.node_accent.toLowerCase();
      if (current.color.toLowerCase() !== cleanColor) {
        current.color = cleanColor;
        current.color2 = defaultPartnerColor(cleanColor);
        changed = true;
      }
    }
    if (changed) {
      updateProfileUI();
      applyColours();
      save();
    }
    return changed;
  }

  function syncNodeLabel(nodeName) {
    if (typeof nodeName !== "string" || !nodeName.trim()) return false;
    const current = activeProfile();
    if (current.customizedLabel) return false;
    const clean = nodeName.trim().slice(0, 24);
    if (current.label === clean) return false;
    current.label = clean;
    updateProfileUI();
    save();
    return true;
  }

  return {
    prefs,
    SWATCHES,
    DEFAULT_PROFILES,
    partnerColor: defaultPartnerColor,
    save,
    isLight,
    toggleTheme,
    activeProfile,
    setActiveProfile,
    emitVisual,
    updateProfileUI,
    applyColours,
    applyPattern,
    applyNodeSetup,
    previewColor,
    syncNodeFromState,
    syncNodeLabel,
    openSettingsTab(panelId) {
      selectTuningTab(panelId);
      if (!tuning.matches(":popover-open")) tuning.showPopover();
    },
    isServiceHidden(key) {
      return prefs.hiddenServices.includes(key);
    },
    setHiddenServices(list) {
      prefs.hiddenServices = list;
      save();
    },
  };
}
