fn main() {
    #[cfg(windows)]
    {
        tauri_build::build();
    }

    #[cfg(not(windows))]
    {
        let target = std::env::var("TARGET").unwrap_or_default();
        if target.contains("windows") {
            match std::panic::catch_unwind(|| tauri_build::try_build(tauri_build::Attributes::new()))
            {
                Ok(Ok(())) => {}
                Ok(Err(err)) => panic!("failed to run tauri-build: {err:#}"),
                Err(payload) => {
                    let msg = payload
                        .downcast_ref::<String>()
                        .map(String::as_str)
                        .or_else(|| payload.downcast_ref::<&str>().copied())
                        .unwrap_or("");
                    if !msg.contains("llvm-rc") && !msg.contains("windres") {
                        std::panic::resume_unwind(payload);
                    }
                    // When cross-checking x86_64-pc-windows-msvc from macOS/Linux without llvm-rc,
                    // tauri-build has already validated tauri.conf.json, icons, and capabilities
                    // and emitted all rustc cfg/env flags; only .res embedding for final linking
                    // requires rc.exe (native Windows) or llvm-rc.
                }
            }
        } else {
            tauri_build::build();
        }
    }
}
