#!/usr/bin/env python3
"""Fetch and verify pinned MIT/Apache-2.0 offline browser bundles into EVI-ui/vendor/.

Run manually by maintainers when refreshing vendored frontend assets; end users never need
Node, npm, or external CDNs to run `python3 EVI-ui/serve.py`.
"""

from __future__ import annotations

import base64
import hashlib
import io
import json
import re
import tarfile
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
VENDOR = ROOT / "vendor"
USER_AGENT = "evi-ui-vendor-fetch/1.0"

NPM_SPECS = [
    {
        "name": "pdfjs-dist",
        "version": "4.10.38",
        "license": "Apache-2.0",
        "files": {
            "package/build/pdf.min.mjs": "pdfjs/pdf.min.mjs",
            "package/build/pdf.worker.min.mjs": "pdfjs/pdf.worker.min.mjs",
        },
    },
    {
        "name": "@asciidoctor/core",
        "version": "2.2.8",
        "license": "MIT",
        "files": {
            "package/dist/browser/asciidoctor.min.js": "asciidoctor/asciidoctor.min.js",
        },
    },
    {
        "name": "@xterm/xterm",
        "version": "5.5.0",
        "license": "MIT",
        "files": {
            "package/lib/xterm.js": "xterm/xterm.umd.js",
            "package/css/xterm.css": "xterm/xterm.css",
        },
    },
    {
        "name": "@xterm/addon-fit",
        "version": "0.10.0",
        "license": "MIT",
        "files": {
            "package/lib/addon-fit.js": "xterm/addon-fit.umd.js",
        },
    },
]


def _fetch_bytes(url: str) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=45) as resp:
        return resp.read()


def _verify_npm_integrity(raw: bytes, integrity: str) -> None:
    algo, _, expected_b64 = integrity.partition("-")
    if algo == "sha512":
        actual = base64.b64encode(hashlib.sha512(raw).digest()).decode("ascii")
        if actual != expected_b64:
            raise RuntimeError(f"Tarball sha512 mismatch: expected {expected_b64}, got {actual}")
    elif algo == "sha1":
        actual = base64.b64encode(hashlib.sha1(raw, usedforsecurity=False).digest()).decode("ascii")
        if actual != expected_b64:
            raise RuntimeError(f"Tarball sha1 mismatch: expected {expected_b64}, got {actual}")


def fetch_npm_bundles() -> list[dict[str, object]]:
    records: list[dict[str, object]] = []
    for spec in NPM_SPECS:
        pkg = str(spec["name"])
        ver = str(spec["version"])
        meta_url = f"https://registry.npmjs.org/{pkg}/{ver}"
        print(f"Fetching npm metadata: {pkg}@{ver} ...", flush=True)
        meta = json.loads(_fetch_bytes(meta_url).decode("utf-8"))
        dist = meta["dist"]
        tarball_url = str(dist["tarball"])
        integrity = str(dist.get("integrity") or "")
        tar_bytes = _fetch_bytes(tarball_url)
        if integrity:
            _verify_npm_integrity(tar_bytes, integrity)
        file_hashes: dict[str, dict[str, object]] = {}
        with tarfile.open(fileobj=io.BytesIO(tar_bytes), mode="r:gz") as tf:
            members = {m.name: m for m in tf.getmembers() if m.isfile()}
            for src_member, dest_rel in spec["files"].items():
                if src_member not in members:
                    raise RuntimeError(f"Missing {src_member} in {pkg}@{ver}")
                extracted = tf.extractfile(members[src_member])
                if extracted is None:
                    raise RuntimeError(f"Cannot extract {src_member}")
                content = extracted.read()
                dest = VENDOR / dest_rel
                dest.parent.mkdir(parents=True, exist_ok=True)
                dest.write_bytes(content)
                file_hashes[dest_rel] = {
                    "bytes": len(content),
                    "sha256": hashlib.sha256(content).hexdigest(),
                }
                print(f"  wrote vendor/{dest_rel} ({len(content):,} B)", flush=True)
        records.append({
            "package": pkg,
            "version": ver,
            "license": spec["license"],
            "source_url": tarball_url,
            "tarball_integrity": integrity,
            "files": file_hashes,
        })
    return records


def fetch_codemirror_bundle() -> dict[str, object]:
    """Fetch pinned self-contained CodeMirror 6 browser ESM bundle (MIT) with zero runtime CDN calls."""
    # Single self-contained bundle of codemirror + state + view + language packs via esm.sh ?bundle-deps.
    cm_url = (
        "https://esm.sh/v135/codemirror@6.0.1/es2022/codemirror.bundle.mjs"
    )
    # Use esm.sh bundle endpoint that inlines deps cleanly into one self-contained ESM file.
    packages = {
        "codemirror.esm.mjs": "https://esm.sh/codemirror@6.0.1?bundle&target=es2022",
        "lang-markdown.esm.mjs": "https://esm.sh/@codemirror/lang-markdown@6.3.1?bundle&target=es2022&deps=codemirror@6.0.1",
        "lang-json.esm.mjs": "https://esm.sh/@codemirror/lang-json@6.0.1?bundle&target=es2022&deps=codemirror@6.0.1",
        "lang-html.esm.mjs": "https://esm.sh/@codemirror/lang-html@6.4.9?bundle&target=es2022&deps=codemirror@6.0.1",
        "lang-javascript.esm.mjs": "https://esm.sh/@codemirror/lang-javascript@6.2.2?bundle&target=es2022&deps=codemirror@6.0.1",
        "lang-python.esm.mjs": "https://esm.sh/@codemirror/lang-python@6.1.6?bundle&target=es2022&deps=codemirror@6.0.1",
        "lang-css.esm.mjs": "https://esm.sh/@codemirror/lang-css@6.3.1?bundle&target=es2022&deps=codemirror@6.0.1",
    }
    _ = cm_url
    cm_dir = VENDOR / "codemirror"
    cm_dir.mkdir(parents=True, exist_ok=True)

    # First try downloading the single bundled codemirror entry and verify it has no remote imports.
    print("Fetching CodeMirror 6 standalone ESM bundle ...", flush=True)
    raw_entry = _fetch_bytes(packages["codemirror.esm.mjs"]).decode("utf-8")
    # Follow single-line esm.sh export redirect (e.g. `export * from "/codemirror@6.0.1/es2022/codemirror.bundle.mjs";`)
    redir = re.search(r'export\s+\*\s+from\s+"([^"]+)"', raw_entry)
    if redir and len(raw_entry) < 600:
        target_path = redir.group(1)
        resolved_url = f"https://esm.sh{target_path}" if target_path.startswith("/") else target_path
        print(f"  following bundle URL: {resolved_url}", flush=True)
        raw_entry = _fetch_bytes(resolved_url).decode("utf-8")

    # Verify zero remote http(s) or root-relative `/...` imports remain inside the bundle.
    ext_imports = re.findall(r'(?:from|import)\s*["\']((?:https?:)?//[^"\']+|/[^"\']+)["\']', raw_entry)
    if ext_imports:
        raise RuntimeError(f"CodeMirror bundle still contains external imports: {ext_imports[:5]}")

    cm_core_path = cm_dir / "codemirror.core.mjs"
    cm_core_bytes = raw_entry.encode("utf-8")
    cm_core_path.write_bytes(cm_core_bytes)
    print(f"  wrote vendor/codemirror/codemirror.core.mjs ({len(cm_core_bytes):,} B)", flush=True)

    wrapper_src = """// Self-hosted CodeMirror 6 mount helper for EVI Active Space (MIT, zero CDN).
import { basicSetup, EditorView } from "./codemirror.core.mjs";

export function mountCodeMirror(parent, { value = "", readOnly = false, onChange, onSave, onScrollFraction } = {}) {
  let suppressChange = false;
  const theme = EditorView.theme({
    "&": {
      height: "100%",
      backgroundColor: "transparent",
      color: "var(--ink)",
    },
    ".cm-content": {
      caretColor: "var(--accent)",
      fontFamily: "var(--mono)",
      padding: "0.75rem 0",
    },
    ".cm-gutters": {
      backgroundColor: "color-mix(in srgb, var(--dock) 70%, var(--desk))",
      color: "var(--dim)",
      borderRight: "1px solid var(--cut)",
    },
    ".cm-activeLineGutter, .cm-activeLine": {
      backgroundColor: "color-mix(in srgb, var(--accent) 8%, transparent)",
    },
    "&.cm-focused": { outline: "none" },
  });

  const view = new EditorView({
    doc: String(value ?? ""),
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
    parent,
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
"""
    wrapper_path = cm_dir / "codemirror.bundle.mjs"
    wrapper_bytes = wrapper_src.encode("utf-8")
    wrapper_path.write_bytes(wrapper_bytes)
    print(f"  wrote vendor/codemirror/codemirror.bundle.mjs ({len(wrapper_bytes):,} B)", flush=True)

    return {
        "package": "codemirror",
        "version": "6.0.1",
        "license": "MIT",
        "source_url": packages["codemirror.esm.mjs"],
        "files": {
            "codemirror/codemirror.core.mjs": {
                "bytes": len(cm_core_bytes),
                "sha256": hashlib.sha256(cm_core_bytes).hexdigest(),
            },
            "codemirror/codemirror.bundle.mjs": {
                "bytes": len(wrapper_bytes),
                "sha256": hashlib.sha256(wrapper_bytes).hexdigest(),
            },
        },
    }


def main() -> int:
    VENDOR.mkdir(parents=True, exist_ok=True)
    records = fetch_npm_bundles()
    records.append(fetch_codemirror_bundle())
    # Also hash local hand-written wrappers in vendor/
    local_files: dict[str, dict[str, object]] = {}
    for rel in ("asciidoctor/adoc-worker.js", "xterm/xterm.bundle.mjs"):
        p = VENDOR / rel
        if p.is_file():
            raw = p.read_bytes()
            local_files[rel] = {"bytes": len(raw), "sha256": hashlib.sha256(raw).hexdigest()}

    manifest = {
        "schema": "evi.ui_vendor.v1",
        "packages": records,
        "wrappers": local_files,
    }
    manifest_path = VENDOR / "MANIFEST.json"
    manifest_path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    print(f"Wrote {manifest_path}", flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
