// Editor visual simple para capturas. Abre un overlay con la imagen y
// permite añadir texto + flechas antes de enviarla al chat.
//
// Atajos:
//   Shift+PrintScreen  → screenshot área + editor
//   Print              → screenshot pantalla completa + editor
//
// Herramientas del editor:
//   - T: escribir texto en el punto clicado
//   - F: dibujar flecha (click inicio → click fin)
//   - Borrar: quitar la última anotación
//   - Enter: enviar al chat como attachment
//   - Esc: cancelar

import { screenshotArea, screenshotFull } from "../core/api.js";
import { notify } from "../core/notifications.js";

let editorOpen = false;

export function installScreenshotShortcuts() {
  document.addEventListener("keydown", async (e) => {
    // Print screen: pantalla completa
    if (e.key === "PrintScreen" && !e.shiftKey && !editorOpen) {
      e.preventDefault();
      try {
        const r = await screenshotFull();
        openAnnotator(r.path);
      } catch (err) {
        notify({ title: "Captura", body: err.message || String(err) });
      }
    }
    // Shift+PrintScreen: área selectable
    if (e.key === "PrintScreen" && e.shiftKey && !editorOpen) {
      e.preventDefault();
      try {
        const r = await screenshotArea();
        openAnnotator(r.path);
      } catch (err) {
        notify({ title: "Captura", body: err.message || String(err) });
      }
    }
  });
}

/** Abre el editor con una imagen ya capturada. Devuelve una Promise con
 *  { dataUrl, annotations } al enviar, o null si se cancela. */
export function openAnnotator(imagePath) {
  return new Promise((resolve) => {
    if (editorOpen) { resolve(null); return; }
    editorOpen = true;

    const overlay = document.createElement("div");
    overlay.className = "annotator-overlay";
    overlay.innerHTML = `
      <div class="annotator-toolbar">
        <button class="annotator-tool active" data-tool="none" title="Ninguna (ver)">✋</button>
        <button class="annotator-tool" data-tool="text" title="Añadir texto (T)">T</button>
        <button class="annotator-tool" data-tool="arrow" title="Flecha (F)">→</button>
        <button class="annotator-tool" data-tool="rect" title="Recuadro (R)">▢</button>
        <div style="flex:1"></div>
        <button class="annotator-btn" id="ann-undo" title="Deshacer (Ctrl+Z)">↶</button>
        <button class="annotator-btn annotator-btn--primary" id="ann-send" title="Enviar al chat (Enter)">Enviar al chat →</button>
        <button class="annotator-btn" id="ann-cancel" title="Cancelar (Esc)">Cancelar</button>
      </div>
      <div class="annotator-stage">
        <canvas class="annotator-canvas" id="ann-canvas"></canvas>
      </div>
    `;
    document.body.appendChild(overlay);

    const canvas = overlay.querySelector("#ann-canvas");
    const ctx = canvas.getContext("2d");
    const img = new Image();
    // Tauri usa protocolo asset:// para acceder a archivos locales;
    // fallback a file:// que el webview permite.
    img.src = `file://${imagePath}?t=${Date.now()}`;

    const annotations = [];
    let tool = "none";
    let arrowStart = null;
    let rectStart = null;

    function render() {
      ctx.drawImage(img, 0, 0);
      for (const a of annotations) drawAnnotation(ctx, a);
    }

    img.onload = () => {
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      render();
    };
    img.onerror = () => {
      notify({ title: "Captura", body: "No se pudo cargar la imagen: " + imagePath });
    };

    overlay.querySelectorAll(".annotator-tool").forEach(btn => {
      btn.addEventListener("click", () => {
        overlay.querySelectorAll(".annotator-tool").forEach(b => b.classList.remove("active"));
        btn.classList.add("active");
        tool = btn.dataset.tool;
        arrowStart = null; rectStart = null;
      });
    });

    canvas.addEventListener("click", (e) => {
      const { x, y } = canvasCoord(canvas, e);
      if (tool === "text") {
        const text = prompt("Texto:");
        if (text) { annotations.push({ kind: "text", x, y, text }); render(); }
      } else if (tool === "arrow") {
        if (!arrowStart) { arrowStart = { x, y }; }
        else { annotations.push({ kind: "arrow", from: arrowStart, to: { x, y } }); arrowStart = null; render(); }
      } else if (tool === "rect") {
        if (!rectStart) { rectStart = { x, y }; }
        else {
          annotations.push({ kind: "rect",
            x: Math.min(rectStart.x, x), y: Math.min(rectStart.y, y),
            w: Math.abs(x - rectStart.x), h: Math.abs(y - rectStart.y),
          });
          rectStart = null; render();
        }
      }
    });

    const onKey = (e) => {
      if (e.key === "Escape") cancel();
      else if (e.key === "Enter") send();
      else if ((e.ctrlKey || e.metaKey) && e.key === "z") { annotations.pop(); render(); }
      else if (e.key === "t" || e.key === "T") setTool("text");
      else if (e.key === "f" || e.key === "F") setTool("arrow");
      else if (e.key === "r" || e.key === "R") setTool("rect");
    };
    document.addEventListener("keydown", onKey);

    function setTool(t) {
      tool = t;
      overlay.querySelectorAll(".annotator-tool").forEach(b =>
        b.classList.toggle("active", b.dataset.tool === t)
      );
      arrowStart = null; rectStart = null;
    }

    function cleanup() {
      document.removeEventListener("keydown", onKey);
      overlay.remove();
      editorOpen = false;
    }

    function cancel() {
      cleanup();
      resolve(null);
    }

    function send() {
      const dataUrl = canvas.toDataURL("image/png");
      cleanup();
      // Notify chat with attachment
      try {
        window.__lumen_ai__?.emit?.("chat:attach-screenshot", {
          dataUrl,
          path: imagePath,
          width: canvas.width,
          height: canvas.height,
        });
      } catch {}
      notify({ title: "Captura", body: "Enviada al chat." });
      resolve({ dataUrl, imagePath, annotations });
    }

    overlay.querySelector("#ann-cancel").addEventListener("click", cancel);
    overlay.querySelector("#ann-send").addEventListener("click", send);
    overlay.querySelector("#ann-undo").addEventListener("click", () => {
      annotations.pop(); render();
    });
  });
}

function canvasCoord(canvas, e) {
  const r = canvas.getBoundingClientRect();
  const scaleX = canvas.width / r.width;
  const scaleY = canvas.height / r.height;
  return { x: (e.clientX - r.left) * scaleX, y: (e.clientY - r.top) * scaleY };
}

function drawAnnotation(ctx, a) {
  ctx.save();
  ctx.strokeStyle = "#ff4d4f";
  ctx.fillStyle = "#ff4d4f";
  ctx.lineWidth = 3;
  ctx.font = "bold 22px 'Inter', sans-serif";
  if (a.kind === "text") {
    const pad = 4;
    const m = ctx.measureText(a.text);
    ctx.fillStyle = "rgba(0,0,0,0.75)";
    ctx.fillRect(a.x - pad, a.y - 22, m.width + pad * 2, 28);
    ctx.fillStyle = "#fff";
    ctx.fillText(a.text, a.x, a.y);
  } else if (a.kind === "rect") {
    ctx.strokeRect(a.x, a.y, a.w, a.h);
  } else if (a.kind === "arrow") {
    const { from, to } = a;
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
    ctx.stroke();
    // flecha
    const angle = Math.atan2(to.y - from.y, to.x - from.x);
    const head = 14;
    ctx.beginPath();
    ctx.moveTo(to.x, to.y);
    ctx.lineTo(to.x - head * Math.cos(angle - Math.PI / 7), to.y - head * Math.sin(angle - Math.PI / 7));
    ctx.lineTo(to.x - head * Math.cos(angle + Math.PI / 7), to.y - head * Math.sin(angle + Math.PI / 7));
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}
