//! Automatic vault backups to a user-chosen folder (typically one synced by
//! iCloud Drive, Dropbox or Google Drive).
//!
//! Rules:
//! - The live vault always stays in the app data dir; only copies go out.
//! - At most one file per day (`dotwatcher-backup-YYYY-MM-DD.json`); today's
//!   file is rewritten when the vault changes.
//! - Writes are atomic (temp file in the same folder + rename) so a sync
//!   client never uploads a half-written file.
//! - Retention only ever deletes files DotWatcher itself wrote; files placed
//!   there by hand are never overwritten or deleted.
//! - API keys are stripped from the copies, and the AI log
//!   (`ai_gateway.jsonl`) is never included.

use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::fs::{self, File};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Manager};

const CONFIG_FILE: &str = "backup_settings.json";
const VAULT_FILE: &str = "dotwatcher_vault.json";
const RESTORE_DIR: &str = "restore-points";
const BACKUP_PREFIX: &str = "dotwatcher-backup-";
const DEFAULT_RETENTION: u32 = 30;
const MAX_RETENTION: u32 = 365;
const RESTORE_POINTS_KEEP: usize = 10;
const MAX_BACKUP_BYTES: u64 = 64 * 1024 * 1024;

static BACKUP_LOCK: Mutex<()> = Mutex::new(());

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct BackupConfig {
    pub enabled: bool,
    pub folder: Option<String>,
    pub retention: u32,
    pub last_backup_at: Option<u64>,
    pub last_backup_file: Option<String>,
    pub last_content_hash: Option<String>,
    pub last_error: Option<String>,
    /// Absolute paths of backup files written by DotWatcher.
    pub managed_files: Vec<String>,
}

impl Default for BackupConfig {
    fn default() -> Self {
        Self {
            enabled: false,
            folder: None,
            retention: DEFAULT_RETENTION,
            last_backup_at: None,
            last_backup_file: None,
            last_content_hash: None,
            last_error: None,
            managed_files: Vec::new(),
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupFileInfo {
    pub name: String,
    pub path: String,
    pub size_bytes: u64,
    pub modified_at: Option<u64>,
    pub managed: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupStatus {
    pub enabled: bool,
    pub folder: String,
    pub folder_is_default: bool,
    pub default_folder: String,
    pub folder_exists: bool,
    pub retention: u32,
    pub last_backup_at: Option<u64>,
    pub last_backup_file: Option<String>,
    pub last_error: Option<String>,
    pub backups: Vec<BackupFileInfo>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupRunResult {
    /// "written" | "unchanged" | "disabled" | "skippedForeign"
    pub outcome: String,
    pub file: Option<String>,
    pub status: BackupStatus,
}

#[derive(Debug, PartialEq)]
pub enum RunOutcome {
    Written(PathBuf),
    Unchanged(PathBuf),
    SkippedForeign(PathBuf),
}

// ---------------------------------------------------------------------------
// Pure helpers (unit-tested)
// ---------------------------------------------------------------------------

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

/// FNV-1a 64-bit; stable across builds, enough to detect content changes.
fn content_hash(bytes: &[u8]) -> String {
    let mut hash: u64 = 0xcbf29ce484222325;
    for b in bytes {
        hash ^= *b as u64;
        hash = hash.wrapping_mul(0x100000001b3);
    }
    format!("{:016x}", hash)
}

fn is_iso_date(s: &str) -> bool {
    let b = s.as_bytes();
    b.len() == 10
        && b[4] == b'-'
        && b[7] == b'-'
        && b.iter()
            .enumerate()
            .all(|(i, c)| i == 4 || i == 7 || c.is_ascii_digit())
}

pub fn backup_file_name(today: &str) -> String {
    format!("{}{}.json", BACKUP_PREFIX, today)
}

fn is_dated_backup_name(name: &str) -> bool {
    name.strip_prefix(BACKUP_PREFIX)
        .and_then(|rest| rest.strip_suffix(".json"))
        .map(is_iso_date)
        .unwrap_or(false)
}

/// Removes secrets from a vault before it leaves the machine's app data dir.
pub fn sanitize_vault(raw: &str) -> Result<String, String> {
    let mut value: Value = serde_json::from_str(raw)
        .map_err(|e| format!("El vault actual no es JSON válido: {}", e))?;
    if let Some(prefs) = value.get_mut("preferences").and_then(Value::as_object_mut) {
        if prefs.contains_key("tmdbApiKey") {
            prefs.insert("tmdbApiKey".into(), Value::String(String::new()));
        }
        if let Some(ai) = prefs.get_mut("aiConfig").and_then(Value::as_object_mut) {
            if ai.contains_key("apiKey") {
                ai.insert("apiKey".into(), Value::String(String::new()));
            }
        }
    }
    serde_json::to_string_pretty(&value)
        .map_err(|e| format!("No se pudo serializar el respaldo: {}", e))
}

/// Writes `bytes` to `dest` through a temp file in the same directory and an
/// atomic rename, so readers (and sync clients) never see a partial file.
pub fn atomic_write(dest: &Path, bytes: &[u8]) -> Result<(), String> {
    let dir = dest
        .parent()
        .ok_or_else(|| "Ruta de destino inválida".to_string())?;
    let file_name = dest
        .file_name()
        .and_then(|n| n.to_str())
        .ok_or_else(|| "Nombre de archivo inválido".to_string())?;
    let tmp = dir.join(format!(".{}.{}.tmp", file_name, std::process::id()));
    let result = (|| {
        let mut f = File::create(&tmp).map_err(|e| e.to_string())?;
        f.write_all(bytes).map_err(|e| e.to_string())?;
        f.sync_all().map_err(|e| e.to_string())?;
        drop(f);
        fs::rename(&tmp, dest).map_err(|e| e.to_string())
    })();
    if let Err(e) = result {
        let _ = fs::remove_file(&tmp);
        return Err(format!("No se pudo escribir {}: {}", file_name, e));
    }
    Ok(())
}

/// Deletes the oldest DotWatcher-managed backups beyond `keep`. Files not
/// written by DotWatcher are never touched. Also forgets managed entries
/// whose file no longer exists.
pub fn prune_managed(cfg: &mut BackupConfig, folder: &Path, keep: usize) {
    cfg.managed_files.retain(|p| Path::new(p).exists());
    let mut in_folder: Vec<String> = cfg
        .managed_files
        .iter()
        .filter(|p| {
            let path = Path::new(p);
            path.parent() == Some(folder)
                && path
                    .file_name()
                    .and_then(|n| n.to_str())
                    .map(is_dated_backup_name)
                    .unwrap_or(false)
        })
        .cloned()
        .collect();
    // Dated names sort chronologically; newest first.
    in_folder.sort_by(|a, b| b.cmp(a));
    for stale in in_folder.into_iter().skip(keep.max(1)) {
        if fs::remove_file(&stale).is_ok() || !Path::new(&stale).exists() {
            cfg.managed_files.retain(|p| p != &stale);
        }
    }
}

/// Core backup routine, independent of Tauri so it can be tested on temp dirs.
pub fn run_backup(
    cfg: &mut BackupConfig,
    vault_path: &Path,
    folder: &Path,
    today: &str,
) -> Result<RunOutcome, String> {
    if !is_iso_date(today) {
        return Err("Fecha de respaldo inválida".into());
    }
    if !vault_path.exists() {
        return Err("Todavía no hay un vault guardado para respaldar.".into());
    }
    let raw = fs::read_to_string(vault_path)
        .map_err(|e| format!("No se pudo leer el vault: {}", e))?;
    let sanitized = sanitize_vault(&raw)?;
    let hash = content_hash(sanitized.as_bytes());

    fs::create_dir_all(folder)
        .map_err(|e| format!("No se pudo crear la carpeta de respaldo: {}", e))?;
    let dest = folder.join(backup_file_name(today));
    let dest_str = dest.to_string_lossy().to_string();
    let is_managed = cfg.managed_files.iter().any(|p| p == &dest_str);

    if dest.exists() && !is_managed {
        return Ok(RunOutcome::SkippedForeign(dest));
    }
    if dest.exists()
        && cfg.last_backup_file.as_deref() == Some(dest_str.as_str())
        && cfg.last_content_hash.as_deref() == Some(hash.as_str())
    {
        return Ok(RunOutcome::Unchanged(dest));
    }

    atomic_write(&dest, sanitized.as_bytes())?;
    if !is_managed {
        cfg.managed_files.push(dest_str.clone());
    }
    cfg.last_backup_at = Some(now_ms());
    cfg.last_backup_file = Some(dest_str);
    cfg.last_content_hash = Some(hash);
    cfg.last_error = None;
    prune_managed(cfg, folder, cfg.retention as usize);
    Ok(RunOutcome::Written(dest))
}

pub fn list_backups(cfg: &BackupConfig, folder: &Path) -> Vec<BackupFileInfo> {
    let mut out: Vec<BackupFileInfo> = fs::read_dir(folder)
        .map(|entries| {
            entries
                .filter_map(Result::ok)
                .filter_map(|entry| {
                    let name = entry.file_name().to_string_lossy().to_string();
                    if !name.starts_with(BACKUP_PREFIX) || !name.ends_with(".json") {
                        return None;
                    }
                    let meta = entry.metadata().ok()?;
                    if !meta.is_file() {
                        return None;
                    }
                    let path = entry.path().to_string_lossy().to_string();
                    Some(BackupFileInfo {
                        managed: cfg.managed_files.iter().any(|p| p == &path),
                        name,
                        path,
                        size_bytes: meta.len(),
                        modified_at: meta
                            .modified()
                            .ok()
                            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                            .map(|d| d.as_millis() as u64),
                    })
                })
                .collect()
        })
        .unwrap_or_default();
    out.sort_by(|a, b| b.name.cmp(&a.name));
    out
}

// ---------------------------------------------------------------------------
// Tauri glue
// ---------------------------------------------------------------------------

fn data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("No se pudo resolver app_data_dir: {}", e))?;
    fs::create_dir_all(&dir)
        .map_err(|e| format!("No se pudo crear el directorio de datos: {}", e))?;
    Ok(dir)
}

fn default_folder(app: &AppHandle) -> PathBuf {
    #[cfg(target_os = "macos")]
    {
        if let Ok(home) = app.path().home_dir() {
            return home
                .join("Library")
                .join("Mobile Documents")
                .join("com~apple~CloudDocs")
                .join("DotWatcher");
        }
    }
    app.path()
        .document_dir()
        .or_else(|_| app.path().home_dir())
        .map(|d| d.join("DotWatcher Backups"))
        .unwrap_or_else(|_| PathBuf::from("DotWatcher Backups"))
}

fn load_config(dir: &Path) -> BackupConfig {
    fs::read_to_string(dir.join(CONFIG_FILE))
        .ok()
        .and_then(|raw| serde_json::from_str::<BackupConfig>(&raw).ok())
        .unwrap_or_default()
}

fn save_config(dir: &Path, cfg: &BackupConfig) -> Result<(), String> {
    let raw = serde_json::to_string_pretty(cfg)
        .map_err(|e| format!("No se pudo serializar la configuración: {}", e))?;
    atomic_write(&dir.join(CONFIG_FILE), raw.as_bytes())
}

fn effective_folder(app: &AppHandle, cfg: &BackupConfig) -> (PathBuf, bool) {
    match cfg.folder.as_deref().map(str::trim).filter(|f| !f.is_empty()) {
        Some(f) => (PathBuf::from(f), false),
        None => (default_folder(app), true),
    }
}

fn build_status(app: &AppHandle, cfg: &BackupConfig) -> BackupStatus {
    let (folder, is_default) = effective_folder(app, cfg);
    BackupStatus {
        enabled: cfg.enabled,
        folder: folder.to_string_lossy().to_string(),
        folder_is_default: is_default,
        default_folder: default_folder(app).to_string_lossy().to_string(),
        folder_exists: folder.is_dir(),
        retention: cfg.retention,
        last_backup_at: cfg.last_backup_at,
        last_backup_file: cfg.last_backup_file.clone(),
        last_error: cfg.last_error.clone(),
        backups: list_backups(cfg, &folder),
    }
}

fn validate_folder(app: &AppHandle, folder: &Path) -> Result<(), String> {
    if !folder.is_absolute() {
        return Err("La carpeta de respaldo debe ser una ruta absoluta.".into());
    }
    let data = data_dir(app)?;
    if folder.starts_with(&data) {
        return Err(
            "Elegí una carpeta fuera de los datos de la app (por ejemplo en iCloud Drive)."
                .into(),
        );
    }
    Ok(())
}

#[tauri::command]
pub fn backup_get_status(app: AppHandle) -> Result<BackupStatus, String> {
    let dir = data_dir(&app)?;
    Ok(build_status(&app, &load_config(&dir)))
}

#[tauri::command]
pub fn backup_update_config(
    app: AppHandle,
    enabled: bool,
    folder: Option<String>,
    retention: u32,
) -> Result<BackupStatus, String> {
    let _guard = BACKUP_LOCK.lock().map_err(|_| "Respaldo ocupado".to_string())?;
    let dir = data_dir(&app)?;
    let mut cfg = load_config(&dir);
    let folder = folder.map(|f| f.trim().to_string()).filter(|f| !f.is_empty());
    if let Some(f) = &folder {
        validate_folder(&app, Path::new(f))?;
    }
    cfg.folder = folder;
    cfg.retention = retention.clamp(1, MAX_RETENTION);
    cfg.enabled = enabled;
    if enabled {
        let (target, _) = effective_folder(&app, &cfg);
        fs::create_dir_all(&target)
            .map_err(|e| format!("No se pudo crear la carpeta de respaldo: {}", e))?;
    }
    save_config(&dir, &cfg)?;
    Ok(build_status(&app, &cfg))
}

/// `manual = true` is the "Respaldar ahora" button: it runs even when the
/// automatic backup is off. Automatic calls are no-ops while disabled.
#[tauri::command]
pub fn backup_run(app: AppHandle, today: String, manual: bool) -> Result<BackupRunResult, String> {
    let _guard = BACKUP_LOCK.lock().map_err(|_| "Respaldo ocupado".to_string())?;
    let dir = data_dir(&app)?;
    let mut cfg = load_config(&dir);
    if !cfg.enabled && !manual {
        return Ok(BackupRunResult {
            outcome: "disabled".into(),
            file: None,
            status: build_status(&app, &cfg),
        });
    }
    let (folder, _) = effective_folder(&app, &cfg);
    validate_folder(&app, &folder)?;
    let result = run_backup(&mut cfg, &dir.join(VAULT_FILE), &folder, &today);
    let (outcome, file) = match &result {
        Ok(RunOutcome::Written(p)) => ("written", Some(p)),
        Ok(RunOutcome::Unchanged(p)) => ("unchanged", Some(p)),
        Ok(RunOutcome::SkippedForeign(p)) => ("skippedForeign", Some(p)),
        Err(e) => {
            cfg.last_error = Some(e.clone());
            ("error", None)
        }
    };
    let file = file.map(|p| p.to_string_lossy().to_string());
    save_config(&dir, &cfg)?;
    result?;
    Ok(BackupRunResult {
        outcome: outcome.into(),
        file,
        status: build_status(&app, &cfg),
    })
}

/// Reads a backup chosen by the user so the UI can validate it before
/// restoring. Size-capped to avoid loading arbitrary huge files.
#[tauri::command]
pub fn backup_read_file(path: String) -> Result<String, String> {
    let p = Path::new(&path);
    let meta = fs::metadata(p).map_err(|e| format!("No se pudo abrir el archivo: {}", e))?;
    if !meta.is_file() {
        return Err("La ruta elegida no es un archivo.".into());
    }
    if meta.len() > MAX_BACKUP_BYTES {
        return Err("El archivo es demasiado grande para ser un respaldo de DotWatcher.".into());
    }
    fs::read_to_string(p).map_err(|e| format!("No se pudo leer el archivo: {}", e))
}

/// Saves a local copy of the current vault before a restore replaces it.
/// Kept in the app data dir (never in the synced folder); keeps the last 10.
#[tauri::command]
pub fn backup_create_restore_point(app: AppHandle, payload: String) -> Result<String, String> {
    serde_json::from_str::<Value>(&payload)
        .map_err(|e| format!("El vault actual no es JSON válido: {}", e))?;
    let dir = data_dir(&app)?.join(RESTORE_DIR);
    fs::create_dir_all(&dir)
        .map_err(|e| format!("No se pudo crear la carpeta de puntos de restauración: {}", e))?;
    let dest = dir.join(format!("vault-before-restore-{}.json", now_ms()));
    atomic_write(&dest, payload.as_bytes())?;

    let mut points: Vec<PathBuf> = fs::read_dir(&dir)
        .map(|it| {
            it.filter_map(Result::ok)
                .map(|e| e.path())
                .filter(|p| {
                    p.file_name()
                        .and_then(|n| n.to_str())
                        .map(|n| n.starts_with("vault-before-restore-") && n.ends_with(".json"))
                        .unwrap_or(false)
                })
                .collect()
        })
        .unwrap_or_default();
    points.sort_by(|a, b| b.cmp(a));
    for old in points.into_iter().skip(RESTORE_POINTS_KEEP) {
        let _ = fs::remove_file(old);
    }
    Ok(dest.to_string_lossy().to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(tag: &str) -> PathBuf {
        use std::sync::atomic::{AtomicU32, Ordering};
        static SEQ: AtomicU32 = AtomicU32::new(0);
        let n = SEQ.fetch_add(1, Ordering::SeqCst);
        let dir = std::env::temp_dir().join(format!("dw-backup-test-{}-{}-{}", tag, std::process::id(), n));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    const VAULT: &str = r#"{"version":1,"preferences":{"tmdbApiKey":"SECRET","aiConfig":{"apiKey":"SECRET2","model":"m"}},"library":[],"history":[]}"#;

    #[test]
    fn sanitize_strips_api_keys() {
        let out = sanitize_vault(VAULT).unwrap();
        assert!(!out.contains("SECRET"));
        let v: Value = serde_json::from_str(&out).unwrap();
        assert_eq!(v["preferences"]["aiConfig"]["model"], "m");
    }

    #[test]
    fn writes_once_per_day_and_detects_changes() {
        let data = temp_dir("data");
        let folder = temp_dir("cloud");
        let vault = data.join(VAULT_FILE);
        fs::write(&vault, VAULT).unwrap();
        let mut cfg = BackupConfig::default();

        let first = run_backup(&mut cfg, &vault, &folder, "2026-12-26").unwrap();
        assert!(matches!(first, RunOutcome::Written(_)));
        let second = run_backup(&mut cfg, &vault, &folder, "2026-12-26").unwrap();
        assert!(matches!(second, RunOutcome::Unchanged(_)));

        fs::write(&vault, VAULT.replace("\"m\"", "\"m2\"")).unwrap();
        let third = run_backup(&mut cfg, &vault, &folder, "2026-12-26").unwrap();
        assert!(matches!(third, RunOutcome::Written(_)));

        let names: Vec<_> = fs::read_dir(&folder).unwrap().filter_map(Result::ok).map(|e| e.file_name()).collect();
        assert_eq!(names.len(), 1, "no temp files left and one file per day: {:?}", names);
        let _ = fs::remove_dir_all(&data);
        let _ = fs::remove_dir_all(&folder);
    }

    #[test]
    fn never_overwrites_foreign_file() {
        let data = temp_dir("data");
        let folder = temp_dir("cloud");
        let vault = data.join(VAULT_FILE);
        fs::write(&vault, VAULT).unwrap();
        let manual = folder.join(backup_file_name("2026-12-26"));
        fs::write(&manual, "manual copy").unwrap();
        let mut cfg = BackupConfig::default();
        let out = run_backup(&mut cfg, &vault, &folder, "2026-12-26").unwrap();
        assert!(matches!(out, RunOutcome::SkippedForeign(_)));
        assert_eq!(fs::read_to_string(&manual).unwrap(), "manual copy");
        let _ = fs::remove_dir_all(&data);
        let _ = fs::remove_dir_all(&folder);
    }

    #[test]
    fn retention_only_deletes_managed_files() {
        let data = temp_dir("data");
        let folder = temp_dir("cloud");
        let vault = data.join(VAULT_FILE);
        fs::write(&vault, VAULT).unwrap();
        let foreign = folder.join(backup_file_name("2020-01-01"));
        fs::write(&foreign, "manual").unwrap();
        let mut cfg = BackupConfig { retention: 2, ..Default::default() };
        for day in ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04"] {
            run_backup(&mut cfg, &vault, &folder, day).unwrap();
        }
        let mut names: Vec<String> = fs::read_dir(&folder)
            .unwrap()
            .filter_map(Result::ok)
            .map(|e| e.file_name().to_string_lossy().to_string())
            .collect();
        names.sort();
        assert_eq!(
            names,
            vec![
                backup_file_name("2020-01-01"),
                backup_file_name("2026-12-03"),
                backup_file_name("2026-12-04"),
            ]
        );
        assert_eq!(cfg.managed_files.len(), 2);
        let _ = fs::remove_dir_all(&data);
        let _ = fs::remove_dir_all(&folder);
    }

    #[test]
    fn rejects_bad_dates() {
        assert!(is_iso_date("2026-12-26"));
        assert!(!is_iso_date("2026-12-2"));
        assert!(!is_iso_date("../../etc"));
    }
}
