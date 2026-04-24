//! Equivalente a server/routes/projects.js
//! Escanea el sistema buscando proyectos por markers y drafts recientes.
use crate::lib_internal::paths::home;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::SystemTime;

const PROJECT_MARKERS: &[&str] = &[
    "package.json", "requirements.txt", "pyproject.toml",
    "Cargo.toml", "go.mod", "Makefile", "composer.json",
    ".git", "index.html", "main.py", "app.py", "index.js",
    "main.js", "app.js", "main.ts", "index.ts",
    "README.md", "readme.md", "Readme.md",
    ".env", ".env.example",
];

const SKIP_DIRS: &[&str] = &[
    "node_modules", "__pycache__", ".git", "dist", "build",
    "target", ".cache", "vendor", "venv", ".venv", ".npm",
    ".cargo", "snap", ".local", ".config", ".mozilla", ".vscode",
    "Descargas", "Downloads", "Desktop", "Escritorio", "Music",
    "Pictures", "Videos", "Imágenes", "Música", "Vídeos",
    "Plantillas", "Público", "Documentos", "Documents",
];

#[derive(Debug, Serialize, Deserialize)]
pub struct EnvCount {
    pub total: usize,
    pub configured: usize,
    pub missing: usize,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct Project {
    pub name: String,
    pub path: String,
    #[serde(rename = "type")]
    pub kind: String,
    #[serde(rename = "lastModified")]
    pub last_modified: Option<String>,
    #[serde(rename = "recentFiles")]
    pub recent_files: Vec<String>,
    pub env: EnvCount,
}

#[tauri::command]
pub async fn list_projects() -> Vec<Project> {
    let h = home();
    let scan_dirs: Vec<PathBuf> = [
        "projects", "Projects", "code", "Code", "dev", "Dev",
        "workspace", "Documents", "Documentos", "Escritorio", "Desktop",
    ]
    .iter()
    .map(|d| h.join(d))
    .chain(std::iter::once(h.clone()))
    .collect();

    let mut seen = std::collections::HashSet::new();
    let mut out = Vec::new();

    for scan in &scan_dirs {
        if !scan.exists() { continue; }
        let is_home = scan == &h;
        let entries = match fs::read_dir(scan) {
            Ok(e) => e,
            Err(_) => continue,
        };
        for entry in entries.flatten() {
            let path = entry.path();
            if !path.is_dir() { continue; }
            let name = path.file_name().and_then(|s| s.to_str()).unwrap_or("");
            if name.starts_with('.') || SKIP_DIRS.contains(&name) { continue; }
            if !seen.insert(path.clone()) { continue; }

            if is_project(&path) {
                out.push(build_project(&path, "generic"));
            } else if is_home && is_draft(&path) {
                out.push(build_project(&path, "draft"));
            }
        }
    }

    out.sort_by(|a, b| b.last_modified.cmp(&a.last_modified));
    out
}

fn is_project(dir: &Path) -> bool {
    PROJECT_MARKERS.iter().any(|m| dir.join(m).exists())
}

fn is_draft(dir: &Path) -> bool {
    // Directorio reciente (<7 días) y con pocos archivos
    let meta = match fs::metadata(dir) { Ok(m) => m, Err(_) => return false };
    let mtime = match meta.modified() { Ok(t) => t, Err(_) => return false };
    let week_ago = SystemTime::now().checked_sub(std::time::Duration::from_secs(7 * 24 * 3600));
    if let Some(ago) = week_ago {
        if mtime < ago { return false; }
    }
    let count = match fs::read_dir(dir) {
        Ok(entries) => entries.count(),
        Err(_) => return false,
    };
    count < 30
}

fn get_project_type(dir: &Path) -> &'static str {
    if dir.join("package.json").exists() {
        if let Ok(s) = fs::read_to_string(dir.join("package.json")) {
            if let Ok(v) = serde_json::from_str::<serde_json::Value>(&s) {
                let has_dep = |name: &str| -> bool {
                    v.get("dependencies").and_then(|d| d.get(name)).is_some()
                        || v.get("devDependencies").and_then(|d| d.get(name)).is_some()
                };
                if has_dep("next") { return "next"; }
                if has_dep("react") { return "react"; }
                if has_dep("vue") { return "vue"; }
            }
        }
        return "node";
    }
    if dir.join("requirements.txt").exists() || dir.join("pyproject.toml").exists() {
        return "python";
    }
    if dir.join("Cargo.toml").exists() { return "rust"; }
    if dir.join("go.mod").exists() { return "go"; }
    "generic"
}

fn count_env(dir: &Path) -> EnvCount {
    let envp = dir.join(".env");
    if !envp.exists() {
        return EnvCount { total: 0, configured: 0, missing: 0 };
    }
    let s = match fs::read_to_string(&envp) {
        Ok(s) => s,
        Err(_) => return EnvCount { total: 0, configured: 0, missing: 0 },
    };
    let lines: Vec<&str> = s.lines()
        .filter(|l| !l.trim().is_empty() && !l.trim_start().starts_with('#') && l.contains('='))
        .collect();
    let total = lines.len();
    let configured = lines.iter().filter(|l| {
        let rhs = l.split_once('=').map(|(_, v)| v.trim()).unwrap_or("");
        let stripped = rhs.trim_start_matches(|c| c == '"' || c == '\'')
                         .trim_end_matches(|c| c == '"' || c == '\'');
        !stripped.is_empty()
    }).count();
    EnvCount { total, configured, missing: total - configured }
}

fn recent_files(dir: &Path) -> Vec<String> {
    let entries = match fs::read_dir(dir) { Ok(e) => e, Err(_) => return vec![] };
    let mut files: Vec<(String, SystemTime)> = entries.flatten()
        .filter_map(|e| {
            let path = e.path();
            if !path.is_file() { return None; }
            let name = path.file_name()?.to_str()?.to_string();
            if name.starts_with('.') { return None; }
            let mt = fs::metadata(&path).ok()?.modified().ok()?;
            Some((name, mt))
        })
        .collect();
    files.sort_by(|a, b| b.1.cmp(&a.1));
    files.into_iter().take(3).map(|(n, _)| n).collect()
}

fn build_project(dir: &Path, kind_override: &str) -> Project {
    let kind = if kind_override == "draft" { "draft".to_string() }
               else { get_project_type(dir).to_string() };
    let last_modified = fs::metadata(dir).ok()
        .and_then(|m| m.modified().ok())
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| chrono::DateTime::<chrono::Utc>::from_timestamp(d.as_secs() as i64, 0).unwrap().to_rfc3339());
    Project {
        name: dir.file_name().unwrap_or_default().to_string_lossy().to_string(),
        path: dir.to_string_lossy().to_string(),
        kind,
        last_modified,
        recent_files: recent_files(dir),
        env: count_env(dir),
    }
}
