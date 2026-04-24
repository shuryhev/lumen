//! Comando callback para el AI Bridge. El JS lo invoca al terminar un
//! `eval_sync` para entregar el resultado de vuelta al backend.

use serde_json::Value;
use tauri::State;

use crate::ai_bridge::PendingEvals;

#[tauri::command]
pub async fn ai_bridge_callback(
    req_id: String,
    ok: bool,
    result: Option<Value>,
    error: Option<String>,
    pending: State<'_, PendingEvals>,
) -> Result<(), String> {
    let mut p = pending.lock().await;
    if let Some(tx) = p.remove(&req_id) {
        let value = if ok {
            result.unwrap_or(Value::Null)
        } else {
            serde_json::json!({ "__ai_bridge_error": error.unwrap_or_else(|| "unknown".into()) })
        };
        // Si el receiver se ha ido, no pasa nada (timeout, cliente se desconectó).
        let _ = tx.send(value);
    }
    Ok(())
}
