// Markdown Surface: safe DOM preview (with TOC, callouts, task lists) + Source/Split editor.
import { el, notice } from "../dom.js";
import { extractHeadings, renderMarkdown } from "../markdown.js";
import { createEditorHost } from "./editor_host.js";
import { createInlineBanner, createSurfaceToolbar, registerSurface } from "./registry.js";

function createMarkdownSurface() {
  return {
    id: "markdown",
    canHandle(desc) {
      return desc?.source?.kind === "markdown" ? 80 : 0;
    },
    mount(host, ctx) {
      const source = ctx.source;
      let mode = source.editable ? "split" : "preview";
      let savedText = "";
      let draftText = "";
      let currentSha = null;
      let dirty = false;
      let saving = false;
      let showToc = false;
      let editor = null;
      let renderTimer = 0;

      const root = el("div", null, "surface-shell md-surface");
      const banners = el("div", null, "surface-banners");
      const body = el("div", null, "surface-body mode-" + mode);

      const editorPane = el("div", null, "surface-split-editor");
      const previewPane = el("div", null, "surface-split-preview");
      const tocAside = el("nav", null, "md-toc");
      tocAside.setAttribute("aria-label", "Table of contents");
      tocAside.hidden = true;
      const previewContent = el("div", null, "md-preview-doc");
      previewPane.append(tocAside, previewContent);
      body.append(editorPane, previewPane);

      const tocBtn = el("button", "TOC", "action");
      tocBtn.type = "button";
      tocBtn.title = "Toggle table of contents";
      tocBtn.onclick = () => {
        showToc = !showToc;
        tocAside.hidden = !showToc;
        tocBtn.classList.toggle("accent", showToc);
      };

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
        extraActions: [tocBtn],
        onAskEvi: () => sendContext(),
      });

      root.append(toolbar.element, banners, body);
      host.append(root);

      function renderPreview() {
        previewContent.replaceChildren(renderMarkdown(draftText, { addHeadingIds: true }));
        const headings = extractHeadings(draftText);
        tocAside.replaceChildren();
        if (!headings.length) {
          tocAside.append(el("p", "No headings.", "caption"));
          return;
        }
        for (const h of headings) {
          const btn = el("button", h.text, `toc-item toc-l${h.level}`);
          btn.type = "button";
          btn.onclick = () => {
            const target = previewContent.querySelector(`[data-heading-id="${CSS.escape(h.id)}"]`);
            target?.scrollIntoView({ behavior: "smooth", block: "start" });
          };
          tocAside.append(btn);
        }
      }

      function schedulePreview() {
        clearTimeout(renderTimer);
        renderTimer = setTimeout(renderPreview, 120);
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
            language: "markdown",
            readOnly: !source.editable,
            onChange(val) {
              draftText = val;
              setDirty(draftText !== savedText);
              if (mode === "split") schedulePreview();
            },
            onSave: () => save(),
            onScrollFraction(frac) {
              if (mode !== "split") return;
              const max = previewContent.scrollHeight - previewContent.clientHeight;
              if (max > 0) previewContent.scrollTop = Math.round(frac * max);
            },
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
              createInlineBanner(
                "This file changed on disk since you opened it. Reload the latest version or overwrite with your edits.",
                {
                  kind: "warn",
                  actions: [
                    {
                      label: "Reload from disk",
                      onClick: () => load(),
                    },
                    {
                      label: "Overwrite disk",
                      danger: true,
                      onClick: () => save({ force: true }),
                    },
                  ],
                }
              )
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
        const winSel = window.getSelection()?.toString()?.trim() || "";
        const selectedText = (sel?.text || winSel || "").trim();
        ctx.sendToChat?.({
          kind: source.originType === "workbench" ? "workbench_file" : "document",
          workbench: source.workbench || "",
          path: source.path,
          name: source.name,
          startLine: sel?.text ? sel.startLine : null,
          endLine: sel?.text ? sel.endLine : null,
          excerpt: selectedText ? selectedText.slice(0, 4000) : draftText.slice(0, 4000),
          fullText: draftText,
        });
      }

      async function load() {
        banners.replaceChildren();
        previewContent.replaceChildren(el("p", "Loading…", "caption"));
        try {
          const res = await source.readText();
          savedText = res.text;
          draftText = res.text;
          currentSha = res.sha256 || null;
          if (editor) editor.setValue(draftText);
          setDirty(false);
          if (res.truncated) {
            banners.append(createInlineBanner("File truncated to first 2 MiB for preview.", { kind: "warn" }));
          }
          if (res.scrubbed) {
            banners.append(createInlineBanner("Known secret values were scrubbed on read.", { kind: "warn" }));
          }
          applyMode();
        } catch (err) {
          previewContent.replaceChildren(el("p", err?.message || "Cannot read markdown file.", "status-note warn"));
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
        getChatContext() {
          const sel = editor?.getSelection?.();
          return {
            kind: source.originType === "workbench" ? "workbench_file" : "document",
            workbench: source.workbench || "",
            path: source.path,
            name: source.name,
            startLine: sel?.text ? sel.startLine : null,
            endLine: sel?.text ? sel.endLine : null,
          };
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

registerSurface(createMarkdownSurface());
