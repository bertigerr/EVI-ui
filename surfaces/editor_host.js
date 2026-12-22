// Unified code/document editor host.
// Lazily loads the offline self-hosted CodeMirror 6 bundle (EVI-ui/vendor/codemirror/)
// when present, with an instant zero-dependency line-numbered textarea fallback.
import { el } from "../dom.js";

let cmLoaderPromise = null;

async function tryLoadCodeMirror() {
  if (!cmLoaderPromise) {
    cmLoaderPromise = import("../vendor/codemirror/codemirror.bundle.mjs").catch(() => null);
  }
  return cmLoaderPromise;
}

function lineNumberForOffset(text, offset) {
  let line = 1;
  const end = Math.min(text.length, Math.max(0, offset));
  for (let i = 0; i < end; i++) {
    if (text.charCodeAt(i) === 10) line++;
  }
  return line;
}

export function createEditorHost(
  parent,
  { value = "", language = "text", readOnly = false, onChange, onSave, onScrollFraction } = {}
) {
  const wrap = el("div", null, "editor-host");
  parent.append(wrap);

  let destroyed = false;
  let cmHandle = null;
  let currentValue = String(value ?? "");

  // Immediate zero-dep fallback editor (upgraded seamlessly if CodeMirror bundle loads).
  const fallback = el("div", null, "editor-fallback");
  const gutter = el("pre", "1", "editor-gutter");
  gutter.setAttribute("aria-hidden", "true");
  const ta = el("textarea", null, "editor-textarea");
  ta.value = currentValue;
  ta.readOnly = Boolean(readOnly);
  ta.spellcheck = language === "markdown" || language === "asciidoc" || language === "text";
  ta.setAttribute("aria-label", `${language} editor`);

  function syncGutter() {
    const count = Math.max(1, ta.value.split("\n").length);
    const nums = [];
    for (let i = 1; i <= count; i++) nums.push(String(i));
    gutter.textContent = nums.join("\n");
  }
  syncGutter();

  ta.addEventListener("input", () => {
    currentValue = ta.value;
    syncGutter();
    onChange?.(currentValue);
  });

  ta.addEventListener("scroll", () => {
    gutter.scrollTop = ta.scrollTop;
    const max = ta.scrollHeight - ta.clientHeight;
    if (max > 0) onScrollFraction?.(ta.scrollTop / max);
  }, { passive: true });

  ta.addEventListener("keydown", e => {
    if ((e.ctrlKey || e.metaKey) && e.code === "KeyS") {
      e.preventDefault();
      onSave?.();
      return;
    }
    if (e.key === "Tab" && !readOnly) {
      e.preventDefault();
      const start = ta.selectionStart;
      const end = ta.selectionEnd;
      const before = ta.value.slice(0, start);
      const selected = ta.value.slice(start, end);
      const after = ta.value.slice(end);
      if (e.shiftKey) {
        if (before.endsWith("  ")) {
          ta.value = before.slice(0, -2) + selected + after;
          ta.selectionStart = Math.max(0, start - 2);
          ta.selectionEnd = Math.max(0, end - 2);
        }
      } else {
        ta.value = before + "  " + selected + after;
        ta.selectionStart = start + 2;
        ta.selectionEnd = end + 2;
      }
      currentValue = ta.value;
      syncGutter();
      onChange?.(currentValue);
    }
  });

  fallback.append(gutter, ta);
  wrap.append(fallback);

  // Lazy upgrade to self-hosted CodeMirror 6 when bundled in EVI-ui/vendor/codemirror/.
  tryLoadCodeMirror().then(mod => {
    if (destroyed || !mod || typeof mod.mountCodeMirror !== "function") return;
    const cmWrap = el("div", null, "editor-cm");
    const initial = currentValue;
    try {
      cmHandle = mod.mountCodeMirror(cmWrap, {
        value: initial,
        language,
        readOnly: Boolean(readOnly),
        onChange(nextText) {
          currentValue = nextText;
          onChange?.(nextText);
        },
        onSave() {
          onSave?.();
        },
        onScrollFraction(frac) {
          onScrollFraction?.(frac);
        },
      });
      fallback.remove();
      wrap.append(cmWrap);
    } catch {
      cmHandle = null;
    }
  });

  return {
    element: wrap,
    getValue() {
      return cmHandle ? cmHandle.getValue() : ta.value;
    },
    setValue(nextText) {
      currentValue = String(nextText ?? "");
      if (cmHandle) {
        cmHandle.setValue(currentValue);
      } else {
        ta.value = currentValue;
        syncGutter();
      }
    },
    setReadOnly(flag) {
      if (cmHandle && typeof cmHandle.setReadOnly === "function") {
        cmHandle.setReadOnly(Boolean(flag));
      } else {
        ta.readOnly = Boolean(flag);
      }
    },
    getSelection() {
      if (cmHandle && typeof cmHandle.getSelection === "function") {
        return cmHandle.getSelection();
      }
      const start = ta.selectionStart ?? 0;
      const end = ta.selectionEnd ?? start;
      const text = ta.value.slice(start, end);
      return {
        text,
        startLine: lineNumberForOffset(ta.value, start),
        endLine: lineNumberForOffset(ta.value, Math.max(start, end)),
      };
    },
    focus() {
      if (cmHandle && typeof cmHandle.focus === "function") cmHandle.focus();
      else ta.focus();
    },
    destroy() {
      destroyed = true;
      if (cmHandle && typeof cmHandle.destroy === "function") cmHandle.destroy();
      cmHandle = null;
      wrap.remove();
    },
  };
}
