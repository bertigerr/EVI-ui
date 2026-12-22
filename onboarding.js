// Full-screen Launch Splash, local session connect, and 3-step first-run onboarding wizard
// for EVI Active Space. Strictly CSP-safe (dom.js only), zero secret persistence.
import { $, brandLogo, el, icon } from "./dom.js";
import { nodeOrigin } from "./node.js";

const HEX_RE = /^#[0-9a-f]{6}$/i;
const ENTITY_NAME_RE = /^[A-Za-z][A-Za-z0-9-]{0,15}$/;
const CHATGPT_POLL_MS = 1200;
const CHATGPT_POLL_MAX_MS = 5 * 60 * 1000;

function safeAuthUrl(raw) {
  if (typeof raw !== "string" || !raw.trim()) return null;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.username || parsed.password) return null;
    if (parsed.protocol === "https:") return parsed.href;
    if (parsed.protocol === "http:" && ["127.0.0.1", "localhost"].includes(parsed.hostname)) {
      return parsed.href;
    }
    return null;
  } catch {
    return null;
  }
}

const STANDARD_PROVIDERS = [
  {
    id: "anthropic",
    label: "Anthropic",
    keyUrl: "https://platform.claude.com/settings/keys",
    placeholder: "sk-ant-…",
  },
  {
    id: "openai_compat",
    label: "OpenAI",
    keyUrl: "https://platform.openai.com/api-keys",
    placeholder: "sk-…",
  },
  {
    id: "gemini",
    label: "Google",
    keyUrl: "https://aistudio.google.com/api-keys",
    placeholder: "AIza…",
  },
];

const FALLBACK_PRESETS = {
  anthropic: [
    { id: "claude-sonnet-4-5", label: "Claude Sonnet 4.5" },
    { id: "claude-opus-4-1", label: "Claude Opus 4.1" },
    { id: "claude-haiku-4-5", label: "Claude Haiku 4.5" },
  ],
  openai_compat: [
    { id: "gpt-5", label: "GPT-5" },
    { id: "gpt-4.1", label: "GPT-4.1" },
    { id: "o4-mini", label: "o4-mini" },
  ],
  gemini: [
    { id: "gemini-2.5-pro", label: "Gemini 2.5 Pro" },
    { id: "gemini-2.5-flash", label: "Gemini 2.5 Flash" },
  ],
};

const PROVIDER_LABELS = {
  chatgpt: "ChatGPT",
  anthropic: "Anthropic",
  openai_compat: "OpenAI",
  gemini: "Google",
  custom: "Custom API",
};

const STEPS = [
  { key: "node", num: "01", label: "Node & Soul" },
  { key: "brief", num: "02", label: "Short Brief" },
  { key: "model", num: "03", label: "Model" },
];

const FALLBACK_BRIEF_OPTIONS = {
  personal: {
    address: ["Informal", "Formal"],
    occupation: ["Employee", "Business owner", "Freelance", "Student", "Home and family", "Creative work", "Other"],
    goals: [
      "Work",
      "Everyday tasks",
      "Learning",
      "Planning",
      "Research",
      "Creative ideas",
      "Conversation and support",
      "Programming",
      "A bit of everything",
    ],
    style: ["Friendly", "Professional", "Concise", "Detailed", "Humorous", "Adapt to context"],
  },
  work: {
    address: ["Informal", "Formal"],
    role: [
      "Engineering",
      "Product & Design",
      "Operations & IT",
      "Management",
      "Data & Analytics",
      "Security & Legal",
      "Other",
    ],
    goals: [
      "Code & architecture",
      "Docs & specs",
      "Issues & planning",
      "Meetings & comms",
      "Incident triage",
      "Research & analysis",
      "Automation & skills",
    ],
    style: [
      "Concise & direct",
      "Structured & detailed",
      "Formal & careful",
      "Direct pushback",
      "Adapt to context",
    ],
  },
};

const MAX_SOUL_IMPORT_BYTES = 16 * 1024;

export function isOnboardingNeeded(setup) {
  if (!setup || typeof setup !== "object") return false;
  if (typeof setup.onboarding_needed === "boolean") return setup.onboarding_needed;
  return !setup.connected || Boolean(setup.intro_needed);
}

export async function tryLocalBootstrap(profile = "") {
  if (!["127.0.0.1", "localhost"].includes(location.hostname)) return null;
  try {
    const headers = { "X-EVI-Bootstrap": "1" };
    let body;
    if (profile === "personal" || profile === "work") {
      headers["Content-Type"] = "application/json";
      body = JSON.stringify({ profile });
    }
    const res = await fetch("/_ui/bootstrap", {
      method: "POST",
      headers,
      body,
      credentials: "omit",
      redirect: "error",
      cache: "no-store",
      referrerPolicy: "no-referrer",
    });
    if (!res.ok) return null;
    const data = await res.json();
    if (!data || typeof data.origin !== "string" || typeof data.token !== "string") return null;
    if (profile && data.profile !== profile) return null;
    const token = data.token.trim();
    if (!token || /\s/.test(token)) return null;
    const origin = nodeOrigin(data.origin);
    return { origin, token, profile: data.profile === "work" ? "work" : "personal" };
  } catch {
    return null;
  }
}

function normalizeModels(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const out = [];
  for (const item of list) {
    const id = typeof item === "string" ? item.trim() : typeof item?.id === "string" ? item.id.trim() : "";
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const label =
      typeof item === "object" && typeof item?.label === "string" && item.label.trim()
        ? item.label.trim()
        : id;
    out.push({ id, label });
  }
  return out;
}

function validateGatewayUrl(raw) {
  const text = raw.trim();
  if (!text) throw new Error("Enter a Base URL (e.g. https://gateway.example/v1).");
  let url;
  try {
    url = new URL(text);
  } catch {
    throw new Error("Base URL must be a valid https:// or loopback http:// URL.");
  }
  const local = ["127.0.0.1", "localhost"].includes(url.hostname);
  if (
    !(url.protocol === "https:" || (local && url.protocol === "http:")) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw new Error("Use an https:// or loopback http:// URL without credentials or query params.");
  }
  return url.href.replace(/\/+$/, "");
}

function makeMark() {
  const mark = el("span", null, "mark");
  mark.append(el("i"), el("i"), el("i"), el("i"));
  return mark;
}

function renderStepper(activeKey) {
  const nav = el("ol", null, "ob-steps");
  nav.setAttribute("aria-label", "Onboarding steps");
  const activeIdx = STEPS.findIndex(s => s.key === activeKey);
  STEPS.forEach((item, idx) => {
    const cls =
      idx === activeIdx
        ? "ob-step current"
        : idx < activeIdx
          ? "ob-step done"
          : "ob-step";
    const li = el("li", null, cls);
    if (idx === activeIdx) li.setAttribute("aria-current", "step");
    li.append(el("span", item.num, "ob-step-num"), el("span", item.label, "ob-step-label"));
    nav.append(li);
  });
  return nav;
}

export function createOnboarding({
  prefs,
  field,
  getSession,
  connectNode,
  forceOnboarding = false,
  initialNodeUrl = "",
  onComplete,
  onExitToActiveSpace,
}) {
  const overlay = $("onboarding");
  const stage = $("ob-stage");
  const themeBtn = $("ob-theme");

  let active = true;
  let step = "splash";
  let setup = null;
  let bootPromise = null;
  let completedInSession = false;
  let pollTimer = 0;
  let pollGen = 0;
  let pollStartedAt = 0;
  let connectPollTimer = 0;
  let connectPollGen = 0;

  const initialState = () => ({
    starting: false,
    connecting: false,
    submitting: false,
    connectUrl: initialNodeUrl || prefs.activeProfile().url || "http://127.0.0.1:7700",
    connectNote: "",
    connectNoteKind: "",
    connectBackStep: "splash",
    connectProfile: "",
    connectAutoDetect: true,
    pendingRemote: null,

    operatorName: "",
    briefAddress: "",
    briefRoleOrOcc: "",
    briefGoals: [],
    briefStyle: "",

    nodeProfile: prefs.prefs.activeProfile === "work" ? "work" : "personal",
    nodeNameCustomized: false,
    accentCustomized: false,
    modelModeCustomized: false,

    soulMode: "new",
    soulSource: "",
    soulImportName: "",
    soulImportText: "",
    soulImportErr: "",

    modelMode: prefs.prefs.activeProfile === "work" ? "custom" : "chatgpt",
    keepCurrent: false,

    chatgptStatus: "idle",
    chatgptUrl: "",
    chatgptModels: [],
    chatgptModel: "",
    chatgptAccount: "",
    chatgptError: "",

    stdProvider: "anthropic",
    stdApiKey: "",
    stdModels: [],
    stdModel: "",
    stdCustomMode: false,
    stdCustomModel: "",
    stdProbing: false,
    stdProbeNote: "",
    stdProbeKind: "",

    customBaseUrl: "",
    customProtocol: "custom",
    customDetectedProtocol: "",
    customApiKey: "",
    customModels: [],
    customModel: "",
    customManualMode: false,
    customManualModel: "",
    customProbing: false,
    customProbeNote: "",
    customProbeKind: "",

    nodeName: prefs.activeProfile().label || "Personal",
    accentColor: prefs.activeProfile().color || "#f1ce65",
    entityName: "EVI",
  });
  let state = initialState();

  function syncThemeButton(light = prefs.isLight()) {
    themeBtn.replaceChildren(icon(light ? "moon" : "sun"));
    const title = "Switch to " + (light ? "dark" : "light") + " theme";
    themeBtn.title = title;
    themeBtn.setAttribute("aria-label", title);
  }

  themeBtn.onclick = () => prefs.toggleTheme();
  syncThemeButton();

  function stopChatgptPoll() {
    if (pollTimer) {
      clearTimeout(pollTimer);
      pollTimer = 0;
    }
    pollGen++;
  }

  function stopConnectPoll() {
    if (connectPollTimer) {
      clearTimeout(connectPollTimer);
      connectPollTimer = 0;
    }
    connectPollGen++;
  }

  function isLoopbackUrl(raw) {
    try {
      const u = new URL(String(raw || "").trim());
      return u.protocol === "http:" && ["127.0.0.1", "localhost"].includes(u.hostname);
    } catch {
      return false;
    }
  }

  function inferConnectProfile(rawUrl, explicitProfile = "") {
    if (explicitProfile === "work" || explicitProfile === "personal") return explicitProfile;
    try {
      const u = new URL(String(rawUrl || "").trim());
      if (["127.0.0.1", "localhost"].includes(u.hostname)) {
        if (u.port === "7701") return "work";
        if (u.port === "7700") return "personal";
      }
    } catch {
      // Ignore unparseable partial URL while typing.
    }
    return "";
  }

  function wipeDomSecrets() {
    for (const input of overlay.querySelectorAll('input[type="password"]')) {
      input.value = "";
    }
  }

  function wipeSecrets() {
    state.stdApiKey = "";
    state.customApiKey = "";
    state.pendingRemote = null;
    wipeDomSecrets();
  }

  function resetSession() {
    stopChatgptPoll();
    stopConnectPoll();
    wipeSecrets();
    setup = null;
    completedInSession = false;
    state = initialState();
    stage.replaceChildren();
  }

  function shouldRequireOnboarding(setupData) {
    if (completedInSession) return false;
    return Boolean(forceOnboarding || isOnboardingNeeded(setupData));
  }

  function presetsFor(provider) {
    const remote = normalizeModels(setup?.presets?.[provider]);
    return remote.length ? remote : FALLBACK_PRESETS[provider] || [];
  }

  function hydrateFromSetup(setupData) {
    setup = setupData || null;
    if (!setup) return;
    if (setup.node_profile === "work" || setup.node_profile === "personal") {
      state.nodeProfile = setup.node_profile;
      if (!state.accentCustomized) {
        state.accentColor =
          typeof setup.node_accent === "string" && HEX_RE.test(setup.node_accent)
            ? setup.node_accent.toLowerCase()
            : setup.node_profile === "work"
              ? "#b19afd"
              : "#f1ce65";
        if (active) prefs.previewColor(state.accentColor);
      }
      if (!state.nodeNameCustomized) {
        state.nodeName = setup.node_profile === "work" ? "" : "Personal";
      }
      if (!state.modelModeCustomized && !setup.connected) {
        state.modelMode = setup.node_profile === "work" ? "custom" : "chatgpt";
      }
    }
    if (typeof setup.operator_name === "string" && setup.operator_name.trim() && !state.operatorName) {
      state.operatorName = setup.operator_name.trim().slice(0, 48);
    }
    if (setup.user_brief && typeof setup.user_brief === "object") {
      if (typeof setup.user_brief.address === "string" && !state.briefAddress) {
        state.briefAddress = setup.user_brief.address;
      }
      const roleVal = setup.node_profile === "work" ? setup.user_brief.role : setup.user_brief.occupation;
      if (typeof roleVal === "string" && !state.briefRoleOrOcc) {
        state.briefRoleOrOcc = roleVal;
      }
      if (typeof setup.user_brief.goals === "string" && !state.briefGoals.length) {
        state.briefGoals = setup.user_brief.goals
          .split(",")
          .map(g => g.trim())
          .filter(Boolean);
      }
      if (typeof setup.user_brief.style === "string" && !state.briefStyle) {
        state.briefStyle = setup.user_brief.style;
      }
    }
    if (typeof setup.node_name === "string" && setup.node_name.trim()) {
      const cleanedNode = setup.node_name.trim().slice(0, 24);
      const isDefaultFreshWork = !setup.onboarding_complete && setup.node_profile === "work" && cleanedNode === "Work";
      if (setup.onboarding_complete || (cleanedNode !== "Workstation Node" && !isDefaultFreshWork)) {
        state.nodeName = cleanedNode;
      }
    }
    if (
      typeof setup.entity_name === "string" &&
      ENTITY_NAME_RE.test(setup.entity_name.trim()) &&
      !setup.entity_name.trim().endsWith("-")
    ) {
      state.entityName = setup.entity_name.trim();
    }
    const sources = Array.isArray(setup.soul_sources) ? setup.soul_sources : [];
    if (sources.length && !state.soulSource) {
      state.soulSource = sources[0].id;
    }
    if (setup.connected && !state.keepCurrent && forceOnboarding) {
      state.keepCurrent = true;
    }
    if (setup.connected && setup.provider === "chatgpt") {
      state.modelMode = "chatgpt";
    } else if (setup.connected && ["anthropic", "openai_compat", "gemini"].includes(setup.provider)) {
      if (setup.base_url) {
        state.modelMode = "custom";
        state.customBaseUrl = setup.base_url;
        state.customProtocol = setup.provider;
      } else {
        state.modelMode = "standard";
        state.stdProvider = setup.provider;
      }
    }
    if (!state.stdModel) {
      const list = presetsFor(state.stdProvider);
      state.stdModel = list[0]?.id || "";
    }
  }

  function ensureTerrainInBody() {
    const terrainEl = $("terrain");
    if (terrainEl && terrainEl.parentNode !== document.body) {
      document.body.prepend(terrainEl);
    }
  }

  function show(targetStep = "splash", { note = "", noteKind = "", url = "", profile = "", autoDetect = true } = {}) {
    active = true;
    if (url) state.connectUrl = url;
    state.connectProfile = profile === "work" || profile === "personal" ? profile : "";
    state.connectAutoDetect = autoDetect !== false;
    if (note) {
      state.connectNote = note;
      state.connectNoteKind = noteKind || "warn";
    } else if (targetStep === "splash") {
      state.connectNote = "";
      state.connectNoteKind = "";
    }
    document.body.classList.add("onboarding-active");
    document.body.classList.remove("ob-booting");
    overlay.hidden = false;
    ensureTerrainInBody();
    goToStep(targetStep);
    requestAnimationFrame(() => field.rebuild());
  }

  function hide() {
    stopChatgptPoll();
    stopConnectPoll();
    wipeSecrets();
    active = false;
    overlay.hidden = true;
    stage.replaceChildren();
    document.body.classList.remove("onboarding-active", "ob-booting");
    prefs.applyPattern(prefs.prefs.pattern, false);
    requestAnimationFrame(() => field.rebuild());
  }

  function setBootDone() {
    document.body.classList.remove("ob-booting");
  }

  function setBootPromise(promise) {
    bootPromise = promise;
    if (promise) {
      promise.finally(() => {
        if (bootPromise === promise) bootPromise = null;
      });
    }
  }

  function goToStep(nextStep) {
    if (nextStep !== "model") stopChatgptPoll();
    if (nextStep !== "connect") {
      stopConnectPoll();
      state.pendingRemote = null;
    }
    step = nextStep;
    overlay.dataset.step = nextStep;
    render();
    if (nextStep === "model" && state.modelMode === "chatgpt" && state.chatgptStatus === "pending") {
      startChatgptPoll();
    }
  }

  function resolvedModelSelection() {
    if (state.keepCurrent && setup?.connected) {
      const prov = setup.provider || "openai_compat";
      return {
        provider: prov,
        providerLabel: PROVIDER_LABELS[prov] || prov,
        model: setup.model || "",
        base_url: setup.base_url || "",
        api_key: "",
        chatgpt_account: typeof setup.chatgpt_account === "string" ? setup.chatgpt_account : "",
        keepCurrent: true,
      };
    }
    if (state.modelMode === "chatgpt") {
      return {
        provider: "chatgpt",
        providerLabel: "ChatGPT",
        model: state.chatgptModel.trim(),
        base_url: "",
        api_key: "",
        chatgpt_account: state.chatgptAccount,
        keepCurrent: false,
      };
    }
    if (state.modelMode === "standard") {
      const modelId = (state.stdCustomMode ? state.stdCustomModel : state.stdModel).trim();
      return {
        provider: state.stdProvider,
        providerLabel: PROVIDER_LABELS[state.stdProvider] || state.stdProvider,
        model: modelId,
        base_url: "",
        api_key: state.stdApiKey.trim(),
        chatgpt_account: "",
        keepCurrent: false,
      };
    }
    const effectiveProtocol =
      state.customDetectedProtocol ||
      (state.customProtocol === "custom" ? "openai_compat" : state.customProtocol);
    const hasList = state.customModels.length > 0 && !state.customManualMode;
    const modelId = (hasList ? state.customModel : state.customManualModel).trim();
    return {
      provider: effectiveProtocol,
      providerLabel: PROVIDER_LABELS[effectiveProtocol] || "Custom API",
      model: modelId,
      base_url: state.customBaseUrl.trim(),
      api_key: state.customApiKey.trim(),
      chatgpt_account: "",
      keepCurrent: false,
    };
  }

  async function attemptBootstrapAndRoute() {
    if (state.starting) return;
    state.starting = true;
    render();
    try {
      // Wait for initial silent bootstrap if it is still running.
      if (bootPromise) {
        await bootPromise;
      }
      const existing = getSession();
      if (existing?.online) {
        const setupData = setup || (await existing.api("setup").catch(() => null));
        if (setupData) hydrateFromSetup(setupData);
        state.starting = false;
        if (shouldRequireOnboarding(setupData)) {
          goToStep("node");
        } else {
          hide();
          onExitToActiveSpace?.();
        }
        return;
      }

      // Fresh attempt to auto-detect local loopback token.
      const boot = await tryLocalBootstrap();
      if (boot) {
        state.connectUrl = boot.origin;
        const result = await connectNode(boot.origin, boot.token, { silent: true });
        if (result.ok) {
          if (result.setup) hydrateFromSetup(result.setup);
          state.starting = false;
          if (shouldRequireOnboarding(result.setup)) {
            goToStep("node");
          } else {
            hide();
            onExitToActiveSpace?.();
          }
          return;
        }
        state.starting = false;
        state.connectNote =
          result.reason || `Local node is not reachable at ${boot.origin}. Start it with: evi up --ui`;
        state.connectNoteKind = "warn";
        goToStep("connect");
        return;
      }

      state.starting = false;
      state.connectNote = "Local node was not detected automatically. Start EVI with `evi up --ui` or link manually below.";
      state.connectNoteKind = "warn";
      goToStep("connect");
    } catch {
      state.starting = false;
      state.connectNote = "Could not connect automatically. Enter your node URL and session token below.";
      state.connectNoteKind = "warn";
      goToStep("connect");
    }
  }

  // ---- Screen 0: Launch Splash ----
  function renderSplash() {
    const wrap = el("div", null, "ob-splash");

    const logo = el("div", null, "ob-logo");
    logo.setAttribute("role", "img");
    logo.setAttribute("aria-label", "EVI");
    logo.append(brandLogo());

    const startBtn = el("button", null, "ob-start-btn");
    startBtn.id = "ob-start";
    startBtn.type = "button";
    startBtn.disabled = state.starting;
    startBtn.append(el("span", state.starting ? "Connecting…" : "Start"), icon("send-arrow"));
    startBtn.onclick = () => attemptBootstrapAndRoute();

    const manual = el("button", "Connect manually", "ob-manual-link");
    manual.id = "ob-manual-link";
    manual.type = "button";
    manual.disabled = state.starting;
    manual.onclick = () => {
      state.connectNote = "";
      state.connectNoteKind = "";
      state.connectBackStep = "splash";
      state.connectProfile = "";
      state.connectAutoDetect = false;
      goToStep("connect");
    };

    wrap.append(logo, startBtn);
    stage.replaceChildren(wrap, manual);

    if (!state.starting) {
      requestAnimationFrame(() => startBtn.focus());
    }
  }

  // ---- Screen 0b: Inline Connect Local Node ----
  function renderConnect() {
    stopConnectPoll();
    const targetProfile = inferConnectProfile(state.connectUrl, state.connectProfile);
    const card = el("div", null, "ob-card ob-card-narrow");
    const eyebrow = el("div", null, "domain caps");
    eyebrow.append(makeMark(), el("span", "Local session"));
    const title = el("h1", "Connect to EVI", "ob-title");
    const desc = el("p", "Link your running EVI node. Session tokens remain in memory only.", "ob-desc");

    const form = el("form", null, "ob-form");
    form.autocomplete = "off";

    const urlLabel = el("label", "Node URL", "ob-field");
    const urlInput = el("input");
    urlInput.id = "ob-node-url";
    urlInput.type = "url";
    urlInput.required = true;
    urlInput.spellcheck = false;
    urlInput.autocomplete = "off";
    urlInput.placeholder = "http://127.0.0.1:7700";
    urlInput.value = state.connectUrl;
    urlInput.disabled = state.connecting;
    urlInput.oninput = () => {
      stopConnectPoll();
      state.connectUrl = urlInput.value;
      state.connectProfile = "";
    };
    urlLabel.append(urlInput);

    const tokenLabel = el("label", "Session token", "ob-field");
    const tokenInput = el("input");
    tokenInput.id = "ob-node-token";
    tokenInput.type = "password";
    tokenInput.required = true;
    tokenInput.autocomplete = "off";
    tokenInput.placeholder = "Auto-detected locally, or paste from ui.token";
    tokenInput.disabled = state.connecting;
    tokenInput.oninput = () => {
      if (tokenInput.value) stopConnectPoll();
    };
    tokenLabel.append(tokenInput);

    const status = el("p", state.connectNote, "status-note" + (state.connectNoteKind ? " " + state.connectNoteKind : ""));
    status.setAttribute("role", "alert");

    const remoteBox = el("div", null, "confirm-box");
    remoteBox.hidden = !state.pendingRemote;
    if (state.pendingRemote) {
      remoteBox.append(
        el(
          "p",
          `Send the session token to ${state.pendingRemote.origin}? Continue only if this is your trusted EVI node.`
        )
      );
      const rActions = el("div", null, "confirm-actions");
      const rCancel = el("button", "Cancel", "action");
      rCancel.type = "button";
      rCancel.onclick = () => {
        state.pendingRemote = null;
        renderConnect();
      };
      const rOk = el("button", "Trust & Connect", "action accent");
      rOk.type = "button";
      rOk.onclick = () => {
        const pending = state.pendingRemote;
        state.pendingRemote = null;
        if (pending) performManualConnect(pending.origin, pending.token);
      };
      rActions.append(rCancel, rOk);
      remoteBox.append(rActions);
    }

    async function performManualConnect(origin, token) {
      stopConnectPoll();
      state.connecting = true;
      state.connectNote = "Connecting to node…";
      state.connectNoteKind = "";
      renderConnect();
      const res = await connectNode(origin, token, { silent: false });
      state.connecting = false;
      if (res.ok) {
        if (res.setup) hydrateFromSetup(res.setup);
        if (shouldRequireOnboarding(res.setup)) {
          goToStep("node");
        } else {
          hide();
          onExitToActiveSpace?.();
        }
      } else {
        state.connectNote = res.reason || "Connection failed. Check the node URL and token.";
        state.connectNoteKind = "err";
        renderConnect();
      }
    }

    form.onsubmit = event => {
      event.preventDefault();
      if (state.connecting) return;
      const rawToken = tokenInput.value.trim();
      tokenInput.value = "";
      state.pendingRemote = null;
      try {
        const origin = nodeOrigin(urlInput.value.trim());
        state.connectUrl = origin;
        if (!rawToken || /\s/.test(rawToken)) {
          throw new Error("Paste only the session token (no spaces).");
        }
        const parsed = new URL(origin);
        const local = ["127.0.0.1", "localhost"].includes(parsed.hostname);
        if (!local) {
          state.pendingRemote = { origin, token: rawToken };
          renderConnect();
          return;
        }
        performManualConnect(origin, rawToken);
      } catch (err) {
        state.connectNote = err.message;
        state.connectNoteKind = "err";
        renderConnect();
      }
    };

    const actions = el("div", null, "ob-actions");
    const backBtn = el("button", "Back", "action");
    backBtn.type = "button";
    backBtn.disabled = state.connecting;
    backBtn.onclick = () => {
      state.pendingRemote = null;
      const target = state.connectBackStep === "node" && getSession()?.online ? "node" : "splash";
      state.connectBackStep = "splash";
      goToStep(target);
    };

    const retryBtn = el("button", "Retry auto-detect", "action");
    retryBtn.id = "ob-retry-bootstrap";
    retryBtn.type = "button";
    retryBtn.disabled = state.connecting;
    retryBtn.onclick = async () => {
      stopConnectPoll();
      const wantProfile = state.connectProfile || (inferConnectProfile(state.connectUrl) === "work" ? "work" : "");
      state.connecting = true;
      state.connectNote = "Checking for local node…";
      state.connectNoteKind = "";
      renderConnect();
      const boot = await tryLocalBootstrap(wantProfile);
      if (!boot) {
        const startCmd = wantProfile === "work" ? "evi-app --work" : "evi-app";
        state.connecting = false;
        state.connectNote = `No local ui.token detected. Start node with: ${startCmd}`;
        state.connectNoteKind = "warn";
        renderConnect();
        return;
      }
      state.connectUrl = boot.origin;
      await performManualConnect(boot.origin, boot.token);
    };

    const submitBtn = el("button", null, "action accent ob-primary");
    submitBtn.type = "submit";
    submitBtn.disabled = state.connecting;
    submitBtn.append(el("span", state.connecting ? "Connecting…" : "Connect"), icon("send-arrow"));

    const rightGroup = el("div", null, "ob-actions-right");
    rightGroup.append(retryBtn, submitBtn);
    actions.append(backBtn, rightGroup);

    const hint = el("p", null, "ob-hint");
    const startCmd = targetProfile === "work" ? "evi --work up --ui" : "evi up --ui";
    const tokenHintPath = targetProfile === "work" ? "~/.evi-work/runtime/ui.token" : "~/.evi/runtime/ui.token";
    hint.append(
      "Loopback tokens are detected automatically once the node is running (",
      el("code", startCmd),
      "). Manual fallback: ",
      el("code", tokenHintPath)
    );

    form.append(urlLabel, tokenLabel, remoteBox, status, actions);
    card.append(eyebrow, title, desc, form, hint);
    stage.replaceChildren(card);

    if (!state.connecting && !state.pendingRemote) {
      requestAnimationFrame(() => tokenInput.focus());
      if (
        state.connectAutoDetect &&
        ["127.0.0.1", "localhost"].includes(location.hostname) &&
        isLoopbackUrl(state.connectUrl)
      ) {
        const myGen = ++connectPollGen;
        const explicitProfile = state.connectProfile;
        const expectedOrigin = nodeOrigin(state.connectUrl);
        const tick = async () => {
          if (!active || step !== "connect" || myGen !== connectPollGen || state.connecting || state.pendingRemote) {
            return;
          }
          if (tokenInput.value.trim()) return;
          const boot = await tryLocalBootstrap(explicitProfile);
          if (!active || step !== "connect" || myGen !== connectPollGen || state.connecting || tokenInput.value.trim()) {
            return;
          }
          if (boot && (!explicitProfile || boot.origin === expectedOrigin)) {
            state.connectUrl = boot.origin;
            const res = await connectNode(boot.origin, boot.token, { silent: true });
            if (!active || step !== "connect" || myGen !== connectPollGen) return;
            if (res.ok) {
              if (res.setup) hydrateFromSetup(res.setup);
              if (shouldRequireOnboarding(res.setup)) {
                goToStep("node");
              } else {
                hide();
                onExitToActiveSpace?.();
              }
              return;
            }
          }
          connectPollTimer = setTimeout(tick, 2000);
        };
        connectPollTimer = setTimeout(tick, 2000);
      }
    }
  }

  // ---- Step 2: Short Brief (Operator & Context) ----
  function briefOptionsFor(profileKey) {
    const remote = setup?.brief_options?.[profileKey];
    if (remote && typeof remote === "object") return remote;
    return FALLBACK_BRIEF_OPTIONS[profileKey] || FALLBACK_BRIEF_OPTIONS.personal;
  }

  function renderBriefStep() {
    const isWork = state.nodeProfile === "work";
    const opts = briefOptionsFor(state.nodeProfile);
    const card = el("div", null, "ob-card ob-card-wide");
    const title = el("h1", isWork ? "Quick work brief" : "Quick personal brief", "ob-title");
    const desc = el(
      "p",
      isWork
        ? "Tailors your isolated Work node (USER.md). Every chip below is optional."
        : "Tailors your Personal node (USER.md) so EVI matches your style. Every chip below is optional.",
      "ob-desc"
    );

    const form = el("form", null, "ob-form");
    form.autocomplete = "off";

    const fieldLabel = el("label", "Operator name", "ob-field");
    const input = el("input");
    input.id = "ob-operator-name";
    input.type = "text";
    input.maxLength = 48;
    input.required = true;
    input.autocomplete = "off";
    input.placeholder = "e.g. Alex";
    input.value = state.operatorName;
    input.oninput = () => {
      state.operatorName = input.value;
      errNote.textContent = "";
    };
    fieldLabel.append(input);
    form.append(fieldLabel);

    function addChipGroup(labelText, items, selectedValue, onSelect, { multi = false } = {}) {
      const wrap = el("div", null, "ob-field");
      wrap.append(el("span", labelText));
      const row = el("div", null, "ob-chips");
      for (const item of items) {
        const activeChip = multi ? selectedValue.includes(item) : selectedValue === item;
        const btn = el("button", item, "ob-chip");
        btn.type = "button";
        btn.setAttribute("aria-pressed", String(activeChip));
        btn.onclick = () => {
          onSelect(item);
          renderBriefStep();
        };
        row.append(btn);
      }
      wrap.append(row);
      form.append(wrap);
    }

    addChipGroup("Address style", opts.address || [], state.briefAddress, item => {
      state.briefAddress = state.briefAddress === item ? "" : item;
    });

    const roleItems = isWork ? opts.role || [] : opts.occupation || [];
    addChipGroup(isWork ? "Work role" : "What you do", roleItems, state.briefRoleOrOcc, item => {
      state.briefRoleOrOcc = state.briefRoleOrOcc === item ? "" : item;
    });

    addChipGroup(
      isWork ? "Work focus (select any)" : "How EVI can help (select any)",
      opts.goals || [],
      state.briefGoals,
      item => {
        if (state.briefGoals.includes(item)) {
          state.briefGoals = state.briefGoals.filter(g => g !== item);
        } else {
          state.briefGoals = [...state.briefGoals, item];
        }
      },
      { multi: true }
    );

    addChipGroup("Preferred response style", opts.style || [], state.briefStyle, item => {
      state.briefStyle = state.briefStyle === item ? "" : item;
    });

    const errNote = el("p", "", "status-note err");
    errNote.setAttribute("role", "alert");

    const actions = el("div", null, "ob-actions");
    const backBtn = el("button", "Back", "action");
    backBtn.type = "button";
    backBtn.onclick = () => goToStep("node");

    const nextBtn = el("button", null, "action accent ob-primary");
    nextBtn.type = "submit";
    nextBtn.append(el("span", "Continue to Model"), icon("send-arrow"));
    actions.append(backBtn, nextBtn);

    form.onsubmit = event => {
      event.preventDefault();
      const cleaned = input.value.trim();
      if (!cleaned) {
        errNote.textContent = "Enter your name to continue.";
        input.focus();
        return;
      }
      state.operatorName = cleaned.slice(0, 48);
      goToStep("model");
    };

    form.append(errNote, actions);
    card.append(renderStepper("brief"), title, desc, form);
    stage.replaceChildren(card);
    if (!state.operatorName) {
      requestAnimationFrame(() => input.focus());
    }
  }

  // ---- Step 2: Connect Model ----
  function startChatgptPoll() {
    stopChatgptPoll();
    const myGen = pollGen;
    pollStartedAt = Date.now();

    const tick = async () => {
      if (!active || step !== "model" || myGen !== pollGen) return;
      const s = getSession();
      if (!s?.online) {
        state.chatgptStatus = "failed";
        state.chatgptError = "Lost connection to local EVI node.";
        renderModelStep();
        return;
      }
      if (Date.now() - pollStartedAt > CHATGPT_POLL_MAX_MS) {
        state.chatgptStatus = "failed";
        state.chatgptError = "Sign-in timed out. Try signing in again.";
        renderModelStep();
        return;
      }
      try {
        const res = await s.api("setup/chatgpt/poll");
        if (!active || step !== "model" || myGen !== pollGen) return;
        if (res?.status === "models") {
          stopChatgptPoll();
          const rows = normalizeModels(res.models);
          state.chatgptModels = rows;
          state.chatgptModel = rows[0]?.id || "";
          state.chatgptAccount =
            typeof res.account === "string"
              ? res.account
              : typeof res.chatgpt_account === "string"
                ? res.chatgpt_account
                : "";
          state.chatgptStatus = "models";
          state.chatgptError = "";
          renderModelStep();
          return;
        }
        if (res?.status === "failed") {
          stopChatgptPoll();
          state.chatgptStatus = "failed";
          state.chatgptError = res.error ? `ChatGPT sign-in failed (${res.error}).` : "ChatGPT sign-in failed.";
          renderModelStep();
          return;
        }
        if (res?.status === "idle") {
          stopChatgptPoll();
          state.chatgptStatus = "idle";
          renderModelStep();
          return;
        }
        if (typeof res?.url === "string" && !state.chatgptUrl) {
          state.chatgptUrl = safeAuthUrl(res.url) || "";
        }
      } catch (err) {
        if (!active || step !== "model" || myGen !== pollGen) return;
        stopChatgptPoll();
        state.chatgptStatus = "failed";
        state.chatgptError = err.message || "Could not poll ChatGPT sign-in status.";
        renderModelStep();
        return;
      }
      pollTimer = setTimeout(tick, CHATGPT_POLL_MS);
    };

    pollTimer = setTimeout(tick, CHATGPT_POLL_MS);
  }

  function renderModelStep() {
    const card = el("div", null, "ob-card ob-card-wide");
    const title = el("h1", "Connect a model", "ob-title");

    const errorNote = el("p", "", "status-note err");
    errorNote.setAttribute("role", "alert");

    // Optional keep-current banner if already connected (e.g. ?onboarding=1 replay)
    let keepBanner = null;
    if (setup?.connected && setup.model) {
      keepBanner = el("div", null, "ob-keep-banner");
      const keepLabel = el("label", null, "ob-keep-toggle");
      const keepBox = el("input");
      keepBox.id = "ob-keep-current";
      keepBox.type = "checkbox";
      keepBox.checked = state.keepCurrent;
      keepBox.onchange = () => {
        state.keepCurrent = keepBox.checked;
        renderModelStep();
      };
      const provLabel = PROVIDER_LABELS[setup.provider] || setup.provider || "model";
      keepLabel.append(keepBox, el("span", `Keep current model (${provLabel} / ${setup.model})`));
      keepBanner.append(keepLabel);
    }

    // 3 segmented mode tabs
    const tablist = el("div", null, "ob-tabs");
    tablist.setAttribute("role", "tablist");
    tablist.setAttribute("aria-label", "Model connection method");
    const modes = [
      { id: "chatgpt", label: "ChatGPT Subscription" },
      { id: "standard", label: "Standard API" },
      { id: "custom", label: "Custom API" },
    ];
    for (const mode of modes) {
      const btn = el("button", mode.label, "ob-tab");
      btn.type = "button";
      btn.setAttribute("role", "tab");
      btn.setAttribute("aria-selected", String(!state.keepCurrent && state.modelMode === mode.id));
      btn.onclick = () => {
        if (mode.id !== "chatgpt") stopChatgptPoll();
        state.keepCurrent = false;
        state.modelModeCustomized = true;
        state.modelMode = mode.id;
        renderModelStep();
      };
      tablist.append(btn);
    }

    const panel = el("div", null, "ob-tabpanel");
    panel.setAttribute("role", "tabpanel");

    if (state.keepCurrent && setup?.connected) {
      const provLabel = PROVIDER_LABELS[setup.provider] || setup.provider || "provider";
      panel.append(
        el("p", `Using your currently configured model: ${provLabel} / ${setup.model}.`, "ob-desc"),
        el("p", "Uncheck above or pick a tab to switch providers.", "ob-hint")
      );
    } else if (state.modelMode === "chatgpt") {
      renderChatgptPanel(panel, errorNote);
    } else if (state.modelMode === "standard") {
      renderStandardPanel(panel, errorNote);
    } else {
      renderCustomPanel(panel, errorNote);
    }

    const actions = el("div", null, "ob-actions");
    const backBtn = el("button", "Back", "action");
    backBtn.type = "button";
    backBtn.disabled = state.submitting;
    backBtn.onclick = () => goToStep("brief");

    // Compact read-only summary strip before creating node
    const sel = resolvedModelSelection();
    const summaryStrip = el("div", null, "ob-summary");
    summaryStrip.id = "ob-summary";
    const summaryNode = el("span", null, "ob-summary-item");
    summaryNode.append(
      "Node: ",
      el("strong", `${state.nodeName.trim() || (state.nodeProfile === "work" ? "Work" : "Personal")} (${state.nodeProfile})`)
    );
    const summaryOp = el("span", null, "ob-summary-item");
    summaryOp.append("Operator: ", el("strong", state.operatorName.trim() || "Operator"));
    const soulLabel =
      state.soulMode === "copy"
        ? `Copy from ${state.soulSource || "existing"}`
        : state.soulMode === "import"
          ? `Import (${state.soulImportName || "SOUL.md"})`
          : state.entityName.trim() || "EVI";
    const summarySoul = el("span", null, "ob-summary-item");
    summarySoul.append("SOUL: ", el("strong", soulLabel));
    const summaryModel = el("span", null, "ob-summary-item");
    summaryModel.append("Model: ", el("strong", `${sel.providerLabel} / ${sel.model || "—"}`));
    summaryStrip.append(summaryNode, summaryOp, summarySoul, summaryModel);

    const finishBtn = el("button", null, "action accent ob-primary");
    finishBtn.id = "ob-finish";
    finishBtn.type = "button";
    finishBtn.disabled = state.submitting;
    finishBtn.append(
      el("span", state.submitting ? "Creating node…" : "Create node & open chat"),
      icon("send-arrow")
    );

    const canContinueNow = () => {
      if (state.keepCurrent && setup?.connected && setup.model) return true;
      if (state.modelMode === "chatgpt") {
        return state.chatgptStatus === "models" && Boolean(state.chatgptModel.trim());
      }
      if (state.modelMode === "standard") {
        const m = (state.stdCustomMode ? state.stdCustomModel : state.stdModel).trim();
        return Boolean(state.stdApiKey.trim() && m);
      }
      const hasList = state.customModels.length > 0 && !state.customManualMode;
      const m = (hasList ? state.customModel : state.customManualModel).trim();
      return Boolean(state.customBaseUrl.trim() && state.customApiKey.trim() && m);
    };
    if (state.modelMode === "chatgpt" && !state.keepCurrent && !canContinueNow()) {
      finishBtn.disabled = true;
    }

    finishBtn.onclick = async () => {
      if (state.submitting) return;
      errorNote.textContent = "";
      if (!state.keepCurrent || !setup?.connected) {
        if (state.modelMode === "chatgpt") {
          if (state.chatgptStatus !== "models" || !state.chatgptModel.trim()) {
            errorNote.textContent = "Complete ChatGPT sign-in and choose a model to continue.";
            return;
          }
        } else if (state.modelMode === "standard") {
          const key = state.stdApiKey.trim();
          const modelId = (state.stdCustomMode ? state.stdCustomModel : state.stdModel).trim();
          if (!key) {
            errorNote.textContent = "Enter your API key to continue.";
            $("ob-std-key")?.focus();
            return;
          }
          if (!modelId) {
            errorNote.textContent = "Select or enter a model ID to continue.";
            return;
          }
        } else {
          try {
            state.customBaseUrl = validateGatewayUrl(state.customBaseUrl);
          } catch (err) {
            errorNote.textContent = err.message;
            $("ob-custom-url")?.focus();
            return;
          }
          if (!state.customApiKey.trim()) {
            errorNote.textContent = "Enter your gateway API key to continue.";
            $("ob-custom-key")?.focus();
            return;
          }
          const hasList = state.customModels.length > 0 && !state.customManualMode;
          const modelId = (hasList ? state.customModel : state.customManualModel).trim();
          if (!modelId) {
            errorNote.textContent = "Probe the endpoint or enter a model ID manually to continue.";
            $("ob-custom-model-manual")?.focus();
            return;
          }
        }
      }
      await submitOnboarding(errorNote);
    };

    actions.append(backBtn, finishBtn);

    card.append(renderStepper("model"), title);
    if (state.nodeProfile === "work" && !state.keepCurrent && state.modelMode === "custom") {
      card.append(
        el(
          "p",
          "Work nodes default to Custom API / Corporate Gateway (LiteLLM, Bedrock proxy). You can switch tabs anytime.",
          "ob-desc"
        )
      );
    }
    if (keepBanner) card.append(keepBanner);
    card.append(tablist, panel, summaryStrip, errorNote, actions);
    card.addEventListener("keydown", e => {
      if (e.key !== "Enter" || e.isComposing || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return;
      if (!e.target.matches("input")) return;
      e.preventDefault();
      if (!finishBtn.disabled) finishBtn.click();
    });
    stage.replaceChildren(card);
  }

  async function submitOnboarding(errorNote) {
    const s = getSession();
    if (!s?.online) {
      errorNote.textContent = "Node connection lost. Reconnect to finish setup.";
      return;
    }
    const operatorName = state.operatorName.trim().slice(0, 48);
    const defaultNodeLabel = state.nodeProfile === "work" ? "Work" : "Personal";
    const nodeName = (state.nodeName.trim() || defaultNodeLabel).slice(0, 24);
    const entityName = (state.entityName.trim() || "EVI").slice(0, 16);
    if (!operatorName) {
      errorNote.textContent = "Operator name is required (Step 2).";
      return;
    }
    if (state.soulMode === "new" && (!ENTITY_NAME_RE.test(entityName) || entityName.endsWith("-"))) {
      errorNote.textContent = "Assistant name must start with a letter and use 1–16 letters, digits, or hyphens.";
      return;
    }
    if (state.soulMode === "import" && !state.soulImportText.trim()) {
      errorNote.textContent = "Select a valid SOUL.md file on Step 1 or switch back to Create fresh SOUL.";
      return;
    }

    const modelSel = resolvedModelSelection();
    if (!modelSel.model) {
      errorNote.textContent = "Model selection is incomplete.";
      return;
    }
    if (!modelSel.keepCurrent && modelSel.provider !== "chatgpt" && !modelSel.api_key) {
      errorNote.textContent = "API key was cleared. Re-enter your API key to continue.";
      return;
    }

    const briefPayload = {};
    if (state.briefAddress) briefPayload.address = state.briefAddress;
    if (state.briefRoleOrOcc) {
      if (state.nodeProfile === "work") briefPayload.role = state.briefRoleOrOcc;
      else briefPayload.occupation = state.briefRoleOrOcc;
    }
    if (state.briefGoals.length) briefPayload.goals = state.briefGoals;
    if (state.briefStyle) briefPayload.style = state.briefStyle;

    const payload = {
      operator_name: operatorName,
      node_name: nodeName,
      node_profile: state.nodeProfile,
      node_accent: HEX_RE.test(state.accentColor) ? state.accentColor.toLowerCase() : "",
      brief: briefPayload,
      soul_mode: state.soulMode,
      provider: modelSel.provider,
      model: modelSel.model,
      base_url: modelSel.base_url || "",
      api_key: modelSel.api_key || "",
      chatgpt_account: modelSel.chatgpt_account || "",
    };
    if (state.soulMode === "new") {
      payload.entity_name = entityName;
    } else if (state.soulMode === "copy") {
      payload.soul_source = state.soulSource;
    } else if (state.soulMode === "import") {
      payload.soul_text = state.soulImportText;
    }

    state.nodeName = nodeName;
    state.entityName = entityName;
    state.submitting = true;
    wipeDomSecrets();
    renderModelStep();

    try {
      const result = await s.api("setup/complete", payload);
      payload.api_key = "";
      if (s !== getSession()) return;
      wipeSecrets();
      if (result.queued) {
        // A 202 is only a queue receipt. Do not persist a profile or open chat on that basis.
        const status = el("p", `Setup #${result.event_id} queued. Waiting for the node…`, "status-note");
        status.setAttribute("role", "status");
        stage.replaceChildren(status);
        for (let attempt = 0; attempt < 15; attempt++) {
          await new Promise(resolve => setTimeout(resolve, 1000));
          if (s !== getSession()) return;
          const current = await s.api("setup");
          if (s !== getSession()) return;
          if (
            !setup?.onboarding_complete && current.onboarding_complete && current.connected &&
            current.node_profile === payload.node_profile && current.node_name === nodeName &&
            current.operator_name === operatorName && current.provider === payload.provider && current.model === payload.model
          ) {
            result.setup = current;
            break;
          }
        }
        if (!result.setup) {
          throw new Error(`Setup #${result.event_id} was queued but not confirmed. Check the node before retrying.`);
        }
      }
      state.submitting = false;
      completedInSession = true;
      prefs.applyNodeSetup({
        profile: state.nodeProfile,
        label: nodeName,
        color: state.accentColor,
        url: s.origin,
      });
      hide();
      await onComplete?.({
        operator_name: operatorName,
        node_name: nodeName,
        node_profile: state.nodeProfile,
        node_accent: state.accentColor,
        entity_name: result.setup?.entity_name || result.state?.entity_name || entityName,
        provider: modelSel.provider,
        model: modelSel.model,
        result,
      });
    } catch (err) {
      payload.api_key = "";
      if (s !== getSession()) return;
      wipeSecrets();
      state.submitting = false;
      renderModelStep();
      const box = stage.querySelector(".status-note.err");
      if (box) {
        box.textContent =
          (err.message || "Could not complete setup.") +
          (modelSel.provider !== "chatgpt" && !modelSel.keepCurrent
            ? " Re-enter your API key if needed."
            : "");
      }
    }
  }

  function renderChatgptPanel(panel, errorNote) {
    panel.append(el("p", "Sign in with an eligible ChatGPT plan. No API key required.", "ob-desc"));

    const row = el("div", null, "ob-inline-row");
    const signBtn = el("button", null, "action accent");
    signBtn.id = "ob-chatgpt-start";
    signBtn.type = "button";
    const busy = state.chatgptStatus === "starting" || state.chatgptStatus === "pending";
    signBtn.disabled = busy;
    const btnText =
      state.chatgptStatus === "starting"
        ? "Starting sign-in…"
        : state.chatgptStatus === "pending"
          ? "Waiting for ChatGPT sign-in…"
          : state.chatgptStatus === "failed"
            ? "Retry ChatGPT sign-in"
            : state.chatgptStatus === "models"
              ? "Sign in again"
              : "Sign in with ChatGPT";
    signBtn.append(el("span", btnText), icon("out"));

    signBtn.onclick = async () => {
      const s = getSession();
      if (!s?.online) {
        errorNote.textContent = "Connect to a running EVI node first.";
        return;
      }
      stopChatgptPoll();
      state.chatgptStatus = "starting";
      state.chatgptUrl = "";
      state.chatgptError = "";
      state.chatgptModels = [];
      state.chatgptModel = "";
      state.chatgptAccount = "";
      renderModelStep();
      try {
        const res = await s.api("setup/chatgpt/start", {});
        if (s !== getSession()) return;
        const safeUrl = safeAuthUrl(res?.url);
        if (!safeUrl) {
          throw new Error("Node did not return a valid local or HTTPS sign-in URL.");
        }
        state.chatgptUrl = safeUrl;
        state.chatgptStatus = "pending";
        window.open(safeUrl, "_blank", "noopener,noreferrer");
        renderModelStep();
        startChatgptPoll();
      } catch (err) {
        if (s !== getSession()) return;
        state.chatgptStatus = "failed";
        state.chatgptError = err.message || "Could not start ChatGPT sign-in.";
        renderModelStep();
      }
    };
    row.append(signBtn);

    if (state.chatgptStatus === "models") {
      row.append(el("span", "Connected ✓", "pill ok"));
    }
    panel.append(row);

    if (state.chatgptStatus === "pending") {
      const waitBox = el("div", null, "ob-status-box");
      waitBox.append(el("span", "Waiting for ChatGPT sign-in…", "status-note"));
      if (state.chatgptUrl) {
        const linkEl = el("a", "Open sign-in link ↗", "ob-ext-link");
        linkEl.href = state.chatgptUrl;
        linkEl.target = "_blank";
        linkEl.rel = "noopener noreferrer";
        waitBox.append(linkEl);
      }
      panel.append(waitBox);
    }

    if (state.chatgptStatus === "failed" && state.chatgptError) {
      panel.append(el("p", state.chatgptError, "status-note err"));
    }

    if (state.chatgptStatus === "models" && state.chatgptModels.length) {
      const modelField = el("label", "Model", "ob-field");
      const sel = el("select");
      sel.id = "ob-chatgpt-model";
      for (const m of state.chatgptModels) {
        sel.add(new Option(m.label || m.id, m.id));
      }
      sel.value = state.chatgptModel || state.chatgptModels[0].id;
      state.chatgptModel = sel.value;
      sel.onchange = () => {
        state.chatgptModel = sel.value;
      };
      modelField.append(sel);
      panel.append(modelField);
    }
  }

  function renderStandardPanel(panel, errorNote) {
    const activeProv = STANDARD_PROVIDERS.find(p => p.id === state.stdProvider) || STANDARD_PROVIDERS[0];

    // 3 provider choice pills
    const pills = el("div", null, "ob-pills");
    pills.setAttribute("role", "radiogroup");
    pills.setAttribute("aria-label", "API provider");
    for (const prov of STANDARD_PROVIDERS) {
      const btn = el("button", prov.label, "ob-pill");
      btn.type = "button";
      btn.setAttribute("role", "radio");
      btn.setAttribute("aria-checked", String(prov.id === activeProv.id));
      btn.onclick = () => {
        if (state.stdProvider === prov.id) return;
        state.stdProvider = prov.id;
        state.stdApiKey = "";
        state.stdModels = [];
        state.stdCustomMode = false;
        state.stdCustomModel = "";
        state.stdProbeNote = "";
        state.stdProbeKind = "";
        const presets = presetsFor(prov.id);
        state.stdModel = presets[0]?.id || "";
        renderModelStep();
      };
      pills.append(btn);
    }
    panel.append(pills);

    // API key input + Get API key link
    const keyField = el("div", null, "ob-field");
    const keyHead = el("div", null, "ob-field-head");
    const keyLab = el("label", "API key");
    keyLab.htmlFor = "ob-std-key";
    const keyLink = el("a", "Get API key ↗", "ob-ext-link");
    keyLink.href = activeProv.keyUrl;
    keyLink.target = "_blank";
    keyLink.rel = "noopener noreferrer";
    keyHead.append(keyLab, keyLink);

    const keyInput = el("input");
    keyInput.id = "ob-std-key";
    keyInput.type = "password";
    keyInput.autocomplete = "off";
    keyInput.spellcheck = false;
    keyInput.placeholder = activeProv.placeholder;
    keyInput.value = state.stdApiKey;
    keyInput.oninput = () => {
      state.stdApiKey = keyInput.value;
      errorNote.textContent = "";
    };
    keyField.append(keyHead, keyInput);
    panel.append(keyField);

    // Verify & load models button + probe status
    const probeRow = el("div", null, "ob-inline-row");
    const probeBtn = el("button", state.stdProbing ? "Verifying…" : "Verify & load models", "action");
    probeBtn.id = "ob-std-probe";
    probeBtn.type = "button";
    probeBtn.disabled = state.stdProbing;
    probeBtn.onclick = async () => {
      const s = getSession();
      const apiKey = state.stdApiKey.trim();
      if (!apiKey) {
        state.stdProbeNote = "Enter an API key before verifying.";
        state.stdProbeKind = "warn";
        renderModelStep();
        $("ob-std-key")?.focus();
        return;
      }
      if (!s?.online) {
        errorNote.textContent = "Connect to a running EVI node first.";
        return;
      }
      state.stdProbing = true;
      state.stdProbeNote = "Checking key and loading models…";
      state.stdProbeKind = "";
      renderModelStep();
      try {
        const res = await s.api("models/probe", { provider: state.stdProvider, api_key: apiKey });
        if (s !== getSession()) return;
        state.stdProbing = false;
        if (res?.ok) {
          const rows = normalizeModels(res.models);
          state.stdModels = rows;
          if (rows.length && !rows.some(m => m.id === state.stdModel)) {
            state.stdModel = rows[0].id;
          }
          state.stdCustomMode = false;
          state.stdProbeNote = `Verified · ${rows.length} ${rows.length === 1 ? "model" : "models"} found`;
          state.stdProbeKind = "ok";
        } else {
          state.stdProbeNote =
            res?.error === "auth"
              ? "Authentication failed. Check your API key."
              : `Could not list models (${res?.error || "unreachable"}). You can still pick a preset or enter a model ID.`;
          state.stdProbeKind = res?.error === "auth" ? "err" : "warn";
        }
      } catch (err) {
        if (s !== getSession()) return;
        state.stdProbing = false;
        state.stdProbeNote = err.message || "Verification failed.";
        state.stdProbeKind = "err";
      }
      renderModelStep();
    };
    probeRow.append(probeBtn);
    if (state.stdProbeNote) {
      probeRow.append(
        el("span", state.stdProbeNote, "status-note ob-inline-note" + (state.stdProbeKind ? " " + state.stdProbeKind : ""))
      );
    }
    panel.append(probeRow);

    // Model selector (live models or presets) + Custom model ID toggle
    const list = state.stdModels.length ? state.stdModels : presetsFor(state.stdProvider);
    if (!state.stdModel && list.length) state.stdModel = list[0].id;

    const modelField = el("div", null, "ob-field");
    const modelHead = el("div", null, "ob-field-head");
    const modelLab = el("label", state.stdCustomMode ? "Custom model ID" : "Model");
    modelLab.htmlFor = state.stdCustomMode ? "ob-std-custom-model" : "ob-std-model";
    const toggleCustom = el("button", state.stdCustomMode ? "Choose from list" : "Custom model ID", "ob-link-btn");
    toggleCustom.type = "button";
    toggleCustom.onclick = () => {
      state.stdCustomMode = !state.stdCustomMode;
      if (state.stdCustomMode && !state.stdCustomModel) state.stdCustomModel = state.stdModel;
      renderModelStep();
    };
    modelHead.append(modelLab, toggleCustom);
    modelField.append(modelHead);

    if (state.stdCustomMode) {
      const customIn = el("input");
      customIn.id = "ob-std-custom-model";
      customIn.type = "text";
      customIn.maxLength = 200;
      customIn.autocomplete = "off";
      customIn.spellcheck = false;
      customIn.placeholder = list[0]?.id || "model-id";
      customIn.value = state.stdCustomModel;
      customIn.oninput = () => {
        state.stdCustomModel = customIn.value;
        errorNote.textContent = "";
      };
      modelField.append(customIn);
    } else {
      const sel = el("select");
      sel.id = "ob-std-model";
      for (const m of list) sel.add(new Option(m.label || m.id, m.id));
      if (state.stdModel && list.some(m => m.id === state.stdModel)) {
        sel.value = state.stdModel;
      } else if (list.length) {
        state.stdModel = list[0].id;
        sel.value = state.stdModel;
      }
      sel.onchange = () => {
        state.stdModel = sel.value;
        errorNote.textContent = "";
      };
      modelField.append(sel);
    }
    panel.append(modelField);
  }

  function renderCustomPanel(panel, errorNote) {
    const urlField = el("label", "Base URL", "ob-field");
    const urlInput = el("input");
    urlInput.id = "ob-custom-url";
    urlInput.type = "url";
    urlInput.spellcheck = false;
    urlInput.autocomplete = "off";
    urlInput.placeholder = "https://gateway.example/v1";
    urlInput.value = state.customBaseUrl;
    urlInput.oninput = () => {
      state.customBaseUrl = urlInput.value;
      state.customDetectedProtocol = "";
      errorNote.textContent = "";
    };
    urlField.append(urlInput);

    const gridRow = el("div", null, "ob-two-col");

    const protoField = el("label", "Protocol", "ob-field");
    const protoSel = el("select");
    protoSel.id = "ob-custom-protocol";
    for (const [val, text] of [
      ["custom", "Auto-detect"],
      ["openai_compat", "OpenAI-compatible"],
      ["anthropic", "Anthropic"],
      ["gemini", "Gemini"],
    ]) {
      protoSel.add(new Option(text, val));
    }
    protoSel.value = state.customProtocol;
    protoSel.onchange = () => {
      state.customProtocol = protoSel.value;
      state.customDetectedProtocol = "";
    };
    protoField.append(protoSel);

    const keyField = el("label", "API key", "ob-field");
    const keyInput = el("input");
    keyInput.id = "ob-custom-key";
    keyInput.type = "password";
    keyInput.autocomplete = "off";
    keyInput.spellcheck = false;
    keyInput.placeholder = "Paste gateway API key";
    keyInput.value = state.customApiKey;
    keyInput.oninput = () => {
      state.customApiKey = keyInput.value;
      errorNote.textContent = "";
    };
    keyField.append(keyInput);

    gridRow.append(protoField, keyField);
    panel.append(urlField, gridRow);

    const probeRow = el("div", null, "ob-inline-row");
    const probeBtn = el("button", state.customProbing ? "Probing…" : "Probe endpoint", "action");
    probeBtn.id = "ob-custom-probe";
    probeBtn.type = "button";
    probeBtn.disabled = state.customProbing;
    probeBtn.onclick = async () => {
      errorNote.textContent = "";
      let cleanUrl;
      try {
        cleanUrl = validateGatewayUrl(state.customBaseUrl);
      } catch (err) {
        state.customProbeNote = err.message;
        state.customProbeKind = "err";
        renderModelStep();
        return;
      }
      const apiKey = state.customApiKey.trim();
      if (!apiKey) {
        state.customProbeNote = "Enter a gateway API key to probe.";
        state.customProbeKind = "warn";
        renderModelStep();
        $("ob-custom-key")?.focus();
        return;
      }
      const s = getSession();
      if (!s?.online) {
        errorNote.textContent = "Connect to a running EVI node first.";
        return;
      }
      state.customBaseUrl = cleanUrl;
      state.customProbing = true;
      state.customProbeNote = "Probing endpoint…";
      state.customProbeKind = "";
      renderModelStep();
      try {
        const res = await s.api("models/probe", {
          provider: state.customProtocol,
          base_url: cleanUrl,
          api_key: apiKey,
        });
        if (s !== getSession()) return;
        state.customProbing = false;
        if (res?.ok) {
          const rows = normalizeModels(res.models);
          state.customDetectedProtocol = res.protocol || "";
          if (typeof res.base_url === "string" && res.base_url.trim()) {
            state.customBaseUrl = res.base_url.trim();
          }
          state.customModels = rows;
          state.customModel = rows[0]?.id || "";
          state.customManualMode = rows.length === 0;
          state.customProbeNote = `Detected ${res.protocol || state.customProtocol} · ${rows.length} ${rows.length === 1 ? "model" : "models"}`;
          state.customProbeKind = "ok";
        } else {
          state.customDetectedProtocol = "";
          state.customModels = [];
          state.customManualMode = true;
          state.customProbeNote =
            res?.error === "auth"
              ? "Gateway rejected the API key."
              : `Probe returned ${res?.error || "no models"}. Enter a model ID manually below.`;
          state.customProbeKind = res?.error === "auth" ? "err" : "warn";
        }
      } catch (err) {
        if (s !== getSession()) return;
        state.customProbing = false;
        state.customProbeNote = err.message || "Probe failed.";
        state.customProbeKind = "err";
      }
      renderModelStep();
    };
    probeRow.append(probeBtn);
    if (state.customProbeNote) {
      probeRow.append(
        el(
          "span",
          state.customProbeNote,
          "status-note ob-inline-note" + (state.customProbeKind ? " " + state.customProbeKind : "")
        )
      );
    }
    panel.append(probeRow);

    const hasList = state.customModels.length > 0 && !state.customManualMode;
    const modelField = el("div", null, "ob-field");
    const modelHead = el("div", null, "ob-field-head");
    const modelLab = el("label", hasList ? "Discovered model" : "Model ID");
    modelLab.htmlFor = hasList ? "ob-custom-model" : "ob-custom-model-manual";
    modelHead.append(modelLab);
    if (state.customModels.length > 0) {
      const toggleManual = el("button", state.customManualMode ? "Choose discovered" : "Enter manually", "ob-link-btn");
      toggleManual.type = "button";
      toggleManual.onclick = () => {
        state.customManualMode = !state.customManualMode;
        if (state.customManualMode && !state.customManualModel) state.customManualModel = state.customModel;
        renderModelStep();
      };
      modelHead.append(toggleManual);
    }
    modelField.append(modelHead);

    if (hasList) {
      const sel = el("select");
      sel.id = "ob-custom-model";
      for (const m of state.customModels) sel.add(new Option(m.label || m.id, m.id));
      sel.value = state.customModel || state.customModels[0].id;
      state.customModel = sel.value;
      sel.onchange = () => {
        state.customModel = sel.value;
        errorNote.textContent = "";
      };
      modelField.append(sel);
    } else {
      const manualIn = el("input");
      manualIn.id = "ob-custom-model-manual";
      manualIn.type = "text";
      manualIn.maxLength = 200;
      manualIn.autocomplete = "off";
      manualIn.spellcheck = false;
      manualIn.placeholder = "e.g. gpt-4o or gateway/model-id";
      manualIn.value = state.customManualModel;
      manualIn.oninput = () => {
        state.customManualModel = manualIn.value;
        errorNote.textContent = "";
      };
      modelField.append(manualIn);
      if (state.customProtocol === "custom" && !state.customDetectedProtocol) {
        modelField.append(
          el("small", "If /models is unavailable, Auto-detect defaults to OpenAI-compatible protocol.", "ob-field-note")
        );
      }
    }
    panel.append(modelField);
  }

  // ---- Step 1: Choose Node Profile (Personal / Work), Colour & SOUL ----
  function renderNodeStep() {
    const card = el("div", null, "ob-card ob-card-wide");
    const title = el("h1", "Set up your node", "ob-title");
    const desc = el(
      "p",
      "Each node has its own isolated memory, epoch history, and connectors. Choose a profile to tailor defaults.",
      "ob-desc"
    );

    const form = el("form", null, "ob-form");
    form.autocomplete = "off";

    // Personal vs Work profile cards
    const profileWrap = el("div", null, "ob-field");
    profileWrap.append(el("span", "Node type"));
    const profileGrid = el("div", null, "ob-profile-cards");
    profileGrid.setAttribute("role", "radiogroup");
    profileGrid.setAttribute("aria-label", "Node profile");
    const profileChoices = [
      {
        id: "personal",
        title: "Personal",
        meta: "~/.evi · Port 7700",
        detail: "Private daily assistant, personal PILOT LOG & optional Telegram.",
        color: "#f1ce65",
      },
      {
        id: "work",
        title: "Work",
        meta: "~/.evi-work · Port 7701",
        detail: "Isolated corporate workspace, gateway defaults & work brief.",
        color: "#b19afd",
      },
    ];
    for (const item of profileChoices) {
      const btn = el("button", null, "ob-profile-card");
      btn.type = "button";
      btn.setAttribute("role", "radio");
      btn.setAttribute("aria-checked", String(state.nodeProfile === item.id));
      btn.style.setProperty("--card-accent", item.color);
      const top = el("div", null, "ob-profile-card-head");
      const dot = el("i", null, "ob-profile-dot");
      dot.style.backgroundColor = item.color;
      top.append(dot, el("strong", item.title), el("span", item.meta, "ob-profile-meta"));
      btn.append(top, el("small", item.detail));
      btn.onclick = async () => {
        if (state.nodeProfile === item.id) return;
        const connectedProfile = setup?.node_profile;
        const currentSession = getSession();
        const isConfiguredNode = Boolean(setup?.onboarding_complete || setup?.connected);
        // If a sibling node for the requested profile is already running, connect to it seamlessly.
        // If the current node is already configured, never convert it in place — route to the sibling node.
        // On a brand-new unconfigured first-run node, allow configuring it directly as Personal or Work.
        if (currentSession?.online && connectedProfile && item.id !== connectedProfile) {
          const targetPort = item.id === "work" ? 7701 : 7700;
          const targetOrigin = `http://127.0.0.1:${targetPort}`;
          const boot = await tryLocalBootstrap(item.id);
          if (boot && boot.profile === item.id && boot.origin !== currentSession.origin) {
            const res = await connectNode(boot.origin, boot.token, { silent: true });
            if (res.ok) {
              hydrateFromSetup(res.setup);
              renderNodeStep();
              return;
            }
          }
          if (isConfiguredNode) {
            const appHint = item.id === "work" ? "evi-app --work" : "evi-app --personal";
            const cliHint = item.id === "work" ? "evi --work up --ui" : "evi up --ui";
            state.connectUrl = targetOrigin;
            state.connectBackStep = "node";
            state.connectProfile = item.id;
            state.connectAutoDetect = true;
            state.connectNote = `${item.title} runs on an isolated node (${item.meta}). Start it with \`${appHint}\` (or \`${cliHint}\`) — the token will be picked up automatically.`;
            state.connectNoteKind = "warn";
            goToStep("connect");
            return;
          }
        }
        state.nodeProfile = item.id;
        state.briefRoleOrOcc = "";
        state.briefGoals = [];
        state.briefStyle = "";
        if (!state.nodeNameCustomized) {
          state.nodeName = item.id === "work" ? "" : item.title;
        }
        if (!state.accentCustomized) {
          state.accentColor = item.color;
          prefs.previewColor(state.accentColor);
        }
        if (!state.modelModeCustomized && !setup?.connected) {
          state.modelMode = item.id === "work" ? "custom" : "chatgpt";
        }
        renderNodeStep();
        if (item.id === "work" && !state.nodeNameCustomized) {
          requestAnimationFrame(() => $("ob-node-name")?.focus());
        }
      };
      profileGrid.append(btn);
    }
    profileWrap.append(profileGrid);

    // Node / company name + accent colour
    const isWorkProfile = state.nodeProfile === "work";
    const nodeField = el("label", isWorkProfile ? "Company / workspace name" : "Node display name", "ob-field");
    const nodeInput = el("input");
    nodeInput.id = "ob-node-name";
    nodeInput.type = "text";
    nodeInput.maxLength = 24;
    nodeInput.required = false;
    nodeInput.autocomplete = "off";
    nodeInput.placeholder = isWorkProfile ? "e.g. Acme Corp" : "Personal";
    nodeInput.value = state.nodeName;
    nodeInput.oninput = () => {
      state.nodeName = nodeInput.value;
      state.nodeNameCustomized = Boolean(nodeInput.value.trim());
      errNote.textContent = "";
    };
    nodeField.append(nodeInput);
    if (isWorkProfile) {
      nodeField.append(
        el("small", 'Shown next to the EVI mark (e.g. EVI // ACME CORP). Leave blank to use "Work".', "ob-field-note")
      );
    }

    const colorWrap = el("div", null, "ob-field");
    const colorHead = el("div", null, "ob-field-head");
    const colorLab = el("label", "Accent colour");
    colorLab.htmlFor = "ob-accent-picker";
    const colorVal = el("output", state.accentColor.toUpperCase(), "ob-color-val");
    colorHead.append(colorLab, colorVal);

    const swatchRow = el("div", null, "ob-swatches");
    const swatchButtons = [];
    const applyAccentLive = hex => {
      if (!HEX_RE.test(hex)) return;
      state.accentColor = hex.toLowerCase();
      state.accentCustomized = true;
      colorPicker.value = state.accentColor;
      colorVal.value = state.accentColor.toUpperCase();
      for (const { btn, color } of swatchButtons) {
        btn.setAttribute("aria-pressed", String(color.toLowerCase() === state.accentColor));
      }
      prefs.previewColor(state.accentColor);
    };

    for (const [label, color] of Object.entries(prefs.SWATCHES)) {
      const btn = el("button", null, "ob-swatch");
      const partner = typeof prefs.partnerColor === "function" ? prefs.partnerColor(color) : color;
      btn.type = "button";
      btn.style.background = `linear-gradient(135deg, ${partner} 50%, ${color} 50%)`;
      btn.title = label;
      btn.setAttribute("aria-label", label);
      btn.setAttribute("aria-pressed", String(color.toLowerCase() === state.accentColor.toLowerCase()));
      btn.onclick = () => applyAccentLive(color);
      swatchButtons.push({ btn, color });
      swatchRow.append(btn);
    }

    const colorPicker = el("input", null, "ob-color-picker");
    colorPicker.id = "ob-accent-picker";
    colorPicker.type = "color";
    colorPicker.value = HEX_RE.test(state.accentColor) ? state.accentColor : "#f1ce65";
    colorPicker.title = "Custom accent colour";
    colorPicker.setAttribute("aria-label", "Custom accent colour");
    colorPicker.oninput = () => applyAccentLive(colorPicker.value);
    swatchRow.append(colorPicker);
    colorWrap.append(colorHead, swatchRow);

    // SOUL section (fresh / reuse sibling EVI SOUL / import SOUL.md file)
    const soulSources = Array.isArray(setup?.soul_sources) ? setup.soul_sources : [];
    const soulWrap = el("div", null, "ob-field ob-soul-box");
    soulWrap.append(
      el(
        "span",
        soulSources.length
          ? "EVI character (SOUL) — Do you want to use your existing EVI SOUL?"
          : "EVI character (SOUL)"
      )
    );

    const soulModes = [
      ...(soulSources.length ? [{ id: "copy", label: `Use ${soulSources[0].label} SOUL` }] : []),
      { id: "new", label: "Create fresh SOUL" },
      { id: "import", label: "Import SOUL.md" },
    ];
    if (state.soulMode === "copy" && !soulSources.length) state.soulMode = "new";

    const soulTabs = el("div", null, "ob-pills");
    soulTabs.style.gridTemplateColumns = `repeat(${soulModes.length}, minmax(0, 1fr))`;
    soulTabs.setAttribute("role", "radiogroup");
    soulTabs.setAttribute("aria-label", "SOUL setup mode");
    for (const m of soulModes) {
      const btn = el("button", m.label, "ob-pill");
      btn.type = "button";
      btn.setAttribute("role", "radio");
      btn.setAttribute("aria-checked", String(state.soulMode === m.id));
      btn.onclick = () => {
        state.soulMode = m.id;
        if (m.id === "copy" && soulSources.length && !state.soulSource) {
          state.soulSource = soulSources[0].id;
        }
        errNote.textContent = "";
        renderNodeStep();
      };
      soulTabs.append(btn);
    }
    soulWrap.append(soulTabs);

    if (state.soulMode === "copy" && soulSources.length) {
      const selected = soulSources.find(src => src.id === state.soulSource) || soulSources[0];
      state.soulSource = selected.id;
      soulWrap.append(
        el(
          "small",
          `Copies SOUL.md from ${selected.label} (${selected.entity_name}) as an independent snapshot. Future edits never sync across nodes.`,
          "ob-field-note"
        ),
        el("pre", selected.preview || "", "ob-soul-preview")
      );
    } else if (state.soulMode === "import") {
      const fileRow = el("div", null, "ob-inline-row");
      const fileInput = el("input");
      fileInput.type = "file";
      fileInput.accept = ".md,.txt,text/markdown,text/plain";
      fileInput.hidden = true;
      const pickBtn = el("button", state.soulImportName ? "Choose another SOUL.md" : "Choose SOUL.md file", "action");
      pickBtn.type = "button";
      pickBtn.onclick = () => fileInput.click();
      fileInput.onchange = async e => {
        const file = e.target.files?.[0];
        e.target.value = "";
        if (!file) return;
        if (file.size > MAX_SOUL_IMPORT_BYTES) {
          state.soulImportErr = "SOUL.md must be 16 KiB or smaller.";
          state.soulImportText = "";
          state.soulImportName = "";
          renderNodeStep();
          return;
        }
        const text = await file.text();
        if (!fileInput.isConnected) return;
        if (!text.trim() || text.includes("\0")) {
          state.soulImportErr = "Select a non-empty plain-text SOUL.md file.";
          state.soulImportText = "";
          state.soulImportName = "";
        } else {
          state.soulImportErr = "";
          state.soulImportName = file.name;
          state.soulImportText = text;
        }
        renderNodeStep();
      };
      fileRow.append(pickBtn, fileInput);
      if (state.soulImportName) {
        fileRow.append(el("span", state.soulImportName, "status-note ob-inline-note ok"));
      }
      soulWrap.append(fileRow);
      if (state.soulImportErr) {
        soulWrap.append(el("p", state.soulImportErr, "status-note err"));
      } else if (state.soulImportText) {
        soulWrap.append(el("pre", state.soulImportText.slice(0, 2000), "ob-soul-preview"));
      } else {
        soulWrap.append(
          el("small", "Read locally in your browser (up to 16 KiB) and copied only into this node.", "ob-field-note")
        );
      }
    } else {
      const entityField = el("label", "Assistant name", "ob-field");
      const entityInput = el("input");
      entityInput.id = "ob-entity-name";
      entityInput.type = "text";
      entityInput.maxLength = 16;
      entityInput.required = true;
      entityInput.autocomplete = "off";
      entityInput.placeholder = "EVI";
      entityInput.value = state.entityName;
      entityInput.oninput = () => {
        state.entityName = entityInput.value;
        errNote.textContent = "";
      };
      entityField.append(entityInput, el("small", "Letters, digits or hyphens, e.g. EVI, Eva, Eva-Lyn", "ob-field-note"));
      soulWrap.append(entityField);
    }

    const errNote = el("p", "", "status-note err");
    errNote.setAttribute("role", "alert");

    const actions = el("div", null, "ob-actions");
    const backBtn = el("button", "Back", "action");
    backBtn.type = "button";
    backBtn.onclick = () => goToStep("splash");

    const nextBtn = el("button", null, "action accent ob-primary");
    nextBtn.type = "submit";
    nextBtn.append(el("span", "Continue to Brief"), icon("send-arrow"));
    actions.append(backBtn, nextBtn);

    form.onsubmit = event => {
      event.preventDefault();
      errNote.textContent = "";
      const defaultName = state.nodeProfile === "work" ? "Work" : "Personal";
      const nodeName = (nodeInput.value.trim() || defaultName).slice(0, 24);
      state.nodeName = nodeName;
      if (state.soulMode === "new") {
        const entityName = (state.entityName.trim() || "EVI").slice(0, 16);
        if (!ENTITY_NAME_RE.test(entityName) || entityName.endsWith("-")) {
          errNote.textContent = "Assistant name must start with a letter and use 1–16 letters, digits, or hyphens.";
          $("ob-entity-name")?.focus();
          return;
        }
        state.entityName = entityName;
      } else if (state.soulMode === "import" && !state.soulImportText.trim()) {
        errNote.textContent = "Choose a SOUL.md file to import or select Create fresh SOUL.";
        return;
      }
      goToStep("brief");
    };

    form.append(profileWrap, nodeField, colorWrap, soulWrap, errNote, actions);
    card.append(renderStepper("node"), title, desc, form);
    stage.replaceChildren(card);
  }

  function render() {
    if (!active) return;
    if (step === "splash") renderSplash();
    else if (step === "connect") renderConnect();
    else if (step === "node") renderNodeStep();
    else if (step === "brief") renderBriefStep();
    else if (step === "model") renderModelStep();
  }

  // Pressing Enter on Splash advances smoothly
  document.addEventListener("keydown", e => {
    if (!active || step !== "splash" || e.isComposing || e.defaultPrevented) return;
    if (e.key !== "Enter" || e.ctrlKey || e.metaKey || e.altKey) return;
    if (document.activeElement && document.activeElement.matches("button, a, input, select, textarea")) return;
    e.preventDefault();
    attemptBootstrapAndRoute();
  });

  // Initial Splash render ready behind ob-booting
  ensureTerrainInBody();
  renderSplash();

  return {
    isActive: () => active,
    syncThemeButton,
    setBootPromise,
    setBootDone,
    hydrateFromSetup,
    shouldRequireOnboarding,
    show,
    hide,
    resetSession,
  };
}
