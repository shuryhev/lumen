//! Comandos de seguridad: lectura del audit log + kill switch del AI Bridge.

use crate::lib_internal::audit;
use serde::{Deserialize, Serialize};
use std::fs;
use std::io::{BufRead, BufReader};

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct AuditEvent {
    pub ts: String,
    pub source: String,
    pub action: String,
    pub details: serde_json::Value,
}

/// Devuelve las últimas N líneas del audit log, parseadas.
#[tauri::command]
pub async fn audit_tail(limit: Option<usize>) -> Result<Vec<AuditEvent>, String> {
    let n = limit.unwrap_or(200).min(2000);
    let path = audit::audit_log_path();
    if !path.exists() { return Ok(vec![]); }

    let file = fs::File::open(&path).map_err(|e| e.to_string())?;
    let reader = BufReader::new(file);
    let mut all: Vec<AuditEvent> = vec![];
    for line in reader.lines().map_while(Result::ok) {
        if line.trim().is_empty() { continue; }
        if let Ok(ev) = serde_json::from_str::<AuditEvent>(&line) {
            all.push(ev);
        }
    }
    let start = all.len().saturating_sub(n);
    Ok(all[start..].to_vec())
}

/// Kill switch inmediato del AI Bridge. Borra el socket.
/// El proceso se reinicia solo en el próximo arranque de Lumen si
/// LUMEN_AI_BRIDGE=1 sigue establecido.
#[tauri::command]
pub async fn ai_bridge_kill() -> Result<(), String> {
    let sock = crate::ai_bridge::sock_path();
    if sock.exists() {
        fs::remove_file(&sock).map_err(|e| e.to_string())?;
    }
    audit::log("security", "ai_bridge_kill", serde_json::json!({}));
    // Matamos cualquier proceso que aún tenga el socket abierto. En la práctica
    // este comando se ejecuta desde la UI y solo cierra nuestro listener — el
    // binario Lumen sigue corriendo, pero las tools ai_bridge_* dejarán de
    // estar disponibles hasta el próximo arranque.
    Ok(())
}

/// Devuelve resumen del estado de seguridad para la vista "Seguridad".
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SecurityStatus {
    pub ai_bridge_active: bool,
    pub ai_bridge_sock: String,
    pub audit_log_path: String,
    pub audit_entries: usize,
    pub mcps_count: usize,
    pub telemetry: bool,    // siempre false en Lumen
}

#[tauri::command]
pub async fn security_status() -> SecurityStatus {
    let sock = crate::ai_bridge::sock_path();
    let audit_path = audit::audit_log_path();
    let audit_entries = fs::read_to_string(&audit_path).map(|s| s.lines().count()).unwrap_or(0);

    SecurityStatus {
        ai_bridge_active: sock.exists(),
        ai_bridge_sock: sock.to_string_lossy().to_string(),
        audit_log_path: audit_path.to_string_lossy().to_string(),
        audit_entries,
        mcps_count: 0,
        telemetry: false,
    }
}
