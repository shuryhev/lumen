import { Icon } from "../ui/Icon.js";
import { Logo } from "../ui/Logo.js";
import { notify } from "../core/notifications.js";
import * as wm from "../core/windowManager.js";
import { voiceRecordStart, voiceRecordStop, voiceChatLocal } from "../core/api.js";

// Estado global del orb: "idle" | "recording" | "transcribing" | "thinking" | "speaking"
let state = "idle";

export function AIOrb() {
  const el = document.createElement("div");
  el.className = "ai-button-wrap";

  el.innerHTML = `
    <div class="orb-drawer" id="orb-drawer">
      <div class="orb-drawer__item" data-action="chat">
        ${Icon("chat")}
        <span>Chat</span>
      </div>
      <div class="orb-drawer__item" data-action="voice-toggle">
        ${Icon("voice")}
        <span>Hablar</span>
      </div>
    </div>
    <button class="ai-button" id="ai-orb" aria-label="Claude">
      <span class="ai-button__ring-1"></span>
      <span class="ai-button__ring-2"></span>
      <span class="ai-button__glyph">${Logo({ size: 16 })}</span>
    </button>
    <div class="voice-bubble" id="voice-bubble"></div>
  `;

  const orb = el.querySelector("#ai-orb");
  const drawer = el.querySelector("#orb-drawer");
  const bubble = el.querySelector("#voice-bubble");

  // ─── Hold-to-talk sobre el orb directamente ────
  let holdTimer = null;
  let didHold = false;

  const startHold = (e) => {
    // Con click normal: abre drawer. Con hold: graba. Detectamos hold a los 250ms.
    didHold = false;
    holdTimer = setTimeout(async () => {
      didHold = true;
      await beginRecording(orb, bubble);
    }, 250);
  };

  const endHold = async () => {
    if (holdTimer) { clearTimeout(holdTimer); holdTimer = null; }
    if (didHold) {
      didHold = false;
      await endRecording(orb, bubble);
    }
  };

  orb.addEventListener("mousedown", startHold);
  orb.addEventListener("touchstart", startHold, { passive: true });
  orb.addEventListener("mouseup", endHold);
  orb.addEventListener("mouseleave", endHold);
  orb.addEventListener("touchend", endHold);

  orb.addEventListener("click", (e) => {
    e.stopPropagation();
    // El click normal (sin hold) abre el drawer
    if (didHold || state !== "idle") return;
    drawer.classList.toggle("open");
  });

  drawer.addEventListener("click", (e) => {
    const item = e.target.closest(".orb-drawer__item");
    if (!item) return;
    const action = item.dataset.action;
    drawer.classList.remove("open");
    if (action === "chat") wm.open("chat");
    else if (action === "voice-toggle") {
      // Toggle manual desde el drawer (para quien no quiere hold)
      if (state === "recording") endRecording(orb, bubble);
      else beginRecording(orb, bubble);
    }
  });

  document.addEventListener("click", (e) => {
    if (!el.contains(e.target)) drawer.classList.remove("open");
  });

  return el;
}

// ─── Grabación ─────────────────────────

async function beginRecording(orb, bubble) {
  if (state !== "idle") return;
  state = "recording";
  orb.classList.add("listening");
  showBubble(bubble, "Escuchando…");
  try {
    await voiceRecordStart();
  } catch (err) {
    state = "idle";
    orb.classList.remove("listening");
    hideBubble(bubble);
    notify({ title: "Voz", body: err.message || String(err) });
  }
}

async function endRecording(orb, bubble) {
  if (state !== "recording") return;
  state = "transcribing";
  orb.classList.remove("listening");
  orb.classList.add("thinking");
  showBubble(bubble, "Transcribiendo…");
  let transcript = "";
  try {
    const r = await voiceRecordStop("es");
    transcript = (r.text || "").trim();
    if (!transcript) {
      hideBubble(bubble);
      orb.classList.remove("thinking");
      state = "idle";
      return;
    }
    showBubble(bubble, `“${transcript}”`);
  } catch (err) {
    state = "idle";
    orb.classList.remove("thinking");
    hideBubble(bubble);
    notify({ title: "Voz", body: err.message || String(err) });
    return;
  }

  // Ahora el LLM local responde en tiempo real (sin gastar tokens)
  state = "thinking";
  let response = "";
  try {
    orb.classList.remove("thinking");
    orb.classList.add("speaking");
    showBubble(bubble, `“${transcript}”\n\n…`);
    for await (const ev of voiceChatLocal(transcript)) {
      if (ev.event === "delta") {
        response += ev.text;
        showBubble(bubble, `“${transcript}”\n\n${response}`);
      } else if (ev.event === "error") {
        response = `⚠ ${ev.message}`;
        showBubble(bubble, `“${transcript}”\n\n${response}`);
      }
    }
  } catch (err) {
    showBubble(bubble, `⚠ ${err.message || String(err)}`);
  }

  orb.classList.remove("speaking");
  state = "idle";
  // Deja la burbuja unos segundos antes de desaparecer
  setTimeout(() => hideBubble(bubble), 6000);
}

// ─── UI helpers ────────────────────────

function showBubble(bubble, text) {
  bubble.textContent = text;
  bubble.classList.add("visible");
}

function hideBubble(bubble) {
  bubble.classList.remove("visible");
  setTimeout(() => { bubble.textContent = ""; }, 350);
}
