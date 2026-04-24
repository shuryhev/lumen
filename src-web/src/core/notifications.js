import { emit } from "./events.js";

let nextId = 1;
const active = [];

export function notify({ title, body, duration = 5000 }) {
  const n = { id: nextId++, title, body, createdAt: Date.now() };
  active.push(n);
  emit("notifications:change");
  if (duration > 0) setTimeout(() => dismiss(n.id), duration);
  return n;
}

export function dismiss(id) {
  const i = active.findIndex(n => n.id === id);
  if (i >= 0) active.splice(i, 1);
  emit("notifications:change");
}

export function getAll() {
  return active;
}
