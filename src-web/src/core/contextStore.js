// Store for the chat context — files selected by the user to feed Claude
import { emit } from "./events.js";
import { loadPersisted, savePersisted } from "./persistence.js";

const persisted = loadPersisted();

const state = {
  selectedFiles: Array.isArray(persisted.selectedFiles) ? persisted.selectedFiles : [],
  // key: absolute path of file; value is presence
};

export function getSelected() {
  return [...state.selectedFiles];
}

export function isSelected(filePath) {
  return state.selectedFiles.includes(filePath);
}

export function addFiles(paths) {
  const set = new Set(state.selectedFiles);
  for (const p of paths) set.add(p);
  state.selectedFiles = [...set];
  savePersisted({ selectedFiles: state.selectedFiles });
  emit("context:change", state.selectedFiles);
}

export function removeFile(filePath) {
  state.selectedFiles = state.selectedFiles.filter(p => p !== filePath);
  savePersisted({ selectedFiles: state.selectedFiles });
  emit("context:change", state.selectedFiles);
}

export function setSelection(paths) {
  state.selectedFiles = [...new Set(paths)];
  savePersisted({ selectedFiles: state.selectedFiles });
  emit("context:change", state.selectedFiles);
}

export function clearSelection() {
  state.selectedFiles = [];
  savePersisted({ selectedFiles: [] });
  emit("context:change", state.selectedFiles);
}
