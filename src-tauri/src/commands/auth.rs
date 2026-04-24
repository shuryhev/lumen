//! Equivalente a server/routes/auth.js
//! Comprueba si Claude Code está instalado y detecta el email/usuario si existe.
use crate::lib_internal::paths::home;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tokio::process::Command;

#[derive(Debug, Serialize, Deserialize)]
pub struct AuthStatus {
    pub authenticated: bool,
    pub version: Option<String>,
    pub user: Option<String>,
    pub error: Option<String>,
}

#[tauri::command]
pub async fn check_auth() -> AuthStatus {
    let out = Command::new("claude").arg("--version").output().await;

    match out {
        Ok(o) if o.status.success() => {
            let version = String::from_utf8_lossy(&o.stdout)
                .trim()
                .split_whitespace()
                .next()
                .unwrap_or("")
                .to_string();
            let user = detect_claude_user();
            AuthStatus {
                authenticated: true,
                version: Some(version),
                user,
                error: None,
            }
        }
        Ok(o) => AuthStatus {
            authenticated: false,
            version: None,
            user: None,
            error: Some(String::from_utf8_lossy(&o.stderr).to_string()),
        },
        Err(e) => AuthStatus {
            authenticated: false,
            version: None,
            user: None,
            error: Some(if e.kind() == std::io::ErrorKind::NotFound {
                "not_installed".into()
            } else {
                e.to_string()
            }),
        },
    }
}

fn detect_claude_user() -> Option<String> {
    let h = home();
    let candidates = [
        h.join(".claude").join("config.json"),
        h.join(".config").join("claude").join("config.json"),
        h.join(".claude.json"),
    ];
    for p in &candidates {
        if p.exists() {
            if let Ok(contents) = std::fs::read_to_string(p) {
                if let Ok(v) = serde_json::from_str::<Value>(&contents) {
                    for key in ["email", "user_email", "username"] {
                        if let Some(s) = v.get(key).and_then(|x| x.as_str()) {
                            return Some(s.to_string());
                        }
                    }
                }
            }
        }
    }
    None
}
