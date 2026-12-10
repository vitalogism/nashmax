<#
.SYNOPSIS
    Builds NashMax Capture for Windows (Tauri v2 + native WebView2) and packages NSIS (.exe) & MSI installers.
.DESCRIPTION
    Shares 100% of ui/ directly with the macOS app. Uses passive Win32 window discovery and capture
    (100% Vanguard-safe), Windows Credential Manager auth storage, single-instance deep-link hand-off
    for nashmax://auth/callback, and the Windows System Tray.
.EXAMPLE
    .\build-windows.ps1
    .\build-windows.ps1 -Verify
    .\build-windows.ps1 -SkipInstallers
#>
[CmdletBinding()]
param(
    [switch]$Verify,
    [switch]$SkipInstallers,
    [switch]$DebugBuild
)

$ErrorActionPreference = "Stop"
Set-StrictMode -Version Latest

$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$TauriDir = Join-Path $Root "src-tauri"
$UiDir = Join-Path $Root "ui"

function Write-Step([string]$Message) {
    Write-Host "==> $Message" -ForegroundColor Cyan
}

Push-Location $Root
try {
    Write-Step "Checking prerequisites"
    foreach ($cmd in @("cargo", "rustc")) {
        if (-not (Get-Command $cmd -ErrorAction SilentlyContinue)) {
            throw "Required tool '$cmd' not found on PATH. Install Rust from https://rustup.rs/."
        }
    }

    if (-not (Test-Path (Join-Path $UiDir "index.html"))) {
        throw "Shared UI entry not found at $UiDir\index.html"
    }
    if (-not (Test-Path (Join-Path $TauriDir "icons\icon.ico"))) {
        throw "Windows icon not found at $TauriDir\icons\icon.ico"
    }

    if ($Verify) {
        if (Get-Command "node" -ErrorAction SilentlyContinue) {
            Write-Step "Checking ui/app.js syntax"
            & node --check (Join-Path $UiDir "app.js")
            if ($LASTEXITCODE -ne 0) { throw "node --check ui/app.js failed" }
        }
        Write-Step "Running Rust unit tests"
        Push-Location $TauriDir
        try {
            & cargo test
            if ($LASTEXITCODE -ne 0) { throw "cargo test failed" }
        } finally {
            Pop-Location
        }
    }

    Push-Location $TauriDir
    try {
        if ($SkipInstallers) {
            Write-Step "Building NashMax Capture binary (skipping NSIS/MSI installers)"
            if ($DebugBuild) {
                & cargo build
            } else {
                & cargo build --release
            }
            if ($LASTEXITCODE -ne 0) { throw "cargo build failed" }
            return
        }

        $hasTauriCli = $false
        try {
            & cargo tauri --version *> $null
            if ($LASTEXITCODE -eq 0) { $hasTauriCli = $true }
        } catch {
            $hasTauriCli = $false
        }
        if (-not $hasTauriCli) {
            throw "Tauri CLI v2 is not installed. Run: cargo install tauri-cli --version `"^2`" --locked"
        }

        Write-Step "Building NashMax Capture installers (NSIS .exe + WiX .msi)"
        $tauriArgs = @("tauri", "build", "--bundles", "nsis,msi")
        if ($DebugBuild) {
            $tauriArgs += "--debug"
        }
        & cargo @tauriArgs
        if ($LASTEXITCODE -ne 0) { throw "cargo tauri build failed" }
    } finally {
        Pop-Location
    }

    $profileDir = if ($DebugBuild) { "debug" } else { "release" }
    $bundleRoot = Join-Path $TauriDir "target\$profileDir\bundle"
    Write-Step "Build artifacts"
    $artifacts = @()
    foreach ($sub in @("nsis\*.exe", "msi\*.msi")) {
        $found = Get-ChildItem -Path (Join-Path $bundleRoot $sub) -ErrorAction SilentlyContinue
        if ($found) { $artifacts += $found }
    }
    if ($artifacts.Count -eq 0) {
        Write-Warning "No installer files found under $bundleRoot"
    } else {
        foreach ($f in $artifacts) {
            $mb = [math]::Round($f.Length / 1MB, 2)
            Write-Host ("  {0} ({1} MB)" -f $f.FullName, $mb) -ForegroundColor Green
        }
    }
} finally {
    Pop-Location
}
