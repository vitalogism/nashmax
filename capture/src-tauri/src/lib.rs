//! NashMax Capture Tauri v2 host (Windows + cross-platform tests).
//!
//! Shares 100% of `../ui/` directly via `frontendDist` and implements exact bridge parity
//! with the native macOS Swift host (`Sources/main.swift` + `Sources/Auth.swift`).

pub mod auth;
pub mod capture;
pub mod trace;

use auth::AuthController;
use serde_json::{json, Value};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex as StdMutex;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{
    AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, Size, State, WebviewWindow,
    WebviewWindowBuilder, WindowEvent,
};
use tauri_plugin_deep_link::DeepLinkExt;
use tokio::sync::Mutex as AsyncMutex;

pub const COMPACT_WIDTH: f64 = 420.0;
pub const COMPACT_HEIGHT: f64 = 720.0;
pub const FULL_WIDTH: f64 = 980.0;
pub const FULL_HEIGHT: f64 = 700.0;
pub const FULL_THRESHOLD: f64 = 760.0;

/// Full list of supported `nm_bridge` commands (exact parity with `Sources/main.swift` + Windows chrome).
pub const BRIDGE_COMMANDS: &[&str] = &[
    "checkTftWindow",
    "captureTestFrame",
    "openExternalUrl",
    "openDaily",
    "openPrivacySettings",
    "setCompactMode",
    "saveTraceJson",
    "stateChanged",
    "dragWindow",
    "zoomWindow",
    "minimizeWindow",
    "closeWindow",
    "authStatus",
    "authStartBrowser",
    "authCancelBrowser",
    "authExchangeCode",
    "authLogin",
    "authRegister",
    "authForgotPassword",
    "authVerifyEmail",
    "authRefresh",
    "authSignOut",
    "openAccountWeb",
];

struct TrayHandles {
    record_item: MenuItem<tauri::Wry>,
    compact_item: MenuItem<tauri::Wry>,
    account_item: MenuItem<tauri::Wry>,
    sign_in_item: MenuItem<tauri::Wry>,
    sign_out_item: MenuItem<tauri::Wry>,
}

pub struct AppState {
    pub auth: AsyncMutex<AuthController>,
    pub compact: AtomicBool,
    pub recording: AtomicBool,
    pub stage: StdMutex<Option<String>>,
    tray: StdMutex<Option<TrayHandles>>,
}

impl AppState {
    fn new(version: String) -> Self {
        Self {
            auth: AsyncMutex::new(AuthController::new(version)),
            compact: AtomicBool::new(false),
            recording: AtomicBool::new(false),
            stage: StdMutex::new(None),
            tray: StdMutex::new(None),
        }
    }
}

/// Pushes an event to the WebView via Tauri's `"nm-host"` channel (`window.__nmHost` in `ui/app.js`).
fn emit_host_event(app: &AppHandle, payload: Value) {
    let _ = app.emit("nm-host", payload);
}

fn show_main_window(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
    }
}

fn toggle_main_window(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let visible = win.is_visible().unwrap_or(false);
        let minimized = win.is_minimized().unwrap_or(false);
        if visible && !minimized {
            let _ = win.hide();
        } else {
            let _ = win.unminimize();
            let _ = win.show();
            let _ = win.set_focus();
        }
    }
}

fn update_tray_recording(app: &AppHandle, state: &AppState) {
    let recording = state.recording.load(Ordering::Relaxed);
    let stage = state.stage.lock().ok().and_then(|g| g.clone());

    if let Some(tray) = app.tray_by_id("main-tray") {
        let tooltip = if recording {
            match stage {
                Some(ref s) if !s.is_empty() => format!("NashMax Capture — Recording · {s}"),
                _ => "NashMax Capture — Recording".to_string(),
            }
        } else {
            "NashMax Capture".to_string()
        };
        let _ = tray.set_tooltip(Some(tooltip));
    }

    if let Ok(guard) = state.tray.lock() {
        if let Some(handles) = guard.as_ref() {
            let label = if recording {
                "Pause Demo Recording"
            } else {
                "Start Demo Recording"
            };
            let _ = handles.record_item.set_text(label);
        }
    }
}

fn update_tray_compact(state: &AppState, compact: bool) {
    if let Ok(guard) = state.tray.lock() {
        if let Some(handles) = guard.as_ref() {
            let label = if compact {
                "✓ Compact Mode"
            } else {
                "Compact Mode"
            };
            let _ = handles.compact_item.set_text(label);
        }
    }
}

fn update_tray_account(state: &AppState, auth_payload: &Value) {
    let Ok(guard) = state.tray.lock() else {
        return;
    };
    let Some(handles) = guard.as_ref() else {
        return;
    };

    let signed_in = auth_payload
        .get("signedIn")
        .and_then(Value::as_bool)
        .unwrap_or(false);
    let pending = auth_payload
        .get("pending")
        .and_then(Value::as_bool)
        .unwrap_or(false);

    if signed_in {
        let user = auth_payload.get("user").and_then(Value::as_object);
        let name = user
            .and_then(|u| u.get("display_name"))
            .and_then(Value::as_str)
            .unwrap_or("NashMax");
        let email_part = user
            .and_then(|u| u.get("email"))
            .and_then(Value::as_str)
            .map(|e| format!(" · {e}"))
            .unwrap_or_default();
        let _ = handles
            .account_item
            .set_text(format!("Signed in as {name}{email_part}"));
        let _ = handles.sign_in_item.set_text("Manage Account…");
        let _ = handles.sign_out_item.set_enabled(true);
    } else {
        let status_label = if pending {
            "Waiting for the browser…"
        } else {
            "Not signed in"
        };
        let _ = handles.account_item.set_text(status_label);
        let _ = handles.sign_in_item.set_text("Sign In…");
        let _ = handles.sign_out_item.set_enabled(false);
    }
}

fn push_auth_state(app: &AppHandle, state: &AppState, auth_payload: Value) {
    update_tray_account(state, &auth_payload);
    emit_host_event(
        app,
        json!({
            "type": "authChanged",
            "auth": auth_payload,
        }),
    );
}

fn apply_compact_mode(app: &AppHandle, state: &AppState, on: bool) {
    state.compact.store(on, Ordering::Relaxed);
    update_tray_compact(state, on);

    if let Some(win) = app.get_webview_window("main") {
        let (target_w, target_h) = if on {
            (COMPACT_WIDTH, COMPACT_HEIGHT)
        } else {
            (FULL_WIDTH, FULL_HEIGHT)
        };
        if win.is_maximized().unwrap_or(false) {
            let _ = win.unmaximize();
        }
        let scale = win.scale_factor().unwrap_or(1.0);
        let current_pos = win.outer_position().ok().map(|p| p.to_logical::<f64>(scale));

        let _ = win.set_size(Size::Logical(LogicalSize::new(target_w, target_h)));

        // Keep top-left corner anchored, clamping within the active monitor work area.
        if let (Some(pos), Ok(Some(monitor))) = (current_pos, win.current_monitor()) {
            let work = monitor.work_area();
            let mon_x = work.position.x as f64 / scale;
            let mon_y = work.position.y as f64 / scale;
            let mon_w = work.size.width as f64 / scale;
            let mon_h = work.size.height as f64 / scale;

            let mut x = pos.x;
            let mut y = pos.y;
            if x + target_w > mon_x + mon_w {
                x = (mon_x + mon_w - target_w).max(mon_x);
            }
            if y + target_h > mon_y + mon_h {
                y = (mon_y + mon_h - target_h).max(mon_y);
            }
            if (x - pos.x).abs() > 0.5 || (y - pos.y).abs() > 0.5 {
                let _ = win.set_position(LogicalPosition::new(x, y));
            }
        }
    }

    emit_host_event(
        app,
        json!({
            "type": "compactChanged",
            "compact": on,
        }),
    );
}

fn privacy_settings_response() -> Value {
    json!({
        "ok": true,
        "platform": "windows",
        "message": "Windows Graphics Capture requires no extra privacy toggle.",
    })
}

async fn handle_deep_link_url(app: AppHandle, raw_url: String) {
    if !raw_url.to_ascii_lowercase().starts_with("nashmax://") {
        return;
    }
    show_main_window(&app);
    let state = app.state::<AppState>();
    let (res, auth_payload) = {
        let mut auth = state.auth.lock().await;
        let res = auth.handle_callback(&raw_url).await;
        let payload = auth.payload();
        (res, payload)
    };
    push_auth_state(&app, &state, auth_payload);
    if res.get("ok").and_then(Value::as_bool) == Some(true) {
        show_main_window(&app);
    }
}

/// Core pure/headless dispatcher for bridge commands that do not require a live window handle.
/// Used directly by `nm_bridge` and verified by unit tests.
pub async fn dispatch_headless_command(
    auth: &AsyncMutex<AuthController>,
    cmd: &str,
    arg: Option<Value>,
) -> Option<Result<Value, String>> {
    match cmd {
        "checkTftWindow" => Some(Ok(capture::check_tft_window())),
        "captureTestFrame" => {
            let res = tokio::task::spawn_blocking(capture::capture_test_frame)
                .await
                .unwrap_or_else(|e| {
                    json!({ "granted": true, "ok": false, "message": format!("Capture task failed: {e}") })
                });
            Some(Ok(res))
        }
        "openExternalUrl" => {
            let Some(raw) = arg.as_ref().and_then(Value::as_str) else {
                return Some(Err("openExternalUrl needs a URL string".to_string()));
            };
            match auth::validate_external_url(raw) {
                Ok(url) => {
                    let s = url.to_string();
                    let ok = auth::open_in_browser(&s);
                    Some(Ok(json!({ "ok": ok, "url": s })))
                }
                Err(msg) => Some(Ok(json!({ "ok": false, "message": msg }))),
            }
        }
        "openDaily" => {
            let client = { auth.lock().await.http_client().clone() };
            Some(Ok(auth::open_daily_url(&client).await))
        }
        "openPrivacySettings" => Some(Ok(privacy_settings_response())),
        "saveTraceJson" => {
            let Some(raw) = arg.as_ref().and_then(Value::as_str) else {
                return Some(Err("saveTraceJson needs a JSON string".to_string()));
            };
            Some(Ok(trace::save_trace_json(raw, true)))
        }
        "authStatus" => {
            let validate = arg.as_ref().and_then(Value::as_bool).unwrap_or(false);
            let payload = auth.lock().await.status(validate).await;
            Some(Ok(payload))
        }
        "authStartBrowser" => {
            let mode = arg
                .as_ref()
                .and_then(Value::as_object)
                .and_then(|o| o.get("mode"))
                .and_then(Value::as_str)
                .map(|m| if m == "browser" { "browser" } else { "sheet" })
                .unwrap_or("browser");
            let res = auth.lock().await.start_browser(mode, true).await;
            Some(Ok(res))
        }
        "authCancelBrowser" => {
            let res = auth.lock().await.cancel_browser();
            Some(Ok(res))
        }
        "authExchangeCode" => {
            let Some(code) = arg.as_ref().and_then(Value::as_str).filter(|s| !s.is_empty()) else {
                return Some(Err("authExchangeCode needs the code".to_string()));
            };
            let res = auth.lock().await.exchange(code).await;
            Some(Ok(res))
        }
        "authLogin" => {
            let res = auth
                .lock()
                .await
                .login(arg.unwrap_or_else(|| json!({})))
                .await;
            Some(Ok(res))
        }
        "authRegister" => {
            let res = auth
                .lock()
                .await
                .register(arg.unwrap_or_else(|| json!({})))
                .await;
            Some(Ok(res))
        }
        "authForgotPassword" => {
            let res = auth
                .lock()
                .await
                .forgot_password(arg.unwrap_or_else(|| json!({})))
                .await;
            Some(Ok(res))
        }
        "authVerifyEmail" => {
            let code = arg
                .as_ref()
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_string();
            let res = auth.lock().await.verify_email(&code).await;
            Some(Ok(res))
        }
        "authRefresh" => {
            let mut guard = auth.lock().await;
            let ok = guard.refresh().await;
            let payload = guard.payload();
            Some(Ok(json!({ "ok": ok, "auth": payload })))
        }
        "authSignOut" => {
            let res = auth.lock().await.sign_out().await;
            Some(Ok(res))
        }
        "openAccountWeb" => {
            let res = auth.lock().await.open_account_web().await;
            Some(Ok(res))
        }
        _ => None,
    }
}

/// Single clean Tauri bridge implementing ALL 21+ commands with exact parity to `Sources/main.swift`.
#[tauri::command]
async fn nm_bridge(
    app: AppHandle,
    state: State<'_, AppState>,
    cmd: String,
    arg: Option<Value>,
) -> Result<Value, String> {
    // Window & tray commands handled directly with the live WebviewWindow.
    match cmd.as_str() {
        "setCompactMode" => {
            let on = arg.as_ref().and_then(Value::as_bool).unwrap_or(false);
            apply_compact_mode(&app, &state, on);
            return Ok(json!({ "ok": true, "compact": on }));
        }
        "stateChanged" => {
            let obj = arg.as_ref().and_then(Value::as_object);
            let recording = obj
                .and_then(|o| o.get("recording"))
                .and_then(Value::as_bool)
                .unwrap_or(false);
            let stage = obj
                .and_then(|o| o.get("stage"))
                .and_then(Value::as_str)
                .map(ToOwned::to_owned);
            state.recording.store(recording, Ordering::Relaxed);
            if let Ok(mut guard) = state.stage.lock() {
                *guard = stage;
            }
            update_tray_recording(&app, &state);
            return Ok(json!({ "ok": true }));
        }
        "dragWindow" => {
            if let Some(win) = app.get_webview_window("main") {
                let _ = win.start_dragging();
            }
            return Ok(json!({ "ok": true }));
        }
        "zoomWindow" => {
            let mut maximized = false;
            if let Some(win) = app.get_webview_window("main") {
                if win.is_maximized().unwrap_or(false) {
                    let _ = win.unmaximize();
                    maximized = false;
                } else {
                    let _ = win.maximize();
                    maximized = true;
                }
            }
            return Ok(json!({ "ok": true, "maximized": maximized }));
        }
        "minimizeWindow" => {
            if let Some(win) = app.get_webview_window("main") {
                let _ = win.minimize();
            }
            return Ok(json!({ "ok": true }));
        }
        "closeWindow" => {
            if let Some(win) = app.get_webview_window("main") {
                let _ = win.hide();
            }
            return Ok(json!({ "ok": true }));
        }
        _ => {}
    }

    if let Some(result) = dispatch_headless_command(&state.auth, &cmd, arg).await {
        let value = result?;
        // Sync tray & broadcast authChanged whenever an auth command may have changed account state.
        if matches!(
            cmd.as_str(),
            "authStatus"
                | "authStartBrowser"
                | "authCancelBrowser"
                | "authExchangeCode"
                | "authLogin"
                | "authRegister"
                | "authVerifyEmail"
                | "authRefresh"
                | "authSignOut"
        ) {
            let auth_payload = state.auth.lock().await.payload();
            push_auth_state(&app, &state, auth_payload);
            if cmd == "authExchangeCode" && value.get("ok").and_then(Value::as_bool) == Some(true) {
                show_main_window(&app);
            }
        }
        return Ok(value);
    }

    Err(format!("Unknown bridge command: {cmd}"))
}

fn build_system_tray(app: &AppHandle, state: &AppState) -> tauri::Result<()> {
    let show_item = MenuItem::with_id(app, "tray_show", "Show / Hide Window", true, None::<&str>)?;
    let record_item = MenuItem::with_id(
        app,
        "tray_record",
        "Start Demo Recording",
        true,
        None::<&str>,
    )?;
    let compact_item = MenuItem::with_id(app, "tray_compact", "Compact Mode", true, None::<&str>)?;
    let sep1 = PredefinedMenuItem::separator(app)?;
    let daily_item = MenuItem::with_id(app, "tray_daily", "Open Daily 5", true, None::<&str>)?;
    let sep2 = PredefinedMenuItem::separator(app)?;
    let account_item = MenuItem::with_id(app, "tray_account", "Not signed in", false, None::<&str>)?;
    let sign_in_item = MenuItem::with_id(app, "tray_signin", "Sign In…", true, None::<&str>)?;
    let sign_out_item = MenuItem::with_id(app, "tray_signout", "Sign Out", false, None::<&str>)?;
    let sep3 = PredefinedMenuItem::separator(app)?;
    let quit_item = MenuItem::with_id(app, "tray_quit", "Quit NashMax Capture", true, None::<&str>)?;

    let menu = Menu::with_items(
        app,
        &[
            &show_item,
            &record_item,
            &compact_item,
            &sep1,
            &daily_item,
            &sep2,
            &account_item,
            &sign_in_item,
            &sign_out_item,
            &sep3,
            &quit_item,
        ],
    )?;

    if let Ok(mut guard) = state.tray.lock() {
        *guard = Some(TrayHandles {
            record_item,
            compact_item,
            account_item,
            sign_in_item,
            sign_out_item,
        });
    }

    let mut builder = TrayIconBuilder::with_id("main-tray")
        .tooltip("NashMax Capture")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                toggle_main_window(tray.app_handle());
            }
        })
        .on_menu_event(|app, event| match event.id().as_ref() {
            "tray_show" => toggle_main_window(app),
            "tray_record" => {
                show_main_window(app);
                emit_host_event(app, json!({ "type": "toggleRecording" }));
            }
            "tray_compact" => {
                let st = app.state::<AppState>();
                let next = !st.compact.load(Ordering::Relaxed);
                apply_compact_mode(app, &st, next);
            }
            "tray_daily" => {
                let handle = app.clone();
                tauri::async_runtime::spawn(async move {
                    let st = handle.state::<AppState>();
                    let client = st.auth.lock().await.http_client().clone();
                    let _ = auth::open_daily_url(&client).await;
                });
            }
            "tray_signin" => {
                let handle = app.clone();
                tauri::async_runtime::spawn(async move {
                    let st = handle.state::<AppState>();
                    let signed_in = st.auth.lock().await.signed_in();
                    if signed_in {
                        let _ = st.auth.lock().await.open_account_web().await;
                    } else {
                        show_main_window(&handle);
                        emit_host_event(&handle, json!({ "type": "openAccount" }));
                    }
                });
            }
            "tray_signout" => {
                let handle = app.clone();
                tauri::async_runtime::spawn(async move {
                    let st = handle.state::<AppState>();
                    let payload = {
                        let mut auth = st.auth.lock().await;
                        let _ = auth.sign_out().await;
                        auth.payload()
                    };
                    push_auth_state(&handle, &st, payload);
                });
            }
            "tray_quit" => {
                app.exit(0);
            }
            _ => {}
        });

    if let Some(icon) = app.default_window_icon().cloned() {
        builder = builder.icon(icon);
    }

    let _ = builder.build(app)?;
    Ok(())
}

fn attach_window_listeners(app: &AppHandle, win: &WebviewWindow) {
    let app_handle = app.clone();
    let win_clone = win.clone();
    win.on_window_event(move |event| match event {
        WindowEvent::CloseRequested { api, .. } => {
            // Hide to Windows System Tray instead of terminating (matches macOS menu bar behavior).
            api.prevent_close();
            let _ = win_clone.hide();
        }
        WindowEvent::Resized(size) => {
            let scale = win_clone.scale_factor().unwrap_or(1.0);
            let logical_w = (size.width as f64) / scale;
            let is_compact = logical_w < FULL_THRESHOLD;
            let st = app_handle.state::<AppState>();
            let prev = st.compact.swap(is_compact, Ordering::Relaxed);
            if prev != is_compact {
                update_tray_compact(&st, is_compact);
                emit_host_event(
                    &app_handle,
                    json!({
                        "type": "compactChanged",
                        "compact": is_compact,
                    }),
                );
            }
        }
        _ => {}
    });
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            show_main_window(app);
            if let Some(url) = auth::extract_nashmax_url_from_args(argv) {
                let handle = app.clone();
                tauri::async_runtime::spawn(async move {
                    handle_deep_link_url(handle, url).await;
                });
            }
        }))
        .plugin(tauri_plugin_deep_link::init())
        .invoke_handler(tauri::generate_handler![nm_bridge])
        .setup(|app| {
            let version = app.package_info().version.to_string();
            let state = AppState::new(version.clone());
            app.manage(state);

            // Inject window.NM_NATIVE before any UI script executes (parity with WKUserScript in main.swift).
            let platform = if cfg!(windows) {
                "windows"
            } else if cfg!(target_os = "macos") {
                "macos"
            } else {
                std::env::consts::OS
            };
            let boot_script = format!(
                "window.NM_NATIVE = {{ platform: '{platform}', version: '{version}', host: 'tauri' }};"
            );

            let win_cfg = app
                .config()
                .app
                .windows
                .first()
                .cloned()
                .expect("main window config in tauri.conf.json");

            let main_window = WebviewWindowBuilder::from_config(app.handle(), &win_cfg)?
                .initialization_script(&boot_script)
                .on_navigation(|url| {
                    let scheme = url.scheme();
                    let host = url.host_str().unwrap_or("");
                    if scheme == "tauri" || host == "tauri.localhost" {
                        return true;
                    }
                    if scheme == "http" || scheme == "https" {
                        if auth::validate_external_url(url.as_str()).is_ok() {
                            let _ = auth::open_in_browser(url.as_str());
                        }
                        return false;
                    }
                    true
                })
                .build()?;

            attach_window_listeners(app.handle(), &main_window);

            // Build Windows system tray
            {
                let st = app.state::<AppState>();
                build_system_tray(app.handle(), &st)?;
                let initial_auth = st.auth.blocking_lock().payload();
                update_tray_account(&st, &initial_auth);
            }

            // Register nashmax:// deep-link scheme at runtime on Windows/Linux and listen for callbacks.
            #[cfg(any(target_os = "windows", target_os = "linux"))]
            {
                let _ = app.deep_link().register_all();
            }

            let dl_handle = app.handle().clone();
            app.deep_link().on_open_url(move |event| {
                for url in event.urls() {
                    let raw = url.to_string();
                    let handle = dl_handle.clone();
                    tauri::async_runtime::spawn(async move {
                        handle_deep_link_url(handle, raw).await;
                    });
                }
            });

            // Cold launch deep-link argument handling (when Windows starts the app from nashmax://).
            if let Some(startup_url) = auth::extract_nashmax_url_from_args(std::env::args()) {
                let handle = app.handle().clone();
                tauri::async_runtime::spawn(async move {
                    handle_deep_link_url(handle, startup_url).await;
                });
            } else {
                // Validate any stored Credential Manager session in the background.
                let handle = app.handle().clone();
                tauri::async_runtime::spawn(async move {
                    let st = handle.state::<AppState>();
                    let payload = st.auth.lock().await.status(true).await;
                    push_auth_state(&handle, &st, payload);
                });
            }

            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running NashMax Capture");
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::auth::MemoryStore;

    fn test_auth() -> AsyncMutex<AuthController> {
        AsyncMutex::new(AuthController::with_store(
            "0.1.0",
            Box::new(MemoryStore::default()),
        ))
    }

    #[tokio::test]
    async fn bridge_dispatches_all_core_commands() {
        let auth = test_auth();

        // checkTftWindow returns exact contract keys
        let tft = dispatch_headless_command(&auth, "checkTftWindow", None)
            .await
            .unwrap()
            .unwrap();
        assert!(tft.get("found").and_then(Value::as_bool).is_some());
        assert!(tft.get("status").and_then(Value::as_str).is_some());
        assert!(tft.get("scanned").and_then(Value::as_u64).is_some());

        // openPrivacySettings reports Windows no-toggle message
        let priv_res = dispatch_headless_command(&auth, "openPrivacySettings", None)
            .await
            .unwrap()
            .unwrap();
        assert_eq!(priv_res["ok"], true);
        assert_eq!(priv_res["platform"], "windows");
        assert!(priv_res["message"]
            .as_str()
            .unwrap()
            .contains("Windows Graphics Capture"));

        // openExternalUrl blocks non-NashMax URLs
        let blocked = dispatch_headless_command(
            &auth,
            "openExternalUrl",
            Some(json!("https://malicious.example/phish")),
        )
        .await
        .unwrap()
        .unwrap();
        assert_eq!(blocked["ok"], false);

        // openExternalUrl rejects missing string arg
        let bad_arg = dispatch_headless_command(&auth, "openExternalUrl", Some(json!(42)))
            .await
            .unwrap();
        assert!(bad_arg.is_err());

        // saveTraceJson rejects invalid JSON and missing string arg
        let bad_trace =
            dispatch_headless_command(&auth, "saveTraceJson", Some(json!("{broken")))
                .await
                .unwrap()
                .unwrap();
        assert_eq!(bad_trace["ok"], false);
        assert!(dispatch_headless_command(&auth, "saveTraceJson", None)
            .await
            .unwrap()
            .is_err());

        // authCancelBrowser succeeds cleanly
        let cancel = dispatch_headless_command(&auth, "authCancelBrowser", None)
            .await
            .unwrap()
            .unwrap();
        assert_eq!(cancel["ok"], true);
        assert_eq!(cancel["auth"]["pending"], false);

        // authExchangeCode rejects empty code and no-pending state
        assert!(
            dispatch_headless_command(&auth, "authExchangeCode", Some(json!("")))
                .await
                .unwrap()
                .is_err()
        );
        let no_pend = dispatch_headless_command(
            &auth,
            "authExchangeCode",
            Some(json!("NMX-AAAA-BBBB-CCCC")),
        )
        .await
        .unwrap()
        .unwrap();
        assert_eq!(no_pend["ok"], false);
        assert_eq!(no_pend["code"], "no_pending");

        // Unknown commands return None from headless dispatcher (and Err from nm_bridge)
        assert!(
            dispatch_headless_command(&auth, "nonExistentCommand", None)
                .await
                .is_none()
        );
    }

    #[test]
    fn bridge_command_inventory_contains_all_21_swift_commands_plus_windows_controls() {
        let required = [
            "checkTftWindow",
            "captureTestFrame",
            "openExternalUrl",
            "openDaily",
            "openPrivacySettings",
            "setCompactMode",
            "saveTraceJson",
            "stateChanged",
            "dragWindow",
            "zoomWindow",
            "minimizeWindow",
            "closeWindow",
            "authStatus",
            "authStartBrowser",
            "authCancelBrowser",
            "authExchangeCode",
            "authLogin",
            "authRegister",
            "authForgotPassword",
            "authVerifyEmail",
            "authRefresh",
            "authSignOut",
            "openAccountWeb",
        ];
        for cmd in required {
            assert!(
                BRIDGE_COMMANDS.contains(&cmd),
                "Missing bridge command {cmd}"
            );
        }
    }
}
