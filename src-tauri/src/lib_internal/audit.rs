//! Audit log append-only. Registra cada acción sensible del sistema
//! (invocación de tool del bridge, ejecución del shell-MCP, cambio
//! de permisos, modificación de paths fuera del proyecto) para que el
//! usuario siempre pueda auditar qué hizo Lumen.
//!
//! Formato: NDJSON (una línea JSON por evento) en `~/.lumen/audit.log`.
//! Rotación: cuando el archivo supera 5 MB, se renombra a audit.log.1 y
//! se abre uno nuevo. Mantiene últimos 5 rotados.

use std::fs;
use std::io::Write;
use std::path::PathBuf;
use parking_lot::Mutex;
use once_cell::sync::Lazy;

static AUDIT_LOCK: Lazy<Mutex<()>> = Lazy::new(|| Mutex::new(()));

pub fn audit_log_path() -> PathBuf {
    let home = dirs::home_dir().unwrap_or_else(|| PathBuf::from("/tmp"));
    home.join(".lumen").join("audit.log")
}

/// Registra un evento en el audit log.
///
/// `source`: de dónde viene ("ai_bridge", "shell_mcp", "env_save", ...)
/// `action`: qué acción ("click", "write_file", "exec", ...)
/// `details`: JSON opcional con detalles (target, args, etc.)
pub fn log(source: &str, action: &str, details: serde_json::Value) {
    let _guard = AUDIT_LOCK.lock();
    let path = audit_log_path();
    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }

    // Rotación simple si supera 5 MB
    if let Ok(meta) = fs::metadata(&path) {
        if meta.len() > 5 * 1024 * 1024 {
            rotate(&path);
        }
    }

    let ts = chrono::Utc::now().to_rfc3339();
    let event = serde_json::json!({
        "ts": ts,
        "source": source,
        "action": action,
        "details": details,
    });
    let line = match serde_json::to_string(&event) {
        Ok(s) => s,
        Err(_) => return,
    };

    if let Ok(mut f) = fs::OpenOptions::new().create(true).append(true).open(&path) {
        let _ = writeln!(f, "{}", line);
    }
}

fn rotate(path: &std::path::Path) {
    // Mueve .log.4 → .log.5 (descarta el más viejo), etc.
    for i in (1..5).rev() {
        let src = path.with_extension(format!("log.{}", i));
        let dst = path.with_extension(format!("log.{}", i + 1));
        if src.exists() { let _ = fs::rename(&src, &dst); }
    }
    let first_rotation = path.with_extension("log.1");
    let _ = fs::rename(path, &first_rotation);
}
