// Automations — gestor de tareas programadas (crontab) con UI visual.
// Permite listar, añadir y borrar. El wizard acepta un lenguaje natural
// básico ("todos los lunes a las 9") que se traduce a schedule cron.

import { cronList, cronAdd, cronRemove } from "../core/api.js";
import { notify } from "../core/notifications.js";

export function Automations() {
  const el = document.createElement("div");
  el.className = "automations-view view-enter";
  let jobs = [];

  async function load() {
    const listEl = el.querySelector("#auto-list");
    if (listEl) listEl.innerHTML = `<div class="auto-loading">Cargando…</div>`;
    try {
      jobs = await cronList();
      render();
    } catch (err) {
      if (listEl) listEl.innerHTML = `<div class="auto-error">${escHtml(err.message || String(err))}</div>`;
    }
  }

  function render() {
    el.innerHTML = `
      <h1 class="page-title">Automatizaciones</h1>
      <p class="page-subtitle">
        Tareas que se ejecutan automáticamente en horarios fijos.
        Bajo el capó es <code>cron</code>, pero aquí lo haces visual.
      </p>

      <section class="auto-new">
        <h2 class="section-title">Nueva tarea</h2>
        <div class="auto-form">
          <input class="auto-input" id="auto-schedule" placeholder="Horario (ej. '0 9 * * 1-5')" />
          <input class="auto-input auto-input--long" id="auto-command" placeholder="Comando a ejecutar (ej. 'cd ~/back && ./deploy.sh')" />
          <input class="auto-input" id="auto-comment" placeholder="Comentario (opcional)" />
          <button class="btn btn--primary" id="auto-add">Añadir</button>
        </div>
        <div class="auto-presets">
          <span class="auto-preset-label">Presets:</span>
          <button class="auto-preset" data-sched="0 9 * * 1-5">Lunes-Vie 9:00</button>
          <button class="auto-preset" data-sched="0 0 * * *">Diario 00:00</button>
          <button class="auto-preset" data-sched="*/15 * * * *">Cada 15 min</button>
          <button class="auto-preset" data-sched="0 */6 * * *">Cada 6h</button>
          <button class="auto-preset" data-sched="0 9 * * 1">Cada lunes 9:00</button>
        </div>
      </section>

      <section class="auto-list-section">
        <h2 class="section-title">Tareas activas <span class="auto-count">${jobs.length}</span></h2>
        <div id="auto-list" class="auto-list">
          ${jobs.length === 0
            ? `<div class="auto-empty">Sin tareas programadas. Añade una arriba.</div>`
            : jobs.map(j => `
              <div class="auto-item" data-line="${j.line}">
                <div class="auto-item__body">
                  ${j.comment ? `<div class="auto-item__comment">${escHtml(j.comment)}</div>` : ""}
                  <div class="auto-item__sched"><code>${escHtml(j.schedule)}</code> <span class="auto-item__human">${scheduleToHuman(j.schedule)}</span></div>
                  <div class="auto-item__cmd"><code>${escHtml(j.command)}</code></div>
                </div>
                <button class="btn btn--ghost auto-item__remove" data-line="${j.line}" title="Borrar">✕</button>
              </div>
            `).join("")}
        </div>
      </section>
    `;

    el.querySelector("#auto-add")?.addEventListener("click", addJob);
    el.querySelectorAll(".auto-preset").forEach(b =>
      b.addEventListener("click", () => {
        el.querySelector("#auto-schedule").value = b.dataset.sched;
      })
    );
    el.querySelectorAll(".auto-item__remove").forEach(b =>
      b.addEventListener("click", () => removeJob(Number(b.dataset.line)))
    );
  }

  async function addJob() {
    const schedule = el.querySelector("#auto-schedule").value.trim();
    const command = el.querySelector("#auto-command").value.trim();
    const comment = el.querySelector("#auto-comment").value.trim();
    if (!schedule || !command) {
      notify({ title: "Automatización", body: "Completa horario y comando." });
      return;
    }
    try {
      await cronAdd({ schedule, command, comment: comment || null });
      notify({ title: "Automatización", body: "Tarea añadida" });
      await load();
    } catch (err) {
      notify({ title: "Error", body: err.message || String(err) });
    }
  }

  async function removeJob(line) {
    if (!confirm("¿Borrar esta tarea?")) return;
    try {
      await cronRemove(line);
      notify({ title: "Automatización", body: "Tarea borrada" });
      await load();
    } catch (err) {
      notify({ title: "Error", body: err.message || String(err) });
    }
  }

  load();
  return el;
}

// Traducción muy simple de schedule → humano
function scheduleToHuman(s) {
  const map = {
    "* * * * *": "cada minuto",
    "*/5 * * * *": "cada 5 min",
    "*/15 * * * *": "cada 15 min",
    "*/30 * * * *": "cada 30 min",
    "0 * * * *": "cada hora en punto",
    "0 */6 * * *": "cada 6 horas",
    "0 0 * * *": "todos los días a medianoche",
    "0 9 * * 1-5": "lunes-viernes a las 9:00",
    "0 9 * * 1": "cada lunes a las 9:00",
    "@daily": "diario",
    "@hourly": "cada hora",
    "@weekly": "semanal",
  };
  return map[s] ? `— ${map[s]}` : "";
}

function escHtml(s) {
  return String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
