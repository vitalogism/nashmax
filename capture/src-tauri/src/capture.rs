//! Passive, 100% Vanguard-safe TFT / League window discovery and thumbnail capture.
//!
//! On Windows (`#[cfg(windows)]`), this module uses strictly passive Win32 APIs:
//! - `EnumWindows` + `IsWindowVisible` + `GetWindowTextW` + `GetWindowRect`
//! - `GetWindowThreadProcessId` + `OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION)` +
//!   `QueryFullProcessImageNameW` (read-only metadata; never `PROCESS_VM_READ`, hooks, or injection)
//! - `PrintWindow(PW_RENDERFULLCONTENT)` with GDI `BitBlt` fallback -> JPEG base64 thumbnail.
//!
//! On non-Windows hosts (`#[cfg(not(windows))]`), clean stubs keep `cargo check` and `cargo test`
//! building with zero warnings.

use base64::engine::general_purpose::STANDARD as BASE64_STANDARD;
use base64::Engine;
use image::codecs::jpeg::JpegEncoder;
use image::imageops::FilterType;
use image::RgbImage;
use serde_json::{json, Value};

/// Process executable stems belonging to League of Legends / Teamfight Tactics.
/// Never matches browser executables even if a browser tab title mentions TFT.
pub const GAME_EXE_PREFIXES: &[&str] = &[
    "league of legends",
    "leagueoflegends",
    "teamfight tactics",
    "leagueclient",
    "leagueclientux",
];

/// Returns the executable stem without directory prefix or `.exe` suffix.
pub fn exe_stem(path_or_name: &str) -> String {
    let base = path_or_name
        .rsplit(|c| c == '\\' || c == '/')
        .next()
        .unwrap_or(path_or_name)
        .trim();
    if let Some(stripped) = base
        .strip_suffix(".exe")
        .or_else(|| base.strip_suffix(".EXE"))
    {
        stripped.to_string()
    } else if base.len() >= 4 && base[base.len() - 4..].eq_ignore_ascii_case(".exe") {
        base[..base.len() - 4].to_string()
    } else {
        base.to_string()
    }
}

/// Returns true ONLY when the executable belongs to the League / TFT game or lobby client.
/// Browser executables (Chrome, Edge, Firefox, Brave, Opera, etc.) always return false.
pub fn is_game_executable(exe_path_or_name: &str) -> bool {
    let stem = exe_stem(exe_path_or_name).to_ascii_lowercase();
    if stem.is_empty() {
        return false;
    }
    GAME_EXE_PREFIXES
        .iter()
        .any(|prefix| stem == *prefix || stem.starts_with(prefix))
}

/// Priority rank for matched game windows:
/// - 0: in-game client (`League of Legends.exe` / `"League of Legends (TM) Client"`)
/// - 1: lobby client (`LeagueClient.exe`, `LeagueClientUx.exe`)
pub fn game_window_rank(exe_path_or_name: &str, title: &str) -> u8 {
    let stem = exe_stem(exe_path_or_name).to_ascii_lowercase();
    if stem.starts_with("leagueclient") {
        1
    } else if title.eq_ignore_ascii_case("League of Legends (TM) Client")
        || stem == "league of legends"
        || stem == "leagueoflegends"
        || stem == "teamfight tactics"
    {
        0
    } else {
        0
    }
}

/// Formats `(display_title, status)` matching `Sources/main.swift`.
pub fn format_window_status(title: &str, owner: &str, width: i32, height: i32) -> (String, String) {
    let trimmed = title.trim();
    let display_title = if trimmed.is_empty() { owner } else { trimmed }.to_string();
    let status = format!("{display_title} · {width}×{height}");
    (display_title, status)
}

/// Converts a top-down Win32 BGRA pixel buffer to a scaled JPEG data URL (`data:image/jpeg;base64,...`).
pub fn encode_bgra_to_jpeg_data_url(
    bgra: &[u8],
    width: u32,
    height: u32,
    max_width: u32,
) -> Result<(u32, u32, String), String> {
    if width == 0 || height == 0 {
        return Err("Captured frame has zero dimensions.".to_string());
    }
    let expected = (width as usize)
        .checked_mul(height as usize)
        .and_then(|n| n.checked_mul(4))
        .ok_or_else(|| "Frame dimensions overflowed buffer size.".to_string())?;
    if bgra.len() < expected {
        return Err("Captured pixel buffer was truncated.".to_string());
    }

    let mut rgb = Vec::with_capacity((width as usize) * (height as usize) * 3);
    for px in bgra[..expected].chunks_exact(4) {
        rgb.push(px[2]); // R
        rgb.push(px[1]); // G
        rgb.push(px[0]); // B
    }

    let img = RgbImage::from_raw(width, height, rgb)
        .ok_or_else(|| "Failed to build RGB image buffer.".to_string())?;

    let scaled = if width > max_width && max_width > 0 {
        let out_h = ((height as u64 * max_width as u64) / width as u64).max(1) as u32;
        image::imageops::resize(&img, max_width, out_h, FilterType::Triangle)
    } else {
        img
    };

    let out_w = scaled.width();
    let out_h = scaled.height();
    let mut jpeg = Vec::new();
    let mut encoder = JpegEncoder::new_with_quality(&mut jpeg, 82);
    encoder
        .encode(
            scaled.as_raw(),
            out_w,
            out_h,
            image::ExtendedColorType::Rgb8,
        )
        .map_err(|e| format!("Failed to encode JPEG thumbnail: {e}"))?;

    let data_url = format!("data:image/jpeg;base64,{}", BASE64_STANDARD.encode(&jpeg));
    Ok((out_w, out_h, data_url))
}

#[cfg(windows)]
mod win32 {
    use super::*;
    use std::cmp::Reverse;
    use std::ffi::c_void;
    use windows::core::PWSTR;
    use windows::Win32::Foundation::{CloseHandle, BOOL, HANDLE, HWND, LPARAM, RECT};
    use windows::Win32::Graphics::Gdi::{
        BitBlt, CreateCompatibleBitmap, CreateCompatibleDC, DeleteDC, DeleteObject, GetDC,
        GetDIBits, ReleaseDC, SelectObject, BITMAPINFO, BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS,
        HBITMAP, HDC, HGDIOBJ, SRCCOPY,
    };
    use windows::Win32::Storage::Xps::{PrintWindow, PRINT_WINDOW_FLAGS};
    use windows::Win32::System::Threading::{
        OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32,
        PROCESS_QUERY_LIMITED_INFORMATION,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GetSystemMetrics, GetWindowRect, GetWindowTextLengthW, GetWindowTextW,
        GetWindowThreadProcessId, IsWindowVisible, SM_CXSCREEN, SM_CYSCREEN,
    };

    /// `PW_RENDERFULLCONTENT` (Win8.1+) captures DWM/DirectX composited windows passively.
    const PW_RENDERFULLCONTENT: u32 = 0x0000_0002;

    struct FoundWindow {
        hwnd: HWND,
        title: String,
        owner: String,
        rect: RECT,
        width: i32,
        height: i32,
        rank: u8,
    }

    struct EnumContext {
        scanned: usize,
        hits: Vec<FoundWindow>,
    }

    struct HandleGuard(HANDLE);
    impl Drop for HandleGuard {
        fn drop(&mut self) {
            if !self.0.is_invalid() {
                unsafe {
                    let _ = CloseHandle(self.0);
                }
            }
        }
    }

    struct DcReleaseGuard {
        hwnd: HWND,
        dc: HDC,
    }
    impl Drop for DcReleaseGuard {
        fn drop(&mut self) {
            if !self.dc.is_invalid() {
                unsafe {
                    let _ = ReleaseDC(self.hwnd, self.dc);
                }
            }
        }
    }

    struct CompatDcGuard(HDC);
    impl Drop for CompatDcGuard {
        fn drop(&mut self) {
            if !self.0.is_invalid() {
                unsafe {
                    let _ = DeleteDC(self.0);
                }
            }
        }
    }

    struct BitmapGuard(HBITMAP);
    impl Drop for BitmapGuard {
        fn drop(&mut self) {
            if !self.0.is_invalid() {
                unsafe {
                    let _ = DeleteObject(HGDIOBJ(self.0 .0));
                }
            }
        }
    }

    fn window_title(hwnd: HWND) -> String {
        unsafe {
            let len = GetWindowTextLengthW(hwnd);
            if len <= 0 {
                return String::new();
            }
            let mut buf = vec![0u16; (len as usize) + 1];
            let read = GetWindowTextW(hwnd, &mut buf);
            if read <= 0 {
                return String::new();
            }
            String::from_utf16_lossy(&buf[..read as usize])
        }
    }

    fn process_image_name(pid: u32) -> Option<String> {
        if pid == 0 {
            return None;
        }
        unsafe {
            let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
            let _guard = HandleGuard(handle);
            let mut buf = vec![0u16; 1024];
            let mut size = buf.len() as u32;
            QueryFullProcessImageNameW(handle, PROCESS_NAME_WIN32, PWSTR(buf.as_mut_ptr()), &mut size)
                .ok()?;
            Some(String::from_utf16_lossy(&buf[..size as usize]))
        }
    }

    unsafe extern "system" fn enum_windows_proc(hwnd: HWND, lparam: LPARAM) -> BOOL {
        let ctx = &mut *(lparam.0 as *mut EnumContext);
        if !IsWindowVisible(hwnd).as_bool() {
            return BOOL(1);
        }

        let mut rect = RECT::default();
        if GetWindowRect(hwnd, &mut rect).is_err() {
            return BOOL(1);
        }
        let width = rect.right - rect.left;
        let height = rect.bottom - rect.top;
        if width <= 0 || height <= 0 {
            return BOOL(1);
        }

        ctx.scanned += 1;

        let mut pid: u32 = 0;
        let _ = GetWindowThreadProcessId(hwnd, Some(&mut pid));
        let Some(exe_path) = process_image_name(pid) else {
            return BOOL(1);
        };

        if !is_game_executable(&exe_path) {
            return BOOL(1);
        }

        let title = window_title(hwnd);
        let owner = exe_stem(&exe_path);
        let rank = game_window_rank(&exe_path, &title);
        ctx.hits.push(FoundWindow {
            hwnd,
            title,
            owner,
            rect,
            width,
            height,
            rank,
        });

        BOOL(1)
    }

    fn scan_game_windows() -> EnumContext {
        let mut ctx = EnumContext {
            scanned: 0,
            hits: Vec::new(),
        };
        unsafe {
            let _ = EnumWindows(Some(enum_windows_proc), LPARAM(&mut ctx as *mut _ as isize));
        }
        ctx.hits.sort_by_key(|w| {
            let area = (w.width as i64).saturating_mul(w.height as i64);
            (w.rank, Reverse(area))
        });
        ctx
    }

    pub fn check_tft_window() -> Value {
        let ctx = scan_game_windows();
        if let Some(hit) = ctx.hits.first() {
            let (title, status) =
                format_window_status(&hit.title, &hit.owner, hit.width, hit.height);
            return json!({
                "found": true,
                "title": title,
                "owner": hit.owner,
                "width": hit.width,
                "height": hit.height,
                "scanned": ctx.scanned,
                "status": status,
            });
        }
        json!({
            "found": false,
            "scanned": ctx.scanned,
            "status": "Standby — TFT not open",
        })
    }

    fn is_all_black(bgra: &[u8]) -> bool {
        bgra.chunks_exact(4)
            .step_by(17)
            .all(|px| px[0] == 0 && px[1] == 0 && px[2] == 0)
    }

    fn read_dib_bgra(mem_dc: HDC, bitmap: HBITMAP, width: i32, height: i32) -> Result<Vec<u8>, String> {
        let mut bmi = BITMAPINFO {
            bmiHeader: BITMAPINFOHEADER {
                biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: width,
                biHeight: -height, // top-down DIB
                biPlanes: 1,
                biBitCount: 32,
                biCompression: BI_RGB.0,
                ..Default::default()
            },
            ..Default::default()
        };
        let mut pixels = vec![0u8; (width as usize) * (height as usize) * 4];
        let lines = unsafe {
            GetDIBits(
                mem_dc,
                bitmap,
                0,
                height as u32,
                Some(pixels.as_mut_ptr() as *mut c_void),
                &mut bmi,
                DIB_RGB_COLORS,
            )
        };
        if lines == 0 {
            return Err("GetDIBits failed to read captured bitmap.".to_string());
        }
        Ok(pixels)
    }

    fn capture_hwnd_or_desktop(target: Option<&FoundWindow>) -> Result<(u32, u32, String, Vec<u8>), String> {
        unsafe {
            let screen_dc = GetDC(HWND::default());
            if screen_dc.is_invalid() {
                return Err("Could not acquire screen device context.".to_string());
            }
            let _screen_guard = DcReleaseGuard {
                hwnd: HWND::default(),
                dc: screen_dc,
            };

            let (width, height, src_x, src_y, maybe_hwnd, label) = if let Some(win) = target {
                (
                    win.width.max(1),
                    win.height.max(1),
                    win.rect.left,
                    win.rect.top,
                    Some(win.hwnd),
                    "Win32 PrintWindow",
                )
            } else {
                let sw = GetSystemMetrics(SM_CXSCREEN).max(1);
                let sh = GetSystemMetrics(SM_CYSCREEN).max(1);
                (sw, sh, 0, 0, None, "Win32 GDI BitBlt")
            };

            let mem_dc = CreateCompatibleDC(screen_dc);
            if mem_dc.is_invalid() {
                return Err("CreateCompatibleDC failed.".to_string());
            }
            let _mem_guard = CompatDcGuard(mem_dc);

            let bitmap = CreateCompatibleBitmap(screen_dc, width, height);
            if bitmap.is_invalid() {
                return Err("CreateCompatibleBitmap failed.".to_string());
            }
            let _bmp_guard = BitmapGuard(bitmap);

            let prev = SelectObject(mem_dc, HGDIOBJ(bitmap.0));
            let mut backend = label.to_string();
            let mut used_print_window = false;

            if let Some(hwnd) = maybe_hwnd {
                if PrintWindow(hwnd, mem_dc, PRINT_WINDOW_FLAGS(PW_RENDERFULLCONTENT)).as_bool() {
                    used_print_window = true;
                }
            }

            let pixels = if used_print_window {
                let candidate = read_dib_bgra(mem_dc, bitmap, width, height)?;
                if is_all_black(&candidate) {
                    // Fallback to screen BitBlt at the target window rect if DWM surface returned black.
                    BitBlt(mem_dc, 0, 0, width, height, screen_dc, src_x, src_y, SRCCOPY)
                        .map_err(|e| format!("BitBlt fallback failed: {e}"))?;
                    backend = "Win32 GDI BitBlt".to_string();
                    read_dib_bgra(mem_dc, bitmap, width, height)?
                } else {
                    candidate
                }
            } else {
                BitBlt(mem_dc, 0, 0, width, height, screen_dc, src_x, src_y, SRCCOPY)
                    .map_err(|e| format!("BitBlt capture failed: {e}"))?;
                backend = "Win32 GDI BitBlt".to_string();
                read_dib_bgra(mem_dc, bitmap, width, height)?
            };

            let _ = SelectObject(mem_dc, prev);
            Ok((width as u32, height as u32, backend, pixels))
        }
    }

    pub fn capture_test_frame() -> Value {
        let ctx = scan_game_windows();
        let target = ctx.hits.first();
        match capture_hwnd_or_desktop(target) {
            Ok((src_w, src_h, backend, bgra)) => {
                match encode_bgra_to_jpeg_data_url(&bgra, src_w, src_h, 640) {
                    Ok((thumb_w, thumb_h, data_url)) => json!({
                        "granted": true,
                        "ok": true,
                        "width": thumb_w,
                        "height": thumb_h,
                        "display": format!("{src_w}×{src_h}"),
                        "backend": backend,
                        "dataUrl": data_url,
                    }),
                    Err(msg) => json!({
                        "granted": true,
                        "ok": false,
                        "message": msg,
                    }),
                }
            }
            Err(msg) => json!({
                "granted": true,
                "ok": false,
                "message": format!("Capture failed: {msg}"),
            }),
        }
    }
}

#[cfg(windows)]
pub fn check_tft_window() -> Value {
    win32::check_tft_window()
}

#[cfg(windows)]
pub fn capture_test_frame() -> Value {
    win32::capture_test_frame()
}

#[cfg(not(windows))]
pub fn check_tft_window() -> Value {
    json!({
        "found": false,
        "scanned": 0,
        "status": "Standby — TFT not open",
    })
}

#[cfg(not(windows))]
pub fn capture_test_frame() -> Value {
    json!({
        "granted": false,
        "ok": false,
        "message": "Windows screen capture is only available on Windows.",
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn matches_game_executables_and_rejects_browsers() {
        assert!(is_game_executable(
            r"C:\Riot Games\League of Legends\Game\League of Legends.exe"
        ));
        assert!(is_game_executable(
            r"C:\Riot Games\League of Legends\LeagueClientUx.exe"
        ));
        assert!(is_game_executable("LeagueClient.exe"));
        assert!(is_game_executable("Teamfight Tactics.exe"));

        // Never match browsers even if they have TFT tabs open
        assert!(!is_game_executable(
            r"C:\Program Files\Google\Chrome\Application\chrome.exe"
        ));
        assert!(!is_game_executable(
            r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
        ));
        assert!(!is_game_executable("firefox.exe"));
        assert!(!is_game_executable(""));
    }

    #[test]
    fn ingame_client_outranks_lobby_client() {
        let ingame = game_window_rank(
            r"C:\Riot Games\League of Legends\Game\League of Legends.exe",
            "League of Legends (TM) Client",
        );
        let lobby = game_window_rank(
            r"C:\Riot Games\League of Legends\LeagueClientUx.exe",
            "League of Legends",
        );
        assert!(ingame < lobby);
    }

    #[test]
    fn encodes_bgra_buffer_to_scaled_jpeg_data_url() {
        // 800x400 synthetic gradient in BGRA
        let (w, h) = (800u32, 400u32);
        let mut bgra = vec![0u8; (w * h * 4) as usize];
        for y in 0..h {
            for x in 0..w {
                let idx = ((y * w + x) * 4) as usize;
                bgra[idx] = (x % 256) as u8; // B
                bgra[idx + 1] = (y % 256) as u8; // G
                bgra[idx + 2] = 200; // R
                bgra[idx + 3] = 255; // A
            }
        }
        let (out_w, out_h, data_url) = encode_bgra_to_jpeg_data_url(&bgra, w, h, 640).unwrap();
        assert_eq!(out_w, 640);
        assert_eq!(out_h, 320);
        assert!(data_url.starts_with("data:image/jpeg;base64,"));
        let decoded = BASE64_STANDARD
            .decode(data_url.trim_start_matches("data:image/jpeg;base64,"))
            .unwrap();
        // JPEG SOI marker: FF D8
        assert_eq!(&decoded[..2], &[0xFF, 0xD8]);
    }
}
