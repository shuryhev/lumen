// Token usage store — session-level aggregation from /api/chat usage events
import { emit } from "./events.js";
import { loadPersisted, savePersisted } from "./persistence.js";

// Presupuesto de tokens CRUDOS (input + output + cache_creation + cache_read)
// por ventana de 5h. Coincide con la fórmula que Anthropic usa para calcular
// el % de la sesión que ves en Claude UI.
// Anthropic no publica números exactos — estos son estimaciones calibradas
// para que el % de Lumen coincida con el que muestra claude.ai.
export const PLAN_LIMITS = {
  free:   { label: "Free",          tokens:   5_000_000 },
  pro:    { label: "Pro",           tokens:  20_000_000 },
  max5:   { label: "Max 5x",        tokens:  75_000_000 },
  max20:  { label: "Max 20x",       tokens: 300_000_000 },
  custom: { label: "Personalizado", tokens:  20_000_000 },
};

const persisted = loadPersisted();

const state = {
  session: persisted.usage || { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, messages: 0 },
  plan: persisted.plan || "pro",
  customLimit: persisted.customLimit || 1_000_000,
};

export function getUsage() { return state.session; }
export function getPlan() { return state.plan; }
export function getCustomLimit() { return state.customLimit; }

export function getLimit() {
  if (state.plan === "custom") return state.customLimit;
  return PLAN_LIMITS[state.plan]?.tokens || PLAN_LIMITS.pro.tokens;
}

export function setPlan(plan) {
  if (!PLAN_LIMITS[plan]) return;
  state.plan = plan;
  savePersisted({ plan });
  emit("plan:change", plan);
  emit("usage:change", state.session);
}

export function setCustomLimit(n) {
  const num = parseInt(n);
  if (!Number.isFinite(num) || num <= 0) return;
  state.customLimit = num;
  savePersisted({ customLimit: num });
  emit("usage:change", state.session);
}

export function addUsage(delta) {
  state.session.input      += delta.input || 0;
  state.session.output     += delta.output || 0;
  state.session.cacheRead  += delta.cacheRead || 0;
  state.session.cacheWrite += delta.cacheWrite || 0;
  state.session.messages   += 1;
  savePersisted({ usage: state.session });
  emit("usage:change", state.session);
}

export function resetUsage() {
  state.session = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, messages: 0 };
  savePersisted({ usage: state.session });
  emit("usage:change", state.session);
}

export function totalTokens() {
  const s = state.session;
  return s.input + s.output + s.cacheWrite;
}
