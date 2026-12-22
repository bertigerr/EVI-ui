// Unified document & media sources for Active Space surfaces:
// Local File System Access API (readwrite or download fallback),
// EVI-core Workbench Files API (base_sha256 optimistic lock),
// and EVI-core skill Artifacts (/api/v1/artifacts/<id>).

const MAX_TEXT_BYTES = 2 * 1024 * 1024;
const MAX_BINARY_BYTES = 32 * 1024 * 1024;

const EXT_KIND = Object.freeze({
  md: "markdown",
  markdown: "markdown",
  mkd: "markdown",
  adoc: "asciidoc",
  asciidoc: "asciidoc",
  asc: "asciidoc",
  pdf: "pdf",
  json: "json",
  jsonl: "code",
  geojson: "json",
  html: "html",
  htm: "html",
  png: "image",
  jpg: "image",
  jpeg: "image",
  webp: "image",
  gif: "image",
  avif: "image",
  svg: "image",
});

const EXT_LANG = Object.freeze({
  md: "markdown",
  markdown: "markdown",
  adoc: "asciidoc",
  asciidoc: "asciidoc",
  json: "json",
  html: "html",
  htm: "html",
  js: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  ts: "typescript",
  tsx: "typescript",
  jsx: "javascript",
  py: "python",
  css: "css",
  toml: "toml",
  yaml: "yaml",
  yml: "yaml",
  xml: "xml",
  sql: "sql",
  sh: "shell",
  bash: "shell",
  zsh: "shell",
  rs: "rust",
  go: "go",
  txt: "text",
  csv: "csv",
});

export function fileExtension(name = "") {
  const clean = String(name || "").split(/[\\/]/).pop() || "";
  const idx = clean.lastIndexOf(".");
  return idx > 0 ? clean.slice(idx + 1).toLowerCase() : "";
}

export function detectKind(name = "", mime = "") {
  const ext = fileExtension(name);
  if (ext && EXT_KIND[ext]) return EXT_KIND[ext];
  const m = String(mime || "").toLowerCase().split(";")[0].trim();
  if (m === "application/pdf") return "pdf";
  if (m === "text/markdown") return "markdown";
  if (m === "text/asciidoc") return "asciidoc";
  if (m === "application/json" || m.endsWith("+json")) return "json";
  if (m === "text/html") return "html";
  if (/^image\/(png|jpeg|webp|gif|avif|svg\+xml)$/.test(m)) return "image";
  return "code";
}

export function detectLanguage(name = "", mime = "") {
  const ext = fileExtension(name);
  if (ext && EXT_LANG[ext]) return EXT_LANG[ext];
  const kind = detectKind(name, mime);
  if (kind === "markdown" || kind === "asciidoc" || kind === "json" || kind === "html") return kind;
  return "text";
}

function downloadCopy(filename, text) {
  const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename || "document.txt";
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function createLocalFileSource(handleOrFile, displayPath = "") {
  const isHandle = Boolean(handleOrFile && typeof handleOrFile.getFile === "function");
  const name = handleOrFile?.name || displayPath.split("/").pop() || "file";
  const path = displayPath || name;
  const kind = detectKind(name, isHandle ? "" : handleOrFile?.type || "");
  const language = detectLanguage(name, isHandle ? "" : handleOrFile?.type || "");
  let cachedFile = isHandle ? null : handleOrFile;

  async function getFile() {
    if (isHandle) {
      cachedFile = await handleOrFile.getFile();
    }
    return cachedFile;
  }

  return {
    originType: "local",
    badge: isHandle ? "Local" : "Local (copy)",
    name,
    path,
    kind,
    language,
    editable: kind !== "pdf" && kind !== "image",
    canDirectSave: Boolean(isHandle && typeof handleOrFile.createWritable === "function"),
    async readText() {
      const file = await getFile();
      if (!file) throw new Error("File is no longer accessible.");
      const slice = file.slice(0, MAX_TEXT_BYTES);
      const buf = await slice.arrayBuffer();
      const text = new TextDecoder("utf-8", { fatal: false }).decode(buf);
      if (text.includes("\0")) {
        throw new Error("Binary file cannot be edited as text.");
      }
      return {
        text,
        size: file.size,
        truncated: file.size > MAX_TEXT_BYTES,
        mime: file.type || "text/plain",
        sha256: null,
      };
    },
    async readBlob() {
      const file = await getFile();
      if (!file) throw new Error("File is no longer accessible.");
      if (file.size > MAX_BINARY_BYTES) {
        throw new Error(`File exceeds ${Math.round(MAX_BINARY_BYTES / (1024 * 1024))} MiB preview limit.`);
      }
      return {
        blob: file,
        size: file.size,
        mime: file.type || (kind === "pdf" ? "application/pdf" : "application/octet-stream"),
      };
    },
    async writeText(text) {
      if (isHandle && typeof handleOrFile.createWritable === "function") {
        if (typeof handleOrFile.queryPermission === "function") {
          let perm = await handleOrFile.queryPermission({ mode: "readwrite" });
          if (perm !== "granted" && typeof handleOrFile.requestPermission === "function") {
            perm = await handleOrFile.requestPermission({ mode: "readwrite" });
          }
          if (perm !== "granted") {
            throw new Error("Write permission was denied for this local file.");
          }
        }
        const writable = await handleOrFile.createWritable();
        await writable.write(text);
        await writable.close();
        cachedFile = await handleOrFile.getFile();
        return { savedDirect: true, size: cachedFile.size, sha256: null };
      }
      downloadCopy(name, text);
      return { savedDirect: false, downloaded: true, size: new Blob([text]).size, sha256: null };
    },
  };
}

export function createWorkbenchFileSource(getSession, workbench, relPath, meta = {}) {
  const name = relPath.split("/").pop() || relPath;
  const kind = detectKind(name, meta.mime || "");
  const language = detectLanguage(name, meta.mime || "");
  let lastSha256 = meta.sha256 || null;

  function requireSession() {
    const sess = getSession?.();
    if (!sess?.online) throw new Error("Link an EVI node to access workbench files.");
    return sess;
  }

  return {
    originType: "workbench",
    badge: `WB · ${workbench}`,
    workbench,
    name,
    path: relPath,
    kind,
    language,
    editable: kind !== "pdf" && kind !== "image",
    canDirectSave: true,
    getLastSha256: () => lastSha256,
    async readText() {
      const sess = requireSession();
      const q = `files/read?workbench=${encodeURIComponent(workbench)}&path=${encodeURIComponent(relPath)}`;
      const res = await sess.api(q);
      lastSha256 = res.sha256 || null;
      return {
        text: String(res.content ?? ""),
        size: Number(res.size ?? 0),
        truncated: Boolean(res.truncated),
        mime: res.mime || "text/plain",
        sha256: lastSha256,
        scrubbed: Boolean(res.scrubbed),
      };
    },
    async readBlob() {
      const sess = requireSession();
      const q = `files/raw?workbench=${encodeURIComponent(workbench)}&path=${encodeURIComponent(relPath)}`;
      const { blob, contentType } = await sess.apiBlob(q);
      return {
        blob,
        size: blob.size,
        mime: contentType || (kind === "pdf" ? "application/pdf" : "application/octet-stream"),
      };
    },
    async writeText(text, baseSha256 = lastSha256, { force = false } = {}) {
      const sess = requireSession();
      const payload = {
        workbench,
        path: relPath,
        content: text,
      };
      if (!force && baseSha256) payload.base_sha256 = baseSha256;
      if (force) payload.force = true;
      const res = await sess.api("files/write", payload);
      lastSha256 = res.sha256 || null;
      return { savedDirect: true, size: Number(res.size ?? 0), sha256: lastSha256 };
    },
  };
}

export function createArtifactSource(getSession, artifact) {
  const id = String(artifact?.id || "");
  const name = String(artifact?.name || id || "artifact");
  const kind = detectKind(name, artifact?.mime || "");
  const language = detectLanguage(name, artifact?.mime || "");
  let cachedBlob = null;

  async function fetchBlob() {
    if (cachedBlob) return cachedBlob;
    const sess = getSession?.();
    if (!sess?.online) throw new Error("Link an EVI node to view skill artifacts.");
    cachedBlob = await sess.apiBlob("artifacts/" + encodeURIComponent(id));
    return cachedBlob;
  }

  return {
    originType: "artifact",
    badge: "Artifact",
    artifactId: id,
    name,
    path: name,
    kind,
    language,
    editable: false,
    canDirectSave: false,
    async readBlob() {
      const { blob, contentType } = await fetchBlob();
      return {
        blob,
        size: blob.size,
        mime: artifact?.mime || contentType || "application/octet-stream",
      };
    },
    async readText() {
      const { blob, mime } = await this.readBlob();
      const buf = await blob.slice(0, MAX_TEXT_BYTES).arrayBuffer();
      const text = new TextDecoder("utf-8", { fatal: false }).decode(buf);
      if (text.includes("\0")) {
        throw new Error("Binary artifact cannot be displayed as text.");
      }
      return {
        text,
        size: blob.size,
        truncated: blob.size > MAX_TEXT_BYTES,
        mime,
        sha256: artifact?.sha256 || null,
      };
    },
  };
}
