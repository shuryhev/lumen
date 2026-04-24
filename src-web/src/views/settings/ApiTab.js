import {
  getUsage, getLimit, totalTokens, resetUsage,
  getPlan, setPlan, getCustomLimit, setCustomLimit,
  PLAN_LIMITS,
} from "../../core/usageStore.js";
import { fetchClaudeUsage } from "../../core/api.js";
import { on } from "../../core/events.js";
import { notify } from "../../core/notifications.js";

export function ApiTab() {
  const el = document.createElement("div");

  el.innerHTML = `
    <div class="section-title">Plan de Claude</div>
    <div class="card">
      <div class="card__desc">Configura tu plan para que la barra de tokens sea coherente con tus límites reales. Anthropic no expone el presupuesto exacto, así que estos valores son estimaciones.</div>
      <div class="plan-grid" id="plan-grid">
        ${Object.entries(PLAN_LIMITS).map(([id, p]) => `
          <button class="plan-card" data-plan="${id}">
            <div class="plan-card__label">${p.label}</div>
            <div class="plan-card__limit">${fmt(p.tokens)} tokens / 5h</div>
          </button>
        `).join("")}
      </div>
      <div class="plan-custom" id="plan-custom" style="display:none; margin-top: 10px;">
        <label class="env-modal__label">Límite personalizado (tokens / 5h)</label>
        <input class="settings-input" id="custom-limit" type="number" min="1000" step="1000" />
      </div>
    </div>

    <div class="section-title" style="margin-top: var(--space-8);">Uso real de Claude Code — últimas 5h</div>
    <div class="card">
      <div class="card__title" id="api-real-total">—</div>
      <div class="card__desc" id="api-real-breakdown">Leyendo ~/.claude/projects/</div>
      <div class="token-bar" style="margin-top: 12px;">
        <div class="token-bar__fill" id="api-real-bar" style="width: 0%"></div>
      </div>
      <div class="token-bar-caption" id="api-real-caption"></div>
      <div class="api-proj-list" id="api-proj-list" style="margin-top: 12px;"></div>
      <div class="card__desc" style="margin-top: 10px; font-size: 10.5px;">
        La sesión Claude Pro/Max se resetea cada 5 horas. Este panel suma el uso real de todas tus sesiones de Claude Code (dentro y fuera de Lumen).
      </div>
    </div>

    <div class="section-title" style="margin-top: var(--space-8);">Uso en el chat de Lumen (esta pestaña)</div>
    <div class="card">
      <div class="card__title" id="api-local-total">—</div>
      <div class="card__desc" id="api-local-breakdown">Sin actividad aún.</div>
      <div class="settings-row">
        <button class="btn" id="api-reset">Reiniciar contador de sesión</button>
      </div>
    </div>

    <div class="section-title" style="margin-top: var(--space-8);">Optimizador de prompts</div>
    <div class="card">
      <div class="card__title">Activo por defecto</div>
      <div class="card__desc">Antes de enviar cada prompt a Claude, Lumen elimina saludos, muletillas y whitespace innecesario. Sin llamadas a API — reglas locales.</div>
    </div>

    <div class="section-title" style="margin-top: var(--space-8);">Política de uso</div>
    <div class="card">
      <div class="card__desc">
        Claude solo se llama cuando pulsas enviar en el chat, lanzas un agente o activas la voz. El resto del sistema (dock, explorador, env manager, MCPs) es 100% local.
      </div>
    </div>
  `;

  // ─── Plan selector ───
  const customBlock = el.querySelector("#plan-custom");
  const customInput = el.querySelector("#custom-limit");
  customInput.value = getCustomLimit();

  function refreshPlanCards() {
    const current = getPlan();
    el.querySelectorAll(".plan-card").forEach(card => {
      card.classList.toggle("active", card.dataset.plan === current);
    });
    customBlock.style.display = current === "custom" ? "block" : "none";
  }
  el.querySelectorAll(".plan-card").forEach(card => {
    card.addEventListener("click", () => {
      setPlan(card.dataset.plan);
      refreshPlanCards();
      renderReal(); // refresh percentage with new limit
      notify({ title: "Plan", body: `Establecido a ${PLAN_LIMITS[card.dataset.plan].label}` });
    });
  });
  customInput.addEventListener("change", () => {
    setCustomLimit(customInput.value);
    renderReal();
  });
  refreshPlanCards();

  // ─── Uso real ───
  const realTotal = el.querySelector("#api-real-total");
  const realBreakdown = el.querySelector("#api-real-breakdown");
  const realBar = el.querySelector("#api-real-bar");
  const realCaption = el.querySelector("#api-real-caption");
  const projList = el.querySelector("#api-proj-list");

  async function renderReal() {
    try {
      const data = await fetchClaudeUsage("5h");
      if (!data.available) {
        realTotal.textContent = "No disponible";
        realBreakdown.textContent = "No se encontró ~/.claude/projects/. ¿Claude Code está instalado?";
        realBar.style.width = "0%";
        realCaption.textContent = "";
        return;
      }
      const t = data.totals;
      const raw = data.raw;
      const billed = data.billed;
      const limit = getLimit();
      const pct = Math.min(100, Math.round((raw / limit) * 100));
      realTotal.textContent = `${fmt(raw)} tokens procesados`;
      realBreakdown.textContent = `input: ${fmt(t.input)} · output: ${fmt(t.output)} · cache read: ${fmt(t.cacheRead)} · cache write: ${fmt(t.cacheWrite)} · ${t.events} turnos · billables: ${fmt(billed)}`;
      realBar.style.width = pct + "%";
      realBar.dataset.state = pct >= 90 ? "danger" : pct >= 75 ? "warn" : "ok";
      realCaption.textContent = `${pct}% del presupuesto ${PLAN_LIMITS[getPlan()]?.label || ""} (${fmt(limit)} / 5h · tokens crudos procesados por el modelo — coincide con el % que ves en claude.ai)`;

      const entries = Object.entries(data.perProject)
        .sort((a, b) => (b.raw || 0) - (a.raw || 0))
        .slice(0, 6);
      projList.innerHTML = entries.length
        ? entries.map(([name, t]) => `
            <div class="api-proj-row">
              <span class="api-proj-name">${escHtml(name)}</span>
              <span class="api-proj-val">${fmt(t.raw || 0)}</span>
            </div>
          `).join("")
        : "";
    } catch (err) {
      realTotal.textContent = "Error";
      realBreakdown.textContent = err.message;
    }
  }

  // ─── Uso local ───
  const localTotal = el.querySelector("#api-local-total");
  const localBreakdown = el.querySelector("#api-local-breakdown");
  function renderLocal() {
    const u = getUsage();
    const total = totalTokens();
    localTotal.textContent = `${fmt(total)} tokens`;
    localBreakdown.textContent = `input: ${fmt(u.input)} · output: ${fmt(u.output)} · cache write: ${fmt(u.cacheWrite)} · cache read: ${fmt(u.cacheRead)} · mensajes: ${u.messages}`;
  }

  el.querySelector("#api-reset").addEventListener("click", () => {
    resetUsage();
    notify({ title: "Tokens", body: "Contador del chat reiniciado" });
  });

  on("usage:change", () => { renderLocal(); renderReal(); });
  renderLocal();
  renderReal();
  const t = setInterval(() => {
    if (!el.isConnected) { clearInterval(t); return; }
    renderReal();
  }, 30_000);

  return el;
}

function fmt(n) {
  if (n < 1000) return String(n);
  if (n < 1_000_000) return `${(n / 1000).toFixed(1)}k`;
  return `${(n / 1_000_000).toFixed(2)}M`;
}
function escHtml(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
