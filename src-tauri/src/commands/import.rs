//! Importador de entornos Claude existentes.
//!
//! Feature killer #2: permite traer un setup de Claude Code de otra máquina
//! (o de otro dir) a Lumen, con dictamen (bien / riesgo / mejora) por item.
//!
//! Flujo:
//!   1. `import_scan(source)` — lee source en read-only, devuelve árbol + veredictos
//!   2. (opcional futuro) `import_analyze_llm` — dictamen más elaborado vía Claude
//!   3. `import_apply(selection)` — aplica lo marcado al dir de Lumen

use std::fs;
use std::path::{Path, PathBuf};
use serde::{Deserialize, Serialize};

use crate::lib_internal::paths::home;

// ─── Shapes ──────────────────────────────────────────

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Verdict {
    /// "good" | "risk" | "improve"
    pub level: String,
    /// "low" | "med" | "high" — sólo si level = "risk"
    pub risk_level: Option<String>,
    pub message: String,
    pub suggestion: Option<String>,
}

impl Verdict {
    fn good(msg: &str) -> Self {
        Self { level: "good".into(), risk_level: None, message: msg.into(), suggestion: None }
    }
    fn risk(level: &str, msg: &str, suggestion: &str) -> Self {
        Self { level: "risk".into(), risk_level: Some(level.into()), message: msg.into(), suggestion: Some(suggestion.into()) }
    }
    fn improve(msg: &str, suggestion: &str) -> Self {
        Self { level: "improve".into(), risk_level: None, message: msg.into(), suggestion: Some(suggestion.into()) }
    }
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ScannedProject {
    pub id: String,
    pub name: String,
    pub original_path: String,
    pub folder: String,
    pub session_count: usize,
    pub last_activity: Option<String>,
    pub has_env_file: bool,
    pub size_bytes: u64,
    pub verdict: Verdict,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ScannedMcp {
    pub id: String,
    pub name: String,
    pub scope: String, // "global" | "project:<name>"
    pub command_preview: Option<String>,
    pub verdict: Verdict,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ScannedFile {
    pub id: String,
    pub name: String,
    pub path: String,
    pub description: Option<String>,
    pub size_bytes: u64,
    pub verdict: Verdict,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ScannedGlobalConfig {
    pub path: String,
    pub model: Option<String>,
    pub has_permissions: bool,
    pub has_env: bool,
    pub has_hooks: bool,
    pub size_bytes: u64,
    pub verdict: Verdict,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ImportScanResult {
    pub source: String,
    pub exists: bool,
    pub global_config: Option<ScannedGlobalConfig>,
    pub projects: Vec<ScannedProject>,
    pub mcps: Vec<ScannedMcp>,
    pub subagents: Vec<ScannedFile>,
    pub slash_commands: Vec<ScannedFile>,
    pub settings_path: Option<String>,
    pub keybindings_path: Option<String>,
    pub summary: ScanSummary,
    /// Rutas detectadas automáticamente en medios externos (sólo poblado
    /// cuando `source = "__detect_external__"`).
    pub auto_detected: Vec<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
pub struct ScanSummary {
    pub total_items: usize,
    pub good_count: usize,
    pub risk_count: usize,
    pub improve_count: usize,
}

// ─── SCAN ────────────────────────────────────────────

#[tauri::command]
pub async fn import_scan(source: Option<String>) -> Result<ImportScanResult, String> {
    // Modo especial: detectar medios externos con .claude dentro
    if source.as_deref() == Some("__detect_external__") {
        return Ok(ImportScanResult {
            source: "__detect_external__".into(),
            exists: false,
            global_config: None,
            projects: vec![],
            mcps: vec![],
            subagents: vec![],
            slash_commands: vec![],
            settings_path: None,
            keybindings_path: None,
            summary: ScanSummary::default(),
            auto_detected: detect_external_claude_dirs(),
        });
    }

    // Si la source es un archivo .tar.gz, lo descomprimimos a un dir temp
    // y escaneamos desde ahí. Así el usuario puede apuntar directamente a
    // `lumen-export.tar.gz` generado con scripts/lumen-export en la máquina origen.
    let base = match source {
        Some(s) if s.ends_with(".tar.gz") || s.ends_with(".tgz") => {
            extract_export_archive(&PathBuf::from(&s))?
        }
        Some(s) => PathBuf::from(s),
        None => home().join(".claude"),
    };

    let mut result = ImportScanResult {
        source: base.to_string_lossy().to_string(),
        exists: base.exists(),
        global_config: None,
        projects: vec![],
        mcps: vec![],
        subagents: vec![],
        slash_commands: vec![],
        settings_path: None,
        keybindings_path: None,
        summary: ScanSummary::default(),
        auto_detected: vec![],
    };

    if !result.exists {
        return Ok(result);
    }

    // Global config — puede estar en ~/.claude.json (legacy) o ~/.claude/config.json
    let legacy_cfg = home().join(".claude.json");
    let new_cfg = base.join("config.json");
    let cfg_path = if new_cfg.exists() { Some(new_cfg) }
                   else if legacy_cfg.exists() { Some(legacy_cfg) }
                   else { None };

    if let Some(cfg) = cfg_path {
        result.global_config = scan_global_config(&cfg).ok();
    }

    // Projects
    let projects_dir = base.join("projects");
    if projects_dir.is_dir() {
        result.projects = scan_projects(&projects_dir);
    }

    // MCPs — suelen estar dentro de config.json o en .claude.json. Los extraemos
    // en el scan de config, pero también miramos por-proyecto.
    result.mcps = scan_mcps(&result.global_config, &result.projects, &base);

    // Subagents (~/.claude/agents/*.md)
    let agents_dir = base.join("agents");
    if agents_dir.is_dir() {
        result.subagents = scan_markdown_dir(&agents_dir, "subagent");
    }

    // Slash commands (~/.claude/commands/*.md)
    let cmds_dir = base.join("commands");
    if cmds_dir.is_dir() {
        result.slash_commands = scan_markdown_dir(&cmds_dir, "slash_command");
    }

    // Settings / keybindings paths (solo referencia, no extraemos contenido)
    let settings = base.join("settings.json");
    if settings.exists() { result.settings_path = Some(settings.to_string_lossy().to_string()); }
    let keys = base.join("keybindings.json");
    if keys.exists() { result.keybindings_path = Some(keys.to_string_lossy().to_string()); }

    // Summary
    let mut s = ScanSummary::default();
    let all_verdicts: Vec<&Verdict> = result.projects.iter().map(|p| &p.verdict)
        .chain(result.mcps.iter().map(|m| &m.verdict))
        .chain(result.subagents.iter().map(|a| &a.verdict))
        .chain(result.slash_commands.iter().map(|c| &c.verdict))
        .chain(result.global_config.iter().map(|g| &g.verdict))
        .collect();
    s.total_items = all_verdicts.len();
    for v in &all_verdicts {
        match v.level.as_str() {
            "good" => s.good_count += 1,
            "risk" => s.risk_count += 1,
            "improve" => s.improve_count += 1,
            _ => {}
        }
    }
    result.summary = s;

    Ok(result)
}

fn scan_global_config(path: &Path) -> Result<ScannedGlobalConfig, String> {
    let raw = fs::read_to_string(path).map_err(|e| e.to_string())?;
    let size_bytes = raw.len() as u64;
    let v: serde_json::Value = serde_json::from_str(&raw).map_err(|e| e.to_string())?;

    let model = v.get("model").and_then(|x| x.as_str()).map(String::from);
    let has_permissions = v.get("permissions").is_some();
    let has_env = v.get("env").is_some();
    let has_hooks = v.get("hooks").is_some();

    // Veredicto
    let verdict = if let Some(ref m) = model {
        if m.contains("claude-3") || m.contains("claude-2") {
            Verdict::improve(
                &format!("Modelo antiguo: {}", m),
                "Actualizar a claude-opus-4-7 / claude-sonnet-4-6 / claude-haiku-4-5",
            )
        } else {
            Verdict::good(&format!("Config válida (modelo {})", m))
        }
    } else {
        Verdict::good("Config válida, usando modelo por defecto")
    };

    Ok(ScannedGlobalConfig {
        path: path.to_string_lossy().to_string(),
        model,
        has_permissions,
        has_env,
        has_hooks,
        size_bytes,
        verdict,
    })
}

fn scan_projects(projects_dir: &Path) -> Vec<ScannedProject> {
    let mut out = vec![];
    let entries = match fs::read_dir(projects_dir) { Ok(e) => e, Err(_) => return out };

    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_dir() { continue; }
        let folder = path.file_name().and_then(|s| s.to_str()).unwrap_or("").to_string();
        if folder.is_empty() { continue; }

        // Decode original path — Claude usa el convenio `-home-user-foo` → `/home/user/foo`
        let original = format!("/{}", folder.trim_start_matches('-').replace('-', "/"));
        let name = Path::new(&original).file_name()
            .and_then(|s| s.to_str()).unwrap_or(&folder).to_string();

        let mut session_count = 0usize;
        let mut last_ts: Option<i64> = None;
        let mut size_bytes: u64 = 0;

        if let Ok(files) = fs::read_dir(&path) {
            for f in files.flatten() {
                let p = f.path();
                if p.extension().and_then(|s| s.to_str()) == Some("jsonl") {
                    session_count += 1;
                    if let Ok(meta) = fs::metadata(&p) {
                        size_bytes += meta.len();
                        if let Ok(modified) = meta.modified() {
                            if let Ok(dur) = modified.duration_since(std::time::UNIX_EPOCH) {
                                let ts = dur.as_millis() as i64;
                                if last_ts.map(|l| ts > l).unwrap_or(true) { last_ts = Some(ts); }
                            }
                        }
                    }
                }
            }
        }

        // ¿Existe .env en la ruta original?
        let has_env_file = Path::new(&original).join(".env").exists();

        let last_activity = last_ts.and_then(|ts|
            chrono::DateTime::<chrono::Utc>::from_timestamp_millis(ts).map(|dt| dt.to_rfc3339())
        );

        // Veredicto
        let verdict = if !Path::new(&original).exists() {
            Verdict::improve(
                "La ruta original del proyecto ya no existe en este equipo",
                "Puedes importar el histórico para referencia, pero no habrá archivos vivos.",
            )
        } else if session_count == 0 {
            Verdict::improve(
                "Sin sesiones registradas",
                "El proyecto no tiene chats previos — importa sólo si quieres el vínculo.",
            )
        } else {
            Verdict::good(&format!("{} sesión(es), activo", session_count))
        };

        out.push(ScannedProject {
            id: folder.clone(),
            name,
            original_path: original,
            folder,
            session_count,
            last_activity,
            has_env_file,
            size_bytes,
            verdict,
        });
    }

    // Orden por última actividad descendiente
    out.sort_by(|a, b| b.last_activity.as_deref().unwrap_or("").cmp(a.last_activity.as_deref().unwrap_or("")));
    out
}

fn scan_mcps(
    global: &Option<ScannedGlobalConfig>,
    _projects: &[ScannedProject],
    base: &Path,
) -> Vec<ScannedMcp> {
    let mut out = vec![];

    // MCPs globales desde el config
    if let Some(gc) = global {
        if let Ok(raw) = fs::read_to_string(&gc.path) {
            if let Ok(v) = serde_json::from_str::<serde_json::Value>(&raw) {
                if let Some(servers) = v.get("mcpServers").and_then(|x| x.as_object()) {
                    for (name, def) in servers {
                        let command = def.get("command")
                            .and_then(|c| c.as_str())
                            .map(|c| c.chars().take(60).collect::<String>());
                        let verdict = mcp_verdict(def);
                        out.push(ScannedMcp {
                            id: format!("global:{}", name),
                            name: name.clone(),
                            scope: "global".into(),
                            command_preview: command,
                            verdict,
                        });
                    }
                }
            }
        }
    }

    // MCPs por proyecto: Claude Code guarda .mcp.json en proyecto o en settings
    // (simplificación: sólo miramos ~/.claude/<proj>/mcp.json si existe)
    let projects_dir = base.join("projects");
    if let Ok(entries) = fs::read_dir(projects_dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            let mcp_file = path.join("mcp.json");
            if mcp_file.exists() {
                if let Ok(raw) = fs::read_to_string(&mcp_file) {
                    if let Ok(v) = serde_json::from_str::<serde_json::Value>(&raw) {
                        if let Some(servers) = v.get("mcpServers").and_then(|x| x.as_object()) {
                            let proj_name = path.file_name().and_then(|s| s.to_str()).unwrap_or("").to_string();
                            for (name, def) in servers {
                                let command = def.get("command")
                                    .and_then(|c| c.as_str())
                                    .map(|c| c.chars().take(60).collect::<String>());
                                let verdict = mcp_verdict(def);
                                out.push(ScannedMcp {
                                    id: format!("project:{}:{}", proj_name, name),
                                    name: name.clone(),
                                    scope: format!("project:{}", proj_name),
                                    command_preview: command,
                                    verdict,
                                });
                            }
                        }
                    }
                }
            }
        }
    }

    out
}

fn mcp_verdict(def: &serde_json::Value) -> Verdict {
    // Riesgo: sin permissions/env visible o con command que ejecuta shell arbitrario
    let cmd = def.get("command").and_then(|c| c.as_str()).unwrap_or("");
    let args = def.get("args").and_then(|a| a.as_array()).map(|a| a.len()).unwrap_or(0);
    let has_env = def.get("env").is_some();

    // Heurísticas
    if cmd.contains("sh ") || cmd.ends_with("/sh") || cmd.ends_with("/bash") {
        return Verdict::risk(
            "high",
            "MCP ejecuta shell arbitrario",
            "Revisa manualmente la definición antes de importar",
        );
    }
    if has_env {
        return Verdict::improve(
            "MCP usa variables de entorno",
            "Asegúrate de que el .env correspondiente también se importa",
        );
    }
    if args > 6 {
        return Verdict::improve(
            "Muchos argumentos — revisa que los paths sean correctos en este equipo",
            "Valida rutas tras importar",
        );
    }
    Verdict::good(&format!("MCP estándar ({})", if cmd.is_empty() { "sin comando" } else { cmd }))
}

fn scan_markdown_dir(dir: &Path, _kind: &str) -> Vec<ScannedFile> {
    let mut out = vec![];
    let entries = match fs::read_dir(dir) { Ok(e) => e, Err(_) => return out };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.extension().and_then(|s| s.to_str()) != Some("md") { continue; }
        let name = path.file_stem().and_then(|s| s.to_str()).unwrap_or("").to_string();
        if name.is_empty() { continue; }

        let meta = match fs::metadata(&path) { Ok(m) => m, Err(_) => continue };
        let size_bytes = meta.len();

        let description = extract_md_description(&path);

        let verdict = if size_bytes > 50_000 {
            Verdict::improve(
                "Archivo muy grande — quizás tenga contexto que ya no aplique",
                "Revisa tras importar y recorta lo obsoleto",
            )
        } else if description.is_none() {
            Verdict::improve(
                "Sin frontmatter con description",
                "Añade un frontmatter YAML para que aparezca bien en Lumen",
            )
        } else {
            Verdict::good("Bien estructurado")
        };

        out.push(ScannedFile {
            id: name.clone(),
            name,
            path: path.to_string_lossy().to_string(),
            description,
            size_bytes,
            verdict,
        });
    }
    out.sort_by(|a, b| a.name.cmp(&b.name));
    out
}

fn extract_md_description(path: &Path) -> Option<String> {
    let raw = fs::read_to_string(path).ok()?;
    // Busca YAML frontmatter: ---\n...description: foo\n---
    if !raw.starts_with("---") { return None; }
    let rest = &raw[3..];
    let end = rest.find("---")?;
    let yaml = &rest[..end];
    for line in yaml.lines() {
        let trimmed = line.trim_start();
        if let Some(val) = trimmed.strip_prefix("description:") {
            let v = val.trim().trim_matches('"').trim_matches('\'').to_string();
            if !v.is_empty() { return Some(v); }
        }
    }
    None
}

// ─── APPLY ───────────────────────────────────────────

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ApplySelection {
    pub source: String,
    pub project_ids: Vec<String>,
    pub mcp_ids: Vec<String>,
    pub subagent_ids: Vec<String>,
    pub slash_command_ids: Vec<String>,
    pub global_config: bool,
    pub settings: bool,
    pub keybindings: bool,
    pub dry_run: bool,
    /// Remapeo de paths: `project_id` (folder name) → nueva ruta local.
    /// Si está presente, al copiar el proyecto se renombra la carpeta para
    /// que apunte a la nueva ruta (convención Claude Code).
    #[serde(default)]
    pub project_remaps: std::collections::HashMap<String, String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ApplyResult {
    pub applied: Vec<String>,
    pub skipped: Vec<String>,
    pub errors: Vec<String>,
    pub dry_run: bool,
}

#[tauri::command]
pub async fn import_apply(selection: ApplySelection) -> Result<ApplyResult, String> {
    let mut result = ApplyResult {
        applied: vec![],
        skipped: vec![],
        errors: vec![],
        dry_run: selection.dry_run,
    };

    let source = PathBuf::from(&selection.source);
    if !source.exists() {
        return Err(format!("source no existe: {}", source.display()));
    }

    // Destino: $XDG_DATA_HOME/lumen/imported/ — no pisa el ~/.claude actual del usuario
    let dest_root = match dirs::data_local_dir() {
        Some(d) => d.join("lumen").join("imported"),
        None => return Err("no se pudo resolver data_local_dir".into()),
    };

    if !selection.dry_run {
        if let Err(e) = fs::create_dir_all(&dest_root) {
            return Err(format!("no se pudo crear destino: {}", e));
        }
    }

    // Proyectos (con remap si existe)
    for pid in &selection.project_ids {
        let src = source.join("projects").join(pid);
        // Si el usuario remapeó este proyecto, calculamos el folder name nuevo
        // siguiendo la convención Claude Code: /home/user/foo → -home-user-foo.
        let (dst_folder, remap_note) = match selection.project_remaps.get(pid) {
            Some(new_path) => {
                let new_folder = path_to_claude_folder(new_path);
                (new_folder, Some(format!(" (→ {})", new_path)))
            }
            None => (pid.clone(), None),
        };
        let dst = dest_root.join("projects").join(&dst_folder);
        let label = format!("project:{}{}", pid, remap_note.unwrap_or_default());
        match copy_or_plan(&src, &dst, selection.dry_run) {
            Ok(_) => result.applied.push(label),
            Err(e) => result.errors.push(format!("{}: {}", label, e)),
        }
    }

    // Subagents
    for sid in &selection.subagent_ids {
        let src = source.join("agents").join(format!("{}.md", sid));
        let dst = dest_root.join("agents").join(format!("{}.md", sid));
        let label = format!("subagent:{}", sid);
        match copy_or_plan(&src, &dst, selection.dry_run) {
            Ok(_) => result.applied.push(label),
            Err(e) => result.errors.push(format!("{}: {}", label, e)),
        }
    }

    // Slash commands
    for cid in &selection.slash_command_ids {
        let src = source.join("commands").join(format!("{}.md", cid));
        let dst = dest_root.join("commands").join(format!("{}.md", cid));
        let label = format!("slash_command:{}", cid);
        match copy_or_plan(&src, &dst, selection.dry_run) {
            Ok(_) => result.applied.push(label),
            Err(e) => result.errors.push(format!("{}: {}", label, e)),
        }
    }

    // Settings
    if selection.settings {
        let src = source.join("settings.json");
        let dst = dest_root.join("settings.json");
        match copy_or_plan(&src, &dst, selection.dry_run) {
            Ok(_) => result.applied.push("settings.json".into()),
            Err(e) => result.errors.push(format!("settings: {}", e)),
        }
    }

    // Keybindings
    if selection.keybindings {
        let src = source.join("keybindings.json");
        let dst = dest_root.join("keybindings.json");
        match copy_or_plan(&src, &dst, selection.dry_run) {
            Ok(_) => result.applied.push("keybindings.json".into()),
            Err(e) => result.errors.push(format!("keybindings: {}", e)),
        }
    }

    // MCPs + global config — por ahora sólo dejamos copia del config.
    // La aplicación real (registrar MCPs en Lumen) depende del store interno
    // y la hacemos en una iteración posterior cuando conectemos con mcps_toggle.
    if selection.global_config {
        let candidates = [home().join(".claude.json"), source.join("config.json")];
        let mut done = false;
        for c in &candidates {
            if c.exists() {
                let dst = dest_root.join("config.json");
                match copy_or_plan(c, &dst, selection.dry_run) {
                    Ok(_) => { result.applied.push("global_config".into()); done = true; break; }
                    Err(e) => result.errors.push(format!("config: {}", e)),
                }
            }
        }
        if !done && result.errors.is_empty() {
            result.skipped.push("global_config (no encontrado)".into());
        }
    }

    for mid in &selection.mcp_ids {
        // Placeholder — la aplicación real se conecta con mcps.rs en iter 2
        result.skipped.push(format!("mcp:{} (pendiente conectar a mcps_toggle)", mid));
    }

    Ok(result)
}

/// Convierte un path absoluto a la convención de carpeta que usa Claude Code
/// dentro de `~/.claude/projects/`. Ej: `/home/user/foo` → `-home-user-foo`.
fn path_to_claude_folder(abs_path: &str) -> String {
    let trimmed = abs_path.trim().trim_end_matches('/');
    // Sustituye `/` por `-`. El path absoluto empieza con `/`, así que queda `-home-...`
    trimmed.replace('/', "-")
}

fn copy_or_plan(src: &Path, dst: &Path, dry: bool) -> Result<(), String> {
    if !src.exists() { return Err(format!("source no existe: {}", src.display())); }
    if dry { return Ok(()); }
    if let Some(parent) = dst.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    if src.is_dir() {
        copy_dir_recursive(src, dst)
    } else {
        fs::copy(src, dst).map(|_| ()).map_err(|e| e.to_string())
    }
}

// ─── Soporte para lumen-export.tar.gz ─────────────
fn extract_export_archive(archive: &Path) -> Result<PathBuf, String> {
    if !archive.exists() {
        return Err(format!("archivo no existe: {}", archive.display()));
    }
    use flate2::read::GzDecoder;
    use std::io::Read;
    // Dir de extracción estable por archivo (hash del path + mtime)
    let meta = fs::metadata(archive).map_err(|e| e.to_string())?;
    let mtime = meta.modified().ok()
        .and_then(|m| m.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_secs()).unwrap_or(0);
    let stem = archive.file_stem().and_then(|s| s.to_str()).unwrap_or("export");
    let dest = std::env::temp_dir().join(format!("lumen-import-{}-{}", stem, mtime));

    // Si ya existe (mismo mtime), lo reutilizamos
    if !dest.join(".claude").exists() {
        fs::create_dir_all(&dest).map_err(|e| e.to_string())?;
        let file = fs::File::open(archive).map_err(|e| e.to_string())?;
        let mut buf = Vec::new();
        GzDecoder::new(file).read_to_end(&mut buf).map_err(|e| format!("gunzip: {}", e))?;
        let mut tar_arc = tar::Archive::new(&buf[..]);
        tar_arc.unpack(&dest).map_err(|e| format!("untar: {}", e))?;
    }

    // El export incluye `.claude/` en la raíz
    let claude_dir = dest.join(".claude");
    if !claude_dir.exists() {
        return Err("archivo no contiene carpeta .claude/".into());
    }
    Ok(claude_dir)
}

// ─── Detección de medios externos ─────────────────
fn detect_external_claude_dirs() -> Vec<String> {
    let mut out = vec![];
    let username = std::env::var("USER").unwrap_or_else(|_| "user".into());

    // Rutas típicas donde GNOME/KDE/systemd montan medios removibles
    let mount_roots = [
        format!("/media/{}", username),
        "/media".to_string(),
        format!("/run/media/{}", username),
        format!("/home/{}/Descargas", username),
        format!("/home/{}/Downloads", username),
    ];

    for root in &mount_roots {
        let root_path = Path::new(root);
        if !root_path.is_dir() { continue; }

        // Caso A: lumen-export.tar.gz directamente en el root
        for name in &["lumen-export.tar.gz", "lumen-export.tgz"] {
            let tgz = root_path.join(name);
            if tgz.is_file() {
                out.push(tgz.to_string_lossy().to_string());
            }
        }

        // Escanea primer nivel de cada mount point
        if let Ok(entries) = fs::read_dir(root_path) {
            for entry in entries.flatten() {
                let media = entry.path();

                // Caso B: el archivo es .tar.gz/.tgz con nombre lumen-export
                if media.is_file() {
                    if let Some(name) = media.file_name().and_then(|s| s.to_str()) {
                        if (name.starts_with("lumen-export") || name.starts_with("claude-export"))
                            && (name.ends_with(".tar.gz") || name.ends_with(".tgz"))
                        {
                            out.push(media.to_string_lossy().to_string());
                        }
                    }
                    continue;
                }

                if !media.is_dir() { continue; }

                // Caso C: el medio ES la carpeta .claude
                if media.file_name().and_then(|s| s.to_str()) == Some(".claude") {
                    if looks_like_claude_dir(&media) {
                        out.push(media.to_string_lossy().to_string());
                    }
                    continue;
                }

                // Caso D: el medio contiene una carpeta .claude o claude-backup
                for candidate_name in &[".claude", "claude", "claude-backup"] {
                    let candidate = media.join(candidate_name);
                    if candidate.is_dir() && looks_like_claude_dir(&candidate) {
                        out.push(candidate.to_string_lossy().to_string());
                    }
                }

                // Caso E: archivos lumen-export.tar.gz dentro de cada mount
                for name in &["lumen-export.tar.gz", "lumen-export.tgz"] {
                    let tgz = media.join(name);
                    if tgz.is_file() {
                        out.push(tgz.to_string_lossy().to_string());
                    }
                }
            }
        }
    }

    out.sort();
    out.dedup();
    out
}

fn looks_like_claude_dir(path: &Path) -> bool {
    // Heurística ligera: tiene `projects/` o algún `.jsonl` dentro, o config
    path.join("projects").is_dir()
        || path.join("settings.json").is_file()
        || path.join("agents").is_dir()
}

fn copy_dir_recursive(src: &Path, dst: &Path) -> Result<(), String> {
    fs::create_dir_all(dst).map_err(|e| e.to_string())?;
    for entry in fs::read_dir(src).map_err(|e| e.to_string())? {
        let entry = entry.map_err(|e| e.to_string())?;
        let path = entry.path();
        let name = match path.file_name() { Some(n) => n, None => continue };
        let target = dst.join(name);
        if path.is_dir() {
            copy_dir_recursive(&path, &target)?;
        } else {
            fs::copy(&path, &target).map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}
