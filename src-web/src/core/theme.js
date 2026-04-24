import { getState, setState } from "./store.js";

export function toggleTheme() {
  const next = getState().theme === "dark" ? "light" : "dark";
  document.documentElement.setAttribute("data-theme", next);
  setState({ theme: next });
}

export function setTheme(mode) {
  document.documentElement.setAttribute("data-theme", mode);
  setState({ theme: mode });
}
