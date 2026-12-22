// Operator Terminal Surface: xterm.js (lazy offline bundle in EVI-ui/vendor/xterm/)
// over authenticated loopback WebSocket (one-time first-frame ticket, zero tokens in URL).
// Includes a zero-dependency interactive fallback if xterm.js is unavailable.
import { el, notice } from "../dom.js";
import { createInlineBanner, createSurfaceToolbar, registerSurface } from "./registry.js";

let xtermLoader = null;
let xtermCssInjected = false;

function ensureXtermCss() {
  if (xtermCssInjected) return;
  xtermCssInjected = true;
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = "vendor/xterm/xterm.css";
  document.head.append(link);
}

async function tryLoadXterm() {
  if (!xtermLoader) {
    xtermLoader = import("../vendor/xterm/xterm.bundle.mjs").catch(() => null);
  }
  return xtermLoader;
}

const ANSI_STRIP_RE = /\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07]*(?:\x07|\x1b\\)/g;

registerSurface({
  id: "terminal",
  canHandle(desc) {
    return desc?.kind === "terminal" ? 90 : 0;
  },
  mount(host, ctx) {
    const allowedMode = ctx.capabilities?.terminal || "workbench_bwrap";
    let mode = ctx.mode || (ctx.pid ? "sortie" : allowedMode === "host" ? "workbench_bwrap" : allowedMode);
    let selectedWb = ctx.workbench || (ctx.getSession?.()?.state?.mounts?.[0] || "");
    let sessionId = "";
    let ws = null;
    let term = null;
    let fitAddon = null;
    let resizeObs = null;
    let unmounted = false;
    let ringText = "";

    const root = el("div", null, "surface-shell terminal-surface");
    const banners = el("div", null, "surface-banners");
    const stage = el("div", null, "terminal-stage");
    const termHost = el("div", null, "terminal-host");
    stage.append(termHost);

    const modeSelect = el("select", null, "surface-select");
    modeSelect.setAttribute("aria-label", "Terminal sandbox mode");
    if (ctx.pid) {
      const opt = el("option", `Sortie · ${ctx.pid}`);
      opt.value = "sortie";
      modeSelect.append(opt);
      modeSelect.disabled = true;
    } else {
      const bwrapOpt = el("option", "bwrap sandbox");
      bwrapOpt.value = "workbench_bwrap";
      modeSelect.append(bwrapOpt);
      if (allowedMode === "host") {
        const hostOpt = el("option", "Host shell");
        hostOpt.value = "host";
        modeSelect.append(hostOpt);
      }
      modeSelect.value = mode === "host" && allowedMode === "host" ? "host" : "workbench_bwrap";
    }

    const wbSelect = el("select", null, "surface-select");
    wbSelect.setAttribute("aria-label", "Target workbench");
    const mounts = ctx.getSession?.()?.state?.mounts || [];
    if (!ctx.pid && mounts.length) {
      for (const m of mounts) {
        const opt = el("option", m);
        opt.value = m;
        wbSelect.append(opt);
      }
      if (selectedWb && mounts.includes(selectedWb)) wbSelect.value = selectedWb;
    } else {
      wbSelect.hidden = true;
    }

    const reconnectBtn = el("button", "Restart", "action");
    reconnectBtn.type = "button";
    const clearBtn = el("button", "Clear", "action");
    clearBtn.type = "button";

    const toolbar = createSurfaceToolbar(ctx, {
      iconName: "terminal",
      title: ctx.pid ? `Sortie · ${ctx.pid}` : "Terminal",
      badge: mode === "host" ? "Host" : mode === "sortie" ? "RO Log" : "bwrap",
      extraActions: [modeSelect, wbSelect, clearBtn, reconnectBtn],
      onAskEvi() {
        const selected = term?.getSelection?.()?.trim() || window.getSelection()?.toString()?.trim() || "";
        const excerpt = (selected || ringText.slice(-3000)).replace(ANSI_STRIP_RE, "").trim();
        if (!excerpt) {
          notice("No terminal output to send to Chat.");
          return;
        }
        ctx.sendToChat?.({
          kind: "terminal",
          name: `terminal-${mode}.txt`,
          excerpt: excerpt.slice(0, 3500),
        });
      },
    });

    root.append(toolbar.element, banners, stage);
    host.append(root);

    let fallbackOut = null;
    let styleObs = null;
    let adoptedSheet = null;

    function syncXtermAdoptedStyles() {
      if (!adoptedSheet) return;
      const chunks = [];
      for (const st of termHost.querySelectorAll("style")) {
        if (st.textContent) chunks.push(st.textContent);
      }
      try {
        adoptedSheet.replaceSync(chunks.join("\n"));
      } catch { /* ignore partial css */ }
    }

    function attachXtermStyleBridge() {
      if (typeof CSSStyleSheet === "undefined" || !("adoptedStyleSheets" in document)) return;
      adoptedSheet = new CSSStyleSheet();
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, adoptedSheet];
      styleObs = new MutationObserver(() => syncXtermAdoptedStyles());
      styleObs.observe(termHost, { childList: true, subtree: true, characterData: true });
      syncXtermAdoptedStyles();
    }

    function detachXtermStyleBridge() {
      styleObs?.disconnect();
      styleObs = null;
      if (adoptedSheet && "adoptedStyleSheets" in document) {
        document.adoptedStyleSheets = document.adoptedStyleSheets.filter(s => s !== adoptedSheet);
      }
      adoptedSheet = null;
    }

    function appendOutput(text) {
      ringText = (ringText + text).slice(-24000);
      if (term) {
        term.write(text);
      } else if (fallbackOut) {
        fallbackOut.textContent += text.replace(ANSI_STRIP_RE, "");
        fallbackOut.scrollTop = fallbackOut.scrollHeight;
      }
    }

    function sendInput(data) {
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(new TextEncoder().encode(data));
      }
    }

    function sendResize(cols, rows) {
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: "resize", cols, rows }));
      }
    }

    async function setupTerminalWidget() {
      const mod = await tryLoadXterm();
      if (unmounted) return;
      if (mod?.Terminal) {
        ensureXtermCss();
        termHost.replaceChildren();
        term = new mod.Terminal({
          cursorBlink: mode !== "sortie",
          fontSize: 13,
          fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
          theme: {
            background: "#0e1117",
            foreground: "#e6edf3",
            cursor: "#f1ce65",
          },
          scrollback: 5000,
        });
        if (mod.FitAddon) {
          fitAddon = new mod.FitAddon();
          term.loadAddon(fitAddon);
        }
        attachXtermStyleBridge();
        term.open(termHost);
        syncXtermAdoptedStyles();
        fitAddon?.fit?.();
        syncXtermAdoptedStyles();
        term.onData(data => sendInput(data));
        term.onResize(({ cols, rows }) => sendResize(cols, rows));
        resizeObs = new ResizeObserver(() => {
          if (fitAddon && termHost.offsetWidth > 0 && termHost.offsetHeight > 0) {
            try { fitAddon.fit(); } catch { /* ignore */ }
          }
        });
        resizeObs.observe(termHost);
      } else {
        // Lightweight fallback console if xterm vendor bundle is not present.
        termHost.replaceChildren();
        fallbackOut = el("pre", "", "terminal-fallback-out");
        termHost.append(fallbackOut);
        if (mode !== "sortie") {
          const form = el("form", null, "terminal-fallback-in");
          const input = el("input");
          input.type = "text";
          input.placeholder = "Type command and press Enter…";
          const btn = el("button", "Send", "action");
          btn.type = "submit";
          form.onsubmit = e => {
            e.preventDefault();
            sendInput(input.value + "\n");
            input.value = "";
          };
          form.append(input, btn);
          termHost.append(form);
        }
      }
    }

    async function closeRemote() {
      if (ws) {
        try { ws.close(); } catch { /* ignore */ }
        ws = null;
      }
      const sess = ctx.getSession?.();
      if (sessionId && sess?.online) {
        const sid = sessionId;
        sessionId = "";
        sess.api(`terminal/${encodeURIComponent(sid)}/close`, {}).catch(() => {});
      }
    }

    async function connect() {
      banners.replaceChildren();
      await closeRemote();
      ringText = "";
      if (term) {
        term.reset();
        syncXtermAdoptedStyles();
      } else if (fallbackOut) {
        fallbackOut.textContent = "";
      }
      const sess = ctx.getSession?.();
      if (!sess?.online) {
        banners.append(createInlineBanner("Link an EVI node to start a terminal session.", { kind: "warn" }));
        return;
      }
      const cols = term?.cols || 100;
      const rows = term?.rows || 30;
      try {
        const created = await sess.api("terminal/sessions", {
          mode,
          workbench: wbSelect.hidden ? "" : wbSelect.value,
          pid: ctx.pid || "",
          cols,
          rows,
        });
        if (unmounted) return;
        sessionId = created.session_id;
        toolbar.setBadge(created.cwd_label || mode);
        const wsUrl = `${sess.wsOrigin()}/api/v1/ws/terminal/${encodeURIComponent(sessionId)}`;
        const sock = new WebSocket(wsUrl);
        sock.binaryType = "arraybuffer";
        ws = sock;
        const decoder = new TextDecoder("utf-8", { fatal: false });

        sock.onopen = () => {
          // Transmit short-lived single-use ticket in the first WS frame (never in URL).
          sock.send(JSON.stringify({ type: "auth", ticket: created.ws_ticket }));
          if (term) {
            sendResize(term.cols, term.rows);
            term.focus();
          }
        };
        sock.onmessage = e => {
          if (typeof e.data === "string") {
            appendOutput(e.data);
          } else if (e.data instanceof ArrayBuffer) {
            appendOutput(decoder.decode(e.data, { stream: true }));
          }
        };
        sock.onclose = e => {
          if (unmounted || ws !== sock) return;
          banners.replaceChildren(
            createInlineBanner(`Terminal disconnected (code ${e.code}).`, {
              kind: "warn",
              actions: [{ label: "Restart", accent: true, onClick: () => connect() }],
            })
          );
        };
        sock.onerror = () => {
          if (unmounted || ws !== sock) return;
          banners.replaceChildren(createInlineBanner("Terminal WebSocket connection failed.", { kind: "err" }));
        };
      } catch (err) {
        banners.replaceChildren(createInlineBanner(err?.message || "Could not start terminal.", { kind: "err" }));
      }
    }

    modeSelect.onchange = () => {
      mode = modeSelect.value;
      connect();
    };
    wbSelect.onchange = () => {
      selectedWb = wbSelect.value;
      connect();
    };
    reconnectBtn.onclick = () => connect();
    clearBtn.onclick = () => {
      ringText = "";
      if (term) term.clear();
      else if (fallbackOut) fallbackOut.textContent = "";
    };

    setupTerminalWidget().then(() => {
      if (!unmounted) connect();
    });

    return {
      captureKeys: true,
      isDirty: () => false,
      onActivate() {
        fitAddon?.fit?.();
        term?.focus?.();
      },
      syncFullscreen(stageMax, osFull) {
        toolbar.syncFullscreen(stageMax, osFull);
        requestAnimationFrame(() => fitAddon?.fit?.());
      },
      unmount() {
        unmounted = true;
        resizeObs?.disconnect();
        detachXtermStyleBridge();
        closeRemote();
        term?.dispose?.();
        root.remove();
      },
    };
  },
});
