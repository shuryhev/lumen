export function timeAgo(iso) {
  if (!iso) return "—";
  const diff = Date.now() - new Date(iso).getTime();
  const s = Math.floor(diff / 1000);
  if (s < 60) return "ahora";
  const m = Math.floor(s / 60);
  if (m < 60) return `hace ${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `hace ${h}h`;
  const d = Math.floor(h / 24);
  if (d < 30) return `hace ${d}d`;
  const mo = Math.floor(d / 30);
  return `hace ${mo} mes${mo > 1 ? "es" : ""}`;
}

export function typeLabel(type) {
  const labels = {
    react:   "React",
    next:    "Next.js",
    vue:     "Vue",
    node:    "Node.js",
    python:  "Python",
    rust:    "Rust",
    go:      "Go",
    generic: "Proyecto",
    draft:   "Borrador",
  };
  return labels[type] || "Proyecto";
}

export function typeEmoji(type) {
  const emojis = {
    react: "⚛", next: "▲", vue: "💚",
    node: "⬡", python: "🐍", rust: "⚙",
    go: "◎", generic: "◆", draft: "·",
  };
  return emojis[type] || "◆";
}
