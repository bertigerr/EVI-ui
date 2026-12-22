// AsciiDoc Surface (.adoc):
// Uses offline Asciidoctor.js Web Worker (EVI-ui/vendor/asciidoctor/adoc-worker.js) in safe:"secure" mode
// rendered into a static sandboxed iframe (sandbox="", zero JS, null origin),
// with a clean zero-dependency DOM fallback parser if the vendor worker is not installed yet.
import { el, notice, safeHttpsUrl } from "../dom.js";
import { createEditorHost } from "./editor_host.js";
import { createInlineBanner, createSurfaceToolbar, registerSurface } from "./registry.js";

const ADOC_INLINE_RE = /(`[^`\n]+`)|(\*[^*\n]+\*)|(_[^_\n]+_)|(https:\/\/[^\s[\]]+\[[^\]]*\])/g;

function appendAdocInline(parent, text) {
  let pos = 0;
  ADOC_INLINE_RE.lastIndex = 0;
  let m;
  while ((m = ADOC_INLINE_RE.exec(text)) !== null) {
    if (m.index > pos) parent.append(text.slice(pos, m.index));
    if (m[1]) parent.append(el("code", m[1].slice(1, -1)));
    else if (m[2]) parent.append(el("strong", m[2].slice(1, -1)));
    else if (m[3]) parent.append(el("em", m[3].slice(1, -1)));
    else if (m[4]) {
      const idx = m[4].indexOf("[");
      const rawUrl = m[4].slice(0, idx);
      const label = m[4].slice(idx + 1, -1) || rawUrl;
      const href = safeHttpsUrl(rawUrl);
      if (href) {
        const a = el("a", label);
        a.href = href;
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        parent.append(a);
      } else {
        parent.append(m[4]);
      }
    }
    pos = ADOC_INLINE_RE.lastIndex;
  }
  if (pos < text.length) parent.append(text.slice(pos));
}

function renderAdocFallbackDom(source) {
  const root = el("div", null, "md adoc-fallback");
  const lines = String(source || "").replace(/\r\n/g, "\n").split("\n");
  const attrs = new Map();
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim() || line.startsWith("//")) {
      i++;
      continue;
    }
    const attrMatch = line.match(/^:([A-Za-z0-9_-]+):\s*(.*)$/);
    if (attrMatch) {
      attrs.set(attrMatch[1], attrMatch[2]);
      i++;
      continue;
    }
    const heading = line.match(/^(={1,5})\s+(.+)$/);
    if (heading) {
      const level = Math.min(4, heading[1].length);
      const h = el("h" + level, null, "md-h" + level);
      appendAdocInline(h, heading[2]);
      root.append(h);
      i++;
      continue;
    }
    const admon = line.match(/^(NOTE|TIP|IMPORTANT|WARNING|CAUTION):\s+(.+)$/);
    if (admon) {
      const box = el("blockquote", null, `md-quote md-callout callout-${admon[1].toLowerCase()}`);
      box.append(el("strong", admon[1] + ": "));
      appendAdocInline(box, admon[2]);
      root.append(box);
      i++;
      continue;
    }
    if (/^\[(source|listing)[^\]]*\]$/.test(line.trim()) || /^----+$/.test(line.trim())) {
      let lang = "";
      if (line.trim().startsWith("[")) {
        const lm = line.match(/source\s*,\s*([^,\]]+)/i);
        if (lm) lang = lm[1].trim();
        i++;
      }
      if (i < lines.length && /^----+$/.test(lines[i].trim())) {
        const delim = lines[i].trim();
        i++;
        const buf = [];
        while (i < lines.length && lines[i].trim() !== delim) {
          buf.push(lines[i]);
          i++;
        }
        if (i < lines.length) i++;
        const wrap = el("div", null, "md-code");
        const head = el("div", null, "md-code-head");
        head.append(el("span", lang || "listing", "md-code-lang"));
        const pre = el("pre");
        pre.append(el("code", buf.join("\n")));
        wrap.append(head, pre);
        root.append(wrap);
        continue;
      }
    }
    if (line.trim() === "|===") {
      i++;
      const rows = [];
      while (i < lines.length && lines[i].trim() !== "|===") {
        if (lines[i].trim().startsWith("|")) {
          const cells = lines[i].trim().slice(1).split("|").map(s => s.trim());
          rows.push(cells);
        }
        i++;
      }
      if (i < lines.length) i++;
      if (rows.length) {
        const wrap = el("div", null, "md-table-wrap");
        const table = el("table", null, "md-table");
        const thead = el("thead");
        const htr = el("tr");
        for (const c of rows[0]) htr.append(el("th", c));
        thead.append(htr);
        const tbody = el("tbody");
        for (const r of rows.slice(1)) {
          const tr = el("tr");
          for (const c of r) {
            const td = el("td");
            appendAdocInline(td, c);
            tr.append(td);
          }
          tbody.append(tr);
        }
        table.append(thead, tbody);
        wrap.append(table);
        root.append(wrap);
      }
      continue;
    }
    if (/^\s*\*+\s+/.test(line)) {
      const ul = el("ul", null, "md-list");
      while (i < lines.length && /^\s*\*+\s+/.test(lines[i])) {
        const li = el("li");
        appendAdocInline(li, lines[i].replace(/^\s*\*+\s+/, ""));
        ul.append(li);
        i++;
      }
      root.append(ul);
      continue;
    }
    if (/^\s*\.+\s+/.test(line)) {
      const ol = el("ol", null, "md-list");
      while (i < lines.length && /^\s*\.+\s+/.test(lines[i])) {
        const li = el("li");
        appendAdocInline(li, lines[i].replace(/^\s*\.+\s+/, ""));
        ol.append(li);
        i++;
      }
      root.append(ol);
      continue;
    }
    const para = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !lines[i].startsWith("//") &&
      !/^={1,5}\s+/.test(lines[i]) &&
      !/^(NOTE|TIP|IMPORTANT|WARNING|CAUTION):\s+/.test(lines[i]) &&
      lines[i].trim() !== "|===" &&
      !/^----+$/.test(lines[i].trim()) &&
      !/^\s*\*+\s+/.test(lines[i]) &&
      !/^\s*\.+\s+/.test(lines[i])
    ) {
      para.push(lines[i]);
      i++;
    }
    const p = el("p");
    para.forEach((pl, idx) => {
      if (idx > 0) p.append(document.createElement("br"));
      const expanded = pl.replace(/\{([A-Za-z0-9_-]+)\}/g, (m, k) => (attrs.has(k) ? attrs.get(k) : m));
      appendAdocInline(p, expanded);
    });
    root.append(p);
  }
  return root;
}

const ADOC_FRAME_CSS = `
:root { color-scheme: dark light; }
body {
  margin: 0; padding: 1.5rem 2rem 3rem;
  font: 15px/1.62 system-ui, -apple-system, Segoe UI, sans-serif;
  color: #e6ecf2; background: #141822;
}
body.light { color: #1b2230; background: #f8f9fb; }
h1,h2,h3,h4 { font-weight: 550; line-height: 1.25; margin: 1.4em 0 .5em; }
code, pre { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: .9em; }
pre { padding: .8rem 1rem; border-radius: 4px; overflow: auto; background: rgba(127,127,127,.14); }
table { border-collapse: collapse; width: 100%; margin: 1rem 0; }
th, td { border: 1px solid rgba(127,127,127,.3); padding: .45rem .65rem; text-align: left; }
a { color: #7cb3ff; }
body.light a { color: #1d5fbf; }
.admonitionblock { margin: 1rem 0; padding: .6rem .9rem; border-left: 3px solid #e5b84b; background: rgba(229,184,75,.08); }
`;

let sharedWorker = null;
let workerFailed = false;
let workerSeq = 0;
const workerPending = new Map();

function renderWithAsciidoctorWorker(text) {
  if (workerFailed) return Promise.resolve(null);
  return new Promise(resolve => {
    try {
      if (!sharedWorker) {
        sharedWorker = new Worker(new URL("../vendor/asciidoctor/adoc-worker.js", import.meta.url));
        sharedWorker.onmessage = e => {
          const { id, html, error } = e.data || {};
          const cb = workerPending.get(id);
          if (!cb) return;
          workerPending.delete(id);
          if (error) cb(null);
          else cb(html || "");
        };
        sharedWorker.onerror = () => {
          workerFailed = true;
          for (const cb of workerPending.values()) cb(null);
          workerPending.clear();
          sharedWorker = null;
        };
      }
      const id = ++workerSeq;
      workerPending.set(id, resolve);
      sharedWorker.postMessage({ id, source: text });
    } catch {
      workerFailed = true;
      resolve(null);
    }
  });
}

function createAsciiDocSurface() {
  return {
    id: "asciidoc",
    canHandle(desc) {
      return desc?.source?.kind === "asciidoc" ? 80 : 0;
    },
    mount(host, ctx) {
      const source = ctx.source;
      let mode = source.editable ? "split" : "preview";
      let savedText = "";
      let draftText = "";
      let currentSha = null;
      let dirty = false;
      let saving = false;
      let editor = null;
      let renderTimer = 0;
      let renderSeq = 0;

      const root = el("div", null, "surface-shell adoc-surface");
      const banners = el("div", null, "surface-banners");
      const body = el("div", null, "surface-body mode-" + mode);
      const editorPane = el("div", null, "surface-split-editor");
      const previewPane = el("div", null, "surface-split-preview adoc-preview-pane");
      body.append(editorPane, previewPane);

      const toolbar = createSurfaceToolbar(ctx, {
        iconName: "page",
        title: source.name,
        badge: source.badge,
        modes: source.editable
          ? [
              { id: "preview", label: "Preview" },
              { id: "split", label: "Split" },
              { id: "source", label: "Source" },
            ]
          : [
              { id: "preview", label: "Preview" },
              { id: "source", label: "Source" },
            ],
        activeMode: mode,
        onModeChange(next) {
          mode = next;
          applyMode();
        },
        canSave: source.editable,
        onSave: () => save(),
        onAskEvi: () => sendContext(),
      });

      root.append(toolbar.element, banners, body);
      host.append(root);

      async function renderPreview() {
        const seq = ++renderSeq;
        const workerHtml = await renderWithAsciidoctorWorker(draftText);
        if (seq !== renderSeq) return;
        if (typeof workerHtml === "string") {
          const isLight = document.documentElement.classList.contains("light") || document.body.classList.contains("light");
          const frame = document.createElement("iframe");
          frame.className = "html-frame adoc-frame";
          frame.title = `AsciiDoc preview: ${source.name}`;
          frame.setAttribute("referrerpolicy", "no-referrer");
          frame.setAttribute("sandbox", "");
          frame.srcdoc = `<!doctype html><html><head><meta charset="utf-8"><style>${ADOC_FRAME_CSS}</style></head><body class="${isLight ? "light" : ""}">${workerHtml}</body></html>`;
          previewPane.replaceChildren(frame);
        } else {
          const wrap = el("div", null, "md-preview-doc");
          wrap.append(renderAdocFallbackDom(draftText));
          previewPane.replaceChildren(wrap);
        }
      }

      function scheduleRender() {
        clearTimeout(renderTimer);
        renderTimer = setTimeout(renderPreview, 250);
      }

      function setDirty(next) {
        dirty = Boolean(next);
        toolbar.setDirty(dirty);
        ctx.setDirty?.(dirty);
      }

      function applyMode() {
        body.className = "surface-body mode-" + mode;
        editorPane.hidden = mode === "preview";
        previewPane.hidden = mode === "source";
        if (mode !== "preview" && !editor) {
          editor = createEditorHost(editorPane, {
            value: draftText,
            language: "asciidoc",
            readOnly: !source.editable,
            onChange(val) {
              draftText = val;
              setDirty(draftText !== savedText);
              if (mode === "split") scheduleRender();
            },
            onSave: () => save(),
          });
        }
        if (mode !== "source") renderPreview();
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
        previewPane.replaceChildren(el("p", "Loading…", "caption"));
        try {
          const res = await source.readText();
          savedText = res.text;
          draftText = res.text;
          currentSha = res.sha256 || null;
          if (editor) editor.setValue(draftText);
          setDirty(false);
          applyMode();
        } catch (err) {
          previewPane.replaceChildren(el("p", err?.message || "Cannot read AsciiDoc file.", "status-note warn"));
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
          clearTimeout(renderTimer);
          editor?.destroy();
          root.remove();
        },
      };
    },
  };
}

registerSurface(createAsciiDocSurface());
