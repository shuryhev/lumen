//! Gestor de automatizaciones (crontab del usuario).
//!
//! Lee, añade y borra tareas de cron. No requiere permisos especiales —
//! trabaja con el crontab del usuario actual.

use serde::{Deserialize, Serialize};
use tokio::process::Command;

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct CronJob {
    pub line: usize,         // índice dentro del crontab
    pub schedule: String,    // "0 9 * * 1-5"
    pub command: String,     // "cd ~/proyectos && ./deploy.sh"
    pub comment: Option<String>, // comentario de la línea anterior
}

/// Lista los jobs del crontab del usuario.
#[tauri::command]
pub async fn cron_list() -> Result<Vec<CronJob>, String> {
    let output = Command::new("crontab").arg("-l").output().await
        .map_err(|e| format!("crontab: {}", e))?;

    // crontab -l devuelve "no crontab for USER" en stderr cuando está vacío
    if !output.status.success() {
        let err = String::from_utf8_lossy(&output.stderr);
        if err.contains("no crontab") { return Ok(vec![]); }
        return Err(err.to_string());
    }

    let raw = String::from_utf8_lossy(&output.stdout).to_string();
    Ok(parse_crontab(&raw))
}

fn parse_crontab(raw: &str) -> Vec<CronJob> {
    let mut out = vec![];
    let lines: Vec<&str> = raw.lines().collect();
    let mut pending_comment: Option<String> = None;
    for (i, line) in lines.iter().enumerate() {
        let t = line.trim();
        if t.is_empty() { pending_comment = None; continue; }
        if let Some(c) = t.strip_prefix('#') {
            pending_comment = Some(c.trim().to_string());
            continue;
        }
        // Intenta parsear: 5 campos schedule + command
        let parts: Vec<&str> = t.splitn(6, char::is_whitespace).collect();
        if parts.len() == 6 {
            let schedule = parts[..5].join(" ");
            let command = parts[5].trim().to_string();
            out.push(CronJob {
                line: i,
                schedule,
                command,
                comment: pending_comment.take(),
            });
        } else {
            pending_comment = None;
        }
    }
    out
}

/// Añade una tarea al crontab (al final). Valida que schedule tenga 5 campos.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CronAddArgs {
    pub schedule: String,
    pub command: String,
    pub comment: Option<String>,
}

#[tauri::command]
pub async fn cron_add(args: CronAddArgs) -> Result<(), String> {
    let schedule = args.schedule.trim();
    if schedule.split_whitespace().count() != 5 {
        return Err("schedule debe tener 5 campos (min hora día mes dow)".into());
    }
    // Seguridad: detecta comandos claramente destructivos y los rechaza.
    // Una tarea programada destructiva es peor que una interactiva porque
    // corre sin supervisión.
    if crate::lib_internal::paths::is_destructive_command(&args.command) {
        crate::lib_internal::audit::log(
            "cron",
            "blocked_destructive",
            serde_json::json!({"schedule": schedule, "command": &args.command}),
        );
        return Err("comando rechazado: detectado patrón destructivo. Añade manualmente con crontab -e si estás seguro.".into());
    }
    crate::lib_internal::audit::log(
        "cron",
        "add",
        serde_json::json!({"schedule": schedule, "command": &args.command}),
    );
    let mut current = current_crontab().await?;
    if !current.is_empty() && !current.ends_with('\n') { current.push('\n'); }
    if let Some(c) = &args.comment {
        if !c.trim().is_empty() {
            current.push_str(&format!("# {}\n", c.trim()));
        }
    }
    current.push_str(&format!("{} {}\n", schedule, args.command.trim()));
    write_crontab(&current).await
}

/// Borra una línea del crontab por índice.
#[tauri::command]
pub async fn cron_remove(line: usize) -> Result<(), String> {
    crate::lib_internal::audit::log("cron", "remove", serde_json::json!({"line": line}));
    let current = current_crontab().await?;
    let mut kept: Vec<&str> = current.lines().collect();
    if line >= kept.len() { return Err("line index out of range".into()); }
    // Si la línea anterior era un comentario asociado, bórralo también
    let mut to_remove = vec![line];
    if line > 0 {
        if let Some(prev) = kept.get(line - 1) {
            if prev.trim_start().starts_with('#') { to_remove.push(line - 1); }
        }
    }
    to_remove.sort_by(|a, b| b.cmp(a));
    for i in to_remove { kept.remove(i); }
    write_crontab(&(kept.join("\n") + "\n")).await
}

async fn current_crontab() -> Result<String, String> {
    let output = Command::new("crontab").arg("-l").output().await
        .map_err(|e| format!("crontab: {}", e))?;
    if !output.status.success() {
        let err = String::from_utf8_lossy(&output.stderr);
        if err.contains("no crontab") { return Ok(String::new()); }
        return Err(err.to_string());
    }
    Ok(String::from_utf8_lossy(&output.stdout).to_string())
}

async fn write_crontab(content: &str) -> Result<(), String> {
    // `echo "$content" | crontab -` reemplaza el crontab entero
    let mut child = Command::new("crontab").arg("-")
        .stdin(std::process::Stdio::piped())
        .spawn()
        .map_err(|e| format!("crontab spawn: {}", e))?;
    if let Some(mut stdin) = child.stdin.take() {
        use tokio::io::AsyncWriteExt;
        stdin.write_all(content.as_bytes()).await
            .map_err(|e| format!("stdin: {}", e))?;
    }
    let status = child.wait().await.map_err(|e| format!("wait: {}", e))?;
    if !status.success() { return Err("crontab write failed".into()); }
    Ok(())
}
