// Pure safe renderers for structured evi.workstation.v1 envelopes, Draft Previews,
// and 3-layer Anti-Blind-Approve reflection diffs. Zero innerHTML usage.
import { el, icon, notice, safeHttpsUrl } from "./dom.js";

export function parseWorkstationEnvelope(raw) {
  if (!raw) return null;
  if (typeof raw === "object") {
    return raw.schema === "evi.workstation.v1" && Array.isArray(raw.items) ? raw : null;
  }
  if (typeof raw !== "string") return null;
  let trimmed = raw.trim();
  if (trimmed.startsWith("<untrusted_external_data")) {
    const gt = trimmed.indexOf(">");
    const close = trimmed.lastIndexOf("</untrusted_external_data>");
    if (gt !== -1 && close > gt) trimmed = trimmed.slice(gt + 1, close).trim();
  }
  if (!trimmed.startsWith("{")) return null;
  try {
    const obj = JSON.parse(trimmed);
    if (obj && obj.schema === "evi.workstation.v1" && Array.isArray(obj.items)) return obj;
  } catch { /* Truncated preview or plain text. */ }
  return null;
}

function badgeClass(text) {
  const lower = String(text || "").toLowerCase();
  if (["ok", "ready", "online", "done", "merged", "approved"].includes(lower)) return "pill ok";
  if (["draft", "needs_approval", "warning", "pending", "review", "in progress"].includes(lower)) return "pill warn";
  if (/(missing_creds|tls_error|auth_error|network_error|error|failed|blocked)/.test(lower)) return "pill err";
  return "pill";
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    notice("Copied to clipboard.");
  } catch {
    notice("Clipboard unavailable in this browser context.");
  }
}

export function renderWorkstationEnvelope(envelope, { onOpenItem } = {}) {
  const wrap = el("div");
  const meta = el("div", null, "reader-meta");
  const isPartial = Boolean(envelope.meta?.partial || (envelope.meta?.account_errors && Object.keys(envelope.meta.account_errors).length));
  meta.append(
    el("span", envelope.domain || "workstation", "pill accent"),
    el("span", envelope.action || "result", "pill"),
    el("span", envelope.account || "all", "pill"),
    el(
      "span",
      envelope.ok === false ? "Error" : isPartial ? "Partial" : "OK",
      envelope.ok === false ? "pill err" : isPartial ? "pill warn" : "pill ok"
    )
  );
  if (envelope.truncated) meta.append(el("span", "Truncated", "pill warn"));
  wrap.append(meta);

  if (isPartial && envelope.meta?.account_errors) {
    const errEntries = Object.entries(envelope.meta.account_errors)
      .map(([acc, msg]) => `${acc}: ${msg}`)
      .join("; ");
    wrap.append(el("p", `Some accounts failed: ${errEntries}`, "status-note warn"));
  }

  if (!envelope.items.length) {
    wrap.append(el("p", "No items returned.", "caption"));
    return wrap;
  }

  for (const item of envelope.items) {
    if (!item || typeof item !== "object") continue;
    const isDraft = item.extra?.draft === true && item.extra?.sent === false;
    const card = el("article", null, isDraft ? "ws-card draft-card" : "ws-card");
    const head = el("div", null, "ws-card-head");
    const titleText = String(item.title || item.id || "Untitled item");
    const safeUrl = safeHttpsUrl(item.url);

    if (safeUrl) {
      const a = el("a", titleText, "ws-card-title");
      a.href = safeUrl;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      head.append(a);
    } else {
      head.append(el("span", titleText, "ws-card-title"));
    }

    const sub = [item.subtitle, item.author, item.ts, item.account].filter(Boolean).join(" · ");
    if (sub) head.append(el("small", sub));
    card.append(head);

    const badges = el("div", null, "ws-card-badges");
    if (isDraft) badges.append(el("span", "Draft Preview · Not Sent", "pill warn"));
    if (Array.isArray(item.badges)) {
      for (const b of item.badges) badges.append(el("span", String(b), badgeClass(b)));
    }
    if (badges.childElementCount) card.append(badges);

    if (item.snippet) {
      card.append(el("div", String(item.snippet), "ws-card-snippet"));
    }

    const actions = el("div", null, "ws-card-actions");
    const fullDraftText = item.extra?.proposed_body ?? item.extra?.body ?? null;
    if (isDraft || item.snippet || fullDraftText) {
      const copyBtn = el("button", null, "action");
      copyBtn.type = "button";
      const label = isDraft
        ? (item.extra?.preview_only && !fullDraftText ? "Copy preview" : fullDraftText ? "Copy draft" : "Copy preview")
        : "Copy text";
      copyBtn.append(icon("copy"), el("span", label));
      copyBtn.onclick = () => copyText(String(fullDraftText ?? item.snippet ?? titleText));
      actions.append(copyBtn);
    }
    if (safeUrl) {
      const openLink = el("a", "Open link ↗", "action");
      openLink.href = safeUrl;
      openLink.target = "_blank";
      openLink.rel = "noopener noreferrer";
      actions.append(openLink);
    }
    if (onOpenItem) {
      const inspectBtn = el("button", "Inspect in stage", "action");
      inspectBtn.type = "button";
      inspectBtn.onclick = () => onOpenItem(item, envelope);
      actions.append(inspectBtn);
    }
    if (actions.childElementCount) card.append(actions);
    wrap.append(card);
  }
  return wrap;
}

export function renderDiffReviewer(diff, { onApprove, onReject, onRevise }) {
  const frag = document.createDocumentFragment();
  frag.append(el("h3", diff.target || diff.id));

  const rawDiff = String(diff.unified_diff || diff.new_content || "").replace(/\n$/, "");
  const lines = rawDiff.split("\n");
  let adds = 0;
  let dels = 0;
  for (const line of lines) {
    if (line.startsWith("+") && !line.startsWith("+++")) adds++;
    else if (line.startsWith("-") && !line.startsWith("---")) dels++;
  }

  // Layer 1: Summary & capability header
  const meta = el("div", null, "reader-meta");
  meta.append(
    el("span", diff.stale ? "Stale · Base changed" : "Pending review", diff.stale ? "pill err" : "pill warn"),
    el("span", diff.category || "reflection", "pill accent")
  );
  if (diff.unified_diff) meta.append(el("span", `+${adds} / -${dels}`, "pill"));
  if (diff.created_at) meta.append(el("span", diff.created_at));
  frag.append(meta);

  if (diff.rationale) frag.append(el("p", diff.rationale));
  if (Array.isArray(diff.evidence) && diff.evidence.length) {
    frag.append(el("p", "Evidence: " + diff.evidence.join(", "), "caption"));
  }

  const isSoul = diff.target === "identity/SOUL.md";
  const isExecBoundary = isSoul || String(diff.target || "").startsWith("skills/");
  if (isExecBoundary) {
    const banner = el("div", null, "boundary-banner");
    banner.append(
      el("strong", isSoul ? "Identity boundary · SOUL.md" : "Elevated capability boundary"),
      el(
        "p",
        isSoul
          ? "Modifying identity/SOUL.md changes core behavioral directives. Explicit confirmation is required before applying."
          : "This proposal touches a skill target. Review every line carefully before applying."
      )
    );
    frag.append(banner);
  }

  // Layer 2: Structured line-numbered diff body (pure textContent)
  const body = el("div", null, "diff-body");
  lines.forEach((line, idx) => {
    let cls = "diff-line";
    if (diff.unified_diff) {
      if (line.startsWith("@@")) cls += " hunk";
      else if (line.startsWith("+") && !line.startsWith("+++")) cls += " add";
      else if (line.startsWith("-") && !line.startsWith("---")) cls += " del";
    }
    const row = el("div", null, cls);
    row.append(el("span", String(idx + 1), "ln"), el("span", line));
    body.append(row);
  });
  frag.append(body);

  // Layer 3: Sticky action footer (strictly NO autofocus on Approve)
  const footer = el("div", null, "sticky-actions");
  let soulCheckbox = null;
  if (isSoul) {
    const gate = el("label", null, "soul-gate");
    soulCheckbox = el("input");
    soulCheckbox.type = "checkbox";
    gate.append(soulCheckbox, el("span", "Confirm editing identity/SOUL.md (required)"));
    footer.append(gate);
  }

  const statusLine = el("p", "", "status-note");
  const rejectBtn = el("button", "Reject", "action danger");
  rejectBtn.type = "button";
  const reviseBtn = el("button", "Ask to revise", "action");
  reviseBtn.type = "button";
  const approveBtn = el("button", "Approve & Apply", "action ok");
  approveBtn.type = "button";
  approveBtn.disabled = Boolean(diff.stale || isSoul);

  if (soulCheckbox) {
    soulCheckbox.onchange = () => {
      approveBtn.disabled = Boolean(diff.stale) || !soulCheckbox.checked;
    };
  }

  const setBusy = busy => {
    rejectBtn.disabled = busy;
    reviseBtn.disabled = busy;
    approveBtn.disabled = busy || Boolean(diff.stale) || (isSoul && !soulCheckbox?.checked);
  };

  rejectBtn.onclick = async () => {
    setBusy(true);
    statusLine.textContent = "Rejecting proposal…";
    try {
      await onReject(diff.id);
    } catch (err) {
      statusLine.className = "status-note err";
      statusLine.textContent = err.message;
      setBusy(false);
    }
  };

  reviseBtn.onclick = () => onRevise(diff);

  approveBtn.onclick = async () => {
    setBusy(true);
    statusLine.textContent = "Applying verified patch…";
    try {
      await onApprove(diff.id, Boolean(soulCheckbox?.checked));
    } catch (err) {
      statusLine.className = "status-note err";
      statusLine.textContent = err.message;
      setBusy(false);
    }
  };

  footer.append(rejectBtn, reviseBtn, approveBtn, statusLine);
  frag.append(footer);
  return frag;
}
