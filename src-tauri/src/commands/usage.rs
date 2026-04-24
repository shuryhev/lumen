//! Equivalente a server/routes/usage.js — lee ~/.claude/projects/*/*.jsonl y
//! agrega tokens procesados (raw) y billables en una ventana de tiempo.
use crate::lib_internal::paths::home;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;

const DEFAULT_WINDOW_MS: i64 = 5 * 60 * 60 * 1000;

#[derive(Debug, Default, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Totals {
    pub input: u64,
    pub output: u64,
    pub cache_read: u64,
    pub cache_write: u64,
    pub events: u64,
    pub last_ts: i64,
    pub billed: u64,
    pub raw: u64,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UsageResp {
    pub available: bool,
    pub window_ms: Option<i64>,
    pub since: Option<String>,
    pub now: String,
    pub totals: Totals,
    pub billed: u64,
    pub raw: u64,
    pub per_project: HashMap<String, Totals>,
}

#[tauri::command]
pub async fn usage_claude(window: Option<String>) -> UsageResp {
    let projects_dir = home().join(".claude").join("projects");
    let now_ms = chrono::Utc::now().timestamp_millis();

    if !projects_dir.exists() {
        return UsageResp {
            available: false,
            window_ms: None,
            since: None,
            now: chrono::Utc::now().to_rfc3339(),
            totals: Totals::default(),
            billed: 0,
            raw: 0,
            per_project: HashMap::new(),
        };
    }

    let window_ms = window.as_deref().map(parse_window).unwrap_or(DEFAULT_WINDOW_MS);
    let cutoff = now_ms - window_ms;

    let mut total = Totals::default();
    let mut per_project: HashMap<String, Totals> = HashMap::new();

    if let Ok(entries) = fs::read_dir(&projects_dir) {
        for entry in entries.flatten() {
            let dir = entry.path();
            if !dir.is_dir() { continue; }
            let proj_name = dir.file_name().and_then(|s| s.to_str()).unwrap_or("").to_string();
            if proj_name.is_empty() { continue; }
            let proj_display = proj_name.trim_start_matches('-').replace('-', "/");

            let files = match fs::read_dir(&dir) {
                Ok(fs) => fs,
                Err(_) => continue,
            };
            let mut proj_total = Totals::default();
            for f in files.flatten() {
                let path = f.path();
                if path.extension().and_then(|s| s.to_str()) != Some("jsonl") { continue; }
                // mtime filter: si el archivo no se ha tocado desde cutoff, saltar
                if let Ok(m) = fs::metadata(&path) {
                    if let Ok(mtime) = m.modified() {
                        if let Ok(mt_dur) = mtime.duration_since(std::time::UNIX_EPOCH) {
                            if (mt_dur.as_millis() as i64) < cutoff { continue; }
                        }
                    }
                }
                sum_file(&path, cutoff, &mut proj_total);
            }
            if proj_total.events > 0 {
                proj_total.billed = proj_total.input + proj_total.output + proj_total.cache_write;
                proj_total.raw = proj_total.billed + proj_total.cache_read;
                add_into(&mut total, &proj_total);
                per_project.insert(proj_display, proj_total);
            }
        }
    }

    total.billed = total.input + total.output + total.cache_write;
    total.raw = total.billed + total.cache_read;

    UsageResp {
        available: true,
        window_ms: Some(window_ms),
        since: Some(chrono::DateTime::<chrono::Utc>::from_timestamp_millis(cutoff).unwrap().to_rfc3339()),
        now: chrono::Utc::now().to_rfc3339(),
        billed: total.billed,
        raw: total.raw,
        totals: total,
        per_project,
    }
}

fn sum_file(path: &PathBuf, cutoff: i64, totals: &mut Totals) {
    let content = match fs::read_to_string(path) {
        Ok(s) => s,
        Err(_) => return,
    };
    for line in content.lines() {
        if line.is_empty() { continue; }
        let ev: serde_json::Value = match serde_json::from_str(line) {
            Ok(v) => v,
            Err(_) => continue,
        };
        let usage = ev.get("message").and_then(|m| m.get("usage"))
            .or_else(|| ev.get("usage"));
        let usage = match usage { Some(u) => u, None => continue };

        let ts_ms = ev.get("timestamp").and_then(|t| t.as_str())
            .and_then(|s| chrono::DateTime::parse_from_rfc3339(s).ok())
            .map(|d| d.timestamp_millis()).unwrap_or(0);
        if ts_ms > 0 && ts_ms < cutoff { continue; }

        let get_u = |k: &str| usage.get(k).and_then(|v| v.as_u64()).unwrap_or(0);
        totals.input       += get_u("input_tokens");
        totals.output      += get_u("output_tokens");
        totals.cache_read  += get_u("cache_read_input_tokens");
        totals.cache_write += get_u("cache_creation_input_tokens");
        totals.events += 1;
        if ts_ms > totals.last_ts { totals.last_ts = ts_ms; }
    }
}

fn add_into(a: &mut Totals, b: &Totals) {
    a.input += b.input;
    a.output += b.output;
    a.cache_read += b.cache_read;
    a.cache_write += b.cache_write;
    a.events += b.events;
    if b.last_ts > a.last_ts { a.last_ts = b.last_ts; }
}

fn parse_window(s: &str) -> i64 {
    let (num, unit) = s.split_at(s.len().saturating_sub(1));
    let n: i64 = num.parse().unwrap_or(5);
    match unit {
        "h" => n * 3_600_000,
        "m" => n * 60_000,
        _ => DEFAULT_WINDOW_MS,
    }
}
