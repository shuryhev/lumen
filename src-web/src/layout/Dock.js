import { Icon } from "../ui/Icon.js";
import * as wm from "../core/windowManager.js";
import { on } from "../core/events.js";

const apps = [
  { id: "dashboard",   label: "Dashboard", icon: "dashboard" },
  { id: "projects",    label: "Proyectos", icon: "folder" },
  { id: "chat",        label: "Chat",      icon: "chat" },
  { id: "environment", label: "Variables", icon: "key" },
  { id: "agents",      label: "Agentes",   icon: "sparkles" },
  { id: "mcps",        label: "MCPs",      icon: "plus" },
  { id: "activity",    label: "Actividad", icon: "activity" },
  { id: "notes",       label: "Notas",     icon: "check" },
  { id: "settings",    label: "Ajustes",   icon: "settings" },
];

export function Dock() {
  const el = document.createElement("div");
  el.className = "dock";

  function render() {
    const openApps = wm.getOpenApps();
    const focused = wm.getFocused();
    const focusedApps = new Set(
      focused
        ? (wm.isGroup(focused) ? focused.tiles.map(t => t.app) : [focused.app])
        : []
    );

    el.innerHTML = apps.map(app => `
      <div class="dock__item ${openApps.has(app.id) ? "open" : ""} ${focusedApps.has(app.id) ? "focused" : ""}"
           data-app="${app.id}" title="${app.label}">
        ${Icon(app.icon)}
      </div>
    `).join("");
  }

  render();

  el.addEventListener("click", (e) => {
    const item = e.target.closest(".dock__item");
    if (!item) return;
    const appId = item.dataset.app;
    const existing = wm.findByApp(appId);
    if (existing) {
      const focused = wm.getFocused();
      const focusedApps = new Set(
        focused
          ? (wm.isGroup(focused) ? focused.tiles.map(t => t.app) : [focused.app])
          : []
      );
      if (focusedApps.has(appId) && !existing.minimized) {
        wm.minimize(existing.id);
      } else {
        existing.minimized = false;
        wm.focus(existing.id);
      }
    } else {
      const group = wm.getItems().find(it => wm.isGroup(it) && it.tiles.some(t => t.app === appId));
      if (group) {
        group.minimized = false;
        wm.focus(group.id);
      } else {
        wm.open(appId);
      }
    }
  });

  on("windows:change", () => { if (el.isConnected) render(); });

  return el;
}
