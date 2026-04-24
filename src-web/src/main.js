import { loadConfig, applyThemeVars } from "./core/config.js";
import { Shell } from "./layout/Shell.js";
import { BootScreen } from "./boot/BootScreen.js";
import { getState, setState } from "./core/store.js";
import { mountCommandPalette } from "./layout/CommandPalette.js";
import * as wm from "./core/windowManager.js";
import { loadPersisted, savePersisted } from "./core/persistence.js";
import { emit, on } from "./core/events.js";
import { aiCursor } from "./layout/AICursor.js";
import { openUrl } from "./core/api.js";
import { installScreenshotShortcuts } from "./layout/ScreenshotAnnotator.js";

installScreenshotShortcuts();

// Interceptor global: todos los links externos (target="_blank" o http/https)
// se abren con openUrl (xdg-open del sistema) en vez de dentro del webview.
document.addEventListener("click", (e) => {
  const a = e.target.closest?.("a[href]");
  if (!a) return;
  const href = a.getAttribute("href") || "";
  if (/^https?:\/\//i.test(href)) {
    e.preventDefault();
    openUrl(href).catch(err => console.warn("openUrl failed:", err));
  }
}, true);

// AI Bridge — expose helpers so the Rust bridge (via eval) can drive Lumen.
// The bridge is opt-in (LUMEN_AI_BRIDGE=1 env var on the Rust side).
window.__lumen_ai__ = {
  wm,
  getState,
  setState,
  open: (view) => wm.open(view),
  close: (id) => wm.close(id),
  emit,
  on,
  loadPersisted,
  savePersisted,
  cursor: aiCursor,
  version: "0.1.0",
};

async function boot() {
  await loadConfig();
  applyThemeVars();

  const { theme } = getState();
  if (theme) document.documentElement.setAttribute("data-theme", theme);

  // Global keyboard shortcuts (command palette)
  mountCommandPalette();

  const app = document.getElementById("app");
  app.innerHTML = "";

  // Render shell first (invisible behind boot screen)
  const shell = Shell();
  app.appendChild(shell);

  // Boot screen — renders on top, calls onComplete when done
  const bootEl = BootScreen({
    onComplete({ profile, skipAnimation }) {
      if (profile) setState({ profile });

      if (skipAnimation) {
        shell.classList.add("shell-visible");
        return;
      }

      shell.classList.add("shell-entering");
      setTimeout(() => shell.classList.add("shell-visible"), 40);
    },
  });

  if (bootEl) {
    app.appendChild(bootEl);
  }
}

boot();
