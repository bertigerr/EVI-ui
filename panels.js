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

export function createPanels({ prefs, workspace, getSession, onRefreshAll, onError }) {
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

    // 3. Agents (harnesses + live workers)
    const agents = [];
    if (models?.harnesses?.length) {
      for (const h of models.harnesses) {
        const st = !s?.online ? 2 : h.enabled && h.installed ? 0 : h.enabled ? 1 : 2;
        const meta = h.enabled ? (h.installed ? "Ready" : "Not installed") : "Disabled";
        agents.push({ key: "agents:" + h.name, name: h.name, state: st, meta });
      }
    } else {
      agents.push({
        key: "agents:Harnesses",
        name: "Worker harnesses",
        state: 2,
        meta: state ? "Loading…" : "Offline",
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

  $("gw-probe").onclick = async () => {
    const s = getSession();
    if (!s?.online) return;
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
      if (!res.ok) {
        $("gw-status").className = "status-note err";
        $("gw-status").textContent = "Probe failed: " + (res.error || "unreachable");
        return;
      }
      lastProbe = { protocol: res.protocol, base_url: res.base_url };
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
      $("gw-status").className = "status-note err";
      $("gw-status").textContent = err.message;
    } finally {
      $("gw-probe").disabled = false;
    }
  };

  $("gw-apply").onclick = async () => {
    const s = getSession();
    if (!s?.online || !lastProbe) return;
    const model = $("gw-model").value;
    const apiKey = $("gw-key").value.trim();
    if (!model) return;
    $("gw-apply").disabled = true;
    try {
      const payload = {
        provider: lastProbe.protocol,
        base_url: lastProbe.base_url,
        model,
        confirm: true,
      };
      if (apiKey) payload.api_key = apiKey;
      const res = await s.api("models/select", payload);
      $("gw-key").value = "";
      $("gw-model-row").hidden = true;
      $("gw-apply-row").hidden = true;
      lastProbe = null;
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
            async onApprove(id, confirmSoul) {
              const body = confirmSoul ? { confirm_soul: true } : {};
              await s.api("diffs/" + encodeURIComponent(id) + "/approve", body);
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
        const note = [sk.workbench || "global", sk.has_script ? "script" : "md-only", sk.has_smoke ? "smoke" : ""]
          .filter(Boolean)
          .join(" · ");
        host.append(
          fileRowButton(sk.ref || sk.skill, note, () => {
            workspace.openDocument("staged:" + (sk.ref || sk.skill), "Staged · " + (sk.ref || sk.skill), [
              el("p", "Quarantined staged skill awaiting review via CLI (`evi skill approve`)."),
              el("pre", JSON.stringify(sk, null, 2)),
            ]);
          })
        );
      }
    }
  }

  // ---- Workbenches drawer + deterministic Skill Runner ----
  function openWorkbenchTab(wbName) {
    workspace.openDocument("wb:" + wbName, "Workbench · " + wbName, host => {
      const s = getSession();
      const skills = (s?.skills?.installed || []).filter(sk => sk.workbench === wbName);
      host.append(el("h3", "Workbench · " + wbName));
      host.append(el("p", "Run installed deterministic workbench skills directly (~0 LLM tokens, scrubbed output).", "caption"));

      if (!skills.length) {
        host.append(caption("No installed skills listed for this workbench."));
        return;
      }

      const form = el("form", null, "skill-runner");
      const skillSel = el("select");
      for (const sk of skills) {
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
      const runBtn = el("button", "Run skill", "action accent");
      runBtn.type = "submit";
      const outWrap = el("div");

      form.append(
        el("label", "Skill"),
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
        // Split quoted or whitespace-separated args safely
        const args = rawArgs ? (rawArgs.match(/"[^"]*"|'[^']*'|\S+/g) || []).map(a => a.replace(/^['"]|['"]$/g, "")) : [];
        const reqBody = { workbench: wbName, skill, args };
        if (targetSel.value) reqBody.target_workbench = targetSel.value;
        runBtn.disabled = true;
        runBtn.textContent = "Running…";
        outWrap.replaceChildren(caption("Executing " + wbName + "/" + skill + "…"));
        try {
          const res = await sess.api("skills/run", reqBody);
          outWrap.replaceChildren();
          const meta = el("div", null, "reader-meta");
          meta.append(
            el(
              "span",
              res.signal ? "Signal (exit " + res.exit_code + ")" : res.ok ? "Exit 0" : "Exit " + res.exit_code,
              res.signal ? "pill warn" : res.ok ? "pill ok" : "pill err"
            ),
            el("span", res.broker ? "Brokered" : "Sandboxed", "pill"),
            el("span", (res.duration_ms ?? 0) + " ms", "pill")
          );
          outWrap.append(meta);
          if (Array.isArray(res.artifacts) && res.artifacts.length) {
            const artRow = el("div", null, "inline-actions");
            for (const art of res.artifacts) {
              const dl = el("button", `Download ${art.name} (${art.size} B)`, "action");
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
              artRow.append(dl);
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
          runBtn.textContent = "Run skill";
        }
      };

      host.append(form, outWrap);
    });
  }

  function renderWorkbenchesDrawer() {
    const host = $("workbenches-drawer-list");
    const s = getSession();
    host.replaceChildren();
    if (!s?.state) return host.append(caption("Link a node to view workbenches."));
    const mounts = s.state.mounts || [];
    $("rail-workbenches").textContent = String(mounts.length);
    if (!mounts.length) return host.append(caption("No mounted workbenches."));
    for (const wb of mounts) {
      const skills = (s.skills?.installed || []).filter(sk => sk.workbench === wb);
      const brokerCount = skills.filter(sk => sk.broker).length;
      const note = `${skills.length} ${skills.length === 1 ? "skill" : "skills"}` + (brokerCount ? ` · ${brokerCount} broker` : "");
      host.append(fileRowButton(wb, note, () => openWorkbenchTab(wb), "folder"));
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
      const kindFilter = el("select");
      kindFilter.add(new Option("All kinds", ""));
      for (const k of VALID_LOG_KINDS) kindFilter.add(new Option(k, k));
      const searchBtn = el("button", "Search", "action");
      searchBtn.type = "submit";
      toolbar.append(qInput, kindFilter, searchBtn);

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
      scopeIn.maxLength = 40;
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

      async function loadEntries() {
        const sess = getSession();
        if (!sess?.online) return;
        listHost.replaceChildren(caption("Loading entries…"));
        try {
          const qs = new URLSearchParams({ limit: "30" });
          if (qInput.value.trim()) qs.set("query", qInput.value.trim());
          if (kindFilter.value) qs.set("kind", kindFilter.value);
          const data = await sess.api("pilot-log?" + qs.toString());
          listHost.replaceChildren();
          const entries = data.entries || [];
          if (!entries.length) {
            listHost.append(caption("No Pilot Log entries found."));
            return;
          }
          for (const entry of entries) {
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
        } catch (err) {
          listHost.replaceChildren(el("p", err.message, "status-note err"));
          onError(sess, err);
        }
      }

      toolbar.onsubmit = e => {
        e.preventDefault();
        loadEntries();
      };
      kindFilter.onchange = loadEntries;

      compose.onsubmit = async e => {
        e.preventDefault();
        const sess = getSession();
        if (!sess?.online) return;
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
          titleIn.value = "";
          bodyIn.value = "";
          tagsIn.value = "";
          formStatus.className = "status-note ok";
          formStatus.textContent = "Saved to Pilot Log.";
          notice("Pilot Log entry saved.");
          loadEntries();
        } catch (err) {
          formStatus.className = "status-note err";
          formStatus.textContent = err.message;
          onError(sess, err);
        } finally {
          saveBtn.disabled = false;
        }
      };

      host.append(toolbar, compose, listHost);
      loadEntries();
    });
  }

  $("open-pilot-log").onclick = openPilotLogTab;

  $("memory-search-form").onsubmit = async e => {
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
