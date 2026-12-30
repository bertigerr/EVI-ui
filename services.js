// Active Space — Services & Connectors settings controller.
// Choose a provider first. Account storage and a live connection test are separate actions.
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
        hint: "Find messages and channels",
        help: "Open My Account → Personal Access Tokens in Rocket.Chat. Create a token and copy both the user ID and the token.",
        domain: "chat",
        providers: ["rocketchat"],
        urlPlaceholder: "https://chat.example.com",
        showCa: true,
        authTypes: ["rocketchat"],
      },
      {
        key: "slack",
        name: "Slack",
        help: "Open your Slack app’s OAuth & Permissions page and copy the installed bot or user token.",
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
        name: "Telegram Bot API",
        hint: "Use a bot as a chat connector",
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
        help: "Copy the integration token from your Notion integration settings. Share the pages you need with that integration.",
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
        hint: "Search and read wiki pages",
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
        hint: "Find issues and track their status",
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
        help: "In GitHub, open Settings → Developer settings → Personal access tokens.",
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
        help: "In GitLab, open Edit profile → Access tokens and create a personal access token.",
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
        help: "Use a Microsoft Graph access token with mail permissions, not your Microsoft password.",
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
        help: "Use a Google OAuth access token with Gmail read access, not your Google password.",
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
        help: "Use your mail provider’s secure IMAP address and an app password if required.",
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
        key: "bitbucket_dc",
        name: "Bitbucket Server / DC",
        domain: "code",
        providers: ["bitbucket_dc"],
        urlPlaceholder: "https://git.example.org/bitbucket",
        authTypes: ["bearer", "basic"],
        tokenLabel: "Personal access token",
        help: "Use the site URL, including any base path but not /rest. Create a token in your Bitbucket account settings.",
        showCa: true,
      },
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
        help: "In GitHub, open Settings → Developer settings → Personal access tokens.",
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
        help: "In GitLab, open Edit profile → Access tokens and create a personal access token.",
      },
    ],
  },
];

const services = SERVICE_CATALOG.flatMap(group => group.items.concat(group.extraItems || []));
const priority = ["confluence", "jira", "rocketchat"];
const catalog = [
  ...priority.map(key => services.find(spec => spec.key === key)),
  ...services.filter(spec => !priority.includes(spec.key)),
];

function customService(domain, name, provider = "custom") {
  return {
    key: provider, name, domain, providers: [provider],
    authTypes: ["bearer", "header", "basic", "none"], showCa: true,
  };
}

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
  let activeForm = null;
  let cartridgeForm = null;
  let pendingConfirm = null; // { key, title, detail, actionLabel, danger, onConfirm }
  const pingResults = new Map(); // `${wbId}:${accId}` -> { ok, label }
  let statusMsg = "";
  let statusKind = "";
  let busy = false;

  function setStatus(msg, kind = "") {
    statusMsg = msg || "";
    statusKind = kind || "";
  }

  function dismiss() {
    activeForm = null;
    cartridgeForm = null;
    pendingConfirm = null;
    host.replaceChildren();
    if (!busy) setStatus("");
  }

  function showCatalog() {
    const key = activeForm?.spec.key;
    dismiss();
    render();
    const button = host.querySelector(`[data-provider="${CSS.escape(key)}"]`);
    (button || host.querySelector("button"))?.focus();
  }

  function openForm(spec, account = null) {
    setStatus("");
    pendingConfirm = null;
    activeForm = { spec, account, wbId: findWorkstationWb(getSnapshot())?.id };
    render();
    $("tuning").scrollTop = 0;
    host.querySelector("h3")?.focus({ preventScroll: true });
  }

  function findWorkstationWb(snap) {
    const wbs = Array.isArray(snap?.workbenches) ? snap.workbenches : [];
    return wbs.find(w => w.id === "workstation" && w.has_workstation_config) ||
      wbs.find(w => w.has_workstation_config) || null;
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
    cOk.onclick = () => {
      const { onConfirm } = pendingConfirm;
      pendingConfirm = null;
      onConfirm();
    };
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
    const submittedForm = activeForm;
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
      if (submittedForm) $("tuning").scrollTop = 0;
    } catch (err) {
      if (s !== getSession() || submittedForm !== activeForm) return;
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

  async function testAccount(wbId, acc, pingSkill = "workstation") {
    const s = getSession();
    if (!s?.online || busy) return;
    const key = `${wbId}:${acc.id}`;
    busy = true;
    setStatus(`Testing ${acc.label || acc.id}…`, "");
    render();
    try {
      const res = await s.api("skills/run", {
        workbench: wbId,
        skill: pingSkill,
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
      const ok = res?.ok !== false && env?.ok === true && item?.account === acc.id && item.extra?.ok === true;
      const sub = item?.subtitle || (ok ? "OK" : String(env?.error || res?.output || "Ping failed").slice(0, 140));
      const hints = {
        auth_error: "Access denied. Check your credentials and permissions, then try again.",
        tls_error: "Could not verify the server certificate. Check the URL and your organization’s CA certificate.",
        network_error: "Could not reach the server. Check your network and the service URL.",
      };
      const detail = ok ? sub : hints[item?.extra?.status] || sub;
      pingResults.set(key, { ok, label: ok ? "Connected" : "Test failed" });
      setStatus(ok ? `${acc.label || acc.id} connected. ${detail}` : `${acc.label || acc.id}: ${detail}`, ok ? "ok" : "err");
      notice(ok ? `${acc.label || acc.id}: ${sub}` : `${acc.label || acc.id} test failed.`);
    } catch (err) {
      if (s !== getSession()) return;
      const msg = err.message || "Connection test failed.";
      pingResults.set(key, { ok: false, label: "Test failed" });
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
    cancelBtn.onclick = showCatalog;
    const saveBtn = el("button", tg.configured ? "Save" : "Connect Telegram", "action accent");
    saveBtn.type = "submit";
    saveBtn.disabled = busy;
    acts.append(cancelBtn, saveBtn);

    form.append(
      caption("Create a bot with @BotFather. Only the Telegram user ID below can chat with EVI. Restart EVI after saving."),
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
      await saveTelegram(payload, "Telegram saved. Restart EVI to apply the change.");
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
      const foundIdx = deployments.findIndex(d => d.provider === existingAccount.provider &&
        (!d.defaultUrl || d.defaultUrl === existingAccount.base_url));
      if (foundIdx >= 0) depIdx = foundIdx;
    }

    const depWrap = el("div", null, "svc-deploy-row");
    const fieldsSlot = el("div", null, "access-subfields");

    const labelIn = el("input");
    labelIn.type = "text";
    labelIn.maxLength = 64;
    labelIn.placeholder = spec.name;
    labelIn.required = spec.key === "custom";
    labelIn.value = existingAccount?.label || "";

    const urlIn = el("input");
    urlIn.type = "url";
    urlIn.spellcheck = false;
    urlIn.required = true;
    urlIn.oninput = () => urlIn.setCustomValidity("");

    const caIn = el("input");
    caIn.type = "text";
    caIn.spellcheck = false;
    caIn.placeholder = "/etc/ssl/certs/company-ca.pem";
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
        inp.required = !isEdit || !existingAccount.has_credential || t !== existingAccount.credential_type;
        inp.oninput = () => inp.setCustomValidity("");
        credInputs[key] = inp;
        credBox.append(field(lbl, inp));
      };
      if (t === "bearer") {
        addIn("token", dep.tokenLabel || spec.tokenLabel || "Access token", dep.tokenPlaceholder || spec.tokenPlaceholder || "API key or token", true);
      } else if (t === "header") {
        if (!dep.headerName && !spec.headerName) {
          addIn("header", "Header name", "X-API-Key", false);
        }
        addIn("token", dep.tokenLabel || spec.tokenLabel || "API key / Header value", dep.tokenPlaceholder || spec.tokenPlaceholder || "API key", true);
      } else if (t === "basic") {
        addIn("username", dep.userLabel || spec.userLabel || "Username / Email", "user@example.com", false);
        addIn("password", dep.passLabel || spec.passLabel || "Password / API token", dep.passLabel || "Password or API token", true);
      } else if (t === "rocketchat") {
        addIn("user_id", "User ID", "Rocket.Chat user ID", false);
        addIn("token", "Personal access token", "Rocket.Chat token", true);
      }
      if (credInputs.token || credInputs.password) {
        credBox.append(el("small", "Already have a token file? Enter dotenv:///absolute/path/config.env#TOKEN instead of the secret. Use mode 0600 and no symlinks on the node.", "caption"));
      }
    }

    function rebuildBody() {
      fieldsSlot.replaceChildren();
      const dep = curDep();
      const fixedUrl = dep.defaultUrl || (!deployments ? spec.defaultUrl : "");
      urlIn.value = existingAccount?.base_url || fixedUrl || "";
      urlIn.setCustomValidity("");
      urlIn.placeholder = dep.urlPlaceholder || spec.urlPlaceholder || "https://service.example.com";

      if (spec.key === "custom") fieldsSlot.append(field("Service name", labelIn));
      if (!fixedUrl || isEdit) {
        fieldsSlot.append(field(spec.key === "imap" ? "IMAP server URL" : `${spec.name} URL`, urlIn));
      }
      if (spec.key === "confluence" || spec.key === "jira") {
        if (dep.id === "cloud") {
          const hint = caption("Use your site address, not a page or issue link. ");
          const link = el("a", "Create an Atlassian API token");
          link.href = "https://id.atlassian.com/manage-profile/security/api-tokens";
          link.target = "_blank";
          link.rel = "noopener noreferrer";
          hint.append(link);
          fieldsSlot.append(hint);
        } else {
          fieldsSlot.append(caption(`Use your ${spec.name} server address. Create a personal access token in your profile or choose username and password.`));
        }
      } else if (spec.help) {
        fieldsSlot.append(caption(spec.help));
      }

      const types = curAuthTypes();
      authSel.replaceChildren();
      const labels = {
        bearer: dep.id === "self_hosted" ? "Personal access token" : "API key (Bearer token)",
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

      const options = el("details", null, "svc-options");
      options.append(el("summary", "Account options"));
      if (spec.key !== "custom") options.append(field("Account name", labelIn));
      if (dep.showCa || existingAccount?.ca_bundle) {
        options.append(field("CA certificate path on this node", caIn));
      }
      if (isEdit || domainAccounts.length > 0) options.append(defaultLbl);
      fieldsSlot.append(options);
    }

    authSel.onchange = rebuildCredFields;

    if (deployments) {
      const seg = el("div", null, "seg");
      deployments.forEach((dep, idx) => {
        const b = el("button", dep.label, idx === depIdx ? "is-active" : "");
        b.type = "button";
        b.setAttribute("aria-pressed", String(idx === depIdx));
        b.onclick = () => {
          if (idx === depIdx) return;
          depIdx = idx;
          for (const [i, child] of Array.from(seg.children).entries()) {
            child.classList.toggle("is-active", i === depIdx);
            child.setAttribute("aria-pressed", String(i === depIdx));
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
    cancelBtn.onclick = showCatalog;
    const submitBtn = el("button", isEdit ? "Save changes" : `Save ${spec.name}`, "action accent");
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
      caption(isEdit
        ? "Leave all sign-in fields blank to keep your saved credentials."
        : `EVI saves credentials locally and requests access for the ${spec.domain} and workstation tools. This account starts read-only. Choose Test connection after saving to check access.`),
      acts
    );

    form.onsubmit = async e => {
      e.preventDefault();
      const dep = curDep();
      const provider = dep.provider || spec.providers[0];
      const baseUrl = (urlIn.value || dep.defaultUrl || spec.defaultUrl || "").trim();
      let url;
      try {
        url = new URL(baseUrl);
      } catch {
        urlIn.setCustomValidity("Enter the full server URL, including the protocol.");
        urlIn.reportValidity();
        return;
      }
      const allowedScheme = spec.key === "imap" ? url.protocol === "imaps:" :
        url.protocol === "https:" || (url.protocol === "http:" &&
          (["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) || existingAccount?.allow_insecure_http));
      if (!allowedScheme || !url.hostname || url.username || url.password || url.search || url.hash) {
        urlIn.setCustomValidity(spec.key === "imap" ? "Enter the server address starting with imaps://." :
          "Use the HTTPS server address without credentials, query parameters or a fragment.");
        urlIn.reportValidity();
        return;
      }
      const siteOnly = dep.id === "cloud" && (spec.key === "jira" || spec.key === "confluence");
      if (siteOnly && !/^\/(wiki\/?)?$/.test(url.pathname)) {
        urlIn.setCustomValidity(`Enter the site address only: ${url.origin}`);
        urlIn.reportValidity();
        return;
      }
      const label = labelIn.value.trim() || spec.name;
      const currentAccounts = findWorkstationWb(getSnapshot()).workstation_accounts || [];
      const accountId = existingAccount
        ? existingAccount.id
        : uniqueAccountId(slugifyId(labelIn.value.trim() || spec.key, spec.key), currentAccounts);

      const authType = authSel.value || curAuthTypes()[0];
      let cred = null;
      const vals = {};
      let anyCredInput = false;
      for (const [k, inp] of Object.entries(credInputs)) {
        vals[k] = inp.value.trim();
        if (vals[k]) anyCredInput = true;
      }
      for (const [k, inp] of Object.entries(credInputs)) {
        if (!vals[k] && (inp.required || anyCredInput)) {
          inp.setCustomValidity("Complete all sign-in fields.");
          inp.reportValidity();
          return;
        }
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
        base_url: siteOnly ? url.origin : baseUrl,
        ca_bundle: fieldsSlot.contains(caIn) ? caIn.value.trim() : "",
        mode: existingAccount?.mode || "read_only",
        enabled: existingAccount ? existingAccount.enabled !== false : true,
        default: !isEdit && !domainAccounts.length
          ? !currentAccounts.some(a => a.domain === spec.domain)
          : defaultChk.checked,
        auto_enable_skill: !isEdit,
      };
      if (cred) body.credential = cred;
      for (const input of Object.values(credInputs)) {
        if (input.type === "password") input.value = "";
      }

      await callAccount(
        wb.id,
        body,
        `${label} saved. Use Test connection to verify access.`
      );
    };
    return form;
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
          : acc.has_credential ? "2" : "1";

    const txt = el("div", null, "svc-txt");
    txt.append(el("span", acc.label || spec.name, "svc-name"));
    const subParts = [];
    if (acc.base_url) subParts.push(shortHost(acc.base_url));
    if (acc.default && (wb.workstation_accounts || []).filter(a => a.domain === acc.domain).length > 1) {
      subParts.push("default");
    }
    if (!isOn) subParts.push("Paused");
    else if (acc.credential_issue) subParts.push(acc.credential_issue);
    else if (!acc.has_credential) subParts.push("Add credentials");
    else subParts.push(ping?.label || "Not tested");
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

    const testBtn = el("button", "Test connection", "action svc-edit");
    testBtn.setAttribute("aria-label", `Test connection to ${acc.label || acc.id}`);
    testBtn.type = "button";
    testBtn.disabled = busy || !isOn || !acc.has_credential;
    testBtn.title = "Run live read-only ping against this service";
    testBtn.onclick = () => testAccount(wb.id, acc);

    const editBtn = el("button", "Edit", "action svc-edit");
    editBtn.type = "button";
    editBtn.disabled = busy;
    editBtn.setAttribute("aria-label", `Edit ${acc.label || acc.id}`);
    editBtn.onclick = () => openForm(spec, acc);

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

    return wrap;
  }

  async function callSetup(wb, svc, body, message) {
    const s = getSession();
    if (!s?.online || busy) return;
    busy = true;
    const submitted = cartridgeForm;
    setStatus("Saving service…");
    render();
    try {
      const result = await s.api(
        `workbenches/${encodeURIComponent(wb.id)}/setup/${encodeURIComponent(svc.id)}`,
        { revision: svc.revision, ...body }
      );
      if (s !== getSession()) return;
      if (result?.security) setSnapshot(result.security);
      else await loadSnapshot({ silent: true });
      if (s !== getSession()) return;
      pingResults.delete(`${wb.id}:${svc.account}`);
      cartridgeForm = null;
      pendingConfirm = null;
      setStatus(message, "ok");
      onSync();
    } catch (err) {
      if (s !== getSession()) return;
      // The account may have been saved before a permission step failed.
      await loadSnapshot({ silent: true });
      if (s !== getSession()) return;
      if (submitted === cartridgeForm) setStatus(err.message || "Service setup failed.", "err");
    } finally {
      if (s === getSession()) {
        busy = false;
        render();
      }
    }
  }

  function buildCartridgeForm(wb, svc) {
    const form = el("form", null, "svc-form");
    form.autocomplete = "off";
    form.append(caption(svc.description || ""));
    form.append(caption(`Trusted endpoint: ${svc.base_url} · ${svc.provider}`));
    const fields = {};
    for (const field of svc.fields || []) {
      const inp = el("input");
      inp.type = field.secret ? "password" : "text";
      inp.autocomplete = field.secret ? "new-password" : "off";
      inp.spellcheck = false;
      inp.required = true;
      const label = el("label", field.label, "access-field");
      label.append(inp);
      fields[field.key] = inp;
      form.append(label);
    }
    const grant = el("input");
    grant.type = "checkbox";
    grant.disabled = Boolean(getSnapshot()?.lock_ui_relaxations);
    const grantLabel = el("label", null, "access-inline-check");
    grantLabel.append(grant, `Allow host/network access for: ${(svc.skills || []).join(", ")}`);
    if (svc.special_auth) {
      if (svc.auth_type === "browser_sso") form.append(caption(
        "Sign in with the paired browser first. EVI checks that existing session without copying cookies."));
      if (svc.auth_type === "backoffice_session") form.append(caption(
        "Your password is used only for login; only the session is retained."));
      if (svc.auth_type === "looker_client_credentials") form.append(caption(
        "The API keys stay on this node. Temporary tokens are not stored."));
      form.append(caption("After connecting, allow each skill individually."));
    } else form.append(grantLabel, caption("New accounts start in Read mode. Credentials are stored on the node, not in chat."));
    const actions = el("div", null, "access-actions");
    const save = el("button", svc.special_auth ? "Connect and verify" : "Connect / save credential", "action accent");
    save.type = "submit";
    const cancel = el("button", "Cancel", "action");
    cancel.type = "button";
    cancel.onclick = () => { cartridgeForm = null; setStatus(""); render(); };
    actions.append(save, cancel);
    form.append(actions);
    form.onsubmit = ev => {
      ev.preventDefault();
      const cred = Object.fromEntries(Object.entries(fields).map(([k, inp]) => [k, inp.value]));
      for (const inp of Object.values(fields)) inp.value = "";
      callSetup(wb, svc, { credential: cred, confirm_brokers: !svc.special_auth && grant.checked },
        svc.special_auth ? "Connection verified. Grant the individual skills you need." :
          "Credentials saved. Test the connection before use.");
    };
    return form;
  }

  function renderCartridges(snap) {
    for (const wb of snap.workbenches || []) {
      if (!(wb.setup_services || []).length && !wb.setup_error) continue;
      host.append(el("h3", wb.name || wb.id));
      if (wb.setup_error) host.append(el("p", wb.setup_error, "status-note err"));
      for (const svc of wb.setup_services || []) {
        const key = `setup:${wb.id}:${svc.id}`;
        const acc = (wb.workstation_accounts || []).find(a => a.id === svc.account);
        const connected = svc.special_auth ? svc.status !== "not_connected" : Boolean(acc);
        const entry = el("div", null, "svc-entry");
        const row = el("div", null, "svc-row");
        const info = el("div", null, "svc-txt");
        const allGranted = (svc.skills || []).every(slug =>
          (wb.skills || []).some(sk => sk.ref === `${wb.id}/${slug}` && sk.access === "on"));
        const ping = pingResults.get(`${wb.id}:${svc.account}`);
        const labels = {
          not_connected: "Not connected", changed: "Endpoint/auth changed — disconnect first",
          disabled: "Paused", credentials_required: "Credential required", expired: "Session expired · sign in again",
          session_available: "Existing session available · verify before connecting",
          configured: svc.special_auth ? "Connected · tested per skill" : (ping?.label || "Credentials saved · not tested")
        };
        info.append(el("span", svc.title, "svc-name"),
          el("span", `${shortHost(svc.base_url)} · ${labels[svc.status] || svc.status}`, "svc-sub"));
        if (svc.status === "configured" && !allGranted) info.append(el("span", "Skill access not granted", "svc-sub"));
        const buttons = el("div", null, "svc-right");
        const button = (label, action, disabled = false) => {
          const b = el("button", label, "action svc-edit");
          b.type = "button";
          b.disabled = busy || disabled;
          b.onclick = action;
          buttons.append(b);
        };
        if (svc.status !== "changed") {
          if (svc.auth_type === "backoffice_session") button("Use existing session", () => callSetup(
            wb, svc, { action: "reuse_session" }, "Existing Backoffice session verified."
          ));
          button(svc.auth_type === "backoffice_session" ? "Sign in with password" :
            (connected ? (svc.special_auth ? "Reconnect" : "Replace credential") : "Connect"), () => {
            setStatus("");
            cartridgeForm = { wb, svc, form: null };
            render();
            host.querySelector("h3")?.focus();
          });
        }
        if (svc.special_auth && connected) {
          if (svc.status === "configured") {
            for (const slug of svc.skills || []) {
              const granted = (wb.skills || []).some(sk => sk.ref === `${wb.id}/${slug}` && sk.access === "on");
              const tested = (svc.tested_skills || []).includes(slug);
              info.append(el("span", `${slug} · ${granted ? "Allowed" : "Not allowed"} · ${tested ? "Verified" : "Not tested"}`, "svc-sub"));
              if (!granted) button(`Allow ${slug}`, () => askInlineConfirm(key, `Allow ${slug}?`,
                "Allow this skill to use its trusted host/network connector.", "Allow",
                () => callSetup(wb, svc, { action: "grant", skill: slug, confirm_brokers: true }, `${slug} allowed.`)),
                Boolean(snap.lock_ui_relaxations));
              else {
                button(`Test ${slug}`, () => callSetup(wb, svc, { action: "test", skill: slug }, `${slug} verified.`));
                button(`Revoke ${slug}`, () => callSetup(wb, svc, { action: "revoke", skill: slug }, `${slug} revoked.`));
              }
            }
          }
          button("Disconnect", () => askInlineConfirm(key, `Disconnect ${svc.title}?`,
            "Revoke all associated skills and remove the shared local connection.", "Disconnect",
            () => callSetup(wb, svc, { action: "disconnect" }, "Service disconnected.")));
        } else if (acc) {
          if (svc.status === "configured") {
            if (!allGranted) button("Allow skills", () => askInlineConfirm(key, "Allow cartridge skills?",
              `Host/network access: ${svc.skills.join(", ")}`, "Allow",
              () => callSetup(wb, svc, { action: "grant", confirm_brokers: true }, "Skill access granted.")),
              Boolean(snap.lock_ui_relaxations));
            if (svc.ping_skill) button("Test connection", () => testAccount(wb.id, acc, svc.ping_skill), !allGranted);
            else info.append(el("span", "No connection test declared", "svc-sub"));
            const mode = el("select", null, "svc-mode");
            mode.setAttribute("aria-label", `${svc.title} access mode`);
            for (const [value, label] of Object.entries(MODE_LABELS)) mode.add(new Option(label, value));
            mode.value = acc.mode;
            mode.disabled = busy;
            mode.onchange = () => {
              const next = mode.value;
              const save = () => callAccount(wb.id, {
                action: "set_mode", account: acc.id, mode: next, confirm_relax: true
              }, `${svc.title} mode saved.`);
              if (MODE_RANK[next] > MODE_RANK[acc.mode]) askInlineConfirm(key,
                `Allow ${MODE_LABELS[next]}?`, "This changes the service's allowed operations.", "Allow", save);
              else save();
            };
            buttons.append(mode);
          }
          button("Disconnect", () => askInlineConfirm(key, `Disconnect ${svc.title}?`,
            "Remove the account and its unshared local credential. Shared skill permissions remain independently managed.",
            "Disconnect", () => callSetup(wb, svc, { action: "disconnect" }, "Service disconnected.")));
        }
        row.append(info, buttons);
        entry.append(row);
        const confirmation = renderConfirmFor(key);
        if (confirmation) entry.append(confirmation);
        host.append(entry);
      }
    }
  }

  function render() {
    if (!host) return;
    const s = getSession();
    const snap = getSnapshot();
    const wb = findWorkstationWb(snap);
    if (activeForm && !activeForm.spec.isTelegramBot && activeForm.wbId !== wb?.id) dismiss();
    if (cartridgeForm) {
      const next = (snap?.workbenches || []).find(w => w.id === cartridgeForm.wb.id)
        ?.setup_services?.find(d => d.id === cartridgeForm.svc.id);
      if (!next || next.revision !== cartridgeForm.svc.revision) {
        cartridgeForm = null;
        setStatus("Service definition changed; review the new endpoint before entering credentials.", "err");
      }
    }
    if (s?.online && cartridgeForm?.form?.isConnected && !busy && !cartridgeForm.form.inert) return;
    if (s?.online && activeForm?.form?.isConnected && !activeForm.form.inert && !busy && !pendingConfirm) return;
    host.replaceChildren();
    if (!s?.online) {
      host.append(caption("Link a node to connect messengers, wikis, trackers, mail, and code services."));
      return;
    }
    if (!snap) {
      host.append(caption("Loading services…"));
      return;
    }

    if (statusMsg) {
      const note = el("p", statusMsg, "status-note" + (statusKind ? " " + statusKind : ""));
      note.setAttribute("role", statusKind === "err" ? "alert" : "status");
      host.append(note);
    }

    if (cartridgeForm) {
      const { wb: cartridge, svc } = cartridgeForm;
      const title = el("h3", `Connect ${svc.title}`);
      title.tabIndex = -1;
      cartridgeForm.form ??= buildCartridgeForm(cartridge, svc);
      cartridgeForm.form.inert = busy;
      host.append(title, cartridgeForm.form);
      return;
    }
    const declaredAccounts = new Set((wb?.setup_services || []).map(svc => svc.account));
    const accounts = (wb?.workstation_accounts || []).filter(a => !declaredAccounts.has(a.id));
    const tg = snap.telegram || {};
    if (activeForm && (wb || activeForm.spec.isTelegramBot)) {
      const { spec, account } = activeForm;
      const title = el("h3", `${account ? "Edit" : "Connect"} ${spec.name}`);
      title.tabIndex = -1;
      activeForm.form ??= spec.isTelegramBot ? buildTelegramForm(tg) : buildServiceForm(wb, spec, account);
      activeForm.form.inert = busy || Boolean(pendingConfirm);
      host.append(title, activeForm.form);
      if (pendingConfirm) {
        const confirm = renderConfirmFor(pendingConfirm.key);
        host.append(confirm);
        confirm.querySelector("button").focus();
      } else if (statusKind === "err") {
        $("tuning").scrollTop = 0;
      }
      return;
    }
    if (pendingConfirm?.key.startsWith("acc:")) host.append(renderConfirmFor(pendingConfirm.key));

    if (accounts.length || tg.configured) {
      host.append(el("h3", "Saved accounts"));
      if (tg.configured) {
        const row = el("div", null, "svc-row");
        const edit = el("button", "Edit Telegram", "action svc-edit");
        edit.disabled = busy;
        edit.onclick = () => openForm(catalog.find(item => item.isTelegramBot), tg);
        row.append(el("span", `Telegram · user ${tg.allowed_user_id}`, "svc-name"), edit,
          makeToggle(Boolean(tg.enabled), busy, "Toggle Telegram bot", next => {
            saveTelegram({ enabled: next }, "Telegram saved. Restart EVI to apply the change.");
          }));
        host.append(row);
      }
      for (const acc of accounts) {
        const spec = catalog.find(item =>
          item.domain === acc.domain && item.providers.includes(acc.provider)
        ) || customService(acc.domain, acc.label || acc.provider, acc.provider);
        host.append(renderConnectedRow(wb, spec, acc));
      }
    }

    renderCartridges(snap);
    host.append(el("h3", "Connect a service"));
    const list = el("div", null, "svc-catalog");
    for (const spec of catalog) {
      if (spec.isTelegramBot ? tg.configured : !wb) continue;
      const saved = accounts.some(acc => spec.domain === acc.domain && spec.providers.includes(acc.provider));
      const label = saved ? `Add another ${spec.name} account` : `Connect ${spec.name}`;
      const btn = el("button", null, "svc-choice");
      btn.type = "button";
      btn.dataset.provider = spec.key;
      btn.disabled = busy;
      btn.setAttribute("aria-label", label);
      btn.append(el("span", label));
      if (spec.hint) btn.append(el("span", spec.hint, "svc-sub"));
      btn.onclick = () => openForm(spec);
      list.append(btn);
    }
    host.append(list);

    if (wb) {
      const custom = el("details", null, "svc-options");
      custom.append(el("summary", "Connect a custom API"));
      const choices = el("div", null, "svc-pick-list");
      for (const group of SERVICE_CATALOG) {
        const btn = el("button", group.title, "action");
        btn.disabled = busy;
        btn.onclick = () => openForm(customService(group.id, `Custom ${group.title}`));
        choices.append(btn);
      }
      custom.append(choices);
      host.append(custom);
    } else {
      const open = el("button", "Open Workbenches", "action");
      open.onclick = () => onOpenWorkbenches?.();
      host.append(caption("To add Jira, Confluence, Rocket.Chat or other accounts, mount EVI-workstation in Workbenches."), open);
    }
  }

  return {
    render,
    dismiss,
    clear() {
      busy = false;
      activeForm = null;
      cartridgeForm = null;
      pendingConfirm = null;
      pingResults.clear();
      statusMsg = "";
      statusKind = "";
      render();
    },
  };
}
