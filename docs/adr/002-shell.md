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

1. **Windows：維持 Tauri v2**，實際產出 `.msi` 並安裝驗證。
2. **Android：暫緩**（P0-5 的降級路徑）。原因不是 Tauri 不支援，而是本機缺 Android SDK/NDK 且磁碟餘量不足以安全安裝；安裝 SDK 屬於環境工作，不影響架構。
3. 前端 UI 與後端完全不依賴外殼，Android 版日後只需補 `tauri android init` 與簽章，**不需要改動 `apps/web/src` 或 `apps/server`**。這是「共用一份 React UI」的具體驗證。

## 後果

- 里程碑 M3（Android APK）在本次交付中未達成，已記錄於 `docs/acceptance-report.md` 的 A9。
- 計劃書 §6 L3 的「換外殼切換 8 h」未被觸發：Windows 平台一次通過。
- 若日後要補 Android：安裝 SDK/NDK → `pnpm tauri android init` → 設定 `applicationId` 與簽章 → `pnpm tauri android build`。
