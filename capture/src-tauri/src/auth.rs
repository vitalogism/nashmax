//! NashMax account controller for Windows (and cross-platform tests):
//! - Cryptographic PKCE S256 (`code_verifier`: 32 random bytes base64url, `state`: 24 random bytes base64url)
//! - Windows Credential Manager persistence via `keyring` (`service = "com.nashmax.capture.auth"`)
//!   with safe in-memory fallback when Credential Manager is unavailable
//! - Strict constant-time `state` verification for `nashmax://auth/callback`
//! - Full parity with `Sources/Auth.swift` across all 11 auth commands.

use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use rand::rngs::OsRng;
use rand::RngCore;
use reqwest::Client;
use serde_json::{json, Map, Value};
use sha2::{Digest, Sha256};
use std::collections::{HashMap, HashSet};
use std::sync::Mutex;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use subtle::ConstantTimeEq;
use url::Url;

pub const KEYRING_SERVICE: &str = "com.nashmax.capture.auth";
pub const REDIRECT_URI: &str = "nashmax://auth/callback";
pub const DEFAULT_LOCAL_AUTH_BASE: &str = "http://127.0.0.1:8788";
pub const PROD_AUTH_BASE: &str = "https://auth.nashmax.com";
pub const DEFAULT_LOCAL_SITE_BASE: &str = "http://127.0.0.1:8765";
pub const PROD_SITE_BASE: &str = "https://nashmax.com";
pub const CLIENT_PLATFORM: &str = "windows";

fn unix_now() -> f64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs_f64())
        .unwrap_or(0.0)
}

// ----------------------------------------------------------------------------- PKCE + crypto helpers

/// Generates `byte_len` cryptographically random bytes encoded as base64url without padding.
pub fn pkce_random(byte_len: usize) -> String {
    let mut bytes = vec![0u8; byte_len];
    OsRng.fill_bytes(&mut bytes);
    URL_SAFE_NO_PAD.encode(&bytes)
}

/// Computes S256 PKCE `code_challenge = BASE64URL(SHA256(ASCII(code_verifier)))`.
pub fn pkce_challenge_s256(verifier: &str) -> String {
    let digest = Sha256::digest(verifier.as_bytes());
    URL_SAFE_NO_PAD.encode(digest)
}

/// Constant-time equality comparison for OAuth `state` parameters.
pub fn constant_time_eq(a: &str, b: &str) -> bool {
    bool::from(a.as_bytes().ct_eq(b.as_bytes()))
}

// ----------------------------------------------------------------------------- Deep-link callback parsing

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum CallbackOutcome {
    Code { code: String, state: String },
    Error { error: String, state: String },
}

/// Strictly parses `nashmax://auth/callback?code=...&state=...` (or `?error=...&state=...`).
pub fn parse_callback_url(raw: &str) -> Result<CallbackOutcome, String> {
    let url = Url::parse(raw.trim()).map_err(|_| "That link isn't a NashMax sign-in.".to_string())?;
    if url.scheme() != "nashmax" || url.host_str() != Some("auth") || url.path() != "/callback" {
        return Err("That link isn't a NashMax sign-in.".to_string());
    }

    let mut state: Option<String> = None;
    let mut code: Option<String> = None;
    let mut error: Option<String> = None;

    for (k, v) in url.query_pairs() {
        match k.as_ref() {
            "state" if state.is_none() => state = Some(v.into_owned()),
            "code" if code.is_none() => code = Some(v.into_owned()),
            "error" if error.is_none() => error = Some(v.into_owned()),
            _ => {}
        }
    }

    let state = state
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "The link carried no state.".to_string())?;

    if let Some(err) = error.filter(|e| !e.is_empty()) {
        return Ok(CallbackOutcome::Error { error: err, state });
    }

    let code = code
        .filter(|c| !c.trim().is_empty())
        .ok_or_else(|| "The link carried no code.".to_string())?;

    Ok(CallbackOutcome::Code { code, state })
}

/// Extracts a `nashmax://` deep-link URI from CLI argv (used by Windows single-instance forwarding).
pub fn extract_nashmax_url_from_args<I, S>(args: I) -> Option<String>
where
    I: IntoIterator<Item = S>,
    S: AsRef<str>,
{
    for arg in args {
        let trimmed = arg.as_ref().trim().trim_matches('"').trim_matches('\'');
        if trimmed.len() >= 10 && trimmed[..10].eq_ignore_ascii_case("nashmax://") {
            return Some(trimmed.to_string());
        }
    }
    None
}

// ----------------------------------------------------------------------------- External URL allowlist + browser open

/// Allows opening only `nashmax.com`, `*.nashmax.com`, `127.0.0.1`, and `localhost` over http(s).
pub fn validate_external_url(raw: &str) -> Result<Url, String> {
    let url = Url::parse(raw.trim()).map_err(|_| {
        "Only nashmax.com and local NashMax pages open from the deck.".to_string()
    })?;
    let scheme_ok = matches!(url.scheme(), "https" | "http");
    let host_ok = url.host_str().map_or(false, |h| {
        let lower = h.to_ascii_lowercase();
        lower == "nashmax.com"
            || lower.ends_with(".nashmax.com")
            || lower == "127.0.0.1"
            || lower == "localhost"
    });
    if !scheme_ok || !host_ok {
        return Err("Only nashmax.com and local NashMax pages open from the deck.".to_string());
    }
    Ok(url)
}

/// Opens a validated URL in the user's default system browser without flashing a console window.
pub fn open_in_browser(url: &str) -> bool {
    #[cfg(windows)]
    {
        use std::ffi::OsStr;
        use std::os::windows::ffi::OsStrExt;
        use windows::core::PCWSTR;
        use windows::Win32::Foundation::HWND;
        use windows::Win32::UI::Shell::ShellExecuteW;
        use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;

        let verb: Vec<u16> = OsStr::new("open")
            .encode_wide()
            .chain(std::iter::once(0))
            .collect();
        let target: Vec<u16> = OsStr::new(url)
            .encode_wide()
            .chain(std::iter::once(0))
            .collect();
        let res = unsafe {
            ShellExecuteW(
                HWND::default(),
                PCWSTR(verb.as_ptr()),
                PCWSTR(target.as_ptr()),
                PCWSTR::null(),
                PCWSTR::null(),
                SW_SHOWNORMAL,
            )
        };
        (res.0 as isize) > 32
    }

    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(url)
            .status()
            .map(|s| s.success())
            .unwrap_or(false)
    }

    #[cfg(all(unix, not(target_os = "macos")))]
    {
        std::process::Command::new("xdg-open")
            .arg(url)
            .status()
            .map(|s| s.success())
            .unwrap_or(false)
    }
}

/// Opens the local Daily 5 dev server when it answers HTTP 200 within 800 ms, else live nashmax.com.
pub async fn open_daily_url(http: &Client) -> Value {
    let local = format!("{DEFAULT_LOCAL_SITE_BASE}/daily/");
    let live = format!("{PROD_SITE_BASE}/daily/");
    let is_local = http
        .head(&local)
        .timeout(Duration::from_millis(800))
        .send()
        .await
        .map(|r| r.status().as_u16() == 200)
        .unwrap_or(false);
    let chosen = if is_local { local } else { live };
    let ok = open_in_browser(&chosen);
    json!({ "ok": ok, "url": chosen, "local": is_local })
}

// ----------------------------------------------------------------------------- Credential store abstraction

pub trait CredentialStore: Send + Sync {
    fn storage_label(&self) -> &'static str;
    fn read(&self, account: &str) -> Result<Option<String>, String>;
    fn write(&self, account: &str, value: &str) -> Result<(), String>;
    fn delete(&self, account: &str) -> Result<(), String>;
}

/// Native OS credential store backed by `keyring`:
/// Windows Credential Manager on Windows, macOS Keychain on macOS.
pub struct OsKeyringStore {
    service: String,
}

impl OsKeyringStore {
    pub fn new(service: impl Into<String>) -> Self {
        Self {
            service: service.into(),
        }
    }
}

impl CredentialStore for OsKeyringStore {
    fn storage_label(&self) -> &'static str {
        #[cfg(windows)]
        {
            "credential_manager"
        }
        #[cfg(target_os = "macos")]
        {
            "keychain"
        }
        #[cfg(all(unix, not(target_os = "macos")))]
        {
            "keyring"
        }
    }

    fn read(&self, account: &str) -> Result<Option<String>, String> {
        let entry = keyring::Entry::new(&self.service, account).map_err(|e| e.to_string())?;
        match entry.get_password() {
            Ok(secret) => Ok(Some(secret)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(err) => Err(err.to_string()),
        }
    }

    fn write(&self, account: &str, value: &str) -> Result<(), String> {
        let entry = keyring::Entry::new(&self.service, account).map_err(|e| e.to_string())?;
        entry.set_password(value).map_err(|e| e.to_string())
    }

    fn delete(&self, account: &str) -> Result<(), String> {
        let entry = keyring::Entry::new(&self.service, account).map_err(|e| e.to_string())?;
        match entry.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(err) => Err(err.to_string()),
        }
    }
}

/// Isolated in-memory store used by unit tests or when OS credential storage is disabled.
#[derive(Default)]
pub struct MemoryStore {
    items: Mutex<HashMap<String, String>>,
}

impl CredentialStore for MemoryStore {
    fn storage_label(&self) -> &'static str {
        "memory"
    }

    fn read(&self, account: &str) -> Result<Option<String>, String> {
        Ok(self.items.lock().unwrap().get(account).cloned())
    }

    fn write(&self, account: &str, value: &str) -> Result<(), String> {
        self.items
            .lock()
            .unwrap()
            .insert(account.to_string(), value.to_string());
        Ok(())
    }

    fn delete(&self, account: &str) -> Result<(), String> {
        self.items.lock().unwrap().remove(account);
        Ok(())
    }
}

// ----------------------------------------------------------------------------- AuthController

pub fn detect_device_label() -> String {
    let raw = std::env::var("COMPUTERNAME")
        .or_else(|_| std::env::var("HOSTNAME"))
        .unwrap_or_else(|_| {
            #[cfg(windows)]
            {
                "Windows PC".to_string()
            }
            #[cfg(not(windows))]
            {
                "Desktop".to_string()
            }
        });
    let cleaned: String = raw
        .trim()
        .chars()
        .filter(|c| !c.is_control())
        .take(40)
        .collect();
    if cleaned.is_empty() {
        "Windows PC".to_string()
    } else {
        cleaned
    }
}

pub struct AuthController {
    http: Client,
    store: Box<dyn CredentialStore>,
    app_version: String,
    device_label: String,
    session: Option<Map<String, Value>>,
    pending: Option<Map<String, Value>>,
    storage: String,
    storage_note: String,
    server: Option<String>,
    site: Option<String>,
    offline: bool,
    message: String,
}

impl AuthController {
    pub fn new(app_version: impl Into<String>) -> Self {
        Self::with_store(app_version, Box::new(OsKeyringStore::new(KEYRING_SERVICE)))
    }

    pub fn with_store(app_version: impl Into<String>, store: Box<dyn CredentialStore>) -> Self {
        let http = Client::builder()
            .timeout(Duration::from_secs(15))
            .build()
            .unwrap_or_else(|_| Client::new());

        let initial_storage = store.storage_label().to_string();
        let mut ctrl = Self {
            http,
            store,
            app_version: app_version.into(),
            device_label: detect_device_label(),
            session: None,
            pending: None,
            storage: initial_storage,
            storage_note: String::new(),
            server: None,
            site: None,
            offline: false,
            message: String::new(),
        };
        ctrl.load();
        ctrl
    }

    pub fn http_client(&self) -> &Client {
        &self.http
    }

    pub fn signed_in(&self) -> bool {
        self.session.is_some()
    }

    pub fn waiting(&self) -> bool {
        self.pending.is_some()
    }

    pub fn user(&self) -> Option<&Map<String, Value>> {
        self.session.as_ref()?.get("user")?.as_object()
    }

    fn load(&mut self) {
        if self.storage == "memory" {
            return;
        }
        match self.store.read("session") {
            Ok(Some(raw)) => {
                if let Ok(Value::Object(obj)) = serde_json::from_str::<Value>(&raw) {
                    self.session = Some(obj);
                }
            }
            Ok(None) => {}
            Err(err) => {
                self.storage = "memory".to_string();
                self.storage_note = format!(
                    "Credential Manager unavailable ({err}). You'll sign in again next launch."
                );
            }
        }
        if self.storage != "memory" {
            if let Ok(Some(raw)) = self.store.read("pending") {
                if let Ok(Value::Object(obj)) = serde_json::from_str::<Value>(&raw) {
                    let started = obj.get("started").and_then(Value::as_f64).unwrap_or(0.0);
                    if unix_now() - started < 600.0 {
                        self.pending = Some(obj);
                    }
                }
            }
        }
    }

    fn persist(&mut self, account: &str, value: Option<&Map<String, Value>>) {
        if self.storage == "memory" {
            return;
        }
        let Some(obj) = value else {
            let _ = self.store.delete(account);
            return;
        };
        let Ok(encoded) = serde_json::to_string(obj) else {
            return;
        };
        if let Err(err) = self.store.write(account, &encoded) {
            self.storage = "memory".to_string();
            self.storage_note = format!(
                "Credential Manager refused the tokens ({err}). You'll sign in again next launch."
            );
        }
    }

    fn save_session(&mut self, mut res: Map<String, Value>, base: &str) {
        let has_access = res.get("access_token").and_then(Value::as_str).is_some();
        let has_refresh = res.get("refresh_token").and_then(Value::as_str).is_some();
        if !has_access || !has_refresh {
            return;
        }
        let expires_in = res
            .get("expires_in")
            .and_then(Value::as_f64)
            .unwrap_or(900.0);
        res.insert("base".to_string(), Value::String(base.to_string()));
        res.insert("expires_at".to_string(), json!(unix_now() + expires_in));
        let to_store = res.clone();
        self.session = Some(res);
        self.persist("session", Some(&to_store));
        self.message.clear();
        self.offline = false;
    }

    fn clear_session(&mut self, note: &str) {
        self.session = None;
        self.persist("session", None);
        self.message = note.to_string();
    }

    fn set_pending(&mut self, pending: Option<Map<String, Value>>) {
        let copy = pending.clone();
        self.pending = pending;
        self.persist("pending", copy.as_ref());
    }

    /// Exact payload contract expected by `ui/app.js` (`applyAuth`).
    pub fn payload(&self) -> Value {
        let mut out = Map::new();
        out.insert("signedIn".to_string(), json!(self.signed_in()));
        out.insert("storage".to_string(), json!(self.storage));
        out.insert("storageNote".to_string(), json!(self.storage_note));
        out.insert(
            "server".to_string(),
            self.server
                .as_ref()
                .map_or(Value::Null, |s| Value::String(s.clone())),
        );
        out.insert(
            "site".to_string(),
            self.site
                .as_ref()
                .map_or(Value::Null, |s| Value::String(s.clone())),
        );
        out.insert("offline".to_string(), json!(self.offline));
        out.insert("pending".to_string(), json!(self.waiting()));
        out.insert("message".to_string(), json!(self.message));
        out.insert("device".to_string(), json!(self.device_label));
        if let Some(user) = self.session.as_ref().and_then(|s| s.get("user")) {
            out.insert("user".to_string(), user.clone());
        }
        if let Some(sid) = self.session.as_ref().and_then(|s| s.get("session_id")) {
            out.insert("sessionId".to_string(), sid.clone());
        }
        Value::Object(out)
    }

    // ------------------------------------------------------------------------- Server & site discovery

    pub async fn resolve_server(&mut self) -> Option<String> {
        let mut candidates = Vec::new();
        if let Ok(env_base) = std::env::var("NASHMAX_AUTH_BASE") {
            if !env_base.trim().is_empty() {
                candidates.push(env_base);
            }
        }
        if let Some(session_base) = self
            .session
            .as_ref()
            .and_then(|s| s.get("base"))
            .and_then(Value::as_str)
        {
            candidates.push(session_base.to_string());
        }
        candidates.push(DEFAULT_LOCAL_AUTH_BASE.to_string());
        candidates.push(PROD_AUTH_BASE.to_string());

        let mut seen = HashSet::new();
        for raw in candidates {
            let trimmed = raw.trim().trim_end_matches('/').to_string();
            if trimmed.is_empty() || !seen.insert(trimmed.clone()) {
                continue;
            }
            let health_url = format!("{trimmed}/api/auth/health");
            let resp = self
                .http
                .get(&health_url)
                .timeout(Duration::from_millis(1500))
                .send()
                .await;
            if let Ok(r) = resp {
                if r.status().as_u16() == 200 {
                    if let Ok(j) = r.json::<Value>().await {
                        if j.get("service").and_then(Value::as_str) == Some("nashmax-auth") {
                            self.server = Some(trimmed.clone());
                            return Some(trimmed);
                        }
                    }
                }
            }
        }
        self.server = None;
        None
    }

    pub async fn resolve_site(&mut self) -> String {
        if let Ok(env_site) = std::env::var("NASHMAX_SITE_URL") {
            let trimmed = env_site.trim().trim_end_matches('/').to_string();
            if !trimmed.is_empty() {
                self.site = Some(trimmed.clone());
                return trimmed;
            }
        }
        let local_probe = format!("{DEFAULT_LOCAL_SITE_BASE}/account/");
        let up = self
            .http
            .head(&local_probe)
            .timeout(Duration::from_millis(800))
            .send()
            .await
            .map(|r| r.status().as_u16() == 200)
            .unwrap_or(false);
        let chosen = if up {
            DEFAULT_LOCAL_SITE_BASE.to_string()
        } else {
            PROD_SITE_BASE.to_string()
        };
        self.site = Some(chosen.clone());
        chosen
    }

    // ------------------------------------------------------------------------- HTTP helper

    async fn call(
        &self,
        base: &str,
        method: reqwest::Method,
        path: &str,
        body: Option<Value>,
        token: Option<&str>,
    ) -> (u16, Map<String, Value>) {
        let url = format!("{}{}", base.trim_end_matches('/'), path);
        let mut req = self
            .http
            .request(method, &url)
            .header("Accept", "application/json")
            .header(
                "User-Agent",
                format!("NashMaxCapture/{} (Windows)", self.app_version),
            );

        if let Some(tok) = token {
            req = req.header("Authorization", format!("Bearer {tok}"));
        }
        if let Some(payload) = body {
            req = req.json(&payload);
        }

        match req.send().await {
            Ok(resp) => {
                let status = resp.status().as_u16();
                let parsed = resp
                    .json::<Value>()
                    .await
                    .ok()
                    .and_then(|v| v.as_object().cloned())
                    .unwrap_or_default();
                (status, parsed)
            }
            Err(_) => (
                0,
                Self::failure_obj(
                    "network",
                    "Can't reach the NashMax account server. Check your connection and try again.",
                ),
            ),
        }
    }

    fn failure_obj(code: &str, message: &str) -> Map<String, Value> {
        let mut m = Map::new();
        m.insert(
            "error".to_string(),
            json!({ "code": code, "message": message }),
        );
        m
    }

    fn error_message(obj: &Map<String, Value>) -> String {
        obj.get("error")
            .and_then(Value::as_object)
            .and_then(|e| e.get("message"))
            .and_then(Value::as_str)
            .unwrap_or("Something went wrong. Try again.")
            .to_string()
    }

    fn result_payload(&self, status: u16, mut obj: Map<String, Value>) -> Value {
        if (200..300).contains(&status) {
            obj.insert("ok".to_string(), Value::Bool(true));
            obj.remove("access_token");
            obj.remove("refresh_token");
            obj.insert("auth".to_string(), self.payload());
            return Value::Object(obj);
        }
        let err = obj
            .get("error")
            .and_then(Value::as_object)
            .cloned()
            .unwrap_or_default();
        json!({
            "ok": false,
            "status": status,
            "code": err.get("code").cloned().unwrap_or_else(|| json!("error")),
            "field": err.get("field").cloned().unwrap_or(Value::Null),
            "message": Self::error_message(&obj),
            "auth": self.payload(),
        })
    }

    fn no_server(&self) -> Value {
        json!({
            "ok": false,
            "code": "no_server",
            "message": "Can't reach the NashMax account server. Start it (python3 server/auth_server.py) or set NASHMAX_AUTH_BASE.",
            "auth": self.payload(),
        })
    }

    // ------------------------------------------------------------------------- Token management

    async fn access_token(&mut self) -> Option<String> {
        let (token, expires_at) = {
            let s = self.session.as_ref()?;
            let tok = s.get("access_token")?.as_str()?.to_string();
            let exp = s.get("expires_at").and_then(Value::as_f64).unwrap_or(0.0);
            (tok, exp)
        };
        if expires_at - 30.0 > unix_now() {
            return Some(token);
        }
        if self.refresh().await {
            self.session
                .as_ref()
                .and_then(|s| s.get("access_token"))
                .and_then(Value::as_str)
                .map(ToOwned::to_owned)
        } else {
            None
        }
    }

    pub async fn refresh(&mut self) -> bool {
        let (rt, base) = {
            let Some(s) = self.session.as_ref() else {
                return false;
            };
            let Some(rt) = s.get("refresh_token").and_then(Value::as_str) else {
                return false;
            };
            let Some(base) = s.get("base").and_then(Value::as_str) else {
                return false;
            };
            (rt.to_string(), base.to_string())
        };

        let (status, json_obj) = self
            .call(
                &base,
                reqwest::Method::POST,
                "/api/auth/refresh",
                Some(json!({ "refresh_token": rt })),
                None,
            )
            .await;

        if status == 200 {
            self.save_session(json_obj, &base);
            return true;
        }
        if status == 0 {
            self.offline = true;
            return false;
        }
        if status == 409 {
            // Another instance rotated the refresh token; reload from Credential Manager.
            self.load();
            return self
                .session
                .as_ref()
                .and_then(|s| s.get("refresh_token"))
                .and_then(Value::as_str)
                .map_or(false, |cur| cur != rt);
        }
        let msg = Self::error_message(&json_obj);
        self.clear_session(&msg);
        false
    }

    // ------------------------------------------------------------------------- All 11 auth bridge commands

    pub async fn status(&mut self, validate: bool) -> Value {
        if validate {
            let maybe_base = self
                .session
                .as_ref()
                .and_then(|s| s.get("base"))
                .and_then(Value::as_str)
                .map(ToOwned::to_owned);

            if let Some(base) = maybe_base {
                if let Some(token) = self.access_token().await {
                    let (code, obj) = self
                        .call(&base, reqwest::Method::GET, "/api/auth/me", None, Some(&token))
                        .await;
                    if code == 200 {
                        if let Some(user) = obj.get("user").cloned() {
                            if let Some(mut next) = self.session.clone() {
                                next.insert("user".to_string(), user);
                                let to_store = next.clone();
                                self.session = Some(next);
                                self.persist("session", Some(&to_store));
                                self.offline = false;
                            }
                        }
                    } else if code == 401 {
                        self.clear_session(
                            "This PC was signed out of NashMax. Sign in again.",
                        );
                    } else if code == 0 {
                        self.offline = true;
                    }
                }
            }
        }
        if self.server.is_none() {
            let _ = self.resolve_server().await;
        }
        self.payload()
    }

    pub async fn login(&mut self, arg: Value) -> Value {
        let Some(base) = self.resolve_server().await else {
            return self.no_server();
        };
        let obj = arg.as_object().cloned().unwrap_or_default();
        let body = json!({
            "email": obj.get("email").cloned().unwrap_or_else(|| json!("")),
            "password": obj.get("password").cloned().unwrap_or_else(|| json!("")),
            "client": CLIENT_PLATFORM,
            "device_label": self.device_label,
        });
        let (status, res) = self
            .call(&base, reqwest::Method::POST, "/api/auth/login", Some(body), None)
            .await;
        if status == 200 {
            self.save_session(res.clone(), &base);
        }
        self.result_payload(status, res)
    }

    pub async fn register(&mut self, arg: Value) -> Value {
        let Some(base) = self.resolve_server().await else {
            return self.no_server();
        };
        let src = arg.as_object().cloned().unwrap_or_default();
        let mut body = Map::new();
        body.insert("client".to_string(), json!(CLIENT_PLATFORM));
        body.insert("device_label".to_string(), json!(self.device_label));
        for key in ["email", "password", "display_name", "riot_id", "riot_region"] {
            if let Some(v) = src.get(key) {
                body.insert(key.to_string(), v.clone());
            }
        }
        let (status, res) = self
            .call(
                &base,
                reqwest::Method::POST,
                "/api/auth/register",
                Some(Value::Object(body)),
                None,
            )
            .await;
        if status == 200 {
            self.save_session(res.clone(), &base);
        }
        self.result_payload(status, res)
    }

    pub async fn forgot_password(&mut self, arg: Value) -> Value {
        let Some(base) = self.resolve_server().await else {
            return self.no_server();
        };
        let email = arg
            .as_object()
            .and_then(|o| o.get("email"))
            .cloned()
            .unwrap_or_else(|| json!(""));
        let (status, res) = self
            .call(
                &base,
                reqwest::Method::POST,
                "/api/auth/password/forgot",
                Some(json!({ "email": email })),
                None,
            )
            .await;
        self.result_payload(status, res)
    }

    pub async fn verify_email(&mut self, code: &str) -> Value {
        let base = self
            .session
            .as_ref()
            .and_then(|s| s.get("base"))
            .and_then(Value::as_str)
            .map(ToOwned::to_owned);
        let token = self.access_token().await;
        let (Some(base), Some(token)) = (base, token) else {
            return json!({
                "ok": false,
                "message": "Sign in first.",
                "auth": self.payload(),
            });
        };
        let (status, res) = self
            .call(
                &base,
                reqwest::Method::POST,
                "/api/auth/verify-email",
                Some(json!({ "code": code })),
                Some(&token),
            )
            .await;
        if status == 200 {
            let _ = self.status(true).await;
        }
        self.result_payload(status, res)
    }

    pub async fn sign_out(&mut self) -> Value {
        if let Some(s) = self.session.clone() {
            if let Some(base) = s.get("base").and_then(Value::as_str) {
                let token = s.get("access_token").and_then(Value::as_str);
                let rt = s
                    .get("refresh_token")
                    .and_then(Value::as_str)
                    .unwrap_or("");
                let _ = self
                    .call(
                        base,
                        reqwest::Method::POST,
                        "/api/auth/logout",
                        Some(json!({ "refresh_token": rt })),
                        token,
                    )
                    .await;
            }
        }
        self.clear_session("");
        json!({ "ok": true, "auth": self.payload() })
    }

    /// Builds the browser PKCE hand-off URL and persists the pending verifier & state.
    pub fn build_browser_auth_url(
        &mut self,
        base: &str,
        site: &str,
    ) -> Result<String, String> {
        let verifier = pkce_random(32);
        let state = pkce_random(24);
        let challenge = pkce_challenge_s256(&verifier);

        let mut pending = Map::new();
        pending.insert("state".to_string(), json!(state));
        pending.insert("verifier".to_string(), json!(verifier));
        pending.insert("base".to_string(), json!(base));
        pending.insert("started".to_string(), json!(unix_now()));
        self.set_pending(Some(pending));

        let mut url = Url::parse(&format!("{}/account/", site.trim_end_matches('/')))
            .map_err(|_| "Couldn't build the sign-in address.".to_string())?;
        url.query_pairs_mut()
            .append_pair("app", CLIENT_PLATFORM)
            .append_pair("state", &state)
            .append_pair("code_challenge", &challenge)
            .append_pair("code_challenge_method", "S256")
            .append_pair("redirect_uri", REDIRECT_URI)
            .append_pair("device_label", &self.device_label)
            .append_pair("device", &self.device_label)
            .append_pair("authBase", base);

        self.message.clear();
        Ok(url.to_string())
    }

    pub async fn start_browser(&mut self, mode: &str, open: bool) -> Value {
        let Some(base) = self.resolve_server().await else {
            return self.no_server();
        };
        let site = self.resolve_site().await;
        let url = match self.build_browser_auth_url(&base, &site) {
            Ok(u) => u,
            Err(msg) => return json!({ "ok": false, "message": msg, "auth": self.payload() }),
        };
        if open {
            let _ = open_in_browser(&url);
        }
        json!({
            "ok": true,
            "url": url,
            "mode": mode,
            "auth": self.payload(),
        })
    }

    pub fn cancel_browser(&mut self) -> Value {
        self.set_pending(None);
        self.message.clear();
        json!({ "ok": true, "auth": self.payload() })
    }

    /// Validates `nashmax://auth/callback?code=...&state=...` with strict constant-time state check.
    /// Forged states are rejected WITHOUT clearing the active pending sign-in request.
    pub async fn handle_callback(&mut self, raw_url: &str) -> Value {
        let parsed = match parse_callback_url(raw_url) {
            Ok(outcome) => outcome,
            Err(msg) => return json!({ "ok": false, "message": msg, "auth": self.payload() }),
        };

        let Some(expected_state) = self
            .pending
            .as_ref()
            .and_then(|p| p.get("state"))
            .and_then(Value::as_str)
            .map(ToOwned::to_owned)
        else {
            self.message =
                "This sign-in didn't start in this app, or it expired. Choose Sign in again."
                    .to_string();
            return json!({ "ok": false, "message": self.message, "auth": self.payload() });
        };

        let incoming_state = match &parsed {
            CallbackOutcome::Code { state, .. } | CallbackOutcome::Error { state, .. } => state,
        };

        if !constant_time_eq(incoming_state, &expected_state) {
            self.message =
                "This sign-in belongs to another request. Choose Sign in again.".to_string();
            return json!({
                "ok": false,
                "code": "state_mismatch",
                "message": self.message,
                "auth": self.payload(),
            });
        }

        match parsed {
            CallbackOutcome::Error { error, .. } => {
                self.set_pending(None);
                self.message = if error == "access_denied" {
                    "Sign-in was cancelled in the browser.".to_string()
                } else {
                    format!("The browser reported: {error}.")
                };
                json!({ "ok": false, "message": self.message, "auth": self.payload() })
            }
            CallbackOutcome::Code { code, .. } => self.exchange(&code).await,
        }
    }

    pub async fn exchange(&mut self, code: &str) -> Value {
        let (verifier, base) = {
            let Some(p) = self.pending.as_ref() else {
                return json!({
                    "ok": false,
                    "code": "no_pending",
                    "message": "Start with Continue in browser, approve there, then paste the code it shows.",
                    "auth": self.payload(),
                });
            };
            let Some(v) = p.get("verifier").and_then(Value::as_str) else {
                return json!({
                    "ok": false,
                    "code": "no_pending",
                    "message": "Start with Continue in browser, approve there, then paste the code it shows.",
                    "auth": self.payload(),
                });
            };
            let Some(b) = p.get("base").and_then(Value::as_str) else {
                return json!({
                    "ok": false,
                    "code": "no_pending",
                    "message": "Start with Continue in browser, approve there, then paste the code it shows.",
                    "auth": self.payload(),
                });
            };
            (v.to_string(), b.to_string())
        };

        let body = json!({
            "code": code.trim(),
            "code_verifier": verifier,
            "redirect_uri": REDIRECT_URI,
            "device_label": self.device_label,
            "client": CLIENT_PLATFORM,
        });
        let (status, res) = self
            .call(
                &base,
                reqwest::Method::POST,
                "/api/auth/desktop/token",
                Some(body),
                None,
            )
            .await;

        if status == 200 {
            self.save_session(res.clone(), &base);
            self.set_pending(None);
        } else {
            self.message = Self::error_message(&res);
            let err_code = res
                .get("error")
                .and_then(Value::as_object)
                .and_then(|e| e.get("code"))
                .and_then(Value::as_str);
            if err_code == Some("invalid_grant") {
                self.set_pending(None);
            }
        }
        self.result_payload(status, res)
    }

    pub async fn open_account_web(&mut self) -> Value {
        let site = self.resolve_site().await;
        let Ok(mut url) = Url::parse(&format!("{}/account/", site.trim_end_matches('/'))) else {
            return json!({ "ok": false });
        };
        let auth_base = self.server.clone().or_else(|| {
            self.session
                .as_ref()
                .and_then(|s| s.get("base"))
                .and_then(Value::as_str)
                .map(ToOwned::to_owned)
        });
        if let Some(base) = auth_base {
            url.query_pairs_mut().append_pair("authBase", &base);
        }
        let target = url.to_string();
        let ok = open_in_browser(&target);
        json!({ "ok": ok, "url": target })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pkce_s256_matches_rfc7636_test_vector() {
        // RFC 7636 Appendix B official test vector
        let verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
        let expected = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";
        assert_eq!(pkce_challenge_s256(verifier), expected);
    }

    #[test]
    fn pkce_random_generates_expected_lengths_and_entropy() {
        let v1 = pkce_random(32);
        let v2 = pkce_random(32);
        assert_eq!(v1.len(), 43); // 32 bytes -> 43 base64url chars without padding
        assert_ne!(v1, v2);
        assert!(!v1.contains('+'));
        assert!(!v1.contains('/'));
        assert!(!v1.contains('='));

        let state = pkce_random(24);
        assert_eq!(state.len(), 32); // 24 bytes -> 32 base64url chars without padding

        let challenge = pkce_challenge_s256(&v1);
        assert_eq!(challenge.len(), 43);
    }

    #[test]
    fn parses_valid_and_rejects_invalid_callback_urls() {
        let ok = parse_callback_url("nashmax://auth/callback?code=NMX-ABCD-EFGH-JKLM&state=s12345678")
            .expect("valid callback");
        assert_eq!(
            ok,
            CallbackOutcome::Code {
                code: "NMX-ABCD-EFGH-JKLM".to_string(),
                state: "s12345678".to_string(),
            }
        );

        let err = parse_callback_url("nashmax://auth/callback?error=access_denied&state=s12345678")
            .expect("error callback");
        assert_eq!(
            err,
            CallbackOutcome::Error {
                error: "access_denied".to_string(),
                state: "s12345678".to_string(),
            }
        );

        // Wrong scheme / host / path / missing params
        assert!(parse_callback_url("https://nashmax.com/auth/callback?code=x&state=y").is_err());
        assert!(parse_callback_url("nashmax://evil/callback?code=x&state=y").is_err());
        assert!(parse_callback_url("nashmax://auth/other?code=x&state=y").is_err());
        assert!(parse_callback_url("nashmax://auth/callback?code=x").is_err());
        assert!(parse_callback_url("nashmax://auth/callback?state=y").is_err());
    }

    #[tokio::test]
    async fn handle_callback_rejects_forged_state_and_preserves_pending() {
        let mut ctrl = AuthController::with_store("0.1.0", Box::new(MemoryStore::default()));
        let auth_url = ctrl
            .build_browser_auth_url("http://127.0.0.1:8788", "https://nashmax.com")
            .expect("url");
        let parsed = Url::parse(&auth_url).unwrap();
        let params: HashMap<_, _> = parsed.query_pairs().into_owned().collect();

        assert_eq!(params.get("app").map(String::as_str), Some("windows"));
        assert_eq!(
            params.get("code_challenge_method").map(String::as_str),
            Some("S256")
        );
        assert_eq!(
            params.get("redirect_uri").map(String::as_str),
            Some(REDIRECT_URI)
        );
        assert!(params.contains_key("device_label"));
        assert_eq!(params.get("state").unwrap().len(), 32);
        assert_eq!(params.get("code_challenge").unwrap().len(), 43);

        // Forged state must be rejected with state_mismatch while keeping pending active
        let forged = format!(
            "nashmax://auth/callback?code=NMX-1111-2222-3333&state=forged_{}",
            params["state"]
        );
        let res = ctrl.handle_callback(&forged).await;
        assert_eq!(res["ok"], false);
        assert_eq!(res["code"], "state_mismatch");
        assert!(ctrl.waiting(), "forged callback must not cancel legitimate pending login");

        // Matching state with access_denied cancels pending cleanly
        let denied = format!(
            "nashmax://auth/callback?error=access_denied&state={}",
            params["state"]
        );
        let res2 = ctrl.handle_callback(&denied).await;
        assert_eq!(res2["ok"], false);
        assert!(!ctrl.waiting());
    }

    #[test]
    fn extracts_nashmax_deep_link_from_windows_cli_args() {
        let args = [
            r"C:\Users\Player\AppData\Local\NashMax Capture\nashmax-capture.exe",
            "--flag",
            "\"nashmax://auth/callback?code=NMX-AAAA-BBBB-CCCC&state=xyz\"",
        ];
        assert_eq!(
            extract_nashmax_url_from_args(args),
            Some("nashmax://auth/callback?code=NMX-AAAA-BBBB-CCCC&state=xyz".to_string())
        );
        assert_eq!(
            extract_nashmax_url_from_args(["nashmax-capture.exe", "--minimized"]),
            None
        );
    }

    #[test]
    fn external_url_allowlist_matches_swift_host() {
        assert!(validate_external_url("https://nashmax.com/daily/").is_ok());
        assert!(validate_external_url("https://auth.nashmax.com/account/").is_ok());
        assert!(validate_external_url("http://127.0.0.1:8765/daily/").is_ok());
        assert!(validate_external_url("http://localhost:8765/account/").is_ok());

        assert!(validate_external_url("https://evilnashmax.com/").is_err());
        assert!(validate_external_url("https://example.com/").is_err());
        assert!(validate_external_url("file:///C:/Windows/win.ini").is_err());
        assert!(validate_external_url("javascript:alert(1)").is_err());
    }
}
