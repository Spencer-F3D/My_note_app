# ADR 002 — 桌面外殼：維持 Tauri v2

- 日期：2026-10-23
- 狀態：已採用（P0-4 / P0-5）

## 背景

計劃書 P0-4 要求在 W2 內證明「Tauri v2 能在 Windows 開窗、能在 Android 實機安裝 APK」。若任一平台不通，P0-5 需在 1 小時內決策是否改用 Electron（Windows）／Capacitor（Android）。

## 本機工具鏈實測（2026-10-23）

| 項目 | 結果 |
|---|---|
| Node.js | 24.20.0 ✅ |
| pnpm | 10.34.7 ✅（本次安裝） |
| Rust / Cargo | 1.99.1 ✅（在 `%USERPROFILE%\.cargo\bin`，需加入 PATH） |
| MSVC Build Tools | Visual Studio Build Tools 2022（含 VC.Tools.x86.x64）✅ |
| WebView2 Runtime | Windows 11 內建 ✅ |
| Java | JDK 17 ✅ |
| Android SDK / NDK | **未安裝** ❌ |
| `adb` | **未安裝** ❌ |
| 磁碟可用 | 約 19.5 GB ⚠️（Android SDK + NDK 約需 8–10 GB） |

## 決策

1. **Windows：維持 Tauri v2**，實際產出 `.msi` 並驗證（已登入、載入資料）。
2. **Android：維持 Tauri v2**，已於 2026-10-24 成功產出簽章 APK（`release/課堂筆記-v1.0.0-android.apk`，5.46 MB）。
   - 使用者在 D 槽已有 Android SDK（`D:\Android\Sdk`），只補裝 NDK 26.1.10909125。
   - 專案路徑含中文（`筆記APP`），需在 `gradle.properties` 設 `android.overridePathCheck=true`。
   - Windows 未開 Developer Mode，Tauri 的 jniLibs symlink 會失敗；改由 `scripts/build-android.ps1` 手動複製 `.so` 後直接呼叫 Gradle。
3. 前端 UI 與後端完全不依賴外殼：Android 版沿用同一份 `apps/web/src`，只多了 `gen/android` 外殼與簽章設定。

## 後果

- 里程碑 M3（Android APK）**已達成產物**：APK 已簽章（CN=Spencer）、`applicationId=com.spencer.noteapp`、minSdk 24 / targetSdk 36、含 arm64-v8a 原生庫。
- **實機安裝與 A1 計時仍待驗證**：本機無 USB 裝置，且 VT-x 未曝露、無系統鏡像，模擬器不可行。
- 計劃書 §6 L3 的「換外殼切換 8 h」未被觸發：兩個平台都維持 Tauri。
- 重新建置：`powershell -File scripts/build-android.ps1`（細節見 `docs/spike-shell.md`）。
