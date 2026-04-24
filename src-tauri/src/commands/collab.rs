//! Lumen Collab — MVP de colaboración P2P entre instancias de Lumen.
//!
//! Arquitectura:
//!   - Capa 1 (archivos):   Syncthing como daemon, expone API REST en localhost:8384
//!   - Capa 2 (intención):  intention.json dentro de la carpeta sync — cada cliente
//!                          escribe su estado (editor, archivo, claude_status, last_ts)
//!   - Capa 3 (handoff):    mensajes en intention.json con kind=handoff para bloquear
//!                          recursos durante N min
//!
//! El MVP arranca/detiene Syncthing, expone estado y device ID (código de
//! invitación) y gestiona el pizarrón intention.json. La UI ampliada vive
//! en Lumen Collab View.

use std::path::PathBuf;
use serde::{Deserialize, Serialize};
use tokio::process::Command;

fn collab_root() -> PathBuf {
    let home = dirs::home_dir().unwrap_or_else(|| PathBuf::from("/tmp"));
    home.join(".lumen").join("collab")
}

fn intention_path() -> PathBuf {
    collab_root().join("intention.json")
}

// ─── Start / stop ────────────────────────────────

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CollabStatus {
    pub running: bool,
    pub device_id: Option<String>,
    pub api_url: String,
    pub share_path: String,
    pub peers: Vec<CollabPeer>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CollabPeer {
    pub device_id: String,
    pub name: String,
    pub connected: bool,
}

/// Arranca Syncthing en modo daemon si no corre. Crea la carpeta de share
/// y la configuración mínima si no existe.
#[tauri::command]
pub async fn collab_start() -> Result<CollabStatus, String> {
    let root = collab_root();
    std::fs::create_dir_all(&root).map_err(|e| e.to_string())?;

    // syncthing serve --home=~/.lumen/collab/syncthing --no-browser
    let sync_home = root.join("syncthing");
    std::fs::create_dir_all(&sync_home).map_err(|e| e.to_string())?;

    if !is_running().await {
        let _ = Command::new("syncthing")
            .args(["serve", "--no-browser", "--no-restart"])
            .arg(format!("--home={}", sync_home.display()))
            .spawn()
            .map_err(|e| format!("syncthing spawn: {}", e))?;

        // Esperamos a que la API responda (máx 6s)
        for _ in 0..30 {
            tokio::time::sleep(std::time::Duration::from_millis(200)).await;
            if is_running().await { break; }
        }
    }

    collab_status().await
}

#[tauri::command]
pub async fn collab_stop() -> Result<(), String> {
    // Mata todos los syncthing lanzados por el user actual
    let _ = Command::new("pkill").args(["-f", "syncthing serve"]).status().await;
    Ok(())
}

#[tauri::command]
pub async fn collab_status() -> Result<CollabStatus, String> {
    let running = is_running().await;
    let api_url = "http://127.0.0.1:8384".into();
    let share_path = collab_root().join("share").to_string_lossy().to_string();

    if !running {
        return Ok(CollabStatus {
            running: false,
            device_id: None,
            api_url,
            share_path,
            peers: vec![],
        });
    }

    let api_key = read_api_key();
    let device_id = fetch_device_id(&api_key).await.ok();
    let peers = fetch_peers(&api_key).await.unwrap_or_default();

    Ok(CollabStatus {
        running: true,
        device_id,
        api_url,
        share_path,
        peers,
    })
}

async fn is_running() -> bool {
    let client = reqwest::Client::new();
    client.get("http://127.0.0.1:8384/rest/system/ping")
        .timeout(std::time::Duration::from_millis(400))
        .send().await
        .map(|r| r.status().is_success())
        .unwrap_or(false)
}

fn read_api_key() -> String {
    let cfg = collab_root().join("syncthing").join("config.xml");
    if let Ok(content) = std::fs::read_to_string(&cfg) {
        // Parseo muy simple: <apikey>XXX</apikey>
        if let Some(start) = content.find("<apikey>") {
            if let Some(end) = content[start + 8..].find("</apikey>") {
                return content[start + 8..start + 8 + end].to_string();
            }
        }
    }
    String::new()
}

async fn fetch_device_id(api_key: &str) -> Result<String, String> {
    let client = reqwest::Client::new();
    let resp = client.get("http://127.0.0.1:8384/rest/system/status")
        .header("X-API-Key", api_key)
        .send().await.map_err(|e| e.to_string())?;
    let v: serde_json::Value = resp.json().await.map_err(|e| e.to_string())?;
    v.get("myID").and_then(|s| s.as_str()).map(String::from)
        .ok_or_else(|| "no myID in status".into())
}

async fn fetch_peers(api_key: &str) -> Result<Vec<CollabPeer>, String> {
    let client = reqwest::Client::new();
    let resp = client.get("http://127.0.0.1:8384/rest/system/connections")
        .header("X-API-Key", api_key)
        .send().await.map_err(|e| e.to_string())?;
    let v: serde_json::Value = resp.json().await.map_err(|e| e.to_string())?;
    let mut peers = vec![];
    if let Some(conns) = v.get("connections").and_then(|c| c.as_object()) {
        for (device_id, info) in conns {
            peers.push(CollabPeer {
                device_id: device_id.clone(),
                name: device_id.chars().take(8).collect(),
                connected: info.get("connected").and_then(|c| c.as_bool()).unwrap_or(false),
            });
        }
    }
    Ok(peers)
}

// ─── Add peer ───────────────────────────────────

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AddPeerArgs {
    pub device_id: String,
    pub name: Option<String>,
}

#[tauri::command]
pub async fn collab_add_peer(args: AddPeerArgs) -> Result<(), String> {
    let api_key = read_api_key();
    let client = reqwest::Client::new();
    let body = serde_json::json!({
        "deviceID": args.device_id,
        "name": args.name.unwrap_or_else(|| "peer".into()),
        "addresses": ["dynamic"],
        "compression": "metadata",
        "autoAcceptFolders": false,
    });
    let resp = client.post("http://127.0.0.1:8384/rest/config/devices")
        .header("X-API-Key", &api_key)
        .json(&body)
        .send().await.map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(format!("add peer: HTTP {}", resp.status()));
    }
    Ok(())
}

// ─── Intention board ─────────────────────────────

#[derive(Debug, Serialize, Deserialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
pub struct Intention {
    pub editors: std::collections::HashMap<String, EditorState>,
    #[serde(default)]
    pub log: Vec<IntentionLog>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct EditorState {
    pub display_name: String,
    pub file: Option<String>,
    pub claude_status: String,   // "thinking" | "executing" | "idle"
    pub locked_paths: Vec<String>, // handoff: paths bloqueados con TTL
    pub last_seen: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct IntentionLog {
    pub ts: String,
    pub actor: String,
    pub kind: String,  // "handoff" | "release" | "message"
    pub text: String,
}

#[tauri::command]
pub async fn collab_intention_read() -> Result<Intention, String> {
    let p = intention_path();
    if !p.exists() { return Ok(Intention::default()); }
    let raw = std::fs::read_to_string(&p).map_err(|e| e.to_string())?;
    serde_json::from_str(&raw).map_err(|e| e.to_string())
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IntentionUpdateArgs {
    pub actor_id: String,
    pub state: EditorState,
}

#[tauri::command]
pub async fn collab_intention_update(args: IntentionUpdateArgs) -> Result<(), String> {
    let p = intention_path();
    if let Some(parent) = p.parent() { std::fs::create_dir_all(parent).ok(); }
    let mut current: Intention = if p.exists() {
        let raw = std::fs::read_to_string(&p).map_err(|e| e.to_string())?;
        serde_json::from_str(&raw).unwrap_or_default()
    } else {
        Intention::default()
    };
    current.editors.insert(args.actor_id, args.state);
    let out = serde_json::to_string_pretty(&current).map_err(|e| e.to_string())?;
    std::fs::write(&p, out).map_err(|e| e.to_string())?;
    Ok(())
}
