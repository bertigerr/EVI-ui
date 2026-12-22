// Visual and non-sensitive node-profile preferences. Never persist tokens or chat content.
import { $, clamp, el, icon } from "./dom.js";

const PREF_KEY = "evi.active.visual.v2";
const SETTINGS_KEYS = ["density", "dot-size", "still", "wind", "tempo", "reveal"];
const DISPLAY_DEFAULTS = { resolution: "auto", diagonal: "27", scale: "100" };
const APPEARANCE_DEFAULTS = { panels: "glass", cursor: "prism" };
const VISUAL_DEFAULTS = { ...DISPLAY_DEFAULTS, ...APPEARANCE_DEFAULTS };
const SWATCHES = {
  Yellow: "#f1ce65",
  Violet: "#b19afd",
  Ice: "#86b8f5",
  Mint: "#62cfbb",
  Rose: "#ef96b9",
  Coral: "#ee9879",
};
const DEFAULT_PROFILES = {
  personal: { label: "Personal", url: "http://127.0.0.1:7700", color: "#f1ce65" },
  work: { label: "Work", url: "http://127.0.0.1:7701", color: "#b19afd" },
};

const HEX_RE = /^#[0-9a-f]{6}$/i;
const displayRatio = window.devicePixelRatio || 1;

export function createPrefs({ onVisualChange, onProfileSelect }) {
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
        }
        if (typeof src.url === "string" && src.url.trim().length <= 200) {
          prefs.profiles[key].url = src.url.trim();
        }
        if (typeof src.color === "string" && HEX_RE.test(src.color)) {
          prefs.profiles[key].color = src.color;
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
    return getComputedStyle($("scope-name")).color || activeProfile().color;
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
      const rgb = hex.slice(1).match(/../g).map(c => parseInt(c, 16));
      const level = 0.213 * rgb[0] + 0.715 * rgb[1] + 0.072 * rgb[2];
      const weight = isLight()
        ? Math.min(0.94, 97 / Math.max(level, 1))
        : Math.min(0.94, 102 / Math.max(255 - level, 1));
      const mixed = `color-mix(in srgb, ${hex} ${Math.round(100 * weight)}%, ${isLight() ? "#071021" : "white"})`;
      const btn = $("profile-" + key);
      if (btn) btn.style.setProperty("--profile", mixed);
      if (key === prefs.activeProfile) html.style.setProperty("--profile", mixed);
    }
    const current = activeProfile();
    $("accent").value = current.color;
    $("accent-value").value = current.color.toUpperCase();
    $("theme").replaceChildren(icon(isLight() ? "moon" : "sun"));
    const themeTitle = "Switch to " + (isLight() ? "dark" : "light") + " theme";
    $("theme").title = themeTitle;
    $("theme").setAttribute("aria-label", themeTitle);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.setAttribute("content", isLight() ? "#e7ebf1" : "#191d23");
    setPointer();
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
  for (const choice of views) {
    choice.onclick = () => {
      tuning.scrollTop = 0;
      for (const btn of views) {
        btn.setAttribute("aria-pressed", String(choice === btn));
        $(btn.getAttribute("aria-controls")).hidden = choice !== btn;
      }
    };
  }

  // Swatches
  for (const [label, color] of Object.entries(SWATCHES)) {
    const swatch = el("button");
    swatch.type = "button";
    swatch.style.backgroundColor = color;
    swatch.title = label;
    swatch.setAttribute("aria-label", label);
    swatch.onclick = () => {
      activeProfile().color = color;
      applyColours();
      save();
    };
    $("swatches").append(swatch);
  }

  $("accent").oninput = e => {
    if (!HEX_RE.test(e.target.value)) return;
    activeProfile().color = e.target.value;
    applyColours();
    save();
  };

  $("theme").onclick = () => {
    prefs.theme = isLight() ? "dark" : "light";
    applyColours();
    save();
  };

  for (const key of ["personal", "work"]) {
    $("profile-" + key).onclick = () => {
      prefs.activeProfile = key;
      updateProfileUI();
      applyColours();
      save();
      onProfileSelect(activeProfile(), key);
    };
  }

  $("profile-label").oninput = e => {
    const clean = e.target.value.trim().slice(0, 24);
    activeProfile().label = clean || (prefs.activeProfile === "work" ? "Work" : "Personal");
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

  return {
    prefs,
    save,
    activeProfile,
    emitVisual,
    updateProfileUI,
    applyColours,
    isServiceHidden(key) {
      return prefs.hiddenServices.includes(key);
    },
    setHiddenServices(list) {
      prefs.hiddenServices = list;
      save();
    },
  };
}
