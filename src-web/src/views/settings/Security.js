import { fetchMcps, createBackup, listBackups,
         fetchAuditTail, killAiBridge, fetchSecurityStatus } from "../../core/api.js";
import { getState } from "../../core/store.js";
import { notify } from "../../core/notifications.js";

export function SecurityTab() {
  const el = document.createElement("div");
  el.innerHTML = `
    <div class="section-title">Estado de seguridad</div>
    <div class="card">
      <div class="sec-row"><span class="sec-ok">✦</span> Sandbox activo · Paths sensibles bloqueados (~/.ssh, ~/.gnupg, ~/.aws, tokens)</div>
      <div class="sec-row"><span class="sec-ok">✓</span> <span id="sec-mcps">MCPs verificados — cargando…</span></div>
      <div class="sec-row"><span class="sec-ok">✓</span> Variables de entorno protegidas — la IA nunca ve los valores sin confirmación</div>
      <div class="sec-row"><span class="sec-ok">✓</span> Audit log activo · <span id="sec-audit-n">cargando…</span></div>
      <div class="sec-row"><span class="sec-ok">✓</span> <span id="sec-backups">Backups — cargando…</span></div>
      <div class="sec-row"><span class="sec-ok">✓</span> <span id="sec-bridge">AI Bridge — cargando…</span></div>
    </div>

    <div class="section-title" style="margin-top: var(--space-8);">Política de datos</div>
    <div class="card">
      <div class="sec-row"><span class="sec-ok">✓</span> <strong>Cero telemetría.</strong> Lumen no envía datos de uso, errores ni analítica al exterior.</div>
      <div class="sec-row"><span class="sec-ok">✓</span> <strong>Local-first.</strong> Transcripción de voz (Whisper), respuestas rápidas (Ollama) y audit log viven 100% en tu máquina.</div>
      <div class="sec-row"><span class="sec-ok">✓</span> <strong>Conexiones externas</strong> sólo si tú las inicias: tu chat con Claude (a través de tu Claude Code auth'd), descarga de MCPs (npmjs) y updates del sistema (GitHub Releases).</div>
      <div class="sec-row"><span class="sec-ok">✓</span> <strong>Colaboración P2P</strong> directa entre instancias de Lumen. Sin servidor central que almacene tu código.</div>
    </div>

    <div class="section-title" style="margin-top: var(--space-8);">Permisos de Claude</div>
    <div class="card">
      <div class="perm-row"><span>Leer archivos del proyecto</span><span class="perm-ok">Siempre</span></div>
      <div class="perm-row"><span>Escribir en el proyecto</span><span class="perm-ok">Activo</span></div>
      <div class="perm-row"><span>Instalar dependencias (npm/pip)</span><span class="perm-warn">Confirmación</span></div>
      <div class="perm-row"><span>Ejecutar scripts del proyecto</span><span class="perm-warn">Confirmación</span></div>
      <div class="perm-row"><span>Borrar archivos</span><span class="perm-warn">Siempre confirmación</span></div>
      <div class="perm-row"><span>Modificar el sistema</span><span class="perm-warn">Siempre confirmación</span></div>
      <div class="perm-row"><span>Leer valores del .env (reveal)</span><span class="perm-warn">Auditado</span></div>
      <div class="perm-row"><span>Acceder a ~/.ssh, ~/.gnupg, ~/.aws</span><span class="perm-block">Bloqueado</span></div>
      <div class="perm-row"><span>Acceder a otros proyectos</span><span class="perm-block">Bloqueado</span></div>
      <div class="perm-row"><span>Telemetría / analítica</span><span class="perm-block">Bloqueado</span></div>
    </div>

    <div class="section-title" style="margin-top: var(--space-8);">Control del AI Bridge</div>
    <div class="card">
      <div class="card__desc">El AI Bridge permite que Claude navegue la UI de Lumen (click, type, navigate). Puedes desactivarlo en cualquier momento — Claude seguirá funcionando en el chat pero no podrá controlar la interfaz.</div>
      <div class="settings-row">
        <button class="btn" id="sec-bridge-kill">Desactivar AI Bridge ahora</button>
      </div>
    </div>

    <div class="section-title" style="margin-top: var(--space-8);">Audit log</div>
    <div class="card">
      <div class="card__desc">Cada acción sensible queda registrada en <code>~/.lumen/audit.log</code>. Últimas 50 entradas:</div>
      <div class="audit-log" id="sec-audit-log"><div class="audit-loading">cargando…</div></div>
    </div>

    <div class="section-title" style="margin-top: var(--space-8);">Snapshots</div>
    <div class="card">
      <div class="card__desc">Crea un backup del proyecto activo antes de un cambio grande.</div>
      <div class="settings-row">
        <button class="btn" id="sec-snapshot">Crear snapshot del proyecto activo</button>
      </div>
      <div id="sec-snap-list" style="margin-top: 12px;"></div>
    </div>
  `;

  // ─── Status general ───
  fetchSecurityStatus().then(s => {
    el.querySelector("#sec-audit-n").textContent = `${s.auditEntries} evento(s) registrados`;
    el.querySelector("#sec-bridge").textContent = s.aiBridgeActive
      ? `AI Bridge activo · ${s.aiBridgeSock}`
      : "AI Bridge desactivado";
  }).catch(() => {});

  fetchMcps().then(data => {
    const ok = data.mcps.filter(m => m.enabled && (m.trust === "official" || m.trust === "verified")).length;
    el.querySelector("#sec-mcps").textContent = `MCPs verificados · ${ok}/${data.enabledCount} confiables`;
  }).catch(() => {});

  // ─── Audit log tail ───
  async function renderAudit() {
    try {
      const events = await fetchAuditTail(50);
      const host = el.querySelector("#sec-audit-log");
      if (!events.length) {
        host.innerHTML = `<div class="audit-empty">Sin eventos todavía — el audit log se va llenando con el uso.</div>`;
        return;
      }
      host.innerHTML = events.slice().reverse().map(ev => `
        <div class="audit-entry">
          <span class="audit-ts">${new Date(ev.ts).toLocaleString("es-ES")}</span>
          <span class="audit-source audit-source--${escAttr(ev.source)}">${escHtml(ev.source)}</span>
          <span class="audit-action">${escHtml(ev.action)}</span>
        </div>
      `).join("");
    } catch (err) {
      el.querySelector("#sec-audit-log").innerHTML = `<div class="audit-empty">No se pudo cargar: ${escHtml(err.message || String(err))}</div>`;
    }
  }
  renderAudit();

  // ─── Kill switch ───
  el.querySelector("#sec-bridge-kill").addEventListener("click", async () => {
    if (!confirm("Esto desactivará el AI Bridge hasta el próximo arranque. ¿Continuar?")) return;
    try {
      await killAiBridge();
      notify({ title: "Seguridad", body: "AI Bridge desactivado. Reinicia Lumen para reactivarlo." });
      el.querySelector("#sec-bridge").textContent = "AI Bridge desactivado";
    } catch (err) {
      notify({ title: "Error", body: err.message || String(err) });
    }
  });

  // ─── Backups ───
  const { activeProject } = getState();
  async function refreshBackups() {
    if (!activeProject) {
      el.querySelector("#sec-backups").textContent = "Backups — selecciona un proyecto";
      return;
    }
    try {
      const { snapshots } = await listBackups(activeProject.path);
      if (!snapshots.length) {
        el.querySelector("#sec-backups").textContent = "Backups — sin snapshots del proyecto activo";
      } else {
        const last = new Date(snapshots[0].mtime);
        el.querySelector("#sec-backups").textContent = `Último backup · ${last.toLocaleString("es-ES")}`;
      }
      const listEl = el.querySelector("#sec-snap-list");
      listEl.innerHTML = snapshots.slice(0, 5).map(s => `
        <div class="snap-row">
          <span class="snap-name">${escHtml(s.name)}</span>
          <span class="snap-meta">${fmtSize(s.size)} · ${new Date(s.mtime).toLocaleString("es-ES")}</span>
        </div>
      `).join("") || "";
    } catch {}
  }
  refreshBackups();

  el.querySelector("#sec-snapshot").addEventListener("click", async () => {
    if (!activeProject) { notify({ title: "Backup", body: "Activa un proyecto primero" }); return; }
    const btn = el.querySelector("#sec-snapshot");
    btn.disabled = true; btn.textContent = "Creando...";
    try {
      await createBackup(activeProject.path, "manual");
      notify({ title: activeProject.name, body: "Snapshot creado" });
      refreshBackups();
    } catch (err) {
      notify({ title: "Error", body: err.message });
    } finally {
      btn.disabled = false; btn.textContent = "Crear snapshot del proyecto activo";
    }
  });

  return el;
}

function fmtSize(bytes) {
  if (bytes < 1024) return `${bytes}B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)}KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)}MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(1)}GB`;
}
function escHtml(s) {
  return String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
function escAttr(s) { return escHtml(s); }
