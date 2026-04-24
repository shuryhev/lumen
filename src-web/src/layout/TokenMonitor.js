import { getLimit, getPlan, setPlan, setCustomLimit, PLAN_LIMITS } from "../core/usageStore.js";
import { fetchClaudeUsage } from "../core/api.js";
import { on } from "../core/events.js";
import * as wm from "../core/windowManager.js";

// Persisted between TokenMonitor instances (StatusBar re-renders).
let realUsage = null;

export function TokenMonitor() {
  const el = document.createElement("div");
  el.className = "token-monitor";

  function render() {
    const limit = getLimit();
    const plan = getPlan();
    const real = realUsage ? realUsage.raw : 0;
    const billed = realUsage ? realUsage.billed : 0;
    const pct = real > 0 ? Math.min(100, Math.round((real / limit) * 100)) : 0;
    const state = pct >= 90 ? "danger" : pct >= 75 ? "warn" : "ok";
    el.dataset.state = state;
    const source = realUsage && realUsage.available ? "real" : "session";
    el.dataset.source = source;
    el.innerHTML = `
      <div class="token-monitor__bar" aria-hidden="true">
        <div class="token-monitor__fill" style="width:${pct}%"></div>
      </div>
      <span class="token-monitor__pct">${pct}%</span>
    `;
    const planLabel = PLAN_LIMITS[plan]?.label || plan;
    const realLabel = realUsage && realUsage.available
      ? `Procesados últimas 5h: ${fmt(real)}\nBillables: ${fmt(billed)}\n`
      : "Uso real: no disponible\n";
    el.title = `Plan: ${planLabel} · presupuesto ${fmt(limit)}/5h\n${realLabel}${pct}% consumido · clic para cambiar plan`;
  }

  // Click opens inline plan popover anchored below the monitor
  el.addEventListener("click", (e) => {
    e.stopPropagation();
    openPopover(el);
  });

  on("usage:change", render);
  on("plan:change", render);

  async function refreshReal() {
    try { realUsage = await fetchClaudeUsage("5h"); }
    catch { realUsage = null; }
    if (el.isConnected) render();
  }
  refreshReal();
  const t = setInterval(() => {
    if (!el.isConnected) { clearInterval(t); return; }
    refreshReal();
  }, 30_000);

  render();
  return el;
}

function openPopover(anchor) {
  // Close any existing popover
  document.querySelector(".token-popover")?.remove();

  const current = getPlan();
  const limit = getLimit();
  const real = realUsage ? realUsage.raw : 0;
  const pct = real > 0 ? Math.min(100, Math.round((real / limit) * 100)) : 0;

  const pop = document.createElement("div");
  pop.className = "token-popover";
  pop.innerHTML = `
    <div class="token-popover__header">
      <div class="token-popover__title">Uso de tokens</div>
      <div class="token-popover__meta">${fmt(real)} tokens procesados · ${pct}% del plan actual</div>
    </div>
    <div class="token-popover__label">Selecciona tu plan de Claude</div>
    <div class="token-popover__plans">
      ${Object.entries(PLAN_LIMITS).map(([id, p]) => `
        <button class="token-popover__plan ${id === current ? "active" : ""}" data-plan="${id}">
          <div class="token-popover__plan-label">${p.label}</div>
          <div class="token-popover__plan-limit">${fmt(p.tokens)} / 5h</div>
        </button>
      `).join("")}
    </div>
    <div class="token-popover__hint">Los presupuestos son estimaciones. Para que coincida exactamente con claude.ai, calíbralo:</div>

    <div class="token-popover__calibrate">
      <label class="token-popover__cal-label">¿Qué % ves ahora mismo en claude.ai?</label>
      <div class="token-popover__cal-row">
        <input type="number" class="token-popover__cal-input" id="tp-cal-input" min="1" max="99" step="1" placeholder="ej. 27" />
        <span class="token-popover__cal-suffix">%</span>
        <button class="btn btn--primary" id="tp-cal-btn">Calibrar</button>
      </div>
      <div class="token-popover__cal-hint" id="tp-cal-hint"></div>
    </div>

    <div class="token-popover__footer">
      <button class="btn btn--ghost" id="tp-settings">Ajustes detallados →</button>
    </div>
  `;

  document.body.appendChild(pop);

  // Position anchored to the monitor (below, right-aligned)
  const r = anchor.getBoundingClientRect();
  const popRect = pop.getBoundingClientRect();
  pop.style.top = `${r.bottom + 8}px`;
  pop.style.right = `${window.innerWidth - r.right}px`;

  pop.querySelectorAll(".token-popover__plan").forEach(btn => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const planId = btn.dataset.plan;
      setPlan(planId);
      // Update active state within the popover
      pop.querySelectorAll(".token-popover__plan").forEach(b => b.classList.toggle("active", b === btn));
      // Update meta
      const newLimit = getLimit();
      const newPct = real > 0 ? Math.min(100, Math.round((real / newLimit) * 100)) : 0;
      pop.querySelector(".token-popover__meta").textContent = `${fmt(real)} tokens procesados · ${newPct}% del plan actual`;
    });
  });

  const calInput = pop.querySelector("#tp-cal-input");
  const calBtn = pop.querySelector("#tp-cal-btn");
  const calHint = pop.querySelector("#tp-cal-hint");

  calBtn.addEventListener("click", () => {
    const pctReal = parseFloat(calInput.value);
    if (!pctReal || pctReal <= 0 || pctReal >= 100) {
      calHint.textContent = "Introduce un % entre 1 y 99.";
      calHint.dataset.state = "error";
      return;
    }
    if (!real || real <= 0) {
      calHint.textContent = "Todavía no hay uso real registrado.";
      calHint.dataset.state = "error";
      return;
    }
    // presupuesto real = tokens procesados / (% / 100)
    const computed = Math.round(real / (pctReal / 100));
    setCustomLimit(computed);
    setPlan("custom");

    // Visual update
    pop.querySelectorAll(".token-popover__plan").forEach(b => {
      b.classList.toggle("active", b.dataset.plan === "custom");
    });
    const newPct = Math.round((real / computed) * 100);
    pop.querySelector(".token-popover__meta").textContent = `${fmt(real)} tokens procesados · ${newPct}% del plan actual`;
    calHint.textContent = `Calibrado · presupuesto ${fmt(computed)} / 5h. Lumen coincide con claude.ai.`;
    calHint.dataset.state = "ok";
  });

  calInput.addEventListener("keydown", e => {
    if (e.key === "Enter") { e.preventDefault(); calBtn.click(); }
  });

  pop.querySelector("#tp-settings").addEventListener("click", () => {
    closePopover();
    wm.open("settings");
  });

  // Click outside closes
  function onDocClick(ev) {
    if (!pop.contains(ev.target) && ev.target !== anchor && !anchor.contains(ev.target)) {
      closePopover();
    }
  }
  function onEsc(ev) { if (ev.key === "Escape") closePopover(); }
  function closePopover() {
    pop.remove();
    document.removeEventListener("click", onDocClick, true);
    document.removeEventListener("keydown", onEsc);
  }
  setTimeout(() => {
    document.addEventListener("click", onDocClick, true);
    document.addEventListener("keydown", onEsc);
  }, 0);
}

function fmt(n) {
  if (n < 1000) return String(n);
  if (n < 1_000_000) return `${(n / 1000).toFixed(1)}k`;
  return `${(n / 1_000_000).toFixed(2)}M`;
}
