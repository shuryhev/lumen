// Lumen Collab — MVP. Gestiona syncthing daemon, muestra device ID para
// invitar, añade peers, y refleja el pizarrón de intención.
// Ver project_lumen_collab_feature.md para scope completo (pizarrón de intención,
// cursores en árbol, handoff con bloqueos). Esta iter 1 cubre capas 1 + 2 base.

import {
  collabStart, collabStop, collabStatus, collabAddPeer, collabIntentionRead,
} from "../core/api.js";
import { notify } from "../core/notifications.js";

export function Collab() {
  const el = document.createElement("div");
  el.className = "collab-view view-enter";
  let status = null;
  let intention = null;
  let timer = null;

  async function refresh() {
    try {
      status = await collabStatus();
      intention = await collabIntentionRead();
      render();
    } catch (err) {
      el.innerHTML = `<div class="collab-error">${err.message || String(err)}</div>`;
    }
  }

  function startPolling() {
    if (timer) return;
    timer = setInterval(refresh, 5000);
  }

  function stopPolling() {
    if (timer) { clearInterval(timer); timer = null; }
  }

  function render() {
    const s = status || { running: false, peers: [] };
    el.innerHTML = `
      <h1 class="page-title">Colaboración</h1>
      <p class="page-subtitle">
        Comparte proyectos en tiempo real con otros Lumen. P2P, local-first,
        tu código nunca pasa por un servidor central.
      </p>

      <section class="collab-toggle">
        <div class="collab-state">
          <div class="collab-dot ${s.running ? "on" : "off"}"></div>
          <div>
            <div class="collab-state__title">${s.running ? "Colaboración activa" : "Desactivada"}</div>
            <div class="collab-state__sub">${s.running ? "Aceptando invitaciones y sincronizando" : "Actívala para empezar a compartir"}</div>
          </div>
        </div>
        <button class="btn ${s.running ? "" : "btn--primary"}" id="collab-toggle">
          ${s.running ? "Detener" : "Activar colaboración"}
        </button>
      </section>

      ${s.running ? `
        <section class="collab-invite">
          <h2 class="section-title">Tu código de invitación</h2>
          <p class="collab-invite__sub">Compártelo con quien quieras que colabore contigo. Cada Lumen tiene su propio código único.</p>
          <div class="collab-device-id">
            <code>${s.deviceId || "Obteniendo…"}</code>
            <button class="btn btn--ghost" id="collab-copy">Copiar</button>
          </div>
        </section>

        <section class="collab-add">
          <h2 class="section-title">Añadir colaborador</h2>
          <div class="collab-add-form">
            <input class="collab-input" id="collab-peer-id" placeholder="Device ID del otro Lumen" />
            <input class="collab-input collab-input--small" id="collab-peer-name" placeholder="Nombre (opcional)" />
            <button class="btn btn--primary" id="collab-add-btn">Añadir</button>
          </div>
        </section>

        <section class="collab-peers">
          <h2 class="section-title">Colaboradores <span class="collab-count">${s.peers.length}</span></h2>
          ${s.peers.length === 0
            ? `<div class="collab-empty">Aún no has añadido a nadie.</div>`
            : s.peers.map(p => `
              <div class="collab-peer">
                <div class="collab-dot ${p.connected ? "on" : "off"}"></div>
                <div class="collab-peer__body">
                  <div class="collab-peer__name">${escHtml(p.name)}</div>
                  <div class="collab-peer__id"><code>${escHtml(p.deviceId)}</code></div>
                </div>
                <div class="collab-peer__status">${p.connected ? "conectado" : "esperando"}</div>
              </div>
            `).join("")}
        </section>

        ${intention && Object.keys(intention.editors || {}).length > 0 ? `
          <section class="collab-intention">
            <h2 class="section-title">Pizarrón de intención</h2>
            <p class="page-subtitle">Qué está haciendo cada Claude en tiempo real.</p>
            <div class="collab-intention-list">
              ${Object.entries(intention.editors).map(([id, ed]) => `
                <div class="collab-editor">
                  <div class="collab-editor__who">${escHtml(ed.displayName || id)}</div>
                  <div class="collab-editor__file">${ed.file ? `editando <code>${escHtml(ed.file)}</code>` : "sin archivo"}</div>
                  <div class="collab-editor__status collab-editor__status--${ed.claudeStatus || 'idle'}">${ed.claudeStatus || "idle"}</div>
                </div>
              `).join("")}
            </div>
          </section>
        ` : ""}
      ` : ""}
    `;

    el.querySelector("#collab-toggle")?.addEventListener("click", async () => {
      try {
        if (s.running) {
          await collabStop();
          stopPolling();
          notify({ title: "Collab", body: "Colaboración detenida" });
        } else {
          notify({ title: "Collab", body: "Arrancando daemon…" });
          await collabStart();
          startPolling();
          notify({ title: "Collab", body: "Colaboración activa" });
        }
        await refresh();
      } catch (err) {
        notify({ title: "Error", body: err.message || String(err) });
      }
    });

    el.querySelector("#collab-copy")?.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(s.deviceId || "");
        notify({ title: "Copiado", body: "Device ID en el portapapeles" });
      } catch {}
    });

    el.querySelector("#collab-add-btn")?.addEventListener("click", async () => {
      const id = el.querySelector("#collab-peer-id").value.trim();
      const name = el.querySelector("#collab-peer-name").value.trim();
      if (!id) return notify({ title: "Collab", body: "Falta el Device ID" });
      try {
        await collabAddPeer(id, name || null);
        notify({ title: "Collab", body: "Peer añadido" });
        await refresh();
      } catch (err) {
        notify({ title: "Error", body: err.message || String(err) });
      }
    });
  }

  refresh();
  return el;
}

function escHtml(s) {
  return String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
