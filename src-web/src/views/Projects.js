import { fetchProjects, createBackup, fetchFileTree, fetchFileContent, openPath } from "../core/api.js";
import { setActiveProject } from "../core/store.js";
import * as wm from "../core/windowManager.js";
import { notify } from "../core/notifications.js";
import { timeAgo, typeLabel } from "./projectUtils.js";
import { addFiles, isSelected, removeFile } from "../core/contextStore.js";

// La vista Projects tiene dos modos:
//   "list"    — rejilla de proyectos (por defecto)
//   "explore" — explorador del proyecto seleccionado
// Navegación: al pulsar "Explorar" en una card, switch a "explore". Botón
// "← Volver" en toolbar devuelve a "list". Breadcrumb navega por carpetas.

export function Projects() {
  const el = document.createElement("div");
  el.className = "projects-view";

  let allProjects = [];
  let mode = "list";              // "list" | "explore"
  let exploringProject = null;    // proyecto actualmente en explore
  let tree = null;                // árbol cacheado del proyecto explorado
  let currentPath = null;         // breadcrumb — ruta actual dentro del proyecto
  let selectedFile = null;        // archivo actualmente previsualizado

  // ─── Render principal — decide entre list y explore ──────────────
  function render() {
    if (mode === "list") renderList();
    else renderExplore();
  }

  // ─── Modo LIST ──────────────────────────────────────────────────
  function renderList() {
    el.className = "projects-view view-enter";
    el.innerHTML = `
      <h1 class="page-title">Proyectos</h1>
      <div class="proj-toolbar">
        <input class="proj-search" id="proj-search" type="text" placeholder="Buscar por nombre o ruta…" aria-label="Buscar proyecto" />
        <button class="btn" id="proj-refresh" title="Recargar lista" aria-label="Recargar">↻</button>
      </div>
      <div id="proj-list" class="proj-list">
        <div class="skeleton-stack">
          <div class="skeleton skeleton--card"></div>
          <div class="skeleton skeleton--card"></div>
          <div class="skeleton skeleton--card"></div>
        </div>
      </div>
    `;

    const searchInput = el.querySelector("#proj-search");
    searchInput.addEventListener("input", () => renderCards(searchInput.value.trim().toLowerCase()));
    el.querySelector("#proj-refresh").addEventListener("click", () => load(true));

    if (allProjects.length) renderCards("");
    else load();
  }

  async function load(showToast = false) {
    try {
      allProjects = await fetchProjects();
      const searchEl = el.querySelector("#proj-search");
      if (searchEl) renderCards(searchEl.value.trim().toLowerCase());
      if (showToast) notify({ title: "Proyectos", body: `${allProjects.length} encontrados` });
    } catch (err) {
      const list = el.querySelector("#proj-list");
      if (list) list.innerHTML = `<p class="page-subtitle">Error al cargar: ${err.message}</p>`;
    }
  }

  function renderCards(query) {
    const list = el.querySelector("#proj-list");
    if (!list) return;
    const filtered = query
      ? allProjects.filter(p => p.name.toLowerCase().includes(query) || p.path.toLowerCase().includes(query))
      : allProjects;

    if (!filtered.length) {
      list.innerHTML = query
        ? `<div class="empty-state">
             <div class="empty-state__icon">🔍</div>
             <div class="empty-state__title">Sin resultados para "${escHtml(query)}"</div>
             <div class="empty-state__desc">Prueba con otro término o revisa que el proyecto tenga <code>.claude</code> o historia de chats.</div>
           </div>`
        : `<div class="empty-state">
             <div class="empty-state__icon">✦</div>
             <div class="empty-state__title">Aún no tienes proyectos</div>
             <div class="empty-state__desc">Lumen escanea <code>~/.claude/projects/</code> y tus carpetas de código. Crea uno abriendo el chat con Claude en cualquier directorio.</div>
             <button class="btn btn--primary empty-state__cta" data-open-chat>Abrir chat con Claude →</button>
           </div>`;
      list.querySelector("[data-open-chat]")?.addEventListener("click", () => wm.open("chat"));
      return;
    }

    list.innerHTML = `<div class="view-stagger">${filtered.map(p => projectCard(p)).join("")}</div>`;

    list.querySelectorAll(".proj-card").forEach(card => {
      const path = card.dataset.path;
      const found = filtered.find(p => p.path === path);

      card.querySelector("[data-action='chat']")?.addEventListener("click", e => {
        e.stopPropagation();
        setActiveProject(found);
        notify({ title: found.name, body: "Proyecto activo" });
        wm.open("chat");
      });

      card.querySelector("[data-action='explore']")?.addEventListener("click", e => {
        e.stopPropagation();
        enterExplore(found);
      });

      card.querySelector("[data-action='env']")?.addEventListener("click", e => {
        e.stopPropagation();
        setActiveProject(found);
        wm.open("environment");
      });

      card.querySelector("[data-action='open-native']")?.addEventListener("click", async e => {
        e.stopPropagation();
        try {
          await openPath(found.path);
        } catch (err) {
          notify({ title: "Error", body: err.message || String(err) });
        }
      });

      card.querySelector("[data-action='snapshot']")?.addEventListener("click", async e => {
        e.stopPropagation();
        const btn = e.currentTarget;
        btn.disabled = true;
        const original = btn.textContent;
        btn.textContent = "...";
        try {
          await createBackup(found.path, "manual");
          notify({ title: found.name, body: "Snapshot creado" });
        } catch (err) {
          notify({ title: "Error", body: err.message });
        } finally {
          btn.disabled = false;
          btn.textContent = original;
        }
      });

      card.addEventListener("click", () => {
        setActiveProject(found);
        notify({ title: found.name, body: "Proyecto activo" });
        wm.open("chat");
      });
    });
  }

  // ─── Modo EXPLORE ──────────────────────────────────────────────
  async function enterExplore(project) {
    mode = "explore";
    exploringProject = project;
    setActiveProject(project);
    currentPath = project.path;
    selectedFile = null;
    tree = null;
    renderExplore();
    try {
      tree = await fetchFileTree(project.path);
      renderExplore();
    } catch (err) {
      const body = el.querySelector("#explore-body");
      if (body) body.innerHTML = `<p class="page-subtitle" style="padding:20px;">Error: ${escHtml(err.message)}</p>`;
    }
  }

  function exitExplore() {
    mode = "list";
    exploringProject = null;
    tree = null;
    currentPath = null;
    selectedFile = null;
    render();
  }

  function renderExplore() {
    const crumbs = buildBreadcrumbs(exploringProject.path, currentPath);
    const envBadge = exploringProject.env.missing > 0
      ? `<span class="proj-badge proj-badge--warn">${exploringProject.env.missing} var${exploringProject.env.missing > 1 ? "s" : ""} faltante${exploringProject.env.missing > 1 ? "s" : ""}</span>`
      : exploringProject.env.total > 0
        ? `<span class="proj-badge proj-badge--ok">${exploringProject.env.configured}/${exploringProject.env.total} vars</span>`
        : "";

    el.innerHTML = `
      <div class="explore-toolbar">
        <button class="btn btn--ghost" id="explore-back">← Volver</button>
        <div class="explore-title">
          <span class="explore-project-name">${escHtml(exploringProject.name)}</span>
          <span class="proj-badge">${escHtml(typeLabel(exploringProject.type))}</span>
          ${envBadge}
        </div>
        <div style="flex:1"></div>
        <button class="btn" data-action="chat" title="Abrir chat con este proyecto">Chat →</button>
        <button class="btn btn--ghost" data-action="env" title="Variables de entorno">vars</button>
        <button class="btn btn--ghost" data-action="snapshot" title="Crear snapshot">📸</button>
      </div>

      <div class="explore-breadcrumb" id="explore-crumbs">
        ${crumbs.map((c, i) => `
          <span class="explore-crumb ${i === crumbs.length - 1 ? "current" : ""}" data-path="${escHtml(c.path)}">${escHtml(c.label)}</span>
          ${i < crumbs.length - 1 ? `<span class="explore-crumb__sep">/</span>` : ""}
        `).join("")}
      </div>

      <div class="explore-body" id="explore-body">
        <aside class="explore-tree" id="explore-tree">
          ${tree ? "" : `<div class="proj-loading">Cargando árbol...</div>`}
        </aside>
        <main class="explore-preview" id="explore-preview">
          <div class="files-hint">Selecciona un archivo para verlo.</div>
        </main>
      </div>
    `;

    el.querySelector("#explore-back").addEventListener("click", exitExplore);
    el.querySelector("[data-action='chat']").addEventListener("click", () => wm.open("chat"));
    el.querySelector("[data-action='env']").addEventListener("click", () => wm.open("environment"));
    el.querySelector("[data-action='snapshot']").addEventListener("click", async () => {
      try {
        await createBackup(exploringProject.path, "explore");
        notify({ title: exploringProject.name, body: "Snapshot creado" });
      } catch (err) { notify({ title: "Error", body: err.message }); }
    });

    // Breadcrumb navigation
    el.querySelectorAll(".explore-crumb").forEach(crumb => {
      crumb.addEventListener("click", () => {
        currentPath = crumb.dataset.path;
        renderExplore();
      });
    });

    if (tree) renderTree();
  }

  function renderTree() {
    const treeEl = el.querySelector("#explore-tree");
    if (!treeEl) return;

    // Find node at currentPath; if currentPath === project root, show root children.
    // Otherwise navigate down to currentPath inside tree.
    const nodesToShow = findNodesAtPath(tree.children, exploringProject.path, currentPath);

    if (!nodesToShow || !nodesToShow.length) {
      treeEl.innerHTML = `<p class="page-subtitle" style="padding:12px;">Carpeta vacía.</p>`;
      return;
    }

    // Also show ".." entry if we're not at the root
    const atRoot = currentPath === exploringProject.path;
    treeEl.innerHTML = `
      ${!atRoot ? `<div class="explore-node explore-node--up" data-up><span class="explore-node__icon">↩</span><span class="explore-node__name">.. (volver arriba)</span></div>` : ""}
      ${nodesToShow.map(renderNode).join("")}
    `;

    if (!atRoot) {
      treeEl.querySelector("[data-up]").addEventListener("click", () => {
        const i = currentPath.lastIndexOf("/");
        currentPath = i > 0 ? currentPath.slice(0, i) : exploringProject.path;
        renderExplore();
      });
    }

    treeEl.querySelectorAll(".explore-node--dir").forEach(row => {
      row.addEventListener("click", () => {
        currentPath = row.dataset.path;
        renderExplore();
      });
    });

    treeEl.querySelectorAll(".explore-node--file").forEach(row => {
      row.addEventListener("click", async e => {
        if (e.target.closest(".explore-node__action")) return;
        treeEl.querySelectorAll(".explore-node.active").forEach(n => n.classList.remove("active"));
        row.classList.add("active");
        selectedFile = row.dataset.path;
        await loadPreview(row.dataset.path);
      });
    });

    treeEl.querySelectorAll(".explore-node__action").forEach(btn => {
      syncCtxBtn(btn);
      btn.addEventListener("click", e => {
        e.stopPropagation();
        const p = btn.dataset.path;
        if (isSelected(p)) removeFile(p); else addFiles([p]);
        syncCtxBtn(btn);
      });
    });
  }

  async function loadPreview(filePath) {
    const preview = el.querySelector("#explore-preview");
    if (!preview) return;
    preview.innerHTML = `<div class="files-hint">Cargando ${escHtml(basename(filePath))}...</div>`;
    try {
      const r = await fetchFileContent(exploringProject.path, filePath);
      const ext = filePath.split(".").pop() || "";
      const inCtx = isSelected(filePath);
      preview.innerHTML = `
        <div class="files-preview__header">
          <span class="files-preview__name">${escHtml(basename(filePath))}</span>
          <span class="files-preview__meta">${fmtSize(r.size)} · ${ext}</span>
          <div style="flex:1"></div>
          <button class="btn btn--ghost" id="pv-add-ctx">${inCtx ? "− Quitar del contexto" : "+ Añadir al contexto"}</button>
        </div>
        <pre class="files-preview__body"><code></code></pre>
      `;
      preview.querySelector("code").textContent = r.content;
      preview.querySelector("#pv-add-ctx").addEventListener("click", () => {
        if (isSelected(filePath)) { removeFile(filePath); notify({ title: "Contexto", body: `${basename(filePath)} quitado` }); }
        else { addFiles([filePath]); notify({ title: "Contexto", body: `${basename(filePath)} añadido` }); }
        loadPreview(filePath);
      });
    } catch (err) {
      const reason = err.message.includes("415") ? "Formato binario — no se puede previsualizar."
                    : err.message.includes("413") ? "Archivo demasiado grande (>256KB)."
                    : err.message;
      preview.innerHTML = `<div class="files-hint">${escHtml(reason)}</div>`;
    }
  }

  render();
  return el;
}

// ─── Helpers ──────────────────────────────────────────────────────
function buildBreadcrumbs(rootPath, currentPath) {
  const crumbs = [{ label: basename(rootPath) || rootPath, path: rootPath }];
  if (currentPath === rootPath) return crumbs;
  const relative = currentPath.slice(rootPath.length + 1);
  let accum = rootPath;
  for (const part of relative.split("/").filter(Boolean)) {
    accum += "/" + part;
    crumbs.push({ label: part, path: accum });
  }
  return crumbs;
}

function findNodesAtPath(rootChildren, rootPath, targetPath) {
  if (targetPath === rootPath) return rootChildren;
  // Walk down
  const relative = targetPath.slice(rootPath.length + 1);
  const parts = relative.split("/").filter(Boolean);
  let current = rootChildren;
  let currentAbs = rootPath;
  for (const part of parts) {
    currentAbs += "/" + part;
    const found = current.find(n => n.path === currentAbs);
    if (!found || found.type !== "dir") return [];
    current = found.children || [];
  }
  return current;
}

function renderNode(n) {
  const isDir = n.type === "dir";
  return isDir
    ? `<div class="explore-node explore-node--dir" data-path="${escHtml(n.path)}">
        <span class="explore-node__icon">📁</span>
        <span class="explore-node__name">${escHtml(n.name)}</span>
        <span class="explore-node__count">${(n.children || []).length}</span>
      </div>`
    : `<div class="explore-node explore-node--file" data-path="${escHtml(n.path)}">
        <span class="explore-node__icon">${fileIcon(n.name)}</span>
        <span class="explore-node__name">${escHtml(n.name)}</span>
        <span class="explore-node__size">${fmtSize(n.size)}</span>
        <button class="explore-node__action" data-path="${escHtml(n.path)}">+</button>
      </div>`;
}

function syncCtxBtn(btn) {
  const on = isSelected(btn.dataset.path);
  btn.classList.toggle("on", on);
  btn.textContent = on ? "−" : "+";
  btn.title = on ? "Quitar del contexto" : "Añadir al contexto";
}

function projectCard(p) {
  const ago = timeAgo(p.lastModified);
  const isDraft = p.type === "draft";
  const envStatus = p.env.missing > 0
    ? `<span class="proj-badge proj-badge--warn">${p.env.missing} faltante${p.env.missing > 1 ? "s" : ""}</span>`
    : p.env.total > 0
      ? `<span class="proj-badge proj-badge--ok">${p.env.configured}/${p.env.total} vars</span>`
      : `<span class="proj-badge">sin .env</span>`;
  const recentFiles = p.recentFiles.length
    ? `<div class="proj-card__files">${p.recentFiles.map(escHtml).join("  ·  ")}</div>`
    : isDraft ? `<div class="proj-card__files" style="font-style:italic;color:var(--yellow);opacity:.7;">carpeta vacía — empieza creando archivos</div>` : "";

  return `
    <div class="proj-card ${isDraft ? "proj-card--draft" : ""}" data-path="${escHtml(p.path)}">
      <div class="proj-card__header">
        <div class="proj-card__meta">
          <span class="proj-card__name">${escHtml(p.name)}</span>
          <span class="proj-badge">${typeLabel(p.type)}</span>
          ${envStatus}
        </div>
        <div class="proj-card__actions">
          <button class="btn btn--ghost" data-action="snapshot" title="Crear snapshot">📸</button>
          <button class="btn btn--ghost" data-action="open-native" title="Abrir en explorador de archivos nativo">📂</button>
          <button class="btn btn--ghost" data-action="env" title="Variables de entorno">vars</button>
          <button class="btn btn--ghost" data-action="explore" title="Explorar archivos">explorar</button>
          <button class="btn btn--primary" data-action="chat">Chat →</button>
        </div>
      </div>
      ${recentFiles}
      <div class="proj-card__footer">
        <span class="proj-card__path">${escHtml(p.path)}</span>
        <span class="proj-card__time">${ago}</span>
      </div>
    </div>
  `;
}

function basename(p) { return p.split("/").pop() || p; }
function fmtSize(bytes) {
  if (!bytes && bytes !== 0) return "";
  if (bytes < 1024) return `${bytes}B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)}KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)}MB`;
}
function fileIcon(name) {
  const ext = name.split(".").pop().toLowerCase();
  if (["js","jsx","ts","tsx","mjs"].includes(ext)) return "📄";
  if (ext === "py") return "🐍";
  if (ext === "md") return "📝";
  if (["json","yaml","yml","toml"].includes(ext)) return "⚙";
  if (["css","scss","sass"].includes(ext)) return "🎨";
  if (ext === "html") return "🌐";
  if (ext === "env") return "🔑";
  return "·";
}
function escHtml(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
