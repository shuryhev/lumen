import { getState, clearMessages } from "../../core/store.js";
import { fetchConfig, setWallpaper } from "../../core/api.js";
import { notify } from "../../core/notifications.js";
import { resetUsage } from "../../core/usageStore.js";

export function GeneralTab() {
  const { config } = getState();
  const identity = config.identity || {};

  const el = document.createElement("div");
  el.innerHTML = `
    <div class="section-title">Motor de IA</div>
    <div class="card">
      <div class="card__title">Claude Code</div>
      <div class="card__desc">Lumen usa tu instalación local de Claude Code. Se apoya en tu sesión — no necesita API key.</div>
      <div id="claude-status" class="settings-status">Comprobando…</div>
      <div id="claude-help" class="card__desc" style="margin-top: var(--space-3); display: none;">
        No se encuentra <code>claude</code> en el sistema. Instálalo desde <a href="https://claude.com/claude-code" target="_blank">claude.com/claude-code</a> y reinicia Lumen.
      </div>
    </div>

    <div class="section-title" style="margin-top: var(--space-8);">Apariencia</div>
    <div class="card">
      <div class="card__title">Fondo de escritorio</div>
      <div class="card__desc">Cambia el wallpaper del sistema. Se aplica al escritorio GNOME completo.</div>
      <div class="settings-row">
        <button class="btn" id="wallpaper-choose">Elegir imagen…</button>
      </div>
    </div>

    <div class="section-title" style="margin-top: var(--space-8);">Conversación</div>
    <div class="card">
      <div class="card__title">Historial del chat</div>
      <div class="card__desc">Los mensajes se guardan en tu navegador.</div>
      <div class="settings-row">
        <button class="btn" id="clear-chat">Borrar historial</button>
        <button class="btn" id="reset-usage">Reiniciar contador de tokens</button>
      </div>
    </div>

    <div class="section-title" style="margin-top: var(--space-8);">Acerca de</div>
    <div class="card">
      <div class="card__title">${identity.name || "Lumen"} · v${identity.version || "0.1.0"}</div>
      <div class="card__desc">${identity.tagline || "Sistema operativo para construir con IA."}</div>
    </div>
  `;

  const status = el.querySelector("#claude-status");
  const help = el.querySelector("#claude-help");

  fetchConfig().then(cfg => {
    if (cfg.claude && cfg.claude.available) {
      status.textContent = `Conectado · Claude Code ${cfg.claude.version}`;
      status.dataset.state = "ok";
      help.style.display = "none";
    } else {
      status.textContent = "Claude Code no disponible";
      status.dataset.state = "error";
      help.style.display = "";
    }
  }).catch(err => {
    status.textContent = `No se pudo contactar al servidor: ${err.message}`;
    status.dataset.state = "error";
  });

  el.querySelector("#wallpaper-choose").addEventListener("click", async () => {
    try {
      const invoke = window.__TAURI__?.core?.invoke;
      if (!invoke) throw new Error("Diálogo nativo no disponible");
      // Invocación directa al plugin tauri-plugin-dialog sin necesidad de bundler
      const selected = await invoke("plugin:dialog|open", {
        options: {
          multiple: false,
          directory: false,
          filters: [{ name: "Imágenes", extensions: ["jpg", "jpeg", "png", "webp", "heic"] }],
        }
      });
      if (!selected) return;
      const path = Array.isArray(selected) ? selected[0] : selected;
      await setWallpaper(path);
      notify({ title: "Fondo actualizado", body: path.split("/").pop() });
    } catch (err) {
      notify({ title: "Error cambiando fondo", body: err.message || String(err) });
    }
  });

  el.querySelector("#clear-chat").addEventListener("click", () => {
    clearMessages();
    notify({ title: "Lumen", body: "Historial borrado." });
  });

  el.querySelector("#reset-usage").addEventListener("click", () => {
    resetUsage();
    notify({ title: "Tokens", body: "Contador reiniciado" });
  });

  return el;
}
