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
  let inFence = false;
  for (const line of lines) {
    if (/^\s*(`{3,}|~{3,})/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const m = line.match(/^\s*(#{1,4})\s+(.+?)\s*#*$/);
    if (m) {
      const level = Math.min(4, m[1].length);
      const text = m[2].trim();
      out.push({ level, text, id: slugifyHeading(text, counts) });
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
    const fence = line.match(/^\s*(`{3,}|~{3,})\s*([\w.+-]*)\s*$/);
    if (fence) {
      const marker = fence[1][0];
      const minLen = fence[1].length;
      const lang = fence[2] || "";
      const buf = [];
      i++;
      while (i < lines.length) {
        const closeRe = new RegExp(`^\\s*${marker}{${minLen},}\\s*$`);
        if (closeRe.test(lines[i])) {
          i++;
          break;
        }
        buf.push(lines[i]);
        i++;
      }
      root.append(makeCodeBlock(lang, buf.join("\n")));
      continue;
    }

    // Heading (#..####)
    const heading = line.match(/^\s*(#{1,4})\s+(.+?)\s*#*$/);
    if (heading) {
      const level = Math.min(4, heading[1].length);
      const h = el("h" + level, null, "md-h" + level);
      if (addHeadingIds) {
        h.dataset.headingId = slugifyHeading(heading[2].trim(), headingCounts);
      }
      appendInline(h, heading[2]);
      root.append(h);
      i++;
      continue;
    }

    // Horizontal rule
    if (/^\s*(?:---+|\*\*\*+|___+)\s*$/.test(line)) {
      root.append(el("hr", null, "md-hr"));
      i++;
      continue;
    }

    // Markdown table
    if (line.includes("|") && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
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
    if (/^\s*>\s?/.test(line)) {
      const quoteLines = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
        quoteLines.push(lines[i].replace(/^\s*>\s?/, ""));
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
    if (/^\s*[-*•]\s+/.test(line)) {
      const ul = el("ul", null, "md-list");
      while (i < lines.length && /^\s*[-*•]\s+/.test(lines[i])) {
        const li = el("li");
        const content = lines[i].replace(/^\s*[-*•]\s+/, "");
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
    if (/^\s*\d+[.)]\s+/.test(line)) {
      const ol = el("ol", null, "md-list");
      while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) {
        const li = el("li");
        appendInline(li, lines[i].replace(/^\s*\d+[.)]\s+/, ""));
        ol.append(li);
        i++;
      }
      root.append(ol);
      continue;
    }

    // Paragraph
    const paraLines = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^\s*(`{3,}|~{3,})/.test(lines[i]) &&
      !/^\s*#{1,4}\s+/.test(lines[i]) &&
      !/^\s*(?:---+|\*\*\*+|___+)\s*$/.test(lines[i]) &&
      !/^\s*>\s?/.test(lines[i]) &&
      !/^\s*[-*•]\s+/.test(lines[i]) &&
      !/^\s*\d+[.)]\s+/.test(lines[i]) &&
      !(lines[i].includes("|") && i + 1 < lines.length && isTableSeparator(lines[i + 1]))
    ) {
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
