import { savePersisted, loadPersisted } from "../core/persistence.js";
import { emit } from "../core/events.js";

const PROFILES = [
  { id: "developer", icon: "🖥", name: "Desarrollador", desc: "Proyectos técnicos, APIs y automatización" },
  { id: "student",   icon: "📚", name: "Estudiante",    desc: "Aprender haciendo y proyectos propios" },
  { id: "startup",   icon: "⚡", name: "Startup",       desc: "MVPs rápidos y validación de ideas" },
  { id: "explorer",  icon: "🔭", name: "Explorador",    desc: "Sin perfil. Entorno limpio, tú decides" },
];

const PROFILE_LABELS = {
  developer: "Desarrollador",
  student:   "Estudiante",
  startup:   "Startup",
  explorer:  "Explorador",
};

function gemSVG(w, h) {
  return `<svg class="boot-gem" width="${w}" height="${h}" viewBox="0 0 80 96" fill="none" aria-hidden="true">
    <path d="M40 90 L74 68 L40 56 L6 68 Z" fill="currentColor"/>
    <path d="M6 68 L40 56 L74 68 L40 6 Z" fill="currentColor" opacity="0.38"/>
  </svg>`;
}

export function BootScreen({ onComplete }) {
  const persisted = loadPersisted();

  // If already onboarded and not forced, skip immediately
  if (persisted.onboarded && !location.search.includes("boot")) {
    onComplete({ profile: persisted.profile || "developer", skipAnimation: true });
    return null;
  }

  const el = document.createElement("div");
  el.className = "boot-screen";
  el.setAttribute("data-state", "boot");

  el.innerHTML = `
    <div class="boot-content">
      <div class="boot-gem-host" id="boot-gem-host">
        ${gemSVG(56, 68)}
      </div>

      <!-- Wordmark grande durante boot -->
      <div class="boot-wordmark boot-wordmark--boot" id="boot-wm-big">Lumen</div>

      <!-- Wordmark pequeño en login/profile/loading -->
      <div class="boot-wordmark boot-wordmark--sub" id="boot-wm-sub">Lumen</div>

      <!-- Login card -->
      <div class="boot-card boot-login" id="boot-login">
        <div class="boot-login__title">Conecta tu cuenta Claude</div>
        <div class="boot-login__sub">Usa tu sesión local de Claude Code</div>
        <div class="boot-auth-status checking" id="boot-auth-status">
          <span class="tick">✓</span>
          <span id="boot-auth-text">Comprobando cuenta...</span>
        </div>

        <!-- Estado: Claude Code no instalado (onboarding de cero) -->
        <div class="boot-install" id="boot-install" style="display:none">
          <div class="boot-install__steps">
            <div class="boot-install__step">
              <span class="boot-install__num">1</span>
              <div>
                <div class="boot-install__title">Crea tu cuenta Claude</div>
                <div class="boot-install__desc">Si ya tienes cuenta, salta al paso 2.</div>
                <a class="boot-install__link" href="https://claude.ai/" target="_blank" rel="noopener">claude.ai →</a>
              </div>
            </div>
            <div class="boot-install__step">
              <span class="boot-install__num">2</span>
              <div>
                <div class="boot-install__title">Instala Claude Code en tu máquina</div>
                <div class="boot-install__desc">El CLI oficial que Lumen usa por detrás.</div>
                <a class="boot-install__link" href="https://claude.com/claude-code" target="_blank" rel="noopener">claude.com/claude-code →</a>
                <code class="boot-install__cmd">curl -fsSL https://claude.com/install.sh | sh</code>
              </div>
            </div>
            <div class="boot-install__step">
              <span class="boot-install__num">3</span>
              <div>
                <div class="boot-install__title">Inicia sesión en la terminal</div>
                <div class="boot-install__desc">Ejecuta <code>claude</code> una vez y sigue el login del navegador.</div>
              </div>
            </div>
          </div>
        </div>

        <button class="boot-btn" id="boot-login-btn" disabled>Comprobando...</button>
      </div>

      <!-- Profile cards -->
      <div class="boot-card boot-profiles" id="boot-profiles">
        <div class="boot-profiles__title">¿Cómo vas a usar Lumen?</div>
        <div class="boot-profiles__sub">Esto da contexto a Claude desde el primer momento.</div>
        <div class="boot-profile-grid">
          ${PROFILES.map(p => `
            <div class="boot-profile-card" data-profile="${p.id}">
              <div class="boot-profile-card__icon">${p.icon}</div>
              <div class="boot-profile-card__name">${p.name}</div>
              <div class="boot-profile-card__desc">${p.desc}</div>
            </div>
          `).join("")}
        </div>
        <button class="boot-btn" id="boot-profile-btn" disabled>Continuar</button>
      </div>

      <!-- MCP Discovery -->
      <div class="boot-card boot-mcps" id="boot-mcps">
        <div class="boot-profiles__title">Capacidades recomendadas</div>
        <div class="boot-profiles__sub">MCPs que activaremos según tu perfil. Puedes cambiar esto luego.</div>
        <div class="boot-mcps-grid" id="boot-mcps-grid">
          <div class="boot-mcps__loading">Cargando recomendaciones…</div>
        </div>
        <div class="boot-mcps__footer">
          <button class="boot-btn boot-btn--ghost" id="boot-mcps-skip">Saltar</button>
          <button class="boot-btn" id="boot-mcps-btn">Continuar</button>
        </div>
      </div>

      <!-- Loading text -->
      <div class="boot-loading-text" id="boot-loading-text" style="display:none">
        <div class="boot-loading-text__sub" id="boot-loading-sub">Preparando entorno</div>
      </div>
    </div>
  `;

  const gem       = el.querySelector(".boot-gem");
  const wmBig     = el.querySelector("#boot-wm-big");
  const loginCard = el.querySelector("#boot-login");
  const profileCard = el.querySelector("#boot-profiles");
  const mcpsCard    = el.querySelector("#boot-mcps");
  const mcpsGrid    = el.querySelector("#boot-mcps-grid");
  const mcpsBtn     = el.querySelector("#boot-mcps-btn");
  const mcpsSkip    = el.querySelector("#boot-mcps-skip");
  const loadingText = el.querySelector("#boot-loading-text");
  const authStatus  = el.querySelector("#boot-auth-status");
  const authText    = el.querySelector("#boot-auth-text");
  const installBox  = el.querySelector("#boot-install");
  const loginBtn    = el.querySelector("#boot-login-btn");
  const profileBtn  = el.querySelector("#boot-profile-btn");
  const loadingSub  = el.querySelector("#boot-loading-sub");

  let selectedProfile = null;
  let mcpRecommendations = [];        // del backend
  const mcpSelection = new Set();      // ids que el usuario mantiene activos

  function setState(s) {
    el.setAttribute("data-state", s);
  }

  function showCard(card) {
    [loginCard, profileCard, mcpsCard, loadingText].forEach(c => c.classList.remove("boot-card--active"));
    if (card) card.classList.add("boot-card--active");
  }

  // ─── Boot phase ───
  setTimeout(() => {
    gem.classList.add("gem-appear");
  }, 50);

  // The wordmark fade is handled via CSS (transition: opacity 0.6s ease 0.8s)
  setTimeout(() => { wmBig.style.opacity = "1"; }, 850);

  // Transition to login after 1.6s
  setTimeout(() => {
    setState("login");
    showCard(loginCard);
    // Hide the big wordmark since the sub wordmark takes over
    wmBig.style.transition = "opacity 0.3s ease";
    wmBig.style.opacity = "0";
    wmBig.style.height = "0";
    wmBig.style.overflow = "hidden";
    wmBig.style.marginTop = "0";
    checkAuth();
  }, 1600);

  // ─── Auth detection ───
  async function checkAuth() {
    try {
      const r = await fetch("/api/auth");
      const data = await r.json();

      const btn = el.querySelector("#boot-login-btn");
      if (data.authenticated) {
        authStatus.classList.remove("checking", "not-installed");
        authStatus.classList.add("detected");
        installBox.style.display = "none";
        authText.textContent = data.user
          ? `Cuenta detectada · ${data.user}`
          : "Claude Code detectado";
        btn.textContent = "Continuar →";
        btn.disabled = false;
        btn.dataset.action = "continue";
        setTimeout(() => transitionToProfile(), 1200);
      } else {
        authStatus.classList.remove("checking", "detected");
        authStatus.classList.add("not-installed");
        authText.textContent = "Claude Code no está instalado en este sistema";
        installBox.style.display = "block";
        btn.textContent = "Comprobar de nuevo ↻";
        btn.disabled = false;
        btn.dataset.action = "recheck";
      }
    } catch {
      authStatus.classList.remove("checking");
      authText.textContent = "No se pudo verificar la cuenta";
      loginBtn.textContent = "Continuar igualmente →";
      loginBtn.disabled = false;
    }
  }

  loginBtn.addEventListener("click", () => {
    if (loginBtn.disabled) return;
    if (loginBtn.dataset.action === "recheck") {
      loginBtn.disabled = true;
      loginBtn.textContent = "Comprobando...";
      authStatus.classList.add("checking");
      authStatus.classList.remove("not-installed");
      authText.textContent = "Comprobando cuenta...";
      installBox.style.display = "none";
      checkAuth();
    } else {
      transitionToProfile();
    }
  });

  // ─── Profile phase ───
  function transitionToProfile() {
    setState("profile");
    showCard(profileCard);
  }

  el.querySelectorAll(".boot-profile-card").forEach(card => {
    card.addEventListener("click", () => {
      el.querySelectorAll(".boot-profile-card").forEach(c => c.classList.remove("selected"));
      card.classList.add("selected");
      selectedProfile = card.dataset.profile;
      profileBtn.disabled = false;
      profileBtn.textContent = `Continuar como ${PROFILE_LABELS[selectedProfile]} →`;
    });
  });

  profileBtn.addEventListener("click", () => {
    if (!profileBtn.disabled && selectedProfile) transitionToMcps();
  });

  // ─── MCP Discovery phase ───
  async function transitionToMcps() {
    setState("mcps");
    showCard(mcpsCard);
    try {
      const { fetchRecommendedMcps, toggleMcp } = await import("../core/api.js");
      mcpRecommendations = await fetchRecommendedMcps(selectedProfile);
      // Pre-marcamos TODOS — el usuario desmarca los que no quiera
      mcpRecommendations.forEach(m => mcpSelection.add(m.id));
      renderMcpGrid();
    } catch (err) {
      mcpsGrid.innerHTML = `<div class="boot-mcps__error">No se pudieron cargar: ${err.message}</div>`;
    }
  }

  function renderMcpGrid() {
    mcpsGrid.innerHTML = mcpRecommendations.map(m => `
      <div class="boot-mcp-card ${mcpSelection.has(m.id) ? "selected" : ""}" data-id="${m.id}">
        <div class="boot-mcp-card__head">
          <div class="boot-mcp-card__name">${escHtml(m.name)}</div>
          <div class="boot-mcp-card__trust boot-mcp-card__trust--${m.trust}">${m.trust}</div>
        </div>
        <div class="boot-mcp-card__desc">${escHtml(m.description)}</div>
        <div class="boot-mcp-card__check">✓</div>
      </div>
    `).join("");
    mcpsGrid.querySelectorAll(".boot-mcp-card").forEach(card => {
      card.addEventListener("click", () => {
        const id = card.dataset.id;
        if (mcpSelection.has(id)) { mcpSelection.delete(id); card.classList.remove("selected"); }
        else { mcpSelection.add(id); card.classList.add("selected"); }
        mcpsBtn.textContent = mcpSelection.size
          ? `Instalar ${mcpSelection.size} y continuar →`
          : "Continuar sin MCPs →";
      });
    });
    mcpsBtn.textContent = mcpSelection.size
      ? `Instalar ${mcpSelection.size} y continuar →`
      : "Continuar sin MCPs →";
  }

  async function applyMcpsAndContinue() {
    // Aplica en paralelo los toggles y pasa a loading sin esperar respuesta
    const { toggleMcp } = await import("../core/api.js");
    mcpRecommendations.forEach(m => {
      const shouldEnable = mcpSelection.has(m.id);
      if (shouldEnable !== m.enabled) {
        toggleMcp(m.id, shouldEnable).catch(() => {});
      }
    });
    transitionToLoading();
  }

  mcpsBtn.addEventListener("click", applyMcpsAndContinue);
  mcpsSkip.addEventListener("click", () => {
    mcpSelection.clear();
    transitionToLoading();
  });

  function escHtml(s) {
    return String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  // ─── Loading phase ───
  function transitionToLoading() {
    setState("loading");
    showCard(null); // hide cards

    // Show loading text
    loadingSub.textContent = `Preparando entorno · ${PROFILE_LABELS[selectedProfile]}`;

    // Flicker animation on gem
    gem.classList.remove("gem-appear");
    void gem.offsetWidth; // force reflow
    gem.classList.add("gem-flicker");

    // (efectos de cono/pool eliminados — solo la gema parpadea)

    loadingText.style.display = "block";
    // Small delay so display:block renders before opacity transition
    setTimeout(() => loadingText.classList.add("visible"), 20);

    // After flicker: persist and complete
    setTimeout(() => {
      savePersisted({ profile: selectedProfile, onboarded: true });
      emit("boot:profile", selectedProfile);
      completeBootSequence();
    }, 3200);
  }

  // ─── Desktop transition ───
  function completeBootSequence() {
    // Brief stable moment, then fade out
    setTimeout(() => {
      el.classList.add("boot-exit");
      setTimeout(() => {
        el.remove();
        onComplete({ profile: selectedProfile });
      }, 850);
    }, 400);
  }

  return el;
}
