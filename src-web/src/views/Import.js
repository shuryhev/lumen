// Importador de entornos Claude existentes.
// Feature killer #2 — lee ~/.claude/, muestra qué hay con dictamen
// bien/riesgo/mejora por item, y permite seleccionar qué traer a Lumen.

import { importScan, importApply } from "../core/api.js";
import { notify } from "../core/notifications.js";

export function Import() {
  const el = document.createElement("div");
  el.className = "import-view view-enter";

  let scan = null;
  let source = null; // null = usa ~/.claude
  const selection = {
    projects: new Set(),
    mcps: new Set(),
    subagents: new Set(),
    slashCommands: new Set(),
    globalConfig: false,
    settings: false,
    keybindings: false,
  };
  // project_id → nueva ruta donde el usuario quiere que apunte el proyecto
  // en Lumen (sólo se muestra si el originalPath no existe).
  const projectRemaps = new Map();

  function render() {
    el.innerHTML = `
      <div class="import-header">
        <h1 class="page-title">Importar entorno Claude</h1>
        <p class="page-subtitle">
          Trae tu setup de Claude Code de otra máquina a Lumen con un dictamen honesto
          de qué está bien, qué tiene riesgo y qué se puede mejorar.
        </p>
        <div class="import-guide">
          <strong>Cómo traerlo:</strong>
          <ol>
            <li>En tu otra máquina: copia la carpeta <code>~/.claude</code> a un pendrive, Google Drive, Dropbox o similar.</li>
            <li>Conecta el medio aquí o descarga la carpeta a tu Lumen.</li>
            <li>Apunta abajo a la ruta donde la dejaste y pulsa <strong>Escanear</strong>.</li>
          </ol>
        </div>
        <div class="import-source">
          <label>Origen:</label>
          <input type="text" id="imp-source" placeholder="/media/usb/.claude o ~/Descargas/claude-backup" value="${source || ""}" />
          <button class="btn btn--primary" id="imp-scan">Escanear</button>
        </div>
        <div class="import-detected" id="imp-detected" style="display:none"></div>
      </div>
      <div class="import-body" id="imp-body">
        <div class="import-empty">
          <p>Pulsa <strong>Escanear</strong> cuando tengas la ruta lista.</p>
          <p class="page-subtitle">
            No se modifica nada del origen — sólo se lee. Tú decides después qué se importa.
          </p>
        </div>
      </div>
    `;

    el.querySelector("#imp-scan").addEventListener("click", runScan);
    el.querySelector("#imp-source").addEventListener("keydown", e => {
      if (e.key === "Enter") runScan();
    });

    detectExternal();
  }

  async function detectExternal() {
    // Intenta detectar automáticamente una carpeta .claude en medios montados
    // en /media/$USER/ o /run/media/$USER/ (los dos patrones comunes).
    try {
      const found = await importScan("__detect_external__");
      if (found && found.autoDetected && found.autoDetected.length) {
        const box = el.querySelector("#imp-detected");
        box.style.display = "block";
        box.innerHTML = `
          <div class="import-detected__title">✦ Detectamos un entorno Claude conectado:</div>
          ${found.autoDetected.map(p => `
            <button class="btn btn--primary import-detected__btn" data-path="${escAttr(p)}">Escanear ${escHtml(p)}</button>
          `).join("")}
        `;
        box.querySelectorAll(".import-detected__btn").forEach(btn => {
          btn.addEventListener("click", () => {
            el.querySelector("#imp-source").value = btn.dataset.path;
            runScan();
          });
        });
      }
    } catch { /* silencioso: si el detector no existe aún, no pasa nada */ }
  }

  async function runScan() {
    const input = el.querySelector("#imp-source").value.trim();
    source = input || null;
    const body = el.querySelector("#imp-body");
    body.innerHTML = `<div class="import-loading">Escaneando…</div>`;
    try {
      scan = await importScan(source);
      renderResults();
    } catch (err) {
      body.innerHTML = `<div class="import-error">Error al escanear: ${escHtml(err.message || String(err))}</div>`;
    }
  }

  function renderResults() {
    if (!scan) return;
    const body = el.querySelector("#imp-body");

    if (!scan.exists) {
      body.innerHTML = `
        <div class="import-empty">
          <p>No se encontró <code>${escHtml(scan.source)}</code>.</p>
          <p class="page-subtitle">
            ¿Tienes Claude Code instalado en otra ruta? Indícala arriba y vuelve a escanear.
          </p>
        </div>
      `;
      return;
    }

    const s = scan.summary;
    body.innerHTML = `
      <div class="import-summary">
        <div class="import-summary__source">Origen: <code>${escHtml(scan.source)}</code></div>
        <div class="import-summary__counts">
          <span class="pill pill--good">✓ ${s.goodCount} bien</span>
          <span class="pill pill--risk">⚠ ${s.riskCount} riesgo</span>
          <span class="pill pill--improve">✦ ${s.improveCount} mejora</span>
          <span class="pill">Total ${s.totalItems}</span>
        </div>
      </div>

      ${renderConfigSection()}
      ${renderSection("Proyectos", "projects", scan.projects, renderProject)}
      ${renderSection("MCPs", "mcps", scan.mcps, renderMcp)}
      ${renderSection("Subagents", "subagents", scan.subagents, renderMd)}
      ${renderSection("Slash commands", "slashCommands", scan.slashCommands, renderMd)}
      ${renderExtras()}

      <div class="import-footer">
        <div class="import-footer__hint" id="imp-hint">
          Selecciona lo que quieras traer a Lumen. Se copiará a
          <code>~/.local/share/lumen/imported/</code>.
        </div>
        <div class="import-footer__actions">
          <button class="btn" id="imp-dryrun">Simular (dry-run)</button>
          <button class="btn btn--primary" id="imp-apply">Importar seleccionado</button>
        </div>
      </div>
    `;

    // Eventos
    body.querySelectorAll("[data-toggle]").forEach(chk => {
      chk.addEventListener("change", e => {
        const kind = chk.dataset.kind;
        const id = chk.dataset.id;
        const set = selection[kind];
        if (set instanceof Set) {
          if (e.target.checked) set.add(id); else set.delete(id);
        } else {
          selection[kind] = e.target.checked;
        }
        updateHint();
      });
    });
    body.querySelectorAll("[data-remap]").forEach(inp => {
      inp.addEventListener("input", e => {
        const id = inp.dataset.id;
        const v = e.target.value.trim();
        if (v) projectRemaps.set(id, v);
        else projectRemaps.delete(id);
      });
    });
    body.querySelectorAll("[data-toggle-all]").forEach(btn => {
      btn.addEventListener("click", () => {
        const kind = btn.dataset.kind;
        const items = scan[kindToScanKey(kind)] || [];
        const set = selection[kind];
        const allSelected = items.length > 0 && items.every(it => set.has(it.id));
        items.forEach(it => allSelected ? set.delete(it.id) : set.add(it.id));
        // refresca checkboxes
        body.querySelectorAll(`[data-kind="${kind}"]`).forEach(chk => {
          chk.checked = set.has(chk.dataset.id);
        });
        updateHint();
      });
    });

    body.querySelector("#imp-dryrun").addEventListener("click", () => runApply(true));
    body.querySelector("#imp-apply").addEventListener("click", () => runApply(false));
    updateHint();
  }

  function kindToScanKey(kind) {
    return ({ projects: "projects", mcps: "mcps", subagents: "subagents", slashCommands: "slashCommands" })[kind] || kind;
  }

  function updateHint() {
    const hint = el.querySelector("#imp-hint");
    if (!hint) return;
    const total = selection.projects.size + selection.mcps.size + selection.subagents.size + selection.slashCommands.size
      + (selection.globalConfig ? 1 : 0)
      + (selection.settings ? 1 : 0)
      + (selection.keybindings ? 1 : 0);
    hint.textContent = total === 0
      ? "Selecciona lo que quieras traer a Lumen. Se copiará a ~/.local/share/lumen/imported/."
      : `${total} item(s) seleccionados. Se copiarán a ~/.local/share/lumen/imported/.`;
  }

  async function runApply(dryRun) {
    const payload = {
      source: scan.source,
      projectIds: [...selection.projects],
      mcpIds: [...selection.mcps],
      subagentIds: [...selection.subagents],
      slashCommandIds: [...selection.slashCommands],
      globalConfig: selection.globalConfig,
      settings: selection.settings,
      keybindings: selection.keybindings,
      dryRun,
      projectRemaps: Object.fromEntries(projectRemaps),
    };
    try {
      const result = await importApply(payload);
      const n = result.applied.length;
      const e = result.errors.length;
      const sk = result.skipped.length;
      notify({
        title: dryRun ? "Simulación completa" : "Importación completa",
        body: `${n} aplicado(s), ${sk} saltado(s), ${e} error(es)`,
      });
      renderApplyReport(result);
    } catch (err) {
      notify({ title: "Error", body: err.message || String(err) });
    }
  }

  function renderApplyReport(result) {
    const body = el.querySelector("#imp-body");
    const section = document.createElement("div");
    section.className = "import-report";
    section.innerHTML = `
      <h3 class="section-title">${result.dryRun ? "Simulación" : "Resultado"}</h3>
      ${result.applied.length ? `<div class="import-report__block"><strong>Aplicado (${result.applied.length}):</strong><ul>${result.applied.map(x => `<li>${escHtml(x)}</li>`).join("")}</ul></div>` : ""}
      ${result.skipped.length ? `<div class="import-report__block"><strong>Saltado (${result.skipped.length}):</strong><ul>${result.skipped.map(x => `<li>${escHtml(x)}</li>`).join("")}</ul></div>` : ""}
      ${result.errors.length ? `<div class="import-report__block import-report__block--err"><strong>Errores (${result.errors.length}):</strong><ul>${result.errors.map(x => `<li>${escHtml(x)}</li>`).join("")}</ul></div>` : ""}
    `;
    body.appendChild(section);
    section.scrollIntoView({ behavior: "smooth", block: "end" });
  }

  // ── Renderers de cada sección ───────────────────
  function renderSection(title, kind, items, itemRenderer) {
    if (!items || items.length === 0) return "";
    return `
      <section class="import-section">
        <header class="import-section__header">
          <h2 class="section-title">${title}</h2>
          <span class="import-section__count">${items.length}</span>
          <button class="btn btn--ghost" data-toggle-all data-kind="${kind}">Marcar todo</button>
        </header>
        <div class="import-section__items">
          ${items.map(it => itemRenderer(it, kind)).join("")}
        </div>
      </section>
    `;
  }

  function renderProject(p, kind) {
    // Si el path original no existe en esta máquina, mostramos el remap input
    const needsRemap = p.verdict?.level === "improve"
      && /ruta original/i.test(p.verdict?.message || "");
    const suggested = p.originalPath && p.name
      ? `${p.originalPath.replace(/\/[^/]+$/, "")}/${p.name}`
      : "";
    return `
      <label class="import-item">
        <input type="checkbox" data-toggle data-kind="${kind}" data-id="${escAttr(p.id)}" />
        <div class="import-item__body">
          <div class="import-item__title">${escHtml(p.name)}</div>
          <div class="import-item__meta">
            <code>${escHtml(p.originalPath)}</code>
            · ${p.sessionCount} sesión(es)
            ${p.lastActivity ? `· último ${formatAgo(p.lastActivity)}` : ""}
            · ${formatSize(p.sizeBytes)}
          </div>
          ${renderVerdict(p.verdict)}
          ${needsRemap ? `
            <div class="import-remap">
              <label>Mapear a nueva ruta en Lumen:</label>
              <input type="text" data-remap data-id="${escAttr(p.id)}"
                     placeholder="${escAttr(suggested || "/home/user/proyectos/" + p.name)}" />
              <span class="import-remap__hint">vacío = mantener ruta original</span>
            </div>
          ` : ""}
        </div>
      </label>
    `;
  }

  function renderMcp(m, kind) {
    return `
      <label class="import-item">
        <input type="checkbox" data-toggle data-kind="${kind}" data-id="${escAttr(m.id)}" />
        <div class="import-item__body">
          <div class="import-item__title">${escHtml(m.name)}</div>
          <div class="import-item__meta">
            ${escHtml(m.scope)}
            ${m.commandPreview ? `· <code>${escHtml(m.commandPreview)}…</code>` : ""}
          </div>
          ${renderVerdict(m.verdict)}
        </div>
      </label>
    `;
  }

  function renderMd(f, kind) {
    return `
      <label class="import-item">
        <input type="checkbox" data-toggle data-kind="${kind}" data-id="${escAttr(f.id)}" />
        <div class="import-item__body">
          <div class="import-item__title">${escHtml(f.name)}</div>
          <div class="import-item__meta">
            ${f.description ? escHtml(f.description) : `<span class="muted">Sin descripción</span>`}
            · ${formatSize(f.sizeBytes)}
          </div>
          ${renderVerdict(f.verdict)}
        </div>
      </label>
    `;
  }

  function renderConfigSection() {
    const g = scan.globalConfig;
    if (!g) return "";
    return `
      <section class="import-section">
        <header class="import-section__header">
          <h2 class="section-title">Config global</h2>
        </header>
        <div class="import-section__items">
          <label class="import-item">
            <input type="checkbox" data-toggle data-kind="globalConfig" data-id="globalConfig" />
            <div class="import-item__body">
              <div class="import-item__title">${escHtml(g.path)}</div>
              <div class="import-item__meta">
                ${g.model ? `modelo: <code>${escHtml(g.model)}</code>` : "sin modelo fijo"}
                ${g.hasPermissions ? "· tiene permissions" : ""}
                ${g.hasEnv ? "· tiene env" : ""}
                ${g.hasHooks ? "· tiene hooks" : ""}
                · ${formatSize(g.sizeBytes)}
              </div>
              ${renderVerdict(g.verdict)}
            </div>
          </label>
        </div>
      </section>
    `;
  }

  function renderExtras() {
    if (!scan.settingsPath && !scan.keybindingsPath) return "";
    return `
      <section class="import-section">
        <header class="import-section__header">
          <h2 class="section-title">Extras</h2>
        </header>
        <div class="import-section__items">
          ${scan.settingsPath ? `
            <label class="import-item">
              <input type="checkbox" data-toggle data-kind="settings" data-id="settings" />
              <div class="import-item__body">
                <div class="import-item__title">settings.json</div>
                <div class="import-item__meta"><code>${escHtml(scan.settingsPath)}</code></div>
              </div>
            </label>
          ` : ""}
          ${scan.keybindingsPath ? `
            <label class="import-item">
              <input type="checkbox" data-toggle data-kind="keybindings" data-id="keybindings" />
              <div class="import-item__body">
                <div class="import-item__title">keybindings.json</div>
                <div class="import-item__meta"><code>${escHtml(scan.keybindingsPath)}</code></div>
              </div>
            </label>
          ` : ""}
        </div>
      </section>
    `;
  }

  function renderVerdict(v) {
    if (!v) return "";
    const cls = v.level === "good" ? "verdict--good"
              : v.level === "risk" ? "verdict--risk"
              : "verdict--improve";
    const icon = v.level === "good" ? "✓" : v.level === "risk" ? "⚠" : "✦";
    const riskBadge = v.level === "risk" && v.riskLevel
      ? `<span class="verdict__risk verdict__risk--${v.riskLevel}">${v.riskLevel}</span>` : "";
    return `
      <div class="verdict ${cls}">
        <span class="verdict__icon">${icon}</span>
        <span class="verdict__msg">${escHtml(v.message)}</span>
        ${riskBadge}
        ${v.suggestion ? `<div class="verdict__suggestion">→ ${escHtml(v.suggestion)}</div>` : ""}
      </div>
    `;
  }

  render();
  return el;
}

// ─── utils ──────────────────────────────

function escHtml(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function escAttr(s) { return escHtml(s); }

function formatSize(bytes) {
  if (!bytes) return "0 B";
  const k = 1024;
  if (bytes < k) return `${bytes} B`;
  if (bytes < k * k) return `${(bytes / k).toFixed(1)} KB`;
  return `${(bytes / (k * k)).toFixed(1)} MB`;
}

function formatAgo(iso) {
  try {
    const t = new Date(iso).getTime();
    const d = (Date.now() - t) / 1000;
    if (d < 60) return "ahora";
    if (d < 3600) return `hace ${Math.floor(d / 60)} min`;
    if (d < 86400) return `hace ${Math.floor(d / 3600)} h`;
    return `hace ${Math.floor(d / 86400)} d`;
  } catch { return ""; }
}
