//! Equivalente a server/routes/files.js — tree + read acotado al sandbox.
use crate::lib_internal::paths::validate_project_path;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};

const MAX_FILE_BYTES: u64 = 256 * 1024;
const MAX_DEPTH: usize = 6;

const SKIP: &[&str] = &[
    "node_modules", ".git", "__pycache__", "dist", "build",
    "target", ".cache", "vendor", "venv", ".venv", ".next",
    ".nuxt", "coverage", ".turbo", ".parcel-cache",
];

const TEXT_EXT: &[&str] = &[
    "js","jsx","ts","tsx","mjs","cjs","py","rb","go","rs","java","kt","swift",
    "c","cc","cpp","h","hpp","cs","php","html","htm","css","scss","sass","less",
    "json","yaml","yml","toml","ini","env","md","mdx","txt","sh","bash","zsh",
    "sql","graphql","xml","svg",
];

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Node {
    pub name: String,
    pub path: String,
    #[serde(rename = "type")]
    pub kind: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub size: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub children: Option<Vec<Node>>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct TreeResp {
    pub root: String,
    pub name: String,
    pub children: Vec<Node>,
}

#[tauri::command]
pub async fn files_tree(project: String) -> Result<TreeResp, String> {
    if !validate_project_path(&project) { return Err("invalid path".into()); }
    let root = PathBuf::from(&project);
    if !root.exists() { return Err("not found".into()); }
    let children = build_tree(&root, 0).unwrap_or_default();
    Ok(TreeResp {
        root: project.clone(),
        name: root.file_name().and_then(|s| s.to_str()).unwrap_or("").to_string(),
        children,
    })
}

fn build_tree(dir: &Path, depth: usize) -> Option<Vec<Node>> {
    if depth > MAX_DEPTH { return None; }
    let mut out = Vec::new();
    for entry in fs::read_dir(dir).ok()?.flatten() {
        let path = entry.path();
        let name = path.file_name()?.to_str()?.to_string();
        if name.starts_with('.') && name != ".env" { continue; }
        if SKIP.contains(&name.as_str()) { continue; }

        if path.is_dir() {
            let children = build_tree(&path, depth + 1).unwrap_or_default();
            out.push(Node {
                name,
                path: path.to_string_lossy().to_string(),
                kind: "dir".into(),
                size: None,
                children: Some(children),
            });
        } else if path.is_file() {
            let size = fs::metadata(&path).ok().map(|m| m.len()).unwrap_or(0);
            out.push(Node {
                name,
                path: path.to_string_lossy().to_string(),
                kind: "file".into(),
                size: Some(size),
                children: None,
            });
        }
    }
    out.sort_by(|a, b| {
        match (a.kind.as_str(), b.kind.as_str()) {
            ("dir", "file") => std::cmp::Ordering::Less,
            ("file", "dir") => std::cmp::Ordering::Greater,
            _ => a.name.to_lowercase().cmp(&b.name.to_lowercase()),
        }
    });
    Some(out)
}

#[derive(Debug, Serialize, Deserialize)]
pub struct FileContent {
    pub path: String,
    pub size: u64,
    pub content: String,
}

#[tauri::command]
pub async fn files_read(project: String, path: String) -> Result<FileContent, String> {
    if !validate_project_path(&project) || path.is_empty() {
        return Err("invalid params".into());
    }
    let resolved = std::fs::canonicalize(&path).map_err(|e| e.to_string())?;
    let project_resolved = std::fs::canonicalize(&project).map_err(|e| e.to_string())?;
    if !resolved.starts_with(&project_resolved) {
        return Err("outside project".into());
    }
    let ext = resolved.extension().and_then(|s| s.to_str()).unwrap_or("").to_lowercase();
    if !ext.is_empty() && !TEXT_EXT.contains(&ext.as_str()) {
        return Err(format!("not a text file ({})", ext));
    }
    let meta = fs::metadata(&resolved).map_err(|e| e.to_string())?;
    if meta.len() > MAX_FILE_BYTES {
        return Err(format!("file too large: {} bytes", meta.len()));
    }
    let content = fs::read_to_string(&resolved).map_err(|e| e.to_string())?;
    Ok(FileContent {
        path: resolved.to_string_lossy().to_string(),
        size: meta.len(),
        content,
    })
}
