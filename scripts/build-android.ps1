#requires -Version 5.1
<#
    Build the signed Android APK (P3-2).

    Usage:
      powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\build-android.ps1
      powershell ... -File .\scripts\build-android.ps1 -SkipRust

    Why this is not just `pnpm tauri android build`:
      Tauri's Gradle plugin creates a symbolic link from the Cargo output into
      jniLibs. On Windows without Developer Mode (or symlink privilege) that step
      fails. This script builds the Rust library first, copies the .so itself,
      then runs Gradle with the rust tasks excluded.

    Prerequisites (one time):
      - Android SDK at $env:ANDROID_SDK_ROOT (default D:\Android\Sdk)
      - NDK 26.1.10909125
      - rustup target add aarch64-linux-android
      - apps/web/src-tauri/gen/android/keystore.properties + noteapp.keystore
#>
[CmdletBinding()]
param(
    [switch]$SkipRust,
    [string]$Abi = 'arm64-v8a',
    [string]$Target = 'aarch64-linux-android'
)

$ErrorActionPreference = 'Stop'

$repoRoot = Split-Path -Parent $PSScriptRoot
$webRoot = Join-Path $repoRoot 'apps\web'
$srcTauri = Join-Path $webRoot 'src-tauri'
$androidDir = Join-Path $srcTauri 'gen\android'
$jniDir = Join-Path $androidDir "app\src\main\jniLibs\$Abi"
$soName = 'libnoteapp_lib.so'

# ── 環境 ──
$cargoBin = Join-Path $env:USERPROFILE '.cargo\bin'
if (Test-Path $cargoBin) { $env:PATH = "$cargoBin;$env:PATH" }

$sdk = $env:ANDROID_SDK_ROOT
if (-not $sdk) { $sdk = $env:ANDROID_HOME }
if (-not $sdk) { $sdk = 'D:\Android\Sdk' }
if (-not (Test-Path $sdk)) {
    Write-Host "Android SDK not found at $sdk" -ForegroundColor Red
    Write-Host 'Set ANDROID_SDK_ROOT first.'
    exit 1
}
$env:ANDROID_HOME = $sdk
$env:ANDROID_SDK_ROOT = $sdk

$ndk = Join-Path $sdk 'ndk\26.1.10909125'
if (-not (Test-Path $ndk)) {
    $found = Get-ChildItem (Join-Path $sdk 'ndk') -Directory -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($found) { $ndk = $found.FullName } else {
        Write-Host 'NDK not found. Install with: sdkmanager "ndk;26.1.10909125"' -ForegroundColor Red
        exit 1
    }
}
$env:NDK_HOME = $ndk
$env:ANDROID_NDK_HOME = $ndk

$env:GRADLE_USER_HOME = 'D:\Android\gradle-home'
$env:CARGO_TARGET_DIR = 'D:\Android\cargo-target'

if (-not (Test-Path $androidDir)) {
    Write-Host 'Android project not initialised. Run: cd apps/web; pnpm tauri android init' -ForegroundColor Red
    exit 1
}

# ── 1. 前端資產（正式建置會讀 apps/web/.env.production 的雲端位址）──
Write-Host '[1/4] Building web assets...' -ForegroundColor Cyan
Push-Location $webRoot
try {
    pnpm build
    if ($LASTEXITCODE -ne 0) { throw 'vite build failed' }
} finally { Pop-Location }

# ── 2. Rust library ──
$soPath = Join-Path $env:CARGO_TARGET_DIR "$Target\release\$soName"
if (-not $SkipRust) {
    Write-Host '[2/4] Building Rust library for Android...' -ForegroundColor Cyan
    Push-Location $webRoot
    try {
        # tauri CLI 會處理 NDK 連結器設定；它在 symlink 階段失敗是預期行為
        pnpm tauri android build --apk 2>&1 | Out-String | Write-Host
    } finally { Pop-Location }

    if (-not (Test-Path $soPath)) {
        Write-Host "Rust library not found: $soPath" -ForegroundColor Red
        Write-Host '若失敗原因不是 symlink，請先修好再重跑。'
        exit 1
    }
} else {
    Write-Host '[2/4] Skipping Rust build (using existing library).' -ForegroundColor Yellow
    if (-not (Test-Path $soPath)) { Write-Host "Missing $soPath" -ForegroundColor Red; exit 1 }
}

# ── 3. 手動複製 .so（繞過 Windows symlink 限制）──
Write-Host '[3/4] Copying native library into jniLibs...' -ForegroundColor Cyan
New-Item -ItemType Directory -Force -Path $jniDir | Out-Null
Copy-Item $soPath (Join-Path $jniDir $soName) -Force
Write-Host ("      {0}" -f $jniDir)

# ── 4. Gradle 打包（排除 rust 任務）──
Write-Host '[4/4] Packaging signed APK...' -ForegroundColor Cyan
Push-Location $androidDir
try {
    .\gradlew.bat assembleUniversalRelease `
        -x rustBuildUniversalRelease `
        -x rustBuildArm64Release `
        -x rustBuildArm64Debug `
        --console=plain
    if ($LASTEXITCODE -ne 0) { throw "gradle failed with exit code $LASTEXITCODE" }
} finally { Pop-Location }

$apk = Join-Path $androidDir 'app\build\outputs\apk\universal\release\app-universal-release.apk'
if (-not (Test-Path $apk)) {
    Write-Host 'APK not found after build.' -ForegroundColor Red
    exit 1
}

$releaseDir = Join-Path $repoRoot 'release'
New-Item -ItemType Directory -Force -Path $releaseDir | Out-Null
$final = Join-Path $releaseDir '課堂筆記-v1.0.0-android.apk'
Copy-Item $apk $final -Force

Write-Host ''
Write-Host 'APK produced:' -ForegroundColor Green
Write-Host ("  {0}  ({1:N2} MB)" -f $final, ((Get-Item $final).Length / 1MB))
