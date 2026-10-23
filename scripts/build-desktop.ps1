#requires -Version 5.1
<#
    Build the Windows desktop app (.msi).
    Usage: powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\build-desktop.ps1
#>
$ErrorActionPreference = 'Stop'

$repoRoot = Split-Path -Parent $PSScriptRoot
$webRoot = Join-Path $repoRoot 'apps\web'

# rustup installs here but the current shell may not have it on PATH
$cargoBin = Join-Path $env:USERPROFILE '.cargo\bin'
if (Test-Path $cargoBin) { $env:PATH = "$cargoBin;$env:PATH" }

if (-not (Get-Command cargo -ErrorAction SilentlyContinue)) {
    Write-Host 'cargo not found. Install Rust from https://rustup.rs and retry.' -ForegroundColor Red
    exit 1
}

Push-Location $webRoot
try {
    Write-Host 'Building web assets + Tauri bundle...' -ForegroundColor Cyan
    pnpm tauri build
    if ($LASTEXITCODE -ne 0) { throw "tauri build failed with exit code $LASTEXITCODE" }

    $msiDir = Join-Path $webRoot 'src-tauri\target\release\bundle\msi'
    if (Test-Path $msiDir) {
        Write-Host ''
        Write-Host 'MSI produced:' -ForegroundColor Green
        Get-ChildItem $msiDir -Filter *.msi | ForEach-Object {
            Write-Host ("  {0}  ({1:N1} MB)" -f $_.FullName, ($_.Length / 1MB))
        }
    } else {
        Write-Host 'MSI directory not found; check the build log above.' -ForegroundColor Yellow
    }
} finally {
    Pop-Location
}
