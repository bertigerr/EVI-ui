// Active Space session orchestrator: live HTTP+SSE link to EVI-core UI API v1,
// streaming chat with tool timeline & signal ribbon, Home Stage live overview,
// inline security confirmations (no native confirm/alert), and clean session teardown.
import { $, caption, el, fileRowButton, formatPct, formatTime, icon, notice, setLamp } from "./dom.js";
import { parseWorkstationEnvelope, renderWorkstationEnvelope } from "./cards.js";
import { trace } from "./trace.js";
import { createField } from "./field.js";
import { renderMarkdown } from "./markdown.js";
import { link, nodeOrigin } from "./node.js";
import { createOnboarding, tryLocalBootstrap } from "./onboarding.js";
import { ACTIVE_SPACE_SURFACE_MANIFEST } from "./surface_manifest.js";
import { createAccess } from "./access.js";
import { createServices } from "./services.js";
import { createPanels } from "./panels.js";
import { createScheduler } from "./scheduler.js";
import { createPrefs } from "./prefs.js";
import { createWorkspace } from "./workspace.js";

const STARTER_PROMPTS = [
  "Introduce yourself",
  "Save a note in my PILOT LOG",
  "What tools do you have?",
];

const forceOnboarding = new URLSearchParams(location.search).get("onboarding") === "1";

let session = null;
let pendingRemoteConnect = null;
let pendingDisconnectAction = null;
let pendingConnectResolve = null;
let onboarding = null;

const thread = $("thread");
const draft = $("draft");

const field = createField();

const prefs = createPrefs({
  onVisualChange(visual) {
    field.update(visual);
  },
  onThemeChange(light) {
    onboarding?.syncThemeButton(light);
  },
  onTuningTab(panelId) {
    if (panelId !== "services-options") services.dismiss();
    if (panelId === "access-options" || panelId === "services-options") {
      loadSecuritySnapshot();
    }
  },
  onProfileRequest(targetKey, targetProfile) {
    if (!session) {
      prefs.setActiveProfile(targetKey);
      if (targetProfile.url) $("address").value = targetProfile.url;
      updateDomainLabels();
      return;
    }
    if (!targetProfile.url || targetProfile.url === session.origin) {
      if (targetKey !== prefs.prefs.activeProfile) notice("Set a different node URL before switching profiles.");
      return;
    }
    // Switching node profile while connected confirms first without changing active colors/labels prematurely.
    showSessionConfirm(
      `Switch to "${targetProfile.label}" (${targetProfile.url})? Current session, unsent draft, and open Explorer folder will be cleared.`,
      async () => {
        prefs.setActiveProfile(targetKey);
        reset("");
        workspace.resetExplorer();
        $("address").value = targetProfile.url;
        $("scope-panel").hidePopover();
        const boot = await tryLocalBootstrap(targetKey);
        if (boot && boot.origin === targetProfile.url) {
          const res = await connectNode(boot.origin, boot.token, { silent: true });
          if (res.ok) {
            if (onboarding?.shouldRequireOnboarding(res.setup)) {
              onboarding.show("node");
            } else {
              onboarding?.hide();
            }
            return;
          }
        }
        const cmdHint = targetKey === "work" ? "evi --work up --ui" : "evi up --ui";
        onboarding?.show("connect", {
          url: targetProfile.url,
          profile: targetKey,
          autoDetect: true,
          note: `Start the ${targetProfile.label} node with \`${cmdHint}\` — Active Space will connect automatically once it is up.`,
          noteKind: "warn",
        });
      }
    );
  },
});

let pendingChatContext = null;
let contextVersion = 0;

function renderChatContextStrip() {
  const strip = $("chat-context-strip");
  if (!strip) return;
  strip.replaceChildren();
  if (!pendingChatContext) {
    strip.hidden = true;
    return;
  }
  strip.hidden = false;
  const chip = el("span", null, "chat-ctx-chip");
  chip.append(el("span", pendingChatContext.label));
  const clear = el("button", null, "chat-ctx-clear");
  clear.type = "button";
  clear.append(icon("cross"));
  clear.setAttribute("aria-label", "Remove attached context");
  clear.onclick = () => {
    pendingChatContext = null;
    renderChatContextStrip();
  };
  chip.append(clear);
  strip.append(chip);
}

async function attachSurfaceContextToChat(payload) {
  if (!payload) return;
  const s = session;
  const version = ++contextVersion;
  if (payload.kind === "workbench_file" && payload.workbench && payload.path) {
    const lineLabel =
      payload.startLine && payload.endLine
        ? `:${payload.startLine}-${payload.endLine}`
        : payload.page
          ? ` · p.${payload.page}`
          : "";
    pendingChatContext = {
      kind: "workbench_file",
      workbench: payload.workbench,
      path: payload.path,
      start_line: payload.startLine || undefined,
      end_line: payload.endLine || undefined,
      label: `WB · ${payload.workbench}/${payload.path}${lineLabel}`,
      attachments: [],
    };
    if (payload.excerpt && payload.excerpt.trim() && payload.startLine) {
      pendingChatContext.excerpt = payload.excerpt.trim().slice(0, 2000);
    }
    renderChatContextStrip();
    workspace.focusChat();
    return;
  }
  if (s?.online && payload.attachmentId) {
    pendingChatContext = {
      kind: "attachment",
      label: payload.label || payload.name || payload.attachmentId,
      attachments: [payload.attachmentId],
    };
    renderChatContextStrip();
    workspace.focusChat();
    return;
  }
  if (s?.online && (payload.blob || payload.fullText)) {
    try {
      const blob =
        payload.blob || new Blob([String(payload.fullText)], { type: "text/plain;charset=utf-8" });
      const res = await s.uploadAttachment(blob, payload.filename || payload.name || "context.txt");
      if (s !== session || contextVersion !== version) return;
      const att = res?.attachment;
      if (att?.id) {
        pendingChatContext = {
          kind: "attachment",
          label: `${att.name || payload.name}${payload.page ? ` · p.${payload.page}` : ""}`,
          attachments: [att.id],
          excerpt: payload.excerpt ? String(payload.excerpt).slice(0, 1200) : "",
        };
        renderChatContextStrip();
        workspace.focusChat();
        notice(`Attached ${att.name} to Chat.`);
        return;
      }
    } catch (err) {
      if (s !== session || contextVersion !== version) return;
      notice("Could not attach file: " + err.message);
    }
  }
  if (payload.excerpt) {
    workspace.focusChat(`Regarding ${payload.name || "active tab"}:\n\`\`\`\n${String(payload.excerpt).slice(0, 2000)}\n\`\`\`\n`);
  } else {
    workspace.focusChat(`Regarding ${payload.name || payload.path || "active tab"}: `);
  }
}

const workspace = createWorkspace({
  field,
  getSession: () => session,
  onDrawerOpen(name) {
    if (configDirty) scheduleConfigSync({ fromEvent: true });
    if (name === "Sortie") panels.renderSortieDrawer();
    else if (name === "Schedule") scheduler.open();
    else if (name === "Artefacts") panels.renderArtefactsDrawer();
    else if (name === "Workbenches") panels.renderWorkbenchesDrawer();
  },
  onDomainRequest(now) {
    updateDomainLabels(now);
  },
  onSendToChat: payload => attachSurfaceContextToChat(payload),
});

const scheduler = createScheduler(() => session, refreshLive, handleError);

const panels = createPanels({
  prefs,
  workspace,
  getSession: () => session,
  onBrokerChange: (s, result) => {
    if (s !== session) return;
    const wb = s.workbenches?.find(item => item.id === result.workbench);
    if (wb) {
      wb.approved_brokers = result.approved_brokers;
      wb.pending_brokers = result.pending_brokers;
    }
    scheduleConfigSync();
  },
  onRefreshAll: () => {
    if (session?.online) {
      refreshLive(session);
      updateRead(session, "state", fresh => {
        session.state = { ...session.state, ...fresh };
        controls();
        renderActivity(session);
      });
      updateRead(session, "memory", renderMemory);
      updateRead(session, "skills", data => {
        session.skills = data;
        panels.renderArtefactsDrawer();
        panels.renderWorkbenchesDrawer();
        panels.renderMonitor();
      });
      updateRead(session, "workbenches", data => {
        session.workbenches = Array.isArray(data?.workbenches) ? data.workbenches : [];
        panels.renderWorkbenchesDrawer();
        panels.renderMonitor();
      });
    }
  },
  onError: (s, err) => handleError(s, err),
});

let securitySnapshot = null;
let securityLoadInFlight = null;
let configDirty = false;
let configSyncTimer = 0;

function setSecuritySnapshot(data) {
  securitySnapshot = data;
  if (session) {
    session.security = data;
    if (session.state && data) {
      session.state = {
        ...session.state,
        relaxed_guards_count: Number(data.relaxed_guards_count || 0),
        high_risk_guards_count: Number(data.high_risk_guards_count || 0),
        telegram_enabled: Boolean(data.telegram?.enabled),
        auto_reflect_every_epochs: data.root?.auto_reflect_every_epochs ?? session.state.auto_reflect_every_epochs,
      };
      controls();
    }
  }
  access?.render();
  services?.render();
  panels?.renderMonitor();
}

async function loadSecuritySnapshot({ silent = false } = {}) {
  const s = session;
  if (!s?.online) {
    securitySnapshot = null;
    access?.render();
    services?.render();
    return null;
  }
  if (securityLoadInFlight) return securityLoadInFlight;
  securityLoadInFlight = (async () => {
    try {
      const data = await s.api("security");
      if (session !== s) return null;
      setSecuritySnapshot(data);
      return data;
    } catch (err) {
      if (session !== s) return null;
      if (!silent) notice(err.message || "Could not load node settings.");
      access?.render();
      services?.render();
      return null;
    } finally {
      if (session === s) securityLoadInFlight = null;
    }
  })();
  return securityLoadInFlight;
}

function usesToolCatalog() {
  return !document.hidden && (!$("drawer").hidden || $("tuning").matches(":popover-open"));
}

function scheduleConfigSync({ fromEvent = false } = {}) {
  // Current nodes send an authoritative SSE snapshot after every applied
  // reload. A local write response precedes that reload and can still be stale.
  if (!fromEvent && session?.state?.tools_rotate_required !== undefined) return;
  configDirty = true;
  clearTimeout(configSyncTimer);
  // Other chat tabs already receive the epoch banner via SSE. Do not have
  // each idle tab probe the node's sandbox and enumerate every workbench.
  if (!usesToolCatalog()) return;
  configSyncTimer = setTimeout(() => {
    configSyncTimer = 0;
    const s = session;
    if (!s?.online || document.hidden) return;
    configDirty = false;
    if ($("tuning").matches(":popover-open") && (!$("access-options").hidden || !$("services-options").hidden)) {
      loadSecuritySnapshot({ silent: true });
    }
    updateRead(s, "skills", data => {
      s.skills = data;
      panels.renderArtefactsDrawer();
      panels.renderWorkbenchesDrawer();
      panels.renderMonitor();
    });
    updateRead(s, "workbenches", data => {
      s.workbenches = Array.isArray(data?.workbenches) ? data.workbenches : [];
      panels.renderWorkbenchesDrawer();
      panels.renderMonitor();
    });
    updateRead(s, "capabilities", value => {
      s.capabilities = value || {};
      controls();
    });
  }, 120);
}

const access = createAccess({
  getSession: () => session,
  getSnapshot: () => securitySnapshot,
  setSnapshot: setSecuritySnapshot,
  loadSnapshot: loadSecuritySnapshot,
  onSync: scheduleConfigSync,
});

const services = createServices({
  getSession: () => session,
  getSnapshot: () => securitySnapshot,
  setSnapshot: setSecuritySnapshot,
  loadSnapshot: loadSecuritySnapshot,
  onSync: scheduleConfigSync,
  onOpenWorkbenches: () => {
    if ($("tuning").matches(":popover-open")) $("tuning").hidePopover();
    workspace.openDrawer("Workbenches");
  },
});

$("connect-services").onclick = () => {
  prefs.openSettingsTab("services-options");
  $("tuning").querySelector('[aria-controls="services-options"]').focus();
};
$("guards-pill").onclick = () => prefs.openSettingsTab("access-options");
$("open-access-node").onclick = () => {
  if ($("scope-panel").matches(":popover-open")) $("scope-panel").hidePopover();
  prefs.openSettingsTab("access-options");
};
$("tuning").addEventListener("toggle", e => {
  if (e.newState === "closed") return services.dismiss();
  if (configDirty) scheduleConfigSync({ fromEvent: true });
  else if (!$("access-options").hidden || !$("services-options").hidden) loadSecuritySnapshot();
});

function updateDomainLabels(now = new Date()) {
  const weekday = now.toLocaleDateString("en-GB", { weekday: "long" });
  const label = session?.state
    ? `${prefs.activeProfile().label} / Epoch ${session.state.epoch_id} / ${weekday}`
    : `${prefs.activeProfile().label} / ${weekday}`;
  for (const node of document.querySelectorAll("[data-domain]")) {
    node.textContent = label;
  }
}

function showSessionConfirm(text, onConfirm) {
  pendingDisconnectAction = onConfirm;
  $("session-confirm-text").textContent = text;
  $("session-confirm").hidden = false;
}

function hideSessionConfirm() {
  pendingDisconnectAction = null;
  $("session-confirm").hidden = true;
}

$("session-confirm-cancel").onclick = hideSessionConfirm;
$("session-confirm-ok").onclick = () => {
  const fn = pendingDisconnectAction;
  hideSessionConfirm();
  fn?.();
};

function hideRemoteTrust() {
  pendingRemoteConnect = null;
  $("remote-trust").hidden = true;
}

$("remote-trust-cancel").onclick = () => {
  hideRemoteTrust();
  $("token").value = "";
};
$("remote-trust-ok").onclick = () => {
  const pending = pendingRemoteConnect;
  hideRemoteTrust();
  if (pending) startSession(pending.origin, pending.token, pending.label);
};

function atEnd() {
  return thread.scrollHeight - thread.scrollTop - thread.clientHeight < 14;
}

function follow() {
  thread.scrollTop = thread.scrollHeight;
}

function currentEntityName(s = session) {
  return (s?.state?.entity_name || s?.setup?.entity_name || "").trim() || "EVI";
}

function currentOperatorName(s = session) {
  return (s?.state?.operator_name || s?.setup?.operator_name || "").trim() || "You";
}

function resolvePendingConnect(result) {
  if (!pendingConnectResolve) return;
  const resolve = pendingConnectResolve;
  pendingConnectResolve = null;
  resolve(result);
}

function controls() {
  const s = session;
  scheduler.syncControls();
  const online = Boolean(s?.online);
  const busy = Boolean(s?.turn);
  const state = s?.state;
  const phase = online ? "Live" : state ? "Reconnecting" : s ? "Connecting" : "Offline";

  const profileLabel = prefs.activeProfile().label;
  $("scope-name").textContent = online ? profileLabel : s ? phase : profileLabel;
  $("scope").title = online ? `${profileLabel} · ${s.origin}` : "Node settings and visual profiles";

  $("session-status").textContent = state ? `${phase} · EVI ${state.version}` : phase;
  $("session-origin").textContent = s?.origin || "No session";
  $("session-telegram").textContent = !state ? "—" : state.telegram_enabled ? "Enabled" : "Disabled";
  $("leave").textContent = s ? "Disconnect" : "Link node";
  $("open-access-node").hidden = !online;
  $("open-bug-node").hidden = !online;
  $("rotate-token").hidden = !online;
  $("tools-changed").hidden = !(online && state?.tools_rotate_required);
  $("rotate-tools").disabled = !online || busy || Boolean(s?.rotatingTools);
  const guardsPill = $("guards-pill");
  if (guardsPill) {
    const relaxedCount = Number(state?.relaxed_guards_count || 0);
    const highCount = Number(state?.high_risk_guards_count || 0);
    if (!online || !relaxedCount) {
      guardsPill.hidden = true;
    } else {
      guardsPill.hidden = false;
      guardsPill.className = highCount ? "guards-pill high" : "guards-pill warn";
      guardsPill.textContent = highCount ? `${highCount} off` : `${relaxedCount} relaxed`;
      guardsPill.title = "Node protections relaxed — click to review in Settings → Access";
    }
    document.body.classList.toggle("no-monitor", !document.querySelector(".monitor button:not([hidden])"));
  }
  const surfCaps = s?.capabilities?.surfaces || {};
  $("open-terminal-btn").hidden = !online || surfCaps.terminal === "off";
  $("open-browser-btn").hidden = !online || surfCaps.browser === "off";

  // Model readout in 2-level header
  $("model-label").textContent = state?.model || "Not linked";
  const modelState = !online ? 2 : state.hard_oom_active ? 3 : state.soft_rotate_due ? 1 : 0;
  setLamp($("root-led"), modelState, !online ? "Offline" : state.hard_oom_active ? "Hard OOM" : state.soft_rotate_due ? "Rotation due" : "Online");
  $("epoch-text").textContent = state ? "EP " + state.epoch_id : phase;
  const hasKv = Number.isFinite(state?.kv_hit_pct);
  const kv = hasKv ? formatPct(state.kv_hit_pct) + "%" : "—";
  $("kv").textContent = "KV " + kv;
  $("kv").classList.toggle("kv-hit", Boolean(hasKv && state.kv_hit_pct > 0));
  $("kv").title = hasKv
    ? `KV cache hit: ${kv}` + (Number.isFinite(state.cached_tokens) ? ` (${state.cached_tokens.toLocaleString("en-US")} cached tokens)` : "")
    : "KV cache not reported by provider on latest turn";
  $("ctx").textContent = "CTX " + (state ? formatPct(state.ctx_pct) + "%" : "—");
  $("ctx").hidden = !prefs.prefs.showContext;

  // Connect form
  $("link").disabled = Boolean(s);
  $("link").firstChild.textContent = s ? "Connecting…" : "Link node";
  $("address").disabled = $("token").disabled = Boolean(s);

  // Composer & spaces
  document.body.classList.toggle("thinking", busy);
  draft.disabled = !state;
  draft.placeholder = state ? `Ask ${currentEntityName(s)}…` : "Link a node to chat…";
  $("bug-btn").disabled = !online;
  $("send").disabled = !online || Boolean(s.sending || s.stopping || (!busy && s.pending));
  for (const chip of $("history").querySelectorAll(".starter-chip")) {
    chip.disabled = busy || $("send").disabled;
  }
  $("send").querySelector("use").setAttribute("href", busy ? "#stop" : "#send-arrow");
  $("send").title = busy ? "Stop active turn on this node" : "Send";
  $("send").setAttribute("aria-label", $("send").title);
  $("scope-foot").textContent = state
    ? `${profileLabel.toUpperCase()} / ${state.provider.toUpperCase()} · ${state.model} · EP ${state.epoch_id}`
    : "OFFLINE";

  $("discuss-mission").disabled = !online;
  $("memory-query").disabled = $("memory-search-btn").disabled = !online;

  const chatBadge = busy ? "Thinking" : "";
  workspace.setSlotBadge("Chat", chatBadge);

  $("chat-status").textContent = !online && state
    ? "Connection lost. Reconnecting…"
    : s?.stopping
      ? "Stopping active turn…"
      : s?.sending
        ? "Sending…"
        : !busy && s?.pending
          ? "Queued…"
          : s?.error || "";

  // Home Stage overview
  if (state) {
    $("number").replaceChildren(formatPct(state.ctx_pct), el("span", "%"));
    const deltaParts = ["KV " + kv, "Epoch " + state.epoch_id, state.provider];
    if (state.hard_oom_active) deltaParts.push("HARD OOM");
    else if (state.soft_rotate_due) deltaParts.push("ROTATE DUE");
    $("delta").textContent = deltaParts.join(" · ");
    $("quick-rotate").hidden = !(state.soft_rotate_due || state.hard_oom_active);
  }
  updateDomainLabels();
  panels.renderMonitor();
  panels.renderModels();
}

function renderActivity(s) {
  const host = $("activity-list");
  host.replaceChildren();
  if (!s?.state) return;

  const diffs = s.diffs || [];
  const workers = s.tasks?.workers || [];
  const cards = s.tasks?.cards || [];
  const running = workers.filter(w => ["RUNNING", "VERIFYING", "QUEUED"].includes(w.state));
  const blocked = workers.filter(w => String(w.state).startsWith("BLOCKED"));

  if (s.state.hard_oom_active || s.state.soft_rotate_due) {
    const btn = el("button", null, "event");
    btn.type = "button";
    btn.append(
      el("i", null, "diamond warn"),
      el("span", "Memory gate"),
      el("small", s.state.hard_oom_active ? "Context limit reached · rotate epoch" : "Soft rotation threshold reached"),
      el("time", "EP " + s.state.epoch_id),
      icon("out")
    );
    btn.onclick = () => $("root-panel").showPopover();
    host.append(btn);
  }

  if (diffs.length) {
    const btn = el("button", null, "event");
    btn.type = "button";
    btn.append(
      el("i", null, "diamond warn"),
      el("span", "Artefacts"),
      el("small", `${diffs.length} pending reflection ${diffs.length === 1 ? "proposal" : "proposals"}`),
      el("time", diffs[0].target || ""),
      icon("out")
    );
    btn.onclick = () => workspace.openDrawer("Artefacts");
    host.append(btn);
  }

  if (running.length || blocked.length) {
    const btn = el("button", null, "event");
    btn.type = "button";
    const dots = el("span", null, running.length ? "running" : "running paused");
    dots.append(el("i"), el("i"));
    btn.append(
      dots,
      el("span", "Sortie"),
      el("small", `${running.length} running · ${blocked.length} waiting`),
      el("time", (blocked[0] || running[0]).pid),
      icon("out")
    );
    btn.onclick = () => workspace.openDrawer("Sortie");
    host.append(btn);
  }

  const missionBtn = el("button", null, "event");
  missionBtn.type = "button";
  missionBtn.append(
    el("i", null, "diamond"),
    el("span", "Missions"),
    el("small", cards.length ? `${cards.length} open · ${cards[0].goal}` : "No open missions"),
    el("time", String(cards.length)),
    icon("out")
  );
  missionBtn.onclick = () => workspace.showStage("Missions");
  host.append(missionBtn);

  const wbBtn = el("button", null, "event");
  wbBtn.type = "button";
  const mounts = s.state.mounts || [];
  wbBtn.append(
    el("i", null, "diamond"),
    el("span", "Workbenches"),
    el("small", mounts.length ? mounts.join(", ") : "No workbenches mounted"),
    el("time", String(mounts.length)),
    icon("out")
  );
  wbBtn.onclick = () => workspace.openDrawer("Workbenches");
  host.append(wbBtn);
}

function renderTasks(s) {
  const { cards = [], workers = [] } = s.tasks || {};
  const running = workers.filter(w => ["RUNNING", "VERIFYING", "QUEUED"].includes(w.state));
  const blocked = workers.filter(w => String(w.state).startsWith("BLOCKED"));

  $("rail-sortie").textContent = String(running.length + blocked.length);
  field.setSortieRunning(s.online && running.length > 0);
  workspace.setSlotBadge("Missions", cards.length || "");

  const list = $("missions");
  list.replaceChildren();
  if (!cards.length) {
    list.append(caption("No open missions."));
  } else {
    for (const card of cards) {
      const btn = el("button", null, card.status !== "open" ? "mission attention" : "mission");
      btn.type = "button";
      const copy = el("span", null, "mission-copy");
      copy.append(el("span", card.goal));
      const sub = [card.status, card.scope, card.due].filter(Boolean).join(" · ");
      if (sub) copy.append(el("small", sub));
      btn.append(copy, icon("ring"));
      btn.onclick = () => {
        workspace.openDocument("task:" + card.task, card.goal, host => {
          host.append(el("h3", card.goal));
          const meta = el("div", null, "reader-meta");
          if (card.status) meta.append(el("span", card.status, card.status === "blocked" ? "pill warn" : "pill accent"));
          if (card.scope) meta.append(el("span", card.scope, "pill"));
          if (card.due) meta.append(el("span", "Due " + card.due, "pill"));
          host.append(meta);
          for (const [label, value] of [
            ["Success criterion", card.criterion],
            ["Open question", card.question],
            ["Blocker", card.blocker],
            ["Next step", card.next_step],
            ["Resume when", card.resume_when],
          ]) {
            if (value) {
              host.append(el("div", label, "section-subhead"), el("p", value));
            }
          }
          const discuss = el("button", "Discuss in Chat", "action accent");
          discuss.type = "button";
          discuss.onclick = () => workspace.focusChat(`Regarding mission "${card.goal}": `);
          host.append(discuss);
        });
      };
      list.append(btn);
    }
  }

  renderActivity(s);
  panels.renderSortieDrawer();
  panels.renderMonitor();
}

function renderMemory(data) {
  const list = $("memory-items");
  list.replaceChildren();
  const docs = [
    ["Global state", data.global_state],
    ["User profile", data.user_profile],
    ["Identity (SOUL)", data.soul],
  ].filter(([, text]) => text && text.trim());

  for (const [name, text] of docs) {
    const excerpt = text.trim().split("\n").find(line => line && !line.startsWith("#")) || "";
    list.append(
      fileRowButton(name, excerpt, () => {
        workspace.openDocument("memory:" + name, name, [el("pre", text)]);
      })
    );
  }
  list.append(
    fileRowButton("Pilot Log", "Search & append personal journal entries", () => panels.openPilotLogTab(), "page")
  );
  workspace.setSlotBadge("Memory", docs.length + 1);
}

// ---- Chat Chain of Thought, tool timeline & Markdown helpers ----
function buildWorkDetails(
  { thinking = "", tools = [], reasoningTokens = null } = {},
  { pending = false, stopped = false, errored = false, elapsedSec = 0 } = {}
) {
  const details = el(
    "details",
    null,
    "work" + (pending ? " pending" : "") + (stopped ? " stopped" : "") + (errored ? " errored" : "")
  );
  const summary = el("summary");
  const doneIcon = icon(stopped ? "ring" : errored ? "cross" : "tick");
  doneIcon.classList.add("done-icon");

  let labelText;
  if (pending) {
    labelText = thinking ? "THINKING…" : tools.length ? "WORKING…" : "THINKING…";
  } else if (stopped) {
    labelText = "Stopped";
  } else if (errored) {
    labelText = "Error";
  } else {
    const parts = [];
    if (thinking || (Number.isFinite(reasoningTokens) && reasoningTokens > 0)) parts.push("Thought");
    if (tools.length) parts.push(tools.length === 1 ? "1 tool" : tools.length + " tools");
    labelText = parts.length ? parts.join(" · ") : "Activity";
  }

  const stateSpan = el("span", labelText);
  const elapsedSpan = el("span", elapsedSec + " s", "elapsed");
  const chev = icon("down");
  chev.classList.add("chev");
  summary.append(doneIcon, stateSpan, elapsedSpan, chev);

  const cotBody = el("div", thinking || "", "cot-body");
  cotBody.hidden = !thinking;

  const ol = el("ol");
  if (tools.length) {
    for (const tool of tools) {
      const li = el(
        "li",
        null,
        !tool.finished ? "current-step" : tool.is_error ? "error-step" : ""
      );
      const status = tool.is_error ? "error" : tool.finished ? "done" : "running";
      const env = parseWorkstationEnvelope(tool.card || tool.output_preview);
      if (env) {
        const btn = el("button", `${tool.name} · ${env.items.length} items (${env.domain})`, "step-link");
        btn.type = "button";
        btn.onclick = () => {
          workspace.openDocument("tool:" + (tool.call_id || tool.name), `${tool.name} · ${env.domain}`, host => {
            host.append(el("h3", `${tool.name} · ${env.domain}`), renderWorkstationEnvelope(env));
          });
        };
        li.append(btn);
      } else if (tool.output_preview) {
        const btn = el("button", `${tool.name} · ${status}`, "step-link");
        btn.type = "button";
        btn.onclick = () => {
          workspace.openDocument("tool:" + (tool.call_id || tool.name), "Tool · " + tool.name, [
            el("p", `Status: ${status}`, "caption"),
            el("pre", tool.output_preview),
          ]);
        };
        li.append(btn);
      } else {
        li.textContent = `${tool.name || "tool"} · ${status}`;
      }
      ol.append(li);
    }
  } else if (pending && !thinking) {
    ol.append(el("li", "Waiting for model response…", "current-step"));
  }
  ol.hidden = ol.childElementCount === 0;

  details.append(summary, cotBody, ol);
  if (!pending && !thinking && Number.isFinite(reasoningTokens) && reasoningTokens > 0) {
    details.append(
      el("p", `Provider used ${reasoningTokens.toLocaleString("en-US")} reasoning tokens (chain-of-thought text not exposed by model).`, "cot-note")
    );
  }
  return { details, stateSpan, elapsedSpan, cotBody, ol };
}

function heading(role, channel, ts) {
  const name =
    role === "user"
      ? currentOperatorName()
      : role === "assistant"
        ? currentEntityName() + " //"
        : "System";
  const row = el("div", null, "who");
  row.append(el("span", name));
  if (channel === "telegram") row.append(el("span", "Telegram", "channel-tag"));
  if (ts) row.append(el("time", formatTime(ts)));
  return row;
}

function renderEmptyChatWelcome(s) {
  const entity = currentEntityName(s);
  const operator = currentOperatorName(s);
  const box = el("div", null, "chat-welcome");

  const eyebrow = el("div", null, "domain caps");
  const mark = el("span", null, "mark");
  mark.append(el("i"), el("i"), el("i"), el("i"));
  eyebrow.append(mark, el("span", `${entity} // Ready`));

  const greeting =
    operator && operator !== "You"
      ? `Hello, ${operator}. ${entity} is ready.`
      : `${entity} is ready.`;
  const lead = el("p", greeting, "chat-welcome-lead");
  const sub = el("p", "Choose a starter prompt or type below to begin.", "caption");

  const chips = el("div", null, "starter-chips");
  for (const text of STARTER_PROMPTS) {
    const chip = el("button", text, "starter-chip");
    chip.type = "button";
    chip.onclick = () => {
      if (session !== s || s.turn || $("send").disabled) return;
      // A starter is one-click only when there is nothing else to send.
      if (draft.value.trim() || pendingChatContext) {
        workspace.focusChat(text);
        return;
      }
      draft.value = text;
      draft.focus();
      $("composer").requestSubmit();
    };
    chips.append(chip);
  }

  box.append(eyebrow, lead, sub, chips);
  return box;
}

function clearPending(s) {
  s.pending = null;
  $("pending").hidden = true;
  $("pending").replaceChildren();
}

const STREAM_RENDER_INTERVAL_MS = 100;

function stopTurnTimer(s) {
  if (s?.turn?.timer) {
    clearInterval(s.turn.timer);
    s.turn.timer = 0;
  }
  if (s?.turn?.renderTimer) {
    clearTimeout(s.turn.renderTimer);
    s.turn.renderTimer = 0;
  }
  if (s?.turn?.renderRaf) {
    cancelAnimationFrame(s.turn.renderRaf);
    s.turn.renderRaf = 0;
  }
  field.setSignal(null);
}

function flushTurnMarkdown(s) {
  if (!s?.turn) return;
  s.turn.renderRaf = 0;
  s.turn.lastRenderAt = performance.now();
  const bottom = atEnd();
  s.turn.textBox.replaceChildren(renderMarkdown(s.turn.text));
  if (bottom) follow();
}

function scheduleTurnMarkdown(s) {
  if (!s?.turn || s.turn.renderRaf || s.turn.renderTimer) return;
  const elapsed = performance.now() - (s.turn.lastRenderAt || 0);
  if (!s.turn.lastRenderAt || elapsed >= STREAM_RENDER_INTERVAL_MS) {
    s.turn.renderRaf = requestAnimationFrame(() => flushTurnMarkdown(s));
    return;
  }
  s.turn.renderTimer = setTimeout(() => {
    if (!s.turn) return;
    s.turn.renderTimer = 0;
    s.turn.renderRaf = requestAnimationFrame(() => flushTurnMarkdown(s));
  }, STREAM_RENDER_INTERVAL_MS - elapsed);
}

function startReply(s, data) {
  stopTurnTimer(s);
  const startedAt = performance.now();
  const article = el("article", null, "message assistant");
  const who = el("div", null, "who transmitting");
  const entity = currentEntityName(s);
  who.append(el("span", data.channel === "telegram" ? `${entity} · Telegram` : entity));
  const signal = el("canvas");
  signal.width = 256;
  signal.height = 128;
  signal.setAttribute("aria-hidden", "true");
  who.append(signal);

  const workUI = buildWorkDetails({ thinking: "", tools: [] }, { pending: true, elapsedSec: 0 });
  const textBox = el("div");
  textBox.append(el("p", "Thinking…", "caption"));

  const timer = setInterval(() => {
    if (!s.turn) return;
    const sec = Math.floor((performance.now() - startedAt) / 1000);
    s.turn.elapsedSec = sec;
    workUI.elapsedSpan.textContent = sec + " s";
  }, 500);

  s.turn = {
    id: data.event_id,
    thinking: "",
    tools: [],
    text: "",
    startedAt,
    elapsedSec: 0,
    timer,
    renderTimer: 0,
    renderRaf: 0,
    lastRenderAt: 0,
    signal,
    workUI,
    textBox,
    hasText: false,
  };
  s.error = "";

  article.append(who, workUI.details, textBox);
  $("reply").replaceChildren(article);
  $("reply").hidden = false;
  field.setSignal(signal);
  controls();
}

function renderTurnWork(s) {
  if (!s.turn) return;
  const open = s.turn.workUI.details.open;
  const next = buildWorkDetails(
    { thinking: s.turn.thinking, tools: s.turn.tools },
    { pending: true, elapsedSec: s.turn.elapsedSec }
  );
  next.details.open = open;
  s.turn.workUI.details.replaceWith(next.details);
  s.turn.workUI = next;
  if (open && next.cotBody && !next.cotBody.hidden) {
    next.cotBody.scrollTop = next.cotBody.scrollHeight;
  }
}

async function fetchHistory(s) {
  const gen = ++s.historyVersion;
  try {
    const { messages } = await s.api("messages?limit=80");
    if (session !== s || gen !== s.historyVersion) return;
    const bottom = atEnd();
    const nodes = [];
    let hasConversation = false;
    for (const msg of messages) {
      const isUser = msg.role === "user";
      const isAssistant = msg.role === "assistant";
      if (isUser || isAssistant) hasConversation = true;
      // Hide the internal first-run setup receipt from the chat thread so onboarding lands cleanly.
      if (
        !isUser &&
        !isAssistant &&
        msg.channel === "kernel" &&
        typeof msg.text === "string" &&
        msg.text.startsWith("[P0 interrupt] Setup applied")
      ) {
        continue;
      }
      const art = el("article", null, isUser ? "message you" : "message assistant");
      art.append(heading(msg.role, msg.channel, msg.ts));
      if (!isUser) {
        const meta = s.tools.get(msg.event_id);
        if (meta && (meta.thinking || meta.tools?.length || (Number.isFinite(meta.reasoningTokens) && meta.reasoningTokens > 0))) {
          art.append(buildWorkDetails(meta, { elapsedSec: meta.elapsedSec || 0 }).details);
        }
        art.append(renderMarkdown(msg.text));
      } else {
        art.append(el("p", msg.text));
      }
      nodes.push(art);
      if (s.pending && msg.event_id === s.pending) clearPending(s);
      if (msg.role === "assistant" && msg.event_id === s.completed && !s.turn) {
        $("reply").hidden = true;
      }
    }
    for (const key of Array.from(s.tools.keys())) {
      if (!messages.some(m => m.event_id === key) && key !== s.turn?.id) s.tools.delete(key);
    }
    if (!hasConversation && !s.turn && !s.pending) nodes.push(renderEmptyChatWelcome(s));
    $("history").replaceChildren(...nodes);
    s.historyLoaded = true;
    if (bottom) follow();
    controls();
  } catch (err) {
    if (session !== s || gen !== s.historyVersion) return;
    handleError(s, err);
    if (session !== s) return;
    const retry = el("button", "Retry loading conversation", "action history-retry");
    retry.type = "button";
    retry.onclick = () => {
      retry.disabled = true;
      fetchHistory(s);
    };
    if (!s.historyLoaded) $("history").replaceChildren();
    $("history").querySelector(".history-retry")?.remove();
    $("history").append(retry);
  }
}

async function updateRead(s, path, apply) {
  const v = (s.versions[path] || 0) + 1;
  s.versions[path] = v;
  try {
    const value = await s.api(path);
    if (s === session && s.versions[path] === v) apply(value);
  } catch (err) {
    handleError(s, err);
  }
}

function refreshLive(s) {
  updateRead(s, "tasks", data => {
    if (JSON.stringify(data) === JSON.stringify(s.tasks)) return;
    s.tasks = data;
    scheduler.update(data.scheduler);
    renderTasks(s);
  });
  updateRead(s, "diffs", data => {
    if (JSON.stringify(data.diffs) === JSON.stringify(s.diffs)) return;
    s.diffs = data.diffs;
    panels.renderArtefactsDrawer();
    renderActivity(s);
  });
}

function handleError(s, err) {
  if (s !== session) return;
  if (err.status === 401 || (err.status === 403 && err.code !== "security_locked")) {
    const hadConnect = Boolean(pendingConnectResolve);
    reset(err.message);
    if (!hadConnect) onboarding?.show("connect", { note: err.message, noteKind: "err" });
  } else {
    notice(err.message);
  }
}

function onEvent(s, name, data) {
  if (s !== session) return;
  const bottom = atEnd();
  switch (name) {
    case "snapshot": {
      if (!data || !Array.isArray(data.mounts) || typeof data.model !== "string") {
        reset("Invalid node snapshot. Check the node URL.");
        return;
      }
      const first = !s.state;
      const resumed = !s.online;
      s.state = data;
      s.online = true;
      s.delay = 1000;
      prefs.syncNodeFromState(data, s.origin);
      if (resumed) {
        s.streamVersion++;
        if (first) {
          workspace.setLinked(true);
          $("history").replaceChildren(caption("Loading…"));
        }
        $("missions").replaceChildren(caption("Loading…"));
        $("memory-items").replaceChildren(caption("Loading…"));
        s.tasks = null;
        s.diffs = null;
        stopTurnTimer(s);
        $("reply").hidden = true;
        s.turn = null;
        clearPending(s);
        if (data.busy) startReply(s, {});
        fetchHistory(s);
        refreshLive(s);
        updateRead(s, "memory", renderMemory);
        updateRead(s, "models", value => {
          s.models = value;
          panels.renderModels();
          panels.renderMonitor();
        });
        updateRead(s, "skills", value => {
          s.skills = value;
          panels.renderArtefactsDrawer();
          panels.renderWorkbenchesDrawer();
          panels.renderMonitor();
        });
        updateRead(s, "workbenches", value => {
          s.workbenches = Array.isArray(value?.workbenches) ? value.workbenches : [];
          panels.renderWorkbenchesDrawer();
          panels.renderMonitor();
          workspace.refreshWorkbenchTree();
        });
        updateRead(s, "capabilities", value => {
          s.capabilities = value || {};
          controls();
        });
        s.api("client/surface", ACTIVE_SPACE_SURFACE_MANIFEST).catch(() => {});
        if (first) {
          s.api("setup")
            .then(setupData => {
              if (session !== s) return;
              s.setup = setupData;
              prefs.syncNodeFromState(setupData, s.origin);
              onboarding?.hydrateFromSetup(setupData);
              if ($("history").querySelector(".chat-welcome")) {
                $("history").replaceChildren(renderEmptyChatWelcome(s));
              }
              controls();
              resolvePendingConnect({ ok: true, setup: setupData });
            })
            .catch(() => {
              if (session !== s) return;
              resolvePendingConnect({ ok: true, setup: null });
            });
          controls();
          s.poll = setInterval(() => {
            if (s.online && !document.hidden) refreshLive(s);
          }, 15000);
          if (!onboarding?.isActive() && draft.getClientRects().length) draft.focus();
        }
      }
      renderActivity(s);
      controls();
      break;
    }
    case "turn_start":
      startReply(s, data);
      if (!s.pending && !s.sending) fetchHistory(s);
      break;
    case "thinking_delta":
      if (!s.turn) startReply(s, {});
      if (typeof data.text === "string" && data.text) {
        const hadThought = Boolean(s.turn.thinking);
        s.turn.thinking += data.text;
        if (!hadThought) {
          renderTurnWork(s);
        } else {
          s.turn.workUI.cotBody.textContent = s.turn.thinking;
          s.turn.workUI.cotBody.hidden = false;
          if (s.turn.workUI.details.open) {
            s.turn.workUI.cotBody.scrollTop = s.turn.workUI.cotBody.scrollHeight;
          }
        }
      }
      break;
    case "text_delta":
      if (!s.turn) startReply(s, {});
      if (typeof data.text === "string" && data.text) {
        s.turn.hasText = true;
        s.turn.text += data.text;
        scheduleTurnMarkdown(s);
      }
      break;
    case "tool_start":
    case "tool_end": {
      if (!s.turn) startReply(s, data);
      let tool = s.turn.tools.find(t => t.call_id === data.call_id);
      if (!tool) {
        tool = {};
        s.turn.tools.push(tool);
      }
      Object.assign(tool, data, { finished: name === "tool_end" });
      renderTurnWork(s);
      if (tool.finished && s.turn.text && !s.turn.text.endsWith("\n\n")) {
        s.turn.text += "\n\n";
      }
      break;
    }
    case "epoch_rotated":
      notice(`Epoch rotated: #${data.closed_epoch_id} → #${data.new_epoch_id}`);
      updateRead(s, "memory", renderMemory);
      fetchHistory(s);
      break;
    case "model_switched":
      notice(`Switched model to ${data.provider} / ${data.model}`);
      updateRead(s, "models", value => {
        s.models = value;
        panels.renderModels();
        panels.renderMonitor();
      });
      break;
    case "setup_completed":
      notice(`Setup completed for ${data.node_name || "node"} (${data.provider} / ${data.model})`);
      updateRead(s, "state", fresh => {
        s.state = { ...s.state, ...fresh };
        controls();
        renderActivity(s);
      });
      updateRead(s, "models", value => {
        s.models = value;
        panels.renderModels();
        panels.renderMonitor();
      });
      updateRead(s, "memory", renderMemory);
      break;
    case "config_reloaded":
      if (data.event_id != null && data.event_id === s.lastReload) break;
      s.lastReload = data.event_id;
      if (usesToolCatalog()) trace("config_reloaded", { event_id: data.event_id });
      scheduleConfigSync({ fromEvent: true });
      break;
    case "turn_error":
    case "turn_done": {
      const failed = name === "turn_error";
      const stopped = failed && data.error === "cancelled";
      if (s.turn) {
        stopTurnTimer(s);
        const meta = {
          thinking: s.turn.thinking,
          tools: s.turn.tools,
          elapsedSec: s.turn.elapsedSec,
          reasoningTokens: data.reasoning_tokens ?? null,
        };
        if (
          data.event_id != null &&
          (meta.thinking || meta.tools.length || (Number.isFinite(meta.reasoningTokens) && meta.reasoningTokens > 0))
        ) {
          s.tools.set(data.event_id, meta);
        }
        if (failed) {
          if (data.approval_hash) {
            const box = el("article", null, "message system");
            box.append(heading("system", "cli", new Date().toISOString()));
            box.append(
              el(
                "p",
                `Egress ${data.action || "ASK"}: ${data.reason || "Explicit confirmation required before sending."}`,
                "status-note warn"
              )
            );
            const submission = s.lastSubmission;
            const grantBtn = el("button", "Allow once (5 min)", "action accent");
            grantBtn.type = "button";
            grantBtn.onclick = async () => {
              grantBtn.disabled = true;
              try {
                await s.api("egress/grant", { approval_hash: data.approval_hash, ttl_sec: 300 });
                if (s !== session) return;
                if (data.event_id != null && submission?.id === data.event_id && !draft.value.trim() && !pendingChatContext) {
                  draft.value = submission.text;
                  draft.focus();
                  notice("One-shot egress grant recorded. Message restored to composer — press Send to retry.");
                } else {
                  notice("One-shot egress grant recorded. Check your draft before resending.");
                }
                grantBtn.textContent = "Granted (resend message)";
              } catch (err) {
                if (s !== session) return;
                grantBtn.disabled = false;
                notice("Grant failed: " + err.message);
              }
            };
            box.append(grantBtn);
            $("reply").hidden = false;
            $("reply").replaceChildren(box);
          } else {
            $("reply").hidden = true;
          }
        } else {
          const finalText = data.reply_text || s.turn.text || "";
          const art = el("article", null, "message assistant");
          art.append(heading("assistant", "cli", new Date().toISOString()));
          if (meta.thinking || meta.tools.length || (Number.isFinite(meta.reasoningTokens) && meta.reasoningTokens > 0)) {
            art.append(buildWorkDetails(meta, { elapsedSec: meta.elapsedSec }).details);
          }
          art.append(renderMarkdown(finalText));
          $("reply").replaceChildren(art);
        }
      }
      s.error = !failed
        ? ""
        : stopped
          ? "Stopped."
          : data.reason
            ? `Egress ${data.action || "blocked"}: ${data.reason}`
            : "Turn failed: " + data.error;
      s.completed = data.event_id;
      if (s.pending === data.event_id) clearPending(s);
      s.turn = null;
      s.stopping = false;
      if (!failed && s.state) {
        Object.assign(s.state, {
          ctx_pct: data.ctx_pct,
          kv_hit_pct: data.kv_hit_pct,
          cached_tokens: data.cached_tokens ?? s.state.cached_tokens,
          reasoning_tokens: data.reasoning_tokens ?? s.state.reasoning_tokens,
        });
      }
      controls();
      fetchHistory(s);
      refreshLive(s);
      updateRead(s, "memory", renderMemory);
      updateRead(s, "skills", value => {
        s.skills = value;
        panels.renderArtefactsDrawer();
        panels.renderWorkbenchesDrawer();
        panels.renderMonitor();
      });
      break;
    }
  }
  if (bottom) follow();
}

async function subscribe(s) {
  try {
    await s.events((name, data) => onEvent(s, name, data));
    if (session !== s) return;
    throw new Error("Event stream closed.");
  } catch (err) {
    if (s !== session) return;
    if (!s.state || [401, 403].includes(err.status)) {
      const reason =
        err instanceof TypeError
          ? "Cannot reach the node. Check the URL and start EVI with `evi up --ui`."
          : err.message;
      const hadConnect = Boolean(pendingConnectResolve);
      reset(reason);
      if (!hadConnect) onboarding?.show("connect", { note: reason, noteKind: "err" });
      return;
    }
    s.online = false;
    s.stopping = false;
    field.setSortieRunning(false);
    controls();
    s.retry = setTimeout(() => subscribe(s), s.delay);
    s.delay = Math.min(s.delay * 2, 15000);
  }
}

function reset(reason = "") {
  if (session) {
    clearTimeout(session.retry);
    clearInterval(session.poll);
    stopTurnTimer(session);
    session.close();
    onboarding?.resetSession();
  }
  session = null;
  securityLoadInFlight = null;
  securitySnapshot = null;
  configDirty = false;
  if (configSyncTimer) {
    clearTimeout(configSyncTimer);
    configSyncTimer = 0;
  }
  access.clear();
  services.clear();
  scheduler.reset();
  resolvePendingConnect({ ok: false, reason });
  hideRemoteTrust();
  hideSessionConfirm();
  field.setSortieRunning(false);
  panels.resetSessionCache();
  workspace.setLinked(false);

  for (const id of ["history", "pending", "reply", "missions", "memory-items", "activity-list"]) {
    $(id).replaceChildren();
  }
  $("pending").hidden = $("reply").hidden = true;
  $("token").value = draft.value = "";
  pendingChatContext = null;
  renderChatContextStrip();
  draft.readOnly = false;
  $("problem").textContent = reason;
  $("history").append(caption("Conversation history will appear here."));
  $("missions").append(caption("No node linked."));
  $("memory-items").append(caption("No memory loaded."));
  $("rail-sortie").textContent = "0";
  $("rail-artefacts").textContent = "0";
  $("rail-workbenches").textContent = "0";
  workspace.setSlotBadge("Chat", "");
  workspace.setSlotBadge("Missions", "");
  workspace.setSlotBadge("Memory", "");
  controls();
}

function startSession(origin, token, label) {
  $("problem").textContent = "";
  session = {
    ...link(origin, token),
    label,
    historyVersion: 0,
    streamVersion: 0,
    versions: {},
    tools: new Map(),
    online: false,
    delay: 1000,
  };
  controls();
  subscribe(session);
}

$("connect").onsubmit = event => {
  event.preventDefault();
  if (session) return;
  const token = $("token").value.trim();
  $("token").value = "";
  hideRemoteTrust();
  try {
    const origin = nodeOrigin($("address").value.trim());
    const url = new URL(origin);
    const local = ["localhost", "127.0.0.1"].includes(url.hostname);
    if (!token || /\s/.test(token)) throw new Error("Paste only the session token (no spaces).");
    const label = local && url.port ? "Local :" + url.port : url.host;
    if (!local) {
      pendingRemoteConnect = { origin, token, label };
      $("remote-trust-text").textContent = `Send the session token to ${origin}? Continue only if this is your trusted EVI node.`;
      $("remote-trust").hidden = false;
      return;
    }
    startSession(origin, token, label);
  } catch (err) {
    $("problem").textContent = err.message;
  }
};

function connectNode(origin, token) {
  if (session) reset("");
  const parsed = new URL(origin);
  const local = ["localhost", "127.0.0.1"].includes(parsed.hostname);
  const label = local && parsed.port ? "Local :" + parsed.port : parsed.host;
  $("address").value = origin;
  return new Promise(resolve => {
    pendingConnectResolve = resolve;
    startSession(origin, token, label);
  });
}

$("leave").onclick = () => {
  if (!session) {
    $("scope-panel").hidePopover();
    onboarding?.show("connect");
    return;
  }
  if (draft.value.trim() || pendingChatContext) {
    showSessionConfirm("Disconnect and discard your unsent chat draft?", () => {
      $("scope-panel").hidePopover();
      reset("");
      onboarding?.show("splash");
    });
    return;
  }
  $("scope-panel").hidePopover();
  reset("");
  onboarding?.show("splash");
};

$("rotate-token").onclick = () => {
  if (!session?.online) return;
  const warning = draft.value.trim() || pendingChatContext ? " Your unsent chat draft will be discarded." : "";
  showSessionConfirm("Rotate the node UI session token? This revokes all active browser sessions immediately." + warning, async () => {
    const s = session;
    if (!s?.online) return;
    try {
      const res = await s.api("session/rotate", {});
      if (s !== session) return;
      $("scope-panel").hidePopover();
      const note = "Session token rotated. Read the new token from: " + (res.token_path || "runtime/ui.token");
      reset(note);
      onboarding?.show("connect", { note, noteKind: "warn", autoDetect: false });
    } catch (err) {
      handleError(s, err);
    }
  });
};

$("discuss-mission").onclick = () => {
  workspace.focusChat("Let's plan a new mission: ");
};

let terminalTabSeq = 0;
let browserTabSeq = 0;

$("open-terminal-btn").onclick = () => {
  if (!session?.online) return;
  const n = ++terminalTabSeq;
  workspace.openSurface(
    `terminal:${n}`,
    n === 1 ? "Terminal" : `Terminal ${n}`,
    { kind: "terminal", capabilities: session.capabilities?.surfaces || {} },
    { tooltip: "Operator Terminal", sessionOwned: true }
  );
};

$("open-browser-btn").onclick = () => {
  if (!session?.online) return;
  const n = ++browserTabSeq;
  workspace.openSurface(
    `browser:${n}`,
    n === 1 ? "Browser" : `Browser ${n}`,
    { kind: "browser", url: "https://example.com", capabilities: session.capabilities?.surfaces || {} },
    { tooltip: "Embedded Browser (CDP)", sessionOwned: true }
  );
};

let bugBusy = false;
let bugPreviewSeq = 0;
let bugInboxConfigured = true;

function bugLogSelection() {
  const raw = Number($("bug-hours").value);
  return { include_logs: raw > 0, hours: raw > 0 ? raw : 24 };
}

async function refreshBugPreview() {
  const s = session;
  if (!s?.online) return;
  const seq = ++bugPreviewSeq;
  const { include_logs, hours } = bugLogSelection();
  const description = $("bug-desc").value.trim();
  $("bug-preview").textContent = "Building scrubbed preview…";
  try {
    const res = await s.api("bug", { description, include_logs, hours, dry_run: true });
    if (seq !== bugPreviewSeq) return;
    $("bug-preview").textContent = res.preview || "";
    const meta = include_logs
      ? `Preview scrubbed report (${hours}h · core ${res.core_log_lines} · ui ${res.ui_log_lines} lines)`
      : "Preview scrubbed report (no logs)";
    $("bug-preview-summary").textContent = meta;
    bugInboxConfigured = Boolean(res.inbox_configured);
    $("bug-send").disabled = bugBusy || !bugInboxConfigured;
    $("bug-send").title = bugInboxConfigured ? "Send scrubbed report to support inbox" : "Support inbox URL is disabled (EVI_BUG_URL='')";
  } catch (err) {
    if (seq !== bugPreviewSeq) return;
    $("bug-preview").textContent = err.message || "Preview unavailable.";
  }
}

function openBugPanel(initialDescription = "") {
  if (!session?.online) return;
  if (initialDescription) $("bug-desc").value = initialDescription;
  $("bug-status").textContent = "";
  $("bug-status").className = "status-note";
  $("bug-preview-details").open = false;
  $("bug-panel").showPopover();
  refreshBugPreview();
  requestAnimationFrame(() => $("bug-desc").focus());
}

function downloadTextFile(filename, content) {
  const blob = new Blob([content], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function submitBugPanel({ localOnly }) {
  const s = session;
  if (!s?.online || bugBusy) return;
  const description = $("bug-desc").value.trim();
  if (!localOnly && !description) {
    $("bug-status").textContent = "Please describe what happened before sending to support.";
    $("bug-status").className = "status-note warn";
    $("bug-desc").focus();
    return;
  }
  const { include_logs, hours } = bugLogSelection();
  bugBusy = true;
  $("bug-send").disabled = $("bug-download").disabled = true;
  $("bug-status").textContent = localOnly ? "Saving local log bundle…" : "Sending scrubbed report to support…";
  $("bug-status").className = "status-note";
  try {
    const res = await s.api("bug", {
      description: description || `Support log export (${hours}h)`,
      include_logs,
      hours,
      local_only: localOnly,
      dry_run: false,
    });
    $("bug-preview").textContent = res.preview || "";
    if (localOnly) {
      const stamp = new Date().toISOString().replace(/[:.]/g, "").slice(0, 15) + "Z";
      const fname = `evi-support-${stamp}.md`;
      downloadTextFile(fname, res.preview || "");
      $("bug-status").textContent = `Saved locally (${res.draft_name}) and downloaded ${fname}.`;
      $("bug-status").className = "status-note ok";
      notice(`Log bundle downloaded (${fname}).`);
    } else if (res.delivery === "sent") {
      $("bug-status").textContent = `Sent to support: ${res.receipt} (local copy: ${res.draft_name}).`;
      $("bug-status").className = "status-note ok";
      $("bug-desc").value = "";
      notice(`Bug report sent: ${res.receipt}`);
    } else if (res.delivery === "unconfirmed") {
      $("bug-status").textContent = `Delivery unconfirmed. Local draft saved: ${res.draft_name}. Use Save & download to share manually.`;
      $("bug-status").className = "status-note warn";
    } else {
      $("bug-status").textContent = `Saved locally: ${res.draft_name} (support inbox disabled).`;
      $("bug-status").className = "status-note";
    }
  } catch (err) {
    $("bug-status").textContent = err.message || "Failed to create bug report.";
    $("bug-status").className = "status-note warn";
  } finally {
    bugBusy = false;
    $("bug-download").disabled = false;
    $("bug-send").disabled = !bugInboxConfigured;
  }
}

$("bug-btn").onclick = () => openBugPanel();
$("open-bug-node").onclick = () => {
  $("scope-panel").hidePopover();
  openBugPanel();
};
$("bug-hours").onchange = () => refreshBugPreview();
$("bug-preview-details").ontoggle = () => {
  if ($("bug-preview-details").open) refreshBugPreview();
};
$("bug-download").onclick = () => submitBugPanel({ localOnly: true });
$("bug-send").onclick = () => submitBugPanel({ localOnly: false });

$("composer").onsubmit = async event => {
  event.preventDefault();
  const s = session;
  if (!s?.online || $("send").disabled) return;
  const turn = s.turn;
  const originalDraft = draft.value;
  const text = originalDraft.trim();
  s.error = "";
  if (turn) {
    s.stopping = true;
  } else {
    if (!text) return draft.focus();
    if (text === "/bug" || text.startsWith("/bug ")) {
      draft.value = "";
      openBugPanel(text.slice(4).trim());
      return;
    }
    s.sending = true;
    draft.readOnly = true;
  }
  controls();
  try {
    if (turn) {
      const result = await s.api("chat/cancel", {});
      if (s === session && s.turn === turn && !result.cancelled) {
        s.stopping = false;
        notice("No active turn to stop.");
      }
    } else {
      const chatPayload = { text, surface: ACTIVE_SPACE_SURFACE_MANIFEST.client_id };
      if (pendingChatContext) {
        if (pendingChatContext.kind === "workbench_file") {
          chatPayload.active_context = {
            kind: "workbench_file",
            workbench: pendingChatContext.workbench,
            path: pendingChatContext.path,
            start_line: pendingChatContext.start_line,
            end_line: pendingChatContext.end_line,
          };
        }
        if (Array.isArray(pendingChatContext.attachments) && pendingChatContext.attachments.length) {
          chatPayload.attachments = pendingChatContext.attachments;
        }
      }
      const context = pendingChatContext;
      const streamVersion = s.streamVersion;
      // A turn (including a grant request) can arrive before the POST response.
      const submission = { text };
      s.lastSubmission = submission;
      const result = await s.api("chat", chatPayload);
      if (s !== session) return;
      submission.id = result.event_id;
      // Mission and surface handoffs can append text even to a read-only composer.
      if (draft.value === originalDraft) draft.value = "";
      else if (draft.value.startsWith(originalDraft + "\n")) draft.value = draft.value.slice(originalDraft.length + 1);
      if (pendingChatContext === context) {
        pendingChatContext = null;
        renderChatContextStrip();
      }
      $("history").querySelector(".chat-welcome")?.remove();
      if (streamVersion !== s.streamVersion) {
        // A completion may have fallen into the SSE gap. Never wait for its replay.
        if (s.online) fetchHistory(s);
      } else if (s.completed !== result.event_id && s.online) {
        s.pending = result.event_id;
        const art = el("article", null, "message you");
        art.append(heading("user"), el("p", text));
        $("pending").replaceChildren(art);
        $("pending").hidden = false;
        follow();
      }
      workspace.focusChat();
    }
  } catch (err) {
    if (s !== session) return;
    s.stopping = false;
    if (err.status) handleError(s, err);
    else s.error = "Delivery unknown. Check the conversation before retrying.";
  } finally {
    if (s === session) {
      draft.readOnly = false;
      s.sending = false;
      controls();
    }
  }
};

draft.onkeydown = event => {
  if (event.key !== "Enter" || event.shiftKey || event.isComposing) return;
  event.preventDefault();
  if (!session?.turn) $("composer").requestSubmit();
};

thread.addEventListener("scroll", () => {
  if (session?.turn) field.syncAnchors();
}, { passive: true });

addEventListener("pagehide", () => {
  if (!session) onboarding?.resetSession();
  reset();
});
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && session?.online) {
    refreshLive(session);
    if (configDirty) scheduleConfigSync({ fromEvent: true });
  }
});

// Pre-fill node URL from ?node=... or saved visual profile
const supplied = new URLSearchParams(location.search).get("node");
if (supplied) {
  $("address").value = supplied;
} else if (!["localhost", "127.0.0.1"].includes(location.hostname)) {
  $("address").value = "";
} else if (prefs.activeProfile().url) {
  $("address").value = prefs.activeProfile().url;
}

onboarding = createOnboarding({
  prefs,
  field,
  getSession: () => session,
  connectNode,
  forceOnboarding,
  initialNodeUrl: $("address").value,
  onExitToActiveSpace() {
    controls();
    requestAnimationFrame(() => {
      if (!draft.disabled && draft.getClientRects().length) draft.focus();
    });
  },
  async onComplete({ operator_name, node_name, node_profile, node_accent, entity_name, provider, model }) {
    const s = session;
    if (!s) return;
    if (s.state) {
      Object.assign(s.state, { operator_name, node_name, node_profile, node_accent, entity_name, provider, model });
    }
    s.setup = {
      ...(s.setup || {}),
      onboarding_needed: false,
      connected: true,
      operator_name,
      node_name,
      node_profile,
      node_accent,
      entity_name,
      provider,
      model,
    };
    workspace.openSpace("Chat");
    controls();
    if (s.online) {
      updateRead(s, "state", fresh => {
        s.state = { ...s.state, ...fresh };
        controls();
        renderActivity(s);
      });
      updateRead(s, "memory", renderMemory);
      updateRead(s, "models", value => {
        s.models = value;
        panels.renderModels();
        panels.renderMonitor();
      });
      refreshLive(s);
      await fetchHistory(s);
    }
    requestAnimationFrame(() => {
      if (!draft.disabled) draft.focus();
    });
  },
});

async function boot() {
  reset();
  const revealFallback = setTimeout(() => onboarding.setBootDone(), 350);
  const bootTask = (async () => {
    try {
      const creds = await tryLocalBootstrap();
      if (!creds) {
        onboarding.setBootDone();
        return;
      }
      const res = await connectNode(creds.origin, creds.token);
      if (!res.ok) {
        onboarding.setBootDone();
        return;
      }
      if (onboarding.shouldRequireOnboarding(res.setup)) {
        onboarding.setBootDone();
      } else {
        onboarding.hide();
        requestAnimationFrame(() => {
          if (!draft.disabled && draft.getClientRects().length) draft.focus();
        });
      }
    } finally {
      clearTimeout(revealFallback);
    }
  })();
  onboarding.setBootPromise(bootTask);
}

boot();
