//! Captura de pantalla nativa + selector de área.
//! Delega a `gnome-screenshot` que ya existe en el stack Ubuntu/Lumen.

use std::path::PathBuf;
use serde::Serialize;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ShotResult {
    pub path: String,
    pub ok: bool,
    pub width: u32,
    pub height: u32,
}

fn default_path() -> PathBuf {
    let dir = std::env::temp_dir();
    let ts = chrono::Utc::now().format("%Y%m%d-%H%M%S");
    dir.join(format!("lumen-shot-{}.png", ts))
}

fn probe_dimensions(path: &std::path::Path) -> (u32, u32) {
    // Intento leer cabecera PNG para dimensiones
    if let Ok(bytes) = std::fs::read(path) {
        if bytes.len() >= 24 && &bytes[0..8] == b"\x89PNG\r\n\x1a\n" {
            let w = u32::from_be_bytes([bytes[16], bytes[17], bytes[18], bytes[19]]);
            let h = u32::from_be_bytes([bytes[20], bytes[21], bytes[22], bytes[23]]);
            return (w, h);
        }
    }
    (0, 0)
}

/// Captura la pantalla completa a un PNG.
#[tauri::command]
pub async fn screenshot_full(path: Option<String>) -> Result<ShotResult, String> {
    let out = path.map(PathBuf::from).unwrap_or_else(default_path);
    let status = tokio::process::Command::new("gnome-screenshot")
        .arg("--file").arg(&out)
        .status().await
        .map_err(|e| format!("gnome-screenshot spawn: {}", e))?;
    if !status.success() {
        return Err("gnome-screenshot failed".into());
    }
    let (w, h) = probe_dimensions(&out);
    Ok(ShotResult {
        path: out.to_string_lossy().to_string(),
        ok: true,
        width: w,
        height: h,
    })
}

/// Captura un área seleccionada por el usuario con el selector nativo.
#[tauri::command]
pub async fn screenshot_area(path: Option<String>) -> Result<ShotResult, String> {
    let out = path.map(PathBuf::from).unwrap_or_else(default_path);
    let status = tokio::process::Command::new("gnome-screenshot")
        .arg("--area")
        .arg("--file").arg(&out)
        .status().await
        .map_err(|e| format!("gnome-screenshot spawn: {}", e))?;
    if !status.success() {
        return Err("cancelled or failed".into());
    }
    if !out.exists() {
        return Err("cancelled".into());
    }
    let (w, h) = probe_dimensions(&out);
    Ok(ShotResult {
        path: out.to_string_lossy().to_string(),
        ok: true,
        width: w,
        height: h,
    })
}
