import { fetchAgents, fetchAgent, createAgent, stopAgent, deleteAgent } from "../core/api.js";
import { getState } from "../core/store.js";
import { notify } from "../core/notifications.js";

// Plantillas de rol — cada una pre-rellena el prompt y el cwd por defecto.
const ROLES = [
  { id: "generic",  label: "Genérico",     hint: "Tarea libre" },
  { id: "backend",  label: "Backend",      hint: "APIs, servicios, modelos de datos" },
  { id: "frontend", label: "Frontend",     hint: "UI, estilos, componentes" },
  { id: "debugger", label: "Debugger",     hint: "Encuentra y corrige bugs" },
  { id: "qa",       label: "QA / Tests",   hint: "Escribe y ejecuta tests" },
  { id: "docs",     label: "Docs",         hint: "Documentación y README" },
  { id: "refactor", label: "Refactor",     hint: "Mejora el código sin cambiar comportamiento" },
  { id: "review",   label: "Code review",  hint: "Revisa tu código y sugiere mejoras" },
];

// Palabras en el output que heurísticamente indican distintas fases.
const PHASE_HINTS = [
  { match: /Read\b|Grep\b|Glob\b|leyendo/i,   label: "leyendo archivos" },
  { match: /Write\b|Edit\b|escribiendo/i,      label: "editando" },
  { match: /Bash\b|npm |pip |run |ejecutando/i, label: "ejecutando" },
  { match: /test|spec/i,                        label: "probando" },
  { match: /commit|git /i,                      label: "commit" },
];

export function Agents() {
  const el = document.createElement("div");
  el.innerHTML = `
    <h1 class="page-title">Agentes</h1>
    <p class="page-subtitle">Múltiples instancias de Claude trabajando en paralelo. Cada una consume tokens de forma independiente.</p>

    <div class="agent-toolbar">
      <button class="btn btn--primary" id="agent-new">+ Nuevo agente</button>
      <button class="btn" id="agent-refresh">↻</button>
      <div style="flex:1"></div>
      <span class="agent-counter" id="agent-counter">0 activos · 0 totales</span>
    </div>

    <div id="agent-list" class="agent-list"></div>
  `;

  const list = el.querySelector("#agent-list");
  const counterEl = el.querySelector("#agent-counter");

  async function load() {
    try {
      const { agents } = await fetchAgents();
      const running = agents.filter(a => a.status === "running").length;
      counterEl.textContent = `${running} activos · ${agents.length} totales`;

      if (!agents.length) {
        list.innerHTML = `
          <div class="agent-empty">
            <div class="agent-empty__icon">◇</div>
            <div class="agent-empty__title">Sin agentes todavía</div>
            <div class="agent-empty__desc">Crea uno para delegarle una tarea — se ejecuta en paralelo al chat principal.</div>
          </div>
        `;
        return;
      }

      // Fetch full output for running agents to show activity snippet
      const enriched = await Promise.all(agents.map(async a => {
        if (a.status === "running" || a.status === "done" || a.status === "error") {
          try { const full = await fetchAgent(a.id); return { ...a, output: full.output || "" }; }
          catch { return { ...a, output: "" }; }
        }
        return { ...a, output: "" };
      }));

      list.innerHTML = enriched.map(renderAgent).join("");

      list.querySelectorAll("[data-action]").forEach(btn => {
        btn.addEventListener("click", async (e) => {
          e.stopPropagation();
          const id = btn.closest(".agent-card").dataset.id;
          const action = btn.dataset.action;
          if (action === "stop") { await stopAgent(id); load(); }
          else if (action === "delete") { if (confirm("¿Quitar este agente?")) { await deleteAgent(id); load(); } }
          else if (action === "view") { openAgentOutput(id); }
        });
      });
    } catch (err) {
      list.innerHTML = `<p class="page-subtitle" style="margin:0">Error: ${escHtml(err.message)}</p>`;
    }
  }

  el.querySelector("#agent-refresh").addEventListener("click", load);
  el.querySelector("#agent-new").addEventListener("click", () => openNewAgentModal(load));

  let timer = setInterval(() => { if (el.isConnected) load(); else clearInterval(timer); }, 3000);
  // Also update elapsed times more frequently without fetching
  let tickTimer = setInterval(() => {
    if (!el.isConnected) { clearInterval(tickTimer); return; }
    list.querySelectorAll(".agent-elapsed").forEach(elapsedEl => {
      const created = parseInt(elapsedEl.dataset.created);
      const finished = parseInt(elapsedEl.dataset.finished) || Date.now();
      const secs = Math.max(0, Math.round((finished - created) / 1000));
      elapsedEl.textContent = fmtElapsed(secs);
    });
  }, 1000);

  load();
  return el;
}

function renderAgent(a) {
  const statusCls = a.status === "running" ? "status--running"
    : a.status === "done" ? "status--ok"
    : a.status === "error" ? "status--err"
    : a.status === "stopped" ? "status--stopped"
    : "status--idle";

  const finished = a.finishedAt || 0;
  const elapsed = finished
    ? Math.round((finished - a.createdAt) / 1000)
    : Math.round((Date.now() - a.createdAt) / 1000);

  const phaseLabel = a.status === "running" ? detectPhase(a.output) : null;

  const snippet = a.output
    ? a.output.trim().split("\n").filter(l => l.trim()).slice(-2).join(" · ").slice(0, 140)
    : "";

  const roleMeta = ROLES.find(r => r.id === a.role);

  return `
    <div class="agent-card" data-id="${escHtml(a.id)}">
      <div class="agent-card__row">
        <span class="agent-status ${statusCls}"></span>
        <span class="agent-name">${escHtml(a.name)}</span>
        <span class="proj-badge">${escHtml(roleMeta?.label || a.role)}</span>
        ${phaseLabel ? `<span class="agent-phase">${escHtml(phaseLabel)}</span>` : ""}
        <span class="agent-elapsed" data-created="${a.createdAt}" data-finished="${finished}">${fmtElapsed(elapsed)}</span>
        <div style="flex:1"></div>
        <button class="btn btn--ghost" data-action="view" title="Ver output">output</button>
        ${a.status === "running"
          ? `<button class="btn btn--ghost" data-action="stop" title="Detener">detener</button>`
          : `<button class="btn btn--ghost" data-action="delete" title="Quitar">×</button>`}
      </div>
      <div class="agent-task">${escHtml(a.task)}</div>
      ${snippet ? `<div class="agent-snippet">${escHtml(snippet)}</div>` : ""}
      ${a.status === "running" ? `<div class="agent-progress"><div class="agent-progress__fill"></div></div>` : ""}
    </div>
  `;
}

function detectPhase(output) {
  if (!output) return "iniciando...";
  const tail = output.slice(-500);
  for (const h of PHASE_HINTS) {
    if (h.match.test(tail)) return h.label;
  }
  return "pensando...";
}

function fmtElapsed(secs) {
  if (secs < 60) return `${secs}s`;
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  if (m < 60) return `${m}m ${s}s`;
  const h = Math.floor(m / 60);
  return `${h}h ${m % 60}m`;
}

function openNewAgentModal(onCreated) {
  const { activeProject } = getState();
  const overlay = document.createElement("div");
  overlay.className = "env-modal-overlay";
  overlay.innerHTML = `
    <div class="env-modal" style="width: 520px;">
      <div class="env-modal__title">Nuevo agente</div>
      <div class="env-modal__security">⚠ Cada agente consume tokens en paralelo. En plan Pro limítate a 2 agentes simultáneos.</div>

      <label class="env-modal__label">Nombre</label>
      <input class="env-modal__input" id="ag-name" type="text" value="agent-${Date.now().toString(36).slice(-4)}" />

      <label class="env-modal__label" style="margin-top:12px;">Rol — usa como plantilla</label>
      <div class="agent-role-grid" id="ag-role-grid">
        ${ROLES.map((r, i) => `
          <div class="agent-role-card ${i === 0 ? "selected" : ""}" data-role="${r.id}">
            <div class="agent-role-card__name">${r.label}</div>
            <div class="agent-role-card__hint">${r.hint}</div>
          </div>
        `).join("")}
      </div>

      <label class="env-modal__label" style="margin-top:12px;">Tarea</label>
      <textarea class="env-modal__input" id="ag-task" style="height:90px; resize:vertical; padding:8px 12px; font-family: var(--font-sans);" placeholder="Describe la tarea que el agente debe ejecutar..."></textarea>

      ${activeProject
        ? `<div class="agent-cwd">cwd: ${escHtml(activeProject.path)}</div>`
        : `<div class="agent-cwd agent-cwd--warn">Sin proyecto activo — el agente correrá en $HOME. Selecciona un proyecto antes si quieres sandbox.</div>`}

      <div class="env-modal__actions">
        <button class="btn" id="ag-cancel">Cancelar</button>
        <button class="btn btn--primary" id="ag-create">Lanzar →</button>
      </div>
    </div>
  `;
  document.body.appendChild(overlay);

  const close = () => overlay.remove();
  overlay.querySelector("#ag-cancel").addEventListener("click", close);
  overlay.addEventListener("click", e => { if (e.target === overlay) close(); });

  let selectedRole = "generic";
  overlay.querySelectorAll(".agent-role-card").forEach(card => {
    card.addEventListener("click", () => {
      overlay.querySelectorAll(".agent-role-card").forEach(c => c.classList.remove("selected"));
      card.classList.add("selected");
      selectedRole = card.dataset.role;
    });
  });

  overlay.querySelector("#ag-create").addEventListener("click", async () => {
    const name = overlay.querySelector("#ag-name").value.trim();
    const task = overlay.querySelector("#ag-task").value.trim();
    if (!task) { overlay.querySelector("#ag-task").focus(); return; }
    try {
      await createAgent({ name, role: selectedRole, task, cwd: activeProject?.path });
      notify({ title: "Agentes", body: `${name} lanzado` });
      close();
      onCreated();
    } catch (err) {
      notify({ title: "Error", body: err.message });
    }
  });
}

function openAgentOutput(id) {
  const overlay = document.createElement("div");
  overlay.className = "env-modal-overlay";
  overlay.innerHTML = `
    <div class="env-modal" style="width: 760px; max-height: 82vh; display:flex; flex-direction:column;">
      <div class="env-modal__title" id="agout-title">Output del agente</div>
      <pre id="agout-body" style="flex:1; overflow:auto; margin: 12px 0; padding: 14px; background: rgba(0,0,0,0.35); border-radius: var(--radius-md); font-family: var(--font-mono); font-size: 11.5px; color: var(--text-muted); white-space: pre-wrap; line-height: 1.5;"></pre>
      <div class="env-modal__actions">
        <button class="btn" id="agout-close">Cerrar</button>
      </div>
    </div>
  `;
  document.body.appendChild(overlay);
  const close = () => { clearInterval(t); overlay.remove(); };
  overlay.querySelector("#agout-close").addEventListener("click", close);
  overlay.addEventListener("click", e => { if (e.target === overlay) close(); });

  async function refresh() {
    try {
      const a = await fetchAgent(id);
      overlay.querySelector("#agout-title").textContent = `${a.name} · ${a.status} · ${a.role}`;
      overlay.querySelector("#agout-body").textContent = a.output || "(sin salida aún)";
    } catch {}
  }
  refresh();
  const t = setInterval(refresh, 1500);
}

function escHtml(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
