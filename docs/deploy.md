# 部署到 Cloudflare（免費方案）

> **目前狀態：已部署（2026-10-23）**
> - Worker：<https://noteapp.labelbuddy-ai.workers.dev>
> - 帳號：kanhf28@gmail.com（Account `4ffa5d1a862bdbeaef2782f9b9774034`）
> - D1：`noteapp-prod` → `fbd898c8-e1af-400a-b4b4-624ce0316e2f`（APAC）
> - KV：`KV` → `acff0b1978a74f5fa412d1014327fd8b`
> - Cron：`0 18 * * *` 已生效
> - 正式環境冒煙：26/26 通過
>
> 不需要綁付款方式：備份存在 D1，不使用 R2（見 `docs/adr/004-backup-storage.md`）。
> 以下步驟供重建或換帳號時參考，全程約 15 分鐘。

## 0. 前置

```powershell
cd apps\server
npx wrangler login          # 已登入可跳過
npx wrangler whoami         # 確認帳號
```

## 1. 建立資源

```powershell
# D1（正式）
npx wrangler d1 create noteapp-prod
#   → 記下 database_id

# KV（存 token）
npx wrangler kv namespace create KV
#   → 記下 id
```

把兩個 id 貼進 `apps/server/wrangler.toml` 的 `[env.production]`：

```toml
[[env.production.d1_databases]]
binding = "DB"
database_name = "noteapp-prod"
database_id = "<貼 D1 id>"

[[env.production.kv_namespaces]]
binding = "KV"
id = "<貼 KV id>"
```

## 2. 建表與帳號

```powershell
npx wrangler d1 migrations apply noteapp-prod --remote
node .\scripts\seed.mjs --remote
```

`seed.mjs` 讀 `.dev.vars` 的 `AUTH_SALT` / `SEED_USERNAME` / `SEED_PASSWORD`，算出 PBKDF2 雜湊後寫入 D1。**密碼本身不會上傳**。

## 3. 部署

```powershell
npx wrangler deploy --env production
```

記下輸出的網址，例如 `https://noteapp.<你的子網域>.workers.dev`。

## 4. 驗證

```powershell
curl.exe https://noteapp.xxx.workers.dev/health
# {"ok":true,...,"db":"ok"}

# 冒煙測試（會建立又刪除測試資料）
powershell -NoProfile -File .\scripts\smoke.ps1 -BaseUrl https://noteapp.xxx.workers.dev
```

## 5. 前端指向正式後端並重新打包

```powershell
cd apps\web
$env:VITE_API_BASE = "https://noteapp.xxx.workers.dev"
pnpm tauri build
```

`ALLOWED_ORIGINS` 在正式環境只含 Tauri 的三個值（見 `docs/adr/003-cors.md`），已在 `wrangler.toml` 設好。

## 6. Cron 備份

`wrangler.toml` 已含：

```toml
[env.production.triggers]
crons = ["0 18 * * *"]   # 每天 18:00 UTC = 澳門時間 02:00
```

部署後到 Cloudflare 儀表板 → Workers → 你的 worker → Triggers 確認 cron 已生效。
手動測試：

```powershell
curl.exe -X POST -H "Authorization: Bearer <token>" https://noteapp.xxx.workers.dev/backup/run
```

> 本機開發時 scheduled 事件不會自動觸發，可手動打：
> `curl "http://127.0.0.1:8787/cdn-cgi/local/scheduled"`

## 免費額度參考

| 項目 | 免費額度 | 本專案用量 |
|---|---|---|
| Workers | 每天 10 萬次請求 | 單人每天數百次 |
| D1 讀 | 每天 500 萬行 | 遠低於 |
| D1 寫 | 每天 10 萬行 | 遠低於 |
| KV 讀／寫 | 每天 10 萬次 | 每次登入／驗證各 1 次 |
| Cron | 每天 1 次（本設定） | 1 次 |

## 注意

- 若 worker 名稱重複，`wrangler deploy` 會直接更新既有 worker。
- D1 與備份在同一個資料庫，**建議每月手動「匯出 JSON」存到本機**（見 `docs/using.md`）。
