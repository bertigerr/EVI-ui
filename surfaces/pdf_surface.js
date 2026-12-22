// PDF Surface: lazily uses offline self-hosted PDF.js (EVI-ui/vendor/pdfjs/pdf.min.mjs)
// with enableScripting: false, page navigation, zoom, text extraction/search, and sidecar notes,
// falling back gracefully to native browser blob iframe viewer if PDF.js is absent.
import { el, notice } from "../dom.js";
import { createSurfaceToolbar, registerSurface } from "./registry.js";

let pdfjsPromise = null;

async function tryLoadPdfJs() {
  if (!pdfjsPromise) {
    pdfjsPromise = import("../vendor/pdfjs/pdf.min.mjs")
      .then(mod => {
        if (mod?.GlobalWorkerOptions) {
          mod.GlobalWorkerOptions.workerSrc = new URL("../vendor/pdfjs/pdf.worker.min.mjs", import.meta.url).href;
        }
        return mod;
      })
      .catch(() => null);
  }
  return pdfjsPromise;
}

function createPdfSurface() {
  return {
    id: "pdf",
    canHandle(desc) {
      return desc?.source?.kind === "pdf" ? 80 : 0;
    },
    mount(host, ctx) {
      const source = ctx.source;
      let blobUrl = "";
      let pdfBlob = null;
      let pdfDoc = null;
      let currentPage = Math.max(1, Number(ctx.page || 1));
      let zoom = 1.2;
      let showNotes = false;
      let unmounted = false;
      let renderTask = null;

      const root = el("div", null, "surface-shell pdf-surface");
      const body = el("div", null, "surface-body pdf-body");
      const viewerPane = el("div", null, "pdf-viewer-pane");
      const controlsBar = el("div", null, "pdf-controls");
      controlsBar.hidden = true;

      const prevBtn = el("button", "Prev", "action");
      prevBtn.type = "button";
      const pageInput = el("input", null, "pdf-page-input");
      pageInput.type = "number";
      pageInput.min = "1";
      pageInput.value = String(currentPage);
      pageInput.setAttribute("aria-label", "Page number");
      const pageTotal = el("span", "/ —", "caption");
      const nextBtn = el("button", "Next", "action");
      nextBtn.type = "button";
      const zoomOut = el("button", "−", "action");
      zoomOut.type = "button";
      const zoomLabel = el("span", "120%", "caption");
      const zoomIn = el("button", "+", "action");
      zoomIn.type = "button";
      const findInput = el("input", null, "pdf-find-input");
      findInput.type = "search";
      findInput.placeholder = "Find text…";
      findInput.setAttribute("aria-label", "Find text in PDF");
      const findStatus = el("span", "", "caption");
      controlsBar.append(prevBtn, pageInput, pageTotal, nextBtn, zoomOut, zoomLabel, zoomIn, findInput, findStatus);

      const stageCanvasWrap = el("div", null, "pdf-canvas-wrap");
      viewerPane.append(controlsBar, stageCanvasWrap);

      const notesAside = el("aside", null, "pdf-notes-pane");
      notesAside.hidden = true;
      const notesHead = el("div", null, "pdf-notes-head");
      notesHead.append(el("strong", "Notes"), el("span", "Saved to Pilot Log or copied", "caption"));
      const notesArea = el("textarea", null, "pdf-notes-area");
      notesArea.placeholder = "Jot down findings, quotes, or page references…";
      const notesActions = el("div", null, "inline-actions");
      const saveLogBtn = el("button", "Save to Pilot Log", "action accent");
      saveLogBtn.type = "button";
      saveLogBtn.onclick = async () => {
        const text = notesArea.value.trim();
        if (!text) return;
        const sess = ctx.getSession?.();
        if (!sess?.online) {
          notice("Link an EVI node to save notes to Pilot Log.");
          return;
        }
        try {
          await sess.api("pilot-log", {
            kind: "note",
            title: `PDF notes: ${source.name}`,
            body: `Source: ${source.path} (page ${currentPage})\n\n${text}`,
            tags: ["pdf", "notes"],
          });
          notice("Saved PDF notes to Pilot Log.");
        } catch (err) {
          notice("Could not save note: " + err.message);
        }
      };
      notesActions.append(saveLogBtn);
      notesAside.append(notesHead, notesArea, notesActions);

      body.append(viewerPane, notesAside);

      const notesToggle = el("button", "Notes", "action");
      notesToggle.type = "button";
      notesToggle.onclick = () => {
        showNotes = !showNotes;
        notesAside.hidden = !showNotes;
        notesToggle.classList.toggle("accent", showNotes);
      };

      const dlBtn = el("button", "Download", "action");
      dlBtn.type = "button";
      dlBtn.onclick = () => {
        if (!blobUrl) return;
        const a = document.createElement("a");
        a.href = blobUrl;
        a.download = source.name;
        a.click();
      };

      const toolbar = createSurfaceToolbar(ctx, {
        iconName: "page",
        title: source.name,
        badge: source.badge,
        extraActions: [notesToggle, dlBtn],
        onAskEvi: () => sendPdfToChat(),
      });

      root.append(toolbar.element, body);
      host.append(root);

      let currentPageText = "";

      async function renderPage(num) {
        if (!pdfDoc || unmounted) return;
        currentPage = Math.max(1, Math.min(pdfDoc.numPages, num));
        pageInput.value = String(currentPage);
        prevBtn.disabled = currentPage <= 1;
        nextBtn.disabled = currentPage >= pdfDoc.numPages;
        zoomLabel.textContent = Math.round(zoom * 100) + "%";

        if (renderTask) {
          try { renderTask.cancel(); } catch { /* ignore */ }
        }
        const page = await pdfDoc.getPage(currentPage);
        if (unmounted) return;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const viewport = page.getViewport({ scale: zoom });
        const canvas = document.createElement("canvas");
        canvas.className = "pdf-page-canvas";
        canvas.width = Math.floor(viewport.width * dpr);
        canvas.height = Math.floor(viewport.height * dpr);
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;
        const ctx2d = canvas.getContext("2d");
        ctx2d.scale(dpr, dpr);

        const pageBox = el("div", null, "pdf-page-box");
        pageBox.append(canvas);

        // Extract selectable text beneath canvas for copy & Ask EVI without eval/HTML.
        const textContent = await page.getTextContent().catch(() => null);
        if (textContent && Array.isArray(textContent.items)) {
          currentPageText = textContent.items.map(it => it.str || "").join(" ").replace(/\s+/g, " ").trim();
          const textDetails = el("details", null, "pdf-text-details");
          textDetails.append(el("summary", `Extracted text · Page ${currentPage}`));
          textDetails.append(el("pre", currentPageText || "(no selectable text on this page)", "pdf-text-pre"));
          pageBox.append(textDetails);
        }

        stageCanvasWrap.replaceChildren(pageBox);
        renderTask = page.render({ canvasContext: ctx2d, viewport });
        try {
          await renderTask.promise;
        } catch (err) {
          if (err?.name !== "RenderingCancelledException") {
            stageCanvasWrap.append(el("p", err?.message || "Failed to render page.", "status-note warn"));
          }
        }
      }

      prevBtn.onclick = () => renderPage(currentPage - 1);
      nextBtn.onclick = () => renderPage(currentPage + 1);
      pageInput.onchange = () => renderPage(Number(pageInput.value) || 1);
      zoomOut.onclick = () => {
        zoom = Math.max(0.5, Math.round((zoom - 0.2) * 10) / 10);
        renderPage(currentPage);
      };
      zoomIn.onclick = () => {
        zoom = Math.min(3.0, Math.round((zoom + 0.2) * 10) / 10);
        renderPage(currentPage);
      };

      findInput.onkeydown = async e => {
        if (e.key !== "Enter" || !pdfDoc) return;
        e.preventDefault();
        const needle = findInput.value.trim().toLowerCase();
        if (!needle) {
          findStatus.textContent = "";
          return;
        }
        findStatus.textContent = "Searching…";
        const total = pdfDoc.numPages;
        for (let offset = 0; offset < total; offset++) {
          const pNum = ((currentPage - 1 + offset) % total) + 1;
          const page = await pdfDoc.getPage(pNum);
          const tc = await page.getTextContent();
          const joined = (tc.items || []).map(it => it.str || "").join(" ").toLowerCase();
          if (joined.includes(needle)) {
            findStatus.textContent = `Match on p.${pNum}`;
            await renderPage(pNum);
            return;
          }
        }
        findStatus.textContent = "No match";
      };

      function sendPdfToChat() {
        const selected = window.getSelection()?.toString()?.trim() || "";
        ctx.sendToChat?.({
          kind: source.originType === "workbench" ? "workbench_file" : "pdf",
          workbench: source.workbench || "",
          path: source.path,
          name: source.name,
          page: currentPage,
          excerpt: (selected || currentPageText).slice(0, 4000),
          blob: pdfBlob,
          filename: source.name,
        });
      }

      async function load() {
        stageCanvasWrap.replaceChildren(el("p", "Loading PDF…", "caption"));
        try {
          const { blob } = await source.readBlob();
          if (unmounted) return;
          pdfBlob = blob;
          blobUrl = URL.createObjectURL(blob);
          const pdfjs = await tryLoadPdfJs();
          if (unmounted) return;
          if (pdfjs && typeof pdfjs.getDocument === "function") {
            const bytes = new Uint8Array(await blob.arrayBuffer());
            if (unmounted) return;
            const task = pdfjs.getDocument({
              data: bytes,
              enableScripting: false,
              isEvalSupported: false,
              disableFontFace: false,
            });
            pdfDoc = await task.promise;
            if (unmounted) return;
            controlsBar.hidden = false;
            pageInput.max = String(pdfDoc.numPages);
            pageTotal.textContent = `/ ${pdfDoc.numPages}`;
            await renderPage(currentPage);
          } else {
            // Zero-dep browser built-in PDF viewer fallback.
            const frame = document.createElement("iframe");
            frame.className = "pdf-fallback-frame";
            frame.title = source.name;
            frame.src = blobUrl;
            stageCanvasWrap.replaceChildren(frame);
          }
        } catch (err) {
          stageCanvasWrap.replaceChildren(el("p", err?.message || "Cannot open PDF.", "status-note warn"));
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
          if (renderTask) {
            try { renderTask.cancel(); } catch { /* ignore */ }
          }
          if (pdfDoc) {
            try { pdfDoc.destroy(); } catch { /* ignore */ }
          }
          if (blobUrl) URL.revokeObjectURL(blobUrl);
          root.remove();
        },
      };
    },
  };
}

registerSurface(createPdfSurface());
