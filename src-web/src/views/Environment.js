import { fetchEnv, saveEnvVar, deleteEnvVar, revealEnvVar } from "../core/api.js";
import { getState, setActiveProject } from "../core/store.js";
import { fetchProjects } from "../core/api.js";
import { notify } from "../core/notifications.js";
import { on } from "../core/events.js";

export function Environment() {
  const el = document.createElement("div");
  el.setAttribute("data-view", "environment");

  function render() {
    const { activeProject } = getState();
    if (!activeProject) {
      renderNoProject(el);
    } else {
      renderEnvManager(el, activeProject);
    }
  }

  on("project:change", () => {
    if (el.isConnected) render();
  });

  render();
  return el;
}

function renderNoProject(el) {
  el.innerHTML = `
    <h1 class="page-title">Variables de entorno</h1>
    <p class="page-subtitle">API keys y secretos escritos directamente al .env — la IA nunca los ve.</p>
    <div class="env-no-project">
      <div class="env-no-project__icon">🔑</div>
      <div class="env-no-project__title">Ningún proyecto activo</div>
      <div class="env-no-project__desc">Selecciona un proyecto para gestionar sus variables de entorno.</div>
      <button class="btn btn--primary" id="env-open-projects">Ver proyectos →</button>
    </div>
  `;
  el.querySelector("#env-open-projects").addEventListener("click", () => {
    import("../core/windowManager.js").then(m => m.open("projects"));
  });
}

function renderEnvManager(el, project) {
  el.innerHTML = `
    <h1 class="page-title">Variables de entorno</h1>
    <div class="env-header">
      <div class="env-project-name">
        <span class="section-title">${escHtml(project.name)}</span>
        <span class="env-project-path">${escHtml(project.path)}</span>
      </div>
      <div class="env-security-badge">
        <span class="env-security-icon">🔒</span>
        La IA nunca ve los valores
      </div>
    </div>

    <div id="env-vars-list" class="env-vars-list">
      <div class="env-loading">Cargando variables...</div>
    </div>

    <button class="btn env-add-btn" id="env-add-btn">
      + Añadir variable
    </button>
  `;

  el.querySelector("#env-add-btn").addEventListener("click", () => {
    showAddModal(el, project, () => loadEnvVars(el, project));
  });

  loadEnvVars(el, project);
}

async function loadEnvVars(el, project) {
  const list = el.querySelector("#env-vars-list");
  if (!list) return;

  try {
    const { exists, vars } = await fetchEnv(project.path);

    if (!exists || !vars.length) {
      list.innerHTML = `
        <div class="env-empty">
          <div class="env-empty__text">No hay variables configuradas.</div>
          <div class="env-empty__hint">Las variables se guardarán en <code>${escHtml(project.path)}/.env</code></div>
        </div>
      `;
      return;
    }

    list.innerHTML = vars.map(v => envRow(v, project)).join("");

    list.querySelectorAll(".env-row").forEach(row => {
      const key = row.dataset.key;

      row.querySelector(".env-row__reveal")?.addEventListener("click", async () => {
        const btn = row.querySelector(".env-row__reveal");
        const valEl = row.querySelector(".env-row__value");
        if (valEl.dataset.revealed === "true") {
          valEl.textContent = "••••••••";
          valEl.dataset.revealed = "false";
          btn.textContent = "ver";
          return;
        }
        try {
          btn.textContent = "...";
          const { value } = await revealEnvVar(project.path, key);
          valEl.textContent = value || "(vacío)";
          valEl.dataset.revealed = "true";
          btn.textContent = "ocultar";
        } catch { btn.textContent = "ver"; }
      });

      row.querySelector(".env-row__edit")?.addEventListener("click", () => {
        showEditModal(el, project, key, () => loadEnvVars(el, project));
      });

      row.querySelector(".env-row__delete")?.addEventListener("click", async () => {
        if (!confirm(`¿Eliminar ${key}?`)) return;
        try {
          await deleteEnvVar(project.path, key);
          notify({ title: project.name, body: `${key} eliminado` });
          loadEnvVars(el, project);
        } catch (err) {
          notify({ title: "Error", body: err.message });
        }
      });
    });
  } catch (err) {
    list.innerHTML = `<p class="page-subtitle">Error: ${escHtml(err.message)}</p>`;
  }
}

function envRow(v, project) {
  const statusClass = v.hasValue ? "env-row--ok" : "env-row--missing";
  const statusIcon  = v.hasValue ? "●" : "○";

  return `
    <div class="env-row ${statusClass}" data-key="${escHtml(v.key)}">
      <div class="env-row__status">${statusIcon}</div>
      <div class="env-row__key">${escHtml(v.key)}</div>
      <div class="env-row__value" data-revealed="false">${v.hasValue ? "••••••••" : "— no configurada —"}</div>
      <div class="env-row__actions">
        ${v.hasValue ? `<button class="btn btn--ghost env-row__reveal" style="font-size:11px;height:24px;padding:0 8px;">ver</button>` : ""}
        <button class="btn btn--ghost env-row__edit" style="font-size:11px;height:24px;padding:0 8px;">editar</button>
        <button class="btn btn--ghost env-row__delete" style="font-size:11px;height:24px;padding:0 8px;color:var(--red);">×</button>
      </div>
    </div>
  `;
}

function showAddModal(parent, project, onSave) {
  showVarModal(parent, project, "", "", onSave);
}

function showEditModal(parent, project, key, onSave) {
  showVarModal(parent, project, key, "", onSave);
}

function showVarModal(parent, project, existingKey, existingVal, onSave) {
  const overlay = document.createElement("div");
  overlay.className = "env-modal-overlay";
  overlay.innerHTML = `
    <div class="env-modal">
      <div class="env-modal__title">${existingKey ? `Editar ${escHtml(existingKey)}` : "Nueva variable"}</div>
      <div class="env-modal__security">🔒 El valor se escribe directamente al .env — la IA nunca lo ve</div>

      <label class="env-modal__label">Nombre de la variable</label>
      <input class="env-modal__input" id="modal-key" type="text" placeholder="API_KEY"
             value="${escHtml(existingKey)}" ${existingKey ? "readonly" : ""} />

      <label class="env-modal__label" style="margin-top:12px;">Valor</label>
      <input class="env-modal__input env-modal__input--secret" id="modal-val" type="password"
             placeholder="sk-..." autocomplete="off" />

      <div class="env-modal__actions">
        <button class="btn" id="modal-cancel">Cancelar</button>
        <button class="btn btn--primary" id="modal-save">Guardar</button>
      </div>
    </div>
  `;

  document.body.appendChild(overlay);

  overlay.querySelector("#modal-cancel").addEventListener("click", () => overlay.remove());
  overlay.addEventListener("click", e => { if (e.target === overlay) overlay.remove(); });

  const keyInput = overlay.querySelector("#modal-key");
  const valInput = overlay.querySelector("#modal-val");
  const saveBtn  = overlay.querySelector("#modal-save");

  if (!existingKey) keyInput.focus();
  else valInput.focus();

  saveBtn.addEventListener("click", async () => {
    const key = keyInput.value.trim().toUpperCase().replace(/\s+/g, "_");
    const val = valInput.value;
    if (!key) { keyInput.focus(); return; }

    saveBtn.disabled = true;
    saveBtn.textContent = "Guardando...";

    try {
      await saveEnvVar(project.path, key, val);
      notify({ title: project.name, body: `${key} guardado` });
      overlay.remove();
      onSave();
    } catch (err) {
      notify({ title: "Error", body: err.message });
      saveBtn.disabled = false;
      saveBtn.textContent = "Guardar";
    }
  });
}

function escHtml(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
