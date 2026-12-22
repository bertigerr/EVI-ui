// Zero-dependency, safe DOM Markdown renderer. Strictly creates DOM nodes via textContent;
// never uses innerHTML or allows non-HTTPS links.
import { el, icon, notice, safeHttpsUrl } from "./dom.js";

const INLINE_RE = /(`[^`\n]+`)|(\[([^\]\n]+)\]\(([^)\s]+)\))|(\*\*([^*\n]+)\*\*)|(~~([^~\n]+)~~)|(\*([^*\n]+)\*)/g;

function appendInline(parent, text) {
  let pos = 0;
  INLINE_RE.lastIndex = 0;
  let match;
  while ((match = INLINE_RE.exec(text)) !== null) {
    if (match.index > pos) parent.append(text.slice(pos, match.index));
    if (match[1]) {
      parent.append(el("code", match[1].slice(1, -1)));
    } else if (match[2]) {
      const label = match[3];
      const href = safeHttpsUrl(match[4]);
      if (href) {
        const a = el("a", label);
        a.href = href;
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        parent.append(a);
      } else {
        parent.append(match[0]);
      }
    } else if (match[5]) {
      parent.append(el("strong", match[6]));
    } else if (match[7]) {
      parent.append(el("del", match[8]));
    } else if (match[9]) {
      parent.append(el("em", match[10]));
    }
    if (INLINE_RE.lastIndex <= pos) {
      INLINE_RE.lastIndex = pos + 1;
    }
    pos = INLINE_RE.lastIndex;
  }
  if (pos < text.length) parent.append(text.slice(pos));
}

function makeCodeBlock(lang, codeText) {
  const wrap = el("div", null, "md-code");
  const head = el("div", null, "md-code-head");
  head.append(el("span", lang || "code", "md-code-lang"));
  const copyBtn = el("button", null, "md-copy");
  copyBtn.type = "button";
  copyBtn.append(icon("copy"), el("span", "Copy"));
  copyBtn.onclick = async () => {
    try {
      await navigator.clipboard.writeText(codeText);
      notice("Code copied.");
    } catch {
      notice("Clipboard unavailable.");
    }
  };
  head.append(copyBtn);
  const pre = el("pre");
  pre.append(el("code", codeText));
  wrap.append(head, pre);
  return wrap;
}

function parseTableCells(line) {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map(cell => cell.trim());
}

function isTableSeparator(line) {
  return /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(line);
}

const HR_RE = /^\s*(?:---+|\*\*\*+|___+)\s*$/;
const QUOTE_RE = /^\s*>\s?/;
const UL_RE = /^\s*[-*•]\s+/;
const OL_RE = /^\s*\d+[.)]\s+/;

function matchFenceOpen(line) {
  const m = line.match(/^\s*(`{3,}|~{3,})(.*)$/);
  if (!m) return null;
  const marker = m[1][0];
  const info = m[2].trim();
  // CommonMark: backtick fence info strings cannot contain backticks (inline code spans).
  if (marker === "`" && info.includes("`")) return null;
  return { marker, minLen: m[1].length, lang: info.split(/\s+/, 1)[0] || "" };
}

function matchHeading(line) {
  const m = line.match(/^\s*(#{1,6})\s+(.*)$/);
  if (!m) return null;
  const text = m[2].replace(/\s+#+\s*$/, "").trim();
  return { level: Math.min(4, m[1].length), text };
}

function isTableStart(lines, idx) {
  return lines[idx].includes("|") && idx + 1 < lines.length && isTableSeparator(lines[idx + 1]);
}

function isBlockStart(lines, idx) {
  const line = lines[idx];
  return (
    !line.trim() ||
    Boolean(matchFenceOpen(line)) ||
    Boolean(matchHeading(line)) ||
    HR_RE.test(line) ||
    QUOTE_RE.test(line) ||
    UL_RE.test(line) ||
    OL_RE.test(line) ||
    isTableStart(lines, idx)
  );
}

function slugifyHeading(text, counts) {
  const base = String(text || "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, "")
    .trim()
    .replace(/\s+/g, "-") || "section";
  const n = (counts.get(base) || 0) + 1;
  counts.set(base, n);
  return n === 1 ? base : `${base}-${n}`;
}

export function extractHeadings(source) {
  const lines = String(source || "").replace(/\r\n/g, "\n").split("\n");
  const out = [];
  const counts = new Map();
  let closeRe = null;
  for (const line of lines) {
    if (closeRe) {
      if (closeRe.test(line)) closeRe = null;
      continue;
    }
    const fence = matchFenceOpen(line);
    if (fence) {
      closeRe = new RegExp(`^\\s*${fence.marker}{${fence.minLen},}\\s*$`);
      continue;
    }
    const heading = matchHeading(line);
    if (heading && heading.text) {
      out.push({ level: heading.level, text: heading.text, id: slugifyHeading(heading.text, counts) });
    }
  }
  return out;
}

export function renderMarkdown(source, { addHeadingIds = false } = {}) {
  const root = el("div", null, "md");
  const lines = String(source || "").replace(/\r\n/g, "\n").split("\n");
  const headingCounts = new Map();
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Blank line
    if (!line.trim()) {
      i++;
      continue;
    }

    // Fenced code block (``` or ~~~)
    const fence = matchFenceOpen(line);
    if (fence) {
      const closeRe = new RegExp(`^\\s*${fence.marker}{${fence.minLen},}\\s*$`);
      const buf = [];
      i++;
      while (i < lines.length) {
        if (closeRe.test(lines[i])) {
          i++;
          break;
        }
        buf.push(lines[i]);
        i++;
      }
      root.append(makeCodeBlock(fence.lang, buf.join("\n")));
      continue;
    }

    // Heading (#..######, clamped to h1..h4; bare streaming prefix like "## " consumes the line cleanly)
    const heading = matchHeading(line);
    if (heading) {
      if (heading.text) {
        const h = el("h" + heading.level, null, "md-h" + heading.level);
        if (addHeadingIds) {
          h.dataset.headingId = slugifyHeading(heading.text, headingCounts);
        }
        appendInline(h, heading.text);
        root.append(h);
      }
      i++;
      continue;
    }

    // Horizontal rule
    if (HR_RE.test(line)) {
      root.append(el("hr", null, "md-hr"));
      i++;
      continue;
    }

    // Markdown table
    if (isTableStart(lines, i)) {
      const wrap = el("div", null, "md-table-wrap");
      const table = el("table", null, "md-table");
      const thead = el("thead");
      const htr = el("tr");
      for (const cell of parseTableCells(line)) {
        const th = el("th");
        appendInline(th, cell);
        htr.append(th);
      }
      thead.append(htr);
      const tbody = el("tbody");
      i += 2;
      while (i < lines.length && lines[i].includes("|") && lines[i].trim()) {
        const tr = el("tr");
        for (const cell of parseTableCells(lines[i])) {
          const td = el("td");
          appendInline(td, cell);
          tr.append(td);
        }
        tbody.append(tr);
        i++;
      }
      table.append(thead, tbody);
      wrap.append(table);
      root.append(wrap);
      continue;
    }

    // Blockquote & GitHub-style callout alerts (> [!NOTE] .. > [!CAUTION])
    if (QUOTE_RE.test(line)) {
      const quoteLines = [];
      while (i < lines.length && QUOTE_RE.test(lines[i])) {
        quoteLines.push(lines[i].replace(QUOTE_RE, ""));
        i++;
      }
      const alertMatch = quoteLines[0]?.match(/^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*(.*)$/i);
      const bq = el(
        "blockquote",
        null,
        alertMatch ? `md-quote md-callout callout-${alertMatch[1].toLowerCase()}` : "md-quote"
      );
      if (alertMatch) {
        bq.append(el("strong", alertMatch[1].toUpperCase(), "callout-label"));
        const bodyLines = alertMatch[2] ? [alertMatch[2], ...quoteLines.slice(1)] : quoteLines.slice(1);
        if (bodyLines.length) bq.append(document.createElement("br"));
        bodyLines.forEach((ql, idx) => {
          if (idx > 0) bq.append(document.createElement("br"));
          appendInline(bq, ql);
        });
      } else {
        quoteLines.forEach((ql, idx) => {
          if (idx > 0) bq.append(document.createElement("br"));
          appendInline(bq, ql);
        });
      }
      root.append(bq);
      continue;
    }

    // Unordered list (including task list items: - [ ] / - [x])
    if (UL_RE.test(line)) {
      const ul = el("ul", null, "md-list");
      while (i < lines.length && UL_RE.test(lines[i])) {
        const li = el("li");
        const content = lines[i].replace(UL_RE, "");
        const task = content.match(/^\[([ xX])\]\s+(.*)$/);
        if (task) {
          li.className = "md-task-item";
          const box = document.createElement("input");
          box.type = "checkbox";
          box.disabled = true;
          box.checked = task[1].toLowerCase() === "x";
          box.setAttribute("aria-hidden", "true");
          li.append(box, " ");
          appendInline(li, task[2]);
        } else {
          appendInline(li, content);
        }
        ul.append(li);
        i++;
      }
      root.append(ul);
      continue;
    }

    // Ordered list
    if (OL_RE.test(line)) {
      const ol = el("ol", null, "md-list");
      while (i < lines.length && OL_RE.test(lines[i])) {
        const li = el("li");
        appendInline(li, lines[i].replace(OL_RE, ""));
        ol.append(li);
        i++;
      }
      root.append(ol);
      continue;
    }

    // Paragraph (always consumes at least the current line so the outer loop strictly advances)
    const paraLines = [lines[i++]];
    while (i < lines.length && !isBlockStart(lines, i)) {
      paraLines.push(lines[i]);
      i++;
    }
    const p = el("p");
    paraLines.forEach((pl, idx) => {
      if (idx > 0) p.append(document.createElement("br"));
      appendInline(p, pl);
    });
    root.append(p);
  }

  return root;
}
