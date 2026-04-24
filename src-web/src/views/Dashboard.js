import { fetchProjects } from "../core/api.js";
import { setActiveProject, getState } from "../core/store.js";
import * as wm from "../core/windowManager.js";
import { notify } from "../core/notifications.js";
import { timeAgo, typeLabel, typeEmoji } from "./projectUtils.js";

export function Dashboard() {
  const { config } = getState();
  const identity = config.identity || {};

  const el = document.createElement("div");

  el.innerHTML = `
    <h1 class="page-title">${identity.tagline || "Construye con IA."}</h1>

    <div class="section-title">Resumen</div>
    <div class="grid grid--cols-3" style="margin-top: var(--space-3);">
      <div class="card">
        <div class="card__label">Proyectos</div>
        <div class="card__value" id="stat-projects">—</div>
      </div>
      <div class="card">
        <div class="card__label">Conversaciones</div>
        <div class="card__value" id="stat-chats">0</div>
      </div>
      <div class="card">
        <div class="card__label">Variables configuradas</div>
        <div class="card__value" id="stat-env">—</div>
      </div>
    </div>

    <div class="section-title" style="margin-top: var(--space-10);">Acciones rápidas</div>
    <div class="grid grid--cols-2" style="margin-top: var(--space-3);">
      <div class="card card--action" id="action-chat">
        <div class="card__label">Chat</div>
        <div class="card__title">Habla con Claude</div>
        <div class="card__desc">Describe tu idea y construimos juntos.</div>
      </div>
      <div class="card card--action" id="action-projects">
        <div class="card__label">Proyectos</div>
        <div class="card__title">Ver todos los proyectos</div>
        <div class="card__desc">Abre o continúa un proyecto existente.</div>
      </div>
    </div>

    <div class="section-title" style="margin-top: var(--space-10); display:flex; align-items:center; gap: 6px;">
      <span>Proyectos recientes</span>
      <span class="dash-loading" id="dash-loading" style="opacity:.35;font-weight:400;text-transform:none;letter-spacing:0;font-size:10px;">cargando...</span>
      <div style="flex:1"></div>
      <button class="btn btn--ghost" id="dash-refresh" style="font-size:11px;height:22px;padding:0 8px;font-weight:400;letter-spacing:0;text-transform:none;">↻ Recargar</button>
    </div>
    <div id="dash-projects" style="margin-top: var(--space-3);"></div>
  `;

  el.querySelector("#dash-refresh").addEventListener("click", () => loadProjects(el));
  // Auto-refresh cada 45s
  const t = setInterval(() => { if (el.isConnected) loadProjects(el); else clearInterval(t); }, 45_000);

  el.querySelector("#action-chat").addEventListener("click", () => wm.open("chat"));
  el.querySelector("#action-projects").addEventListener("click", () => wm.open("projects"));

  const { messages } = getState();
  el.querySelector("#stat-chats").textContent = messages.length
    ? String(Math.ceil(messages.filter(m => m.role === "user").length))
    : "0";

  loadProjects(el);
  return el;
}

async function loadProjects(el) {
  const container = el.querySelector("#dash-projects");
  const loader    = el.querySelector("#dash-loading");
  const statEl    = el.querySelector("#stat-projects");
  const envEl     = el.querySelector("#stat-env");

  try {
    loader.textContent = "cargando...";
    loader.style.display = "";
    const projects = await fetchProjects();
    loader.style.display = "none";
    statEl.textContent = String(projects.length);

    const totalEnv = projects.reduce((sum, p) => sum + p.env.configured, 0);
    envEl.textContent = String(totalEnv);

    const recent = projects.slice(0, 5);
    if (!recent.length) {
      container.innerHTML = `<p class="page-subtitle" style="margin-bottom:0;">No se encontraron proyectos. Crea el primero desde el chat.</p>`;
      return;
    }

    container.innerHTML = recent.map(p => projectRow(p)).join("");

    container.querySelectorAll(".dash-project").forEach(row => {
      row.addEventListener("click", () => openProject(row.dataset.path));
    });
  } catch (err) {
    loader.textContent = `Error: ${err.message}`;
  }
}

function projectRow(p) {
  const ago = timeAgo(p.lastModified);
  const envBadge = p.env.missing > 0
    ? `<span class="proj-badge proj-badge--warn">${p.env.missing} var${p.env.missing > 1 ? "s" : ""} faltante${p.env.missing > 1 ? "s" : ""}</span>`
    : p.env.total > 0
      ? `<span class="proj-badge proj-badge--ok">${p.env.configured} var${p.env.configured > 1 ? "s" : ""}</span>`
      : "";

  return `
    <div class="dash-project" data-path="${escHtml(p.path)}">
      <div class="dash-project__left">
        <span class="dash-project__name">${escHtml(p.name)}</span>
        <span class="proj-badge">${typeLabel(p.type)}</span>
        ${envBadge}
      </div>
      <div class="dash-project__right">
        <span class="dash-project__files">${p.recentFiles.slice(0, 2).map(escHtml).join(", ")}</span>
        <span class="dash-project__time">${ago}</span>
      </div>
    </div>
  `;
}

function openProject(path) {
  const projects = [];
  fetchProjects().then(list => {
    const found = list.find(p => p.path === path);
    if (found) {
      setActiveProject(found);
      notify({ title: found.name, body: "Proyecto activo" });
    }
    wm.open("chat");
  }).catch(() => wm.open("chat"));
}

function escHtml(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
