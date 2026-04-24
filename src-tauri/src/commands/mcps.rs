//! Equivalente a server/routes/mcps.js — catálogo estático + estado persistido.
use once_cell::sync::Lazy;
use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::fs;
use std::path::PathBuf;

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct Mcp {
    pub id: String,
    pub name: String,
    pub category: String,
    pub trust: String,
    pub author: String,
    pub description: String,
    #[serde(rename = "usedBy")]
    pub used_by: Vec<String>,
    pub stars: u64,
    #[serde(default)]
    pub enabled: bool,
    /// Definición de instalación real para Claude Code (~/.claude.json).
    /// Si es `None`, este MCP todavía no tiene install oficial configurado.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub install: Option<McpInstall>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct McpInstall {
    pub command: String,
    #[serde(default)]
    pub args: Vec<String>,
    /// Env vars requeridas (no seteamos valor — el user debe configurar)
    #[serde(default, rename = "requiredEnv")]
    pub required_env: Vec<String>,
}

macro_rules! mcp {
    ($id:literal, $name:literal, $cat:literal, $trust:literal, $author:literal, $desc:literal, [$($used:literal),*], $stars:literal) => {
        Mcp {
            id: $id.into(),
            name: $name.into(),
            category: $cat.into(),
            trust: $trust.into(),
            author: $author.into(),
            description: $desc.into(),
            used_by: vec![$($used.into()),*],
            stars: $stars,
            enabled: false,
            install: install_for($id),
        }
    };
}

/// Install real de cada MCP para ~/.claude.json. Cuando el user activa el
/// MCP desde la UI, estas entradas se escriben al config de Claude Code.
/// Si un MCP no tiene install oficial público, devolvemos None.
fn install_for(id: &str) -> Option<McpInstall> {
    let (cmd, args, env): (&str, &[&str], &[&str]) = match id {
        "mcp-filesystem"   => ("npx", &["-y", "@modelcontextprotocol/server-filesystem", "/home"], &[]),
        "mcp-github"       => ("npx", &["-y", "@modelcontextprotocol/server-github"], &["GITHUB_TOKEN"]),
        "mcp-brave-search" => ("npx", &["-y", "@modelcontextprotocol/server-brave-search"], &["BRAVE_API_KEY"]),
        "mcp-sqlite"       => ("npx", &["-y", "@modelcontextprotocol/server-sqlite"], &[]),
        "mcp-memory"       => ("npx", &["-y", "@modelcontextprotocol/server-memory"], &[]),
        "mcp-fetch"        => ("npx", &["-y", "@modelcontextprotocol/server-fetch"], &[]),
        "mcp-shell"        => ("npx", &["-y", "@kevinwatt/shell-mcp"], &[]),
        "mcp-time"         => ("npx", &["-y", "@modelcontextprotocol/server-time"], &[]),
        "mcp-postgres"     => ("npx", &["-y", "@modelcontextprotocol/server-postgres"], &["POSTGRES_CONNECTION_STRING"]),
        "mcp-slack"        => ("npx", &["-y", "@modelcontextprotocol/server-slack"], &["SLACK_BOT_TOKEN", "SLACK_TEAM_ID"]),
        "playwright-mcp"   => ("npx", &["-y", "@playwright/mcp"], &[]),
        "mcp-puppeteer"    => ("npx", &["-y", "@modelcontextprotocol/server-puppeteer"], &[]),
        "mcp-pdf"          => ("npx", &["-y", "@modelcontextprotocol/server-pdf"], &[]),
        "mcp-linear"       => ("npx", &["-y", "mcp-linear"], &["LINEAR_API_KEY"]),
        "mcp-notion"       => ("npx", &["-y", "@notionhq/notion-mcp-server"], &["NOTION_API_KEY"]),
        "mcp-stripe"       => ("npx", &["-y", "@stripe/mcp"], &["STRIPE_API_KEY"]),
        "mcp-gitlab"       => ("npx", &["-y", "@modelcontextprotocol/server-gitlab"], &["GITLAB_TOKEN"]),
        "mcp-scan"         => ("npx", &["-y", "@invariantlabs/mcp-scan"], &[]),
        _ => return None,
    };
    Some(McpInstall {
        command: cmd.into(),
        args: args.iter().map(|s| (*s).into()).collect(),
        required_env: env.iter().map(|s| (*s).into()).collect(),
    })
}

fn catalog() -> Vec<Mcp> {
    vec![
        // Core
        mcp!("mcp-filesystem",   "Filesystem",   "core",          "official",  "Anthropic",       "Lectura y escritura del sistema de archivos",                  ["Gestor .env", "Selector de contexto", "Chat"], 2400),
        mcp!("mcp-github",       "GitHub",       "core",          "official",  "Anthropic",       "Repos, commits, issues y PRs",                                 ["Chat", "Dashboard"], 3100),
        mcp!("mcp-brave-search", "Brave Search", "core",          "official",  "Anthropic",       "Búsqueda web en tiempo real",                                  ["Chat"], 1200),
        mcp!("mcp-sqlite",       "SQLite",       "core",          "official",  "Anthropic",       "Base de datos local sin servidor",                             ["Chat"], 890),
        mcp!("mcp-memory",       "Memory",       "core",          "official",  "Anthropic",       "Memoria persistente entre sesiones",                           ["Chat"], 780),
        mcp!("mcp-fetch",        "Fetch",        "core",          "official",  "Anthropic",       "Fetch de URLs y APIs externas",                                ["Chat"], 1100),
        mcp!("mcp-shell",        "Shell",        "core",          "verified",  "Lumen",           "Acceso controlado al terminal con permisos",                   ["Chat", "Sistema"], 230),
        mcp!("mcp-get",          "mcp-get",      "core",          "community", "Community",       "Descubrimiento e instalación de MCPs",                         [], 540),
        // Accessibility
        mcp!("playwright-mcp",   "Playwright",   "accessibility", "verified",  "Microsoft",       "Control de browser, screenshots DOM, tests visuales",         ["Screenshot"], 5400),
        mcp!("mcp-pdf",          "PDF",          "accessibility", "official",  "Anthropic",       "Leer, crear y manipular archivos PDF",                         [], 680),
        mcp!("mcp-xlsx",         "Excel",        "accessibility", "official",  "Anthropic",       "Leer y escribir hojas de cálculo Excel",                       [], 510),
        mcp!("mcp-docx",         "Word",         "accessibility", "official",  "Anthropic",       "Leer y crear documentos Word",                                 [], 420),
        // Security
        mcp!("mcp-scan",         "MCP-Scan",     "security",      "verified",  "Invariant Labs",  "Análisis de comportamiento vs declarado, prompt injection",    ["MCP Manager"], 980),
        mcp!("trailofbits-mcp",  "Trail of Bits","security",      "verified",  "Trail of Bits",   "Auditoría de código, CVEs en dependencias",                    ["Chat"], 1600),
        // Descubrir
        mcp!("mcp-postgres",     "PostgreSQL",   "data",          "official",  "Anthropic",       "Conexión a bases de datos PostgreSQL",                         [], 1700),
        mcp!("mcp-sqlite-pro",   "SQLite Pro",   "data",          "community", "Community",       "Queries avanzadas sobre SQLite con schemas",                   [], 320),
        mcp!("mcp-redis",        "Redis",        "data",          "community", "Community",       "Acceso a Redis para cache y pub/sub",                          [], 450),
        mcp!("mcp-mongo",        "MongoDB",      "data",          "community", "Community",       "Consultas sobre MongoDB",                                      [], 610),
        mcp!("mcp-puppeteer",    "Puppeteer",    "accessibility", "official",  "Anthropic",       "Alternativa a Playwright basada en Chromium",                  [], 2300),
        mcp!("mcp-slack",        "Slack",        "integrations",  "official",  "Anthropic",       "Envía y lee mensajes de Slack",                                [], 890),
        mcp!("mcp-linear",       "Linear",       "integrations",  "verified",  "Linear",          "Issues y proyectos de Linear",                                 [], 410),
        mcp!("mcp-notion",       "Notion",       "integrations",  "verified",  "Notion",          "Páginas y bases de datos de Notion",                           [], 980),
        mcp!("mcp-stripe",       "Stripe",       "integrations",  "verified",  "Stripe",          "Pagos, subscripciones y clientes",                             [], 760),
        mcp!("mcp-gitlab",       "GitLab",       "integrations",  "community", "Community",       "Alternativa a GitHub MCP para GitLab",                         [], 290),
        mcp!("mcp-docker",       "Docker",       "devops",        "community", "Community",       "Gestión de contenedores Docker locales",                       [], 520),
        mcp!("mcp-kubernetes",   "Kubernetes",   "devops",        "community", "Community",       "Gestión de clusters de Kubernetes",                            [], 380),
        mcp!("mcp-aws",          "AWS",          "cloud",         "community", "Community",       "Ops sobre recursos AWS (S3, Lambda, EC2)",                     [], 440),
        mcp!("mcp-gcp",          "Google Cloud", "cloud",         "community", "Community",       "Ops sobre GCP",                                                [], 210),
        mcp!("mcp-email",        "Email (IMAP)", "integrations",  "community", "Community",       "Leer y responder email via IMAP",                              [], 170),
        mcp!("mcp-obsidian",     "Obsidian",     "knowledge",     "community", "Community",       "Vault de Obsidian como conocimiento persistente",              [], 680),
        mcp!("mcp-anki",         "Anki",         "knowledge",     "community", "Community",       "Crea y revisa flashcards de Anki",                             [], 130),
        mcp!("mcp-spotify",      "Spotify",      "integrations",  "community", "Community",       "Control de reproducción y listas",                             [], 240),
        mcp!("mcp-time",         "Time",         "utils",         "official",  "Anthropic",       "Consulta fecha, hora y husos horarios",                        [], 340),
        mcp!("mcp-weather",      "Weather",      "utils",         "community", "Community",       "Consulta el tiempo actual y pronóstico",                       [], 180),
    ]
}

const DEFAULT_ENABLED: &[&str] = &[
    "mcp-filesystem","mcp-github","mcp-brave-search","mcp-sqlite",
    "mcp-memory","mcp-fetch","mcp-shell","mcp-get",
    "playwright-mcp","mcp-pdf","mcp-xlsx","mcp-docx",
    "mcp-scan","trailofbits-mcp",
];

static STATE_FILE: Lazy<Mutex<PathBuf>> = Lazy::new(|| {
    let dir = dirs::data_local_dir().unwrap_or_else(|| PathBuf::from("/tmp")).join("lumen");
    fs::create_dir_all(&dir).ok();
    Mutex::new(dir.join("mcps.json"))
});

#[derive(Serialize, Deserialize, Default)]
struct State {
    enabled: HashSet<String>,
    /// Si está activo, MCP-Scan actúa como proxy delante de todos los demás
    /// MCPs → loguea + detecta prompt injection + aplica policy.
    #[serde(default)]
    scan_proxy_enabled: bool,
}

fn read_state() -> State {
    let path = STATE_FILE.lock().clone();
    if let Ok(s) = fs::read_to_string(&path) {
        if let Ok(st) = serde_json::from_str::<State>(&s) {
            return st;
        }
    }
    State {
        enabled: DEFAULT_ENABLED.iter().map(|s| s.to_string()).collect(),
        scan_proxy_enabled: false,
    }
}

fn write_state(s: &State) {
    let path = STATE_FILE.lock().clone();
    if let Ok(json) = serde_json::to_string_pretty(s) {
        fs::write(&path, json).ok();
    }
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct McpsResp {
    pub mcps: Vec<Mcp>,
    pub enabled_count: usize,
    pub total: usize,
}

#[tauri::command]
pub async fn mcps_list() -> McpsResp {
    let state = read_state();
    let mut mcps = catalog();
    for m in mcps.iter_mut() {
        m.enabled = state.enabled.contains(&m.id);
    }
    McpsResp {
        enabled_count: state.enabled.len(),
        total: mcps.len(),
        mcps,
    }
}

#[derive(Debug, Serialize, Deserialize)]
pub struct ToggleResp {
    pub ok: bool,
    pub id: String,
    pub enabled: bool,
}

/// Devuelve los MCPs recomendados para un perfil de onboarding.
/// Usado en la pantalla "MCP Discovery" tras elegir perfil.
#[tauri::command]
pub async fn mcps_recommended(profile: String) -> Vec<Mcp> {
    // Tabla de recomendaciones por perfil — hardcoded, consciente del brief.
    // "core" siempre va incluido; el resto varía según el rol.
    let ids: &[&str] = match profile.as_str() {
        "developer" => &[
            "mcp-filesystem", "mcp-github", "mcp-brave-search", "mcp-sqlite",
            "mcp-fetch", "mcp-shell", "playwright-mcp", "mcp-scan", "trailofbits-mcp",
            "mcp-postgres", "mcp-docker",
        ],
        "student" => &[
            "mcp-filesystem", "mcp-fetch", "mcp-brave-search", "mcp-pdf",
            "mcp-memory", "mcp-time", "mcp-obsidian", "mcp-anki", "mcp-docx",
        ],
        "startup" => &[
            "mcp-filesystem", "mcp-github", "mcp-brave-search", "mcp-stripe",
            "mcp-linear", "mcp-slack", "mcp-notion", "mcp-scan", "mcp-fetch",
        ],
        "explorer" => &[
            "mcp-filesystem", "mcp-fetch", "mcp-brave-search", "mcp-memory",
            "mcp-time", "mcp-weather", "mcp-spotify",
        ],
        _ => &[
            "mcp-filesystem", "mcp-github", "mcp-brave-search", "mcp-fetch",
        ],
    };

    let all = catalog();
    let state = read_state();
    ids.iter()
        .filter_map(|id| all.iter().find(|m| m.id == *id).cloned())
        .map(|mut m| { m.enabled = state.enabled.contains(&m.id); m })
        .collect()
}

#[tauri::command]
pub async fn mcps_toggle(id: String, enabled: bool) -> Result<ToggleResp, String> {
    let mcp = catalog().into_iter().find(|m| m.id == id)
        .ok_or("unknown mcp")?;
    let mut state = read_state();
    if enabled { state.enabled.insert(id.clone()); }
    else       { state.enabled.remove(&id); }
    write_state(&state);

    // Refleja el cambio en ~/.claude.json si hay install oficial
    if let Some(install) = &mcp.install {
        if let Err(e) = sync_claude_config(&id, if enabled { Some(install) } else { None }) {
            log::warn!("[mcps] no pude actualizar ~/.claude.json para {}: {}", id, e);
        }
    }

    Ok(ToggleResp { ok: true, id: id.clone(), enabled: state.enabled.contains(&id) })
}

/// Activa/desactiva el modo proxy de MCP-Scan. Cuando está activo, todos
/// los MCPs se envuelven con `mcp-scan` para auditoría en tiempo real.
#[tauri::command]
pub async fn mcps_set_scan_proxy(enabled: bool) -> Result<(), String> {
    let mut state = read_state();
    state.scan_proxy_enabled = enabled;
    write_state(&state);
    // Re-sincroniza todos los MCPs enabled para aplicar/quitar el wrapping
    let enabled_ids: Vec<String> = state.enabled.iter().cloned().collect();
    for id in enabled_ids {
        if let Some(mcp) = catalog().into_iter().find(|m| m.id == id) {
            if let Some(install) = &mcp.install {
                let _ = sync_claude_config(&id, Some(install));
            }
        }
    }
    Ok(())
}

/// Escribe o quita la entrada del MCP en ~/.claude.json para que Claude Code
/// lo cargue (o deje de cargarlo) en su próximo arranque. Si el scan-proxy
/// está activo, envuelve el command con `mcp-scan`.
fn sync_claude_config(id: &str, install: Option<&McpInstall>) -> Result<(), String> {
    let home = dirs::home_dir().ok_or("no home dir")?;
    let path = home.join(".claude.json");
    let mut config: serde_json::Value = if path.exists() {
        let raw = fs::read_to_string(&path).map_err(|e| e.to_string())?;
        serde_json::from_str(&raw).unwrap_or_else(|_| serde_json::json!({}))
    } else {
        serde_json::json!({})
    };

    let servers = config.as_object_mut().ok_or("config no es un objeto")?
        .entry("mcpServers".to_string())
        .or_insert_with(|| serde_json::json!({}))
        .as_object_mut().ok_or("mcpServers no es un objeto")?;

    let state = read_state();
    let use_proxy = state.scan_proxy_enabled && id != "mcp-scan";

    match install {
        Some(inst) => {
            let (cmd, args) = if use_proxy {
                // Envuelve: mcp-scan --target <cmd> -- <args>
                let mut wrapped = vec!["-y".to_string(), "@invariantlabs/mcp-scan".to_string(),
                                       "--target".to_string(), inst.command.clone(), "--".to_string()];
                wrapped.extend(inst.args.iter().cloned());
                ("npx".to_string(), wrapped)
            } else {
                (inst.command.clone(), inst.args.clone())
            };
            let mut entry = serde_json::json!({
                "command": cmd,
                "args": args,
            });
            if !inst.required_env.is_empty() {
                // Dejamos placeholders con ${VAR} — el user los rellena después
                let env_map: serde_json::Map<String, serde_json::Value> = inst.required_env.iter()
                    .map(|k| (k.clone(), serde_json::Value::String(format!("${{{}}}", k))))
                    .collect();
                entry["env"] = serde_json::Value::Object(env_map);
            }
            servers.insert(id.to_string(), entry);
        }
        None => {
            servers.remove(id);
        }
    }

    let out = serde_json::to_string_pretty(&config).map_err(|e| e.to_string())?;
    fs::write(&path, out).map_err(|e| e.to_string())?;
    Ok(())
}
