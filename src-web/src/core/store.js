import { emit } from "./events.js";
import { loadPersisted, savePersisted } from "./persistence.js";

const persisted = loadPersisted();

const state = {
  theme: persisted.theme || "dark",
  currentView: "dashboard",
  projects: [],
  activeProject: persisted.activeProject || null,
  profile: persisted.profile || null,
  messages: Array.isArray(persisted.messages) ? persisted.messages : [],
  sessionId: persisted.sessionId || null,
  config: {
    theme: null,
    layout: null,
    features: null,
    identity: null,
  },
};

export function getState() {
  return state;
}

export function setState(patch) {
  Object.assign(state, patch);
  const persistKeys = ["theme", "messages", "sessionId", "activeProject", "profile"];
  const persistPatch = {};
  for (const k of persistKeys) if (k in patch) persistPatch[k] = patch[k];
  if (Object.keys(persistPatch).length) savePersisted(persistPatch);
  emit("state:change", state);
}

export function setActiveProject(project) {
  state.activeProject = project;
  savePersisted({ activeProject: project });
  emit("state:change", state);
  emit("project:change", project);
}

export function addMessage(message) {
  state.messages.push(message);
  savePersisted({ messages: state.messages });
  emit("chat:message", message);
}

export function updateLastMessage(patch) {
  const last = state.messages[state.messages.length - 1];
  if (!last) return;
  Object.assign(last, patch);
  savePersisted({ messages: state.messages });
  emit("chat:update", last);
}

export function clearMessages() {
  state.messages = [];
  state.sessionId = null;
  savePersisted({ messages: [], sessionId: null });
  emit("chat:clear");
}

export function setSessionId(id) {
  if (!id || id === state.sessionId) return;
  state.sessionId = id;
  savePersisted({ sessionId: id });
}
