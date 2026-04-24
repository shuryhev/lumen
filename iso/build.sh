#!/usr/bin/env bash
# build.sh — Genera lumen.iso desde cero usando live-build.
#
# Requisitos:
#   - live-build, debootstrap, xorriso, squashfs-tools
#   - espacio libre ≥ 8 GB
#   - permisos sudo (live-build necesita chroot)
#   - conexión a internet (descarga base Ubuntu)
#
# Uso:
#   ./build.sh            # build completo, ISO en build/live-image-amd64.hybrid.iso
#   ./build.sh clean      # limpia .build/
#   ./build.sh config     # sólo regenera la config lb
#
# Duración estimada: 20-45 min según red y disco.

set -e

ROOT="$(cd "$(dirname "$0")" && pwd)"
BUILD_DIR="$ROOT/build"
LUMEN_DEB="$(ls "$ROOT/../src-tauri/target/release/bundle/deb/"*.deb 2>/dev/null | head -1)"

cmd="${1:-build}"

if [[ "$cmd" == "clean" ]]; then
  echo "→ Limpiando $BUILD_DIR"
  cd "$BUILD_DIR" 2>/dev/null && sudo lb clean --all || true
  rm -rf "$BUILD_DIR"
  exit 0
fi

if [[ -z "$LUMEN_DEB" ]]; then
  echo "✗ No encontré el .deb de Lumen. Primero ejecuta: cargo tauri build" >&2
  exit 1
fi
echo "→ Usando .deb: $(basename "$LUMEN_DEB")"

mkdir -p "$BUILD_DIR"
cd "$BUILD_DIR"

# Copiamos la config del repo al build dir
rm -rf config auto
cp -r "$ROOT/config" .
mkdir -p auto
cp "$ROOT/auto/"* auto/ 2>/dev/null || true
chmod +x auto/* 2>/dev/null || true

# Copia el .deb al include para que live-build lo empaquete
mkdir -p config/includes.chroot/opt/lumen
cp "$LUMEN_DEB" config/includes.chroot/opt/lumen/lumen.deb

echo "→ Configurando live-build (noble amd64, desktop mínimo)"
lb config \
  --distribution noble \
  --architectures amd64 \
  --archive-areas "main restricted universe multiverse" \
  --debian-installer false \
  --apt-indices false \
  --memtest none \
  --iso-application "Lumen OS" \
  --iso-volume "Lumen 0.1.0" \
  --iso-publisher "Lumen" \
  --image-name lumen \
  --binary-images iso-hybrid \
  --bootappend-live "boot=live components quiet splash" \
  --firmware-binary true \
  --firmware-chroot true

if [[ "$cmd" == "config" ]]; then
  echo "✓ Config generada en $BUILD_DIR"
  exit 0
fi

echo "→ Lanzando lb build (tardará 20-45 min)"
sudo lb build 2>&1 | tee build.log

echo
if ls lumen-amd64.hybrid.iso 2>/dev/null; then
  SIZE=$(stat -c%s lumen-amd64.hybrid.iso | numfmt --to=iec-i --suffix=B)
  echo "✓ ISO lista: $BUILD_DIR/lumen-amd64.hybrid.iso ($SIZE)"
  echo "  Probar en VM: qemu-system-x86_64 -m 4G -cdrom lumen-amd64.hybrid.iso"
  echo "  Grabar a USB: sudo dd if=lumen-amd64.hybrid.iso of=/dev/sdX bs=4M status=progress"
else
  echo "✗ Build falló. Revisa $BUILD_DIR/build.log" >&2
  exit 1
fi
