import { $, caption, el, notice } from "./dom.js";

const clock = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "medium" });
const zone = clock.resolvedOptions().timeZone;

function when(seconds, prefix) {
  const date = new Date(seconds * 1000);
  const stamp = el("time", `${prefix} ${clock.format(date)}`);
  stamp.dateTime = date.toISOString();
  stamp.title = date.toString();
  return stamp;
}

function recurrence(item) {
  if (item.kind === "once") return "Once";
  if (item.kind === "cron") return `Cron ${item.spec} UTC`;
  const seconds = Number(item.spec);
  for (const [size, unit] of [[86400, "day"], [3600, "hour"], [60, "minute"], [1, "second"]]) {
    if (seconds % size === 0) return seconds === size ? `Every ${unit}` : `Every ${seconds / size} ${unit}s`;
  }
}

function outcome(run) {
  if (run.queue_status !== "DONE") return run.queue_status.toLowerCase();
  return run.turn_status || "reminded";
}

export function createScheduler(getSession, refresh, handleError) {
  const form = $("schedule-form"), add = $("schedule-new"), task = $("schedule-task");
  const kind = $("schedule-kind"), unit = $("schedule-unit"), agent = $("schedule-agent");
  const watch = $("schedule-watch"), workbench = $("schedule-workbench"), status = $("schedule-status");
  let busy = false, previous = null;

  function message(text, error = false) {
    status.textContent = text;
    status.classList.toggle("err", error);
  }

  function fields() {
    const once = kind.value === "at";
    $("schedule-date").hidden = $("schedule-at").disabled = !once;
    $("schedule-interval").hidden = $("schedule-every").disabled = kind.value !== "every";
    $("schedule-every").max = String(2678400 / Number(unit.value));
    $("schedule-expression").hidden = $("schedule-cron").disabled = kind.value !== "cron";
    $("schedule-gate").hidden = once;
    $("schedule-source").hidden = workbench.disabled = $("schedule-path").disabled = once || !watch.checked;
    $("schedule-policy").textContent = agent.checked
      ? "Each run may use the model, tools and your budget without another prompt."
      : "A reminder does not use the model.";
    $("schedule-save").textContent = agent.checked ? "Schedule agent task" : "Create reminder";
  }
  for (const control of [kind, unit, agent, watch]) control.onchange = fields;

  function syncControls() {
    const s = getSession(), data = s?.tasks?.scheduler;
    const enabled = s?.online && data?.can_manage && !busy;
    $("schedule-info").textContent = !s ? "Link a node to view schedules." : !s.online ? "Waiting for the node…"
      : !s.tasks ? "Loading schedules…" : !data ? "Update Core to view schedules."
      : !data.can_manage ? "Read only. Update Core to manage schedules here."
      : `Runs while EVI is up. Times shown in ${zone}.`;
    add.hidden = !form.hidden || !data?.can_manage;
    add.disabled = $("schedule-fields").disabled = !enabled;
    for (const button of $("schedule-content").querySelectorAll("button")) button.disabled = !enabled;
    if (!form.hidden) {
      const mounts = s?.state?.mounts || [];
      if (mounts.join("\n") !== workbench.dataset.mounts) {
        const selected = workbench.value;
        workbench.dataset.mounts = mounts.join("\n");
        workbench.replaceChildren(new Option(mounts.length ? "Choose a workbench" : "Mount a workbench first", ""),
          ...mounts.map(key => new Option(key, key)));
        if (mounts.includes(selected)) workbench.value = selected;
      }
    }
  }

  function compose(open) {
    form.hidden = !open;
    add.setAttribute("aria-expanded", String(open));
    form.reset();
    message("");
    fields();
    syncControls();
    if (!$("Schedule").hidden) (open ? task : add).focus();
  }
  add.onclick = () => compose(true);
  $("schedule-discard").onclick = () => compose(false);

  async function save(path, body) {
    const s = getSession();
    if (busy || !s?.online || !s.tasks?.scheduler?.can_manage) return;
    busy = true;
    syncControls();
    message("Saving…");
    try {
      const result = await s.api(path, body);
      if (s !== getSession()) return;
      if (result.id) compose(false);
      message(result.id ? `Schedule #${result.id} created.` : `Schedule #${body.id} cancelled.`);
      refresh(s);
    } catch (error) {
      if (s !== getSession()) return;
      if ([401, 403].includes(error.status)) handleError(s, error);
      else {
        message(error.status ? error.message : "Connection lost. Check the list before trying again.", true);
        refresh(s);
      }
    } finally {
      if (s === getSession()) {
        busy = false;
        syncControls();
        if (form.hidden && !$("Schedule").hidden) add.focus({ preventScroll: true });
      }
    }
  }

  form.onsubmit = event => {
    event.preventDefault();
    const body = { task: task.value.trim(), agent: agent.checked };
    if (!body.task) return message("Enter a task.", true);
    if (kind.value === "at") {
      const local = $("schedule-at").value;
      const date = new Date(local);
      if (!(date.getTime() > Date.now())) return message("Choose a future date and time.", true);
      const wall = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
      if (wall.toISOString().slice(0, 16) !== local) return message("Choose a valid local time.", true);
      body.at = date.toISOString();
    } else {
      if (kind.value === "every") body.every = Number($("schedule-every").value) * Number(unit.value);
      else body.cron = $("schedule-cron").value.trim();
      if (watch.checked) body.on_change = { workbench: workbench.value, path: $("schedule-path").value.trim() };
    }
    save("schedules", body);
  };

  function entry(item, cancellable) {
    const row = el("div", null, "schedule-entry");
    if (item.next_due != null && item.state === "ACTIVE") row.append(when(item.next_due, item.path ? "Check" : "Next"));
    row.append(el("p", item.task), el("small", `#${item.id} · ${item.mode === "agent" ? "Agent" : "Reminder"} · ${recurrence(item)}`));
    if (item.path) row.append(el("small", `${item.unavailable ? "File unavailable" : "On change"}: ${item.workbench}/${item.path}`));
    if (item.state !== "ACTIVE") row.append(el("small", item.state === "CANCELLED" ? "Cancelled" : "No further runs"));
    if (cancellable) {
      const confirm = el("details");
      confirm.dataset.key = `cancel-${item.id}`;
      const button = el("button", "Confirm cancellation", "action danger");
      button.onclick = () => save("schedules/cancel", { id: item.id });
      const summary = el("summary", "Cancel schedule");
      summary.setAttribute("aria-label", `Cancel schedule #${item.id}`);
      confirm.append(summary, caption("Stops pending and future runs, not work already in progress."), button);
      row.append(confirm);
    }
    return row;
  }

  function update(data) {
    syncControls();
    $("schedule-content").hidden = !data;
    if (!data) return;
    const { schedules, runs } = data;
    const pending = new Set(runs.filter(r => r.queue_status === "PENDING").map(r => r.schedule_id));
    const upcoming = item => item.state === "ACTIVE" || pending.has(item.id);
    const active = schedules.filter(upcoming).sort((a, b) => a.next_due - b.next_due);
    $("rail-schedule").textContent = String(active.length);
    const byId = new Map(schedules.map(item => [item.id, item]));
    const done = runs.filter(run => run.queue_status === "DONE");
    if (previous) {
      const fresh = done.filter(run => !previous.has(run.event_id));
      if (fresh.length) {
        const run = fresh[0], item = byId.get(run.schedule_id);
        const title = item?.mode === "agent" ? `Agent ${outcome(run)}` : "Reminder";
        notice(`${title}: ${item?.task.slice(0, 120)}${fresh.length > 1 ? ` (+${fresh.length - 1} more)` : ""}`);
      }
    }
    previous = new Set(done.map(run => run.event_id));
    if ($("Schedule").hidden) return;
    const expanded = new Set([...$("schedule-content").querySelectorAll("details[open]")].map(d => d.dataset.key));
    const past = schedules.filter(item => !upcoming(item));
    $("schedule-upcoming").replaceChildren(...active.map(item => entry(item, data.can_manage)));
    if (!active.length) $("schedule-upcoming").append(caption("No upcoming schedules."));
    $("schedule-archive").hidden = !past.length;
    $("schedule-past").replaceChildren(...past.map(item => entry(item, false)));
    $("schedule-runs").replaceChildren(...runs.map(run => {
      const item = byId.get(run.schedule_id);
      const row = el("div", null, "schedule-entry");
      row.append(when(run.due, "Due"), el("p", item?.task), el("small", `#${run.schedule_id} · ${outcome(run)}`));
      if (run.result && run.result !== item?.task) {
        const details = el("details");
        details.dataset.key = `run-${run.event_id}`;
        details.append(el("summary", "View result"), el("p", run.result));
        row.append(details);
      }
      return row;
    }));
    if (!runs.length) $("schedule-runs").append(caption("No runs yet."));
    for (const details of $("schedule-content").querySelectorAll("details[data-key]")) {
      details.open = expanded.has(details.dataset.key);
    }
    syncControls();
  }

  return {
    syncControls, update,
    open() {
      const s = getSession();
      update(s?.tasks?.scheduler);
      if (s?.online) refresh(s);
    },
    reset() {
      previous = null;
      busy = false;
      notice("");
      compose(false);
      workbench.replaceChildren();
      delete workbench.dataset.mounts;
      $("schedule-content").hidden = true;
      $("schedule-archive").open = false;
      for (const id of ["schedule-upcoming", "schedule-runs", "schedule-past"]) $(id).replaceChildren();
      $("rail-schedule").textContent = "0";
    },
  };
}
