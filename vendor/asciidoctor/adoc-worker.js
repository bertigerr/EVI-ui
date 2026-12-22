/* global importScripts, Asciidoctor */
// Offline AsciiDoc Web Worker using self-hosted Asciidoctor.js (MIT) in strict safe:"secure" mode.
// Disables include:: directives and file I/O; output HTML is rendered inside a static sandboxed iframe.
"use strict";

importScripts("./asciidoctor.min.js");

const asciidoctor = Asciidoctor();

self.onmessage = function (event) {
  const data = event.data || {};
  const id = data.id;
  try {
    const html = asciidoctor.convert(String(data.source || ""), {
      safe: "secure",
      standalone: false,
      attributes: {
        showtitle: true,
        "allow-uri-read": false,
      },
    });
    self.postMessage({ id, html: String(html || "") });
  } catch (err) {
    self.postMessage({ id, error: String(err && err.message ? err.message : "AsciiDoc render failed") });
  }
};
