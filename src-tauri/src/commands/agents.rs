//! Equivalente a server/routes/agents.js — spawns paralelos de claude CLI.
use crate::commands::activity::append_activity;
use crate::state::{AgentRec, AppState};
use chrono::Utc;
use once_cell::sync::Lazy;
use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicU64, Ordering};
use tauri::{AppHandle, Manager, State};
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::Command;

static NEXT_ID: AtomicU64 = AtomicU64::new(1);
// Stop channels keyed by agent id — SIGTERM sin bloquear el mutex del state.
static PROCS: Lazy<Mutex<std::collections::HashMap<String, tokio::sync::oneshot::Sender<()>>>> =
    Lazy::new(|| Mutex::new(std::collections::HashMap::new()));

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentPublic {
    pub id: String,
    pub name: String,
    pub role: String,
    pub task: String,
    pub status: String,
    pub created_at: i64,
    pub finished_at: Option<i64>,
    pub output_length: usize,
    pub cwd: Option<String>,
}

fn to_public(a: &AgentRec) -> AgentPublic {
    AgentPublic {
        id: a.id.clone(),
        name: a.name.clone(),
        role: a.role.clone(),
        task: a.task.clone(),
        status: a.status.clone(),
        created_at: a.created_at,
        finished_at: a.finished_at,
        output_length: a.output.len(),
        cwd: Some(a.cwd.clone()),
    }
}

#[derive(Debug, Serialize, Deserialize)]
pub struct AgentList {
    pub agents: Vec<AgentPublic>,
}

#[tauri::command]
pub async fn agents_list(state: State<'_, AppState>) -> Result<AgentList, String> {
    let agents = state.agents.lock();
    Ok(AgentList {
        agents: agents.values().map(to_public).collect(),
    })
}

#[derive(Debug, Serialize, Deserialize)]
pub struct AgentDetail {
    #[serde(flatten)]
    pub public: AgentPublic,
    pub output: String,
}

#[tauri::command]
pub async fn agents_get(id: String, state: State<'_, AppState>) -> Result<AgentDetail, String> {
    let agents = state.agents.lock();
    let a = agents.get(&id).ok_or("not found")?;
    Ok(AgentDetail {
        public: to_public(a),
        output: a.output.clone(),
    })
}

#[derive(Debug, Serialize, Deserialize)]
pub struct AgentCreate {
    pub name: Option<String>,
    pub role: Option<String>,
    pub task: String,
    pub cwd: Option<String>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct CreateResp {
    pub ok: bool,
    pub agent: AgentPublic,
}

#[tauri::command]
pub async fn agents_create(
    args: AgentCreate,
    app: AppHandle,
) -> Result<CreateResp, String> {
    if args.task.trim().is_empty() { return Err("missing task".into()); }

    let id = NEXT_ID.fetch_add(1, Ordering::SeqCst).to_string();
    let name = args.name.clone().unwrap_or_else(|| format!("agent-{}", &id));
    let role = args.role.clone().unwrap_or_else(|| "generic".into());
    let cwd = args.cwd.clone().unwrap_or_else(|| {
        dirs::home_dir().map(|p| p.to_string_lossy().to_string()).unwrap_or_default()
    });
    let task = args.task.clone();

    let rec = AgentRec {
        id: id.clone(),
        name: name.clone(),
        role: role.clone(),
        task: task.clone(),
        cwd: cwd.clone(),
        status: "running".into(),
        created_at: Utc::now().timestamp_millis(),
        finished_at: None,
        output: String::new(),
    };

    // Insert via AppHandle state
    {
        let state = app.state::<AppState>();
        state.agents.lock().insert(id.clone(), rec);
    }

    append_activity(
        "agent",
        &format!("Agente {} iniciado — rol: {}", name, role),
        None,
        Some(task.chars().take(60).collect()),
        Some("info"),
    ).ok();

    let (stop_tx, mut stop_rx) = tokio::sync::oneshot::channel::<()>();
    PROCS.lock().insert(id.clone(), stop_tx);

    // Spawn supervisor task; captura un AppHandle clonable (tiene 'static).
    let app_cl = app.clone();
    let id_cl = id.clone();
    let task_cl = task.clone();
    let cwd_cl = cwd.clone();
    let name_cl = name.clone();

    tokio::spawn(async move {
        let mut cmd = Command::new("claude");
        cmd.arg("-p").arg(&task_cl)
            .current_dir(&cwd_cl)
            .stdin(std::process::Stdio::null())
            .stdout(std::process::Stdio::piped())
            .stderr(std::process::Stdio::piped());
        let mut child = match cmd.spawn() {
            Ok(c) => c,
            Err(e) => {
                mark_finished(&app_cl, &id_cl, "error",
                    format!("\n[error] failed to spawn claude: {}", e));
                return;
            }
        };

        if let Some(stdout) = child.stdout.take() {
            let mut rd = BufReader::new(stdout).lines();
            loop {
                tokio::select! {
                    _ = &mut stop_rx => {
                        let _ = child.kill().await;
                        mark_finished(&app_cl, &id_cl, "stopped", String::new());
                        return;
                    }
                    line = rd.next_line() => {
                        match line {
                            Ok(Some(l)) => append_output(&app_cl, &id_cl, &format!("{}\n", l)),
                            Ok(None) => break,
                            Err(_) => break,
                        }
                    }
                }
            }
        }

        let status = child.wait().await;
        let ok = matches!(status, Ok(s) if s.success());
        mark_finished(&app_cl, &id_cl, if ok { "done" } else { "error" }, String::new());
        PROCS.lock().remove(&id_cl);
        append_activity(
            "agent",
            &format!("Agente {} terminó ({})", name_cl, if ok { "done" } else { "error" }),
            None,
            Some(task_cl.chars().take(60).collect()),
            Some(if ok { "info" } else { "warn" }),
        ).ok();
    });

    let state = app.state::<AppState>();
    let public = to_public(state.agents.lock().get(&id).unwrap());
    Ok(CreateResp { ok: true, agent: public })
}

fn append_output(app: &AppHandle, id: &str, chunk: &str) {
    let state = app.state::<AppState>();
    let mut guard = state.agents.lock();
    if let Some(a) = guard.get_mut(id) {
        a.output.push_str(chunk);
        if a.output.len() > 50_000 {
            let cut = a.output.len() - 50_000;
            a.output = a.output.split_off(cut);
        }
    }
}

fn mark_finished(app: &AppHandle, id: &str, status: &str, extra: String) {
    let state = app.state::<AppState>();
    let mut guard = state.agents.lock();
    if let Some(a) = guard.get_mut(id) {
        a.status = status.into();
        a.finished_at = Some(Utc::now().timestamp_millis());
        if !extra.is_empty() { a.output.push_str(&extra); }
    }
}

#[tauri::command]
pub async fn agents_stop(id: String) -> Result<(), String> {
    if let Some(tx) = PROCS.lock().remove(&id) {
        let _ = tx.send(());
    }
    Ok(())
}

#[tauri::command]
pub async fn agents_delete(id: String, state: State<'_, AppState>) -> Result<(), String> {
    if let Some(tx) = PROCS.lock().remove(&id) {
        let _ = tx.send(());
    }
    state.agents.lock().remove(&id);
    Ok(())
}
