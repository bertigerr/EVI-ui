// HTML Surface: Source/Split/Preview with strict origin-isolated sandboxed iframe.
// Security invariant: NEVER combine allow-scripts with allow-same-origin so previewed HTML
// always runs in an opaque null origin with zero access to window.parent, ui.token, or EVI-core.
import { el, notice } from "../dom.js";
import { createEditorHost } from "./editor_host.js";
import { createInlineBanner, createSurfaceToolbar, registerSurface } from "./registry.js";

function createHtmlSurface() {
  return {
    id: "html",
    canHandle(desc) {
      return desc?.source?.kind === "html" ? 80 : 0;
    },
    mount(host, ctx) {
      const source = ctx.source;
      let mode = source.editable ? "split" : "preview";
      let interactiveJs = false;
      let viewport = "full";
      let savedText = "";
      let draftText = "";
      let currentSha = null;
      let dirty = false;
      let saving = false;
      let editor = null;
      let renderTimer = 0;

      const root = el("div", null, "surface-shell html-surface");
      const banners = el("div", null, "surface-banners");
      const body = el("div", null, "surface-body mode-" + mode);
      const editorPane = el("div", null, "surface-split-editor");
      const previewPane = el("div", null, "surface-split-preview html-preview-pane");

      const frameWrap = el("div", null, "html-frame-wrap vp-full");
      const sandboxBadge = el("div", "Static sandbox · JS off · null origin", "html-sandbox-note");
      let iframe = null;
      previewPane.append(sandboxBadge, frameWrap);
      body.append(editorPane, previewPane);

      const jsToggle = el("button", "JS: Off", "action");
      jsToggle.type = "button";
      jsToggle.title = "Toggle scripts inside isolated null-origin sandbox (never same-origin)";
      jsToggle.onclick = () => {
        interactiveJs = !interactiveJs;
        jsToggle.textContent = interactiveJs ? "JS: Sandbox" : "JS: Off";
        jsToggle.classList.toggle("accent", interactiveJs);
        sandboxBadge.textContent = interactiveJs
          ? "Interactive sandbox (allow-scripts only · opaque null origin · no EVI access)"
          : "Static sandbox · JS off · null origin";
        renderFrame();
      };

      const vpSelect = el("select", null, "surface-select");
      vpSelect.setAttribute("aria-label", "Preview viewport width");
      for (const [val, label] of [
        ["full", "Full width"],
        ["tablet", "Tablet · 768px"],
        ["mobile", "Mobile · 390px"],
      ]) {
        const opt = el("option", label);
        opt.value = val;
        vpSelect.append(opt);
      }
      vpSelect.onchange = () => {
        viewport = vpSelect.value;
        frameWrap.className = "html-frame-wrap vp-" + viewport;
      };

      const toolbar = createSurfaceToolbar(ctx, {
        iconName: "eye",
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
        extraActions: [vpSelect, jsToggle],
        onAskEvi: () => sendContext(),
      });

      root.append(toolbar.element, banners, body);
      host.append(root);

      function renderFrame() {
        // Recreate iframe on sandbox flag toggle so browsers enforce the exact sandbox token list.
        const nextFrame = document.createElement("iframe");
        nextFrame.className = "html-frame";
        nextFrame.title = `Preview: ${source.name}`;
        nextFrame.setAttribute("referrerpolicy", "no-referrer");
        nextFrame.setAttribute("sandbox", interactiveJs ? "allow-scripts" : "");
        nextFrame.srcdoc = draftText;
        iframe = nextFrame;
        frameWrap.replaceChildren(iframe);
      }

      function scheduleRender() {
        clearTimeout(renderTimer);
        renderTimer = setTimeout(renderFrame, 220);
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
            language: "html",
            readOnly: !source.editable,
            onChange(val) {
              draftText = val;
              setDirty(draftText !== savedText);
              if (mode === "split") scheduleRender();
            },
            onSave: () => save(),
          });
        }
        if (mode !== "source") renderFrame();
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
        try {
          const res = await source.readText();
          savedText = res.text;
          draftText = res.text;
          currentSha = res.sha256 || null;
          if (editor) editor.setValue(draftText);
          setDirty(false);
          applyMode();
        } catch (err) {
          frameWrap.replaceChildren(el("p", err?.message || "Cannot read HTML file.", "status-note warn"));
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

registerSurface(createHtmlSurface());
