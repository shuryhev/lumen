# Lumen ISO

Herramientas para generar la ISO booteable de Lumen OS desde cero.

## Requisitos

- Ubuntu 22.04+ o Debian 12+ como host de build
- Paquetes: `live-build debootstrap xorriso squashfs-tools`
- Permisos sudo (live-build monta chroots)
- ≥ 8 GB disco libre, ≥ 4 GB RAM
- Conexión a internet (descarga base Ubuntu + paquetes)

```bash
sudo apt install -y live-build debootstrap xorriso squashfs-tools
```

## Build

```bash
# 1. Regenera el .deb con tu código actual:
cd ..
cargo tauri build

# 2. Lanza el build de la ISO (tarda 20-45 min):
cd iso
./build.sh

# ISO final en: build/lumen-amd64.hybrid.iso (~1.5-2 GB)
```

## Probar la ISO

```bash
# Test rápido en VM (4 GB RAM recomendado)
qemu-system-x86_64 -m 4G -enable-kvm -cdrom build/lumen-amd64.hybrid.iso

# Grabar a USB para arrancar en hardware real
sudo dd if=build/lumen-amd64.hybrid.iso of=/dev/sdX bs=4M status=progress oflag=sync
```

## Qué trae la ISO

**Sistema base:**
- Ubuntu 24.04 LTS "noble" mínimo
- GNOME Shell reducido + openbox como compositor de sesión Lumen
- GDM con autologin del usuario `lumen` (pass inicial: `lumen`)
- Plymouth splash personalizado con la gema
- Picom para blur + sombras hairline

**Runtime de Lumen:**
- Binario `lumen` (3.3 MB .deb ya preinstalado)
- WebKit2GTK 4.1, GTK3, pipewire
- Node.js + Python + build-essential para desarrollo

**IA y colaboración:**
- Claude Code CLI
- Ollama + modelo ligero (descargado en primer boot)
- whisper.cpp + modelo ggml-base (preinstalado en `/usr/share/lumen/models/`)
- Syncthing para Collab P2P
- MCP server `lumen-control` preregistrado en `/etc/skel/.claude.json`

**Theming Lumen:**
- GTK theme en `/usr/share/themes/Lumen/` (gtk-3.0 + gtk-4.0)
- Icon theme en `/usr/share/icons/Lumen/` (SVGs monocromo)
- Wallpaper default en `/usr/share/backgrounds/lumen-default.png`
- Inter como fuente sans default, JetBrains Mono para mono

## Qué NO trae (decisión)

- LibreOffice, Firefox, Thunderbird
- Apps GNOME tradicionales (Files, Contacts, Music, Weather)
- Juegos
- Docs locales extensos

Filosofía: **ISO ≤ 2 GB, cada item justificado**.

## Flujo del primer arranque (UX)

1. **Plymouth**: boot splash con la gema parpadeando ~3s
2. **GDM autologin**: entra directo como `lumen` sin pedir password
3. **Sesión "Lumen"**: `/usr/bin/lumen-session` arranca openbox + el binario `lumen`
4. **Lumen boot screen**:
   - Animación de la gema
   - Detección de Claude Code
   - Onboarding de perfil (Developer/Student/Startup/Explorer)
   - MCP Discovery (checkboxes con MCPs recomendados por perfil)
   - Loading → desktop
5. **Desktop**:
   - Banner "¿Ya usas Claude Code en otra máquina?" → importador
   - Dock abajo con accesos a todas las vistas
   - FAB (gema) abajo-derecha con Hold-to-Talk

## Estructura del repo

```
iso/
├── build.sh                      # entry point
├── README.md                     # este archivo
├── config/
│   ├── package-lists/
│   │   └── lumen.list.chroot     # paquetes base
│   ├── hooks/live/
│   │   └── 0010-install-lumen.hook.chroot   # instala .deb, crea usuario, aplica themes
│   └── includes.chroot/
│       ├── etc/skel/             # config por defecto para nuevos usuarios
│       ├── etc/xdg/picom/picom.conf
│       └── usr/share/
│           ├── themes/Lumen/     # GTK theme
│           ├── icons/Lumen/      # icon theme
│           ├── plymouth/themes/lumen/
│           └── backgrounds/lumen-default.png
└── build/                        # generado por lb — gitignore
```

## Customizaciones pendientes (futuro)

- Calamares installer para instalar en disco desde la live ISO
- Más iconos de apps (hacer pase iconográfico de los 50 principales MIME types)
- Boot loader (GRUB) con fondo Lumen
- Firmware WiFi/Bluetooth específicos si hay usuarios que reportan hardware
