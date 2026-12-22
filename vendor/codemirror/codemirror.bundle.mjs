// Self-hosted CodeMirror 6 mount helper for EVI Active Space (MIT, zero CDN).
// Mounts inside an open ShadowRoot with `root: shadow` so CodeMirror's `style-mod` uses
// Constructable Stylesheets (`adoptedStyleSheets`) instead of injecting `<style>` elements,
// staying 100% compatible with strict `CSP: style-src 'self'`.
import { basicSetup, EditorView } from "./codemirror.core.mjs";

const hostSheet = new CSSStyleSheet();
hostSheet.replaceSync(`
  :host {
    display: flex;
    flex: 1;
    min-height: 0;
    width: 100%;
    height: 100%;
    overflow: hidden;
  }
  .cm-host-wrap {
    flex: 1;
    min-height: 0;
    width: 100%;
    height: 100%;
    display: flex;
    flex-direction: column;
  }
  .cm-editor {
    flex: 1;
    min-height: 0;
    height: 100%;
    font: 0.88rem/1.55 var(--mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace);
  }
  .cm-scroller {
    overflow: auto;
  }
`);

export function mountCodeMirror(parent, { value = "", readOnly = false, onChange, onSave, onScrollFraction } = {}) {
  let suppressChange = false;
  const shadow = parent.shadowRoot || parent.attachShadow({ mode: "open" });
  shadow.adoptedStyleSheets = [hostSheet];
  const wrap = document.createElement("div");
  wrap.className = "cm-host-wrap";
  shadow.replaceChildren(wrap);

  const theme = EditorView.theme({
    "&": {
      height: "100%",
      backgroundColor: "transparent",
      color: "var(--ink, #e6edf3)",
    },
    ".cm-content": {
      caretColor: "var(--accent, #f1ce65)",
      fontFamily: "var(--mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace)",
      padding: "0.75rem 0",
    },
    ".cm-gutters": {
      backgroundColor: "color-mix(in srgb, var(--dock, #141822) 70%, var(--desk, #181d29))",
      color: "var(--dim, #7c8799)",
      borderRight: "1px solid var(--cut, rgba(255,255,255,.1))",
    },
    ".cm-activeLineGutter, .cm-activeLine": {
      backgroundColor: "color-mix(in srgb, var(--accent, #f1ce65) 8%, transparent)",
    },
    ".cm-cursor": {
      borderLeftColor: "var(--accent, #f1ce65)",
    },
    ".cm-selectionBackground": {
      backgroundColor: "color-mix(in srgb, var(--accent, #f1ce65) 26%, transparent)",
    },
    "&.cm-focused": { outline: "none" },
  });

  const view = new EditorView({
    doc: String(value ?? ""),
    root: shadow,
    extensions: [
      basicSetup,
      theme,
      EditorView.editable.of(!readOnly),
      EditorView.updateListener.of(update => {
        if (update.docChanged && !suppressChange) {
          onChange?.(update.state.doc.toString());
        }
      }),
      EditorView.domEventHandlers({
        keydown(event) {
          if ((event.ctrlKey || event.metaKey) && event.code === "KeyS") {
            event.preventDefault();
            onSave?.();
            return true;
          }
          return false;
        },
        scroll(_event, v) {
          const el = v.scrollDOM;
          const max = el.scrollHeight - el.clientHeight;
          if (max > 0) onScrollFraction?.(el.scrollTop / max);
        },
      }),
    ],
    parent: wrap,
  });

  return {
    getValue() {
      return view.state.doc.toString();
    },
    setValue(nextText) {
      const next = String(nextText ?? "");
      if (next === view.state.doc.toString()) return;
      suppressChange = true;
      try {
        view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: next } });
      } finally {
        suppressChange = false;
      }
    },
    getSelection() {
      const sel = view.state.selection.main;
      const text = view.state.sliceDoc(sel.from, sel.to);
      const startLine = view.state.doc.lineAt(sel.from).number;
      const endLine = view.state.doc.lineAt(sel.to).number;
      return { text, startLine, endLine };
    },
    focus() {
      view.focus();
    },
    destroy() {
      view.destroy();
    },
  };
}
