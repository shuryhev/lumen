import { Message } from "./Message.js";
import { Button } from "../ui/Button.js";
import { Icon } from "../ui/Icon.js";
import { getState, addMessage, updateLastMessage, setSessionId } from "../core/store.js";
import { on } from "../core/events.js";
import { streamChat } from "../core/api.js";
import { getSelected, removeFile } from "../core/contextStore.js";
import { openContextSelector } from "./ContextSelector.js";
import { addUsage } from "../core/usageStore.js";
import { captureScreenArea } from "../layout/ScreenshotSelector.js";
import { createBackup } from "../core/api.js";
import { notify } from "../core/notifications.js";
import path from "../core/pathLite.js";

export function ChatView() {
  const el = document.createElement("section");
  el.className = "chat";

  el.innerHTML = `
    <div class="chat__context" id="chat-context"></div>
    <div class="chat__messages" id="chat-messages"></div>
    <div class="chat__input-wrap">
      <textarea class="chat__input" id="chat-input" placeholder="Describe tu idea..." rows="1"></textarea>
      <div class="chat__toolbar">
        <div class="chat__tools">
          <button class="chat-tool" id="chat-ctx-btn" title="Añadir archivos al contexto">${Icon("plus")}<span>Contexto</span></button>
          <button class="chat-tool" id="chat-shot-btn" title="Adjuntar captura de pantalla">${Icon("sparkles")}<span>Captura</span></button>
          <button class="chat-tool" id="chat-snap-btn" title="Crear snapshot del proyecto antes de cambios"><span style="font-size:12px">📸</span><span>Snapshot</span></button>
          <div class="chat-hint" id="chat-hint">Lumen optimiza tu prompt antes de enviarlo</div>
        </div>
        <div id="chat-send"></div>
      </div>
    </div>
  `;

  const messagesEl = el.querySelector("#chat-messages");
  const input = el.querySelector("#chat-input");
  const chipsEl = el.querySelector("#chat-context");
  let attachedImage = null; // { dataUrl, mime }

  renderChips();
  on("context:change", () => { if (el.isConnected) renderChips(); });

  for (const m of getState().messages) {
    messagesEl.appendChild(Message(m));
  }

  let busy = false;
  let abortController = null;

  const scrollBottom = () => { messagesEl.scrollTop = messagesEl.scrollHeight; };

  function renderChips() {
    const { activeProject } = getState();
    const files = getSelected();

    if (!activeProject && files.length === 0 && !attachedImage) {
      chipsEl.innerHTML = "";
      chipsEl.style.display = "none";
      return;
    }
    chipsEl.style.display = "";

    const items = [];
    if (activeProject) {
      items.push(`<span class="ctx-chip ctx-chip--project" title="${escHtml(activeProject.path)}">📁 ${escHtml(activeProject.name)}</span>`);
    }
    for (const f of files) {
      const rel = activeProject ? path.relative(activeProject.path, f) : f.split("/").pop();
      items.push(`<span class="ctx-chip" data-path="${escHtml(f)}">📄 ${escHtml(rel)} <button class="ctx-chip__x" aria-label="quitar">×</button></span>`);
    }
    if (attachedImage) {
      items.push(`<span class="ctx-chip ctx-chip--shot">📷 captura <button class="ctx-chip__x" data-action="shot-remove" aria-label="quitar">×</button></span>`);
    }
    chipsEl.innerHTML = items.join("");

    chipsEl.querySelectorAll(".ctx-chip").forEach(chip => {
      const close = chip.querySelector(".ctx-chip__x");
      if (!close) return;
      close.addEventListener("click", e => {
        e.stopPropagation();
        if (close.dataset.action === "shot-remove") {
          attachedImage = null;
          renderChips();
        } else if (chip.dataset.path) {
          removeFile(chip.dataset.path);
        }
      });
    });
  }

  el.querySelector("#chat-ctx-btn").addEventListener("click", () => {
    const { activeProject } = getState();
    openContextSelector(activeProject, () => renderChips());
  });

  el.querySelector("#chat-shot-btn").addEventListener("click", async () => {
    try {
      const data = await captureScreenArea();
      if (data) {
        attachedImage = data;
        renderChips();
      }
    } catch (err) {
      console.error(err);
    }
  });

  el.querySelector("#chat-snap-btn").addEventListener("click", async () => {
    const { activeProject } = getState();
    if (!activeProject) {
      notify({ title: "Snapshot", body: "Activa un proyecto primero" });
      return;
    }
    const btn = el.querySelector("#chat-snap-btn");
    const originalHtml = btn.innerHTML;
    btn.innerHTML = `<span style="font-size:12px">⏱</span><span>creando...</span>`;
    btn.disabled = true;
    try {
      await createBackup(activeProject.path, "pre-chat");
      notify({ title: activeProject.name, body: "Snapshot creado · puedes revertir desde Ajustes → Seguridad" });
    } catch (err) {
      notify({ title: "Error", body: err.message });
    } finally {
      btn.innerHTML = originalHtml;
      btn.disabled = false;
    }
  });

  const send = async () => {
    if (busy) return;
    const text = input.value.trim();
    if (!text && !attachedImage) return;

    const content = attachedImage
      ? `${text}\n\n[Imagen adjunta · ${attachedImage.mime} · ${Math.round(attachedImage.dataUrl.length / 1024)}KB]`
      : text;

    addMessage({ role: "user", content });
    input.value = "";
    input.style.height = "auto";

    addMessage({ role: "assistant", content: "" });

    busy = true;
    abortController = new AbortController();

    const state = getState();
    const projectRef = state.activeProject
      ? { name: state.activeProject.name, path: state.activeProject.path, type: state.activeProject.type }
      : null;

    // The image is sent as a markdown-ish note since CLI doesn't accept images;
    // when Tauri lands we'll pipe the binary instead.
    const promptToSend = attachedImage
      ? `${text}\n\n[Captura base64 adjunta, ${attachedImage.dataUrl.length} chars: ${attachedImage.dataUrl.slice(0, 120)}...]`
      : text;
    attachedImage = null;
    renderChips();

    let acc = "";
    try {
      for await (const { event, data } of streamChat(
        {
          messages: [{ role: "user", content: promptToSend }],
          sessionId: state.sessionId,
          project: projectRef,
          selectedFiles: getSelected(),
          optimize: true,
        },
        { signal: abortController.signal },
      )) {
        if (event === "delta" && data && typeof data.text === "string") {
          acc += data.text;
          updateLastMessage({ content: acc });
        } else if (event === "session" && data && data.sessionId) {
          setSessionId(data.sessionId);
        } else if (event === "usage" && data) {
          addUsage(data);
        } else if (event === "optimize" && data) {
          // Could show a small toast / save stats; for now, no-op
        } else if (event === "error") {
          const code = (data && data.code) || "UNKNOWN";
          const msg = (data && data.message) || "Error desconocido";
          acc = code === "NO_CLAUDE"
            ? "Claude Code no está instalado en tu sistema. Consíguelo en claude.com/claude-code."
            : code === "TIMEOUT"
            ? "La respuesta tardó demasiado. Inténtalo de nuevo."
            : `Error: ${msg}`;
          updateLastMessage({ content: acc });
        }
      }
      if (!acc) {
        updateLastMessage({ content: "(sin respuesta — Claude Code no devolvió texto)" });
      }
    } catch (err) {
      if (err.name !== "AbortError") {
        updateLastMessage({ content: `Error de conexión: ${err.message}` });
      }
    } finally {
      busy = false;
      abortController = null;
    }
  };

  const sendWrap = el.querySelector("#chat-send");
  sendWrap.appendChild(Button({
    icon: "send", iconOnly: true, variant: "primary", onClick: send,
  }));

  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); }
  });
  input.addEventListener("input", () => {
    input.style.height = "auto";
    input.style.height = Math.min(input.scrollHeight, 180) + "px";
  });

  on("chat:message", (msg) => {
    if (!el.isConnected) return;
    messagesEl.appendChild(Message(msg));
    scrollBottom();
  });

  on("chat:update", (msg) => {
    if (!el.isConnected) return;
    const last = messagesEl.lastElementChild;
    if (last) {
      const body = last.querySelector(".message__body");
      if (body) body.textContent = msg.content;
    }
    scrollBottom();
  });

  on("chat:clear", () => {
    if (!el.isConnected) return;
    messagesEl.innerHTML = "";
  });

  setTimeout(scrollBottom, 0);
  return el;
}

function escHtml(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
