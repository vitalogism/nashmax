# NashMax Capture

Desktop companion for NashMax, sharing 100% of the offline `ui/` frontend across two lightweight native hosts:

- **macOS (`Sources/*.swift`):** native AppKit window + menu bar item + `WKWebView` + ScreenCaptureKit + macOS Keychain (`build/NashMaxCapture.app`).
- **Windows (`src-tauri/`):** Tauri v2 (Rust + native Edge WebView2) + Windows System Tray + passive 100% Vanguard-safe Win32 capture + Windows Credential Manager + NSIS (`.exe`) & WiX (`.msi`) installers.

This build is a **dummy capture**: it replays a hand-authored Set 19 sample game and never reads a live match.

## Quick start

### macOS

```sh
./build.sh            # swiftc (arm64, macOS 14+), icon, bundle, ad-hoc sign, checks
./build.sh --verify   # + renders every UI state through the real web view into .impeccable/review/
open build/NashMaxCapture.app
```

### Windows

Prerequisites on Windows 10/11 (x64): Rust (`rustup`), Visual Studio C++ Build Tools, and Tauri CLI v2 (`cargo install tauri-cli --version "^2" --locked`). WebView2 is preinstalled on Windows 11 and bootstrapped automatically by the installer on Windows 10.

```powershell
.\build-windows.ps1            # builds NSIS (.exe) + WiX (.msi) installers via cargo tauri build
.\build-windows.ps1 -Verify    # + runs node --check ui/app.js and cargo test before bundling
```

Or run directly in `src-tauri/`:

```sh
cd src-tauri
cargo test                                    # unit tests (PKCE, callback validation, trace paths, bridge)
cargo check --target x86_64-pc-windows-msvc   # full Windows Win32 + Tauri v2 typecheck from macOS/Linux
```

GitHub Actions (`.github/workflows/build-windows.yml`) builds signed/unsigned `.exe` (NSIS) and `.msi` (WiX) installers plus `SHA256SUMS.txt` on `windows-latest`, supporting optional Azure Trusted Signing or PFX Authenticode secrets and automatic GitHub Release uploads on `v*` tags.

## Layout

| Path | What |
|---|---|
| `ui/` | Shared 100% across macOS & Windows: `index.html`, `app.css`, `app.js`, `game.js`, bundled fonts and Set 19 portraits |
| `Sources/main.swift`, `Sources/Auth.swift` | Native macOS host: AppKit window, menu bar item, `nm` bridge, Keychain & PKCE auth, snapshot mode |
| `src-tauri/src/lib.rs`, `main.rs` | Windows Tauri v2 host: frameless WebView2 window (`980×700`, compact `420×720`), system tray, single-instance + `nashmax://` deep-link, unified `nm_bridge` command |
| `src-tauri/src/capture.rs` | Passive Vanguard-safe Win32 window scanner (`EnumWindows`, `OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION)`, `QueryFullProcessImageNameW`) & `PrintWindow(PW_RENDERFULLCONTENT)` / GDI `BitBlt` JPEG thumbnail capture |
| `src-tauri/src/auth.rs` | PKCE S256 (`code_verifier` 32B, `state` 24B, constant-time `state` check), Windows Credential Manager via `keyring`, `nashmax://auth/callback` handler |
| `src-tauri/src/trace.rs` | Trace JSON validation, sanitized filenames, atomic write to `%APPDATA%\NashMaxCapture\traces\`, Explorer `/select,` reveal |
| `src-tauri/tauri.conf.json` | Points `frontendDist` directly at `../ui` (zero duplicated frontend files), registers `nashmax://`, bundles NSIS & MSI |
| `build.sh`, `Info.plist`, `tools/make_icon.swift` | macOS build, bundle metadata, icon generator |
| `build-windows.ps1`, `.github/workflows/build-windows.yml` | Local Windows PowerShell build and CI/Release workflow |
| `DESIGN.md`, `.impeccable/` | Design notes, direction contract, review renders |

## Bridge (`nm` on macOS WKWebView / `nm_bridge` on Windows Tauri v2)

`ui/app.js` detects `window.webkit.messageHandlers.nm` on macOS and `window.__TAURI__.core.invoke("nm_bridge", { cmd, arg })` on Windows (subscribing to Tauri's `"nm-host"` event stream via `window.__nmHost`). Both hosts implement identical commands and response shapes:

| Command | Does |
|---|---|
| `checkTftWindow` | macOS: `CGWindowListCopyWindowInfo`; Windows: passive `EnumWindows` + `QueryFullProcessImageNameW` for League / TFT processes only (never browser tabs) |
| `captureTestFrame` | macOS: ScreenCaptureKit 640px PNG thumbnail; Windows: passive `PrintWindow(PW_RENDERFULLCONTENT)` / GDI `BitBlt` 640px JPEG thumbnail |
| `openPrivacySettings` | macOS: registers for Screen Recording and opens System Settings; Windows: returns `{ ok: true, platform: "windows" }` (no extra toggle needed) |
| `openExternalUrl` | Opens `nashmax.com`, `*.nashmax.com`, `127.0.0.1`, or `localhost` URLs only |
| `openDaily` | Opens `http://127.0.0.1:8765/daily/` when the dev server answers, `https://nashmax.com/daily/` otherwise |
| `setCompactMode(bool)` | Switches between `420 × 720` compact companion and `980 × 700` full studio, anchored at top-left |
| `saveTraceJson(string)` | Saves to `~/Library/Application Support/NashMaxCapture/traces/` (Finder) or `%APPDATA%\NashMaxCapture\traces\` (Explorer `/select,`) |
| `stateChanged`, `dragWindow`, `zoomWindow`, `minimizeWindow`, `closeWindow` | Menu bar / system tray recording indicator; frameless strip drag; maximize/restore, minimize, and close-to-tray controls |
| `authStatus(validate)` | Account state (`signedIn`, `user`, `storage`, `server`, `pending`); with `true`, validates via `/api/auth/me` |
| `authStartBrowser({mode})` | PKCE S256 hand-off: opens `<site>/account/?app=<mac\|windows>&state=…&code_challenge=…`, returning to `nashmax://auth/callback` |
| `authExchangeCode(code)`, `authCancelBrowser` | Exchanges a pasted `NMX-…` pairing code with the pending PKCE verifier; cancels pending sign-in |
| `authLogin`, `authRegister`, `authForgotPassword`, `authVerifyEmail` | Direct email/password flows against the NashMax auth server |
| `authRefresh`, `authSignOut`, `openAccountWeb` | Rotates refresh tokens; revokes this device's session; opens the web account page |

Keyboard: `Space` starts, pauses, or resumes; `→` steps one round; `⌘1` (macOS) / `Ctrl+1` (Windows) toggles compact mode.

## Account

Both hosts talk to `nashmax-site/server/auth_server.py` (or `https://auth.nashmax.com`):

- **macOS (`Sources/Auth.swift`):** persists tokens in the macOS login Keychain (`service = "com.nashmax.capture.auth"`), registers `nashmax://` in `Info.plist`, and supports `ASWebAuthenticationSession` or the default browser.
- **Windows (`src-tauri/src/auth.rs`):** persists tokens in **Windows Credential Manager** (`service = "com.nashmax.capture.auth"`) with automatic in-memory fallback if unavailable, registers `nashmax://` via `tauri-plugin-deep-link` + NSIS/MSI installers, and forwards browser callbacks to the already-running instance via `tauri-plugin-single-instance` with constant-time `state` verification.
- **Endpoints:** `NASHMAX_AUTH_BASE` (else macOS `defaults write com.nashmax.capture authBase <url>`), then `http://127.0.0.1:8788`, then `https://auth.nashmax.com` (Windows). Site: `NASHMAX_SITE_URL`, else `http://127.0.0.1:8765` when reachable, else `https://nashmax.com`.
- **macOS verification:** `./build.sh --verify` renders every UI & account state. With `NASHMAX_SNAPSHOT_AUTH_EMAIL` and `_PASSWORD` set, it also runs a live login, PKCE callback (plus forged-state rejection), token refresh, and session check.
