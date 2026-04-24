//! Equivalente a server/routes/system.js — CPU/RAM/disco + servicios.
use once_cell::sync::Lazy;
use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use std::process::Command;
use std::time::Instant;
use sysinfo::{Disks, ProcessesToUpdate, System};

static SYS: Lazy<Mutex<System>> = Lazy::new(|| Mutex::new(System::new_all()));
static LAST_CPU_REFRESH: Lazy<Mutex<Instant>> = Lazy::new(|| Mutex::new(Instant::now()));

#[derive(Debug, Serialize, Deserialize)]
pub struct MemoryInfo {
    pub total: u64,
    pub used: u64,
    pub available: u64,
    pub percent: u8,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct DiskInfo {
    pub total: u64,
    pub used: u64,
    pub available: u64,
    pub percent: u8,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Resources {
    pub cpu: u8,
    pub memory: MemoryInfo,
    pub disk: Option<DiskInfo>,
    pub load_avg: Vec<f64>,
    pub uptime: u64,
    pub cores: usize,
    pub hostname: String,
    pub platform: String,
    pub arch: String,
}

#[tauri::command]
pub async fn system_resources() -> Resources {
    let mut sys = SYS.lock();
    // sysinfo recomienda dos refrescos de CPU separados por ≥200ms, pero aquí
    // usamos un refresh simple — el frontend re-llama cada 3s, ya da el delta.
    sys.refresh_cpu_all();
    let now = Instant::now();
    let elapsed_ms = now.duration_since(*LAST_CPU_REFRESH.lock()).as_millis();
    if elapsed_ms < 200 {
        std::thread::sleep(std::time::Duration::from_millis(200));
        sys.refresh_cpu_all();
    }
    *LAST_CPU_REFRESH.lock() = Instant::now();

    sys.refresh_memory();

    let cpu_avg = {
        let cpus = sys.cpus();
        if cpus.is_empty() { 0.0 } else {
            cpus.iter().map(|c| c.cpu_usage()).sum::<f32>() / cpus.len() as f32
        }
    };
    let total_mem = sys.total_memory();
    let available_mem = sys.available_memory();
    let used_mem = total_mem.saturating_sub(available_mem);
    let mem_percent = if total_mem > 0 {
        ((used_mem as f64 / total_mem as f64) * 100.0).round() as u8
    } else { 0 };

    // Disk: pick the one that contains $HOME
    let disks = Disks::new_with_refreshed_list();
    let home = dirs::home_dir().unwrap_or_default();
    let disk = disks.list().iter()
        .filter(|d| home.starts_with(d.mount_point()))
        .max_by_key(|d| d.mount_point().as_os_str().len())
        .map(|d| {
            let total = d.total_space();
            let avail = d.available_space();
            let used = total.saturating_sub(avail);
            let pct = if total > 0 {
                ((used as f64 / total as f64) * 100.0).round() as u8
            } else { 0 };
            DiskInfo { total, used, available: avail, percent: pct }
        });

    let load_avg = System::load_average();
    Resources {
        cpu: cpu_avg.round().min(100.0).max(0.0) as u8,
        memory: MemoryInfo {
            total: total_mem, used: used_mem, available: available_mem,
            percent: mem_percent,
        },
        disk,
        load_avg: vec![load_avg.one, load_avg.five, load_avg.fifteen],
        uptime: System::uptime(),
        cores: sys.cpus().len(),
        hostname: System::host_name().unwrap_or_default(),
        platform: std::env::consts::OS.into(),
        arch: std::env::consts::ARCH.into(),
    }
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Service {
    pub id: String,
    pub name: String,
    pub status: String,
    pub cpu: f32,
    pub memory: u64,
    pub uptime: u64,
    pub script: String,
    pub source: String,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct ServicesResp {
    pub backend: String,
    pub services: Vec<Service>,
}

#[tauri::command]
pub async fn system_services() -> ServicesResp {
    // Primero probar PM2 si está instalado
    if has_pm2() {
        if let Ok(out) = Command::new("pm2").arg("jlist").output() {
            if out.status.success() {
                if let Ok(procs) = serde_json::from_slice::<serde_json::Value>(&out.stdout) {
                    if let Some(arr) = procs.as_array() {
                        let services = arr.iter().filter_map(|p| {
                            Some(Service {
                                id: p.get("pm_id")?.to_string(),
                                name: p.get("name")?.as_str()?.to_string(),
                                status: p.get("pm2_env")?.get("status")?.as_str().unwrap_or("unknown").to_string(),
                                cpu: p.get("monit")?.get("cpu")?.as_f64().unwrap_or(0.0) as f32,
                                memory: p.get("monit")?.get("memory")?.as_u64().unwrap_or(0),
                                uptime: 0,
                                script: p.get("pm2_env")?.get("pm_exec_path")?.as_str().unwrap_or("").to_string(),
                                source: "pm2".into(),
                            })
                        }).collect();
                        return ServicesResp { backend: "pm2".into(), services };
                    }
                }
            }
        }
    }

    // Fallback: procesos del usuario actual via sysinfo
    let mut sys = SYS.lock();
    sys.refresh_processes(ProcessesToUpdate::All, true);
    let uid = users_uid();
    let mut services: Vec<Service> = sys.processes().values()
        .filter(|p| match p.user_id() {
            Some(u) => u.to_string() == uid.to_string(),
            None => false,
        })
        .filter_map(|p| {
            let name = p.name().to_string_lossy().to_string();
            if is_noise(&name) { return None; }
            Some(Service {
                id: p.pid().to_string(),
                name,
                status: "running".into(),
                cpu: p.cpu_usage(),
                memory: p.memory(),
                uptime: p.run_time() * 1000,
                script: p.cmd().iter().map(|s| s.to_string_lossy()).collect::<Vec<_>>().join(" ").chars().take(80).collect(),
                source: "sysinfo".into(),
            })
        })
        .collect();
    services.sort_by(|a, b| b.cpu.partial_cmp(&a.cpu).unwrap_or(std::cmp::Ordering::Equal));
    services.truncate(20);
    ServicesResp { backend: "sysinfo".into(), services }
}

/// Control de proceso: start/stop/restart/logs.
/// Solo funciona con backend PM2 (usa pm2 CLI); para procesos sysinfo
/// devuelve error porque no podemos "reiniciar" un proceso arbitrario.
#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ServiceActionArgs {
    pub id: String,
    pub action: String,   // "start" | "stop" | "restart" | "delete"
}

#[tauri::command]
pub async fn service_action(args: ServiceActionArgs) -> Result<(), String> {
    if !has_pm2() { return Err("pm2 no disponible — no se puede controlar el proceso".into()); }
    crate::lib_internal::audit::log(
        "system",
        "service_action",
        serde_json::json!({"id": &args.id, "action": &args.action}),
    );
    let action = match args.action.as_str() {
        "start" | "stop" | "restart" | "delete" => args.action.as_str(),
        _ => return Err(format!("acción desconocida: {}", args.action)),
    };
    let out = Command::new("pm2").arg(action).arg(&args.id)
        .output().map_err(|e| format!("pm2: {}", e))?;
    if !out.status.success() {
        return Err(String::from_utf8_lossy(&out.stderr).to_string());
    }
    Ok(())
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ServiceLogs {
    pub stdout: String,
    pub stderr: String,
}

#[tauri::command]
pub async fn service_logs(id: String, lines: Option<usize>) -> Result<ServiceLogs, String> {
    if !has_pm2() { return Err("pm2 no disponible".into()); }
    let n = lines.unwrap_or(100).to_string();
    let out = Command::new("pm2").args(["logs", &id, "--lines", &n, "--nostream", "--raw"])
        .output().map_err(|e| format!("pm2 logs: {}", e))?;
    // pm2 logs mezcla los dos streams; lo dejamos como único bloque
    Ok(ServiceLogs {
        stdout: String::from_utf8_lossy(&out.stdout).to_string(),
        stderr: String::from_utf8_lossy(&out.stderr).to_string(),
    })
}

fn has_pm2() -> bool {
    Command::new("which").arg("pm2").output()
        .map(|o| o.status.success()).unwrap_or(false)
}

fn users_uid() -> u32 {
    unsafe { libc_getuid() }
}

extern "C" {
    #[link_name = "getuid"]
    fn libc_getuid() -> u32;
}

fn is_noise(name: &str) -> bool {
    matches!(name, "ps" | "sh" | "bash" | "zsh" | "systemd" | "sshd" | "-bash")
}
