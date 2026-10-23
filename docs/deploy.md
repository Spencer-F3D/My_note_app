# 部署到 Cloudflare（免費方案）

> 目前程式以「本機可跑、100% 可部署」為目標完成。以下步驟需要你的 Cloudflare 帳號，約 15 分鐘。

## 0. 前置

```powershell
cd apps\server
npx wrangler login
```

## 1. 建立資源

```powershell
# D1（正式）
npx wrangler d1 create noteapp-prod
#   → 複製輸出的 database_id

# KV
npx wrangler kv namespace create KV
#   → 複製輸出的 id

# R2（私有）
npx wrangler r2 bucket create noteapp-backups
```

把三個 id 貼進 `apps/server/wrangler.toml` 的 `[env.production]` 區塊：

```toml
[[env.production.d1_databases]]
binding = "DB"
database_name = "noteapp-prod"
database_id = "<貼這裡>"

[[env.production.kv_namespaces]]
binding = "KV"
id = "<貼這裡>"
```

## 2. 建表與帳號

```powershell
npx wrangler d1 execute noteapp-prod --remote --file=./migrations/0001_init.sql
node .\scripts\seed.mjs --remote
```

`seed.mjs` 會讀 `.dev.vars` 的 `AUTH_SALT` / `SEED_USERNAME` / `SEED_PASSWORD`，算出 PBKDF2 雜湊後寫入 D1。**密碼本身不會上傳。**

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

## 5. 前端指向正式後端

```powershell
cd apps\web
$env:VITE_API_BASE = "https://noteapp.xxx.workers.dev"
pnpm tauri build
```

`ALLOWED_ORIGINS` 在正式環境只需 Tauri 的三個值（見 `docs/adr/003-cors.md`），已在 `wrangler.toml` 設好。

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

## 注意

- 免費方案的 Cron Trigger 每天有次數上限，1 次/天不會踩線。
- R2 免費額度：10 GB 儲存、每月 100 萬次 Class A 操作。單人筆記備份遠低於此。
- D1 免費額度：每天 500 萬行讀取、10 萬行寫入。正常使用不會接近。
- 若 worker 名稱重複，`wrangler deploy` 會直接更新既有 worker。
