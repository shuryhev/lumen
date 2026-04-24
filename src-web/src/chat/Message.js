import { Logo } from "../ui/Logo.js";

export function Message({ role, content }) {
  const el = document.createElement("div");
  el.className = `message message--${role}`;
  el.innerHTML = `
    <div class="message__avatar">${role === "user" ? "Tú" : Logo({ size: 12 })}</div>
    <div class="message__body">${escapeHtml(content)}</div>
  `;
  return el;
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}
