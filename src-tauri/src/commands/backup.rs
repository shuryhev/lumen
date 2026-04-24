//! Equivalente a server/routes/backup.js — snapshots tar.gz por proyecto.
use crate::commands::activity::append_activity;
use crate::lib_internal::paths::validate_project_path;
use chrono::Utc;
use flate2::write::GzEncoder;
use flate2::Compression;
use serde::{Deserialize, Serialize};
use std::fs::{self, File};
use std::path::{Path, PathBuf};

const MAX_BACKUPS: usize = 50;

const EXCLUDES: &[&str] = &[
    "node_modules", ".git", ".lumen", "dist", "build",
    "__pycache__", "target",
];

fn backups_dir(project: &Path) -> PathBuf {
    project.join(".lumen").join("backups")
}

#[derive(Debug, Serialize, Deserialize)]
pub struct Snapshot {
    pub name: String,
    pub path: String,
    pub size: u64,
    pub mtime: u64,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct CreateBackupResp {
    pub ok: bool,
    pub file: String,
    pub path: String,
    pub size: u64,
}

#[tauri::command]
pub async fn backup_create(project: String, label: Option<String>) -> Result<CreateBackupResp, String> {
    if !validate_project_path(&project) { return Err("invalid project".into()); }
    let project_path = PathBuf::from(&project);
    if !project_path.exists() { return Err("project not found".into()); }

    let dir = backups_dir(&project_path);
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;

    let ts = Utc::now().format("%Y-%m-%dT%H-%M-%S-%3f").to_string();
    let safe_label = label.unwrap_or_else(|| "snapshot".into())
        .chars().filter(|c| c.is_alphanumeric() || *c == '_' || *c == '-').take(40).collect::<String>();
    let file_name = format!("{}-{}.tar.gz", ts, safe_label);
    let out_path = dir.join(&file_name);

    // Crear tar.gz en blocking task
    let project_path_cl = project_path.clone();
    let out_path_cl = out_path.clone();
    tokio::task::spawn_blocking(move || -> Result<(), String> {
        let file = File::create(&out_path_cl).map_err(|e| e.to_string())?;
        let enc = GzEncoder::new(file, Compression::default());
        let mut tar = tar::Builder::new(enc);
        let base = project_path_cl.file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("project");
        append_dir_filtered(&mut tar, &project_path_cl, base)
            .map_err(|e| e.to_string())?;
        tar.finish().map_err(|e| e.to_string())?;
        Ok(())
    }).await.map_err(|e| e.to_string())??;

    // Trim
    if let Ok(entries) = fs::read_dir(&dir) {
        let mut snaps: Vec<(PathBuf, std::time::SystemTime)> = entries.flatten()
            .filter(|e| e.file_name().to_string_lossy().ends_with(".tar.gz"))
            .filter_map(|e| {
                let p = e.path();
                let m = fs::metadata(&p).ok()?;
                let t = m.modified().ok()?;
                Some((p, t))
            })
            .collect();
        snaps.sort_by_key(|(_, t)| *t);
        while snaps.len() > MAX_BACKUPS {
            if let Some((old, _)) = snaps.first() {
                fs::remove_file(old).ok();
                snaps.remove(0);
            }
        }
    }

    let size = fs::metadata(&out_path).map(|m| m.len()).unwrap_or(0);
    append_activity(
        "backup",
        &format!("Snapshot creado · {}", file_name),
        Some(project.clone()),
        Some(out_path.to_string_lossy().to_string()),
        Some("info"),
    ).ok();

    Ok(CreateBackupResp {
        ok: true,
        file: file_name,
        path: out_path.to_string_lossy().to_string(),
        size,
    })
}

fn append_dir_filtered<W: std::io::Write>(
    tar: &mut tar::Builder<W>,
    dir: &Path,
    prefix: &str,
) -> std::io::Result<()> {
    for entry in fs::read_dir(dir)? {
        let entry = entry?;
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();
        if EXCLUDES.contains(&name.as_str()) { continue; }
        let archive_path = format!("{}/{}", prefix, name);
        if path.is_dir() {
            append_dir_filtered(tar, &path, &archive_path)?;
        } else if path.is_file() {
            let mut f = File::open(&path)?;
            let mut header = tar::Header::new_gnu();
            let meta = path.metadata()?;
            header.set_size(meta.len());
            header.set_mode(0o644);
            header.set_cksum();
            tar.append_data(&mut header, &archive_path, &mut f)?;
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn backup_list(project: String) -> Result<Vec<Snapshot>, String> {
    if !validate_project_path(&project) { return Err("invalid".into()); }
    let dir = backups_dir(&PathBuf::from(&project));
    if !dir.exists() { return Ok(vec![]); }
    let mut out: Vec<Snapshot> = fs::read_dir(&dir).map_err(|e| e.to_string())?
        .flatten()
        .filter(|e| e.file_name().to_string_lossy().ends_with(".tar.gz"))
        .filter_map(|e| {
            let path = e.path();
            let meta = fs::metadata(&path).ok()?;
            let mtime = meta.modified().ok()?
                .duration_since(std::time::UNIX_EPOCH).ok()?
                .as_millis() as u64;
            Some(Snapshot {
                name: e.file_name().to_string_lossy().to_string(),
                path: path.to_string_lossy().to_string(),
                size: meta.len(),
                mtime,
            })
        })
        .collect();
    out.sort_by_key(|s| std::cmp::Reverse(s.mtime));
    Ok(out)
}
