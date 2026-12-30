// Interactive UI API v1 panels:
// - Resources Monitor (Messengers, Workbenches, Agents) + visibility controls
// - Model Monitor (live catalog, Custom API probe, hot switch & rotate, manual rotate)
// - Sortie workers (inspect + approve / kill / resume with answer)
// - Artefacts (3-layer Anti-Blind-Approve diff reviewer + staged skills)
// - Workbenches (mounted workbenches + deterministic skill runner + workstation status)
// - Memory FTS5 search & Pilot Log viewer/composer
import { $, caption, el, fileRowButton, formatPct, icon, notice, setLamp } from "./dom.js";
import { parseWorkstationEnvelope, renderDiffReviewer, renderWorkstationEnvelope } from "./cards.js";

const VALID_LOG_KINDS = ["note", "decision", "problem", "idea", "summary"];
const STATUS_LABELS = ["Online", "Attention", "Idle", "Error"];

export function createPanels({ prefs, workspace, getSession, onRefreshAll, onBrokerChange, onError }) {
  let lastProbe = null;
  let workstationStatus = null; // Cached result of workstation status skill run

  // ---- Resources Monitor bar + Tuning Monitor checkboxes ----
  const monitorConfig = [
    { id: "messengers", label: "Messengers", items: [] },
    { id: "workbenches", label: "Workbenches", items: [] },
    { id: "agents", label: "Agents", items: [] },
  ];

  // Build static top-bar buttons once
  for (const group of monitorConfig) {
    const btn = $(group.id);
    const lamp = el("i", null, "led");
    lamp.id = group.id + "-lamp";
    btn.replaceChildren(lamp, group.label);
  }

  function buildMonitorData() {
    const s = getSession();
    const state = s?.state;
    const models = s?.models;
    const tasks = s?.tasks;
    const skills = s?.skills;

    // 1. Messengers
    const messengers = [
      {
        key: "messengers:SSE Stream",
        name: "UI Stream",
        state: s?.online ? 0 : s ? 1 : 2,
        meta: s?.online ? "Live" : s ? "Reconnecting" : "Offline",
      },
      {
        key: "messengers:Telegram",
        name: "Telegram",
        state: !state ? 2 : state.telegram_enabled ? 0 : 2,
        meta: !state ? "Offline" : state.telegram_enabled ? "Enabled" : "Disabled",
      },
    ];

    // 2. Workbenches
    const workbenches = [];
    if (state?.mounts?.length) {
      for (const wb of state.mounts) {
        const count = (skills?.installed || []).filter(sk => sk.workbench === wb).length;
        workbenches.push({
          key: "workbenches:" + wb,
          name: wb,
          state: s.online ? 0 : 2,
          meta: count ? count + (count === 1 ? " skill" : " skills") : "Mounted",
        });
      }
    } else {
      workbenches.push({
        key: "workbenches:Mounts",
        name: "No workbenches mounted",
        state: 2,
        meta: state ? "0 mounted" : "Offline",
      });
    }
    if (workstationStatus?.items?.length) {
      for (const item of workstationStatus.items) {
        const badges = (item.badges || []).map(b => String(b).toLowerCase());
        const bad = badges.some(b => /(error|missing_creds|auth|tls|network)/.test(b));
        const warn = badges.some(b => /(draft|pending|warn)/.test(b));
        workbenches.push({
          key: "workbenches:conn:" + (item.id || item.title),
          name: String(item.title || item.id || "Connector"),
          state: bad ? 3 : warn ? 1 : 0,
          meta: badges[0] || "ready",
        });
      }
    }

    // 3. Agents (EVI-agent host native CLIs + optional custom Core workers + active sorties)
    const agents = [];
    const ncli = s?.security?.agent?.native_cli;
    if (ncli && typeof ncli === "object") {
      if (ncli.config_error) {
        agents.push({
          key: "agents:native_cli",
          name: "Native CLIs",
          state: 3,
          meta: "Config error",
        });
      } else if (ncli.enabled && Array.isArray(ncli.profiles) && ncli.profiles.length) {
        for (const p of ncli.profiles) {
          const st = !s?.online ? 2 : p.runnable ? 0 : p.enabled ? 1 : 2;
          const meta = p.runnable
            ? (p.access === "edit" ? "Edit" : "Read-only")
            : p.enabled
              ? (!p.installed ? "Not installed" : "Target blocked")
              : "Disabled";
          agents.push({ key: "agents:native:" + p.name, name: p.name, state: st, meta });
        }
      } else {
        agents.push({
          key: "agents:native_cli",
          name: "Native CLIs",
          state: 2,
          meta: !s?.online ? "Offline" : "Disabled",
        });
      }
      const runningNative = Array.isArray(ncli.jobs)
        ? ncli.jobs.filter(j => j.state === "RUNNING").length
        : 0;
      if (runningNative) {
        agents.unshift({
          key: "agents:native_jobs",
          name: "Native CLI jobs",
          state: 0,
          meta: `${runningNative} running`,
        });
      }
    }
    if (models?.harnesses?.length) {
      for (const h of models.harnesses) {
        const st = !s?.online ? 2 : h.enabled && h.installed ? 0 : h.enabled ? 1 : 2;
        const meta = h.enabled ? (h.installed ? "Ready" : "Not installed") : "Disabled";
        agents.push({ key: "agents:worker:" + h.name, name: h.name, state: st, meta });
      }
    }
    if (!agents.length) {
      agents.push({
        key: "agents:workers",
        name: "Isolated workers",
        state: 2,
        meta: !s?.online ? "Offline" : models ? "None configured" : "Loading…",
      });
    }
    if (tasks?.workers?.length) {
      const running = tasks.workers.filter(w => ["RUNNING", "VERIFYING", "QUEUED"].includes(w.state)).length;
      const blocked = tasks.workers.filter(w => String(w.state).startsWith("BLOCKED")).length;
      if (running || blocked) {
        agents.unshift({
          key: "agents:Active Sorties",
          name: "Active sorties",
          state: blocked ? 1 : 0,
          meta: `${running} run · ${blocked} wait`,
        });
      }
    }

    monitorConfig[0].items = messengers;
    monitorConfig[1].items = workbenches;
    monitorConfig[2].items = agents;
  }

  function renderMonitor() {
    buildMonitorData();
    const groupsHost = $("monitor-groups");
    groupsHost.replaceChildren();
    const hiddenSet = new Set(prefs.prefs.hiddenServices);

    for (const group of monitorConfig) {
      const list = $(group.id + "-list");
      list.replaceChildren(el("h2", group.label));

      const optGroup = el("div");
      const allRow = el("label", group.label);
      const allBox = el("input");
      allBox.type = "checkbox";
      allRow.append(allBox);
      optGroup.append(allRow);

      const visibleStates = [];
      const boxes = [];

      for (const item of group.items) {
        const checked = !hiddenSet.has(item.key);
        const optRow = el("label", item.name);
        const box = el("input");
        box.type = "checkbox";
        box.checked = checked;
        box.dataset.serviceKey = item.key;
        optRow.append(box);
        optGroup.append(optRow);
        boxes.push(box);

        if (checked) {
          visibleStates.push(item.state);
          const row = el("div", null, "service");
          const lamp = el("i", null, "led");
          setLamp(lamp, item.state, STATUS_LABELS[item.state] || "Idle");
          row.append(lamp, el("span", item.name), el("span", item.meta, "svc-meta"));
          list.append(row);
        }
      }

      allBox.checked = boxes.length > 0 && boxes.every(b => b.checked);
      allBox.indeterminate = boxes.some(b => b.checked) && !allBox.checked;
      allBox.onchange = () => {
        for (const b of boxes) b.checked = allBox.checked;
        persistMonitorVisibility();
      };
      for (const b of boxes) b.onchange = persistMonitorVisibility;
      groupsHost.append(optGroup);

      // Optional workstation connector probe button in Workbenches popover
      const s = getSession();
      if (group.id === "workbenches" && s?.online) {
        const wsSkill = (s.skills?.installed || []).find(sk => sk.name === "workstation");
        const foot = el("footer");
        if (wsSkill) {
          const checkBtn = el("button", "Check connectors", "action");
          checkBtn.type = "button";
          checkBtn.onclick = async () => {
            checkBtn.disabled = true;
            checkBtn.textContent = "Checking…";
            try {
              const res = await s.api("skills/run", {
                workbench: wsSkill.workbench,
                skill: wsSkill.name,
                args: ["status"],
              });
              workstationStatus = res.json?.schema === "evi.workstation.v1" ? res.json : parseWorkstationEnvelope(res.output);
              renderMonitor();
              notice(res.ok ? "Connector status refreshed." : "Workstation status returned exit " + res.exit_code);
            } catch (err) {
              onError(s, err);
            } finally {
              checkBtn.disabled = false;
              checkBtn.textContent = "Check connectors";
            }
          };
          foot.append(checkBtn);
        }
        const openDrawerBtn = el("button", "Open panel", "action");
        openDrawerBtn.type = "button";
        openDrawerBtn.onclick = () => {
          list.hidePopover();
          workspace.openDrawer("Workbenches");
        };
        foot.append(openDrawerBtn);
        list.append(foot);
      } else if (group.id === "agents" && s?.online) {
        const foot = el("footer");
        const openSortie = el("button", "Open Sortie panel", "action");
        openSortie.type = "button";
        openSortie.onclick = () => {
          list.hidePopover();
          workspace.openDrawer("Sortie");
        };
        foot.append(openSortie);
        list.append(foot);
      }

      const btn = $(group.id);
      const lamp = $(group.id + "-lamp");
      btn.hidden = visibleStates.length === 0;
      const groupState = visibleStates.includes(3)
        ? 3
        : visibleStates.includes(1)
          ? 1
          : visibleStates.includes(0)
            ? 0
            : 2;
      setLamp(lamp, groupState, STATUS_LABELS[groupState] || "Idle");
      const onlineCount = visibleStates.filter(v => v === 0).length;
      btn.title = `Resources Monitor · ${group.label} · ${onlineCount} of ${visibleStates.length} online`;
    }

    document.body.classList.toggle("no-monitor", !document.querySelector(".monitor button:not([hidden])"));
  }

  function persistMonitorVisibility() {
    const hidden = [];
    for (const box of $("monitor-groups").querySelectorAll("input[data-service-key]")) {
      if (!box.checked) hidden.push(box.dataset.serviceKey);
    }
    prefs.setHiddenServices(hidden);
    renderMonitor();
  }

  $("reset-monitor").onclick = () => {
    prefs.setHiddenServices([]);
    renderMonitor();
  };

  // ---- Model Monitor popover ----
  function renderModels() {
    const s = getSession();
    const state = s?.state;
    const roster = s?.models;
    const details = $("model-details");
    const select = $("choose-model");
    const refreshBtn = $("refresh-models");
    const rotateBtn = $("rotate-epoch");
    const reflectSel = $("auto-reflect");
    const switchRow = $("model-switch-row");

    details.replaceChildren();
    select.replaceChildren();
    $("model-status").textContent = "";

    if (!state) {
      details.append(el("dt", "Status"), el("dd", "No node linked"));
      select.add(new Option("Not linked", ""));
      select.disabled = true;
      refreshBtn.disabled = true;
      rotateBtn.disabled = true;
      if (reflectSel) reflectSel.disabled = true;
      switchRow.hidden = true;
      return;
    }

    const active = roster?.active;
    const kv = Number.isFinite(state.kv_hit_pct)
      ? formatPct(state.kv_hit_pct) + "%" + (Number.isFinite(state.cached_tokens) ? ` (${state.cached_tokens.toLocaleString("en-US")} tok)` : "")
      : "Not reported";
    const memState = state.hard_oom_active
      ? "Hard limit reached"
      : state.soft_rotate_due
        ? "Rotation due"
        : "Normal";
    const rows = [
      ["Provider", active?.provider || state.provider],
      ["Epoch", String(state.epoch_id)],
      ["Context", formatPct(state.ctx_pct) + "%"],
      ["KV cache", kv],
      ["Memory", memState],
    ];
    if (Number.isFinite(state.reasoning_tokens)) {
      rows.push(["Reasoning", state.reasoning_tokens.toLocaleString("en-US") + " tok"]);
    }
    if (active?.context_window_tokens) rows.push(["Window", active.context_window_tokens.toLocaleString("en-US") + " tok"]);
    if (active?.max_output_tokens) rows.push(["Max output", active.max_output_tokens.toLocaleString("en-US") + " tok"]);
    if (active?.base_url) rows.push(["Gateway", active.base_url]);

    for (const [k, v] of rows) details.append(el("dt", k), el("dd", v));

    const list = roster?.models?.length ? roster.models : [{ id: state.model, label: state.model }];
    for (const m of list) {
      select.add(new Option(m.label || m.id, m.id));
    }
    select.value = state.model;
    const switchable = Boolean(s.online && active?.switchable !== false);
    select.disabled = !switchable;
    refreshBtn.disabled = !s.online;
    rotateBtn.disabled = !s.online;
    if (reflectSel) {
      const curRef = Number(state.auto_reflect_every_epochs ?? 3);
      if (!Array.from(reflectSel.options).some(o => Number(o.value) === curRef)) {
        reflectSel.add(new Option(`Every ${curRef} epochs`, String(curRef)));
      }
      reflectSel.value = String(curRef);
      reflectSel.disabled = !s.online;
    }
    switchRow.hidden = true;

    if (roster?.catalog_error) {
      $("model-status").className = "status-note warn";
      $("model-status").textContent = "Model catalog note: " + roster.catalog_error;
    } else if (active && !active.switchable) {
      $("model-status").className = "status-note";
      $("model-status").textContent = "ChatGPT plan models are switched via CLI (`evi chatgpt login --model SLUG`).";
    }
  }

  $("choose-model").onchange = () => {
    const s = getSession();
    const chosen = $("choose-model").value;
    $("model-switch-row").hidden = !s?.online || !chosen || chosen === s.state?.model;
  };

  if ($("auto-reflect")) {
    $("auto-reflect").onchange = async () => {
      const s = getSession();
      if (!s?.online) return;
      const sel = $("auto-reflect");
      const n = Number(sel.value);
      sel.disabled = true;
      try {
        await s.api("security", { auto_reflect_every_epochs: n });
        if (s.state) s.state.auto_reflect_every_epochs = n;
        notice(n === 0 ? "Auto-reflection disabled." : `Auto-reflection set to every ${n} epoch(s).`);
      } catch (err) {
        onError(s, err);
        renderModels();
      } finally {
        sel.disabled = !s.online;
      }
    };
  }

  $("refresh-models").onclick = async () => {
    const s = getSession();
    if (!s?.online) return;
    $("refresh-models").disabled = true;
    try {
      s.models = await s.api("models?refresh=1");
      renderModels();
      renderMonitor();
      notice("Model catalog refreshed.");
    } catch (err) {
      onError(s, err);
    } finally {
      $("refresh-models").disabled = !s.online;
    }
  };

  $("apply-model").onclick = async () => {
    const s = getSession();
    const target = $("choose-model").value;
    if (!s?.online || !target) return;
    $("apply-model").disabled = true;
    $("model-status").className = "status-note";
    $("model-status").textContent = "Queueing model switch & epoch rotation…";
    try {
      const res = await s.api("models/select", { model: target, confirm: true });
      $("model-switch-row").hidden = true;
      $("model-status").className = "status-note ok";
      $("model-status").textContent = `Queued switch to ${res.model} (event #${res.event_id}).`;
      notice("Model switch queued: " + res.model);
    } catch (err) {
      $("model-status").className = "status-note err";
      $("model-status").textContent = err.message;
      onError(s, err);
    } finally {
      $("apply-model").disabled = false;
    }
  };

  let gwProbeGen = 0;
  function invalidateGwProbe() {
    gwProbeGen += 1;
    lastProbe = null;
    $("gw-model-row").hidden = true;
    $("gw-apply-row").hidden = true;
  }
  $("gw-provider").onchange = invalidateGwProbe;
  $("gw-url").oninput = invalidateGwProbe;
  $("gw-key").oninput = invalidateGwProbe;

  $("gw-probe").onclick = async () => {
    const s = getSession();
    if (!s?.online) return;
    const gen = ++gwProbeGen;
    const provider = $("gw-provider").value;
    const baseUrl = $("gw-url").value.trim();
    const apiKey = $("gw-key").value.trim();
    $("gw-probe").disabled = true;
    $("gw-status").className = "status-note";
    $("gw-status").textContent = "Probing gateway…";
    $("gw-model-row").hidden = true;
    $("gw-apply-row").hidden = true;
    lastProbe = null;
    try {
      const payload = { provider };
      if (baseUrl) payload.base_url = baseUrl;
      if (apiKey) payload.api_key = apiKey;
      const res = await s.api("models/probe", payload);
      if (gen !== gwProbeGen || s !== getSession()) return;
      if (!res.ok) {
        $("gw-status").className = "status-note err";
        $("gw-status").textContent = "Probe failed: " + (res.error || "unreachable");
        return;
      }
      lastProbe = { session: s, protocol: res.protocol, base_url: res.base_url, api_key: apiKey };
      if (typeof res.base_url === "string" && res.base_url.trim()) {
        $("gw-url").value = res.base_url.trim();
      }
      const sel = $("gw-model");
      sel.replaceChildren();
      for (const m of res.models || []) sel.add(new Option(m.label || m.id, m.id));
      $("gw-status").className = "status-note ok";
      $("gw-status").textContent = `Detected ${res.protocol} · ${(res.models || []).length} models.`;
      if (sel.options.length) {
        $("gw-model-row").hidden = false;
        $("gw-apply-row").hidden = false;
      }
    } catch (err) {
      if (gen !== gwProbeGen || s !== getSession()) return;
      $("gw-status").className = "status-note err";
      $("gw-status").textContent = err.message;
    } finally {
      if (gen === gwProbeGen) $("gw-probe").disabled = false;
    }
  };

  $("gw-apply").onclick = async () => {
    const s = getSession();
    if (!s?.online || !lastProbe || lastProbe.session !== s) return;
    const model = $("gw-model").value;
    if (!model) return;
    $("gw-apply").disabled = true;
    try {
      const payload = {
        provider: lastProbe.protocol,
        base_url: lastProbe.base_url,
        model,
        confirm: true,
      };
      if (lastProbe.api_key) payload.api_key = lastProbe.api_key;
      const res = await s.api("models/select", payload);
      $("gw-key").value = "";
      invalidateGwProbe();
      $("gw-status").className = "status-note ok";
      $("gw-status").textContent = `Queued gateway switch to ${res.provider} / ${res.model}.`;
      notice("Gateway switch queued: " + res.model);
    } catch (err) {
      $("gw-status").className = "status-note err";
      $("gw-status").textContent = err.message;
      onError(s, err);
    } finally {
      $("gw-apply").disabled = false;
    }
  };

  async function triggerRotate(note = "") {
    const s = getSession();
    if (!s?.online) return;
    $("rotate-epoch").disabled = true;
    try {
      const res = await s.api("rotate", { note });
      $("rotate-note").value = "";
      notice(`Epoch rotation queued (event #${res.event_id}).`);
    } catch (err) {
      onError(s, err);
    } finally {
      $("rotate-epoch").disabled = !s.online;
    }
  }

  $("rotate-epoch").onclick = () => triggerRotate($("rotate-note").value.trim());
  $("quick-rotate").onclick = () => triggerRotate("Operator triggered rotation from Active Space");
  $("rotate-tools").onclick = async () => {
    const s = getSession();
    if (!s?.online || s.rotatingTools) return;
    s.rotatingTools = true;
    $("rotate-tools").disabled = true;
    try {
      await triggerRotate("Refresh the changed tool list");
    } finally {
      s.rotatingTools = false;
      if (getSession() === s) $("rotate-tools").disabled = !s.online || Boolean(s.turn);
    }
  };

  // ---- Sortie drawer + Stage worker controller ----
  function openWorkerTab(worker) {
    workspace.openDocument("worker:" + worker.pid, "Sortie · " + worker.pid, host => {
      host.append(el("h3", "Sortie · " + worker.pid));
      const st = String(worker.state || "UNKNOWN");
      const pillCls = st.startsWith("BLOCKED")
        ? "pill warn"
        : ["RUNNING", "VERIFYING", "QUEUED"].includes(st)
          ? "pill accent"
          : st === "DONE" || st === "COMPLETED"
            ? "pill ok"
            : "pill";
      const meta = el("div", null, "reader-meta");
      meta.append(
        el("span", st, pillCls),
        el("span", worker.workbench || "—", "pill"),
        el("span", worker.harness || "—", "pill")
      );
      if (worker.started_at) meta.append(el("span", "Started " + worker.started_at));
      if (worker.heartbeat_at) meta.append(el("span", "Heartbeat " + worker.heartbeat_at));
      host.append(meta);

      const logBtn = el("button", "Open live terminal log", "action");
      logBtn.type = "button";
      logBtn.onclick = () => {
        workspace.openSurface(
          "sortie-term:" + worker.pid,
          "Log · " + worker.pid,
          { kind: "terminal", mode: "sortie", pid: worker.pid },
          { tooltip: `Live log for worker ${worker.pid}`, sessionOwned: true }
        );
      };
      host.append(logBtn);

      if (worker.blocked_reason) {
        const banner = el("div", null, "boundary-banner");
        banner.append(el("strong", "Blocked reason"), el("p", worker.blocked_reason));
        host.append(banner);
      }

      const activeStates = new Set(["RUNNING", "VERIFYING", "QUEUED", "BLOCKED_APPROVAL", "BLOCKED_QUESTION"]);
      if (activeStates.has(st) || st.startsWith("BLOCKED")) {
        const box = el("div", null, "worker-controls");
        const statusMsg = el("p", "", "status-note");

        const sendAction = async (action, answer = "") => {
          const s = getSession();
          if (!s?.online) return;
          statusMsg.className = "status-note";
          statusMsg.textContent = "Queueing " + action + "…";
          try {
            const res = await s.api("workers/" + encodeURIComponent(worker.pid) + "/action", { action, answer });
            statusMsg.className = "status-note ok";
            statusMsg.textContent = `Queued ${action} (event #${res.event_id}).`;
            notice(`Worker ${worker.pid}: ${action} queued.`);
            onRefreshAll();
          } catch (err) {
            statusMsg.className = "status-note err";
            statusMsg.textContent = err.message;
            onError(s, err);
          }
        };

        const row = el("div", null, "inline-actions");
        if (st === "BLOCKED_APPROVAL") {
          const approve = el("button", "Approve worker", "action ok");
          approve.type = "button";
          approve.onclick = () => sendAction("approve");
          row.append(approve);
        }

        const killConfirm = el("div", null, "confirm-box");
        killConfirm.hidden = true;
        killConfirm.append(el("p", `Terminate worker ${worker.pid}?`));
        const kcActions = el("div", null, "confirm-actions");
        const kcNo = el("button", "Cancel", "action");
        kcNo.type = "button";
        kcNo.onclick = () => { killConfirm.hidden = true; };
        const kcYes = el("button", "Confirm Kill", "action danger");
        kcYes.type = "button";
        kcYes.onclick = () => {
          killConfirm.hidden = true;
          sendAction("kill");
        };
        kcActions.append(kcNo, kcYes);
        killConfirm.append(kcActions);

        const kill = el("button", "Kill worker", "action danger");
        kill.type = "button";
        kill.onclick = () => { killConfirm.hidden = false; };
        row.append(kill);
        box.append(row, killConfirm);

        if (st === "BLOCKED_QUESTION") {
          const ansInput = el("textarea");
          ansInput.placeholder = "Answer or guidance to resume worker…";
          ansInput.maxLength = 4000;
          const resume = el("button", "Resume with answer", "action accent");
          resume.type = "button";
          resume.onclick = () => {
            const answer = ansInput.value.trim();
            if (!answer) {
              ansInput.focus();
              statusMsg.className = "status-note warn";
              statusMsg.textContent = "Enter an answer to resume this worker.";
              return;
            }
            sendAction("resume", answer);
          };
          box.append(ansInput, resume);
        }
        box.append(statusMsg);
        host.append(box);
      }

      host.append(el("p", "Latest output preview (up to 500 chars from UI API v1):", "caption"));
      host.append(el("pre", worker.result_preview || "No output yet."));
    });
  }

  function renderSortieDrawer() {
    const host = $("sortie-list");
    const s = getSession();
    host.replaceChildren();
    if (!s?.state) return host.append(caption("Link a node to view sorties."));
    const workers = s.tasks?.workers || [];
    if (!workers.length) return host.append(caption("No recent workers."));
    for (const w of workers) {
      const note = [w.state, w.workbench, w.harness].filter(Boolean).join(" · ");
      host.append(fileRowButton(w.pid, note, () => openWorkerTab(w), "ring"));
    }
  }

  // ---- Artefacts drawer (Pending Diffs + Staged Skills) ----
  async function openDiffTab(diffId) {
    const s = getSession();
    if (!s?.online) return;
    try {
      const diff = await s.api("diffs/" + encodeURIComponent(diffId));
      workspace.openDocument("diff:" + diff.id, diff.target || diff.id, host => {
        host.append(
          renderDiffReviewer(diff, {
            async onApprove(id) {
              await s.api("diffs/" + encodeURIComponent(id) + "/approve", {});
              notice("Approved and applied: " + diff.target);
              workspace.closeTab("diff:" + id);
              onRefreshAll();
            },
            async onReject(id) {
              await s.api("diffs/" + encodeURIComponent(id) + "/reject", {});
              notice("Rejected proposal: " + diff.target);
              workspace.closeTab("diff:" + id);
              onRefreshAll();
            },
            onRevise(item) {
              workspace.focusChat(`Please revise reflection proposal ${item.id} (${item.target}): `);
            },
          })
        );
      });
    } catch (err) {
      onError(s, err);
    }
  }

  async function openStagedSkillTab(wbId, slug) {
    const s = getSession();
    if (!s?.online) return;
    const ref = `${wbId}/${slug}`;
    try {
      let detail = await s.api(`skills/staged/${encodeURIComponent(wbId)}/${encodeURIComponent(slug)}`);
      workspace.openDocument("staged:" + ref, "Quarantine · " + ref, host => {
        const render = () => {
          host.replaceChildren();
          const audit = detail.audit || {};
          const caps = Array.isArray(audit.capabilities) ? audit.capabilities : [];
          const smokePassed = Boolean(detail.smoke_passed);

          host.append(el("h3", "Quarantined skill · " + ref));
          const meta = el("div", null, "reader-meta");
          meta.append(
            el("span", smokePassed ? "Smoke: Passed" : "Smoke: Untested", smokePassed ? "pill ok" : "pill warn"),
            el("span", detail.existing_installed ? "Updates existing skill" : "New skill", "pill")
          );
          host.append(meta);

          // Layer 1: AST Capability badges
          const capRow = el("div", null, "skill-cap-row");
          if (!caps.length) {
            capRow.append(el("span", "Offline stdlib-only", "pill ok"));
          } else {
            for (const c of caps) {
              capRow.append(el("span", "Capability: " + c, "pill warn"));
            }
          }
          host.append(capRow);

          // Layer 2: File & diff inspector tabs
          const files = detail.files || {};
          const fileKeys = Object.keys(files);
          const diffs = detail.diffs || {};
          const diffKeys = Object.keys(diffs);
          const views = [
            ...fileKeys.map(k => ({ id: "file:" + k, label: k, text: files[k] || "" })),
            ...diffKeys.map(k => ({ id: "diff:" + k, label: "Diff · " + k, text: diffs[k] || "" })),
          ];
          if (views.length) {
            let activeView = views[0].id;
            const tabRow = el("div", null, "wb-subtabs");
            const pre = el("pre", views[0].text);
            const paintTabs = () => {
              tabRow.replaceChildren();
              for (const v of views) {
                const btn = el("button", v.label, "wb-subtab");
                btn.type = "button";
                btn.setAttribute("aria-selected", String(v.id === activeView));
                btn.onclick = () => {
                  activeView = v.id;
                  pre.textContent = v.text;
                  paintTabs();
                };
                tabRow.append(btn);
              }
            };
            paintTabs();
            host.append(tabRow, pre);
          }

          // Smoke test output area
          const smokeBox = el("div");
          const statusNote = el("p", "", "status-note");

          // Layer 3: Anti-Blind-Approve footer (never autofocus Approve)
          const footer = el("div", null, "wb-card");
          footer.append(el("h4", "Review & promote"));

          const brokerRow = el("label", null, "ob-keep-toggle");
          const brokerBox = el("input");
          brokerBox.type = "checkbox";
          brokerBox.disabled = !smokePassed;
          brokerRow.append(
            brokerBox,
            el(
              "span",
              smokePassed
                ? "Grant broker access (network + .creds) on approve"
                : "Grant broker access (run offline smoke test first)"
            )
          );

          const btnRow = el("div", null, "inline-actions");
          const testBtn = el("button", "Run smoke test (bwrap)", "action");
          testBtn.type = "button";
          const rejectBtn = el("button", "Reject", "action danger");
          rejectBtn.type = "button";
          const approveBtn = el("button", "Approve (offline sandbox)", "action accent");
          approveBtn.type = "button";

          brokerBox.onchange = () => {
            approveBtn.textContent = brokerBox.checked
              ? "Approve & Grant Broker"
              : "Approve (offline sandbox)";
          };

          testBtn.onclick = async () => {
            const sess = getSession();
            if (!sess?.online) return;
            testBtn.disabled = true;
            testBtn.textContent = "Testing in bwrap…";
            statusNote.textContent = "";
            smokeBox.replaceChildren(caption("Running offline smoke.json test cases inside bubblewrap…"));
            try {
              const res = await sess.api(
                `skills/staged/${encodeURIComponent(wbId)}/${encodeURIComponent(slug)}/test`,
                {}
              );
              detail = await sess.api(`skills/staged/${encodeURIComponent(wbId)}/${encodeURIComponent(slug)}`);
              render();
              const targetNote = host.querySelector(".status-note");
              if (targetNote) {
                targetNote.className = "status-note " + (res.passed ? "ok" : "err");
                targetNote.textContent = res.passed
                  ? `Smoke tests passed (${(res.cases || []).length} case(s)). Ready to approve.`
                  : "Smoke tests failed. Inspect output below before approving.";
              }
              host.append(el("pre", JSON.stringify(res.cases || res, null, 2)));
            } catch (err) {
              testBtn.disabled = false;
              testBtn.textContent = "Run smoke test (bwrap)";
              statusNote.className = "status-note err";
              statusNote.textContent = err.message;
              smokeBox.replaceChildren();
            }
          };

          approveBtn.onclick = async () => {
            const sess = getSession();
            if (!sess?.online) return;
            approveBtn.disabled = rejectBtn.disabled = testBtn.disabled = true;
            try {
              const wantBroker = brokerBox.checked;
              await sess.api(
                `skills/staged/${encodeURIComponent(wbId)}/${encodeURIComponent(slug)}/approve`,
                wantBroker ? { broker: true, confirm_broker: true } : { broker: false }
              );
              notice(`Approved skill: ${ref}` + (wantBroker ? " (broker enabled)" : ""));
              workspace.closeTab("staged:" + ref);
              onRefreshAll();
            } catch (err) {
              approveBtn.disabled = rejectBtn.disabled = testBtn.disabled = false;
              statusNote.className = "status-note err";
              statusNote.textContent = err.message;
            }
          };

          rejectBtn.onclick = async () => {
            const sess = getSession();
            if (!sess?.online) return;
            approveBtn.disabled = rejectBtn.disabled = testBtn.disabled = true;
            try {
              await sess.api(
                `skills/staged/${encodeURIComponent(wbId)}/${encodeURIComponent(slug)}/reject`,
                {}
              );
              notice("Rejected staged skill: " + ref);
              workspace.closeTab("staged:" + ref);
              onRefreshAll();
            } catch (err) {
              approveBtn.disabled = rejectBtn.disabled = testBtn.disabled = false;
              statusNote.className = "status-note err";
              statusNote.textContent = err.message;
            }
          };

          btnRow.append(testBtn, rejectBtn, approveBtn);
          footer.append(brokerRow, btnRow, statusNote);
          host.append(smokeBox, footer);
        };
        render();
      });
    } catch (err) {
      onError(s, err);
    }
  }

  function renderArtefactsDrawer() {
    const host = $("artefacts-list");
    const s = getSession();
    host.replaceChildren();
    if (!s?.state) return host.append(caption("Link a node to view artefacts."));

    const diffs = s.diffs || [];
    const staged = s.skills?.staged || [];
    $("rail-artefacts").textContent = String(diffs.length + staged.length);

    host.append(el("div", "Pending diffs", "section-subhead"));
    if (!diffs.length) {
      host.append(caption("No pending reflection diffs."));
    } else {
      for (const d of diffs) {
        const sub = (d.stale ? "Stale · " : "") + (d.rationale || d.category || "Review");
        host.append(fileRowButton(d.target || d.id, sub, () => openDiffTab(d.id), "page"));
      }
    }

    if (staged.length) {
      host.append(el("div", "Staged skills (quarantine)", "section-subhead"));
      for (const sk of staged) {
        const note = [
          sk.workbench || "global",
          sk.smoke_passed ? "smoke ok" : "untested",
          sk.has_script ? "script" : "md-only",
        ]
          .filter(Boolean)
          .join(" · ");
        host.append(
          fileRowButton(sk.ref || sk.skill, note, () => {
            openStagedSkillTab(sk.workbench, sk.skill);
          })
        );
      }
    }
  }

  function renderPendingBrokersBox(parent, wbId, pendingBrokers, onUpdated) {
    if (!Array.isArray(pendingBrokers) || !pendingBrokers.length) return;
    const box = el("div", null, "wb-card");
    box.append(
      el("h4", "Pending broker permissions (network / .creds)"),
      el(
        "p",
        "New or newly mounted broker skills never receive network or credential access automatically. Review and approve explicitly:",
        "caption"
      )
    );
    const status = el("p", "", "status-note");
    for (const ref of pendingBrokers) {
      const slug = ref.includes("/") ? ref.split("/", 2)[1] : ref;
      const row = el("div", null, "wb-broker-row");
      row.append(el("code", ref));
      const btn = el("button", "Approve broker", "action");
      btn.type = "button";
      btn.onclick = async () => {
        const sess = getSession();
        if (!sess?.online) return;
        btn.disabled = true;
        try {
          const res = await sess.api(`workbenches/${encodeURIComponent(wbId)}/approve-brokers`, { skills: [slug] });
          if (getSession() !== sess) return;
          notice("Approved broker skill: " + ref);
          onBrokerChange(sess, res);
          onUpdated?.();
        } catch (err) {
          btn.disabled = false;
          status.className = "status-note err";
          status.textContent = err.message;
        }
      };
      row.append(btn);
      box.append(row);
    }
    if (pendingBrokers.length > 1) {
      const allBtn = el("button", `Approve all ${pendingBrokers.length} declared brokers`, "action accent");
      allBtn.type = "button";
      allBtn.onclick = async () => {
        const sess = getSession();
        if (!sess?.online) return;
        allBtn.disabled = true;
        try {
          const res = await sess.api(`workbenches/${encodeURIComponent(wbId)}/approve-brokers`, {});
          if (getSession() !== sess) return;
          notice(`Approved ${pendingBrokers.length} broker skills for ${wbId}`);
          onBrokerChange(sess, res);
          onUpdated?.();
        } catch (err) {
          allBtn.disabled = false;
          status.className = "status-note err";
          status.textContent = err.message;
        }
      };
      box.append(allBtn);
    }
    box.append(status);
    parent.append(box);
  }

  function renderCopyCmd(parent, commandText) {
    const row = el("div", null, "copy-cmd-row");
    row.append(el("code", commandText));
    const copyBtn = el("button", "Copy", "action");
    copyBtn.type = "button";
    copyBtn.onclick = async () => {
      try {
        await navigator.clipboard.writeText(commandText);
        notice("Copied command to clipboard.");
      } catch {
        notice("Select and copy the command manually.");
      }
    };
    row.append(copyBtn);
    parent.append(row);
  }

  // ---- Add Workbench Hub (Install Team Git / Create Local Toolbox / Mount Folder) ----
  function openAddWorkbenchTab() {
    workspace.openDocument("wb:add", "Add workbench", host => {
      let mode = "git";
      const render = () => {
        host.replaceChildren();
        host.append(
          el("h3", "Add workbench"),
          el(
            "p",
            "Install a team tool repository from Git, create a personal local toolbox, or mount an existing folder.",
            "caption"
          )
        );
        const tabs = el("div", null, "wb-subtabs");
        for (const [id, label] of [
          ["git", "Install from Git (Team)"],
          ["create", "Create local toolbox"],
          ["mount", "Mount existing folder"],
        ]) {
          const btn = el("button", label, "wb-subtab");
          btn.type = "button";
          btn.setAttribute("aria-selected", String(mode === id));
          btn.onclick = () => {
            mode = id;
            render();
          };
          tabs.append(btn);
        }
        host.append(tabs);

        const card = el("form", null, "wb-card");
        card.autocomplete = "off";
        const out = el("div");
        const status = el("p", "", "status-note");

        if (mode === "git") {
          card.append(
            el("h4", "Install team workbench from Git"),
            el(
              "p",
              "Clones using your local Git credentials (SSH/HTTPS/VPN), validates AST & offline bwrap tests, and mounts without silently granting broker permissions.",
              "caption"
            )
          );
          const urlIn = el("input");
          urlIn.type = "text";
          urlIn.required = true;
          urlIn.spellcheck = false;
          urlIn.placeholder = "git@git.corp.internal:team/evi-corp-tools.git or https://...";
          const slugIn = el("input");
          slugIn.type = "text";
          slugIn.maxLength = 48;
          slugIn.placeholder = "Optional folder slug (auto-detected from repo URL)";
          const submit = el("button", "Install & validate", "action accent");
          submit.type = "submit";
          card.append(el("label", "Git repository URL"), urlIn, el("label", "Folder name (optional)"), slugIn, submit, status);
          card.onsubmit = async e => {
            e.preventDefault();
            const sess = getSession();
            if (!sess?.online) return;
            submit.disabled = true;
            submit.textContent = "Cloning & validating…";
            status.textContent = "";
            out.replaceChildren();
            try {
              const res = await sess.api("workbenches/install", {
                git_url: urlIn.value.trim(),
                id: slugIn.value.trim(),
              });
              status.className = "status-note ok";
              status.textContent = `Installed and mounted "${res.id}" (${res.path}).`;
              onRefreshAll();
              if (res.check) {
                const ok = Boolean(res.check.ok);
                out.append(
                  el(
                    "p",
                    ok
                      ? `Validation passed (${(res.check.skills || []).length} skill(s) checked).`
                      : `Validation warnings/errors: ${(res.check.errors || []).join("; ")}`,
                    "status-note " + (ok ? "ok" : "warn")
                  )
                );
              }
              renderPendingBrokersBox(out, res.id, res.pending_brokers, () => openWorkbenchTab(res.id));
              const openBtn = el("button", `Open ${res.id}`, "action");
              openBtn.type = "button";
              openBtn.onclick = () => openWorkbenchTab(res.id);
              out.append(openBtn);
            } catch (err) {
              status.className = "status-note err";
              status.textContent = err.message;
            } finally {
              submit.disabled = false;
              submit.textContent = "Install & validate";
            }
          };
        } else if (mode === "create") {
          card.append(
            el("h4", "Create a new local toolbox"),
            el(
              "p",
              "Creates ~/evi-workbenches/<id> with workbench.toml and evi_tool.py Micro-SDK, ready for building and testing tools.",
              "caption"
            )
          );
          const idIn = el("input");
          idIn.type = "text";
          idIn.required = true;
          idIn.maxLength = 48;
          idIn.placeholder = "e.g. my-tools";
          const nameIn = el("input");
          nameIn.type = "text";
          nameIn.maxLength = 64;
          nameIn.placeholder = "Display name (e.g. My Work Tools)";
          const roleSel = el("select");
          roleSel.add(new Option("Toolbox (for reusable skills & connectors)", "toolbox"));
          roleSel.add(new Option("Project (code / docs repository)", "project"));
          const submit = el("button", "Create & mount", "action accent");
          submit.type = "submit";
          card.append(
            el("label", "Workbench ID"),
            idIn,
            el("label", "Display name (optional)"),
            nameIn,
            el("label", "Role"),
            roleSel,
            submit,
            status
          );
          card.onsubmit = async e => {
            e.preventDefault();
            const sess = getSession();
            if (!sess?.online) return;
            submit.disabled = true;
            submit.textContent = "Creating…";
            status.textContent = "";
            try {
              const res = await sess.api("workbenches/create", {
                id: idIn.value.trim(),
                name: nameIn.value.trim(),
                role: roleSel.value,
                with_sdk: true,
              });
              notice(`Created and mounted workbench: ${res.id}`);
              onRefreshAll();
              openWorkbenchTab(res.id);
            } catch (err) {
              status.className = "status-note err";
              status.textContent = err.message;
              submit.disabled = false;
              submit.textContent = "Create & mount";
            }
          };
        } else {
          card.append(
            el("h4", "Mount existing local folder"),
            el("p", "Mount a local directory containing workbench.toml into this node.", "caption")
          );
          const pathIn = el("input");
          pathIn.type = "text";
          pathIn.required = true;
          pathIn.spellcheck = false;
          pathIn.placeholder = "~/work/corp-tools";
          const submit = el("button", "Mount workbench", "action accent");
          submit.type = "submit";
          card.append(el("label", "Local directory path"), pathIn, submit, status);
          card.onsubmit = async e => {
            e.preventDefault();
            const sess = getSession();
            if (!sess?.online) return;
            submit.disabled = true;
            submit.textContent = "Mounting…";
            status.textContent = "";
            out.replaceChildren();
            try {
              const res = await sess.api("workbenches/mount", { path: pathIn.value.trim() });
              status.className = "status-note ok";
              status.textContent = `Mounted "${res.id}" (${res.path}).`;
              onRefreshAll();
              renderPendingBrokersBox(out, res.id, res.pending_brokers, () => openWorkbenchTab(res.id));
              const openBtn = el("button", `Open ${res.id}`, "action");
              openBtn.type = "button";
              openBtn.onclick = () => openWorkbenchTab(res.id);
              out.append(openBtn);
            } catch (err) {
              status.className = "status-note err";
              status.textContent = err.message;
            } finally {
              submit.disabled = false;
              submit.textContent = "Mount workbench";
            }
          };
        }
        host.append(card, out);
      };
      render();
    });
  }

  // ---- Workbenches Hub (Run tool / Create tool / Team sync & Share) ----
  function openWorkbenchTab(wbName, initialSection = "run") {
    workspace.openDocument("wb:" + wbName, "Workbench · " + wbName, host => {
      let section = initialSection;

      const render = () => {
        const s = getSession();
        const wbInfo = (s?.workbenches || []).find(w => w.id === wbName) || null;
        const wbSkills = (s?.skills?.installed || []).filter(sk => sk.workbench === wbName);

        host.replaceChildren();
        host.append(el("h3", "Workbench · " + (wbInfo?.name || wbName)));

        const meta = el("div", null, "reader-meta");
        meta.append(
          el("span", wbInfo?.role || "workbench", "pill"),
          el("span", `${wbSkills.length} ${wbSkills.length === 1 ? "tool" : "tools"}`, "pill")
        );
        if (wbInfo?.is_git) {
          meta.append(
            el(
              "span",
              `Git · ${wbInfo.git_branch || "HEAD"}${wbInfo.git_dirty ? " (dirty)" : ""}`,
              wbInfo.git_dirty ? "pill warn" : "pill ok"
            )
          );
        }
        if (wbInfo?.pending_brokers?.length) {
          meta.append(el("span", `${wbInfo.pending_brokers.length} broker approval(s) pending`, "pill warn"));
        }
        host.append(meta);

        const tabs = el("div", null, "wb-subtabs");
        for (const [id, label] of [
          ["run", "Run tool"],
          ["create", "Create tool"],
          ["team", "Team sync & Share"],
        ]) {
          const btn = el("button", label, "wb-subtab");
          btn.type = "button";
          btn.setAttribute("aria-selected", String(section === id));
          btn.onclick = () => {
            section = id;
            render();
          };
          tabs.append(btn);
        }
        host.append(tabs);

        if (section === "run") {
          host.append(
            el("p", "Run installed deterministic workbench tools directly (~0 LLM tokens, scrubbed output).", "caption")
          );
          if (!wbSkills.length) {
            const emptyCard = el("div", null, "wb-card");
            emptyCard.append(caption("No installed tools in this workbench yet."));
            const goCreate = el("button", "Create your first tool", "action accent");
            goCreate.type = "button";
            goCreate.onclick = () => {
              section = "create";
              render();
            };
            emptyCard.append(goCreate);
            host.append(emptyCard);
            return;
          }

          const form = el("form", null, "skill-runner");
          const skillSel = el("select");
          for (const sk of wbSkills) {
            skillSel.add(new Option(sk.name + (sk.broker ? " · broker" : " · sandbox"), sk.name));
          }
          const mounts = s?.state?.mounts || [];
          const targetSel = el("select");
          targetSel.add(new Option(`(same: ${wbName})`, ""));
          for (const m of mounts) {
            if (m !== wbName) targetSel.add(new Option(m, m));
          }
          const argsInput = el("input");
          argsInput.type = "text";
          argsInput.placeholder = 'Optional args (e.g. status or search "query")';
          const runBtn = el("button", "Run tool", "action accent");
          runBtn.type = "submit";
          const outWrap = el("div");

          form.append(
            el("label", "Tool"),
            skillSel,
            ...(mounts.length > 1 ? [el("label", "Target workbench (optional)"), targetSel] : []),
            el("label", "Arguments"),
            argsInput,
            runBtn
          );

          form.onsubmit = async e => {
            e.preventDefault();
            const sess = getSession();
            if (!sess?.online) return;
            const skill = skillSel.value;
            const rawArgs = argsInput.value.trim();
            const args = rawArgs
              ? (rawArgs.match(/"[^"]*"|'[^']*'|\S+/g) || []).map(a => a.replace(/^['"]|['"]$/g, ""))
              : [];
            const reqBody = { workbench: wbName, skill, args };
            if (targetSel.value) reqBody.target_workbench = targetSel.value;
            runBtn.disabled = true;
            runBtn.textContent = "Running…";
            outWrap.replaceChildren(caption("Executing " + wbName + "/" + skill + "…"));
            try {
              const res = await sess.api("skills/run", reqBody);
              outWrap.replaceChildren();
              const resMeta = el("div", null, "reader-meta");
              resMeta.append(
                el(
                  "span",
                  res.signal ? "Signal (exit " + res.exit_code + ")" : res.ok ? "Exit 0" : "Exit " + res.exit_code,
                  res.signal ? "pill warn" : res.ok ? "pill ok" : "pill err"
                ),
                el("span", res.broker ? "Brokered" : "Sandboxed", "pill"),
                el("span", (res.duration_ms ?? 0) + " ms", "pill")
              );
              outWrap.append(resMeta);
              if (res.diagnostic) outWrap.append(el("p", res.diagnostic, "status-note warn"));
              if (Array.isArray(res.artifacts) && res.artifacts.length) {
                const artRow = el("div", null, "inline-actions");
                for (const art of res.artifacts) {
                  const openBtn = el("button", `Open ${art.name}`, "action accent");
                  openBtn.type = "button";
                  openBtn.onclick = () => {
                    workspace.openArtifact?.(art, () => getSession());
                  };
                  const dl = el("button", `Download (${art.size} B)`, "action");
                  dl.type = "button";
                  dl.onclick = async () => {
                    try {
                      const { blob } = await sess.apiBlob("artifacts/" + encodeURIComponent(art.id));
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement("a");
                      a.href = url;
                      a.download = art.name || art.id;
                      a.click();
                      setTimeout(() => URL.revokeObjectURL(url), 1000);
                    } catch (err) {
                      notice("Download failed: " + err.message);
                    }
                  };
                  artRow.append(openBtn, dl);
                }
                outWrap.append(artRow);
              }
              const env = res.json?.schema === "evi.workstation.v1" ? res.json : parseWorkstationEnvelope(res.output);
              if (env) {
                if (skill === "workstation" && args[0] === "status") {
                  workstationStatus = env;
                  renderMonitor();
                }
                outWrap.append(renderWorkstationEnvelope(env));
              } else {
                outWrap.append(el("pre", res.output || "(no output)"));
              }
            } catch (err) {
              outWrap.replaceChildren(el("p", err.message, "status-note err"));
              onError(sess, err);
            } finally {
              runBtn.disabled = false;
              runBtn.textContent = "Run tool";
            }
          };
          host.append(form, outWrap);
          return;
        }

        if (section === "create") {
          // Card 1: Generate with EVI into Quarantine
          const genCard = el("form", null, "wb-card");
          genCard.autocomplete = "off";
          genCard.append(
            el("h4", "Generate tool with EVI (quarantine)"),
            el(
              "p",
              "EVI writes a Python stdlib-only tool + smoke.json strictly into quarantine. You inspect, test in bwrap, and approve in Artefacts.",
              "caption"
            )
          );
          const slugIn = el("input");
          slugIn.type = "text";
          slugIn.required = true;
          slugIn.maxLength = 48;
          slugIn.placeholder = "e.g. parse-csv-report";
          const goalIn = el("textarea");
          goalIn.required = true;
          goalIn.maxLength = 4000;
          goalIn.placeholder = "Describe what the tool should take as input and produce as output…";
          const genBtn = el("button", "Generate into quarantine", "action accent");
          genBtn.type = "submit";
          const genStatus = el("p", "", "status-note");
          genCard.append(el("label", "Tool slug"), slugIn, el("label", "Goal"), goalIn, genBtn, genStatus);

          genCard.onsubmit = async e => {
            e.preventDefault();
            const sess = getSession();
            if (!sess?.online) return;
            genBtn.disabled = true;
            genBtn.textContent = "Generating…";
            genStatus.textContent = "";
            try {
              const cleanSlug = slugIn.value.trim();
              await sess.api("skills/distill", {
                workbench: wbName,
                name: cleanSlug,
                goal: goalIn.value.trim(),
              });
              notice(`Staged ${wbName}/${cleanSlug} in quarantine.`);
              onRefreshAll();
              openStagedSkillTab(wbName, cleanSlug);
            } catch (err) {
              genStatus.className = "status-note err";
              genStatus.textContent = err.message;
            } finally {
              genBtn.disabled = false;
              genBtn.textContent = "Generate into quarantine";
            }
          };

          // Card 2: Deterministic blank scaffold
          const scCard = el("form", null, "wb-card");
          scCard.autocomplete = "off";
          scCard.append(
            el("h4", "Create blank tool scaffold"),
            el("p", "Creates SKILL.md, skill.toml, scripts/run.py, and smoke.json directly in this workbench.", "caption")
          );
          const scSlug = el("input");
          scSlug.type = "text";
          scSlug.required = true;
          scSlug.maxLength = 48;
          scSlug.placeholder = "e.g. weekly-summary";
          const scKind = el("select");
          for (const k of ["tool", "connector", "document", "transform", "generate"]) {
            scKind.add(new Option(k, k));
          }
          const scTitle = el("input");
          scTitle.type = "text";
          scTitle.maxLength = 80;
          scTitle.placeholder = "Human-readable title (optional)";
          const scBtn = el("button", "Create scaffold", "action");
          scBtn.type = "submit";
          const scStatus = el("p", "", "status-note");
          scCard.append(
            el("label", "Tool slug"),
            scSlug,
            el("label", "Kind"),
            scKind,
            el("label", "Title (optional)"),
            scTitle,
            scBtn,
            scStatus
          );

          scCard.onsubmit = async e => {
            e.preventDefault();
            const sess = getSession();
            if (!sess?.online) return;
            scBtn.disabled = true;
            scStatus.textContent = "";
            try {
              const res = await sess.api(`workbenches/${encodeURIComponent(wbName)}/skills/scaffold`, {
                slug: scSlug.value.trim(),
                kind: scKind.value,
                title: scTitle.value.trim(),
              });
              scStatus.className = "status-note ok";
              scStatus.textContent = `Created ${res.path || res.skill}`;
              onRefreshAll();
            } catch (err) {
              scStatus.className = "status-note err";
              scStatus.textContent = err.message;
            } finally {
              scBtn.disabled = false;
            }
          };

          host.append(genCard, scCard);
          return;
        }

        // Section: Team sync & Share
        const syncCard = el("div", null, "wb-card");
        syncCard.append(el("h4", "Sync & health validation"));
        if (wbInfo?.git_remote) {
          syncCard.append(el("p", `Remote: ${wbInfo.git_remote}`, "caption"));
        }
        const syncBtns = el("div", null, "inline-actions");
        const syncOut = el("div");
        const syncStatus = el("p", "", "status-note");

        if (wbInfo?.is_git) {
          const syncBtn = el("button", "Sync from Git (pull & check)", "action accent");
          syncBtn.type = "button";
          const syncRevision = async (revision = "") => {
            const sess = getSession();
            if (!sess?.online) return;
            syncBtn.disabled = true;
            syncBtn.textContent = "Syncing…";
            syncStatus.textContent = "";
            syncOut.replaceChildren();
            try {
              const res = await sess.api(`workbenches/${encodeURIComponent(wbName)}/sync`,
                revision ? { confirmed_revision: revision } : {});
              if (res.confirmation_required) {
                syncStatus.className = "status-note warn";
                syncStatus.textContent = res.message || "Review trusted cartridge update.";
                syncOut.append(el("pre", `${res.from_rev} → ${res.to_rev}\n${res.diff_stat || ""}`));
                const approve = el("button", "Apply this reviewed revision", "action accent");
                approve.type = "button";
                approve.onclick = () => syncRevision(res.to_rev);
                syncOut.append(approve);
                return;
              }
              syncStatus.className = "status-note " + (res.check?.ok ? "ok" : "warn");
              syncStatus.textContent = res.updated
                ? `Updated ${res.from_rev} → ${res.to_rev}.`
                : `Already up to date (${res.to_rev || "HEAD"}).`;
              if (res.diff_stat) syncOut.append(el("pre", res.diff_stat));
              if (res.check?.errors?.length) {
                syncOut.append(el("pre", "Check issues:\n" + res.check.errors.join("\n")));
              }
              renderPendingBrokersBox(syncOut, wbName, res.pending_brokers, render);
              onRefreshAll();
            } catch (err) {
              syncStatus.className = "status-note err";
              syncStatus.textContent = err.message;
            } finally {
              syncBtn.disabled = false;
              syncBtn.textContent = "Sync from Git (pull & check)";
            }
          };
          syncBtn.onclick = () => syncRevision();
          syncBtns.append(syncBtn);
        }

        const checkBtn = el("button", "Run health check (AST + bwrap)", "action");
        checkBtn.type = "button";
        checkBtn.onclick = async () => {
          const sess = getSession();
          if (!sess?.online) return;
          checkBtn.disabled = true;
          checkBtn.textContent = "Checking…";
          syncStatus.textContent = "";
          syncOut.replaceChildren();
          try {
            const res = await sess.api(`workbenches/${encodeURIComponent(wbName)}/check`, {});
            syncStatus.className = "status-note " + (res.ok ? "ok" : "err");
            syncStatus.textContent = res.ok
              ? `All ${(res.skills || []).length} tool(s) passed validation.`
              : `${(res.errors || []).length} validation issue(s) found.`;
            if (res.errors?.length || res.warnings?.length) {
              syncOut.append(el("pre", [...(res.errors || []), ...(res.warnings || [])].join("\n")));
            }
          } catch (err) {
            syncStatus.className = "status-note err";
            syncStatus.textContent = err.message;
          } finally {
            checkBtn.disabled = false;
            checkBtn.textContent = "Run health check (AST + bwrap)";
          }
        };
        syncBtns.append(checkBtn);
        syncCard.append(syncBtns, syncStatus, syncOut);
        host.append(syncCard);

        renderPendingBrokersBox(host, wbName, wbInfo?.pending_brokers || [], render);

        const approvedBrokers = wbInfo?.approved_brokers || [];
        if (approvedBrokers.length) {
          const revCard = el("div", null, "wb-card");
          revCard.append(
            el("h4", `Approved broker skills (${approvedBrokers.length})`),
            el("p", "These skills currently run on the host with network and .creds/ access. Revoke anytime:", "caption")
          );
          for (const ref of approvedBrokers) {
            const slug = ref.includes("/") ? ref.split("/", 2)[1] : ref;
            const row = el("div", null, "wb-broker-row");
            const revBtn = el("button", "Revoke", "action");
            revBtn.type = "button";
            revBtn.onclick = async () => {
              const sess = getSession();
              if (!sess?.online) return;
              revBtn.disabled = true;
              try {
                const res = await sess.api(`workbenches/${encodeURIComponent(wbName)}/revoke-brokers`, { skills: [slug] });
                if (getSession() !== sess) return;
                notice("Revoked broker skill: " + ref);
                onBrokerChange(sess, res);
                render();
              } catch (err) {
                notice(err.message);
                revBtn.disabled = false;
              }
            };
            row.append(el("span", ref, "mono"), revBtn);
            revCard.append(row);
          }
          host.append(revCard);
        }

        // Unmount workbench card (inline confirmation; files on disk remain untouched)
        const unmountCard = el("div", null, "wb-card");
        const unmountConfirm = el("div", null, "confirm-box");
        unmountConfirm.hidden = true;
        const unmountBtn = el("button", "Unmount workbench", "action danger");
        unmountBtn.type = "button";
        const uCancel = el("button", "Cancel", "action");
        uCancel.type = "button";
        uCancel.onclick = () => { unmountConfirm.hidden = true; };
        const uOk = el("button", "Confirm unmount", "action danger");
        uOk.type = "button";
        uOk.onclick = async () => {
          const sess = getSession();
          if (!sess?.online) return;
          uOk.disabled = true;
          try {
            await sess.api(`workbenches/${encodeURIComponent(wbName)}/unmount`, {});
            notice(`Unmounted workbench: ${wbName}`);
            selectedWorkbench = "";
            onRefreshAll();
            render();
          } catch (err) {
            notice(err.message);
            uOk.disabled = false;
          }
        };
        const uActs = el("div", null, "confirm-actions");
        uActs.append(uCancel, uOk);
        unmountConfirm.append(
          el("p", `Unmount "${wbName}" from this node and revoke its brokers/policies? Local files are NOT deleted.`),
          uActs
        );
        unmountBtn.onclick = () => { unmountConfirm.hidden = false; };
        unmountCard.append(
          el("h4", "Workbench access"),
          el("p", "Detach this workbench from the node and clear its broker permissions.", "caption"),
          unmountBtn,
          unmountConfirm
        );
        host.append(unmountCard);

        // Share tool to a different Git-backed Team workbench (never overwrite source in-place)
        const gitTargets = (s?.workbenches || []).filter(w => w.is_git && w.id !== wbName);
        const shareCard = el("form", null, "wb-card");
        shareCard.autocomplete = "off";
        shareCard.append(
          el("h4", "Share tool to a Team repository"),
          el(
            "p",
            "Runs AST + B0 secret scan + bwrap check, then commits only skills/<slug>/ onto a clean branch ready for PR/MR (never pushes silently).",
            "caption"
          )
        );
        if (!wbSkills.length) {
          shareCard.append(caption("Install or approve at least one tool in this workbench to share it."));
        } else if (!gitTargets.length) {
          shareCard.append(
            caption("Install a Git-backed team workbench first (Workbenches → + Add workbench → Install from Git).")
          );
        } else {
          const skSel = el("select");
          for (const sk of wbSkills) skSel.add(new Option(`${wbName}/${sk.name}`, `${wbName}/${sk.name}`));
          const dstSel = el("select");
          for (const g of gitTargets) dstSel.add(new Option(`${g.name} (${g.id})`, g.id));
          const brIn = el("input");
          brIn.type = "text";
          brIn.maxLength = 64;
          brIn.placeholder = "Optional branch name (default: skill/<slug>)";
          const shareBtn = el("button", "Validate & prepare PR branch", "action accent");
          shareBtn.type = "submit";
          const shareStatus = el("p", "", "status-note");
          const shareOut = el("div");
          shareCard.append(
            el("label", "Tool to share"),
            skSel,
            el("label", "Target team workbench"),
            dstSel,
            el("label", "Branch name (optional)"),
            brIn,
            shareBtn,
            shareStatus,
            shareOut
          );
          shareCard.onsubmit = async e => {
            e.preventDefault();
            const sess = getSession();
            if (!sess?.online) return;
            shareBtn.disabled = true;
            shareBtn.textContent = "Validating & committing…";
            shareStatus.textContent = "";
            shareOut.replaceChildren();
            try {
              const res = await sess.api("skills/share", {
                ref: skSel.value,
                target_workbench: dstSel.value,
                branch: brIn.value.trim(),
              });
              shareStatus.className = "status-note ok";
              shareStatus.textContent = `Prepared branch "${res.branch}" in ${res.target_workbench} (${(res.files_copied || []).length} file(s)).`;
              if (res.push_command) renderCopyCmd(shareOut, res.push_command);
              onRefreshAll();
            } catch (err) {
              shareStatus.className = "status-note err";
              shareStatus.textContent = err.message;
            } finally {
              shareBtn.disabled = false;
              shareBtn.textContent = "Validate & prepare PR branch";
            }
          };
        }
        host.append(shareCard);
      };

      render();
    });
  }

  function renderWorkbenchesDrawer() {
    const host = $("workbenches-drawer-list");
    const s = getSession();
    host.replaceChildren();
    if (!s?.state) return host.append(caption("Link a node to view workbenches."));

    const actions = el("div", null, "wb-drawer-actions");
    const addBtn = el("button", "+ Add workbench", "action accent");
    addBtn.type = "button";
    addBtn.onclick = () => openAddWorkbenchTab();
    actions.append(addBtn);
    host.append(actions);

    const mounts = s.state.mounts || [];
    const metaById = new Map((s.workbenches || []).map(w => [w.id, w]));
    $("rail-workbenches").textContent = String(mounts.length);
    if (!mounts.length) {
      host.append(caption("No mounted workbenches yet. Install a team repo or create a local toolbox above."));
      return;
    }
    for (const wb of mounts) {
      const info = metaById.get(wb);
      const wbSkills = (s.skills?.installed || []).filter(sk => sk.workbench === wb);
      const brokerCount = wbSkills.filter(sk => sk.broker).length;
      const parts = [`${wbSkills.length} ${wbSkills.length === 1 ? "tool" : "tools"}`];
      if (brokerCount) parts.push(`${brokerCount} broker`);
      if (info?.is_git) parts.push("git");
      if (info?.pending_brokers?.length) parts.push(`${info.pending_brokers.length} pending`);
      host.append(fileRowButton(info?.name || wb, parts.join(" · "), () => openWorkbenchTab(wb), "folder"));
    }
  }

  // ---- Memory FTS5 search & Pilot Log tab ----
  function openPilotLogTab() {
    const s = getSession();
    if (!s?.online) return;
    workspace.openDocument("pilot-log", "Pilot Log", host => {
      host.append(el("h3", "Pilot Log"));
      host.append(el("p", "Personal Markdown journal indexed with local FTS5. Append decisions, notes, problems, or ideas.", "caption"));

      // Filter / search bar
      const toolbar = el("form", null, "pilot-toolbar");
      const qInput = el("input");
      qInput.type = "search";
      qInput.placeholder = "Search Pilot Log…";
      qInput.setAttribute("aria-label", "Search Pilot Log by relevance");
      const scopeFilter = el("input");
      scopeFilter.placeholder = "Exact scope";
      scopeFilter.maxLength = 64;
      scopeFilter.setAttribute("aria-label", "Filter by exact scope");
      const kindFilter = el("select");
      kindFilter.setAttribute("aria-label", "Filter by entry kind");
      kindFilter.add(new Option("All kinds", ""));
      for (const k of VALID_LOG_KINDS) kindFilter.add(new Option(k, k));
      const searchBtn = el("button", "Search", "action");
      searchBtn.type = "submit";
      toolbar.append(qInput, scopeFilter, kindFilter, searchBtn);

      // Composer
      const compose = el("form", null, "pilot-compose");
      const row1 = el("div", null, "pilot-compose-row");
      const kindSel = el("select");
      for (const k of VALID_LOG_KINDS) kindSel.add(new Option(k, k));
      const titleIn = el("input");
      titleIn.placeholder = "Title";
      titleIn.required = true;
      titleIn.maxLength = 120;
      const scopeIn = el("input");
      scopeIn.placeholder = "Scope (default: personal)";
      scopeIn.maxLength = 64;
      row1.append(kindSel, titleIn, scopeIn);

      const tagsIn = el("input");
      tagsIn.placeholder = "Tags (comma-separated, optional)";
      const bodyIn = el("textarea");
      bodyIn.placeholder = "Write entry body…";
      bodyIn.required = true;
      const submitRow = el("div", null, "inline-actions");
      const saveBtn = el("button", "Append entry", "action accent");
      saveBtn.type = "submit";
      const formStatus = el("p", "", "status-note");
      submitRow.append(saveBtn);
      compose.append(row1, tagsIn, bodyIn, submitRow, formStatus);

      const listHost = el("div");
      const paging = el("div", null, "inline-actions");
      const more = el("button", "Load more", "action");
      more.type = "button";
      more.hidden = true;
      const progress = el("span", "", "caption");
      progress.setAttribute("role", "status");
      paging.append(more, progress);
      const shown = new Set();
      let requestId = 0;
      let nextOffset = null;
      let filters;

      async function loadEntries(append = false) {
        if (s !== getSession() || !s.online) return;
        const id = ++requestId;
        if (!append) {
          filters = { query: qInput.value.trim(), scope: scopeFilter.value.trim(), kind: kindFilter.value };
          nextOffset = null;
          shown.clear();
          listHost.replaceChildren();
        }
        const offset = nextOffset ?? 0;
        more.hidden = !append;
        more.disabled = true;
        progress.textContent = "Loading entries…";
        try {
          const qs = new URLSearchParams({ ...filters, limit: "30", offset: String(offset) });
          const data = await s.api("pilot-log?" + qs.toString());
          if (id !== requestId || s !== getSession()) return;
          for (const entry of data.entries || []) {
            if (shown.has(entry.id)) continue;
            shown.add(entry.id);
            const art = el("article", null, "pilot-entry");
            art.append(el("h4", entry.title || entry.id));
            const meta = el("div", null, "reader-meta");
            meta.append(
              el("span", entry.kind || "note", "pill accent"),
              el("span", entry.scope || "personal", "pill"),
              el("span", entry.day || entry.ts || "")
            );
            for (const tag of entry.tags || []) meta.append(el("span", "#" + tag, "pill"));
            art.append(meta, el("p", entry.body || ""));
            listHost.append(art);
          }
          nextOffset = data.has_more && Number.isSafeInteger(data.next_offset) && data.next_offset > offset
            ? data.next_offset : null;
          more.hidden = nextOffset === null;
          progress.textContent = shown.size
            ? `${shown.size} ${shown.size === 1 ? "entry" : "entries"} shown · ${filters.query ? "By relevance" : "Newest first"}`
            : "No Pilot Log entries found.";
        } catch (err) {
          if (id !== requestId || s !== getSession()) return;
          progress.textContent = err.message || "Could not load journal entries.";
          onError(s, err);
        } finally {
          if (id === requestId) more.disabled = false;
        }
      }

      more.onclick = () => loadEntries(true);
      toolbar.onsubmit = e => {
        e.preventDefault();
        loadEntries();
      };
      kindFilter.onchange = () => loadEntries();

      compose.onsubmit = async e => {
        e.preventDefault();
        const sess = getSession();
        if (sess !== s || !sess.online || saveBtn.disabled) return;
        const title = titleIn.value.trim();
        const body = bodyIn.value.trim();
        if (!title || !body) return;
        saveBtn.disabled = true;
        formStatus.className = "status-note";
        formStatus.textContent = "Saving…";
        try {
          const tags = tagsIn.value
            .split(",")
            .map(t => t.trim())
            .filter(Boolean);
          await sess.api("pilot-log", {
            kind: kindSel.value,
            title,
            body,
            scope: scopeIn.value.trim() || "personal",
            tags,
          });
          if (sess !== getSession()) return;
          titleIn.value = "";
          bodyIn.value = "";
          tagsIn.value = "";
          formStatus.className = "status-note ok";
          formStatus.textContent = "Saved to Pilot Log.";
          notice("Pilot Log entry saved.");
          loadEntries();
        } catch (err) {
          if (sess !== getSession()) return;
          formStatus.className = "status-note err";
          formStatus.textContent = err.message;
          onError(sess, err);
        } finally {
          saveBtn.disabled = false;
        }
      };

      host.append(toolbar, compose, listHost, paging);
      loadEntries();
    });
  }

  $("open-pilot-log").onclick = openPilotLogTab;

  let memoryRequest = 0;
  $("memory-search-form").onsubmit = async e => {
    const id = ++memoryRequest;
    e.preventDefault();
    const s = getSession();
    const query = $("memory-query").value.trim();
    const out = $("memory-results");
    if (!s?.online) return;
    if (!query) {
      out.replaceChildren();
      return;
    }
    out.replaceChildren(caption("Searching memory…"));
    try {
      const data = await s.api("memory?query=" + encodeURIComponent(query) + "&workbench=global");
      if (s !== getSession() || id !== memoryRequest) return;
      out.replaceChildren();
      const hits = Array.isArray(data.results) ? data.results : [];
      out.append(el("div", `Search hits (${hits.length})`, "section-subhead"));
      if (!hits.length) {
        out.append(caption("No matching memory chunks."));
        return;
      }
      for (const hit of hits) {
        const range = Array.isArray(hit.lines) ? `L${hit.lines[0]}–${hit.lines[1]}` : "";
        const label = [hit.source || "memory", range].filter(Boolean).join(" · ");
        const excerpt = String(hit.text || "").trim().split("\n")[0];
        out.append(
          fileRowButton(label, excerpt, () => {
            workspace.openDocument("memhit:" + label, label, [
              el("p", hit.at ? "Timestamp: " + hit.at : "", "caption"),
              el("pre", String(hit.text || "")),
            ]);
          })
        );
      }
    } catch (err) {
      if (s !== getSession() || id !== memoryRequest) return;
      out.replaceChildren(el("p", err.message, "status-note err"));
    }
  };

  return {
    renderMonitor,
    renderModels,
    renderSortieDrawer,
    renderArtefactsDrawer,
    renderWorkbenchesDrawer,
    openWorkerTab,
    openDiffTab,
    openWorkbenchTab,
    openPilotLogTab,
    resetSessionCache() {
      lastProbe = null;
      workstationStatus = null;
      $("gw-key").value = "";
      $("gw-model-row").hidden = true;
      $("gw-apply-row").hidden = true;
      $("gw-status").textContent = "";
      $("memory-results").replaceChildren();
      $("memory-query").value = "";
    },
  };
}
