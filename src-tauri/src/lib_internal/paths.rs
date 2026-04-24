//! Validación y utilidades de paths.
//!
//! Endurecido con allowlist positiva (HOME o /tmp) + denylist de paths
//! sensibles (~/.ssh, ~/.gnupg, ~/.aws, tokens de git, keyrings, etc.)
//! que NUNCA deben ser accesibles por comandos de proyecto.

use std::path::{Path, PathBuf};

/// Devuelve el HOME del usuario. Panic-free: retorna "/" si no hay HOME.
pub fn home() -> PathBuf {
    dirs::home_dir().unwrap_or_else(|| PathBuf::from("/"))
}

/// Prefijos de paths que NUNCA deben ser accesibles desde comandos
/// invocables por el frontend o por MCPs. Aunque estén dentro de $HOME.
fn sensitive_prefixes() -> Vec<PathBuf> {
    let h = home();
    vec![
        h.join(".ssh"),
        h.join(".gnupg"),
        h.join(".aws"),
        h.join(".config/gh"),
        h.join(".config/gcloud"),
        h.join(".docker/config.json"),
        h.join(".npmrc"),
        h.join(".netrc"),
        h.join(".pypirc"),
        h.join(".pgpass"),
        h.join(".kube"),
        h.join(".password-store"),
        h.join(".mozilla"),
        h.join(".thunderbird"),
        h.join(".local/share/keyrings"),
        // ~/.claude.json contiene tokens API — solo accesible por comandos específicos
        h.join(".claude.json"),
    ]
}

/// Devuelve true si el path apunta a (o dentro de) una zona sensible que
/// debemos proteger explícitamente.
pub fn is_sensitive_path<P: AsRef<Path>>(p: P) -> bool {
    let p = p.as_ref();
    let canonical = std::fs::canonicalize(p).unwrap_or_else(|_| p.to_path_buf());
    for forbidden in sensitive_prefixes() {
        let c_forbidden = std::fs::canonicalize(&forbidden).unwrap_or(forbidden);
        if canonical == c_forbidden || canonical.starts_with(&c_forbidden) {
            return true;
        }
    }
    false
}

/// Valida que un path sea un proyecto aceptable: dentro de $HOME o /tmp,
/// sin traversal, y NO dentro de una zona sensible.
pub fn validate_project_path<P: AsRef<Path>>(p: P) -> bool {
    let p = p.as_ref();
    let s = p.to_string_lossy();
    if s.is_empty() || s.contains("..") || s.contains('\0') {
        return false;
    }
    if is_sensitive_path(p) {
        return false;
    }
    let canonical = match std::fs::canonicalize(p) {
        Ok(c) => c,
        Err(_) => p.to_path_buf(), // el path puede no existir aún (create)
    };
    let h = home();
    canonical == h
        || canonical.starts_with(&h)
        || canonical.starts_with("/tmp")
}

/// Detecta si un comando shell contiene operaciones destructivas que
/// deberían requerir confirmación explícita del usuario.
pub fn is_destructive_command(cmd: &str) -> bool {
    let normalized = cmd.trim().to_lowercase();
    // Lista conservadora — falsos positivos son mejor que falsos negativos aquí
    let patterns = [
        "rm -rf", "rm -r", "rm -f", "rm /",
        "dd if=", "dd of=",
        "mkfs", "fdisk", "parted",
        "shred", "wipe",
        ">: ", "> /dev/", "of=/dev/",
        "chmod -r 000", "chmod 000",
        ":(){ ", "fork(){",  // fork bomb
        "curl | sh", "curl | bash", "wget | sh", "wget | bash",
        "sudo rm", "sudo dd", "sudo mkfs",
        "drop database", "drop table", "truncate table",
        "git push --force", "git push -f",
    ];
    patterns.iter().any(|p| normalized.contains(p))
}
