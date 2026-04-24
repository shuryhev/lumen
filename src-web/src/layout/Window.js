import * as wm from "../core/windowManager.js";
import { ChatView } from "../chat/ChatView.js";
import { Dashboard } from "../views/Dashboard.js";
import { Projects } from "../views/Projects.js";
import { Activity } from "../views/Activity.js";
import { Environment } from "../views/Environment.js";
import { Settings } from "../views/Settings.js";
import { Agents } from "../views/Agents.js";
import { MCPs } from "../views/MCPs.js";
import { Notes } from "../views/Notes.js";
import { Files } from "../views/Files.js";
import { Import } from "../views/Import.js";
import { Automations } from "../views/Automations.js";
import { Collab } from "../views/Collab.js";

const titles = {
  chat: "Claude",
  dashboard: "Dashboard",
  projects: "Proyectos",
  activity: "Actividad",
  environment: "Variables de entorno",
  settings: "Ajustes",
  agents: "Agentes",
  mcps: "MCPs",
  notes: "Notas",
  files: "Explorador",
  import: "Importar entorno",
  automations: "Automatizaciones",
  collab: "Colaboración",
};

const viewFactories = {
  chat: ChatView,
  dashboard: Dashboard,
  projects: Projects,
  activity: Activity,
  environment: Environment,
  settings: Settings,
  agents: Agents,
  mcps: MCPs,
  notes: Notes,
  files: Files,
  import: Import,
  automations: Automations,
  collab: Collab,
};

export function createItem(item) {
  return wm.isGroup(item) ? createGroup(item) : createWindow(item);
}

function createWindow(win) {
  const el = document.createElement("div");
  el.className = "window";
  el.dataset.id = win.id;

  const scrollClass = (win.app === "chat" || win.app === "notes") ? "" : "window__body--scroll";
  const viewEl = viewFactories[win.app]?.() || document.createElement("div");

  el.innerHTML = `
    <div class="window__titlebar">
      <div class="window__traffic">
        <button data-action="close" aria-label="Cerrar"></button>
        <button data-action="minimize" aria-label="Minimizar"></button>
        <button data-action="maximize" aria-label="Maximizar"></button>
      </div>
      <div class="window__title">${titles[win.app] || win.app}</div>
      <div style="width: 54px;"></div>
    </div>
    <div class="window__body ${scrollClass}"></div>
    <div class="window__resize"></div>
  `;

  el.querySelector(".window__body").appendChild(viewEl);
  applyBounds(el, win);
  attachWindowHandlers(el, win);
  return el;
}

function createGroup(group) {
  const el = document.createElement("div");
  el.className = "window window--group";
  el.dataset.id = group.id;

  const appTitle = group.tiles.map(t => titles[t.app] || t.app).join(" · ");

  el.innerHTML = `
    <div class="window__titlebar">
      <div class="window__traffic">
        <button data-action="close" aria-label="Cerrar"></button>
        <button data-action="minimize" aria-label="Minimizar"></button>
        <button data-action="maximize" aria-label="Maximizar"></button>
      </div>
      <div class="window__title">${appTitle}</div>
      <button class="window__split" data-action="split" title="Separar" aria-label="Separar">
        <svg viewBox="0 0 24 24" class="icon">
          <rect x="3" y="4" width="8" height="16" rx="2"/>
          <rect x="13" y="4" width="8" height="16" rx="2"/>
        </svg>
      </button>
    </div>
    <div class="group-body" data-layout="${group.layout}">
      ${group.tiles.map((t, i) => `
        <div class="tile" data-index="${i}" data-app="${t.app}"></div>
        ${i < group.tiles.length - 1 ? `<div class="tile-divider" data-orient="${group.layout}"></div>` : ""}
      `).join("")}
    </div>
    <div class="window__resize"></div>
  `;

  const tileEls = el.querySelectorAll(".tile");
  group.tiles.forEach((tile, i) => {
    const viewEl = viewFactories[tile.app]?.() || document.createElement("div");
    const host = tileEls[i];
    const isScrollable = tile.app !== "chat" && tile.app !== "notes";
    if (isScrollable) host.classList.add("tile--scroll");
    host.appendChild(viewEl);
    host.style.flex = `${tile.ratio} 1 0`;
  });

  applyBounds(el, group);
  attachWindowHandlers(el, group);
  attachGroupHandlers(el, group);
  return el;
}

function attachWindowHandlers(el, item) {
  el.addEventListener("mousedown", () => wm.focus(item.id), true);

  el.querySelectorAll(".window__traffic button").forEach(btn => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const action = btn.dataset.action;
      if (action === "close") wm.close(item.id);
      else if (action === "minimize") wm.minimize(item.id);
      else if (action === "maximize") wm.toggleMaximize(item.id);
    });
  });

  const titlebar = el.querySelector(".window__titlebar");
  titlebar.addEventListener("mousedown", (e) => {
    if (e.target.closest(".window__traffic")) return;
    if (e.target.closest(".window__split")) return;
    startDrag(e, el, item);
  });
  titlebar.addEventListener("dblclick", (e) => {
    if (e.target.closest(".window__traffic")) return;
    if (e.target.closest(".window__split")) return;
    wm.toggleMaximize(item.id);
  });

  const resize = el.querySelector(".window__resize");
  resize?.addEventListener("mousedown", (e) => {
    e.stopPropagation();
    if (item.snap || item.maximized) return;
    const startX = e.clientX, startY = e.clientY;
    const origW = item.w, origH = item.h;
    el.classList.add("dragging");
    const onMove = (ev) => {
      const nw = Math.max(320, origW + (ev.clientX - startX));
      const nh = Math.max(240, origH + (ev.clientY - startY));
      el.style.width = nw + "px";
      el.style.height = nh + "px";
      wm.setBounds(item.id, { w: nw, h: nh });
    };
    const onUp = () => {
      el.classList.remove("dragging");
      document.removeEventListener("mousemove", onMove);
      document.removeEventListener("mouseup", onUp);
    };
    document.addEventListener("mousemove", onMove);
    document.addEventListener("mouseup", onUp);
  });
}

function attachGroupHandlers(el, group) {
  const splitBtn = el.querySelector(".window__split");
  splitBtn?.addEventListener("click", (e) => {
    e.stopPropagation();
    wm.dissolveGroup(group.id);
  });

  const divider = el.querySelector(".tile-divider");
  if (!divider) return;

  divider.addEventListener("mousedown", (e) => {
    e.stopPropagation();
    const body = el.querySelector(".group-body");
    const rect = body.getBoundingClientRect();
    const isH = group.layout === "split-h";
    document.body.style.cursor = isH ? "col-resize" : "row-resize";

    const onMove = (ev) => {
      const pos = isH ? (ev.clientX - rect.left) / rect.width : (ev.clientY - rect.top) / rect.height;
      wm.setTileRatio(group.id, pos);
      const tileEls = el.querySelectorAll(".tile");
      tileEls[0].style.flex = `${Math.min(0.85, Math.max(0.15, pos))} 1 0`;
      tileEls[1].style.flex = `${Math.min(0.85, Math.max(0.15, 1 - pos))} 1 0`;
    };
    const onUp = () => {
      document.body.style.cursor = "";
      document.removeEventListener("mousemove", onMove);
      document.removeEventListener("mouseup", onUp);
    };
    document.addEventListener("mousemove", onMove);
    document.addEventListener("mouseup", onUp);
  });
}

function startDrag(e, el, item) {
  const startX = e.clientX, startY = e.clientY;
  const startX0 = item.x, startY0 = item.y;
  const wasSnapped = !!item.snap;
  let unsnapped = false;
  let currentZone = null;
  const workspace = document.getElementById("workspace");
  const preview = document.getElementById("snap-preview");

  el.classList.add("dragging");

  const onMove = (ev) => {
    const dx = ev.clientX - startX;
    const dy = ev.clientY - startY;

    if (wasSnapped && !unsnapped && (Math.abs(dx) > 8 || Math.abs(dy) > 8)) {
      wm.unsnap(item.id, ev.clientX, ev.clientY - 32);
      unsnapped = true;
      return;
    }

    if (!wasSnapped || unsnapped) {
      const nx = Math.max(0, startX0 + dx);
      const ny = Math.max(0, startY0 + dy);
      el.style.left = nx + "px";
      el.style.top = ny + "px";
      wm.setBounds(item.id, { x: nx, y: ny, snap: null });
    }

    const rect = workspace.getBoundingClientRect();
    const lx = ev.clientX - rect.left;
    const ly = ev.clientY - rect.top;
    const zone = detectSnapZone(lx, ly, rect.width, rect.height);
    if (zone !== currentZone) {
      currentZone = zone;
      showSnapPreview(preview, zone);
    }
  };

  const onUp = () => {
    el.classList.remove("dragging");
    document.removeEventListener("mousemove", onMove);
    document.removeEventListener("mouseup", onUp);
    hideSnapPreview(preview);
    if (currentZone) wm.snap(item.id, currentZone);
  };

  document.addEventListener("mousemove", onMove);
  document.addEventListener("mouseup", onUp);
}

function detectSnapZone(x, y, w, h) {
  const T = 24;
  const nearLeft = x < T;
  const nearRight = x > w - T;
  const nearTop = y < T;
  const nearBottom = y > h - T;
  if (nearTop && nearLeft) return "tl";
  if (nearTop && nearRight) return "tr";
  if (nearBottom && nearLeft) return "bl";
  if (nearBottom && nearRight) return "br";
  if (nearTop) return "full";
  if (nearLeft) return "left";
  if (nearRight) return "right";
  if (nearBottom) return "bottom";
  return null;
}

function showSnapPreview(preview, zone) {
  if (!preview) return;
  if (!zone) { preview.classList.remove("active"); return; }
  const b = wm.computeSnapBounds(zone);
  preview.style.left = b.x + "px";
  preview.style.top = b.y + "px";
  preview.style.width = b.w + "px";
  preview.style.height = b.h + "px";
  preview.classList.add("active");
}

function hideSnapPreview(preview) {
  if (preview) preview.classList.remove("active");
}

export function applyBounds(el, item) {
  el.style.left = item.x + "px";
  el.style.top = item.y + "px";
  el.style.width = item.w + "px";
  el.style.height = item.h + "px";
  el.style.zIndex = item.z;
  el.classList.toggle("minimized", !!item.minimized);
  el.classList.toggle("maximized", !!item.maximized);
  if (item.snap) el.dataset.snap = item.snap;
  else delete el.dataset.snap;

  if (wm.isGroup(item)) {
    const tileEls = el.querySelectorAll(".tile");
    item.tiles.forEach((t, i) => {
      if (tileEls[i]) tileEls[i].style.flex = `${t.ratio} 1 0`;
    });
  }
}
