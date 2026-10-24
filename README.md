# 課堂筆記（Note App）

純文字筆記 + 測驗日曆，單帳號自用。Windows 桌面版（Tauri v2）+ 後端（Cloudflare Workers + D1 + KV）。

- 計劃書：`../課堂筆記App-MVP計劃-v3.3.md`
- API 合約：`docs/api.md` ⇄ `packages/shared/src/schema.ts`
- 使用說明：`docs/using.md`

**已部署後端**：<https://noteapp.labelbuddy-ai.workers.dev>（Cloudflare 免費方案，見 `docs/deploy.md`）

---

## 目錄結構

```
apps/
  server/        Cloudflare Worker（Hono）+ D1 migrations + 測試
  web/           React UI + Tauri v2 外殼（src-tauri/）
  stub-origin/   只用來抓 webview 真實 Origin 的丟棄式 worker（P0-6）
packages/
  shared/        唯一的型別／schema 來源（zod）
docs/            API、ADR、驗收報告、使用說明
scripts/         圖示產生、UI 截圖、建置腳本
```

## 快速開始

```powershell
# 1. 安裝依賴
pnpm install

# 2. 建本機資料庫並寫入單一帳號
pnpm --filter @note/server db:migrate:local
pnpm --filter @note/server db:seed:local

# 3. 啟動（後端 8787 + 前端 5173）
pnpm dev
```

開啟 http://127.0.0.1:5173 ，以 `.dev.vars` 內的帳密登入。

```powershell
# 測試
pnpm --filter @note/server test        # 42 項 API 測試
pnpm --filter @note/server smoke       # 26 項端到端冒煙（需後端已啟動）

# 型別檢查
pnpm -r typecheck

# 桌面版打包（產出 .msi）
powershell -File scripts/build-desktop.ps1

# Android 打包（產出簽章 APK）
powershell -File scripts/build-android.ps1
```

產物統一放在 `release/`：

| 檔案 | 說明 |
|---|---|
| `課堂筆記-v1.0.0-windows.msi` | Windows 安裝檔（1.62 MB） |
| `課堂筆記-v1.0.0-android.apk` | Android 側載檔（5.46 MB，arm64，已簽章） |

> `release/` 內的 `*.msi` / `*.apk` 已被 gitignore，不會進版控。

## 環境變數

`apps/server/.dev.vars`（已 gitignore，範本見 `.dev.vars.example`）：

| 變數 | 用途 |
|---|---|
| `AUTH_SALT` | PBKDF2 salt（hex），seed 腳本用 |
| `SEED_USERNAME` / `SEED_PASSWORD` | 建立單一帳號用 |

前端：`VITE_API_BASE`（開發時預設 `http://127.0.0.1:8787`）。正式建置由 `apps/web/.env.production` 指定，目前指向已部署的 Worker `https://noteapp.labelbuddy-ai.workers.dev`。

## schema 修改權責（硬規則）

1. **只有 `packages/shared` 可以定義型別**；`apps/*` 不得複製型別或另寫一份 interface。
2. 改 schema 必須**獨立 commit**，訊息以 `schema:` 開頭（例如 `schema: 新增 exams.note 長度上限`）。
3. 改完必跑 `pnpm -r typecheck`。
4. 每個里程碑（M0–M4）前後各跑一次 `pnpm -r typecheck`。

理由：合約是全部任務的介面；一旦兩邊各寫一份，AI 產碼就會互相打架。

## 版本節點

`v0.1-scaffold` → `v0.2-api` → `v0.3-desktop` → `v0.4-android` → `v1.0`

## 已知限制

- 未做離線可寫與自動同步（凍結清單）
- 未做日曆提醒通知（凍結清單）
- Android APK 已產出，但**尚未在實機側載驗證**（本機無裝置、模擬器不可用）
- 只打 arm64-v8a；舊款 32 位元手機需另加 `armv7-linux-androideabi`
- 專案路徑含中文，Android 建置依賴 `android.overridePathCheck=true`
