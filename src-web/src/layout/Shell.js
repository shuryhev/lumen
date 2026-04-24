import { StatusBar } from "./StatusBar.js";
import { Dock } from "./Dock.js";
import { AIOrb } from "./AIOrb.js";
import { Notifications } from "./Notifications.js";
import { createItem, applyBounds } from "./Window.js";
import { Logo } from "../ui/Logo.js";
import { getState } from "../core/store.js";
import { on } from "../core/events.js";
import * as wm from "../core/windowManager.js";
import { loadPersisted, savePersisted } from "../core/persistence.js";

export function Shell() {
  const root = document.createElement("div");
  root.className = "desktop";

  const { config } = getState();
  const identity = config.identity || {};

  const persisted = loadPersisted();
  const showImportBanner = !persisted.importBannerDismissed && !persisted.importDone;

  root.innerHTML = `
    <div class="welcome">
      <div class="welcome__row">
        <div class="welcome__gem">${Logo({ size: 40 })}</div>
        <span class="welcome__wordmark">${identity.name || "Lumen"}</span>
      </div>
      <div class="welcome__tagline">${identity.welcome || "Abre un proyecto o habla con Claude"}</div>
      <div class="welcome__hint">⌘K para la paleta de comandos</div>
    </div>
    ${showImportBanner ? `
      <div class="import-banner" id="import-banner" role="note">
        <div class="import-banner__icon">✦</div>
        <div class="import-banner__body">
          <div class="import-banner__title">¿Ya usas Claude Code en otra máquina?</div>
          <div class="import-banner__subtitle">Importa tu entorno con un dictamen honesto de qué conviene mantener, qué tiene riesgo y qué mejorar.</div>
        </div>
        <button class="btn btn--primary" id="import-banner-open">Importar entorno →</button>
        <button class="import-banner__dismiss" id="import-banner-dismiss" aria-label="Descartar">×</button>
      </div>
    ` : ""}
    <div class="workspace" id="workspace">
      <div class="snap-preview" id="snap-preview"></div>
    </div>
  `;

  if (showImportBanner) {
    root.querySelector("#import-banner-open").addEventListener("click", () => {
      wm.open("import");
    });
    root.querySelector("#import-banner-dismiss").addEventListener("click", () => {
      savePersisted({ importBannerDismissed: true });
      root.querySelector("#import-banner")?.remove();
    });
  }

  // Medir la posición de la gema del welcome una vez montado el DOM, para que
  // la gema del boot loading caiga en el MISMO píxel (fusión sin saltos).
  // Medimos X e Y porque el welcome contiene gem + tagline + hint — el centro
  // del contenedor no coincide con el centro de la gema.
  const updateGemAnchor = () => {
    const gemEl = root.querySelector(".welcome__gem .logo-mark");
    if (!gemEl) return;
    const r = gemEl.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) return;
    const offsetX = (r.left + r.width / 2)  - window.innerWidth  / 2;
    const offsetY = (r.top  + r.height / 2) - window.innerHeight / 2;
    document.documentElement.style.setProperty("--welcome-gem-offset-x", `${offsetX}px`);
    document.documentElement.style.setProperty("--welcome-gem-offset-y", `${offsetY}px`);
    // Backwards-compat
    document.documentElement.style.setProperty("--welcome-gem-offset", `${offsetX}px`);
  };
  // Measure on next frame (DOM painted), and again after fonts load (could
  // reflow the wordmark and shift the gem a few px).
  requestAnimationFrame(updateGemAnchor);
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(updateGemAnchor);
  }
  window.addEventListener("resize", updateGemAnchor);

  const workspace = root.querySelector("#workspace");

  // Mount status bar, dock, FAB, notifications once; they self-update via events now.
  root.appendChild(StatusBar());
  root.appendChild(Dock());
  root.appendChild(AIOrb());
  root.appendChild(Notifications());

  const itemEls = new Map();

  const syncItems = () => {
    const items = wm.getItems();
    root.classList.toggle("has-windows", items.length > 0);

    const currentIds = new Set(items.map(i => i.id));
    for (const [id, el] of itemEls) {
      if (!currentIds.has(id)) {
        el.remove();
        itemEls.delete(id);
      }
    }

    for (const item of items) {
      let el = itemEls.get(item.id);
      if (!el) {
        el = createItem(item);
        itemEls.set(item.id, el);
        workspace.appendChild(el);
      } else {
        applyBounds(el, item);
      }
    }
  };

  on("windows:change", syncItems);
  return root;
}
