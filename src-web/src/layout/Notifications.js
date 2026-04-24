import { getAll, dismiss } from "../core/notifications.js";
import { Logo } from "../ui/Logo.js";
import { on } from "../core/events.js";

export function Notifications() {
  const el = document.createElement("div");
  el.className = "notifications";

  const render = () => {
    const list = getAll();
    el.innerHTML = list.map(n => `
      <div class="notif" data-id="${n.id}">
        <div class="notif__logo">${Logo({ size: 18 })}</div>
        <div class="notif__content">
          ${n.title ? `<div class="notif__title">${escape(n.title)}</div>` : ""}
          <div class="notif__body">${escape(n.body || "")}</div>
        </div>
      </div>
    `).join("");
  };

  render();

  el.addEventListener("click", (e) => {
    const card = e.target.closest(".notif");
    if (!card) return;
    dismiss(Number(card.dataset.id));
  });

  on("notifications:change", render);
  return el;
}

function escape(str) {
  return String(str).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
