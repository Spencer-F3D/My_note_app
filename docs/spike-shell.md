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

## Android（2026-10-24 補完）

| 檢查 | 結果 |
|---|---|
| Android SDK | ✅ `D:\Android\Sdk`（已存在；platforms 34/36、build-tools 34/35、platform-tools 37） |
| NDK | ✅ 補裝 `ndk;26.1.10909125` |
| `adb` | ✅ `D:\Android\Sdk\platform-tools\adb.exe`（無連接裝置） |
| Rust targets | ✅ `aarch64-linux-android`、`armv7-linux-androideabi`、`x86_64-linux-android` |
| JDK | ✅ Microsoft OpenJDK 17.0.20 |
| 模擬器 | ⛔ `VirtualizationFirmwareEnabled=False`、無 system image → 不可行 |
| APK | ✅ 5.46 MB，已簽章 |

### 建置時遇到的三個 Windows 專有問題

1. **專案路徑含中文**（`筆記APP`）
   Gradle/AGP 直接拒絕：`Your project path contains non-ASCII characters`。
   解法：`gen/android/gradle.properties` 加 `android.overridePathCheck=true`（實測可正常建置）。

2. **jniLibs 符號連結失敗**
   Tauri 的 Gradle 插件會把 Cargo 產物 symlink 到 `jniLibs/`；Windows 未開 Developer Mode 時報
   `Creation symbolic link is not allowed for this system`（`SeCreateSymbolicLinkPrivilege`）。
   解法：先編譯 Rust，再手動 `Copy-Item` `.so`，最後用 Gradle 排除 rust 任務：
   `gradlew assembleUniversalRelease -x rustBuildUniversalRelease -x rustBuildArm64Release`
   已封裝成 `scripts/build-android.ps1`。

3. **簽章金鑰路徑解析**
   `storeFile = file(...)` 是相對 app module，金鑰實際在 `gen/android/`。
   解法：`storeFile = rootProject.file(...)`。

### 建置耗時

| 階段 | 耗時 |
|---|---|
| 首次 Rust Android 編譯（release） | 8 分 46 秒 |
| 首次 Gradle（含下載 Gradle 9.6.1） | 約 5 分鐘 |
| 之後 Gradle（configuration cache 命中） | 約 1 分鐘 |

### 待辦

- 實機側載與 A1 冷啟動計時（需要 USB 連線的 Android 手機）。
- 目前只打 arm64-v8a（現代手機通用）；若要舊機可加 `armv7-linux-androideabi`。

## 停損點檢查（計劃書 P0-4）

> 「W2 結束時若兩平台未全通，立即觸發 P0-5 降級決策，不拖到 W3」

- Windows：通過
- Android：通過（產物已出）
- 決策：兩平台都維持 Tauri。**未觸發換外殼**，因此 L3 的 +8 h 切換預算未被使用。

## 給未來的指令備忘

```powershell
# 開發（兩個終端）
pnpm --filter @note/server dev     # http://127.0.0.1:8787
pnpm --filter @note/web dev        # http://127.0.0.1:5173

# 桌面版開發模式（會自己起 Vite）
cd apps/web; pnpm tauri dev

# 打包
powershell -File scripts/build-desktop.ps1
powershell -File scripts/build-android.ps1
```
