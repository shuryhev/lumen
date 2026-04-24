import { GeneralTab } from "./settings/General.js";
import { ApiTab } from "./settings/ApiTab.js";
import { SecurityTab } from "./settings/Security.js";
import { SystemTab } from "./settings/System.js";
import { MCPs } from "./MCPs.js";
import { Agents } from "./Agents.js";
import { Import } from "./Import.js";

const TABS = [
  { id: "general",  label: "General",   render: GeneralTab },
  { id: "import",   label: "Importar",  render: Import },
  { id: "mcps",     label: "MCPs",      render: MCPs },
  { id: "api",      label: "API",       render: ApiTab },
  { id: "agents",   label: "Agentes",   render: Agents },
  { id: "security", label: "Seguridad", render: SecurityTab },
  { id: "system",   label: "Sistema",   render: SystemTab },
];

export function Settings() {
  const el = document.createElement("div");
  el.className = "settings-view";
  el.innerHTML = `
    <div class="settings-shell">
      <aside class="settings-sidebar">
        <h1 class="page-title" style="margin-bottom: var(--space-6); font-size: var(--font-size-xl);">Ajustes</h1>
        <nav class="settings-nav" id="settings-nav">
          ${TABS.map((t, i) => `
            <button class="settings-nav__item ${i === 0 ? "active" : ""}" data-tab="${t.id}">${t.label}</button>
          `).join("")}
        </nav>
      </aside>
      <div class="settings-panel" id="settings-panel"></div>
    </div>
  `;

  const panel = el.querySelector("#settings-panel");

  function mount(tabId) {
    panel.innerHTML = "";
    const tab = TABS.find(t => t.id === tabId) || TABS[0];
    panel.appendChild(tab.render());
  }

  el.querySelector("#settings-nav").addEventListener("click", (e) => {
    const btn = e.target.closest(".settings-nav__item");
    if (!btn) return;
    el.querySelectorAll(".settings-nav__item").forEach(b => b.classList.remove("active"));
    btn.classList.add("active");
    mount(btn.dataset.tab);
  });

  mount(TABS[0].id);
  return el;
}
