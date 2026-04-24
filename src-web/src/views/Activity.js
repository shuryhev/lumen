import { fetchActivity, clearActivity } from "../core/api.js";
import { getState } from "../core/store.js";
import { notify } from "../core/notifications.js";
import { on } from "../core/events.js";

export function Activity() {
  const el = document.createElement("div");
  el.innerHTML = `
    <h1 class="page-title">Actividad</h1>
    <p class="page-subtitle">Todo lo que Claude, los agentes y el sistema hacen. Registro local, auditado.</p>
    <div class="act-toolbar">
      <label class="act-check">
        <input type="checkbox" id="act-project-only" />
        Solo proyecto activo
      </label>
      <div style="flex:1"></div>
      <button class="btn" id="act-refresh">Actualizar</button>
      <button class="btn btn--ghost" id="act-clear">Vaciar log</button>
    </div>
    <div id="act-list" class="act-list">
      <div class="proj-loading">Cargando actividad...</div>
    </div>
  `;

  const list = el.querySelector("#act-list");
  const projectOnly = el.querySelector("#act-project-only");

  async function load() {
    const { activeProject } = getState();
    const opts = projectOnly.checked && activeProject ? { project: activeProject.path } : {};
    try {
      const { entries } = await fetchActivity(opts);
      if (!entries.length) {
        list.innerHTML = `<p class="page-subtitle" style="margin:0">Sin actividad aún.</p>`;
        return;
      }
      list.innerHTML = entries.map(renderEntry).join("");
    } catch (err) {
      list.innerHTML = `<p class="page-subtitle" style="margin:0">Error: ${escHtml(err.message)}</p>`;
    }
  }

  el.querySelector("#act-refresh").addEventListener("click", load);
  projectOnly.addEventListener("change", load);
  el.querySelector("#act-clear").addEventListener("click", async () => {
    if (!confirm("¿Vaciar el log de actividad?")) return;
    try {
      await clearActivity();
      notify({ title: "Actividad", body: "Log vacío" });
      load();
    } catch (err) { notify({ title: "Error", body: err.message }); }
  });

  // Refresh every 10s while visible
  let timer = setInterval(() => { if (el.isConnected) load(); else clearInterval(timer); }, 10_000);

  on("project:change", () => { if (projectOnly.checked) load(); });

  load();
  return el;
}

function renderEntry(e) {
  const when = new Date(e.ts);
  const time = when.toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  const date = when.toLocaleDateString("es-ES", { day: "2-digit", month: "short" });
  const levelCls = e.level === "warn" ? "act-entry--warn" : e.level === "error" ? "act-entry--error" : "";
  return `
    <div class="act-entry ${levelCls}">
      <div class="act-entry__time">${date} · ${time}</div>
      <div class="act-entry__type">${escHtml(typeLabel(e.type))}</div>
      <div class="act-entry__msg">${escHtml(e.message || "")}</div>
      ${e.target ? `<div class="act-entry__target">${escHtml(e.target)}</div>` : ""}
    </div>
  `;
}

function typeLabel(t) {
  const map = { chat: "chat", backup: "backup", agent: "agente", system: "sistema", mcp: "mcp", file: "archivo", security: "seguridad" };
  return map[t] || t || "—";
}

function escHtml(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
