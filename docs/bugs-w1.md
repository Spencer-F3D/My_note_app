# 缺陷紀錄（W1–W12 實作期間）

狀態：`已修` / `延後` / `不修`

| # | 現象 | 原因 | 處理 | 狀態 |
|---|---|---|---|---|
| 1 | `wrangler` 4.152 要求 `@cloudflare/workers-types@^5`，原本裝 v4 造成 peer 衝突 | 版本假設錯誤 | 升級到 v5，之後改用 `wrangler types` 產生的 runtime types 並移除該套件 | 已修 |
| 2 | pnpm 10 預設阻擋 `workerd` / `esbuild` 的 postinstall，`wrangler dev` 起不來 | pnpm 安全預設 | 在根 `package.json` 加 `pnpm.onlyBuiltDependencies` | 已修 |
| 3 | `seed.mjs` 用 `--command` 帶多行 SQL，在 Windows 被 cmd 拆開導致「必須提供 --command 或 --file」 | 參數跨 shell 傳遞 | 改成寫暫存 `.sql` 檔並用 `--file`，並直接用 `node wrangler/bin/wrangler.js` 避免 `.cmd` 的 EINVAL | 已修 |
| 4 | `vitest-pool-workers@0.23` 需要 vitest 4.1，原本裝 3.2 造成 peer 不符 | 版本假設錯誤 | 升級 vitest 至 4.1 | 已修 |
| 5 | 「exams 區間查詢」測試偶發抓到別筆資料 | 測試之間共用資料庫，較早的測試在同一月份建了資料 | 把該測試改用獨立月份（2028-05），不依賴執行順序 | 已修 |
| 6 | Vite dev server 在編輯檔案時崩潰：`EBUSY ... .tmpdir\NotesPage.tsx.tmp` | 編輯器的原子寫入在同目錄產生暫存目錄，Windows watcher 無法鎖定 | `vite.config.ts` 加 `server.watch.ignored`（`*.tmpdir`、`*.tmp`、`src-tauri`） | 已修 |
| 7 | 同一錯誤第二次發作於 `src-tauri/icons/icon.ico` | Vite 監看整個專案根，包含 Tauri 產物目錄 | 同上，加入 `**/src-tauri/**` | 已修 |
| 8 | 打包後 App 的 WebView2 內容一開始不在 UIA 樹中，無法自動化 | WebView2 的 accessibility tree 需視窗實際渲染後才完整 | 等視窗渲染後重取 `get_window_state` 即出現完整節點 | 已修（工具用法） |
| 9 | 在 Tauri App 內用鍵盤輸入沒進到欄位（autofocus 未生效） | 視窗以 `SW_SHOWNOACTIVATE` 啟動，webview 沒拿到焦點 | 先以座標點擊輸入框再輸入 | 已修（驗證流程） |
| 10 | `restore-drill.mjs` 執行時，`wrangler dev` 仍在跑 | 外部 CLI 與 dev server 共用同一個本機 D1 檔 | 實測可正常寫入並被 dev server 讀到，無需重啟；已在腳本註明會清空資料 | 不修（可接受） |
| 11 | Android APK 未產出 | 本機缺 Android SDK/NDK，磁碟僅 19.5 GB | 改用 D 槽既有 SDK、補裝 NDK 26.1，APK 已產出（5.46 MB） | 已修 |
| 12 | `pnpm audit` 有 4 high / 5 moderate / 3 low | 全部來自 `wrangler`→`miniflare`→`undici`/`sharp`（僅開發工具鏈） | 已驗證不進 Worker 包與前端包；等上游更新，不強制覆蓋 | 延後 |
| 13 | 計劃書寫「token 存 tauri store」，實作存 `localStorage` | 少一個 plugin 依賴，WebView2 profile 同樣持久 | 已在 ADR-001 與 security-note 記錄取捨 | 不修（已記錄） |
| 14 | 手機版日曆標題換行到工具列下方（`order:3`） | 窄螢幕空間不足 | 可接受，維持單行不溢出 | 不修 |
| 15 | Gradle 拒絕建置：`Your project path contains non-ASCII characters` | 專案路徑含「筆記APP」 | `gen/android/gradle.properties` 加 `android.overridePathCheck=true`，實測可建置 | 已修 |
| 16 | `pnpm tauri android build` 在 jniLibs 建 symlink 時失敗 | Windows 未開 Developer Mode，缺 `SeCreateSymbolicLinkPrivilege` | `scripts/build-android.ps1` 先編譯 Rust、手動複製 `.so`，再以 Gradle 排除 rust 任務 | 已修 |
| 17 | release 簽章找不到 keystore：`app\noteapp.keystore` | `storeFile = file(...)` 相對 app module，金鑰在 `gen/android/` | 改 `rootProject.file(...)` | 已修 |
| 18 | Android 模板預設 `compileSdk=37`，本機只有 34/36 | 模板用最新 SDK | 改 `compileSdk/targetSdk = 36`，`ndkVersion = 26.1.10909125` | 已修 |

## 尚未處理但已知

- 筆記清單一次最多載 100 則（`limit` 上限）；超過需分頁，目前 UI 未做「載入更多」。單人使用下預期遠低於此。
- 匯出 JSON 在 Tauri 內使用 `<a download>`；WebView2 支援，但若日後改自訂協定需改用檔案對話框。
