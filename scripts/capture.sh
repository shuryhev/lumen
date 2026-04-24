#!/usr/bin/env bash
# Captura la ventana de Lumen SIN robarle foco (Lumen debe correr bajo XWayland:
# GDK_BACKEND=x11 cargo tauri dev).
# Usage: capture.sh [ruta.png]
set -e
OUT="${1:-/tmp/lumen-ui.png}"

pick_lumen_window() {
  for wid in $(xdotool search --name "Lumen" 2>/dev/null); do
    info=$(xwininfo -id "$wid" 2>/dev/null || true)
    state=$(echo "$info" | awk -F: '/Map State/ {gsub(/^ +/,"",$2); print $2}')
    w=$(echo "$info" | awk '/Width:/ {print $2}')
    if [ "$state" = "IsViewable" ] && [ "${w:-0}" -gt 200 ]; then
      echo "$wid"
      return 0
    fi
  done
  return 1
}

WID=$(pick_lumen_window || true)
if [ -z "$WID" ]; then
  echo "ERROR: ventana de Lumen no encontrada / no visible bajo X11." >&2
  echo "Asegúrate de que cargo tauri dev corre con GDK_BACKEND=x11." >&2
  exit 1
fi

import -window "$WID" "$OUT"
dims=$(identify -format '%wx%h' "$OUT")
echo "OK wid=$WID → $OUT ($dims)"
