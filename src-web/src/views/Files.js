// Files — explorador visual del proyecto activo con preview del archivo seleccionado.
import { fetchFileTree, fetchFileContent } from "../core/api.js";
import { getState, setActiveProject } from "../core/store.js";
import { addFiles, isSelected, removeFile } from "../core/contextStore.js";
import { notify } from "../core/notifications.js";
import { on } from "../core/events.js";
import * as wm from "../core/windowManager.js";

export function Files() {
  const el = document.createElement("div");
  el.className = "files-view";

  function render() {
    const { activeProject } = getState();
    el.className = "files-view view-enter";
    el.innerHTML = "";
    if (!activeProject) {
      el.innerHTML = `
        <div class="empty-state">
          <div class="empty-state__icon">📂</div>
          <div class="empty-state__title">Ningún proyecto activo</div>
          <div class="empty-state__desc">Abre un proyecto desde la lista para explorar sus archivos, ver el historial del chat o editar las variables de entorno.</div>
          <button class="btn btn--primary empty-state__cta" id="files-open-projects">Ver proyectos →</button>
        </div>
      `;
      el.querySelector("#files-open-projects").addEventListener("click", () => wm.open("projects"));
      return;
    }

    el.innerHTML = `
      <div class="files-toolbar">
        <div class="files-project">📁 ${escHtml(activeProject.name)}</div>
        <div class="files-path">${escHtml(activeProject.path)}</div>
        <div style="flex:1"></div>
        <button class="btn" id="files-chat">Abrir chat →</button>
      </div>
      <div class="files-body">
        <aside class="files-tree" id="files-tree">
          <div class="skeleton-stack" style="padding: 12px;">
            <div class="skeleton skeleton--text" style="width:60%"></div>
            <div class="skeleton skeleton--text" style="width:80%"></div>
            <div class="skeleton skeleton--text" style="width:45%"></div>
            <div class="skeleton skeleton--text" style="width:72%"></div>
            <div class="skeleton skeleton--text" style="width:55%"></div>
          </div>
        </aside>
        <main class="files-preview" id="files-preview">
          <div class="files-hint">Selecciona un archivo para verlo.</div>
        </main>
      </div>
    `;

    el.querySelector("#files-chat").addEventListener("click", () => wm.open("chat"));

    loadTree(el, activeProject);
  }

  on("project:change", () => { if (el.isConnected) render(); });
  render();
  return el;
}

async function loadTree(root, project) {
  const treeEl = root.querySelector("#files-tree");
  try {
    const data = await fetchFileTree(project.path);
    treeEl.innerHTML = `<div class="files-tree__root">${renderNode(data.children, 0)}</div>`;

    // Toggle expand
    treeEl.querySelectorAll(".files-node--dir > .files-node__row").forEach(row => {
      row.addEventListener("click", e => {
        if (e.target.closest(".files-node__action")) return;
        row.parentElement.classList.toggle("collapsed");
      });
    });

    // Click a file
    treeEl.querySelectorAll(".files-node--file > .files-node__row").forEach(row => {
      row.addEventListener("click", e => {
        if (e.target.closest(".files-node__action")) return;
        treeEl.querySelectorAll(".files-node__row.active").forEach(a => a.classList.remove("active"));
        row.classList.add("active");
        loadPreview(root, project, row.dataset.path);
      });
    });

    // Add / remove from context
    treeEl.querySelectorAll(".files-node__action").forEach(btn => {
      syncActionButton(btn);
      btn.addEventListener("click", e => {
        e.stopPropagation();
        const p = btn.dataset.path;
        if (isSelected(p)) removeFile(p); else addFiles([p]);
        syncActionButton(btn);
      });
    });
  } catch (err) {
    treeEl.innerHTML = `<p class="page-subtitle" style="margin:12px;">Error: ${escHtml(err.message)}</p>`;
  }
}

function syncActionButton(btn) {
  const on = isSelected(btn.dataset.path);
  btn.classList.toggle("on", on);
  btn.textContent = on ? "−" : "+";
  btn.title = on ? "Quitar del contexto" : "Añadir al contexto";
}

function renderNode(nodes, depth) {
  if (!nodes || !nodes.length) return "";
  return nodes.map(n => {
    const isDir = n.type === "dir";
    if (isDir) {
      return `
        <div class="files-node files-node--dir" style="--depth:${depth};">
          <div class="files-node__row">
            <span class="files-node__arrow">▸</span>
            <span class="files-node__icon">📁</span>
            <span class="files-node__name">${escHtml(n.name)}</span>
          </div>
          <div class="files-node__children">${renderNode(n.children, depth + 1)}</div>
        </div>
      `;
    }
    return `
      <div class="files-node files-node--file" style="--depth:${depth};">
        <div class="files-node__row" data-path="${escHtml(n.path)}">
          <span class="files-node__arrow files-node__arrow--empty"></span>
          <span class="files-node__icon">${fileIcon(n.name)}</span>
          <span class="files-node__name">${escHtml(n.name)}</span>
          <span class="files-node__size">${fmtSize(n.size)}</span>
          <button class="files-node__action" data-path="${escHtml(n.path)}">+</button>
        </div>
      </div>
    `;
  }).join("");
}

async function loadPreview(root, project, filePath) {
  const preview = root.querySelector("#files-preview");
  const ext = filePath.split(".").pop() || "";
  preview.innerHTML = `<div class="files-hint">Cargando ${escHtml(basename(filePath))}...</div>`;
  try {
    const r = await fetchFileContent(project.path, filePath);
    preview.innerHTML = `
      <div class="files-preview__header">
        <span class="files-preview__name">${escHtml(basename(filePath))}</span>
        <span class="files-preview__meta">${fmtSize(r.size)} · ${ext}</span>
        <div style="flex:1"></div>
        <button class="btn btn--ghost" id="files-add-ctx">+ Añadir al contexto</button>
      </div>
      <pre class="files-preview__body"><code></code></pre>
    `;
    preview.querySelector("code").textContent = r.content;
    preview.querySelector("#files-add-ctx").addEventListener("click", () => {
      addFiles([filePath]);
      notify({ title: "Contexto", body: `${basename(filePath)} añadido` });
    });
  } catch (err) {
    const reason = err.message.includes("415")
      ? "Formato binario — no se puede previsualizar."
      : err.message.includes("413")
      ? "Archivo demasiado grande (>256KB)."
      : err.message;
    preview.innerHTML = `<div class="files-hint">${escHtml(reason)}</div>`;
  }
}

function basename(p) { return p.split("/").pop(); }
function fmtSize(bytes) {
  if (!bytes) return "";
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
