//! Equivalente a server/routes/config.js
//! Detecta si `claude` está instalado y devuelve estado del backend.
use serde::{Deserialize, Serialize};
use tokio::process::Command;

#[derive(Debug, Serialize, Deserialize)]
pub struct ClaudeStatus {
    pub available: bool,
    pub version: Option<String>,
    pub error: Option<String>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct Config {
    pub claude: ClaudeStatus,
    pub backend: String,
}

#[tauri::command]
pub async fn get_config() -> Config {
    let claude = claude_status().await;
    Config {
        claude,
        backend: "tauri-native".into(),
    }
}

async fn claude_status() -> ClaudeStatus {
    let out = Command::new("claude")
        .arg("--version")
        .output()
        .await;
    match out {
        Ok(o) if o.status.success() => {
            let version = String::from_utf8_lossy(&o.stdout)
                .trim()
                .split_whitespace()
                .next()
                .unwrap_or("")
                .to_string();
            ClaudeStatus { available: true, version: Some(version), error: None }
        }
        Ok(o) => ClaudeStatus {
            available: false,
            version: None,
            error: Some(String::from_utf8_lossy(&o.stderr).to_string()),
        },
        Err(e) => ClaudeStatus {
            available: false,
            version: None,
            error: Some(if e.kind() == std::io::ErrorKind::NotFound {
                "not_installed".into()
            } else {
                e.to_string()
            }),
        },
    }
}
