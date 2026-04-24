import { Icon } from "../ui/Icon.js";
import { Logo } from "../ui/Logo.js";
import { toggleTheme } from "../core/theme.js";
import { getState } from "../core/store.js";
import * as wm from "../core/windowManager.js";
import { on } from "../core/events.js";
import { TokenMonitor } from "./TokenMonitor.js";

const titles = {
  chat: "Claude",
  dashboard: "Dashboard",
  projects: "Proyectos",
  activity: "Actividad",
  environment: "Variables",
  settings: "Ajustes",
  agents: "Agentes",
  mcps: "MCPs",
  notes: "Notas",
};

export function StatusBar() {
  const el = document.createElement("div");
  el.className = "statusbar";

  function render() {
    const { config, theme, activeProject } = getState();
    const identity = config.identity || {};
    const focused = wm.getFocused();
    let contextLabel = "";
    if (focused) {
      contextLabel = wm.isGroup(focused)
        ? focused.tiles.map(t => titles[t.app] || t.app).join(" · ")
        : (titles[focused.app] || "");
    }

    el.innerHTML = `
      <div class="statusbar__left">
        <div class="statusbar__menu" data-action="cmdk" title="Paleta de comandos (Ctrl+K)">
          ${Logo({ size: 10 })}
          <span>${identity.name || "Lumen"}</span>
        </div>
        ${contextLabel ? `<div class="statusbar__divider"></div><div class="statusbar__item" style="color: var(--text);">${contextLabel}</div>` : ""}
        ${activeProject ? `<div class="statusbar__divider"></div><div class="statusbar__item statusbar__project" title="${escHtml(activeProject.path)}">📁 ${escHtml(activeProject.name)}</div>` : ""}
      </div>

      <div class="statusbar__right">
        <div id="statusbar-tokens"></div>
        <div class="statusbar__item" data-action="theme" title="Cambiar tema">${Icon(theme === "dark" ? "sun" : "moon")}</div>
        <div class="statusbar__clock" id="statusbar-clock"></div>
      </div>
    `;

    const tokens = el.querySelector("#statusbar-tokens");
    tokens.appendChild(TokenMonitor());

    const clockEl = el.querySelector("#statusbar-clock");
    const updateClock = () => {
      const now = new Date();
      const days = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];
      const time = now.toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });
      clockEl.textContent = `${days[now.getDay()]} ${now.getDate()} · ${time}`;
    };
    updateClock();
  }

  render();
  const clockInt = setInterval(() => {
    if (!el.isConnected) return clearInterval(clockInt);
    const clockEl = el.querySelector("#statusbar-clock");
    if (!clockEl) return;
    const now = new Date();
    const days = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];
    const time = now.toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });
    clockEl.textContent = `${days[now.getDay()]} ${now.getDate()} · ${time}`;
  }, 30_000);

  el.addEventListener("click", (e) => {
    const item = e.target.closest("[data-action]");
    if (!item) return;
    if (item.dataset.action === "theme") toggleTheme();
    else if (item.dataset.action === "cmdk") {
      // Trigger keyboard shortcut programmatically
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "k", ctrlKey: true, bubbles: true }));
    }
  });

  on("windows:change", () => { if (el.isConnected) render(); });
  on("state:change", () => { if (el.isConnected) render(); });
  on("project:change", () => { if (el.isConnected) render(); });

  return el;
}

function escHtml(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
