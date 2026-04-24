//! Equivalente a server/routes/activity.js — log JSON append-only.
use chrono::Utc;
use once_cell::sync::Lazy;
use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::PathBuf;
use uuid::Uuid;

const MAX_ENTRIES: usize = 500;

static LOG_FILE: Lazy<Mutex<PathBuf>> = Lazy::new(|| {
    let dir = dirs::data_local_dir()
        .unwrap_or_else(|| PathBuf::from("/tmp"))
        .join("lumen");
    fs::create_dir_all(&dir).ok();
    Mutex::new(dir.join("activity.log"))
});

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct ActivityEntry {
    pub id: String,
    pub ts: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub project: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub target: Option<String>,
    pub level: String,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct ActivityResp {
    pub entries: Vec<ActivityEntry>,
    pub total: usize,
}

pub fn append_activity(
    kind: &str,
    message: &str,
    project: Option<String>,
    target: Option<String>,
    level: Option<&str>,
) -> std::io::Result<()> {
    let entry = ActivityEntry {
        id: format!("{}{}", Utc::now().timestamp_millis(), &Uuid::new_v4().to_string()[..4]),
        ts: Utc::now().to_rfc3339(),
        kind: kind.into(),
        message: message.into(),
        project,
        target,
        level: level.unwrap_or("info").into(),
    };
    let file = LOG_FILE.lock().clone();
    let json = serde_json::to_string(&entry)?;
    let mut f = OpenOptions::new().create(true).append(true).open(&file)?;
    writeln!(f, "{}", json)?;

    // Trim if exceeding MAX_ENTRIES
    if let Ok(all) = read_all() {
        if all.len() > MAX_ENTRIES {
            let keep = &all[all.len() - MAX_ENTRIES..];
            let serialized: String = keep.iter().map(|e| {
                serde_json::to_string(e).unwrap_or_default() + "\n"
            }).collect();
            fs::write(&file, serialized).ok();
        }
    }
    Ok(())
}

fn read_all() -> std::io::Result<Vec<ActivityEntry>> {
    let file = LOG_FILE.lock().clone();
    if !file.exists() { return Ok(vec![]); }
    let s = fs::read_to_string(&file)?;
    Ok(s.lines()
        .filter_map(|l| serde_json::from_str(l).ok())
        .collect())
}

#[tauri::command]
pub async fn activity_list(limit: Option<usize>, project: Option<String>) -> Result<ActivityResp, String> {
    let lim = limit.unwrap_or(100).min(MAX_ENTRIES);
    let all = read_all().map_err(|e| e.to_string())?;
    let mut entries: Vec<_> = all.into_iter().rev().collect();
    if let Some(p) = project {
        entries.retain(|e| e.project.as_deref() == Some(p.as_str()));
    }
    let total = entries.len();
    entries.truncate(lim);
    Ok(ActivityResp { entries, total })
}

#[tauri::command]
pub async fn activity_append(
    r#type: String,
    message: String,
    project: Option<String>,
    target: Option<String>,
    level: Option<String>,
) -> Result<(), String> {
    append_activity(
        &r#type,
        &message,
        project,
        target,
        level.as_deref(),
    ).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn activity_clear() -> Result<(), String> {
    let file = LOG_FILE.lock().clone();
    fs::write(&file, "").map_err(|e| e.to_string())
}
