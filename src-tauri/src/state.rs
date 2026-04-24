//! In-memory shared state (agents, settings overrides, etc.)
use parking_lot::Mutex;
use std::collections::HashMap;

/// Estado global de la app. Se maneja via `tauri::State<AppState>`.
#[derive(Default)]
pub struct AppState {
    pub agents: Mutex<HashMap<String, AgentRec>>,
}

#[derive(Debug)]
pub struct AgentRec {
    pub id: String,
    pub name: String,
    pub role: String,
    pub task: String,
    pub cwd: String,
    pub status: String,
    pub created_at: i64,
    pub finished_at: Option<i64>,
    pub output: String,
}
