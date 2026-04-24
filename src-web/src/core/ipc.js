// Capa de comunicación con el backend.
// En V1 no hay backend todavía (pure frontend). Esto existe para que la migración
// a Tauri en fase 2 sea cambiar esta única capa sin tocar el resto.

export async function invoke(command, args = {}) {
  if (window.__TAURI__?.invoke) {
    return window.__TAURI__.invoke(command, args);
  }
  console.info(`[ipc] stub: ${command}`, args);
  return null;
}
