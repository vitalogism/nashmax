//! Trace JSON validation, safe path/filename construction, atomic persistence,
//! and native file-manager reveal (Explorer on Windows, Finder on macOS).

use chrono::Utc;
use serde_json::{json, Value};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

/// Strips any character outside `[A-Za-z0-9_-]` so timestamps can never inject
/// path separators, drive letters, colons, or traversal segments (`..`).
pub fn sanitize_timestamp(raw: &str) -> String {
    let cleaned: String = raw
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .collect();
    if cleaned.is_empty() {
        "0".to_string()
    } else {
        cleaned
    }
}

/// Builds the trace filename: `set19-dummy-trace-<timestamp>.json`.
pub fn trace_filename(stamp: &str) -> String {
    format!("set19-dummy-trace-{}.json", sanitize_timestamp(stamp))
}

/// Resolves the platform-native traces directory:
/// - Windows: `%APPDATA%\NashMaxCapture\traces`
/// - macOS:   `~/Library/Application Support/NashMaxCapture/traces`
/// - Linux:   `$XDG_DATA_HOME/NashMaxCapture/traces` or `~/.local/share/NashMaxCapture/traces`
pub fn traces_dir() -> Result<PathBuf, String> {
    #[cfg(windows)]
    {
        if let Some(appdata) = std::env::var_os("APPDATA").filter(|v| !v.is_empty()) {
            return Ok(PathBuf::from(appdata).join("NashMaxCapture").join("traces"));
        }
        if let Some(profile) = std::env::var_os("USERPROFILE").filter(|v| !v.is_empty()) {
            return Ok(PathBuf::from(profile)
                .join("AppData")
                .join("Roaming")
                .join("NashMaxCapture")
                .join("traces"));
        }
        Err("Could not determine %APPDATA% directory.".to_string())
    }

    #[cfg(target_os = "macos")]
    {
        if let Some(home) = std::env::var_os("HOME").filter(|v| !v.is_empty()) {
            return Ok(PathBuf::from(home)
                .join("Library")
                .join("Application Support")
                .join("NashMaxCapture")
                .join("traces"));
        }
        Err("Could not determine HOME directory.".to_string())
    }

    #[cfg(all(unix, not(target_os = "macos")))]
    {
        if let Some(xdg) = std::env::var_os("XDG_DATA_HOME").filter(|v| !v.is_empty()) {
            return Ok(PathBuf::from(xdg).join("NashMaxCapture").join("traces"));
        }
        if let Some(home) = std::env::var_os("HOME").filter(|v| !v.is_empty()) {
            return Ok(PathBuf::from(home)
                .join(".local")
                .join("share")
                .join("NashMaxCapture")
                .join("traces"));
        }
        Err("Could not determine user data directory.".to_string())
    }
}

/// Validates and saves a trace JSON string into the platform traces folder,
/// revealing it in Explorer / Finder when `reveal` is true.
pub fn save_trace_json(json_str: &str, reveal: bool) -> Value {
    let dir = match traces_dir() {
        Ok(d) => d,
        Err(msg) => return json!({ "ok": false, "message": msg }),
    };
    let stamp = Utc::now().format("%Y-%m-%dT%H%M%SZ").to_string();
    save_trace_json_into(json_str, &dir, &stamp, reveal)
}

/// Core testable implementation that writes into a caller-supplied directory.
pub fn save_trace_json_into(json_str: &str, dir: &Path, stamp: &str, reveal: bool) -> Value {
    if serde_json::from_str::<Value>(json_str).is_err() {
        return json!({
            "ok": false,
            "message": "The trace is not valid JSON."
        });
    }

    if let Err(err) = fs::create_dir_all(dir) {
        return json!({
            "ok": false,
            "message": format!("Could not create traces directory: {err}")
        });
    }

    let filename = trace_filename(stamp);
    let file_path = dir.join(&filename);
    let tmp_path = dir.join(format!(".{filename}.tmp"));

    if let Err(err) = fs::write(&tmp_path, json_str.as_bytes()) {
        return json!({
            "ok": false,
            "message": format!("Could not write the trace: {err}")
        });
    }

    if let Err(err) = fs::rename(&tmp_path, &file_path) {
        let _ = fs::remove_file(&tmp_path);
        if let Err(write_err) = fs::write(&file_path, json_str.as_bytes()) {
            return json!({
                "ok": false,
                "message": format!("Could not write the trace: {err} ({write_err})")
            });
        }
    }

    if reveal {
        reveal_in_file_manager(&file_path);
    }

    json!({
        "ok": true,
        "path": file_path.to_string_lossy().to_string(),
        "bytes": json_str.len()
    })
}

fn reveal_in_file_manager(path: &Path) {
    #[cfg(windows)]
    {
        let _ = Command::new("explorer.exe")
            .arg(format!("/select,{}", path.display()))
            .spawn();
    }

    #[cfg(target_os = "macos")]
    {
        let _ = Command::new("open").arg("-R").arg(path).spawn();
    }

    #[cfg(all(unix, not(target_os = "macos")))]
    {
        if let Some(parent) = path.parent() {
            let _ = Command::new("xdg-open").arg(parent).spawn();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sanitize_timestamp_removes_unsafe_characters() {
        assert_eq!(sanitize_timestamp("2026-12-10T17:30:05Z"), "2026-12-10T173005Z");
        assert_eq!(sanitize_timestamp("../../etc/passwd"), "etcpasswd");
        assert_eq!(sanitize_timestamp("..\\..\\evil:file*?.json"), "evilfilejson");
        assert_eq!(sanitize_timestamp(":::///\\\\\\"), "0");
    }

    #[test]
    fn trace_filename_prevents_path_traversal() {
        let name = trace_filename("../2026:12:10/..\\foo");
        assert!(name.starts_with("set19-dummy-trace-"));
        assert!(name.ends_with(".json"));
        assert!(!name.contains('/'));
        assert!(!name.contains('\\'));
        assert!(!name.contains(':'));
        assert!(!name.contains(".."));
    }

    #[test]
    fn save_trace_json_rejects_invalid_json() {
        let tmp = std::env::temp_dir().join(format!("nashmax-trace-bad-{}", std::process::id()));
        let res = save_trace_json_into("{not valid json", &tmp, "2026-12-10T120000Z", false);
        assert_eq!(res["ok"], false);
        assert!(res["message"].as_str().unwrap_or("").contains("not valid JSON"));
        let _ = fs::remove_dir_all(&tmp);
    }

    #[test]
    fn save_trace_json_writes_and_returns_metadata() {
        let tmp = std::env::temp_dir().join(format!("nashmax-trace-ok-{}", std::process::id()));
        let _ = fs::remove_dir_all(&tmp);
        let payload = r#"{"schema":"nashmax.capture.trace/0","dummy":true}"#;
        let res = save_trace_json_into(payload, &tmp, "2026-12-10T17:15:00Z", false);

        assert_eq!(res["ok"], true);
        assert_eq!(res["bytes"], payload.len());
        let saved_path = PathBuf::from(res["path"].as_str().expect("path string"));
        assert_eq!(
            saved_path.file_name().and_then(|s| s.to_str()),
            Some("set19-dummy-trace-2026-12-10T171500Z.json")
        );
        assert_eq!(fs::read_to_string(&saved_path).unwrap(), payload);

        let _ = fs::remove_dir_all(&tmp);
    }
}
