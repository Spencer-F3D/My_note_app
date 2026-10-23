# 安全性備註

日期：2026-10-23

## 依賴審計結果

`pnpm audit`（完整輸出：`docs/evidence/audit.json`）

| 嚴重度 | 數量 |
|---|---|
| critical | 0 |
| high | 4 |
| moderate | 5 |
| low | 3 |

### 告警來源

全部 12 條都來自兩個套件，且**只存在於開發工具鏈**：

| 套件 | 傳入路徑 | 用途 |
|---|---|---|
| `undici` | `wrangler` → `miniflare` → `undici`；`@cloudflare/vitest-pool-workers` → `miniflare` → `undici` | 本機模擬 Workers runtime 的 HTTP 客戶端 |
| `sharp` | `wrangler` → `miniflare` → `sharp` | Miniflare 處理圖片資產用 |

兩者都是 `devDependencies`，不會被打包進：

1. **Worker 上傳包**：`wrangler deploy --dry-run` 產出 `index.js` 208.87 KiB / gzip 41.67 KiB，實測不含 `undici`、`sharp`、`miniflare`、`node:fs`。
2. **桌面版前端包**：`dist/assets/*.js` 330 KB，實測不含 `undici`、`sharp`。

### 結論

- 正式執行路徑（Worker + WebView）**沒有**這些告警的受影響程式碼。
- 風險僅限於「本機開發時執行 `wrangler dev` / `vitest`」的情境，且需要攻擊者能控制本機網路流量，實際可利用性極低。
- 不採用 `pnpm audit --fix` 強制升級：`undici`/`sharp` 由 Cloudflare 工具鏈鎖定版本，強制覆蓋可能讓 `wrangler` 或測試池失效。等上游（wrangler / vitest-pool-workers）更新後隨版本升級。

## 應用層措施

| 項目 | 做法 |
|---|---|
| SQL 注入 | 全部使用 D1 prepared statement + `.bind()`；搜尋的 `LIKE` 另做 `%`/`_`/`\` 轉義並指定 `ESCAPE '\'` |
| 輸入驗證 | 每個端點以 zod 解析 body/query，失敗回 400 並列出 issues |
| 密碼儲存 | PBKDF2-SHA256、100,000 次、32 bytes 隨機 salt；比較用定時比較 |
| Token | 32 bytes 隨機 hex；KV 只存 `sha256(token)`，外洩 KV 也無法還原 token |
| Token 生命週期 | 30 天 TTL；登出立即刪除 |
| 暴力破解 | 同 IP 每分鐘 5 次失敗 → 429（KV 計數，60 秒窗口） |
| CORS | 白名單，不用 `*`；只允許 Tauri 與本機開發來源 |
| 備份 | 存在 D1 的 `backups` 表；`/backup/*` 全部需 token |
| 敏感檔案 | `.dev.vars`、`*.pem`、`*.key`、`*.keystore` 均在 `.gitignore` |
| 前端 XSS | React 預設跳脫；未使用 `dangerouslySetInnerHTML`；搜尋高亮以 React 節點組合，不拼接 HTML |

## 已知取捨

- **Token 存 localStorage**：Tauri 的 WebView2 profile 目錄可被同使用者讀取，與「存 tauri store」等價；換來少一個 plugin 依賴。若日後要更嚴格，可改用 OS 金鑰鏈。
- **未做備份檔加密**：計劃書 §7 明訂「不做檔案加密」；備份與正式資料同在 D1，靠 Cloudflare 帳號權限保護（見 `docs/adr/004-backup-storage.md` 的取捨說明）。
- **單帳號**：沒有角色與權限模型；`FORBIDDEN` 錯誤碼保留但未使用。
