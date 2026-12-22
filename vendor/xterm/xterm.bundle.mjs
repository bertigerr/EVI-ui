// Self-hosted ES module wrapper for official @xterm/xterm + @xterm/addon-fit UMD builds (MIT).
// Loads strictly from same-origin `vendor/xterm/*.umd.js` under CSP `script-src 'self'` (zero eval).

let loadedPromise = null;

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[data-evi-vendor="${src}"]`);
    if (existing?.dataset.loaded === "1") {
      resolve();
      return;
    }
    const script = document.createElement("script");
    script.src = src;
    script.dataset.eviVendor = src;
    script.onload = () => {
      script.dataset.loaded = "1";
      resolve();
    };
    script.onerror = () => reject(new Error(`Failed to load ${src}`));
    document.head.append(script);
  });
}

async function ensureLoaded() {
  if (!loadedPromise) {
    loadedPromise = (async () => {
      await loadScript("vendor/xterm/xterm.umd.js");
      await loadScript("vendor/xterm/addon-fit.umd.js");
      const Terminal = window.Terminal;
      const FitAddon = window.FitAddon?.FitAddon || window.FitAddon;
      if (typeof Terminal !== "function") {
        throw new Error("xterm Terminal global missing after script load");
      }
      return { Terminal, FitAddon };
    })();
  }
  return loadedPromise;
}

const loaded = await ensureLoaded();
export const Terminal = loaded.Terminal;
export const FitAddon = loaded.FitAddon;
