// AI Cursor — cursor secundario visual premium.
//
// Se muestra con trayectoria real cuando el AI Bridge ejecuta acciones.
// Motion trail durante el viaje, settle al aterrizar, auto-hide tras 2.5s
// de inactividad con fade-out suave. Al despertar de nuevo, reaparece en
// su última posición (no salta a la esquina).
//
// API:
//   wake()                 → muestra en esquina si no visible, o donde estaba
//   moveTo(x, y, opts)     → traslada con trayectoria continua
//   moveToSelector(sel)    → traslada al centro de un elemento
//   click(sel)             → mueve + anima click
//   typing(sel)            → mueve + anima typing
//   hide()                 → oculta explícitamente (fade)
//   setLabel(text)         → texto custom de la pill

const MOVE_DURATION_MS = 780;
const EASING = "cubic-bezier(0.22, 0.61, 0.36, 1)"; // ease-out con settle suave
const AUTO_HIDE_MS = 2500;

class AICursor {
  constructor() {
    const el = document.createElement("div");
    el.className = "ai-cursor";
    el.setAttribute("data-visible", "false");
    el.setAttribute("aria-hidden", "true");
    el.innerHTML = `
      <div class="ai-cursor__dot"></div>
      <div class="ai-cursor__label">
        <span class="ai-cursor__gem">✦</span>
        <span class="ai-cursor__text">Claude</span>
      </div>
    `;
    document.body.appendChild(el);
    this.el = el;
    this.label = el.querySelector(".ai-cursor__text");
    this.currentAnim = null;
    this.hideTimer = null;
    this.firstWake = true;
    this.x = -80;
    this.y = -80;
    this._apply();
  }

  _apply() {
    this.el.style.transform = `translate(${this.x}px, ${this.y}px)`;
  }

  _idlePosition() {
    return {
      x: Math.max(40, window.innerWidth - 180),
      y: Math.max(40, window.innerHeight - 140),
    };
  }

  _cancelHide() {
    if (this.hideTimer) { clearTimeout(this.hideTimer); this.hideTimer = null; }
  }

  _scheduleHide() {
    this._cancelHide();
    this.hideTimer = setTimeout(() => {
      this.el.setAttribute("data-visible", "false");
    }, AUTO_HIDE_MS);
  }

  /** Muestra el cursor. Si es el primer wake, lo coloca en la esquina
   *  de reposo. Si ya estaba activo antes (y se ocultó), aparece en la
   *  última posición conocida. */
  wake() {
    this._cancelHide();
    if (this.firstWake) {
      const p = this._idlePosition();
      this.x = p.x;
      this.y = p.y;
      this._apply();
      this.firstWake = false;
    }
    // Fade in (si estaba oculto) sin cambiar posición
    requestAnimationFrame(() => {
      this.el.setAttribute("data-visible", "true");
    });
    this._scheduleHide();
  }

  moveTo(x, y, { duration = MOVE_DURATION_MS } = {}) {
    this._cancelHide();
    this.wake();
    if (this.currentAnim) {
      try { this.currentAnim.cancel(); } catch {}
    }
    const from = `translate(${this.x}px, ${this.y}px)`;
    const to = `translate(${x}px, ${y}px)`;
    this.x = x;
    this.y = y;
    // Marca "moving" para activar el trail
    this.el.classList.add("ai-cursor--moving");
    this.currentAnim = this.el.animate(
      [{ transform: from }, { transform: to }],
      { duration, easing: EASING, fill: "forwards" }
    );
    const done = this.currentAnim.finished.catch(() => {});
    done.then(() => {
      this._apply();
      this.el.classList.remove("ai-cursor--moving");
      // Settle "bounce" al aterrizar
      this.el.classList.add("ai-cursor--settle");
      setTimeout(() => this.el.classList.remove("ai-cursor--settle"), 280);
      this._scheduleHide();
    });
    return done;
  }

  moveToSelector(selector, opts = {}) {
    const target = typeof selector === "string"
      ? document.querySelector(selector)
      : selector;
    if (!target || !target.getBoundingClientRect) return Promise.resolve(false);
    const r = target.getBoundingClientRect();
    const x = r.left + r.width / 2 - 6;
    const y = r.top + r.height / 2 - 6;
    return this.moveTo(x, y, opts).then(() => true).catch(() => true);
  }

  async click(selector) {
    await this.moveToSelector(selector);
    this.el.classList.add("ai-cursor--clicking");
    setTimeout(() => this.el.classList.remove("ai-cursor--clicking"), 420);
    this._scheduleHide();
  }

  async typing(selector) {
    await this.moveToSelector(selector);
    this.el.classList.add("ai-cursor--typing");
    setTimeout(() => this.el.classList.remove("ai-cursor--typing"), 900);
    this._scheduleHide();
  }

  hide() {
    this._cancelHide();
    this.el.setAttribute("data-visible", "false");
  }

  setLabel(text) {
    if (this.label) this.label.textContent = text || "Claude";
  }
}

export const aiCursor = new AICursor();
