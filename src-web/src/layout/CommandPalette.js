// Command palette — Cmd+K / Ctrl+K
import * as wm from "../core/windowManager.js";
import { toggleTheme } from "../core/theme.js";
import { clearMessages, setActiveProject } from "../core/store.js";
import { notify } from "../core/notifications.js";
import { fetchProjects } from "../core/api.js";
import { clearSelection } from "../core/contextStore.js";

let overlayEl = null;
let projectsCache = null;
let projectsLoadedAt = 0;

function getStaticCommands() {
  return [
    { id: "open-dashboard",    title: "Abrir Dashboard",        hint: "Panel principal",        run: () => wm.open("dashboard") },
    { id: "open-chat",         title: "Abrir Chat",             hint: "Hablar con Claude",      run: () => wm.open("chat") },
    { id: "open-projects",     title: "Abrir Proyectos",        hint: "Lista de proyectos",     run: () => wm.open("projects") },
    { id: "open-env",          title: "Abrir Variables",        hint: "Gestor de .env",         run: () => wm.open("environment") },
    { id: "open-activity",     title: "Abrir Actividad",        hint: "Log de auditoría",       run: () => wm.open("activity") },
    { id: "open-settings",     title: "Abrir Ajustes",          hint: "Configuración",          run: () => wm.open("settings") },
    { id: "open-agents",       title: "Abrir Agentes",          hint: "Panel multiagente",      run: () => wm.open("agents") },
    { id: "open-mcps",         title: "Abrir MCPs",             hint: "Gestor de MCPs",         run: () => wm.open("mcps") },
    { id: "open-notes",        title: "Abrir Notas",            hint: "Scratchpad markdown",    run: () => wm.open("notes") },
    { id: "toggle-theme",      title: "Cambiar tema",           hint: "Claro / oscuro",         run: toggleTheme },
    { id: "clear-chat",        title: "Borrar historial de chat", hint: "Nueva sesión",         run: () => { clearMessages(); notify({ title: "Chat", body: "Historial borrado" }); } },
    { id: "clear-context",     title: "Limpiar contexto del chat", hint: "Quita archivos adjuntos", run: () => { clearSelection(); notify({ title: "Contexto", body: "Limpio" }); } },
  ];
}

export function mountCommandPalette() {
  window.addEventListener("keydown", (e) => {
    const isMod = e.metaKey || e.ctrlKey;
    if (isMod && e.key.toLowerCase() === "k") {
      e.preventDefault();
      toggle();
    } else if (e.key === "Escape" && overlayEl) {
      close();
    }
  });
}

function toggle() {
  if (overlayEl) close();
  else open();
}

async function loadProjectsIfStale() {
  if (projectsCache && Date.now() - projectsLoadedAt < 30_000) return;
  try {
    projectsCache = await fetchProjects();
    projectsLoadedAt = Date.now();
  } catch { projectsCache = []; }
}

function open() {
  overlayEl = document.createElement("div");
  overlayEl.className = "cmdk-overlay";
  overlayEl.innerHTML = `
    <div class="cmdk">
      <div class="cmdk__header">
        <input class="cmdk__input" id="cmdk-input" placeholder="Escribe un comando o nombre de proyecto..." autocomplete="off" autofocus />
        <kbd class="cmdk__kbd">esc</kbd>
      </div>
      <div class="cmdk__list" id="cmdk-list"></div>
      <div class="cmdk__footer">
        <span><kbd>↑↓</kbd> navegar</span>
        <span><kbd>↵</kbd> ejecutar</span>
        <span><kbd>⌘K</kbd> cerrar</span>
      </div>
    </div>
  `;

  document.body.appendChild(overlayEl);
  const input = overlayEl.querySelector("#cmdk-input");
  const list = overlayEl.querySelector("#cmdk-list");
  let activeIdx = 0;
  let currentItems = [];

  overlayEl.addEventListener("click", e => { if (e.target === overlayEl) close(); });

  function render(q) {
    const cmds = getStaticCommands();
    const projectCmds = (projectsCache || []).map(p => ({
      id: `proj:${p.path}`,
      title: p.name,
      hint: p.path,
      kind: "project",
      run: () => {
        setActiveProject(p);
        notify({ title: p.name, body: "Proyecto activo" });
        wm.open("chat");
      },
    }));
    const all = [...cmds, ...projectCmds];
    const items = q
      ? all.filter(c => fuzzyMatch(q, c.title) || fuzzyMatch(q, c.hint || ""))
      : all;
    currentItems = items;
    activeIdx = 0;

    if (!items.length) {
      list.innerHTML = `<div class="cmdk__empty">Sin resultados.</div>`;
      return;
    }
    list.innerHTML = items.map((it, i) => `
      <div class="cmdk__item ${i === 0 ? "active" : ""}" data-idx="${i}">
        <div class="cmdk__item-main">
          <div class="cmdk__item-title">${escHtml(it.title)}</div>
          ${it.hint ? `<div class="cmdk__item-hint">${escHtml(it.hint)}</div>` : ""}
        </div>
        ${it.kind === "project" ? `<span class="cmdk__tag">proyecto</span>` : ""}
      </div>
    `).join("");

    list.querySelectorAll(".cmdk__item").forEach(itemEl => {
      itemEl.addEventListener("click", () => {
        const idx = parseInt(itemEl.dataset.idx);
        runItem(idx);
      });
      itemEl.addEventListener("mouseenter", () => {
        activeIdx = parseInt(itemEl.dataset.idx);
        updateActive();
      });
    });
  }

  function updateActive() {
    list.querySelectorAll(".cmdk__item").forEach((el, i) => {
      el.classList.toggle("active", i === activeIdx);
      if (i === activeIdx) el.scrollIntoView({ block: "nearest" });
    });
  }

  function runItem(idx) {
    const item = currentItems[idx];
    if (!item) return;
    close();
    try { item.run(); } catch (err) { notify({ title: "Error", body: err.message }); }
  }

  input.addEventListener("input", () => render(input.value.trim()));
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") { e.preventDefault(); activeIdx = Math.min(currentItems.length - 1, activeIdx + 1); updateActive(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); activeIdx = Math.max(0, activeIdx - 1); updateActive(); }
    else if (e.key === "Enter") { e.preventDefault(); runItem(activeIdx); }
  });

  loadProjectsIfStale().then(() => render(input.value.trim()));
  render("");
  setTimeout(() => input.focus(), 20);
}

function close() {
  if (overlayEl) overlayEl.remove();
  overlayEl = null;
}

function fuzzyMatch(query, text) {
  if (!text) return false;
  const q = query.toLowerCase();
  const t = text.toLowerCase();
  if (t.includes(q)) return true;
  let qi = 0;
  for (let i = 0; i < t.length && qi < q.length; i++) {
    if (t[i] === q[qi]) qi++;
  }
  return qi === q.length;
}

function escHtml(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
