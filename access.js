// Active Space — Node Access, Permissions & Data Privacy settings controller.
// Focused, minimal controls with hover explanations, O/I switches, and in-place confirmation.
// Strictly vanilla DOM (no innerHTML, no native confirm/alert, no secret storage).
import { $, caption, el, notice } from "./dom.js";

const BASH_RANK = { disabled: 0, bwrap: 1, host_unsandboxed: 2 };
const TERM_RANK = { off: 0, workbench_bwrap: 1, host: 2 };
const DEC_RANK = { off: 0, b0: 1, systemone: 2 };
const ACCESS_RANK = { off: 0, ask: 1, on: 2 };

const DLP_TOOLTIPS = {
  b0: "Local offline rules scan prompts and tool outputs for API keys, tokens, passwords, and personal data before sending to the LLM.",
  systemone: "Runs Secret filter plus a local classifier model (llama-server) to catch sensitive context leaks. Blocks outbound calls if the guard server is offline.",
};

function makeToggle(checked, disabled, ariaLabel, onChange) {
  const btn = el("button", null, "switch" + (checked ? " is-on" : ""));
  btn.type = "button";
  btn.setAttribute("role", "switch");
  btn.setAttribute("aria-checked", String(Boolean(checked)));
  btn.setAttribute("aria-label", ariaLabel);
  btn.disabled = Boolean(disabled);
  btn.append(el("span", null, "switch-thumb"));
  btn.onclick = () => onChange(!checked);
  return btn;
}

function makeSegmented(options, currentVal, pendingVal, disabled, onSelect) {
  const wrap = el("div", null, "seg");
  for (const opt of options) {
    const active = currentVal === opt.value;
    const pending = pendingVal !== null && pendingVal === opt.value && !active;
    const cls = [
      active ? "is-active" : "",
      pending ? "is-pending" : "",
      opt.danger && (active || pending) ? "is-danger" : "",
    ]
      .filter(Boolean)
      .join(" ");

    const btn = el("button", null, cls);
    btn.type = "button";
    btn.disabled = Boolean(disabled);
    btn.append(el("span", opt.label));

    if (opt.tooltip) {
      btn.classList.add("has-tip");
      btn.setAttribute("aria-label", `${opt.label}: ${opt.tooltip}`);
      const badge = el("span", "?", "tip-badge");
      badge.setAttribute("aria-hidden", "true");
      const pop = el("span", opt.tooltip, "tip-pop");
      pop.setAttribute("role", "tooltip");
      btn.append(badge, pop);
    }

    btn.onclick = () => {
      if (opt.value !== currentVal) onSelect(opt.value);
    };
    wrap.append(btn);
  }
  return wrap;
}

export function createAccess({ getSession, getSnapshot, setSnapshot, loadSnapshot, onSync }) {
  const host = $("access-options");
  let pendingConfirm = null; // { slot, pendingValue, title, detail, actionLabel, danger, onConfirm }
  let statusMsg = "";
  let statusKind = "";
  let busy = false;

  function setStatus(msg, kind = "") {
    statusMsg = msg || "";
    statusKind = kind || "";
  }

  function askConfirm(slot, title, detail, actionLabel, onConfirm, { danger = true, pendingValue = null } = {}) {
    pendingConfirm = { slot, pendingValue, title, detail, actionLabel, danger, onConfirm };
    render();
  }

  function clearConfirm() {
    pendingConfirm = null;
    render();
  }

  function renderConfirmSlot(slot) {
    if (!pendingConfirm || pendingConfirm.slot !== slot) return null;
    const box = el("div", null, "confirm-box inline-confirm");
    box.append(el("strong", pendingConfirm.title), el("p", pendingConfirm.detail));
    const acts = el("div", null, "confirm-actions");
    const cCancel = el("button", "Cancel", "action");
    cCancel.type = "button";
    cCancel.onclick = () => clearConfirm();
    const cOk = el("button", pendingConfirm.actionLabel, pendingConfirm.danger ? "action danger" : "action accent");
    cOk.type = "button";
    cOk.disabled = busy;
    cOk.onclick = () => pendingConfirm.onConfirm();
    acts.append(cCancel, cOk);
    box.append(acts);
    return box;
  }

  function pendingFor(slot) {
    return pendingConfirm && pendingConfirm.slot === slot ? pendingConfirm.pendingValue : null;
  }

  async function applySecurity(payload, successNotice, { slot = "global", pendingValue = null } = {}) {
    const s = getSession();
    if (!s?.online || busy) return;
    busy = true;
    setStatus("Applying…", "");
    render();
    try {
      const updated = await s.api("security", payload);
      if (s !== getSession()) return;
      setSnapshot(updated);
      pendingConfirm = null;
      setStatus(successNotice || "Saved.", "ok");
      if (successNotice) notice(successNotice);
      onSync();
    } catch (err) {
      if (s !== getSession()) return;
      if (err.code === "confirmation_required" && !payload.confirm_relax) {
        const list = Array.isArray(err.relaxations) ? err.relaxations.join("; ") : err.message;
        busy = false;
        setStatus("");
        askConfirm(
          slot,
          "Confirm access relaxation",
          list,
          "Allow & apply",
          () => applySecurity({ ...payload, confirm_relax: true }, successNotice, { slot, pendingValue }),
          { pendingValue }
        );
        return;
      }
      setStatus(err.message || "Update failed.", "err");
      notice(err.message || "Update failed.");
    } finally {
      if (s === getSession()) {
        busy = false;
        render();
      }
    }
  }

  async function resetDefaults() {
    const s = getSession();
    if (!s?.online || busy) return;
    busy = true;
    setStatus("Resetting to safe defaults…", "");
    render();
    try {
      const res = await s.api("security/reset", {});
      if (s !== getSession()) return;
      setSnapshot(res);
      pendingConfirm = null;
      const count = (res.reset_actions || []).length;
      const msg = count
        ? `Reset ${count} relaxed setting(s) to defaults.`
        : "Already at safe defaults.";
      setStatus(msg, "ok");
      notice(msg);
      onSync();
    } catch (err) {
      if (s !== getSession()) return;
      setStatus(err.message || "Reset failed.", "err");
      notice(err.message || "Reset failed.");
    } finally {
      if (s === getSession()) {
        busy = false;
        render();
      }
    }
  }

  function render() {
    if (!host) return;
    host.replaceChildren();
    const s = getSession();
    if (!s?.online) {
      host.append(caption("Link a node to manage execution permissions, data privacy, and skills."));
      return;
    }
    const d = getSnapshot();
    if (!d) {
      const retry = el("button", "Retry", "action");
      retry.type = "button";
      retry.onclick = () => loadSnapshot();
      host.append(caption("Loading node access settings…"), retry);
      return;
    }

    const relaxed = Array.isArray(d.relaxed_guards) ? d.relaxed_guards : [];
    const highCount = Number(d.high_risk_guards_count || 0);

    // ---- Compact 1-row status bar + Reset defaults ----
    const bar = el("div", null, "access-bar" + (highCount ? " high" : relaxed.length ? " warn" : " ok"));
    const barLeft = el("div", null, "access-bar-left");
    const dot = el("i", null, "led");
    dot.dataset.state = highCount ? "3" : relaxed.length ? "1" : "0";
    const summaryText = highCount
      ? `${highCount} guard${highCount === 1 ? "" : "s"} relaxed`
      : relaxed.length
        ? `${relaxed.length} setting${relaxed.length === 1 ? "" : "s"} relaxed`
        : "Default protections active";
    barLeft.append(dot, el("strong", summaryText));

    const resetBtn = el("button", "Reset defaults", "action");
    resetBtn.type = "button";
    resetBtn.disabled = busy || !relaxed.length;
    resetBtn.onclick = () => resetDefaults();
    bar.append(barLeft, resetBtn);
    host.append(bar);

    if (statusMsg) {
      host.append(el("p", statusMsg, "status-note" + (statusKind ? " " + statusKind : "")));
    }
    const globalConfirm = renderConfirmSlot("global");
    if (globalConfirm) host.append(globalConfirm);

    // ---- 1. Execution ----
    const execCard = el("section", null, "access-card");
    execCard.append(el("h3", "Execution"));

    // Agent shell
    const bashRow = el("div", null, "access-ctrl");
    bashRow.append(
      el("span", "Agent shell"),
      makeSegmented(
        [
          { value: "disabled", label: "Disabled" },
          { value: "bwrap", label: "Sandbox" },
          { value: "host_unsandboxed", label: "Full access", danger: true },
        ],
        d.security.bash_mode,
        pendingFor("bash"),
        busy,
        next => {
          const prev = d.security.bash_mode;
          if (BASH_RANK[next] > BASH_RANK[prev]) {
            const detail =
              next === "host_unsandboxed"
                ? "Allows the assistant to run shell commands directly on your host without sandbox isolation."
                : "Allows the assistant to run offline shell commands inside bubblewrap sandbox.";
            askConfirm(
              "bash",
              next === "host_unsandboxed" ? "Enable Full access for Agent shell?" : "Enable Sandbox for Agent shell?",
              detail,
              next === "host_unsandboxed" ? "Enable Full access" : "Enable Sandbox",
              () => applySecurity({ bash_mode: next, confirm_relax: true }, "Agent shell updated.", { slot: "bash" }),
              { danger: next === "host_unsandboxed", pendingValue: next }
            );
          } else {
            applySecurity({ bash_mode: next }, "Agent shell tightened.", { slot: "bash" });
          }
        }
      )
    );
    execCard.append(bashRow);
    const bashConfirm = renderConfirmSlot("bash");
    if (bashConfirm) execCard.append(bashConfirm);
    if (d.audit?.bwrap && !d.audit.bwrap.namespaces_ok) {
      execCard.append(caption("bubblewrap is unavailable on this host — Sandbox mode cannot run."));
    }

    // Active Space terminal
    const termRow = el("div", null, "access-ctrl");
    termRow.append(
      el("span", "Active Space terminal"),
      makeSegmented(
        [
          { value: "off", label: "Off" },
          { value: "workbench_bwrap", label: "Sandbox" },
          { value: "host", label: "Full access", danger: true },
        ],
        d.ui.terminal_mode,
        pendingFor("terminal"),
        busy,
        next => {
          const prev = d.ui.terminal_mode;
          if (TERM_RANK[next] > TERM_RANK[prev]) {
            const detail =
              next === "host"
                ? "Allows opening an unsandboxed host shell PTY inside Active Space."
                : "Enables a sandboxed terminal inside Active Space.";
            askConfirm(
              "terminal",
              next === "host" ? "Enable Full access terminal?" : "Enable Sandbox terminal?",
              detail,
              next === "host" ? "Enable Full access" : "Enable Sandbox",
              () => applySecurity({ terminal_mode: next, confirm_relax: true }, "Terminal mode updated.", { slot: "terminal" }),
              { danger: next === "host", pendingValue: next }
            );
          } else {
            applySecurity({ terminal_mode: next }, "Terminal mode updated.", { slot: "terminal" });
          }
        }
      )
    );
    execCard.append(termRow);
    const termConfirm = renderConfirmSlot("terminal");
    if (termConfirm) execCard.append(termConfirm);
    if (d.ui.terminal_host_override) {
      execCard.append(caption("Started with --enable-terminal (overrides terminal mode until restart)."));
    }

    // Only show local worker host-trust toggle if a mounted workbench actually sets sandbox="local"
    const localWbs = (d.workbenches || []).filter(wb => wb.sandbox === "local");
    for (const wb of localWbs) {
      const slot = `tw:${wb.id}`;
      const twRow = el("div", null, "access-ctrl");
      twRow.append(
        el("span", `${wb.name || wb.id} local workers`),
        makeToggle(Boolean(wb.trusted_local_worker), busy, `Trust local workers for ${wb.id}`, next => {
          if (next) {
            askConfirm(
              slot,
              `Allow unsandboxed local workers for "${wb.name || wb.id}"?`,
              "Allows CLI workers in this workbench to run directly on your host.",
              "Allow",
              () =>
                applySecurity(
                  { trusted_local_worker: { workbench: wb.id, trusted: true }, confirm_relax: true },
                  `Enabled host workers for ${wb.id}.`,
                  { slot }
                )
            );
          } else {
            applySecurity(
              { trusted_local_worker: { workbench: wb.id, trusted: false } },
              `Disabled host workers for ${wb.id}.`,
              { slot }
            );
          }
        })
      );
      execCard.append(twRow);
      const twConfirm = renderConfirmSlot(slot);
      if (twConfirm) execCard.append(twConfirm);
    }

    host.append(execCard);

    // ---- 2. Data Privacy (DLP) ----
    const dlpCard = el("section", null, "access-card");
    dlpCard.append(
      el("h3", "Data Privacy (DLP)"),
      caption("Checks outgoing prompts and tool results before sending them to the LLM.")
    );

    const dlpRow = el("div", null, "access-ctrl");
    dlpRow.append(
      el("span", "DLP mode"),
      makeSegmented(
        [
          { value: "off", label: "Off" },
          { value: "b0", label: "Secret filter", tooltip: DLP_TOOLTIPS.b0 },
          { value: "systemone", label: "Guard mode", tooltip: DLP_TOOLTIPS.systemone },
        ],
        d.decision.mode,
        pendingFor("dlp"),
        busy,
        next => {
          const prev = d.decision.mode;
          if (DEC_RANK[next] < DEC_RANK[prev]) {
            askConfirm(
              "dlp",
              next === "off" ? "Turn off Data Privacy (DLP)?" : "Switch to Secret filter?",
              next === "off"
                ? "Outgoing prompts and tool outputs will no longer be scanned for secrets or PII."
                : "Disables local semantic Guard mode and keeps rule-based Secret filter.",
              next === "off" ? "Turn off DLP" : "Use Secret filter",
              () => applySecurity({ decision: { mode: next }, confirm_relax: true }, "DLP mode updated.", { slot: "dlp" }),
              { pendingValue: next }
            );
          } else {
            applySecurity({ decision: { mode: next } }, "DLP mode enabled.", { slot: "dlp" });
          }
        }
      )
    );
    dlpCard.append(dlpRow);
    const dlpConfirm = renderConfirmSlot("dlp");
    if (dlpConfirm) dlpCard.append(dlpConfirm);

    // Only show PII redact when DLP is active
    if (d.decision.mode !== "off") {
      const piiRow = el("div", null, "access-ctrl");
      piiRow.append(
        el("span", "Auto-redact personal data (PII)"),
        makeToggle(Boolean(d.decision.allow_b0_pii_redact), busy, "Auto-redact personal data", next => {
          if (!next) {
            askConfirm(
              "pii",
              "Disable automatic PII redaction?",
              "Detected emails, phone numbers, cards, and IBANs will no longer be automatically masked.",
              "Disable redaction",
              () =>
                applySecurity(
                  { decision: { allow_b0_pii_redact: false }, confirm_relax: true },
                  "PII redaction disabled.",
                  { slot: "pii" }
                )
            );
          } else {
            applySecurity({ decision: { allow_b0_pii_redact: true } }, "PII redaction enabled.", { slot: "pii" });
          }
        })
      );
      dlpCard.append(piiRow);
      const piiConfirm = renderConfirmSlot("pii");
      if (piiConfirm) dlpCard.append(piiConfirm);
    }

    // Only show Guard-mode endpoint when Guard mode is active
    if (d.decision.mode === "systemone") {
      const epForm = el("div", null, "access-inline-input");
      const epIn = el("input");
      epIn.type = "url";
      epIn.value = d.decision.endpoint || "http://127.0.0.1:19931";
      epIn.placeholder = "http://127.0.0.1:19931";
      const epSave = el("button", "Save", "action");
      epSave.type = "button";
      epSave.disabled = busy;
      epSave.onclick = () =>
        applySecurity({ decision: { endpoint: epIn.value.trim() } }, "Guard-mode endpoint saved.", { slot: "dlp" });
      epForm.append(epIn, epSave);
      dlpCard.append(el("label", "Guard-mode endpoint", "access-field"), epForm);
      const pr = d.decision.probe || {};
      const probeText = pr.reachable && pr.supports_decisions
        ? "Guard server reachable."
        : pr.reachable
          ? "Server reachable, but model does not advertise decisions modality."
          : "Guard server unreachable" + (pr.error ? ` (${pr.error})` : " — calls fail closed.");
      dlpCard.append(el("p", probeText, "status-note " + (pr.reachable && pr.supports_decisions ? "ok" : "warn")));
    }

    host.append(dlpCard);

    // ---- 3. Skills (unified Off / Ask / On — no separate Brokers list) ----
    const wbsWithSkills = (d.workbenches || []).filter(wb => (wb.skills || []).length > 0);
    if (wbsWithSkills.length) {
      const skCard = el("section", null, "access-card");
      skCard.append(el("h3", "Skills"));
      for (const wb of wbsWithSkills) {
        if (wbsWithSkills.length > 1) {
          skCard.append(el("div", wb.name || wb.id, "access-subhead"));
        }
        const list = el("div", null, "access-list");
        for (const sk of wb.skills) {
          const curAccess = sk.access || (sk.policy === "deny" ? "off" : sk.policy === "require_approval" ? "ask" : "on");
          const slot = `sk:${sk.ref}`;
          const itemWrap = el("div", null, "access-skill-entry");
          const row = el("div", null, "access-item-row");
          const nameWrap = el("div", null, "access-skill-name");
          nameWrap.append(el("span", sk.name));
          if (sk.declared_broker) {
            nameWrap.append(el("span", "net", "access-tag"));
          }
          row.append(
            nameWrap,
            makeSegmented(
              [
                { value: "off", label: "Off" },
                { value: "ask", label: "Ask" },
                { value: "on", label: "On" },
              ],
              curAccess,
              pendingFor(slot),
              busy,
              next => {
                if (ACCESS_RANK[next] > ACCESS_RANK[curAccess]) {
                  const detail = sk.declared_broker && curAccess === "off"
                    ? `Allows "${sk.name}" to run on the host with network access and connector credentials.`
                    : `Allows invoking "${sk.name}" (${next === "on" ? "without approval" : "with approval"}).`;
                  askConfirm(
                    slot,
                    `Enable "${sk.name}" (${next === "on" ? "On" : "Ask"})?`,
                    detail,
                    next === "on" ? "Turn on" : "Set Ask",
                    () =>
                      applySecurity(
                        { skill_access: { [sk.ref]: next }, confirm_relax: true },
                        `Skill ${sk.name} set to ${next}.`,
                        { slot }
                      ),
                    { danger: false, pendingValue: next }
                  );
                } else {
                  applySecurity({ skill_access: { [sk.ref]: next } }, `Skill ${sk.name} set to ${next}.`, { slot });
                }
              }
            )
          );
          itemWrap.append(row);
          const skConfirm = renderConfirmSlot(slot);
          if (skConfirm) itemWrap.append(skConfirm);
          list.append(itemWrap);
        }
        skCard.append(list);
      }
      host.append(skCard);
    }

    // ---- 4. Host Native CLIs (only under EVI-agent; auto-initializes agent.toml silently) ----
    if (d.agent && typeof d.agent === "object" && !d.agent.error) {
      const ncli = d.agent.native_cli || {};
      const agCard = el("section", null, "access-card");
      agCard.append(el("h3", "Host Native CLIs"));

      if (ncli.config_error) {
        agCard.append(el("p", ncli.config_error, "status-note err"));
      } else {
        const masterOn = Boolean(ncli.configured && ncli.enabled);
        const masterRow = el("div", null, "access-ctrl");
        const mLabel = el("div", null, "svc-txt");
        mLabel.append(
          el("span", "Enable host native CLIs"),
          el("span", "Run local CLI tools (codex, claude, omp, pi, agy) on host", "svc-sub")
        );
        masterRow.append(
          mLabel,
          makeToggle(masterOn, busy, "Enable host native CLIs", next => {
            if (next) {
              askConfirm(
                "native_cli",
                "Enable host native CLIs?",
                "Allows enabled CLI profiles to run directly on your host with network access.",
                "Enable",
                () =>
                  applySecurity(
                    { agent: { native_cli_enabled: true }, confirm_relax: true },
                    "Host native CLIs enabled.",
                    { slot: "native_cli" }
                  )
              );
            } else {
              applySecurity({ agent: { native_cli_enabled: false } }, "Host native CLIs disabled.", { slot: "native_cli" });
            }
          })
        );
        agCard.append(masterRow);
        const ncliConfirm = renderConfirmSlot("native_cli");
        if (ncliConfirm) agCard.append(ncliConfirm);

        if (masterOn) {
          const wsRow = el("div", null, "access-ctrl");
          wsRow.append(
            el("span", "Allow workspace as target"),
            makeToggle(ncli.allow_workspace !== false, busy, "Allow workspace as native CLI target", next => {
              applySecurity(
                { agent: { allow_workspace: next } },
                next ? "Workspace allowed for native CLIs." : "Workspace disabled for native CLIs.",
                { slot: "native_cli" }
              );
            })
          );
          agCard.append(wsRow);

          const profiles = Array.isArray(ncli.profiles) ? ncli.profiles : [];
          if (profiles.length) {
            const pList = el("div", null, "access-list");
            for (const prof of profiles) {
              const slot = `prof:${prof.name}`;
              const pWrap = el("div", null, "access-account");
              const pHead = el("div", null, "access-item-row");
              const pLeft = el("div", null, "svc-left");
              const pDot = el("i", null, "led");
              pDot.dataset.state = prof.installed ? "0" : "2";
              pDot.title = prof.installed ? "Installed on PATH" : "Not found on PATH";
              const pTxt = el("div", null, "svc-txt");
              pTxt.append(
                el("span", prof.name, "svc-name"),
                el("span", `${prof.cli}${prof.model ? " · " + prof.model : ""}${prof.installed ? "" : " · not installed"}`, "svc-sub")
              );
              pLeft.append(pDot, pTxt);

              const pCtrls = el("div", null, "svc-right");

              const accSel = el("select", null, "svc-mode");
              accSel.setAttribute("aria-label", `${prof.name} file access`);
              accSel.add(new Option("Read-only", "read_only"));
              accSel.add(new Option("Edit", "edit"));
              accSel.value = prof.access || "read_only";
              accSel.disabled = busy;
              accSel.onchange = () => {
                const next = accSel.value;
                if (next === prof.access) return;
                if (next === "edit") {
                  askConfirm(
                    slot,
                    `Allow Edit access for "${prof.name}"?`,
                    "Allows this CLI profile to modify files inside its allowed target folder.",
                    "Allow Edit",
                    () =>
                      applySecurity(
                        { agent: { profiles: { [prof.name]: { access: "edit" } } }, confirm_relax: true },
                        `${prof.name} set to Edit.`,
                        { slot }
                      )
                  );
                } else {
                  applySecurity(
                    { agent: { profiles: { [prof.name]: { access: "read_only" } } } },
                    `${prof.name} set to Read-only.`,
                    { slot }
                  );
                }
              };

              const advLbl = el("label", null, "access-inline-check");
              const advBox = el("input");
              advBox.type = "checkbox";
              advBox.checked = Boolean(prof.allow_advisor);
              advBox.disabled = busy;
              advBox.onchange = () =>
                applySecurity(
                  { agent: { profiles: { [prof.name]: { allow_advisor: advBox.checked } } } },
                  `${prof.name} advisor ${advBox.checked ? "enabled" : "disabled"}.`,
                  { slot }
                );
              advLbl.append(advBox, el("span", "Advisor"));

              const profToggle = makeToggle(Boolean(prof.enabled), busy, `Toggle profile ${prof.name}`, next => {
                if (next) {
                  askConfirm(
                    slot,
                    `Enable "${prof.name}"?`,
                    `Allows EVI-agent to launch ${prof.cli} directly on your host.`,
                    "Enable",
                    () =>
                      applySecurity(
                        { agent: { profiles: { [prof.name]: { enabled: true } } }, confirm_relax: true },
                        `Enabled ${prof.name}.`,
                        { slot }
                      )
                  );
                } else {
                  applySecurity(
                    { agent: { profiles: { [prof.name]: { enabled: false } } } },
                    `Disabled ${prof.name}.`,
                    { slot }
                  );
                }
              });

              pCtrls.append(accSel, advLbl, profToggle);
              pHead.append(pLeft, pCtrls);
              pWrap.append(pHead);
              const pConfirm = renderConfirmSlot(slot);
              if (pConfirm) pWrap.append(pConfirm);
              pList.append(pWrap);
            }
            agCard.append(pList);
          }
        }
      }
      host.append(agCard);
    }
  }

  return {
    render,
    clear() {
      busy = false;
      pendingConfirm = null;
      statusMsg = "";
      statusKind = "";
      render();
    },
  };
}
