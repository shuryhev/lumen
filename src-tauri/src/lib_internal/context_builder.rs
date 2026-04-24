//! Construye el bloque <lumen_context>...</lumen_context> con proyecto activo +
//! archivos seleccionados. Equivalente al contextBuilder del server Express.
use std::fs;
use std::path::{Path, PathBuf};

const MAX_FILE_BYTES: u64 = 32 * 1024;
const MAX_TOTAL_BYTES: usize = 150 * 1024;

const TEXT_EXT: &[&str] = &[
    "js","jsx","ts","tsx","mjs","cjs","py","rb","go","rs",
    "html","css","scss","json","yaml","yml","toml","md","sh","sql","txt",
];

pub struct ProjectRef<'a> {
    pub name: &'a str,
    pub path: &'a str,
    pub kind: &'a str,
}

pub fn build(project: Option<ProjectRef<'_>>, selected: &[String]) -> String {
    let project = match project { Some(p) => p, None => return String::new() };

    let mut out = format!(
        "<lumen_context>\n<active_project name=\"{}\" path=\"{}\" type=\"{}\"/>\n",
        esc(project.name), esc(project.path), esc(project.kind),
    );

    let project_root = PathBuf::from(project.path);
    let canon_root = fs::canonicalize(&project_root).unwrap_or_else(|_| project_root.clone());
    let mut total = 0usize;

    for f in selected {
        if f.is_empty() { continue; }
        let resolved = match fs::canonicalize(f) {
            Ok(p) => p,
            Err(_) => continue,
        };
        if !resolved.starts_with(&canon_root) { continue; }

        let ext = resolved.extension().and_then(|s| s.to_str()).unwrap_or("").to_lowercase();
        if !ext.is_empty() && !TEXT_EXT.contains(&ext.as_str()) { continue; }

        let meta = match fs::metadata(&resolved) { Ok(m) => m, Err(_) => continue };
        if !meta.is_file() { continue; }

        let slice_len = (meta.len().min(MAX_FILE_BYTES)) as usize;
        if total + slice_len > MAX_TOTAL_BYTES { break; }

        let content = fs::read_to_string(&resolved).unwrap_or_default();
        let truncated: String = content.chars().take(MAX_FILE_BYTES as usize).collect();

        let rel = resolved.strip_prefix(&canon_root)
            .unwrap_or(Path::new(&resolved))
            .to_string_lossy()
            .to_string();
        out.push_str(&format!("<file path=\"{}\">\n{}\n</file>\n", esc(&rel), truncated));
        total += slice_len;
    }
    out.push_str("</lumen_context>\n");
    out
}

fn esc(s: &str) -> String {
    s.replace('&', "&amp;")
     .replace('"', "&quot;")
     .replace('<', "&lt;")
     .replace('>', "&gt;")
}
