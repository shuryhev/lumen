# Lumen OS

> Un sistema operativo donde la IA no es una app — es ciudadana del entorno.

Lumen es un Linux optimizado desde la base para construir software con IA.
Whisper, Ollama, Claude Code y MCPs pre-instalados. Onboarding de 60 segundos.
Todo local por defecto.

---

## Descargar

Los bundles precompilados están en la pestaña **[Releases](../../releases)**.

| Formato | Cuándo | Notas |
|---|---|---|
| `.iso` | Instalar Lumen como sistema completo | Reemplaza tu SO actual. Recomendado. |
| `.AppImage` | Probarlo sin instalar | Corre sobre Ubuntu/Debian existente. Descomprímelo y ejecuta. |
| `.deb` | Instalar como app sobre Ubuntu/Debian | No reemplaza el SO. Sin el theming ni el boot splash. |

Todos los bundles están firmados con GPG. Verifica con:

```bash
gpg --verify Lumen_X.Y.Z_amd64.deb.asc Lumen_X.Y.Z_amd64.deb
```

---

## Los tres diferenciales

**1. Perfil inicial auto-configurado.** Eliges tu rol (Desarrollador, Estudiante, Startup, Explorador) y Lumen te instala los MCPs relevantes para ti. Cero tiempo de setup.

**2. Importador de entornos Claude.** ¿Ya tenías Claude Code en otro sitio? Trae tu setup (chats, proyectos, MCPs, configs) en un click. Lumen te da un dictamen honesto de qué conservar, qué tiene riesgo y qué mejorar.

**3. AI Bridge — la IA actúa en el entorno.** Le hablas en lenguaje natural o por voz, y Claude controla la interfaz de Lumen: abre vistas, edita archivos, ejecuta scripts. Con un cursor visible que te muestra qué está haciendo en cada momento.

---

## Voz local, sin gastar tokens

- **Whisper** transcribe tu voz 100% offline.
- **Ollama** con un modelo ligero responde al instante para conversación — sin consumir tu cuota de Claude.
- **Claude real** entra sólo cuando tu petición requiere acción real (cambios de código, queries complejas).

Hold-to-talk en el botón flotante y la gema pulsa mientras te escucha.

---

## Seguridad

- **Sandbox AppArmor** enforcement: Lumen no puede leer fuera de su dominio.
- **Bloqueo explícito** de `~/.ssh`, `~/.gnupg`, `~/.aws`, tokens, keyrings.
- **Audit log append-only** en `~/.lumen/audit.log` con rotación automática.
- **Kill switch del AI Bridge** desde Settings → Seguridad, con un click.
- **Cero telemetría.** Lumen no envía NADA al exterior sin que tú lo inicies.
- **MCP-Scan opcional** wrapea todos los MCPs para detección de prompt injection.

---

## Colaboración P2P (Lumen Collab)

Comparte un proyecto con otro Lumen en tiempo real. Syncthing de backend, sin servidor central. Tus dos Claudes comparten un pizarrón de intención para no pisarse.

---

## Contribuir

Lumen es **source-available** bajo [Elastic License 2.0](./LICENSE). Puedes leer el código, modificarlo para uso personal y contribuir mejoras. No puedes ofrecerlo como servicio gestionado a terceros.

Para reportar bugs o proponer features usa la pestaña [Issues](../../issues) del repo.

---

## Estado

Lumen está en `v0.1.0 Aurora` — primera release pública. Features killer implementadas, stack funcional, queda pulido fino y feedback de usuarios tempranos.

Ver [CHANGELOG](./CHANGELOG.md) para el histórico de versiones.

---

## Stack

- **Base**: Ubuntu 24.04 LTS mínima
- **Backend**: Rust + Tauri 2 (WebKit2GTK)
- **Frontend**: HTML/CSS/JS puro — sin frameworks pesados
- **IA**: Claude Code CLI + Whisper.cpp + Ollama
- **Sync**: Syncthing para Collab P2P
- **Compositor**: openbox + Picom (blur nativo)
- **Theme**: GTK + Plymouth custom
- **Installer**: Calamares con branding Lumen
