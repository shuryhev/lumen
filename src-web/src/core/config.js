import { setState, getState } from "./store.js";

const files = ["theme", "layout", "features", "identity"];

export async function loadConfig() {
  const config = {};
  for (const name of files) {
    try {
      const res = await fetch(`lumen-config/${name}.json`);
      config[name] = await res.json();
    } catch (err) {
      console.warn(`No se pudo cargar ${name}.json`, err);
      config[name] = {};
    }
  }
  setState({ config });
  return config;
}

export function applyLayoutVars() {
  const { config } = getState();
  const root = document.documentElement;
  const l = config.layout || {};
  if (l.sidebar?.width) root.style.setProperty("--sidebar-w", `${l.sidebar.width}px`);
  if (l.topbar?.height) root.style.setProperty("--topbar-h", `${l.topbar.height}px`);
  if (l.chatPanel?.width) root.style.setProperty("--chat-w", `${l.chatPanel.width}px`);
}

export function applyThemeVars() {
  const { config } = getState();
  const t = config.theme || {};
  const root = document.documentElement;
  if (t.accent) root.style.setProperty("--accent", t.accent);
  if (t.font?.family) root.style.setProperty("--font-sans", t.font.family);
  if (t.font?.size) root.style.setProperty("--font-size-base", t.font.size);
  if (t.radius) {
    for (const [k, v] of Object.entries(t.radius)) {
      root.style.setProperty(`--radius-${k}`, v);
    }
  }
  if (t.mode) {
    root.setAttribute("data-theme", t.mode);
    setState({ theme: t.mode });
  }
}
