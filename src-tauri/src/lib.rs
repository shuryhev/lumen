//! Lumen OS — Tauri application entry point.
//!
//! Arquitectura:
//!   - `commands/` — cada módulo contiene comandos Tauri invocables desde el
//!     frontend (equivalente a los endpoints Express antiguos).
//!   - `lib_internal/` — helpers compartidos: paths, optimizer, context builder.
//!   - `state/` — estado in-memory (agentes).

mod commands;
mod lib_internal;
mod state;
mod ai_bridge;

use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    env_logger::Builder::from_env(env_logger::Env::default().default_filter_or("info")).init();

    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_notification::init())
        .manage(state::AppState::default())
        .invoke_handler(tauri::generate_handler![
            // Config / auth
            commands::config::get_config,
            commands::auth::check_auth,
            // Projects
            commands::projects::list_projects,
            // Env
            commands::env_vars::get_env,
            commands::env_vars::reveal_env,
            commands::env_vars::save_env,
            commands::env_vars::delete_env,
            // Files
            commands::files::files_tree,
            commands::files::files_read,
            // Activity
            commands::activity::activity_list,
            commands::activity::activity_append,
            commands::activity::activity_clear,
            // System
            commands::system::system_resources,
            commands::system::system_services,
            commands::system::service_action,
            commands::system::service_logs,
            // Cron / automatizaciones
            commands::cron::cron_list,
            commands::cron::cron_add,
            commands::cron::cron_remove,
            // Collab (Syncthing + pizarrón de intención)
            commands::collab::collab_start,
            commands::collab::collab_stop,
            commands::collab::collab_status,
            commands::collab::collab_add_peer,
            commands::collab::collab_intention_read,
            commands::collab::collab_intention_update,
            // Seguridad: audit + kill switch
            commands::security::audit_tail,
            commands::security::ai_bridge_kill,
            commands::security::security_status,
            // Backup
            commands::backup::backup_create,
            commands::backup::backup_list,
            // Usage
            commands::usage::usage_claude,
            // MCPs
            commands::mcps::mcps_list,
            commands::mcps::mcps_toggle,
            commands::mcps::mcps_recommended,
            commands::mcps::mcps_set_scan_proxy,
            // Agents
            commands::agents::agents_list,
            commands::agents::agents_get,
            commands::agents::agents_create,
            commands::agents::agents_stop,
            commands::agents::agents_delete,
            // Chat
            commands::chat::chat_send,
            // Native
            commands::native::open_url,
            commands::native::open_path,
            commands::native::set_wallpaper,
            commands::native::window_set_fullscreen,
            // Import
            commands::import::import_scan,
            commands::import::import_apply,
            // AI Bridge callback (JS → Rust para eval_sync)
            commands::ai_bridge_cmd::ai_bridge_callback,
            // Voice (Whisper + Ollama)
            commands::voice::voice_record_start,
            commands::voice::voice_record_stop,
            commands::voice::voice_chat_local,
            // Screenshot nativo
            commands::screenshot::screenshot_full,
            commands::screenshot::screenshot_area,
        ])
        .setup(|app| {
            log::info!("Lumen starting up...");

            // AI Bridge — socket de control. Se activa con LUMEN_AI_BRIDGE=1.
            // Guardamos SIEMPRE el PendingEvals state para que el comando
            // `ai_bridge_callback` compile (acepta State<PendingEvals>).
            let pending: ai_bridge::PendingEvals = std::sync::Arc::new(
                tokio::sync::Mutex::new(std::collections::HashMap::new())
            );
            app.manage(pending.clone());

            if std::env::var("LUMEN_AI_BRIDGE").ok()
                .map(|v| v == "1" || v.eq_ignore_ascii_case("true"))
                .unwrap_or(false)
            {
                let handle = app.handle().clone();
                tauri::async_runtime::spawn(async move {
                    ai_bridge::start(handle, pending).await;
                });
            } else {
                log::info!("[ai_bridge] disabled (set LUMEN_AI_BRIDGE=1 to enable)");
            }

            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running lumen");
}
