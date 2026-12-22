// Code / plain-text editor surface + Image media viewer surface.
import { el, notice } from "../dom.js";
import { createEditorHost } from "./editor_host.js";
import { createInlineBanner, createSurfaceToolbar, registerSurface } from "./registry.js";

registerSurface({
  id: "code",
  canHandle(desc) {
    return desc?.source?.kind === "code" ? 40 : 0;
  },
  mount(host, ctx) {
    const source = ctx.source;
    let savedText = "";
    let draftText = "";
    let currentSha = null;
    let dirty = false;
    let saving = false;
    let editor = null;

    const root = el("div", null, "surface-shell code-surface");
    const banners = el("div", null, "surface-banners");
    const body = el("div", null, "surface-body mode-source");
    const editorPane = el("div", null, "surface-split-editor");
    body.append(editorPane);

    const langPill = el("span", source.language || "text", "pill");

    const toolbar = createSurfaceToolbar(ctx, {
      iconName: "code",
      title: source.name,
      badge: source.badge,
      canSave: source.editable,
      onSave: () => save(),
      extraActions: [langPill],
      onAskEvi: () => sendContext(),
    });

    root.append(toolbar.element, banners, body);
    host.append(root);

    function setDirty(next) {
      dirty = Boolean(next);
      toolbar.setDirty(dirty);
      ctx.setDirty?.(dirty);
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
      editorPane.replaceChildren(el("p", "Loading…", "caption"));
      try {
        const res = await source.readText();
        savedText = res.text;
        draftText = res.text;
        currentSha = res.sha256 || null;
        setDirty(false);
        if (res.truncated) {
          banners.append(createInlineBanner("Preview truncated to first 2 MiB.", { kind: "warn" }));
        }
        editorPane.replaceChildren();
        editor = createEditorHost(editorPane, {
          value: draftText,
          language: source.language || "text",
          readOnly: !source.editable,
          onChange(val) {
            draftText = val;
            setDirty(draftText !== savedText);
          },
          onSave: () => save(),
        });
      } catch (err) {
        editorPane.replaceChildren(el("p", err?.message || "Cannot read file.", "status-note warn"));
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
        editor?.destroy();
        root.remove();
      },
    };
  },
});

registerSurface({
  id: "image",
  canHandle(desc) {
    return desc?.source?.kind === "image" ? 80 : 0;
  },
  mount(host, ctx) {
    const source = ctx.source;
    let blobUrl = "";
    let imgBlob = null;
    let scale = 1;
    let unmounted = false;

    const root = el("div", null, "surface-shell media-surface");
    const stage = el("div", null, "media-stage");
    const dimLabel = el("span", "", "pill");

    const fitBtn = el("button", "Fit", "action");
    fitBtn.type = "button";
    const actualBtn = el("button", "100%", "action");
    actualBtn.type = "button";
    const zoomBtn = el("button", "200%", "action");
    zoomBtn.type = "button";

    let imgEl = null;
    function applyZoom(mode) {
      if (!imgEl) return;
      if (mode === "fit") {
        scale = 1;
        imgEl.style.maxWidth = "100%";
        imgEl.style.maxHeight = "100%";
        imgEl.style.width = "";
      } else {
        scale = mode;
        imgEl.style.maxWidth = "none";
        imgEl.style.maxHeight = "none";
        imgEl.style.width = imgEl.naturalWidth ? `${Math.round(imgEl.naturalWidth * scale)}px` : "";
      }
    }
    fitBtn.onclick = () => applyZoom("fit");
    actualBtn.onclick = () => applyZoom(1);
    zoomBtn.onclick = () => applyZoom(2);

    const toolbar = createSurfaceToolbar(ctx, {
      iconName: "eye",
      title: source.name,
      badge: source.badge,
      extraActions: [dimLabel, fitBtn, actualBtn, zoomBtn],
      onAskEvi() {
        ctx.sendToChat?.({
          kind: source.originType === "workbench" ? "workbench_file" : "image",
          workbench: source.workbench || "",
          path: source.path,
          name: source.name,
          blob: imgBlob,
          filename: source.name,
        });
      },
    });

    root.append(toolbar.element, stage);
    host.append(root);

    async function load() {
      stage.replaceChildren(el("p", "Loading image…", "caption"));
      try {
        const { blob } = await source.readBlob();
        if (unmounted) return;
        imgBlob = blob;
        blobUrl = URL.createObjectURL(blob);
        imgEl = el("img", null, "preview-img surface-img");
        imgEl.alt = source.name;
        imgEl.onload = () => {
          dimLabel.textContent = `${imgEl.naturalWidth} × ${imgEl.naturalHeight}`;
        };
        imgEl.src = blobUrl;
        stage.replaceChildren(imgEl);
      } catch (err) {
        stage.replaceChildren(el("p", err?.message || "Cannot load image.", "status-note warn"));
      }
    }

    load();

    return {
      captureKeys: false,
      isDirty: () => false,
      syncFullscreen(stageMax, osFull) {
        toolbar.syncFullscreen(stageMax, osFull);
      },
      unmount() {
        unmounted = true;
        if (blobUrl) URL.revokeObjectURL(blobUrl);
        root.remove();
      },
    };
  },
});
