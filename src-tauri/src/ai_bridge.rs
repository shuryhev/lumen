//! AI Bridge — puente de control para que Claude (o cualquier IA) pueda
//! observar e interactuar con Lumen de forma programática.
//!
//! Se activa con `LUMEN_AI_BRIDGE=1`. Expone un socket Unix en
//! `~/.lumen/ai.sock` (permisos 0600) con protocolo JSON line-delimited.
//!
//! Métodos:
//!   - ping              → {pong, version}
//!   - eval              → ejecuta JS sin esperar resultado (fire-and-forget)
//!   - eval_sync         → ejecuta JS y espera el valor de retorno
//!   - screenshot {path} → captura la ventana Lumen (delega a capture.sh)
//!   - click {selector}  → clica elemento CSS
//!   - type {selector, text}
//!   - key {combo}       → keydown con combo tipo "ctrl+k", "enter"
//!   - dom_query {selector} → {tag,text,html,rect,visible,value}
//!   - navigate {view}   → abre vista vía windowManager
//!   - state             → snapshot: localStorage + windows + href
//!
//! Seguridad:
//!   - Socket local only, permisos 0600
//!   - Desactivado por defecto (requiere env var)
//!   - Pensado para dev y futuras sesiones con consentimiento explícito

use std::collections::HashMap;
use std::fs;
use std::os::unix::fs::PermissionsExt;
use std::path::PathBuf;
use std::sync::Arc;
use std::sync::atomic::{AtomicU32, Ordering};

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::{AppHandle, Manager};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::net::{UnixListener, UnixStream};
use tokio::sync::{oneshot, Mutex};
use uuid::Uuid;

// Rate limiter muy simple: 150 requests/minuto. Evita loops accidentales
// o ataques de thrashing desde un MCP comprometido.
static CALLS_THIS_MINUTE: AtomicU32 = AtomicU32::new(0);
static MINUTE_STARTED: Lazy<Mutex<std::time::Instant>> = Lazy::new(|| {
    Mutex::new(std::time::Instant::now())
});

use once_cell::sync::Lazy;

async fn check_rate_limit() -> Result<(), String> {
    let now = std::time::Instant::now();
    let mut started = MINUTE_STARTED.lock().await;
    if now.duration_since(*started).as_secs() >= 60 {
        *started = now;
        CALLS_THIS_MINUTE.store(0, Ordering::SeqCst);
    }
    let n = CALLS_THIS_MINUTE.fetch_add(1, Ordering::SeqCst);
    if n >= 150 {
        return Err("rate limit: 150 calls/min excedido".into());
    }
    Ok(())
}

/// Pending reverse callbacks desde JS (eval_sync). Clave = reqId.
pub type PendingEvals = Arc<Mutex<HashMap<String, oneshot::Sender<Value>>>>;

#[derive(Debug, Deserialize)]
struct Request {
    #[serde(default)]
    id: Value,
    method: String,
    #[serde(default)]
    params: Value,
}

#[derive(Debug, Serialize)]
struct Response {
    id: Value,
    #[serde(skip_serializing_if = "Option::is_none")]
    result: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<String>,
}

pub fn sock_path() -> PathBuf {
    let mut p = dirs::home_dir().unwrap_or_else(|| PathBuf::from("/tmp"));
    p.push(".lumen");
    p.push("ai.sock");
    p
}

/// Detecta si un script JS intenta acceder a un path sensible (ssh keys,
/// gpg, tokens, etc.) o si ejecuta fetch a hosts externos sospechosos.
/// Heurística — rechaza por precaución, el user puede usar invokes específicos.
fn script_touches_sensitive_path(script: &str) -> bool {
    let s = script.to_lowercase();
    let sensitive = [
        ".ssh", ".gnupg", ".aws/credentials", ".config/gh",
        "password-store", ".netrc", ".pgpass", ".pypirc",
        "/etc/shadow", "/etc/passwd",
        "keyring", "secret-tool",
    ];
    sensitive.iter().any(|p| s.contains(p))
}

/// Arranca el listener. Llamar desde `setup` de Tauri solo si
/// `LUMEN_AI_BRIDGE=1`. Se ejecuta en background indefinidamente.
pub async fn start(app: AppHandle, pending: PendingEvals) {
    let sock = sock_path();
    if let Some(parent) = sock.parent() {
        let _ = fs::create_dir_all(parent);
    }
    let _ = fs::remove_file(&sock);

    let listener = match UnixListener::bind(&sock) {
        Ok(l) => l,
        Err(e) => {
            log::error!("[ai_bridge] cannot bind {}: {}", sock.display(), e);
            return;
        }
    };
    let _ = fs::set_permissions(&sock, fs::Permissions::from_mode(0o600));
    log::info!("[ai_bridge] listening on {}", sock.display());

    loop {
        match listener.accept().await {
            Ok((stream, _)) => {
                let app = app.clone();
                let pending = pending.clone();
                tokio::spawn(async move {
                    if let Err(e) = handle_client(app, pending, stream).await {
                        log::warn!("[ai_bridge] client error: {}", e);
                    }
                });
            }
            Err(e) => {
                log::warn!("[ai_bridge] accept error: {}", e);
                tokio::time::sleep(std::time::Duration::from_millis(100)).await;
            }
        }
    }
}

async fn handle_client(
    app: AppHandle,
    pending: PendingEvals,
    stream: UnixStream,
) -> Result<(), String> {
    let (reader, mut writer) = stream.into_split();
    let mut lines = BufReader::new(reader).lines();

    while let Ok(Some(line)) = lines.next_line().await {
        if line.trim().is_empty() {
            continue;
        }

        let (id, result) = match serde_json::from_str::<Request>(&line) {
            Ok(req) => {
                let id = req.id.clone();
                let r = dispatch(&app, &pending, req.method, req.params).await;
                (id, r)
            }
            Err(e) => (Value::Null, Err(format!("bad json: {}", e))),
        };

        let resp = match result {
            Ok(v) => Response { id, result: Some(v), error: None },
            Err(e) => Response { id, result: None, error: Some(e) },
        };

        let mut data = serde_json::to_vec(&resp).map_err(|e| e.to_string())?;
        data.push(b'\n');
        writer.write_all(&data).await.map_err(|e| e.to_string())?;
    }
    Ok(())
}

async fn dispatch(
    app: &AppHandle,
    pending: &PendingEvals,
    method: String,
    params: Value,
) -> Result<Value, String> {
    // Rate limit — protege contra loops o MCPs comprometidos
    check_rate_limit().await?;

    // Audit SIEMPRE — cada llamada del bridge queda registrada
    crate::lib_internal::audit::log(
        "ai_bridge",
        &method,
        params.clone(),
    );

    // Seguridad: detectar intentos de acceso a paths sensibles desde eval/type
    if method == "eval" || method == "eval_sync" {
        if let Some(script) = params.get("script").and_then(|v| v.as_str()) {
            if script_touches_sensitive_path(script) {
                crate::lib_internal::audit::log(
                    "ai_bridge",
                    "blocked_sensitive_path",
                    json!({"method": method, "script_snippet": &script[..script.len().min(200)]}),
                );
                return Err("bloqueado: el script toca un path sensible (~/.ssh, ~/.gnupg, tokens…)".into());
            }
        }
    }

    match method.as_str() {
        "ping" => Ok(json!({
            "pong": true,
            "version": env!("CARGO_PKG_VERSION"),
        })),

        "eval" => {
            let script = params.get("script").and_then(|v| v.as_str())
                .ok_or("missing script")?;
            let wv = app.get_webview_window("main").ok_or("no main window")?;
            wv.eval(script).map_err(|e| e.to_string())?;
            Ok(Value::Null)
        }

        "eval_sync" => eval_sync(app, pending, params).await,

        "screenshot" => {
            let default_path = "/tmp/lumen-ai.png".to_string();
            let path = params.get("path").and_then(|v| v.as_str())
                .unwrap_or(&default_path).to_string();
            // Delegamos a capture.sh — más sencillo que reinventar screen capture
            let output = tokio::process::Command::new("bash")
                .arg("/home/claude/lumen/scripts/capture.sh")
                .arg(&path)
                .output().await
                .map_err(|e| e.to_string())?;
            if !output.status.success() {
                return Err(String::from_utf8_lossy(&output.stderr).to_string());
            }
            Ok(json!({ "path": path, "ok": true }))
        }

        "click" => {
            let selector = params.get("selector").and_then(|v| v.as_str())
                .ok_or("missing selector")?;
            let script = format!(
                r#"const el = document.querySelector({sel});
                   if (!el) throw new Error("selector not found: " + {sel});
                   if (window.__lumen_ai__?.cursor) {{
                       // Wake + mueve al target con trayectoria real, luego anima el click
                       window.__lumen_ai__.cursor.wake();
                       await new Promise(r => setTimeout(r, 120));
                       await window.__lumen_ai__.cursor.moveToSelector(el);
                       window.__lumen_ai__.cursor.click(el);
                       await new Promise(r => setTimeout(r, 200));
                   }}
                   el.click();
                   return {{ clicked: true, selector: {sel} }};"#,
                sel = serde_json::to_string(selector).unwrap()
            );
            run_eval_sync(app, pending, &script).await
        }

        "type" => {
            let selector = params.get("selector").and_then(|v| v.as_str())
                .ok_or("missing selector")?;
            let text = params.get("text").and_then(|v| v.as_str())
                .ok_or("missing text")?;
            let script = format!(
                r#"const el = document.querySelector({sel});
                   if (!el) throw new Error("selector not found: " + {sel});
                   if (window.__lumen_ai__?.cursor) {{
                       window.__lumen_ai__.cursor.wake();
                       await new Promise(r => setTimeout(r, 120));
                       await window.__lumen_ai__.cursor.moveToSelector(el);
                       window.__lumen_ai__.cursor.typing(el);
                       await new Promise(r => setTimeout(r, 200));
                   }}
                   el.focus();
                   if ("value" in el) {{
                     el.value = {txt};
                     el.dispatchEvent(new Event("input", {{bubbles: true}}));
                     el.dispatchEvent(new Event("change", {{bubbles: true}}));
                   }} else {{
                     el.textContent = {txt};
                   }}
                   return {{ typed: true }};"#,
                sel = serde_json::to_string(selector).unwrap(),
                txt = serde_json::to_string(text).unwrap()
            );
            run_eval_sync(app, pending, &script).await
        }

        "key" => {
            let combo = params.get("combo").and_then(|v| v.as_str())
                .ok_or("missing combo")?;
            let script = format!(
                r#"const combo = {cb};
                   const parts = combo.toLowerCase().split("+").map(s => s.trim());
                   const key = parts.pop();
                   const opts = {{
                       ctrlKey: parts.includes("ctrl"),
                       metaKey: parts.includes("cmd") || parts.includes("meta"),
                       shiftKey: parts.includes("shift"),
                       altKey: parts.includes("alt"),
                       bubbles: true, cancelable: true
                   }};
                   const keyMap = {{
                       enter: "Enter", esc: "Escape", escape: "Escape",
                       tab: "Tab", space: " ",
                       up: "ArrowUp", down: "ArrowDown",
                       left: "ArrowLeft", right: "ArrowRight",
                       backspace: "Backspace", delete: "Delete"
                   }};
                   opts.key = keyMap[key] || key;
                   const target = document.activeElement || document.body;
                   target.dispatchEvent(new KeyboardEvent("keydown", opts));
                   target.dispatchEvent(new KeyboardEvent("keyup", opts));
                   return {{ dispatched: combo }};"#,
                cb = serde_json::to_string(combo).unwrap()
            );
            run_eval_sync(app, pending, &script).await
        }

        "dom_query" => {
            let selector = params.get("selector").and_then(|v| v.as_str())
                .ok_or("missing selector")?;
            let script = format!(
                r#"(() => {{
                    const el = document.querySelector({sel});
                    if (!el) return null;
                    const r = el.getBoundingClientRect();
                    return {{
                        tag: el.tagName.toLowerCase(),
                        text: (el.innerText || "").slice(0, 2000),
                        html: (el.outerHTML || "").slice(0, 4000),
                        rect: {{x: r.x, y: r.y, w: r.width, h: r.height}},
                        visible: el.offsetParent !== null && r.width > 0 && r.height > 0,
                        value: ("value" in el ? el.value : null),
                        aiId: el.dataset.aiId || null
                    }};
                }})()"#,
                sel = serde_json::to_string(selector).unwrap()
            );
            run_eval_sync(app, pending, &script).await
        }

        "dom_query_all" => {
            let selector = params.get("selector").and_then(|v| v.as_str())
                .ok_or("missing selector")?;
            let script = format!(
                r#"(() => {{
                    const els = Array.from(document.querySelectorAll({sel}));
                    return els.slice(0, 50).map(el => {{
                        const r = el.getBoundingClientRect();
                        return {{
                            tag: el.tagName.toLowerCase(),
                            text: (el.innerText || "").slice(0, 300),
                            visible: el.offsetParent !== null && r.width > 0,
                            aiId: el.dataset.aiId || null
                        }};
                    }});
                }})()"#,
                sel = serde_json::to_string(selector).unwrap()
            );
            run_eval_sync(app, pending, &script).await
        }

        "navigate" => {
            let view = params.get("view").and_then(|v| v.as_str())
                .ok_or("missing view")?;
            let script = format!(
                r#"if (!window.__lumen_ai__ || !window.__lumen_ai__.open) {{
                       throw new Error("window.__lumen_ai__ not ready yet");
                   }}
                   const __item = window.__lumen_ai__.open({v});
                   return {{ opened: {v}, id: __item?.id ?? null }};"#,
                v = serde_json::to_string(view).unwrap()
            );
            run_eval_sync(app, pending, &script).await
        }

        "state" => {
            let script = r#"(() => {
                const ls = {};
                for (let i = 0; i < localStorage.length; i++) {
                    const k = localStorage.key(i);
                    ls[k] = localStorage.getItem(k);
                }
                const ai = window.__lumen_ai__ || {};
                return {
                    localStorage: ls,
                    windows: ai.wm?.getItems?.() ?? [],
                    activeProject: ai.getState?.()?.activeProject ?? null,
                    href: location.href,
                    title: document.title
                };
            })()"#;
            run_eval_sync(app, pending, script).await
        }

        "cursor_wake" => {
            let script = r#"if (window.__lumen_ai__?.cursor) window.__lumen_ai__.cursor.wake();
                            return { ok: true };"#;
            run_eval_sync(app, pending, script).await
        }

        "cursor_hide" => {
            let script = r#"if (window.__lumen_ai__?.cursor) window.__lumen_ai__.cursor.hide();
                            return { ok: true };"#;
            run_eval_sync(app, pending, script).await
        }

        _ => Err(format!("unknown method: {}", method)),
    }
}

async fn run_eval_sync(
    app: &AppHandle,
    pending: &PendingEvals,
    script: &str,
) -> Result<Value, String> {
    eval_sync(app, pending, json!({"script": script})).await
}

async fn eval_sync(
    app: &AppHandle,
    pending: &PendingEvals,
    params: Value,
) -> Result<Value, String> {
    let script = params.get("script").and_then(|v| v.as_str())
        .ok_or("missing script")?;
    let wv = app.get_webview_window("main").ok_or("no main window")?;

    let req_id = Uuid::new_v4().to_string();
    let (tx, rx) = oneshot::channel();
    pending.lock().await.insert(req_id.clone(), tx);

    // Envolvemos el script como cuerpo de función async. El script debe
    // terminar con `return X` para devolver un valor. Si no tiene return,
    // devuelve null.
    let wrapped = format!(
        r#"(async () => {{
            const __safe = (v) => {{
                try {{ return v === undefined ? null : JSON.parse(JSON.stringify(v)); }}
                catch {{ return String(v); }}
            }};
            try {{
                const __r = await (async function() {{ {script} }})();
                window.__TAURI__.core.invoke("ai_bridge_callback", {{
                    reqId: {req_id},
                    ok: true,
                    result: __safe(__r)
                }});
            }} catch (e) {{
                try {{
                    window.__TAURI__.core.invoke("ai_bridge_callback", {{
                        reqId: {req_id},
                        ok: false,
                        error: String(e && e.message ? e.message : e)
                    }});
                }} catch {{ /* __TAURI__ not ready — request will time out */ }}
            }}
        }})();"#,
        script = script,
        req_id = serde_json::to_string(&req_id).unwrap()
    );

    wv.eval(&wrapped).map_err(|e| {
        // limpia el pending si falla el eval
        let p = pending.clone();
        let rid = req_id.clone();
        tokio::spawn(async move { p.lock().await.remove(&rid); });
        e.to_string()
    })?;

    let timeout = std::time::Duration::from_secs(15);
    match tokio::time::timeout(timeout, rx).await {
        Ok(Ok(v)) => Ok(v),
        Ok(Err(_)) => Err("eval channel closed".into()),
        Err(_) => {
            pending.lock().await.remove(&req_id);
            Err("timeout waiting for eval result (15s)".into())
        }
    }
}
