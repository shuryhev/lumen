//! Comandos nativos que la versión web no podía ofrecer.
//! open_url y open_path usan tauri-plugin-opener internamente cuando se
//! llaman desde el frontend — aquí ofrecemos wrappers con validación.
use std::process::Command;

/// Abre una URL en el navegador por defecto del sistema.
#[tauri::command]
pub fn open_url(url: String) -> Result<(), String> {
    if !(url.starts_with("http://") || url.starts_with("https://")) {
        return Err("only http(s) allowed".into());
    }
    Command::new("xdg-open").arg(&url).spawn().map_err(|e| e.to_string())?;
    Ok(())
}

/// Abre un archivo o carpeta en la app nativa asociada.
#[tauri::command]
pub fn open_path(path: String) -> Result<(), String> {
    if path.is_empty() { return Err("empty path".into()); }
    Command::new("xdg-open").arg(&path).spawn().map_err(|e| e.to_string())?;
    Ok(())
}

/// Cambia el fondo de pantalla de GNOME. En otros DE requiere otro comando.
#[tauri::command]
pub fn set_wallpaper(path: String) -> Result<(), String> {
    // Only GNOME supported for now — TODO: detect DE
    let uri = format!("file://{}", path);
    let out = Command::new("gsettings")
        .args(["set", "org.gnome.desktop.background", "picture-uri", &uri])
        .output()
        .map_err(|e| e.to_string())?;
    if !out.status.success() {
        return Err(String::from_utf8_lossy(&out.stderr).to_string());
    }
    // También el modo oscuro:
    let uri_dark = format!("file://{}", path);
    let _ = Command::new("gsettings")
        .args(["set", "org.gnome.desktop.background", "picture-uri-dark", &uri_dark])
        .output();
    Ok(())
}

/// Alterna pantalla completa de la ventana principal.
#[tauri::command]
pub fn window_set_fullscreen(
    window: tauri::Window,
    fullscreen: bool,
) -> Result<(), String> {
    window.set_fullscreen(fullscreen).map_err(|e| e.to_string())
}
