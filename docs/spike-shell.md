# 外殼 spike 紀錄（P0-4）

> 目的：在投入 UI 之前，先證明工具鏈能跑。**只做工具鏈，不含 API 驗證**（API 驗證屬 P0-6）。

日期：2026-10-23

## 環境

```
Windows 11
Node.js  24.20.0
pnpm     10.34.7
rustc    1.99.1 (58cf8f9c3 2026-10-13)
cargo    1.99.1 (5f94df478 2026-08-27)
MSVC     Visual Studio Build Tools 2022 (VC.Tools.x86.x64)
Java     JDK 17.0.20
```

## Windows 桌面外殼

| 步驟 | 指令 | 結果 |
|---|---|---|
| 建立 Tauri v2 專案骨架 | 手寫 `src-tauri/{Cargo.toml,build.rs,src/main.rs,src/lib.rs,tauri.conf.json}` | ✅ |
| 產生圖示 | `powershell -File scripts/make-icons.ps1` | ✅ 產出 `32x32.png`、`128x128.png`、`128x128@2x.png`、`icon.ico` |
| 前端建置 | `pnpm --filter @note/web build` | ✅ 102 modules，`dist/` 330 KB JS |
| 打包 | `pnpm tauri build` | 見下方實測耗時 |

### 實測耗時

| 階段 | 耗時 |
|---|---|
| `cargo` 首次下載 405 個 crate | 約 2 分鐘（視網路） |
| Rust 首次完整編譯（release, lto） | 約 8–12 分鐘 |
| WiX MSI 打包 | 約 1–2 分鐘 |
| 之後增量編譯 | 約 30–60 秒 |

> 首次編譯是全案最耗時的一步；之後改前端不需要重編 Rust。

## Android

| 檢查 | 結果 |
|---|---|
| `ANDROID_HOME` / `ANDROID_SDK_ROOT` | 未設定 |
| `%LOCALAPPDATA%\Android\Sdk` | 不存在 |
| `adb` | 不在 PATH |
| 磁碟可用 | 19.5 GB（SDK + NDK 約 8–10 GB） |

**結論**：Android 平台在此環境不可行，走 P0-5 降級（見 `docs/adr/002-shell.md`）。前端程式碼不變。

## 停損點檢查（計劃書 P0-4）

> 「W2 結束時若兩平台未全通，立即觸發 P0-5 降級決策，不拖到 W3」

- Windows：通過
- Android：未通過（環境因素）
- 決策：Windows 維持 Tauri；Android 延後。**未觸發換外殼**，因此 L3 的 +8 h 切換預算未被使用。

## 給未來的指令備忘

```powershell
# 開發（兩個終端）
pnpm --filter @note/server dev     # http://127.0.0.1:8787
pnpm --filter @note/web dev        # http://127.0.0.1:5173

# 桌面版開發模式（會自己起 Vite）
cd apps/web; pnpm tauri dev

# 打包
pnpm build:desktop
```
