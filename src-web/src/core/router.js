import { getState, setState } from "./store.js";
import { emit } from "./events.js";

const views = new Map();

export function registerView(name, renderFn) {
  views.set(name, renderFn);
}

export function navigate(name) {
  if (!views.has(name)) {
    console.warn(`Vista desconocida: ${name}`);
    return;
  }
  setState({ currentView: name });
  emit("route:change", name);
}

export function renderCurrent(container) {
  const { currentView } = getState();
  const render = views.get(currentView);
  container.innerHTML = "";
  if (render) container.appendChild(render());
}
