# ADR 001 — 技術棧

- 日期：2026-10-23
- 狀態：已採用

## 決策

| 層 | 選擇 | 理由 |
|---|---|---|
| 前端 | React 19 + Vite 6 + TypeScript | 計劃書指定；生態成熟，Tauri 直接吃 `dist/` |
| 狀態／資料 | TanStack Query v5 | 快取、重試、失效一次到位，省掉自寫 loading 狀態 |
| 路由 | React Router v7（HashRouter） | Tauri 以自訂協定載入 `index.html`，hash 路由免去 SPA fallback 設定 |
| 後端 | Hono on Cloudflare Workers | 輕量、TypeScript 原生、`app.request()` 好測 |
| 資料庫 | D1（SQLite） | 免費方案足夠單人使用；SQL 直觀 |
| Token 儲存 | KV（TTL 30 天） | 免維護 session 表；撤銷即刪 key |
| 備份 | D1 的 `backups` 表 + Cron Trigger | 免費、不需付款方式；R2 開通需綁卡（見 ADR-004） |
| 外殼 | Tauri v2 | 計劃書選 C（保住雙原生外殼）；Rust 已在本機可用 |
| 驗證 | zod | 前後端共用同一份 schema，避免契約漂移 |

## 刻意不採用

- **CRDT**：單人自用，樂觀鎖 + 二選一已足夠（R3）。
- **Prisma / ORM**：D1 只有 prepared statement，ORM 反而是額外風險。
- **Redux / Zustand**：狀態規模不需要；TanStack Query + 局部 state 足夠。
- **自建 session 表**：KV TTL 更省事。
- **Electron**：體積與記憶體都遠大於 Tauri，且計劃書已排除。

## 後果

- 前端只能透過 `packages/shared` 取得型別，schema 改動需獨立 commit。
- 本機開發需 `wrangler dev`（Workers runtime），不能用純 Node 起後端。
- Token 存在 WebView 的 `localStorage`：Tauri 使用 WebView2 的持久化 profile，重啟後仍在。計劃書原寫「存 tauri store」，改用 localStorage 以減少一個 plugin 依賴；安全性等價（同一 profile 目錄可讀），已在 `docs/security-note.md` 記錄。
