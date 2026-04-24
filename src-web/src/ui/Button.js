import { Icon } from "./Icon.js";

export function Button({ label, icon, variant = "default", onClick, iconOnly = false }) {
  const btn = document.createElement("button");
  const classes = ["btn"];
  if (variant !== "default") classes.push(`btn--${variant}`);
  if (iconOnly) classes.push("btn--icon");
  btn.className = classes.join(" ");
  btn.innerHTML = `${icon ? Icon(icon) : ""}${iconOnly ? "" : `<span>${label || ""}</span>`}`;
  if (onClick) btn.addEventListener("click", onClick);
  return btn;
}
