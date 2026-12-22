// Level-2 Embedded Browser Surface:
// Streams isolated Chromium CDP screencast frames onto a HiDPI <canvas> over loopback WS,
// forwards mouse/wheel/keyboard + Input.insertText (Cyrillic/IME/clipboard), and offers
// explicit operator-triggered "Read page -> EVI" & "Screenshot -> EVI" co-browsing controls.
import { el, notice, safeHttpsUrl } from "../dom.js";
import { createInlineBanner, createSurfaceToolbar, registerSurface } from "./registry.js";

const MOUSE_BUTTON_MAP = ["left", "middle", "right", "back", "forward"];

function eventModifiers(e) {
  return (e.altKey ? 1 : 0) | (e.ctrlKey ? 2 : 0) | (e.metaKey ? 4 : 0) | (e.shiftKey ? 8 : 0);
}

function safeExternalUrl(raw) {
  const https = safeHttpsUrl(raw);
  if (https) return https;
  try {
    const u = new URL(raw);
    if (u.protocol === "http:" && ["127.0.0.1", "localhost"].includes(u.hostname)) return u.href;
  } catch { /* ignore */ }
  return null;
}

registerSurface({
  id: "browser",
  canHandle(desc) {
    return desc?.kind === "browser" ? 90 : 0;
  },
  mount(host, ctx) {
    let tabId = "";
    let ws = null;
    let currentUrl = ctx.url || "https://example.com";
    let unmounted = false;
    let viewWidth = 1280;
    let viewHeight = 800;
    let resizeTimer = 0;

    const root = el("div", null, "surface-shell browser-surface");
    const banners = el("div", null, "surface-banners");

    const readPageBtn = el("button", "Read page → EVI", "action");
    readPageBtn.type = "button";
    readPageBtn.title = "Send scrubbed text of current page to EVI Chat";

    const shotBtn = el("button", "Screenshot → EVI", "action");
    shotBtn.type = "button";
    shotBtn.title = "Attach screenshot of current page to EVI Chat";

    const detachBtn = el("button", "↗ OS Browser", "action");
    detachBtn.type = "button";
    detachBtn.title = "Open current URL in system browser tab";
    detachBtn.onclick = () => {
      const safe = safeExternalUrl(urlInput.value.trim() || currentUrl);
      if (safe) window.open(safe, "_blank", "noopener,noreferrer");
      else notice("Enter an https:// or localhost URL first.");
    };

    const toolbar = createSurfaceToolbar(ctx, {
      iconName: "globe",
      title: "Browser",
      badge: "CDP · Isolated",
      canAskEvi: false,
      extraActions: [readPageBtn, shotBtn, detachBtn],
    });

    const navBar = el("div", null, "browser-bar");
    const backBtn = el("button", "←", "action");
    backBtn.type = "button";
    backBtn.title = "Back";
    const fwdBtn = el("button", "→", "action");
    fwdBtn.type = "button";
    fwdBtn.title = "Forward";
    const reloadBtn = el("button", "↻", "action");
    reloadBtn.type = "button";
    reloadBtn.title = "Reload";

    const urlForm = el("form", null, "browser-url-form");
    const urlInput = el("input", null, "browser-url-input");
    urlInput.type = "text";
    urlInput.value = currentUrl;
    urlInput.placeholder = "https://…";
    urlInput.spellcheck = false;
    urlInput.setAttribute("aria-label", "Browser URL");
    const goBtn = el("button", "Go", "action accent");
    goBtn.type = "submit";
    urlForm.append(urlInput, goBtn);
    navBar.append(backBtn, fwdBtn, reloadBtn, urlForm);

    const viewport = el("div", null, "browser-viewport");
    const canvas = document.createElement("canvas");
    canvas.className = "browser-canvas";
    canvas.tabIndex = 0;
    canvas.setAttribute("aria-label", "Interactive browser viewport");
    const ctx2d = canvas.getContext("2d");

    // Hidden IME/Cyrillic text catcher paired with canvas focus
    const imeInput = document.createElement("input");
    imeInput.type = "text";
    imeInput.className = "sr-only";
    imeInput.style.position = "absolute";
    imeInput.style.opacity = "0";
    imeInput.style.pointerEvents = "none";
    imeInput.style.width = "1px";
    imeInput.style.height = "1px";
    imeInput.setAttribute("aria-hidden", "true");

    const overlay = el("div", null, "browser-overlay");
    overlay.hidden = true;
    viewport.append(canvas, imeInput, overlay);

    root.append(toolbar.element, navBar, banners, viewport);
    host.append(root);

    function sendCmd(obj) {
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify(obj));
      }
    }

    function showOverlay(title, detail, actions = []) {
      overlay.hidden = false;
      const card = el("div", null, "browser-overlay-card");
      card.append(el("h3", title), el("p", detail, "caption"));
      const row = el("div", null, "inline-actions");
      for (const act of actions) {
        const b = el("button", act.label, "action" + (act.accent ? " accent" : ""));
        b.type = "button";
        b.onclick = act.onClick;
        row.append(b);
      }
      card.append(row);
      overlay.replaceChildren(card);
    }

    function canvasCoords(e) {
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return { x: 0, y: 0 };
      return {
        x: Math.round(((e.clientX - rect.left) / rect.width) * viewWidth),
        y: Math.round(((e.clientY - rect.top) / rect.height) * viewHeight),
      };
    }

    canvas.addEventListener("mousedown", e => {
      e.preventDefault();
      canvas.focus();
      const { x, y } = canvasCoords(e);
      sendCmd({
        type: "mouse",
        eventType: "mousePressed",
        x,
        y,
        button: MOUSE_BUTTON_MAP[e.button] || "left",
        clickCount: e.detail || 1,
        modifiers: eventModifiers(e),
      });
    });

    canvas.addEventListener("mouseup", e => {
      const { x, y } = canvasCoords(e);
      sendCmd({
        type: "mouse",
        eventType: "mouseReleased",
        x,
        y,
        button: MOUSE_BUTTON_MAP[e.button] || "left",
        clickCount: e.detail || 1,
        modifiers: eventModifiers(e),
      });
    });

    let lastMoveAt = 0;
    canvas.addEventListener("mousemove", e => {
      const now = performance.now();
      if (now - lastMoveAt < 24) return;
      lastMoveAt = now;
      const { x, y } = canvasCoords(e);
      sendCmd({ type: "mouse", eventType: "mouseMoved", x, y, modifiers: eventModifiers(e) });
    });

    canvas.addEventListener("wheel", e => {
      e.preventDefault();
      const { x, y } = canvasCoords(e);
      sendCmd({
        type: "mouse",
        eventType: "mouseWheel",
        x,
        y,
        deltaX: e.deltaX,
        deltaY: e.deltaY,
        modifiers: eventModifiers(e),
      });
    }, { passive: false });

    canvas.addEventListener("keydown", async e => {
      if ((e.ctrlKey || e.metaKey) && e.code === "KeyV") {
        try {
          const clip = await navigator.clipboard.readText();
          if (clip) {
            e.preventDefault();
            sendCmd({ type: "insert_text", text: clip });
            return;
          }
        } catch { /* fallback to regular key event */ }
      }
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.code === "KeyF") return;
      e.preventDefault();
      // Printable Unicode / Cyrillic characters use CDP Input.insertText for reliable non-ASCII input.
      if (!e.ctrlKey && !e.metaKey && !e.altKey && e.key.length === 1) {
        sendCmd({ type: "insert_text", text: e.key });
        return;
      }
      sendCmd({
        type: "key",
        eventType: "rawKeyDown",
        key: e.key,
        code: e.code,
        windowsVirtualKeyCode: e.keyCode || 0,
        modifiers: eventModifiers(e),
      });
    });

    canvas.addEventListener("keyup", e => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.code === "KeyF") return;
      sendCmd({
        type: "key",
        eventType: "keyUp",
        key: e.key,
        code: e.code,
        windowsVirtualKeyCode: e.keyCode || 0,
        modifiers: eventModifiers(e),
      });
    });

    backBtn.onclick = () => sendCmd({ type: "back" });
    fwdBtn.onclick = () => sendCmd({ type: "forward" });
    reloadBtn.onclick = () => sendCmd({ type: "reload" });
    urlForm.onsubmit = e => {
      e.preventDefault();
      const nextUrl = urlInput.value.trim();
      if (!nextUrl) return;
      currentUrl = nextUrl;
      if (ws && ws.readyState === WebSocket.OPEN) {
        sendCmd({ type: "navigate", url: nextUrl });
      } else {
        connect();
      }
    };

    async function captureToChat(snapMode) {
      const sess = ctx.getSession?.();
      if (!sess?.online || !tabId) {
        notice("Browser tab is not connected.");
        return;
      }
      const btn = snapMode === "screenshot" ? shotBtn : readPageBtn;
      btn.disabled = true;
      try {
        const res = await sess.api(`browser/${encodeURIComponent(tabId)}/snapshot`, { mode: snapMode });
        const att = res?.attachment;
        if (att?.id) {
          ctx.sendToChat?.({
            kind: "attachment",
            attachmentId: att.id,
            label: `${snapMode === "screenshot" ? "Screenshot" : "Page"} · ${res.title || att.name}`,
          });
          notice(`Attached ${snapMode} to Chat.`);
        }
      } catch (err) {
        notice("Snapshot failed: " + err.message);
      } finally {
        btn.disabled = false;
      }
    }

    readPageBtn.onclick = () => captureToChat("text");
    shotBtn.onclick = () => captureToChat("screenshot");

    function measureViewport() {
      const rect = viewport.getBoundingClientRect();
      viewWidth = Math.max(400, Math.round(rect.width || 1280));
      viewHeight = Math.max(300, Math.round(rect.height || 800));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(viewWidth * dpr);
      canvas.height = Math.round(viewHeight * dpr);
      return { width: viewWidth, height: viewHeight, dpr };
    }

    const resizeObs = new ResizeObserver(() => {
      if (unmounted || !viewport.offsetWidth || !viewport.offsetHeight) return;
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        const dims = measureViewport();
        sendCmd({ type: "resize", ...dims });
      }, 150);
    });
    resizeObs.observe(viewport);

    async function closeRemote() {
      if (ws) {
        try { ws.close(); } catch { /* ignore */ }
        ws = null;
      }
      const sess = ctx.getSession?.();
      if (tabId && sess?.online) {
        const id = tabId;
        tabId = "";
        sess.api(`browser/${encodeURIComponent(id)}/close`, {}).catch(() => {});
      }
    }

    async function connect() {
      banners.replaceChildren();
      overlay.hidden = true;
      await closeRemote();
      const sess = ctx.getSession?.();
      if (!sess?.online) {
        showOverlay("Node offline", "Link an EVI node to launch the embedded browser.");
        return;
      }
      const dims = measureViewport();
      showOverlay("Starting browser…", "Launching isolated Chromium profile on loopback CDP.");
      try {
        const created = await sess.api("browser/tabs", {
          url: currentUrl,
          width: dims.width,
          height: dims.height,
          dpr: dims.dpr,
        });
        if (unmounted) return;
        tabId = created.tab_id;
        const wsUrl = `${sess.wsOrigin()}/api/v1/ws/browser/${encodeURIComponent(tabId)}`;
        const sock = new WebSocket(wsUrl);
        sock.binaryType = "blob";
        ws = sock;

        sock.onopen = () => {
          overlay.hidden = true;
          sock.send(JSON.stringify({ type: "auth", ticket: created.ws_ticket }));
        };
        sock.onmessage = async e => {
          if (typeof e.data === "string") {
            try {
              const msg = JSON.parse(e.data);
              if (msg.type === "nav") {
                if (msg.url) {
                  currentUrl = msg.url;
                  if (document.activeElement !== urlInput) urlInput.value = msg.url;
                }
                if (msg.title) {
                  toolbar.setTitle(msg.title);
                  ctx.setTitle?.(msg.title.slice(0, 28));
                }
              } else if (msg.type === "error" && msg.message) {
                banners.replaceChildren(createInlineBanner(msg.message, { kind: "warn" }));
              }
            } catch { /* ignore */ }
          } else if (e.data instanceof Blob) {
            overlay.hidden = true;
            try {
              const bmp = await createImageBitmap(e.data);
              if (!unmounted && ctx2d) {
                ctx2d.drawImage(bmp, 0, 0, canvas.width, canvas.height);
              }
              bmp.close();
            } catch { /* ignore malformed frame */ }
          }
        };
        sock.onclose = e => {
          if (unmounted || ws !== sock) return;
          showOverlay("Browser disconnected", `Connection closed (code ${e.code}).`, [
            { label: "Reconnect", accent: true, onClick: () => connect() },
          ]);
        };
      } catch (err) {
        showOverlay(
          "Browser backend unavailable",
          err?.message || "Install Chromium locally or start EVI with --browser-cdp http://127.0.0.1:9222.",
          [
            { label: "Retry", accent: true, onClick: () => connect() },
            {
              label: "Open in OS Browser",
              onClick: () => {
                const safe = safeExternalUrl(urlInput.value.trim() || currentUrl);
                if (safe) window.open(safe, "_blank", "noopener,noreferrer");
              },
            },
          ]
        );
      }
    }

    connect();

    return {
      captureKeys: true,
      isDirty: () => false,
      onActivate() {
        canvas.focus();
      },
      syncFullscreen(stageMax, osFull) {
        toolbar.syncFullscreen(stageMax, osFull);
        requestAnimationFrame(() => {
          const dims = measureViewport();
          sendCmd({ type: "resize", ...dims });
        });
      },
      unmount() {
        unmounted = true;
        clearTimeout(resizeTimer);
        resizeObs.disconnect();
        closeRemote();
        root.remove();
      },
    };
  },
});
