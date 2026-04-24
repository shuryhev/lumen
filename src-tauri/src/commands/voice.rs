//! Voz local — Whisper (STT) + Ollama (LLM conversacional).
//!
//! Flujo hold-to-talk:
//!   1. voice_record_start()  — arecord → /tmp/lumen-recording.wav
//!   2. voice_record_stop()   — mata arecord, llama whisper-cli, devuelve texto
//!   3. voice_chat_local()    — POST a ollama localhost:11434, stream vía eventos
//!
//! Todo local: sin API keys, sin tokens, sin datos saliendo del sistema.

use std::path::PathBuf;
use std::sync::atomic::{AtomicU32, Ordering};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter};

const REC_PATH: &str = "/tmp/lumen-recording.wav";

/// PID del arecord actual (0 = ninguno grabando).
static RECORDING_PID: AtomicU32 = AtomicU32::new(0);

fn whisper_cli_path() -> PathBuf {
    // Primero busca en PATH (si se instaló globalmente), luego en /opt/lumen/bin (ISO)
    // y luego en /tmp/whisper.cpp/main o build/bin/main (dev).
    for cand in &[
        "whisper-cli",
        "/opt/lumen/bin/whisper-cli",
        "/tmp/whisper.cpp/build/bin/whisper-cli",
        "/tmp/whisper.cpp/main",
        "/tmp/whisper.cpp/build/bin/main",
    ] {
        let p = PathBuf::from(cand);
        if p.exists() || which_in_path(cand).is_some() {
            return p;
        }
    }
    PathBuf::from("whisper-cli")
}

fn which_in_path(name: &str) -> Option<PathBuf> {
    std::env::var_os("PATH")?.to_str()?
        .split(':')
        .map(|d| PathBuf::from(d).join(name))
        .find(|p| p.exists())
}

fn whisper_model_path() -> PathBuf {
    // Default: ~/.lumen/models/whisper-base.en.bin (o multilingual)
    // Fallback dev: /tmp/whisper.cpp/models/ggml-base.bin
    if let Some(home) = dirs::home_dir() {
        let user = home.join(".lumen/models/ggml-base.bin");
        if user.exists() { return user; }
    }
    PathBuf::from("/tmp/whisper.cpp/models/ggml-base.bin")
}

// ─── Start recording ──────────────────────────────

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecordingStarted {
    pub ok: bool,
    pub path: String,
}

#[tauri::command]
pub async fn voice_record_start() -> Result<RecordingStarted, String> {
    // Si ya hay grabación, la matamos primero
    let prev = RECORDING_PID.load(Ordering::SeqCst);
    if prev != 0 {
        let _ = tokio::process::Command::new("kill").arg(prev.to_string()).status().await;
        RECORDING_PID.store(0, Ordering::SeqCst);
    }

    // 16kHz mono int16 — formato exacto que Whisper espera
    let mut cmd = tokio::process::Command::new("arecord");
    cmd.args([
        "-f", "S16_LE",
        "-r", "16000",
        "-c", "1",
        "-q",
        REC_PATH,
    ]);
    let child = cmd.spawn().map_err(|e| format!("arecord spawn: {}", e))?;
    let pid = child.id().unwrap_or(0);
    RECORDING_PID.store(pid, Ordering::SeqCst);

    Ok(RecordingStarted { ok: true, path: REC_PATH.into() })
}

// ─── Stop + transcribe ────────────────────────────

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TranscriptionResult {
    pub text: String,
    pub duration_ms: u64,
}

#[tauri::command]
pub async fn voice_record_stop(language: Option<String>) -> Result<TranscriptionResult, String> {
    let pid = RECORDING_PID.swap(0, Ordering::SeqCst);
    if pid == 0 {
        return Err("no recording in progress".into());
    }

    // SIGINT para que arecord finalice limpiamente y cierre el WAV
    let _ = tokio::process::Command::new("kill")
        .args(["-INT", &pid.to_string()])
        .status().await;
    // Pequeña espera a que el fichero se cierre correctamente
    tokio::time::sleep(std::time::Duration::from_millis(250)).await;

    if !std::path::Path::new(REC_PATH).exists() {
        return Err(format!("recording file {} not found", REC_PATH));
    }

    let lang = language.unwrap_or_else(|| "es".into());
    let bin = whisper_cli_path();
    let model = whisper_model_path();
    if !model.exists() {
        return Err(format!(
            "modelo whisper no encontrado en {}. Descárgalo primero.",
            model.display()
        ));
    }

    let t0 = std::time::Instant::now();
    let output = tokio::process::Command::new(&bin)
        .args([
            "-m", model.to_str().unwrap_or(""),
            "-f", REC_PATH,
            "-l", &lang,
            "-nt",   // no timestamps
            "-otxt", // output text
        ])
        .output().await
        .map_err(|e| format!("whisper spawn: {}", e))?;

    if !output.status.success() {
        return Err(format!(
            "whisper falló: {}",
            String::from_utf8_lossy(&output.stderr)
        ));
    }

    // Whisper-cli con -nt imprime el texto transcrito en stdout
    let text = String::from_utf8_lossy(&output.stdout).trim().to_string();
    let duration_ms = t0.elapsed().as_millis() as u64;

    Ok(TranscriptionResult { text, duration_ms })
}

// ─── Local LLM (Ollama) ───────────────────────────

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalChatArgs {
    pub prompt: String,
    pub model: Option<String>,
    pub stream_id: String,
}

/// Envía prompt a Ollama y stremea la respuesta por eventos `voice-chat://{stream_id}`.
/// Kind: "delta" | "done" | "error".
#[tauri::command]
pub async fn voice_chat_local(args: LocalChatArgs, app: AppHandle) -> Result<(), String> {
    let model = args.model.unwrap_or_else(|| "llama3:8b".into());
    let stream_id = args.stream_id.clone();
    let event_name = format!("voice-chat://{}", stream_id);

    tokio::spawn(async move {
        let client = reqwest::Client::new();
        let body = serde_json::json!({
            "model": model,
            "prompt": format!(
                "Respondes en español, corto y natural, como en una conversación hablada. \
                 Máximo 2 frases. Si la petición requiere acción técnica, solo confirma que la harás. \
                 Petición del usuario: {}",
                args.prompt
            ),
            "stream": true,
        });

        let mut resp = match client.post("http://127.0.0.1:11434/api/generate")
            .json(&body)
            .send().await
        {
            Ok(r) => r,
            Err(e) => {
                let _ = app.emit(&event_name, serde_json::json!({
                    "kind": "error",
                    "message": format!("ollama no disponible: {}", e),
                }));
                return;
            }
        };

        let mut buffer: Vec<u8> = Vec::new();
        loop {
            match resp.chunk().await {
                Ok(Some(bytes)) => {
                    buffer.extend_from_slice(&bytes);
                    // Procesa líneas completas (Ollama devuelve NDJSON)
                    while let Some(nl) = buffer.iter().position(|&b| b == b'\n') {
                        let line: Vec<u8> = buffer.drain(..=nl).collect();
                        let line = &line[..line.len() - 1]; // sin el \n
                        if line.is_empty() { continue; }
                        if let Ok(v) = serde_json::from_slice::<serde_json::Value>(line) {
                            if let Some(delta) = v.get("response").and_then(|r| r.as_str()) {
                                if !delta.is_empty() {
                                    let _ = app.emit(&event_name, serde_json::json!({
                                        "kind": "delta",
                                        "text": delta,
                                    }));
                                }
                            }
                            if v.get("done").and_then(|d| d.as_bool()).unwrap_or(false) {
                                let _ = app.emit(&event_name, serde_json::json!({
                                    "kind": "done",
                                }));
                                return;
                            }
                        }
                    }
                }
                Ok(None) => {
                    let _ = app.emit(&event_name, serde_json::json!({ "kind": "done" }));
                    return;
                }
                Err(e) => {
                    let _ = app.emit(&event_name, serde_json::json!({
                        "kind": "error",
                        "message": format!("{}", e),
                    }));
                    return;
                }
            }
        }
    });

    Ok(())
}
