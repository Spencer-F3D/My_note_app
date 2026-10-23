#requires -Version 5.1
<#
    Build the Android APK (P3-2). Requires Android SDK + NDK.
    Usage: powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\build-android.ps1
#>
$ErrorActionPreference = 'Stop'

$repoRoot = Split-Path -Parent $PSScriptRoot
$webRoot = Join-Path $repoRoot 'apps\web'

$cargoBin = Join-Path $env:USERPROFILE '.cargo\bin'
if (Test-Path $cargoBin) { $env:PATH = "$cargoBin;$env:PATH" }

$sdk = $env:ANDROID_HOME
if (-not $sdk) { $sdk = $env:ANDROID_SDK_ROOT }
if (-not $sdk) { $sdk = Join-Path $env:LOCALAPPDATA 'Android\Sdk' }

if (-not (Test-Path $sdk)) {
    Write-Host 'Android SDK not found.' -ForegroundColor Red
    Write-Host ''
    Write-Host 'Setup steps (one time):'
    Write-Host '  1. Install Android Studio or cmdline-tools'
    Write-Host '  2. sdkmanager "platform-tools" "platforms;android-34" "build-tools;34.0.0" "ndk;26.1.10909125"'
    Write-Host '  3. setx ANDROID_HOME "<path to sdk>"'
    Write-Host '  4. rustup target add aarch64-linux-android armv7-linux-androideabi i686-linux-android x86_64-linux-android'
    Write-Host '  5. cd apps/web; pnpm tauri android init'
    Write-Host ''
    Write-Host 'Disk needed: roughly 8-10 GB.'
    exit 1
}

$env:ANDROID_HOME = $sdk
$env:ANDROID_SDK_ROOT = $sdk

Push-Location $webRoot
try {
    Write-Host "Building APK with SDK at $sdk" -ForegroundColor Cyan
    pnpm tauri android build
    if ($LASTEXITCODE -ne 0) { throw "tauri android build failed with exit code $LASTEXITCODE" }

    $apkDir = Join-Path $webRoot 'src-tauri\gen\android\app\build\outputs\apk'
    if (Test-Path $apkDir) {
        Write-Host 'APK produced:' -ForegroundColor Green
        Get-ChildItem $apkDir -Recurse -Filter *.apk | ForEach-Object {
            Write-Host ("  {0}  ({1:N1} MB)" -f $_.FullName, ($_.Length / 1MB))
        }
    }
} finally {
    Pop-Location
}
