// File tree modal for selecting chat context files
import { fetchFileTree } from "../core/api.js";
import { getSelected, setSelection } from "../core/contextStore.js";
import { notify } from "../core/notifications.js";

export function openContextSelector(project, onDone) {
  if (!project || !project.path) {
    notify({ title: "Selector", body: "Activa un proyecto primero." });
    return;
  }

  const overlay = document.createElement("div");
  overlay.className = "ctx-modal-overlay";
  overlay.innerHTML = `
    <div class="ctx-modal">
      <div class="ctx-modal__header">
        <div>
          <div class="ctx-modal__title">Contexto del chat</div>
          <div class="ctx-modal__sub">Selecciona los archivos que Claude verá · ${escHtml(project.name)}</div>
        </div>
        <button class="btn btn--ghost ctx-close" aria-label="Cerrar">×</button>
      </div>
      <div class="ctx-modal__toolbar">
        <input class="proj-search" id="ctx-search" type="text" placeholder="Filtrar archivos..." />
        <div class="ctx-count" id="ctx-count">0 seleccionados</div>
      </div>
      <div class="ctx-tree" id="ctx-tree">
        <div class="proj-loading">Cargando estructura...</div>
      </div>
      <div class="ctx-modal__footer">
        <button class="btn btn--ghost" id="ctx-clear">Limpiar</button>
        <div style="flex:1"></div>
        <button class="btn" id="ctx-cancel">Cancelar</button>
        <button class="btn btn--primary" id="ctx-apply">Aplicar</button>
      </div>
    </div>
  `;

  document.body.appendChild(overlay);

  overlay.querySelector(".ctx-close").addEventListener("click", close);
  overlay.querySelector("#ctx-cancel").addEventListener("click", close);
  overlay.addEventListener("click", e => { if (e.target === overlay) close(); });
  document.addEventListener("keydown", onEsc);

  function close() {
    document.removeEventListener("keydown", onEsc);
    overlay.remove();
  }
  function onEsc(e) { if (e.key === "Escape") close(); }

  const treeEl = overlay.querySelector("#ctx-tree");
  const countEl = overlay.querySelector("#ctx-count");
  const searchEl = overlay.querySelector("#ctx-search");

  const selected = new Set(getSelected());
  let tree = null;

  function updateCount() {
    countEl.textContent = `${selected.size} seleccionado${selected.size === 1 ? "" : "s"}`;
  }
  updateCount();

  fetchFileTree(project.path).then(data => {
    tree = data;
    renderTree("");
  }).catch(err => {
    treeEl.innerHTML = `<p class="page-subtitle" style="margin:0">Error: ${escHtml(err.message)}</p>`;
  });

  searchEl.addEventListener("input", () => {
    renderTree(searchEl.value.trim().toLowerCase());
  });

  function renderTree(filter) {
    if (!tree) return;
    treeEl.innerHTML = renderNode(tree.children, 0, filter);

    treeEl.querySelectorAll(".ctx-node__toggle").forEach(btn => {
      btn.addEventListener("click", e => {
        e.stopPropagation();
        const node = btn.closest(".ctx-node");
        node.classList.toggle("collapsed");
      });
    });

    treeEl.querySelectorAll(".ctx-node__row").forEach(row => {
      row.addEventListener("click", e => {
        if (e.target.closest(".ctx-node__toggle")) return;
        const checkbox = row.querySelector(".ctx-checkbox");
        if (checkbox) checkbox.click();
      });
    });

    treeEl.querySelectorAll(".ctx-checkbox").forEach(cb => {
      cb.addEventListener("click", e => {
        e.stopPropagation();
        const path = cb.dataset.path;
        const type = cb.dataset.type;
        const isOn = !cb.classList.contains("checked");

        if (type === "file") {
          if (isOn) selected.add(path); else selected.delete(path);
          cb.classList.toggle("checked", isOn);
        } else {
          // dir: toggle all descendants
          const descendants = findFileDescendants(tree.children, path);
          for (const f of descendants) {
            if (isOn) selected.add(f); else selected.delete(f);
          }
          // Update UI
          for (const f of descendants) {
            const fileCb = treeEl.querySelector(`.ctx-checkbox[data-path="${cssEsc(f)}"]`);
            if (fileCb) fileCb.classList.toggle("checked", isOn);
          }
          cb.classList.toggle("checked", isOn);
        }
        updateCount();
      });
    });
  }

  function renderNode(nodes, depth, filter) {
    if (!nodes || !nodes.length) {
      return depth === 0 ? `<p class="page-subtitle" style="margin:0">Carpeta vacía.</p>` : "";
    }
    return nodes.map(n => {
      if (filter && !matchesFilter(n, filter)) return "";
      const isDir = n.type === "dir";
      const inSelection = !isDir && selected.has(n.path);
      const allSelected = isDir && allChildrenSelected(n, selected);
      return `
        <div class="ctx-node ${isDir ? "ctx-node--dir" : "ctx-node--file"}" style="--depth:${depth}">
          <div class="ctx-node__row">
            <span class="ctx-checkbox ${(inSelection || allSelected) ? "checked" : ""}"
                  data-path="${escHtml(n.path)}"
                  data-type="${n.type}"></span>
            ${isDir ? `<span class="ctx-node__toggle">▸</span>` : `<span class="ctx-node__toggle ctx-node__toggle--empty"></span>`}
            <span class="ctx-node__icon">${isDir ? "📁" : fileIcon(n.name)}</span>
            <span class="ctx-node__name">${escHtml(n.name)}</span>
            ${!isDir ? `<span class="ctx-node__size">${fmtSize(n.size)}</span>` : ""}
          </div>
          ${isDir && n.children ? `<div class="ctx-node__children">${renderNode(n.children, depth + 1, filter)}</div>` : ""}
        </div>
      `;
    }).join("");
  }

  overlay.querySelector("#ctx-clear").addEventListener("click", () => {
    selected.clear();
    updateCount();
    treeEl.querySelectorAll(".ctx-checkbox.checked").forEach(cb => cb.classList.remove("checked"));
  });

  overlay.querySelector("#ctx-apply").addEventListener("click", () => {
    setSelection([...selected]);
    onDone?.();
    close();
  });
}

function allChildrenSelected(node, selected) {
  if (node.type === "file") return selected.has(node.path);
  if (!node.children || !node.children.length) return false;
  return node.children.every(c => allChildrenSelected(c, selected));
}

function findFileDescendants(nodes, dirPath) {
  const out = [];
  function walk(ns) {
    for (const n of ns) {
      if (n.type === "file" && n.path.startsWith(dirPath + "/")) out.push(n.path);
      else if (n.type === "file" && n.path === dirPath) out.push(n.path);
      if (n.children) walk(n.children);
    }
  }
  walk(nodes);
  return out;
}

function matchesFilter(node, filter) {
  if (node.name.toLowerCase().includes(filter)) return true;
  if (node.children) {
    return node.children.some(c => matchesFilter(c, filter));
  }
  return false;
}

function fmtSize(bytes) {
  if (!bytes) return "";
  if (bytes < 1024) return `${bytes}B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)}KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)}MB`;
}

function fileIcon(name) {
  const ext = name.split(".").pop().toLowerCase();
  if (["js", "jsx", "ts", "tsx", "mjs"].includes(ext)) return "📄";
  if (["py"].includes(ext)) return "🐍";
  if (["md"].includes(ext)) return "📝";
  if (["json", "yaml", "yml"].includes(ext)) return "⚙";
  if (["css", "scss"].includes(ext)) return "🎨";
  if (["html"].includes(ext)) return "🌐";
  return "·";
}

function escHtml(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
function cssEsc(s) {
  return String(s).replace(/"/g, '\\"');
}
