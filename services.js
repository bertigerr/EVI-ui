// Active Space — Services & Connectors settings controller.
// Clean category catalog (Messenger, Wiki, Tracker, Mail, Code) with O/I toggles,
// 1-step Connect (Cloud / Self-hosted where applicable), and inline confirmation.
// Strictly vanilla DOM (no innerHTML, no native confirm/alert, write-only secrets).
import { $, caption, el, notice } from "./dom.js";

const MODE_RANK = { read_only: 0, draft: 1, read_write: 2 };
const MODE_LABELS = { read_only: "Read", draft: "Draft", read_write: "Write" };

const SERVICE_CATALOG = [
  {
    id: "chat",
    title: "Messenger",
    items: [
      {
        key: "telegram_bot",
        name: "Telegram",
        isTelegramBot: true,
        hint: "Chat with EVI from your private Telegram bot",
      },
      {
        key: "rocketchat",
        name: "Rocket.Chat",
        domain: "chat",
        providers: ["rocketchat"],
        deployments: [
          { id: "cloud", label: "Cloud", provider: "rocketchat", urlPlaceholder: "https://workspace.rocket.chat", showCa: false },
          { id: "self_hosted", label: "Self-hosted", provider: "rocketchat", urlPlaceholder: "https://chat.company.internal", showCa: true },
        ],
        authTypes: ["rocketchat"],
      },
      {
        key: "slack",
        name: "Slack",
        domain: "chat",
        providers: ["slack"],
        defaultUrl: "https://slack.com/api",
        authTypes: ["bearer"],
        tokenLabel: "Bot / User token",
        tokenPlaceholder: "xoxb-...",
      },
    ],
    extraItems: [
      {
        key: "telegram_connector",
        name: "Telegram (Workstation connector)",
        domain: "chat",
        providers: ["telegram"],
        defaultUrl: "https://api.telegram.org",
        authTypes: ["bearer"],
        tokenLabel: "Bot token",
        tokenPlaceholder: "123456:AA...",
      },
    ],
  },
  {
    id: "wiki",
    title: "Wiki",
    items: [
      {
        key: "notion",
        name: "Notion",
        domain: "wiki",
        providers: ["notion"],
        defaultUrl: "https://api.notion.com",
        authTypes: ["bearer"],
        tokenLabel: "Integration token",
        tokenPlaceholder: "ntn_...",
      },
      {
        key: "confluence",
        name: "Confluence",
        domain: "wiki",
        providers: ["confluence_cloud", "confluence_dc"],
        deployments: [
          {
            id: "cloud",
            label: "Cloud",
            provider: "confluence_cloud",
            urlPlaceholder: "https://your-site.atlassian.net",
            authTypes: ["basic"],
            userLabel: "Atlassian email",
            passLabel: "API token",
            showCa: false,
          },
          {
            id: "self_hosted",
            label: "Self-hosted",
            provider: "confluence_dc",
            urlPlaceholder: "https://wiki.company.internal",
            authTypes: ["bearer", "basic"],
            showCa: true,
          },
        ],
      },
    ],
  },
  {
    id: "tracker",
    title: "Tracker",
    items: [
      {
        key: "jira",
        name: "Jira",
        domain: "tracker",
        providers: ["jira_cloud", "jira_dc"],
        deployments: [
          {
            id: "cloud",
            label: "Cloud",
            provider: "jira_cloud",
            urlPlaceholder: "https://your-site.atlassian.net",
            authTypes: ["basic"],
            userLabel: "Atlassian email",
            passLabel: "API token",
            showCa: false,
          },
          {
            id: "self_hosted",
            label: "Self-hosted",
            provider: "jira_dc",
            urlPlaceholder: "https://jira.company.internal",
            authTypes: ["bearer", "basic"],
            showCa: true,
          },
        ],
      },
    ],
    extraItems: [
      {
        key: "github_issues",
        name: "GitHub Issues",
        domain: "tracker",
        providers: ["github_issues"],
        deployments: [
          { id: "cloud", label: "Cloud", provider: "github_issues", defaultUrl: "https://api.github.com", showCa: false },
          { id: "self_hosted", label: "Enterprise", provider: "github_issues", urlPlaceholder: "https://github.company.internal/api/v3", showCa: true },
        ],
        authTypes: ["bearer"],
        tokenLabel: "Personal access token",
        tokenPlaceholder: "ghp_...",
      },
      {
        key: "gitlab_issues",
        name: "GitLab Issues",
        domain: "tracker",
        providers: ["gitlab_issues"],
        deployments: [
          { id: "cloud", label: "Cloud", provider: "gitlab_issues", defaultUrl: "https://gitlab.com", showCa: false },
          { id: "self_hosted", label: "Self-hosted", provider: "gitlab_issues", urlPlaceholder: "https://gitlab.company.internal", showCa: true },
        ],
        authTypes: ["header"],
        headerName: "PRIVATE-TOKEN",
        tokenLabel: "Private token",
        tokenPlaceholder: "glpat-...",
      },
    ],
  },
  {
    id: "mail",
    title: "Mail",
    items: [
      {
        key: "msgraph",
        name: "Outlook / M365",
        domain: "mail",
        providers: ["msgraph"],
        defaultUrl: "https://graph.microsoft.com/v1.0",
        authTypes: ["bearer"],
        tokenLabel: "Access token",
        tokenPlaceholder: "Bearer token",
      },
      {
        key: "gmail",
        name: "Gmail",
        domain: "mail",
        providers: ["gmail"],
        defaultUrl: "https://gmail.googleapis.com",
        authTypes: ["bearer"],
        tokenLabel: "OAuth access token",
        tokenPlaceholder: "Bearer token",
      },
      {
        key: "imap",
        name: "IMAP / Exchange",
        domain: "mail",
        providers: ["imap"],
        urlPlaceholder: "imaps://mail.company.internal:993",
        authTypes: ["basic"],
        showCa: true,
      },
    ],
  },
  {
    id: "code",
    title: "Code",
    items: [
      {
        key: "github",
        name: "GitHub",
        domain: "code",
        providers: ["github"],
        deployments: [
          { id: "cloud", label: "Cloud", provider: "github", defaultUrl: "https://api.github.com", showCa: false },
          { id: "self_hosted", label: "Enterprise", provider: "github", urlPlaceholder: "https://github.company.internal/api/v3", showCa: true },
        ],
        authTypes: ["bearer"],
        tokenLabel: "Personal access token",
        tokenPlaceholder: "ghp_...",
      },
      {
        key: "gitlab",
        name: "GitLab",
        domain: "code",
        providers: ["gitlab"],
        deployments: [
          { id: "cloud", label: "Cloud", provider: "gitlab", defaultUrl: "https://gitlab.com", showCa: false },
          { id: "self_hosted", label: "Self-hosted", provider: "gitlab", urlPlaceholder: "https://gitlab.company.internal", showCa: true },
        ],
        authTypes: ["header"],
        headerName: "PRIVATE-TOKEN",
        tokenLabel: "Private token",
        tokenPlaceholder: "glpat-...",
      },
    ],
  },
];

function slugifyId(raw, fallback) {
  const clean = String(raw || "")
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "_")
    .replace(/^[^a-z0-9]+/, "")
    .replace(/_+$/g, "")
    .slice(0, 48);
  return clean || fallback;
}

function uniqueAccountId(baseSlug, existingAccounts) {
  const taken = new Set((existingAccounts || []).map(a => a.id));
  if (!taken.has(baseSlug)) return baseSlug;
  for (let i = 2; i < 100; i++) {
    const cand = `${baseSlug}_${i}`;
    if (!taken.has(cand)) return cand;
  }
  return `${baseSlug}_${Date.now() % 10000}`;
}

function shortHost(url) {
  try {
    const u = new URL(url);
    return u.host || url;
  } catch {
    return url || "";
  }
}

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

export function createServices({ getSession, getSnapshot, setSnapshot, loadSnapshot, onSync, onOpenWorkbenches }) {
  const host = $("services-options");
  let activeForm = null; // { kind: "telegram" | "connect" | "edit" | "add_pick", ... }
  let pendingConfirm = null; // { key, title, detail, actionLabel, danger, onConfirm }
  const pingResults = new Map(); // `${wbId}:${accId}` -> { ok, label }
  let statusMsg = "";
  let statusKind = "";
  let busy = false;

  function setStatus(msg, kind = "") {
    statusMsg = msg || "";
    statusKind = kind || "";
  }

  function findWorkstationWb(snap) {
    const wbs = Array.isArray(snap?.workbenches) ? snap.workbenches : [];
    return wbs.find(w => w.has_workstation_config) || null;
  }

  function askInlineConfirm(key, title, detail, actionLabel, onConfirm, { danger = true } = {}) {
    pendingConfirm = { key, title, detail, actionLabel, danger, onConfirm };
    render();
  }

  function clearInlineConfirm() {
    pendingConfirm = null;
    render();
  }

  function renderConfirmFor(key) {
    if (!pendingConfirm || pendingConfirm.key !== key) return null;
    const box = el("div", null, "confirm-box inline-confirm");
    box.append(el("strong", pendingConfirm.title), el("p", pendingConfirm.detail));
    const acts = el("div", null, "confirm-actions");
    const cCancel = el("button", "Cancel", "action");
    cCancel.type = "button";
    cCancel.onclick = () => clearInlineConfirm();
    const cOk = el("button", pendingConfirm.actionLabel, pendingConfirm.danger ? "action danger" : "action accent");
    cOk.type = "button";
    cOk.disabled = busy;
    cOk.onclick = () => pendingConfirm.onConfirm();
    acts.append(cCancel, cOk);
    box.append(acts);
    return box;
  }

  async function saveTelegram(payload, okText) {
    const s = getSession();
    if (!s?.online || busy) return;
    busy = true;
    setStatus("Saving Telegram…", "");
    render();
    try {
      const updated = await s.api("security", { telegram: payload });
      if (s !== getSession()) return;
      setSnapshot(updated);
      activeForm = null;
      pendingConfirm = null;
      setStatus(okText, "ok");
      notice(okText);
      onSync();
    } catch (err) {
      if (s !== getSession()) return;
      setStatus(err.message || "Could not update Telegram.", "err");
      notice(err.message || "Telegram update failed.");
    } finally {
      if (s === getSession()) {
        busy = false;
        render();
      }
    }
  }

  async function callAccount(wbId, body, okText, confirmKey = "") {
    const s = getSession();
    if (!s?.online || busy) return;
    busy = true;
    setStatus("Saving…", "");
    render();
    try {
      const res = await s.api(`workbenches/${encodeURIComponent(wbId)}/workstation/account`, body);
      if (s !== getSession()) return;
      pingResults.delete(`${wbId}:${body.account}`);
      if (res?.security) setSnapshot(res.security);
      else {
        await loadSnapshot({ silent: true });
        if (s !== getSession()) return;
      }
      activeForm = null;
      pendingConfirm = null;
      setStatus(okText, "ok");
      notice(okText);
      onSync();
    } catch (err) {
      if (s !== getSession()) return;
      if (err.code === "confirmation_required" && !body.confirm_relax) {
        const list = Array.isArray(err.relaxations) ? err.relaxations.join("; ") : err.message;
        busy = false;
        setStatus("");
        askInlineConfirm(
          confirmKey || `acc:${body.account}`,
          "Confirm access change",
          list,
          "Allow & save",
          () => callAccount(wbId, { ...body, confirm_relax: true }, okText, confirmKey)
        );
        return;
      }
      setStatus(err.message || "Service update failed.", "err");
      notice(err.message || "Service update failed.");
    } finally {
      if (s === getSession()) {
        busy = false;
        render();
      }
    }
  }

  async function testAccount(wbId, acc) {
    const s = getSession();
    if (!s?.online || busy) return;
    const key = `${wbId}:${acc.id}`;
    busy = true;
    setStatus(`Testing ${acc.label || acc.id}…`, "");
    render();
    try {
      const res = await s.api("skills/run", {
        workbench: wbId,
        skill: "workstation",
        args: ["ping", "--account", acc.id],
        timeout_sec: 15,
      });
      if (s !== getSession()) return;
      let env = res?.json?.schema === "evi.workstation.v1" ? res.json : null;
      if (!env && typeof res?.output === "string") {
        try {
          const parsed = JSON.parse(res.output);
          if (parsed?.schema === "evi.workstation.v1") env = parsed;
        } catch {
          // ignore non-JSON fallback
        }
      }
      const item = Array.isArray(env?.items) ? env.items[0] : null;
      const ok = res?.ok !== false && env?.ok === true && item?.extra?.ok === true;
      const sub = item?.subtitle || (ok ? "OK" : String(env?.error || res?.output || "Ping failed").slice(0, 140));
      const detail = !ok && item?.snippet ? `${sub}: ${String(item.snippet).slice(0, 140)}` : sub;
      pingResults.set(key, { ok, label: sub });
      setStatus(`${acc.label || acc.id}: ${detail}`, ok ? "ok" : "err");
      notice(ok ? `${acc.label || acc.id}: ${sub}` : `${acc.label || acc.id} test failed.`);
    } catch (err) {
      if (s !== getSession()) return;
      const msg = err.message || "Connection test failed.";
      pingResults.set(key, { ok: false, label: "test failed" });
      setStatus(`${acc.label || acc.id}: ${msg}`, "err");
      notice(msg);
    } finally {
      if (s === getSession()) {
        busy = false;
        render();
      }
    }
  }

  function buildTelegramForm(tg) {
    const form = el("form", null, "svc-form");
    form.autocomplete = "off";

    const tokIn = el("input");
    tokIn.type = "password";
    tokIn.autocomplete = "new-password";
    tokIn.placeholder = tg.configured ? "Leave blank to keep current token" : "123456:AA... from @BotFather";
    tokIn.required = !tg.configured;

    const uidIn = el("input");
    uidIn.type = "text";
    uidIn.inputMode = "numeric";
    uidIn.autocomplete = "off";
    uidIn.placeholder = "Your numeric Telegram user ID";
    uidIn.value = tg.allowed_user_id ? String(tg.allowed_user_id) : "";
    uidIn.required = true;

    const field = (lbl, ctrl) => {
      const l = el("label", lbl, "access-field");
      l.append(ctrl);
      return l;
    };

    const acts = el("div", null, "access-row-actions");
    const cancelBtn = el("button", "Cancel", "action");
    cancelBtn.type = "button";
    cancelBtn.onclick = () => { activeForm = null; render(); };
    const saveBtn = el("button", tg.configured ? "Save" : "Connect Telegram", "action accent");
    saveBtn.type = "submit";
    saveBtn.disabled = busy;
    acts.append(cancelBtn, saveBtn);

    form.append(
      caption("Stored locally in runtime/telegram.token (0600). Takes effect after node restart."),
      field("Bot token", tokIn),
      field("Your Telegram user ID", uidIn),
      acts
    );

    form.onsubmit = async e => {
      e.preventDefault();
      const uid = Number.parseInt(uidIn.value.trim(), 10);
      if (!Number.isFinite(uid) || uid <= 0) {
        setStatus("Enter a positive numeric Telegram user ID.", "err");
        render();
        return;
      }
      const payload = { allowed_user_id: uid, enabled: true };
      const tok = tokIn.value.trim();
      tokIn.value = "";
      if (tok) payload.bot_token = tok;
      await saveTelegram(payload, tg.configured ? "Telegram settings updated." : "Telegram connected.");
    };
    return form;
  }

  function buildServiceForm(wb, spec, existingAccount = null) {
    const form = el("form", null, "svc-form");
    form.autocomplete = "off";

    const isEdit = Boolean(existingAccount);
    const deployments = Array.isArray(spec.deployments) && spec.deployments.length ? spec.deployments : null;
    let depIdx = 0;
    if (deployments && existingAccount) {
      const foundIdx = deployments.findIndex(d => d.provider === existingAccount.provider);
      if (foundIdx >= 0) depIdx = foundIdx;
      else if (deployments.length > 1 && existingAccount.base_url && !deployments[0].defaultUrl) depIdx = 0;
    }

    const depWrap = el("div", null, "svc-deploy-row");
    const fieldsSlot = el("div", null, "access-subfields");

    const labelIn = el("input");
    labelIn.type = "text";
    labelIn.maxLength = 64;
    labelIn.placeholder = spec.name;
    labelIn.value = existingAccount?.label || "";

    const urlIn = el("input");
    urlIn.type = "text";
    urlIn.spellcheck = false;
    urlIn.required = true;

    const caIn = el("input");
    caIn.type = "text";
    caIn.spellcheck = false;
    caIn.placeholder = "/etc/ssl/certs/corp-ca.pem (optional)";
    caIn.value = existingAccount?.ca_bundle || "";

    const domainAccounts = (wb.workstation_accounts || []).filter(a => a.domain === spec.domain);
    const defaultChk = el("input");
    defaultChk.type = "checkbox";
    defaultChk.checked = existingAccount ? Boolean(existingAccount.default) : domainAccounts.length === 0;
    const defaultLbl = el("label", null, "access-inline-check");
    defaultLbl.append(defaultChk, `Default ${spec.domain} account`);

    const authSel = el("select");
    const credInputs = {};
    const credBox = el("div", null, "access-subfields");

    function curDep() {
      return deployments ? deployments[depIdx] : spec;
    }

    function curAuthTypes() {
      const dep = curDep();
      return dep.authTypes || spec.authTypes || ["bearer"];
    }

    function field(lbl, ctrl) {
      const l = el("label", lbl, "access-field");
      l.append(ctrl);
      return l;
    }

    function rebuildCredFields() {
      credBox.replaceChildren();
      for (const k of Object.keys(credInputs)) delete credInputs[k];
      const dep = curDep();
      const t = authSel.value;
      const addIn = (key, lbl, ph, secret = true) => {
        const inp = el("input");
        inp.type = secret ? "password" : "text";
        inp.autocomplete = secret ? "new-password" : "off";
        inp.spellcheck = false;
        inp.placeholder = isEdit && secret ? "Leave blank to keep current secret" : ph;
        inp.required = !isEdit;
        credInputs[key] = inp;
        credBox.append(field(lbl, inp));
      };
      if (t === "bearer") {
        addIn("token", dep.tokenLabel || spec.tokenLabel || "API key / Bearer token", dep.tokenPlaceholder || spec.tokenPlaceholder || "API key or token", true);
      } else if (t === "header") {
        if (!dep.headerName && !spec.headerName) {
          addIn("header", "Header name", "X-API-Key", false);
        }
        addIn("token", dep.tokenLabel || spec.tokenLabel || "API key / Header value", dep.tokenPlaceholder || spec.tokenPlaceholder || "API key", true);
      } else if (t === "basic") {
        addIn("username", dep.userLabel || spec.userLabel || "Username / Email", "user@example.com", false);
        addIn("password", dep.passLabel || spec.passLabel || "Password / API token", "Password or API token", true);
      } else if (t === "rocketchat") {
        addIn("user_id", "User ID", "Rocket.Chat user ID", false);
        addIn("token", "Auth token", "Rocket.Chat personal access token", true);
      }
    }

    function rebuildBody() {
      fieldsSlot.replaceChildren();
      const dep = curDep();
      const fixedUrl = dep.defaultUrl || (!deployments ? spec.defaultUrl : "");
      if (existingAccount?.base_url) {
        urlIn.value = existingAccount.base_url;
      } else if (fixedUrl) {
        urlIn.value = fixedUrl;
      } else {
        urlIn.value = "";
      }
      urlIn.placeholder = dep.urlPlaceholder || spec.urlPlaceholder || "https://service.example.com";

      if (!fixedUrl || isEdit) {
        fieldsSlot.append(field("Server URL", urlIn));
      }

      const types = curAuthTypes();
      authSel.replaceChildren();
      const labels = {
        bearer: "API key (Bearer token)",
        header: "Custom header (e.g. X-API-Key)",
        basic: "Username & password",
        rocketchat: "Rocket.Chat User ID + Token",
        none: "No auth",
      };
      for (const t of types) authSel.add(new Option(labels[t] || t, t));
      if (existingAccount?.credential_type && types.includes(existingAccount.credential_type)) {
        authSel.value = existingAccount.credential_type;
      }
      if (types.length > 1) {
        fieldsSlot.append(field("Authentication", authSel));
      }
      rebuildCredFields();
      fieldsSlot.append(credBox);

      if (dep.showCa || (!deployments && spec.showCa) || existingAccount?.ca_bundle) {
        fieldsSlot.append(field("CA certificate (optional)", caIn));
      }

      fieldsSlot.append(field("Label (optional)", labelIn));
      if (isEdit || domainAccounts.length > 0) {
        fieldsSlot.append(defaultLbl);
      }
    }

    authSel.onchange = rebuildCredFields;

    if (deployments) {
      const seg = el("div", null, "seg");
      deployments.forEach((dep, idx) => {
        const b = el("button", dep.label, idx === depIdx ? "is-active" : "");
        b.type = "button";
        b.onclick = () => {
          depIdx = idx;
          for (const [i, child] of Array.from(seg.children).entries()) {
            child.classList.toggle("is-active", i === depIdx);
          }
          rebuildBody();
        };
        seg.append(b);
      });
      depWrap.append(el("span", "Hosting", "svc-deploy-lbl"), seg);
      form.append(depWrap);
    }

    rebuildBody();

    const acts = el("div", null, "access-row-actions");
    const cancelBtn = el("button", "Cancel", "action");
    cancelBtn.type = "button";
    cancelBtn.onclick = () => { activeForm = null; render(); };
    const submitBtn = el("button", isEdit ? "Save" : `Connect ${spec.name}`, "action accent");
    submitBtn.type = "submit";
    submitBtn.disabled = busy;
    acts.append(cancelBtn, submitBtn);

    if (isEdit) {
      const delBtn = el("button", "Disconnect", "action danger");
      delBtn.type = "button";
      delBtn.onclick = () => {
        askInlineConfirm(
          `del:${existingAccount.id}`,
          `Disconnect "${existingAccount.label || existingAccount.id}"?`,
          "Removes this account from workstation.toml and deletes its unused credential file.",
          "Disconnect",
          () => callAccount(wb.id, { action: "delete", account: existingAccount.id }, `Disconnected ${existingAccount.label || existingAccount.id}.`)
        );
      };
      acts.append(delBtn);
    }

    form.append(
      fieldsSlot,
      caption("Credentials are saved write-only (0600) in .creds/ and never shown back."),
      acts
    );
    if (isEdit) {
      const delBox = renderConfirmFor(`del:${existingAccount.id}`);
      if (delBox) form.append(delBox);
    }

    form.onsubmit = async e => {
      e.preventDefault();
      const dep = curDep();
      const provider = dep.provider || spec.providers[0];
      const baseUrl = (urlIn.value || dep.defaultUrl || spec.defaultUrl || "").trim();
      const label = labelIn.value.trim() || spec.name;
      const accountId = existingAccount
        ? existingAccount.id
        : uniqueAccountId(slugifyId(labelIn.value.trim() || spec.key, spec.key), wb.workstation_accounts);

      const authType = authSel.value || curAuthTypes()[0];
      let cred = null;
      const vals = {};
      let anyCredInput = false;
      for (const [k, inp] of Object.entries(credInputs)) {
        const v = inp.value.trim();
        inp.value = "";
        vals[k] = v;
        if (v) anyCredInput = true;
      }
      if (!isEdit || anyCredInput || authType === "none") {
        if (authType === "header") {
          cred = {
            type: "header",
            header: vals.header || dep.headerName || spec.headerName || "X-API-Key",
            token: vals.token || "",
          };
        } else if (authType === "none") {
          cred = { type: "none" };
        } else {
          cred = { type: authType, ...vals };
        }
      }

      const body = {
        action: "upsert",
        account: accountId,
        label,
        domain: spec.domain,
        provider,
        base_url: baseUrl,
        ca_bundle: caIn.value.trim(),
        mode: existingAccount?.mode || "read_only",
        enabled: existingAccount ? existingAccount.enabled !== false : true,
        default: Boolean(defaultChk.checked),
        auto_enable_skill: !isEdit,
      };
      if (cred) body.credential = cred;

      await callAccount(
        wb.id,
        body,
        isEdit ? `Updated ${label}.` : `Connected ${label}.`
      );
    };
    return form;
  }

  function buildCustomAddForm(wb, grp) {
    const form = el("form", null, "svc-form");
    form.autocomplete = "off";

    const protocolOptions = [
      {
        id: "custom",
        label: "Custom API (URL + API key)",
        provider: "custom",
        authTypes: ["bearer", "header", "basic", "none"],
        urlPlaceholder: "https://api.example.com",
      },
    ];
    for (const sp of [...grp.items, ...(grp.extraItems || [])]) {
      if (sp.isTelegramBot) continue;
      if (sp.deployments) {
        for (const dep of sp.deployments) {
          protocolOptions.push({
            id: `${sp.key}:${dep.id}`,
            label: `${sp.name} (${dep.label})`,
            provider: dep.provider,
            defaultUrl: dep.defaultUrl || "",
            urlPlaceholder: dep.urlPlaceholder || "https://service.example.com",
            authTypes: dep.authTypes || sp.authTypes || ["bearer"],
            headerName: dep.headerName || sp.headerName || "",
          });
        }
      } else {
        protocolOptions.push({
          id: sp.key,
          label: sp.name,
          provider: sp.providers[0],
          defaultUrl: sp.defaultUrl || "",
          urlPlaceholder: sp.urlPlaceholder || "https://service.example.com",
          authTypes: sp.authTypes || ["bearer"],
          headerName: sp.headerName || "",
        });
      }
    }

    const protoSel = el("select");
    for (const opt of protocolOptions) protoSel.add(new Option(opt.label, opt.id));

    const nameIn = el("input");
    nameIn.type = "text";
    nameIn.maxLength = 64;
    nameIn.required = true;
    nameIn.placeholder = `e.g. Custom ${grp.title}`;

    const urlIn = el("input");
    urlIn.type = "text";
    urlIn.spellcheck = false;
    urlIn.required = true;
    urlIn.placeholder = "https://api.example.com";

    const authSel = el("select");
    const credBox = el("div", null, "access-subfields");
    const credInputs = {};

    const caIn = el("input");
    caIn.type = "text";
    caIn.spellcheck = false;
    caIn.placeholder = "/etc/ssl/certs/corp-ca.pem (optional)";

    const field = (lbl, ctrl) => {
      const l = el("label", lbl, "access-field");
      l.append(ctrl);
      return l;
    };

    function curProto() {
      return protocolOptions.find(p => p.id === protoSel.value) || protocolOptions[0];
    }

    function rebuildCreds() {
      credBox.replaceChildren();
      for (const k of Object.keys(credInputs)) delete credInputs[k];
      const proto = curProto();
      const t = authSel.value;
      const addIn = (key, lbl, ph, secret = true) => {
        const inp = el("input");
        inp.type = secret ? "password" : "text";
        inp.autocomplete = secret ? "new-password" : "off";
        inp.spellcheck = false;
        inp.placeholder = ph;
        inp.required = true;
        credInputs[key] = inp;
        credBox.append(field(lbl, inp));
      };
      if (t === "bearer") {
        addIn("token", "API key / Bearer token", "API key or token", true);
      } else if (t === "header") {
        if (!proto.headerName) {
          const hdrIn = el("input");
          hdrIn.type = "text";
          hdrIn.value = "X-API-Key";
          hdrIn.placeholder = "X-API-Key";
          hdrIn.required = true;
          credInputs.header = hdrIn;
          credBox.append(field("Header name", hdrIn));
        }
        addIn("token", proto.headerName ? `Token (${proto.headerName})` : "API key", "API key", true);
      } else if (t === "basic") {
        addIn("username", "Username / Email", "user@example.com", false);
        addIn("password", "Password / API token", "Password or token", true);
      } else if (t === "rocketchat") {
        addIn("user_id", "User ID", "Rocket.Chat user ID", false);
        addIn("token", "Auth token", "Rocket.Chat token", true);
      }
    }

    function rebuildForProto() {
      const proto = curProto();
      urlIn.placeholder = proto.urlPlaceholder || "https://api.example.com";
      if (proto.defaultUrl) urlIn.value = proto.defaultUrl;
      else if (proto.id === "custom" && urlIn.value.startsWith("https://api.github.com")) urlIn.value = "";
      authSel.replaceChildren();
      const authLabels = {
        bearer: "API key (Bearer token)",
        header: proto.headerName ? `Header (${proto.headerName})` : "Custom header (X-API-Key)",
        basic: "Username & password",
        rocketchat: "Rocket.Chat User ID + Token",
        none: "No auth",
      };
      for (const t of proto.authTypes) authSel.add(new Option(authLabels[t] || t, t));
      rebuildCreds();
    }

    protoSel.onchange = rebuildForProto;
    authSel.onchange = rebuildCreds;
    rebuildForProto();

    const acts = el("div", null, "access-row-actions");
    const cancelBtn = el("button", "Cancel", "action");
    cancelBtn.type = "button";
    cancelBtn.onclick = () => { activeForm = null; render(); };
    const saveBtn = el("button", "Connect", "action accent");
    saveBtn.type = "submit";
    saveBtn.disabled = busy;
    acts.append(cancelBtn, saveBtn);

    form.append(
      field("Service name", nameIn),
      field("Server URL", urlIn),
      field("API / Type", protoSel),
      field("Authentication", authSel),
      credBox,
      field("CA certificate (optional)", caIn),
      caption("Credentials are saved write-only (0600) in .creds/ and never shown back."),
      acts
    );

    form.onsubmit = async e => {
      e.preventDefault();
      const proto = curProto();
      const label = nameIn.value.trim();
      const accountId = uniqueAccountId(slugifyId(label, proto.provider), wb.workstation_accounts);
      const authType = authSel.value || proto.authTypes[0];
      const vals = {};
      for (const [k, inp] of Object.entries(credInputs)) {
        vals[k] = inp.value.trim();
        inp.value = "";
      }
      let cred = null;
      if (authType === "none") {
        cred = { type: "none" };
      } else if (authType === "header") {
        cred = { type: "header", header: vals.header || proto.headerName || "X-API-Key", token: vals.token || "" };
      } else {
        cred = { type: authType, ...vals };
      }
      await callAccount(
        wb.id,
        {
          action: "upsert",
          account: accountId,
          label,
          domain: grp.id,
          provider: proto.provider,
          base_url: urlIn.value.trim(),
          ca_bundle: caIn.value.trim(),
          mode: "read_only",
          enabled: true,
          default: !(wb.workstation_accounts || []).some(a => a.domain === grp.id),
          auto_enable_skill: true,
          credential: cred,
        },
        `Connected ${label}.`
      );
    };
    return form;
  }

  function findSpecForAccount(acc) {
    if (acc.provider === "custom") {
      return {
        key: "custom",
        name: acc.label || "Custom API",
        domain: acc.domain,
        providers: ["custom"],
        authTypes: ["bearer", "header", "basic", "none"],
        showCa: true,
      };
    }
    for (const grp of SERVICE_CATALOG) {
      for (const item of [...grp.items, ...(grp.extraItems || [])]) {
        if (!item.isTelegramBot && item.domain === acc.domain && item.providers?.includes(acc.provider)) {
          return item;
        }
      }
    }
    return {
      key: acc.provider,
      name: acc.label || acc.provider,
      domain: acc.domain,
      providers: [acc.provider],
      authTypes: ["bearer", "header", "basic", "none"],
      showCa: true,
    };
  }

  function renderConnectedRow(wb, spec, acc) {
    const wrap = el("div", null, "svc-entry");
    const row = el("div", null, "svc-row");

    const left = el("div", null, "svc-left");
    const dot = el("i", null, "led");
    const isOn = acc.enabled !== false;
    const ping = pingResults.get(`${wb.id}:${acc.id}`);
    dot.dataset.state = !isOn
      ? "2"
      : acc.credential_issue
        ? "3"
        : ping
          ? (ping.ok ? "0" : "3")
          : acc.has_credential ? "0" : "1";

    const txt = el("div", null, "svc-txt");
    txt.append(el("span", acc.label || spec.name, "svc-name"));
    const subParts = [];
    if (acc.base_url) subParts.push(shortHost(acc.base_url));
    if (acc.default && (wb.workstation_accounts || []).filter(a => a.domain === acc.domain).length > 1) {
      subParts.push("default");
    }
    if (!acc.has_credential) subParts.push("no token");
    else if (acc.credential_issue) subParts.push(acc.credential_issue);
    else if (ping?.label) subParts.push(ping.label);
    if (subParts.length) txt.append(el("span", subParts.join(" · "), "svc-sub"));
    left.append(dot, txt);

    const right = el("div", null, "svc-right");

    // Compact mode selector (Read / Draft / Write)
    const modeSel = el("select", null, "svc-mode");
    modeSel.setAttribute("aria-label", `${acc.label || acc.id} access mode`);
    for (const [val, lbl] of Object.entries(MODE_LABELS)) {
      modeSel.add(new Option(lbl, val));
    }
    modeSel.value = acc.mode || "read_only";
    modeSel.disabled = busy;
    modeSel.onchange = () => {
      const next = modeSel.value;
      const prev = acc.mode || "read_only";
      if (next === prev) return;
      if (MODE_RANK[next] > MODE_RANK[prev]) {
        const key = `mode:${acc.id}`;
        askInlineConfirm(
          key,
          `Allow ${MODE_LABELS[next]} on ${acc.label || acc.id}?`,
          next === "read_write"
            ? "Permits direct creating, editing, or deleting items in this service."
            : "Permits creating preview or remote draft items in this service.",
          `Allow ${MODE_LABELS[next]}`,
          () => callAccount(
            wb.id,
            { action: "set_mode", account: acc.id, mode: next, confirm_relax: true },
            `${acc.label || acc.id} set to ${MODE_LABELS[next]}.`,
            key
          )
        );
      } else {
        callAccount(
          wb.id,
          { action: "set_mode", account: acc.id, mode: next },
          `${acc.label || acc.id} set to ${MODE_LABELS[next]}.`
        );
      }
    };

    const testBtn = el("button", "Test", "action svc-edit");
    testBtn.type = "button";
    testBtn.disabled = busy || !isOn || !acc.has_credential;
    testBtn.title = "Run live read-only ping against this service";
    testBtn.onclick = () => testAccount(wb.id, acc);

    const editBtn = el("button", "Edit", "action svc-edit");
    editBtn.type = "button";
    editBtn.onclick = () => {
      const same = activeForm?.kind === "edit" && activeForm.accountId === acc.id;
      activeForm = same ? null : { kind: "edit", accountId: acc.id, wbId: wb.id, spec };
      pendingConfirm = null;
      render();
    };

    const toggle = makeToggle(isOn, busy, `Toggle ${acc.label || acc.id}`, next => {
      callAccount(
        wb.id,
        { action: "set_mode", account: acc.id, enabled: next },
        `${acc.label || acc.id} ${next ? "enabled" : "paused"}.`
      );
    });

    right.append(modeSel, testBtn, editBtn, toggle);
    row.append(left, right);
    wrap.append(row);

    const confirmBox = renderConfirmFor(`mode:${acc.id}`);
    if (confirmBox) wrap.append(confirmBox);

    if (activeForm?.kind === "edit" && activeForm.accountId === acc.id) {
      wrap.append(buildServiceForm(wb, spec, acc));
    }
    return wrap;
  }

  function render() {
    if (!host) return;
    host.replaceChildren();
    const s = getSession();
    if (!s?.online) {
      host.append(caption("Link a node to connect messengers, wikis, trackers, mail, and code services."));
      return;
    }
    const snap = getSnapshot();
    if (!snap) {
      host.append(caption("Loading services…"));
      return;
    }

    if (statusMsg) {
      host.append(el("p", statusMsg, "status-note" + (statusKind ? " " + statusKind : "")));
    }

    if (pendingConfirm?.key.startsWith("acc:")) {
      host.append(renderConfirmFor(pendingConfirm.key));
    }

    const wb = findWorkstationWb(snap);
    const accounts = wb?.workstation_accounts || [];
    const tg = snap.telegram || {};

    for (const grp of SERVICE_CATALOG) {
      const card = el("section", null, "access-card svc-group");
      const head = el("div", null, "svc-group-head");
      head.append(el("h3", grp.title));

      if (wb) {
        const plusBtn = el("button", "+", "action svc-plus");
        plusBtn.type = "button";
        plusBtn.title = `Add custom ${grp.title.toLowerCase()} service`;
        plusBtn.setAttribute("aria-label", `Add custom ${grp.title} service`);
        plusBtn.onclick = () => {
          const same = activeForm?.kind === "add_custom" && activeForm.groupId === grp.id;
          activeForm = same ? null : { kind: "add_custom", groupId: grp.id };
          pendingConfirm = null;
          render();
        };
        head.append(plusBtn);
      }
      card.append(head);

      const matchedAccountIds = new Set();

      for (const item of grp.items) {
        if (item.isTelegramBot) {
          const wrap = el("div", null, "svc-entry");
          const row = el("div", null, "svc-row");
          const left = el("div", null, "svc-left");
          const dot = el("i", null, "led");
          dot.dataset.state = tg.configured ? (tg.enabled ? "0" : "2") : "2";
          const txt = el("div", null, "svc-txt");
          txt.append(el("span", "Telegram", "svc-name"));
          txt.append(
            el(
              "span",
              tg.configured ? `EVI bot · user ${tg.allowed_user_id || ""}` : item.hint,
              "svc-sub"
            )
          );
          left.append(dot, txt);

          const right = el("div", null, "svc-right");
          if (tg.configured) {
            const editBtn = el("button", "Edit", "action svc-edit");
            editBtn.type = "button";
            editBtn.onclick = () => {
              activeForm = activeForm?.kind === "telegram" ? null : { kind: "telegram" };
              render();
            };
            const toggle = makeToggle(Boolean(tg.enabled), busy, "Toggle Telegram bot", next => {
              saveTelegram({ enabled: next }, next ? "Telegram enabled (restart node to apply)." : "Telegram disabled.");
            });
            right.append(editBtn, toggle);
          } else {
            const connBtn = el("button", "Connect", "action");
            connBtn.type = "button";
            connBtn.onclick = () => {
              activeForm = activeForm?.kind === "telegram" ? null : { kind: "telegram" };
              render();
            };
            right.append(connBtn);
          }
          row.append(left, right);
          wrap.append(row);
          if (activeForm?.kind === "telegram") {
            wrap.append(buildTelegramForm(tg));
          }
          card.append(wrap);
          continue;
        }

        if (!wb) continue;

        const matching = accounts.filter(a => a.domain === item.domain && item.providers?.includes(a.provider));
        if (matching.length) {
          for (const acc of matching) {
            matchedAccountIds.add(acc.id);
            card.append(renderConnectedRow(wb, item, acc));
          }
        } else {
          const wrap = el("div", null, "svc-entry");
          const row = el("div", null, "svc-row");
          const left = el("div", null, "svc-left");
          const dot = el("i", null, "led");
          dot.dataset.state = "2";
          const txt = el("div", null, "svc-txt");
          txt.append(el("span", item.name, "svc-name"));
          if (item.deployments) {
            txt.append(el("span", item.deployments.map(d => d.label).join(" / "), "svc-sub"));
          }
          left.append(dot, txt);

          const connBtn = el("button", "Connect", "action");
          connBtn.type = "button";
          connBtn.onclick = () => {
            const same = activeForm?.kind === "connect" && activeForm.key === item.key && activeForm.groupId === grp.id;
            activeForm = same ? null : { kind: "connect", key: item.key, groupId: grp.id, spec: item };
            pendingConfirm = null;
            render();
          };
          row.append(left, connBtn);
          wrap.append(row);

          if (activeForm?.kind === "connect" && activeForm.key === item.key && activeForm.groupId === grp.id) {
            wrap.append(buildServiceForm(wb, item, null));
          }
          card.append(wrap);
        }
      }

      // Render any extra connected accounts in this domain (e.g. GitHub Issues, GitLab Issues, extra accounts)
      if (wb) {
        const extraConnected = accounts.filter(a => a.domain === grp.id && !matchedAccountIds.has(a.id));
        for (const acc of extraConnected) {
          card.append(renderConnectedRow(wb, findSpecForAccount(acc), acc));
        }

        // "+" opens direct custom URL + API-key form (with protocol selector defaulting to Custom API)
        if (activeForm?.kind === "add_custom" && activeForm.groupId === grp.id) {
          card.append(buildCustomAddForm(wb, grp));
        }
      } else if (grp.id !== "chat") {
        card.append(caption("Mount EVI-workstation in Workbenches to connect these services."));
      }

      host.append(card);
    }

    if (!wb) {
      const mountNote = el("div", null, "access-row-actions");
      const openWbBtn = el("button", "Open Workbenches", "action");
      openWbBtn.type = "button";
      openWbBtn.onclick = () => onOpenWorkbenches?.();
      mountNote.append(caption("Need Jira, Wiki, Mail, or Code connectors?"), openWbBtn);
      host.append(mountNote);
    }
  }

  return {
    render,
    clear() {
      busy = false;
      activeForm = null;
      pendingConfirm = null;
      pingResults.clear();
      statusMsg = "";
      statusKind = "";
      render();
    },
  };
}
