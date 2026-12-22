import { link, nodeOrigin } from "./node.js";
import {
  byId as $, make, row, badge, working, notice, openDocument, refreshPanel, setLinked, focusChat
} from "./workspace.js";

let session = null;
const thread = $("thread");
const draft = $("draft");
const percent = n => Number.isFinite(n) ? String(Math.round(n * 10) / 10) : "—";
const caption = text => make("p", text, "caption");

function controls() {
  const s = session;
  const online = Boolean(s?.online);
  const busy = Boolean(s?.turn);
  const state = s?.state;
  const phase = online ? "Live" : state ? "Reconnecting" : s ? "Connecting" : "Offline";
  $("node").textContent = online ? s.label : phase;
  $("node").title = s?.origin || "Node settings";
  $("location").textContent = s?.origin || "No session";
  $("stream").textContent = phase;
  $("status").textContent = state ? phase + " · EVI " + state.version : phase;
  $("connectors").hidden = !state;
  $("telegram").textContent = !state ? "" : state.telegram_enabled ? "Enabled" : "Disabled";
  $("leave").textContent = s ? "Disconnect" : "Link node";
  $("stream-lamp").className = online ? "ok" : s ? "wait" : "";
  $("model-lamp").className = online ? (state.hard_oom_active || state.soft_rotate_due ? "wait" : "ok") : "";
  $("mount-lamp").className = online && state.mounts.length ? "ok" : "";
  $("link").disabled = Boolean(s);
  $("link").firstChild.textContent = s ? "Connecting… " : "Link node ";
  $("address").disabled = $("token").disabled = Boolean(s);
  $("send").disabled = !online || Boolean(s.sending || s.stopping || (!busy && s.pending));
  $("send").querySelector("use").setAttribute("href", busy ? "#stop" : "#arrow");
  $("send").title = busy ? "Stop active turn on this node" : "Send";
  $("send").setAttribute("aria-label", $("send").title);
  draft.disabled = !state;
  draft.placeholder = state ? "Ask EVI…" : "Link a node to chat";
  badge("Chat", busy ? "Working" : "");
  working(online && Boolean(busy || s.running));
  $("chat-status").textContent = !online && state ? "Connection lost. Reconnecting…" :
    s?.stopping ? "Stopping…" : s?.sending ? "Sending…" : !busy && s?.pending ? "Queued" : s?.error || "";

  $("model-name").textContent = state?.model || "Not linked";
  $("model").title = state?.model || "Model monitor";
  const kv = Number.isFinite(state?.kv_hit_pct) ? percent(state.kv_hit_pct) + "%" : "—";
  $("usage").textContent = state ? "KV " + kv + "  ·  CTX " + percent(state.ctx_pct) + "%" : "KV —  ·  CTX —";
  $("details").replaceChildren();
  if (!state) return;
  $("epoch").textContent = "Epoch " + state.epoch_id + " / " + state.provider;
  $("percent").textContent = percent(state.ctx_pct);
  for (const [label, value] of [
    ["Model", state.model], ["Provider", state.provider], ["Epoch", state.epoch_id],
    ["Context", percent(state.ctx_pct) + "%"], ["Cache hits", kv],
    ["Memory", state.hard_oom_active ? "Limit reached" : state.soft_rotate_due ? "Rotation due" : "Normal"]
  ]) $("details").append(make("dt", label), make("dd", value));
}

function reset(reason = "") {
  if (session) {
    clearTimeout(session.retry);
    clearInterval(session.poll);
    session.close();
  }
  session = null;
  setLinked(false);
  for (const id of ["history", "pending", "reply", "memory", "missions", "items", "epoch", "percent",
                     "task-summary", "worker-summary", "active-count", "diff-count"]) $(id).replaceChildren();
  $("pending").hidden = $("reply").hidden = true;
  $("worker-lamp").className = "";
  $("token").value = draft.value = "";
  draft.readOnly = false;
  $("files").value = "";
  $("problem").textContent = reason;
  $("history").append(caption("Conversation history will appear here."));
  $("memory").append(caption("No memory loaded."));
  $("missions").append(caption("No node linked."));
  badge("Missions", "");
  badge("Memory", "");
  controls();
  $("details").append(make("dt", "No node linked"));
}

function renderTasks(s) {
  const {cards, workers} = s.tasks;
  const running = workers.filter(w => ["RUNNING", "VERIFYING", "QUEUED"].includes(w.state));
  const blocked = workers.filter(w => w.state.startsWith("BLOCKED"));
  s.running = running.length;
  working(s.online && Boolean(s.turn || s.running));
  $("worker-lamp").className = !s.online ? "" : blocked.length ? "wait" : running.length ? "ok" : "";
  $("active-count").textContent = running.length + blocked.length;
  $("worker-summary").textContent = running.length + " running · " + blocked.length + " waiting";
  $("task-summary").textContent = cards.length ? cards.length + " open · " + cards[0].goal : "No open missions";
  badge("Missions", cards.length);
  const list = $("missions");
  list.replaceChildren();
  if (!cards.length) list.append(caption("No open missions."));
  for (const card of cards) {
    const button = row(card.goal, [card.status, card.scope, card.due].filter(Boolean).join(" · "), () => {
      const fields = [card.status, card.criterion, card.question, card.blocker, card.next_step, card.resume_when];
      openDocument("task:" + card.task, card.goal, ...fields.filter(Boolean).map(text => make("p", text)));
    });
    if (card.status !== "open") button.classList.add("attention");
    list.append(button);
  }
  refreshPanel();
}

function renderMemory(data) {
  const list = $("memory");
  list.replaceChildren();
  const documents = [
    ["Global state", data.global_state], ["User profile", data.user_profile], ["Identity", data.soul]
  ].filter(([, text]) => text?.trim());
  badge("Memory", documents.length);
  if (!documents.length) list.append(caption("No memory available."));
  for (const [name, text] of documents) {
    const excerpt = text.trim().split("\n").find(line => line && !line.startsWith("#"));
    list.append(row(name, excerpt, () => openDocument("memory:" + name, name, make("p", text)), true));
  }
}

function handleError(s, error) {
  if (s !== session) return;
  if (error.status === 401 || error.status === 403) reset(error.message);
  else notice(error.message);
}

async function inspectDiff(s, id) {
  try {
    const diff = await s.api("diffs/" + encodeURIComponent(id));
    if (s !== session) return;
    const state = diff.stale ? "Outdated proposal" : "Pending review";
    openDocument("diff:" + id, diff.target, caption(state + " · " + diff.category),
      make("p", diff.rationale), make("pre", diff.unified_diff || diff.new_content, "diff"));
  } catch (error) { handleError(s, error); }
}

document.addEventListener("panel", event => {
  const {panel, items} = event.detail;
  const s = session;
  if (!s?.state) return items.append(caption("Link a node to view this panel."));
  if (panel === "mounts") {
    for (const name of s.state.mounts) {
      items.append(row(name, "Mounted workbench", () => {
        const skills = s.skills?.installed.filter(skill => skill.workbench === name) || [];
        openDocument("mount:" + name, name, caption("Installed skills"),
          make("pre", skills.map(skill => skill.name + (skill.broker ? " · broker" : "")).join("\n") || "No skills listed."));
      }));
    }
    if (!items.childElementCount) items.append(caption("No mounted workbenches."));
  } else if (panel === "workers") {
    if (!s.tasks) return items.append(caption("Worker list unavailable."));
    for (const w of s.tasks.workers) {
      items.append(row(w.pid, w.state + " · " + w.workbench, () => {
        openDocument("worker:" + w.pid, w.pid, caption([w.workbench, w.harness, w.state].join(" · ")),
          make("p", w.blocked_reason), caption("Latest result · preview"),
          make("pre", w.result_preview || "No output yet."));
      }));
    }
    if (!items.childElementCount) items.append(caption("No recent agents."));
  } else if (panel === "diffs") {
    if (!s.diffs) return items.append(caption("Proposals unavailable."));
    for (const diff of s.diffs) {
      items.append(row(diff.target, diff.stale ? "Outdated" : diff.rationale, () => inspectDiff(s, diff.id), true));
    }
    if (!items.childElementCount) items.append(caption("No pending proposals."));
  }
});

function toolRow(tool) {
  const details = make("details");
  const status = tool.is_error ? "Error" : tool.finished ? "Done" : "Running";
  details.append(make("summary", tool.name + " · " + status));
  let envelope;
  if (tool.output_preview?.startsWith("{")) {
    try { envelope = JSON.parse(tool.output_preview); } catch { /* A preview can be truncated. */ }
  }
  if (envelope?.schema === "evi.workstation.v1" && Array.isArray(envelope.items)) {
    for (const item of envelope.items) {
      if (!item || typeof item !== "object") continue;
      const title = String(item.title || item.id || "Result");
      details.append(row(title, item.subtitle, () => {
        openDocument(item, title, caption([envelope.domain, envelope.account].join(" · ")),
          make("p", item.subtitle), make("p", item.snippet));
      }, true));
    }
  }
  if (details.childElementCount === 1) details.append(make("pre", tool.output_preview || "No output preview."));
  return details;
}

function heading(role, channel, ts) {
  const name = role === "user" ? "You" : role === "assistant" ? "EVI //" : "System";
  const label = make("div", name + (channel === "telegram" ? " · Telegram" : ""), "who");
  if (ts) label.append(make("time", new Date(ts).toLocaleTimeString("en-GB", {hour:"2-digit", minute:"2-digit"})));
  return label;
}
function pinned() { return thread.scrollHeight - thread.scrollTop - thread.clientHeight < 12; }
function follow() { thread.scrollTop = thread.scrollHeight; }

async function history(s) {
  const generation = ++s.historyVersion;
  try {
    const {messages} = await s.api("messages?limit=80");
    if (session !== s || generation !== s.historyVersion) return;
    const bottom = pinned();
    const nodes = [];
    for (const message of messages) {
      const article = make("article", null, message.role === "user" ? "user" : "assistant");
      article.append(heading(message.role, message.channel, message.ts));
      if (message.role === "assistant") {
        for (const tool of s.tools.get(message.event_id) || []) article.append(toolRow(tool));
      }
      article.append(make("p", message.text));
      nodes.push(article);
      if (s.pending && message.event_id === s.pending) clearPending(s);
      if (message.role === "assistant" && message.event_id === s.completed && !s.turn) {
        $("reply").hidden = true;
      }
    }
    for (const key of s.tools.keys()) {
      if (!messages.some(message => message.event_id === key) && key !== s.turn?.id) s.tools.delete(key);
    }
    if (!nodes.length && !s.turn && !s.pending) nodes.push(caption("Start a conversation."));
    $("history").replaceChildren(...nodes);
    if (bottom) follow();
    controls();
  } catch (error) { handleError(s, error); }
}

// Refresh only read endpoints. A drop in the event stream must never replay a POST.
async function update(s, name, apply) {
  const version = (s.versions[name] || 0) + 1;
  s.versions[name] = version;
  try {
    const value = await s.api(name);
    if (s === session && s.versions[name] === version) apply(value);
  } catch (error) { handleError(s, error); }
}

function refresh(s) {
  update(s, "tasks", data => {
    if (JSON.stringify(data) === JSON.stringify(s.tasks)) return;
    s.tasks = data;
    renderTasks(s);
  });
  update(s, "diffs", data => {
    if (JSON.stringify(data.diffs) === JSON.stringify(s.diffs)) return;
    s.diffs = data.diffs;
    $("diff-count").textContent = data.diffs.length;
    refreshPanel();
  });
}

function clearPending(s) {
  s.pending = null;
  $("pending").hidden = true;
  $("pending").replaceChildren();
}

function startReply(s, data) {
  s.turn = {id: data.event_id, tools: [], text: make("p", "Working…")};
  s.error = "";
  const label = heading("assistant", data.channel);
  label.classList.add("transmitting");
  $("reply").replaceChildren(label, s.turn.text);
  $("reply").hidden = false;
  controls();
}

function onEvent(s, name, data) {
  if (s !== session) return;
  const bottom = pinned();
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
      if (resumed) {
        if (first) setLinked(true);
        for (const id of ["history", "missions", "memory"]) $(id).replaceChildren(caption("Loading…"));
        $("task-summary").textContent = $("worker-summary").textContent = "Loading…";
        s.tasks = null;
        s.diffs = null;
        $("reply").hidden = true;
        s.turn = null;
        clearPending(s);
        if (data.busy) startReply(s, {});
        history(s);
        refresh(s);
        update(s, "memory", renderMemory);
        update(s, "skills", value => { s.skills = value; });
        if (first) {
          controls();
          s.poll = setInterval(() => { if (s.online && !document.hidden) refresh(s); }, 15000);
          if ($("draft").getClientRects().length) draft.focus();
        }
      }
      controls();
      break;
    }
    case "turn_start":
      startReply(s, data);
      if (!s.pending && !s.sending) history(s);
      break;
    case "text_delta":
      if (!s.turn) startReply(s, {});
      if (!s.turn.started) s.turn.text.replaceChildren();
      s.turn.started = true;
      s.turn.text.append(data.text);
      break;
    case "tool_start":
    case "tool_end": {
      if (!s.turn) startReply(s, data);
      let tool = s.turn.tools.find(entry => entry.call_id === data.call_id);
      if (!tool) {
        tool = {};
        s.turn.tools.push(tool);
      }
      Object.assign(tool, data, { finished: name === "tool_end" });
      $("reply").replaceChildren($("reply").firstChild, ...s.turn.tools.map(toolRow), s.turn.text);
      if (tool.finished) {
        s.turn.started = false;
        s.turn.text.textContent = "Working…";
      }
      break;
    }
    case "turn_error":
    case "turn_done": {
      const failed = name === "turn_error";
      if (s.turn) {
        $("reply").firstChild.classList.remove("transmitting");
        s.tools.set(data.event_id, s.turn.tools);
        s.turn.text.textContent = failed ? "" : data.reply_text;
      }
      if (failed) $("reply").hidden = true;
      s.error = !failed ? "" : data.error === "cancelled" ? "Stopped." : "Turn failed: " + data.error;
      s.completed = data.event_id;
      if (s.pending === data.event_id) clearPending(s);
      s.turn = null;
      s.stopping = false;
      if (!failed) Object.assign(s.state, {ctx_pct:data.ctx_pct, kv_hit_pct:data.kv_hit_pct});
      controls();
      history(s);
      refresh(s);
      update(s, "memory", renderMemory);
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
  } catch (error) {
    if (s !== session) return;
    if (!s.state || [401, 403].includes(error.status)) {
      reset(error instanceof TypeError ? "Cannot reach the node. Check the URL and start EVI with --ui." : error.message);
      return;
    }
    s.online = false;
    s.stopping = false;
    $("worker-lamp").className = "";
    controls();
    s.retry = setTimeout(() => subscribe(s), s.delay);
    s.delay = Math.min(s.delay * 2, 15000);
  }
}

$("connect").onsubmit = event => {
  event.preventDefault();
  if (session) return;
  const token = $("token").value.trim();
  $("token").value = "";
  try {
    const origin = nodeOrigin($("address").value.trim());
    const url = new URL(origin);
    const local = ["localhost", "127.0.0.1"].includes(url.hostname);
    if (!token || /\s/.test(token)) throw new Error("Paste only the session token.");
    if (!local &&
        !confirm("Send the session token to " + origin + "? Only continue if this is your trusted node.")) return;
    $("problem").textContent = "";
    session = {
      ...link(origin, token), label: local && url.port ? "Local :" + url.port : url.host,
      historyVersion: 0, versions: {}, tools: new Map(), online: false
    };
    controls();
    subscribe(session);
  } catch (error) { $("problem").textContent = error.message; }
};
$("leave").onclick = () => {
  $("session").hidePopover();
  if (session && draft.value && !confirm("Disconnect and discard the current draft?")) return;
  if (session) reset();
  else $("home-tab").click();
  $("token").focus();
};

$("composer").onsubmit = async event => {
  event.preventDefault();
  const s = session;
  if (!s?.online || $("send").disabled) return;
  const turn = s.turn;
  const text = draft.value.trim();
  s.error = "";
  if (turn) {
    s.stopping = true;
  } else {
    if (!text) return draft.focus();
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
      const result = await s.api("chat", {text});
      if (s !== session) return;
      draft.value = "";
      if (s.completed !== result.event_id && s.online) {
        s.pending = result.event_id;
        $("pending").replaceChildren(heading("user"), make("p", text));
        $("pending").hidden = false;
        follow();
      }
      focusChat();
    }
  } catch (error) {
    if (s !== session) return;
    s.stopping = false;
    if (error.status) handleError(s, error);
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

addEventListener("pagehide", () => reset());
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && session?.online) refresh(session);
});
const supplied = new URLSearchParams(location.search).get("node");
if (supplied) $("address").value = supplied;
else if (!["localhost", "127.0.0.1"].includes(location.hostname)) {
  // Loopback on a phone points to the phone, not the desktop running EVI.
  $("address").value = "";
}
reset();
