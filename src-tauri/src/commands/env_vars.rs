//! Equivalente a server/routes/env.js — gestor de .env con enmascarado.
use crate::lib_internal::paths::validate_project_path;
use crate::lib_internal::audit;
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::fs;
use std::path::Path;

#[derive(Debug, Serialize, Deserialize)]
pub struct EnvVar {
    pub key: String,
    #[serde(rename = "hasValue")]
    pub has_value: bool,
    pub display: String,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct EnvFile {
    pub exists: bool,
    pub vars: Vec<EnvVar>,
}

fn parse_env(content: &str) -> Vec<(String, String)> {
    content.lines()
        .filter_map(|l| {
            let l = l.trim();
            if l.is_empty() || l.starts_with('#') || !l.contains('=') { return None; }
            let (k, v) = l.split_once('=')?;
            let key = k.trim().to_string();
            if key.is_empty() { return None; }
            let raw = v.trim();
            let value = raw.trim_start_matches(|c| c == '"' || c == '\'')
                .trim_end_matches(|c| c == '"' || c == '\'')
                .to_string();
            Some((key, value))
        })
        .collect()
}

fn serialize_env(vars: &[(String, String)]) -> String {
    let mut s = vars.iter()
        .map(|(k, v)| format!("{}={}", k, v))
        .collect::<Vec<_>>()
        .join("\n");
    s.push('\n');
    s
}

#[tauri::command]
pub async fn get_env(project: String) -> Result<EnvFile, String> {
    if !validate_project_path(&project) { return Err("invalid path".into()); }
    let env_path = Path::new(&project).join(".env");
    if !env_path.exists() { return Ok(EnvFile { exists: false, vars: vec![] }); }
    let content = fs::read_to_string(&env_path).map_err(|e| e.to_string())?;
    let vars = parse_env(&content).into_iter().map(|(key, value)| EnvVar {
        key,
        has_value: !value.is_empty(),
        display: if value.is_empty() { "".into() } else { "••••••••".into() },
    }).collect();
    Ok(EnvFile { exists: true, vars })
}

#[tauri::command]
pub async fn reveal_env(project: String, key: String) -> Result<String, String> {
    if !validate_project_path(&project) || key.is_empty() { return Err("invalid".into()); }
    // Audit: revelar un valor secreto es sensible
    audit::log("env", "reveal", json!({"project": &project, "key": &key}));
    let env_path = Path::new(&project).join(".env");
    if !env_path.exists() { return Err("no .env".into()); }
    let content = fs::read_to_string(&env_path).map_err(|e| e.to_string())?;
    parse_env(&content).into_iter()
        .find(|(k, _)| k == &key)
        .map(|(_, v)| v)
        .ok_or_else(|| "key not found".into())
}

#[tauri::command]
pub async fn save_env(project: String, key: String, value: String) -> Result<(), String> {
    if !validate_project_path(&project) || key.is_empty() { return Err("invalid".into()); }
    audit::log("env", "save", json!({"project": &project, "key": &key, "value_len": value.len()}));
    let env_path = Path::new(&project).join(".env");
    if let Some(parent) = env_path.parent() {
        fs::create_dir_all(parent).ok();
    }
    let mut vars = if env_path.exists() {
        parse_env(&fs::read_to_string(&env_path).map_err(|e| e.to_string())?)
    } else { vec![] };
    if let Some(entry) = vars.iter_mut().find(|(k, _)| k == &key) {
        entry.1 = value;
    } else {
        vars.push((key, value));
    }
    fs::write(&env_path, serialize_env(&vars)).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn delete_env(project: String, key: String) -> Result<(), String> {
    if !validate_project_path(&project) || key.is_empty() { return Err("invalid".into()); }
    audit::log("env", "delete", json!({"project": &project, "key": &key}));
    let env_path = Path::new(&project).join(".env");
    if !env_path.exists() { return Err("no .env".into()); }
    let vars: Vec<_> = parse_env(&fs::read_to_string(&env_path).map_err(|e| e.to_string())?)
        .into_iter()
        .filter(|(k, _)| k != &key)
        .collect();
    fs::write(&env_path, serialize_env(&vars)).map_err(|e| e.to_string())
}
