// API layer — habla con Tauri cuando está disponible, fallback a fetch() HTTP
// cuando se ejecuta en un navegador normal (dev, testing).

const IS_TAURI = typeof window !== "undefined" && !!window.__TAURI_INTERNALS__;

async function tauriInvoke(cmd, args) {
  return window.__TAURI__.core.invoke(cmd, args);
}

async function httpGet(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

async function httpPost(url, body) {
  const r = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body ?? {}),
  });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

async function httpDelete(url, body) {
  const r = await fetch(url, {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

// ─── Config ─────────────────────
export async function fetchConfig() {
  if (IS_TAURI) return tauriInvoke("get_config");
  return httpGet("/api/config");
}

// ─── Auth ───────────────────────
export async function fetchAuth() {
  if (IS_TAURI) return tauriInvoke("check_auth");
  return httpGet("/api/auth");
}

// ─── Projects ───────────────────
export async function fetchProjects() {
  if (IS_TAURI) return tauriInvoke("list_projects");
  return httpGet("/api/projects");
}

// ─── Env vars ───────────────────
export async function fetchEnv(projectPath) {
  if (IS_TAURI) return tauriInvoke("get_env", { project: projectPath });
  return httpGet(`/api/env?project=${encodeURIComponent(projectPath)}`);
}
export async function revealEnvVar(projectPath, key) {
  if (IS_TAURI) {
    const value = await tauriInvoke("reveal_env", { project: projectPath, key });
    return { key, value };
  }
  return httpGet(`/api/env/reveal?project=${encodeURIComponent(projectPath)}&key=${encodeURIComponent(key)}`);
}
export async function saveEnvVar(projectPath, key, value) {
  if (IS_TAURI) {
    await tauriInvoke("save_env", { project: projectPath, key, value });
    return { ok: true };
  }
  return httpPost("/api/env", { project: projectPath, key, value });
}
export async function deleteEnvVar(projectPath, key) {
  if (IS_TAURI) {
    await tauriInvoke("delete_env", { project: projectPath, key });
    return { ok: true };
  }
  return httpDelete("/api/env", { project: projectPath, key });
}

// ─── Files ──────────────────────
export async function fetchFileTree(projectPath) {
  if (IS_TAURI) return tauriInvoke("files_tree", { project: projectPath });
  return httpGet(`/api/files/tree?project=${encodeURIComponent(projectPath)}`);
}
export async function fetchFileContent(projectPath, filePath) {
  if (IS_TAURI) return tauriInvoke("files_read", { project: projectPath, path: filePath });
  return httpGet(`/api/files/read?project=${encodeURIComponent(projectPath)}&path=${encodeURIComponent(filePath)}`);
}

// ─── Activity ───────────────────
export async function fetchActivity({ limit = 100, project } = {}) {
  if (IS_TAURI) return tauriInvoke("activity_list", { limit, project });
  const q = new URLSearchParams();
  q.set("limit", String(limit));
  if (project) q.set("project", project);
  return httpGet(`/api/activity?${q}`);
}
export async function logActivity(entry) {
  if (IS_TAURI) {
    await tauriInvoke("activity_append", entry);
    return { ok: true };
  }
  return httpPost("/api/activity", entry);
}
export async function clearActivity() {
  if (IS_TAURI) {
    await tauriInvoke("activity_clear");
    return { ok: true };
  }
  return httpDelete("/api/activity");
}

// ─── System ─────────────────────
export async function fetchResources() {
  if (IS_TAURI) return tauriInvoke("system_resources");
  return httpGet("/api/system/resources");
}
export async function fetchServices() {
  if (IS_TAURI) return tauriInvoke("system_services");
  return httpGet("/api/system/services");
}
export async function serviceAction(id, action) {
  if (IS_TAURI) return tauriInvoke("service_action", { args: { id, action } });
  return httpPost(`/api/system/services/${id}/${action}`);
}
export async function serviceLogs(id, lines = 100) {
  if (IS_TAURI) return tauriInvoke("service_logs", { id, lines });
  return httpGet(`/api/system/services/${id}/logs?lines=${lines}`);
}

// ─── Cron / automatizaciones ─────────
export async function cronList() {
  if (IS_TAURI) return tauriInvoke("cron_list");
  return httpGet("/api/cron");
}
export async function cronAdd(args) {
  if (IS_TAURI) return tauriInvoke("cron_add", { args });
  return httpPost("/api/cron", args);
}
export async function cronRemove(line) {
  if (IS_TAURI) return tauriInvoke("cron_remove", { line });
  return httpDelete(`/api/cron/${line}`);
}

// ─── Seguridad ────────────────────────
export async function fetchAuditTail(limit = 200) {
  if (IS_TAURI) return tauriInvoke("audit_tail", { limit });
  return httpGet(`/api/audit?limit=${limit}`);
}
export async function killAiBridge() {
  if (IS_TAURI) return tauriInvoke("ai_bridge_kill");
  throw new Error("solo en Tauri");
}
export async function fetchSecurityStatus() {
  if (IS_TAURI) return tauriInvoke("security_status");
  return httpGet("/api/security/status");
}

// ─── Collab (P2P) ─────────────────────
export async function collabStart()  { return tauriInvoke("collab_start"); }
export async function collabStop()   { return tauriInvoke("collab_stop"); }
export async function collabStatus() { return tauriInvoke("collab_status"); }
export async function collabAddPeer(deviceId, name) {
  return tauriInvoke("collab_add_peer", { args: { deviceId, name: name ?? null } });
}
export async function collabIntentionRead()   { return tauriInvoke("collab_intention_read"); }
export async function collabIntentionUpdate(actorId, state) {
  return tauriInvoke("collab_intention_update", { args: { actorId, state } });
}

// ─── Backup ─────────────────────
export async function createBackup(projectPath, label) {
  if (IS_TAURI) return tauriInvoke("backup_create", { project: projectPath, label });
  return httpPost("/api/backup", { project: projectPath, label });
}
export async function listBackups(projectPath) {
  if (IS_TAURI) {
    const snapshots = await tauriInvoke("backup_list", { project: projectPath });
    return { snapshots };
  }
  return httpGet(`/api/backup?project=${encodeURIComponent(projectPath)}`);
}

// ─── MCPs ───────────────────────
export async function fetchMcps() {
  if (IS_TAURI) return tauriInvoke("mcps_list");
  return httpGet("/api/mcps");
}
export async function toggleMcp(id, enabled) {
  if (IS_TAURI) return tauriInvoke("mcps_toggle", { id, enabled });
  return httpPost("/api/mcps/toggle", { id, enabled });
}
export async function fetchRecommendedMcps(profile) {
  if (IS_TAURI) return tauriInvoke("mcps_recommended", { profile });
  return httpGet(`/api/mcps/recommended?profile=${encodeURIComponent(profile)}`);
}
export async function setMcpScanProxy(enabled) {
  if (IS_TAURI) return tauriInvoke("mcps_set_scan_proxy", { enabled });
  return httpPost("/api/mcps/scan-proxy", { enabled });
}

// ─── Screenshot nativo ─────────────────
export async function screenshotFull(path) {
  if (IS_TAURI) return tauriInvoke("screenshot_full", { path: path ?? null });
  throw new Error("Screenshot nativo solo en Tauri");
}
export async function screenshotArea(path) {
  if (IS_TAURI) return tauriInvoke("screenshot_area", { path: path ?? null });
  throw new Error("Screenshot nativo solo en Tauri");
}

// ─── Usage ──────────────────────
export async function fetchClaudeUsage(window = "5h") {
  if (IS_TAURI) return tauriInvoke("usage_claude", { window });
  return httpGet(`/api/usage?window=${encodeURIComponent(window)}`);
}

// ─── Agents ─────────────────────
export async function fetchAgents() {
  if (IS_TAURI) return tauriInvoke("agents_list");
  return httpGet("/api/agents");
}
export async function fetchAgent(id) {
  if (IS_TAURI) return tauriInvoke("agents_get", { id });
  return httpGet(`/api/agents/${id}`);
}
export async function createAgent({ name, role, task, cwd }) {
  if (IS_TAURI) return tauriInvoke("agents_create", { args: { name, role, task, cwd } });
  return httpPost("/api/agents", { name, role, task, cwd });
}
export async function stopAgent(id) {
  if (IS_TAURI) {
    await tauriInvoke("agents_stop", { id });
    return { ok: true };
  }
  return httpPost(`/api/agents/${id}/stop`);
}
export async function deleteAgent(id) {
  if (IS_TAURI) {
    await tauriInvoke("agents_delete", { id });
    return { ok: true };
  }
  return httpDelete(`/api/agents/${id}`);
}

// ─── Chat (streaming) ──────────
// Mantiene la API de generador async para no tocar ChatView.js.
export async function* streamChat({ messages, sessionId, project, selectedFiles, optimize } = {}, { signal } = {}) {
  const last = Array.isArray(messages) ? messages[messages.length - 1] : null;
  const prompt = last && typeof last.content === "string" ? last.content : "";

  if (IS_TAURI) {
    yield* streamChatTauri({ prompt, sessionId, project, selectedFiles, optimize, signal });
  } else {
    yield* streamChatHttp({ messages, sessionId, project, selectedFiles, optimize, signal });
  }
}

// ─── Tauri version: invoke chat_send, subscribe to emitted events ───
async function* streamChatTauri({ prompt, sessionId, project, selectedFiles, optimize, signal }) {
  const { stream_id } = await tauriInvoke("chat_send", {
    args: { prompt, sessionId, project, selectedFiles, optimize: optimize !== false },
  });

  // Create a queue that events push to; the async generator pulls from it.
  const queue = [];
  let waiter = null;
  let done = false;

  const push = (event, data) => {
    queue.push({ event, data });
    if (waiter) { waiter(); waiter = null; }
  };

  const unlisten = await window.__TAURI__.event.listen(`chat://${stream_id}`, (msg) => {
    const payload = msg.payload || {};
    const kind = payload.kind;
    if (kind === "delta")      push("delta",    { text: payload.text });
    else if (kind === "session")  push("session",  { sessionId: payload.sessionId });
    else if (kind === "usage")    push("usage",    payload);
    else if (kind === "optimize") push("optimize", payload);
    else if (kind === "done")     { push("done", { sessionId: payload.sessionId }); done = true; if (waiter) { waiter(); waiter = null; } }
    else if (kind === "error")    { push("error", { code: payload.code, message: payload.message }); done = true; if (waiter) { waiter(); waiter = null; } }
  });

  if (signal) signal.addEventListener("abort", () => { done = true; if (waiter) waiter(); });

  try {
    while (!done || queue.length) {
      if (!queue.length) {
        await new Promise(res => { waiter = res; });
        continue;
      }
      const item = queue.shift();
      yield item;
      if (item.event === "done" || item.event === "error") return;
    }
  } finally {
    await unlisten();
  }
}

// ─── HTTP version: SSE over fetch streaming (unchanged) ───
async function* streamChatHttp({ messages, sessionId, project, selectedFiles, optimize, signal }) {
  const r = await fetch("/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ messages, sessionId, project, selectedFiles, optimize }),
    signal,
  });

  if (!r.ok || !r.body) {
    let detail = "";
    try { detail = (await r.json()).error || ""; } catch {}
    throw new Error(`HTTP ${r.status}${detail ? ": " + detail : ""}`);
  }

  const reader = r.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    let idx;
    while ((idx = buffer.indexOf("\n\n")) !== -1) {
      const raw = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 2);

      let event = "message";
      let dataRaw = "";
      for (const line of raw.split("\n")) {
        if (line.startsWith("event:")) event = line.slice(6).trim();
        else if (line.startsWith("data:")) dataRaw += line.slice(5).trim();
      }

      let data = dataRaw;
      try { data = JSON.parse(dataRaw); } catch {}
      yield { event, data };
    }
  }
}

// ─── Native commands (sólo en Tauri) ─────
export async function openUrl(url) {
  if (IS_TAURI) return tauriInvoke("open_url", { url });
  window.open(url, "_blank", "noopener");
}

export async function openPath(path) {
  if (IS_TAURI) return tauriInvoke("open_path", { path });
  throw new Error("openPath solo disponible en Tauri");
}

export async function setWallpaper(path) {
  if (IS_TAURI) return tauriInvoke("set_wallpaper", { path });
  throw new Error("setWallpaper solo disponible en Tauri");
}

export async function setFullscreen(fullscreen) {
  if (IS_TAURI) return tauriInvoke("window_set_fullscreen", { fullscreen });
}

// ─── Import (entornos Claude) ────────────
export async function importScan(source) {
  if (IS_TAURI) return tauriInvoke("import_scan", { source: source ?? null });
  throw new Error("import solo disponible en Tauri");
}

export async function importApply(selection) {
  if (IS_TAURI) return tauriInvoke("import_apply", { selection });
  throw new Error("import solo disponible en Tauri");
}

// ─── Voz (Whisper + Ollama) ────────────
export async function voiceRecordStart() {
  if (IS_TAURI) return tauriInvoke("voice_record_start");
  throw new Error("voz solo disponible en Tauri");
}

export async function voiceRecordStop(language = "es") {
  if (IS_TAURI) return tauriInvoke("voice_record_stop", { language });
  throw new Error("voz solo disponible en Tauri");
}

/** Stream de respuesta del LLM local. Listener recibe eventos {kind, text}. */
export async function* voiceChatLocal(prompt, { model, onStart } = {}) {
  if (!IS_TAURI) throw new Error("voz solo disponible en Tauri");
  const streamId = `voice-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const eventName = `voice-chat://${streamId}`;

  const queue = [];
  let waiter = null;
  let done = false;

  const push = (ev) => {
    queue.push(ev);
    if (waiter) { waiter(); waiter = null; }
  };

  const unlisten = await window.__TAURI__.event.listen(eventName, (msg) => {
    const p = msg.payload || {};
    if (p.kind === "delta") push({ event: "delta", text: p.text });
    else if (p.kind === "error") { push({ event: "error", message: p.message }); done = true; if (waiter) { waiter(); waiter = null; } }
    else if (p.kind === "done") { push({ event: "done" }); done = true; if (waiter) { waiter(); waiter = null; } }
  });

  await tauriInvoke("voice_chat_local", { args: { prompt, model: model ?? null, streamId } });
  onStart?.();

  try {
    while (!done || queue.length) {
      if (!queue.length) {
        await new Promise(res => { waiter = res; });
        continue;
      }
      const item = queue.shift();
      yield item;
      if (item.event === "done" || item.event === "error") return;
    }
  } finally {
    await unlisten();
  }
}
