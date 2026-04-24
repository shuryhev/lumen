// Screenshot selector using the browser's getDisplayMedia + canvas.
// Limited compared to native Tauri capture: requires user permission per session.
import { notify } from "../core/notifications.js";

export async function captureScreenArea() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) {
    notify({ title: "Captura", body: "Tu navegador no soporta getDisplayMedia. Llegará con Tauri." });
    return null;
  }

  let stream;
  try {
    stream = await navigator.mediaDevices.getDisplayMedia({
      video: { cursor: "never" },
      audio: false,
    });
  } catch {
    return null; // user cancelled
  }

  const video = document.createElement("video");
  video.srcObject = stream;
  await video.play();

  // Grab a single frame
  const canvas = document.createElement("canvas");
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(video, 0, 0);
  stream.getTracks().forEach(t => t.stop());

  // Let the user crop the captured frame
  return await cropFrame(canvas);
}

function cropFrame(sourceCanvas) {
  return new Promise((resolve) => {
    const overlay = document.createElement("div");
    overlay.className = "shot-overlay";
    overlay.innerHTML = `
      <div class="shot-header">Arrastra para seleccionar · Enter para usar todo · Esc para cancelar</div>
      <canvas class="shot-canvas"></canvas>
      <div class="shot-rect" id="shot-rect" style="display:none"></div>
    `;
    document.body.appendChild(overlay);

    const canvas = overlay.querySelector(".shot-canvas");
    const rectEl = overlay.querySelector("#shot-rect");

    // Scale canvas to fit viewport
    const vw = window.innerWidth - 40;
    const vh = window.innerHeight - 80;
    const scale = Math.min(vw / sourceCanvas.width, vh / sourceCanvas.height, 1);
    const dw = sourceCanvas.width * scale;
    const dh = sourceCanvas.height * scale;
    canvas.width = dw;
    canvas.height = dh;
    canvas.getContext("2d").drawImage(sourceCanvas, 0, 0, dw, dh);

    let startX, startY, isDrawing = false;
    let sel = null;

    canvas.addEventListener("mousedown", e => {
      isDrawing = true;
      const r = canvas.getBoundingClientRect();
      startX = e.clientX - r.left;
      startY = e.clientY - r.top;
      rectEl.style.display = "block";
      rectEl.style.left = (e.clientX) + "px";
      rectEl.style.top = (e.clientY) + "px";
      rectEl.style.width = "0px";
      rectEl.style.height = "0px";
    });
    canvas.addEventListener("mousemove", e => {
      if (!isDrawing) return;
      const r = canvas.getBoundingClientRect();
      const x = e.clientX - r.left;
      const y = e.clientY - r.top;
      const left = Math.min(startX, x) + r.left;
      const top = Math.min(startY, y) + r.top;
      const w = Math.abs(x - startX);
      const h = Math.abs(y - startY);
      rectEl.style.left = left + "px";
      rectEl.style.top = top + "px";
      rectEl.style.width = w + "px";
      rectEl.style.height = h + "px";
      sel = {
        x: Math.min(startX, x) / scale,
        y: Math.min(startY, y) / scale,
        w: w / scale,
        h: h / scale,
      };
    });
    canvas.addEventListener("mouseup", () => { isDrawing = false; });

    function finish(useFull) {
      document.removeEventListener("keydown", onKey);
      overlay.remove();
      const out = document.createElement("canvas");
      const s = useFull || !sel || sel.w < 4 || sel.h < 4
        ? { x: 0, y: 0, w: sourceCanvas.width, h: sourceCanvas.height }
        : sel;
      out.width = Math.round(s.w);
      out.height = Math.round(s.h);
      out.getContext("2d").drawImage(sourceCanvas, s.x, s.y, s.w, s.h, 0, 0, s.w, s.h);
      resolve({
        dataUrl: out.toDataURL("image/png"),
        mime: "image/png",
        width: out.width,
        height: out.height,
      });
    }

    function onKey(e) {
      if (e.key === "Escape") { overlay.remove(); resolve(null); document.removeEventListener("keydown", onKey); }
      if (e.key === "Enter") finish(true);
    }
    document.addEventListener("keydown", onKey);

    canvas.addEventListener("dblclick", () => finish(false));
  });
}
