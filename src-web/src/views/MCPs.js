import { fetchMcps, toggleMcp } from "../core/api.js";
import { notify } from "../core/notifications.js";

export function MCPs() {
  const el = document.createElement("div");
  el.innerHTML = `
    <h1 class="page-title">MCPs</h1>
    <p class="page-subtitle">Model Context Protocol — capacidades que Claude puede usar. Activa solo lo que necesites.</p>

    <div class="mcp-tabs">
      <button class="btn mcp-tab active" data-tab="installed">Instalados</button>
      <button class="btn mcp-tab" data-tab="discover">Descubrir</button>
    </div>

    <div class="mcp-toolbar" style="margin-top: var(--space-4);">
      <input class="proj-search" id="mcp-search" placeholder="Buscar MCP..." />
      <div class="mcp-filters" id="mcp-filters"></div>
    </div>

    <div id="mcp-list" class="mcp-list"><div class="proj-loading">Cargando MCPs...</div></div>
  `;

  const listEl = el.querySelector("#mcp-list");
  const searchEl = el.querySelector("#mcp-search");
  const filtersEl = el.querySelector("#mcp-filters");

  let all = [];
  let activeTab = "installed";
  let activeCat = "all";

  function renderFilters() {
    const cats = [...new Set(visible().map(m => m.category))];
    filtersEl.innerHTML = `
      <button class="btn mcp-filter ${activeCat === "all" ? "active" : ""}" data-cat="all">Todos</button>
      ${cats.map(c => `<button class="btn mcp-filter ${activeCat === c ? "active" : ""}" data-cat="${c}">${categoryLabel(c)}</button>`).join("")}
    `;
    filtersEl.querySelectorAll(".mcp-filter").forEach(btn => {
      btn.addEventListener("click", () => {
        activeCat = btn.dataset.cat;
        renderFilters();
        render();
      });
    });
  }

  function visible() {
    return activeTab === "installed"
      ? all.filter(m => m.enabled)
      : all.filter(m => !m.enabled);
  }

  function render() {
    const q = searchEl.value.trim().toLowerCase();
    let subset = visible();
    if (activeCat !== "all") subset = subset.filter(m => m.category === activeCat);
    if (q) {
      subset = subset.filter(m =>
        m.name.toLowerCase().includes(q) ||
        m.id.toLowerCase().includes(q) ||
        m.description.toLowerCase().includes(q)
      );
    }

    if (!subset.length) {
      const msg = activeTab === "installed"
        ? "No tienes ningún MCP activo. Ve a Descubrir para añadir."
        : "Ya tienes todos los MCPs del catálogo instalados.";
      listEl.innerHTML = `<p class="page-subtitle" style="margin:0">${q ? `Sin resultados para "${q}".` : msg}</p>`;
      return;
    }
    listEl.innerHTML = subset.map(m => renderMcp(m, activeTab)).join("");
    listEl.querySelectorAll(".mcp-toggle").forEach(btn => {
      btn.addEventListener("click", async () => {
        const id = btn.dataset.id;
        const next = !btn.classList.contains("on");
        btn.classList.toggle("on", next);
        try {
          await toggleMcp(id, next);
          const found = all.find(m => m.id === id);
          if (found) found.enabled = next;
          notify({
            title: found.name,
            body: next ? "Activado" : "Desactivado",
          });
          // Small delay so user sees the toggle animation before re-render
          setTimeout(() => render(), 250);
        } catch (err) {
          btn.classList.toggle("on", !next);
          notify({ title: "Error", body: err.message });
        }
      });
    });
  }

  el.querySelectorAll(".mcp-tab").forEach(btn => {
    btn.addEventListener("click", () => {
      el.querySelectorAll(".mcp-tab").forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      activeTab = btn.dataset.tab;
      activeCat = "all";
      searchEl.placeholder = activeTab === "installed" ? "Buscar entre tus MCPs..." : "Buscar en el catálogo...";
      renderFilters();
      render();
    });
  });
  searchEl.addEventListener("input", render);

  fetchMcps().then(data => {
    all = data.mcps;
    renderFilters();
    render();
  }).catch(err => {
    listEl.innerHTML = `<p class="page-subtitle">Error: ${escHtml(err.message)}</p>`;
  });

  return el;
}

function renderMcp(m, tab) {
  const trustBadge = m.trust === "official"  ? `<span class="mcp-badge mcp-badge--official">✦ Oficial</span>`
                    : m.trust === "verified" ? `<span class="mcp-badge mcp-badge--verified">✓ Verificado</span>`
                    : `<span class="mcp-badge">· Comunidad</span>`;

  const action = tab === "installed"
    ? `<button class="mcp-toggle ${m.enabled ? "on" : ""}" data-id="${escHtml(m.id)}" aria-label="Desactivar"><span class="mcp-toggle__knob"></span></button>`
    : `<button class="btn btn--primary mcp-install" data-id="${escHtml(m.id)}" style="height:28px;font-size:11px;">Instalar +</button>`;

  const used = m.usedBy && m.usedBy.length ? m.usedBy.slice(0, 3).join(", ") : "—";

  return `
    <div class="mcp-card">
      <div class="mcp-card__main">
        <div class="mcp-card__header">
          <span class="mcp-card__name">${escHtml(m.name)}</span>
          ${trustBadge}
          <span class="mcp-card__author">${escHtml(m.author)}</span>
          <span class="mcp-card__category">${escHtml(categoryLabel(m.category))}</span>
          <span class="mcp-card__stars">★ ${fmt(m.stars)}</span>
        </div>
        <div class="mcp-card__desc">${escHtml(m.description)}</div>
        ${tab === "installed" ? `<div class="mcp-card__used">Usado por: ${escHtml(used)}</div>` : ""}
      </div>
      ${tab === "discover"
        ? `<button class="mcp-toggle ${m.enabled ? "on" : ""}" data-id="${escHtml(m.id)}" aria-label="Instalar" style="margin-top: 4px;"><span class="mcp-toggle__knob"></span></button>`
        : action}
    </div>
  `;
}

function categoryLabel(c) {
  const labels = {
    core: "Core",
    accessibility: "Accesibilidad",
    security: "Seguridad",
    data: "Bases de datos",
    integrations: "Integraciones",
    devops: "DevOps",
    cloud: "Cloud",
    knowledge: "Conocimiento",
    utils: "Utilidades",
  };
  return labels[c] || c;
}

function fmt(n) {
  if (n < 1000) return String(n);
  return `${(n / 1000).toFixed(1)}k`;
}

function escHtml(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
