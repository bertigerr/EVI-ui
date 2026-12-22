// JSON Surface: interactive lazy Tree View, auto Table View (or Workstation cards),
// Source editor with live JSON validation, Format/Minify/Sort Keys, and JSONPath copy.
import { parseWorkstationEnvelope, renderWorkstationEnvelope } from "../cards.js";
import { el, notice } from "../dom.js";
import { createEditorHost } from "./editor_host.js";
import { createInlineBanner, createSurfaceToolbar, registerSurface } from "./registry.js";

const MAX_AUTO_EXPAND_NODES = 60;

function formatJsonPath(segments) {
  let out = "$";
  for (const seg of segments) {
    if (typeof seg === "number") out += `[${seg}]`;
    else if (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(seg)) out += "." + seg;
    else out += `[${JSON.stringify(seg)}]`;
  }
  return out;
}

function sortKeysDeep(value) {
  if (Array.isArray(value)) return value.map(sortKeysDeep);
  if (value && typeof value === "object") {
    const sorted = {};
    for (const key of Object.keys(value).sort()) {
      sorted[key] = sortKeysDeep(value[key]);
    }
    return sorted;
  }
  return value;
}

function extractTableRows(parsed) {
  if (Array.isArray(parsed) && parsed.length && parsed.every(r => r && typeof r === "object" && !Array.isArray(r))) {
    return parsed;
  }
  if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
    for (const key of ["items", "rows", "data", "entries", "results"]) {
      const val = parsed[key];
      if (Array.isArray(val) && val.length && val.every(r => r && typeof r === "object" && !Array.isArray(r))) {
        return val;
      }
    }
  }
  return null;
}

function renderValueBadge(val) {
  if (val === null) return el("span", "null", "jv-null");
  if (typeof val === "boolean") return el("span", String(val), "jv-bool");
  if (typeof val === "number") return el("span", String(val), "jv-num");
  if (typeof val === "string") {
    const shown = val.length > 260 ? val.slice(0, 260) + "…" : val;
    return el("span", JSON.stringify(shown), "jv-str");
  }
  return el("span", String(val), "jv-str");
}

function renderTreeNode(key, value, pathSegs, filterText, budget) {
  const isObj = value !== null && typeof value === "object";
  const pathStr = formatJsonPath(pathSegs);

  if (!isObj) {
    if (filterText) {
      const hay = `${key ?? ""} ${String(value)}`.toLowerCase();
      if (!hay.includes(filterText)) return null;
    }
    const row = el("div", null, "jt-leaf");
    if (key !== null) {
      const kBtn = el("button", String(key), "jt-key");
      kBtn.type = "button";
      kBtn.title = `Copy JSONPath: ${pathStr}`;
      kBtn.onclick = async () => {
        try {
          await navigator.clipboard.writeText(pathStr);
          notice("Copied " + pathStr);
        } catch {
          notice(pathStr);
        }
      };
      row.append(kBtn, el("span", ": ", "jt-sep"));
    }
    row.append(renderValueBadge(value));
    return row;
  }

  const isArr = Array.isArray(value);
  const entries = isArr ? value.map((v, idx) => [idx, v]) : Object.entries(value);
  const details = el("details", null, "jt-branch");
  const summary = el("summary", null, "jt-summary");
  if (key !== null) {
    const kSpan = el("span", String(key), "jt-key");
    kSpan.title = pathStr;
    summary.append(kSpan, el("span", ": ", "jt-sep"));
  }
  summary.append(el("span", isArr ? `[${entries.length}]` : `{${entries.length}}`, "jt-meta"));
  const copyPath = el("button", "path", "jt-copy");
  copyPath.type = "button";
  copyPath.title = `Copy ${pathStr}`;
  copyPath.onclick = async e => {
    e.preventDefault();
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(pathStr);
      notice("Copied " + pathStr);
    } catch {
      notice(pathStr);
    }
  };
  summary.append(copyPath);
  details.append(summary);

  const childrenBox = el("div", null, "jt-children");
  let populated = false;

  function populate() {
    if (populated) return;
    populated = true;
    const limit = Math.min(entries.length, 400);
    for (let i = 0; i < limit; i++) {
      const [k, v] = entries[i];
      const child = renderTreeNode(k, v, [...pathSegs, k], filterText, budget);
      if (child) childrenBox.append(child);
    }
    if (entries.length > limit) {
      childrenBox.append(el("p", `… ${entries.length - limit} more entries (use filter or Source view).`, "caption"));
    }
  }

  details.append(childrenBox);
  details.addEventListener("toggle", () => {
    if (details.open) populate();
  });

  if (filterText) {
    populate();
    const keyHit = key !== null && String(key).toLowerCase().includes(filterText);
    if (!keyHit && childrenBox.childElementCount === 0) return null;
    details.open = true;
  } else if (pathSegs.length < 2 && budget.remaining > 0) {
    budget.remaining -= Math.max(1, Math.min(entries.length, 20));
    details.open = true;
    populate();
  }

  return details;
}

function renderJsonTable(rows) {
  const cols = [];
  const seen = new Set();
  for (const row of rows.slice(0, 100)) {
    for (const k of Object.keys(row)) {
      if (!seen.has(k) && cols.length < 18) {
        seen.add(k);
        cols.push(k);
      }
    }
  }
  const wrap = el("div", null, "md-table-wrap");
  const table = el("table", null, "md-table");
  const thead = el("thead");
  const htr = el("tr");
  for (const c of cols) htr.append(el("th", c));
  thead.append(htr);
  const tbody = el("tbody");
  for (const row of rows.slice(0, 500)) {
    const tr = el("tr");
    for (const c of cols) {
      const val = row[c];
      const text = val == null ? "" : typeof val === "object" ? JSON.stringify(val) : String(val);
      tr.append(el("td", text.length > 220 ? text.slice(0, 220) + "…" : text));
    }
    tbody.append(tr);
  }
  table.append(thead, tbody);
  wrap.append(table);
  if (rows.length > 500) {
    wrap.append(el("p", `Showing first 500 of ${rows.length} rows.`, "caption"));
  }
  return wrap;
}

function createJsonSurface() {
  return {
    id: "json",
    canHandle(desc) {
      return desc?.source?.kind === "json" ? 80 : 0;
    },
    mount(host, ctx) {
      const source = ctx.source;
      let mode = "tree";
      let savedText = "";
      let draftText = "";
      let currentSha = null;
      let parsed = null;
      let parseError = "";
      let filterText = "";
      let dirty = false;
      let saving = false;
      let editor = null;
      let parseTimer = 0;

      const root = el("div", null, "surface-shell json-surface");
      const banners = el("div", null, "surface-banners");
      const body = el("div", null, "surface-body mode-tree");
      const editorPane = el("div", null, "surface-split-editor");
      const viewPane = el("div", null, "surface-split-preview json-view-pane");

      const filterBar = el("div", null, "json-filter-bar");
      const filterInput = el("input", null, "json-filter-input");
      filterInput.type = "search";
      filterInput.placeholder = "Filter keys or values…";
      filterInput.setAttribute("aria-label", "Filter JSON keys or values");
      const statusBadge = el("span", "Valid JSON", "pill ok");
      filterBar.append(filterInput, statusBadge);
      const viewHost = el("div", null, "json-view-host");
      viewPane.append(filterBar, viewHost);
      body.append(editorPane, viewPane);

      const fmtBtn = el("button", "Format", "action");
      fmtBtn.type = "button";
      const minBtn = el("button", "Minify", "action");
      minBtn.type = "button";
      const sortBtn = el("button", "Sort keys", "action");
      sortBtn.type = "button";

      function applyTransform(fn) {
        if (!source.editable) return;
        try {
          const obj = JSON.parse(draftText);
          draftText = fn(obj);
          if (editor) editor.setValue(draftText);
          setDirty(draftText !== savedText);
          reparseAndRender();
        } catch (err) {
          notice("Fix JSON syntax first: " + err.message);
        }
      }
      fmtBtn.onclick = () => applyTransform(obj => JSON.stringify(obj, null, 2) + "\n");
      minBtn.onclick = () => applyTransform(obj => JSON.stringify(obj));
      sortBtn.onclick = () => applyTransform(obj => JSON.stringify(sortKeysDeep(obj), null, 2) + "\n");

      const toolbar = createSurfaceToolbar(ctx, {
        iconName: "code",
        title: source.name,
        badge: source.badge,
        modes: source.editable
          ? [
              { id: "tree", label: "Tree" },
              { id: "table", label: "Table" },
              { id: "split", label: "Split" },
              { id: "source", label: "Source" },
            ]
          : [
              { id: "tree", label: "Tree" },
              { id: "table", label: "Table" },
              { id: "source", label: "Source" },
            ],
        activeMode: mode,
        onModeChange(next) {
          mode = next;
          applyMode();
        },
        canSave: source.editable,
        onSave: () => save(),
        extraActions: source.editable ? [fmtBtn, minBtn, sortBtn] : [],
        onAskEvi: () => sendContext(),
      });

      root.append(toolbar.element, banners, body);
      host.append(root);

      filterInput.oninput = () => {
        filterText = filterInput.value.trim().toLowerCase();
        renderVisual();
      };

      function setDirty(next) {
        dirty = Boolean(next);
        toolbar.setDirty(dirty);
        ctx.setDirty?.(dirty);
      }

      function reparseAndRender() {
        try {
          parsed = JSON.parse(draftText);
          parseError = "";
          statusBadge.textContent = "Valid JSON";
          statusBadge.className = "pill ok";
        } catch (err) {
          parsed = null;
          parseError = err?.message || "Invalid JSON";
          statusBadge.textContent = "Syntax error";
          statusBadge.className = "pill err";
        }
        renderVisual();
      }

      function renderVisual() {
        viewHost.replaceChildren();
        if (parseError) {
          viewHost.append(el("p", parseError, "status-note warn"));
          return;
        }
        const env = parseWorkstationEnvelope(parsed);
        if (env && mode === "table") {
          viewHost.append(renderWorkstationEnvelope(env));
          return;
        }
        if (mode === "table") {
          const rows = extractTableRows(parsed);
          if (rows) {
            viewHost.append(renderJsonTable(rows));
          } else {
            viewHost.append(el("p", "Table view requires an array of objects (or an envelope with items/rows/data).", "caption"));
          }
          return;
        }
        const treeNode = renderTreeNode(null, parsed, [], filterText, { remaining: MAX_AUTO_EXPAND_NODES });
        if (treeNode) viewHost.append(treeNode);
        else viewHost.append(el("p", "No matching keys or values.", "caption"));
      }

      function applyMode() {
        const showEditor = mode === "source" || mode === "split";
        const showVisual = mode !== "source";
        body.className = "surface-body mode-" + (mode === "split" ? "split" : showEditor ? "source" : "preview");
        editorPane.hidden = !showEditor;
        viewPane.hidden = !showVisual;
        filterInput.hidden = mode === "table";
        if (showEditor && !editor) {
          editor = createEditorHost(editorPane, {
            value: draftText,
            language: "json",
            readOnly: !source.editable,
            onChange(val) {
              draftText = val;
              setDirty(draftText !== savedText);
              clearTimeout(parseTimer);
              parseTimer = setTimeout(reparseAndRender, 180);
            },
            onSave: () => save(),
          });
        }
        if (showVisual) renderVisual();
      }

      async function save({ force = false } = {}) {
        if (!source.editable || saving || (!dirty && !force)) return false;
        saving = true;
        toolbar.setSaving(true);
        banners.replaceChildren();
        try {
          const res = await source.writeText(draftText, currentSha, { force });
          savedText = draftText;
          currentSha = res.sha256 ?? currentSha;
          setDirty(false);
          notice(res.downloaded ? `Downloaded copy of ${source.name}.` : `Saved ${source.name}.`);
          return true;
        } catch (err) {
          if (err?.status === 409) {
            banners.replaceChildren(
              createInlineBanner("File changed on disk. Reload or overwrite?", {
                kind: "warn",
                actions: [
                  { label: "Reload", onClick: () => load() },
                  { label: "Overwrite", danger: true, onClick: () => save({ force: true }) },
                ],
              })
            );
          } else {
            banners.replaceChildren(createInlineBanner(err?.message || "Save failed.", { kind: "err" }));
          }
          return false;
        } finally {
          saving = false;
          toolbar.setSaving(false);
        }
      }

      function sendContext() {
        const sel = editor?.getSelection?.();
        ctx.sendToChat?.({
          kind: source.originType === "workbench" ? "workbench_file" : "document",
          workbench: source.workbench || "",
          path: source.path,
          name: source.name,
          startLine: sel?.text ? sel.startLine : null,
          endLine: sel?.text ? sel.endLine : null,
          excerpt: (sel?.text || draftText).slice(0, 4000),
          fullText: draftText,
        });
      }

      async function load() {
        banners.replaceChildren();
        viewHost.replaceChildren(el("p", "Loading…", "caption"));
        try {
          const res = await source.readText();
          savedText = res.text;
          draftText = res.text;
          currentSha = res.sha256 || null;
          if (editor) editor.setValue(draftText);
          setDirty(false);
          reparseAndRender();
          applyMode();
        } catch (err) {
          viewHost.replaceChildren(el("p", err?.message || "Cannot read JSON file.", "status-note warn"));
        }
      }

      load();

      return {
        captureKeys: true,
        isDirty: () => dirty,
        save,
        syncFullscreen(stageMax, osFull) {
          toolbar.syncFullscreen(stageMax, osFull);
        },
        unmount() {
          clearTimeout(parseTimer);
          editor?.destroy();
          root.remove();
        },
      };
    },
  };
}

registerSurface(createJsonSurface());
