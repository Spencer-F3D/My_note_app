# API 合約（v1）

> 本文件與 `packages/shared/src/schema.ts` 互為唯一真相。**改任一處都要同步改另一處**，並以 `schema:` 開頭的 commit 提交。

- Base URL（本機）：`http://127.0.0.1:8787`
- 傳輸：JSON（`Content-Type: application/json`）
- 時間：一律 ISO 8601 **UTC**，以 `Z` 結尾；顯示端固定換算 `Asia/Macau`
- 認證：`Authorization: Bearer <token>`（`/health`、`/auth/login` 免認證）

## 統一錯誤格式

```json
{
  "error": {
    "code": "CONFLICT",
    "message": "版本不一致",
    "details": { "serverVersion": 7 }
  }
}
```

| 錯誤碼 | HTTP | 意義 |
|---|---|---|
| `UNAUTHORIZED` | 401 | 未帶 token、token 無效或過期、帳密錯誤 |
| `FORBIDDEN` | 403 | 已認證但無權限（單帳號下保留） |
| `NOT_FOUND` | 404 | 資源不存在（含已軟刪除） |
| `VALIDATION_ERROR` | 400 | 輸入不符 schema（`details.issues[]`） |
| `CONFLICT` | 409 | 樂觀鎖版本不符（`details.serverVersion`） |
| `RATE_LIMITED` | 429 | 登入嘗試超過 5 次／分鐘 |
| `INTERNAL` | 500 | 未預期錯誤 |

## 端點總覽

| # | 方法 | 路徑 | 說明 | 階段 | 認證 |
|---|---|---|---|---|---|
| 1 | GET | `/health` | 健康檢查 | P1-1 | 否 |
| 2 | POST | `/auth/login` | 帳號密碼 → token | P1-3 | 否 |
| 3 | POST | `/auth/logout` | 撤銷目前 token | P1-3 | 是 |
| 4 | GET | `/notes?q=&cursor=&limit=` | 筆記清單（搜尋 + 分頁） | P1-4 | 是 |
| 5 | POST | `/notes` | 新增筆記 | P1-4 | 是 |
| 6 | GET | `/notes/:id` | 單筆筆記 | P1-4 | 是 |
| 7 | PATCH | `/notes/:id` | 更新（帶 `version`） | P1-4 | 是 |
| 8 | DELETE | `/notes/:id` | 軟刪除 | P1-4 | 是 |
| 9 | GET | `/exams?from=&to=` | 測驗區間查詢 | P1-5 | 是 |
| 10 | POST | `/exams` | 新增測驗／截止日 | P1-5 | 是 |
| 11 | PATCH | `/exams/:id` | 更新（帶 `version`） | P1-5 | 是 |
| 12 | DELETE | `/exams/:id` | 軟刪除 | P1-5 | 是 |
| 13 | GET | `/backup/export` | 全量 JSON 匯出 | P4-3 | 是 |
| 14 | GET | `/backup/status` | 備份心跳狀態（A10） | P4-4 | 是 |
| 15 | POST | `/backup/run` | 手動觸發一次備份 | P4-4 | 是 |
| 16 | POST | `/backup/import` | 還原（P4-5 演練用） | P4-5 | 是 |

> 14–16 為實作時新增的延伸端點：13 是計劃書列出的 13 個端點；A10 需要讀取 `last_backup_at`、P4-5 需要可重複的還原動作，因此補上。三者皆需 token。

---

## 1. `GET /health`

```json
{ "ok": true, "service": "noteapp", "time": "2026-10-23T14:10:25.799Z", "db": "ok" }
```

`db` 為 `"ok" | "error"`（實際打一次 `SELECT 1`）。

## 2. `POST /auth/login`

```json
{ "username": "Spencer", "password": "••••••" }
```

`200`

```json
{
  "token": "64 字 hex",
  "expiresAt": "2026-11-22T14:10:25.799Z",
  "user": { "id": "u_spencer", "username": "Spencer" }
}
```

- 密碼以 PBKDF2-SHA256（100,000 次）比對，`users.password_hash` 格式 `pbkdf2$<iter>$<saltHex>$<hashHex>`
- token 為 32 bytes 隨機值；KV 只存 `tok:<sha256(token)>`，TTL 30 天
- 同一 IP 每分鐘最多 5 次失敗，第 6 次回 `429`

## 3. `POST /auth/logout`

`200 { "ok": true }`，立即刪除 KV 中的 token。

## 4. `GET /notes`

| 參數 | 型別 | 說明 |
|---|---|---|
| `q` | string | 標題或內容包含（`%`、`_` 會被轉義，不當萬用字元） |
| `cursor` | string | 上一頁回傳的 `nextCursor` |
| `limit` | int 1–100 | 預設 50 |

```json
{
  "items": [
    {
      "id": "uuid",
      "title": "FME 第 4 講",
      "content": "…",
      "version": 3,
      "createdAt": "2026-10-23T14:00:00.000Z",
      "updatedAt": "2026-10-23T14:05:00.000Z",
      "deletedAt": null
    }
  ],
  "nextCursor": null
}
```

排序：`updated_at DESC, id DESC`。已軟刪除者不回傳。

## 5. `POST /notes`

```json
{ "title": "標題", "content": "內容" }
```

兩者皆可省略（預設空字串）。`201` 回傳完整 Note，`version` 為 1。

## 6. `GET /notes/:id`

`200` 回傳 Note；不存在或已刪除 → `404`。

## 7. `PATCH /notes/:id`

```json
{ "title": "新標題", "content": "新內容", "version": 3 }
```

- `version` **必填**，為 client 最後看到的版本
- 版本相符 → `200`，`version + 1`
- 版本不符 → `409`

```json
{
  "error": {
    "code": "CONFLICT",
    "message": "版本不一致",
    "details": {
      "serverVersion": 4,
      "serverNote": { "id": "…", "title": "…", "content": "…", "version": 4, "…": "…" }
    }
  }
}
```

`details.serverNote` 讓前端能直接做兩欄差異對照（P4-2）。

## 8. `DELETE /notes/:id`

軟刪除（寫 `deleted_at`、`version + 1`）。`200 { "ok": true }`。

## 9. `GET /exams`

| 參數 | 型別 | 說明 |
|---|---|---|
| `from` | ISO | 起（含），UTC |
| `to` | ISO | 迄（含），UTC |

```json
{ "items": [ { "id": "…", "title": "數學期中考", "dueAt": "2026-11-05T01:00:00.000Z", "kind": "exam", "note": "第 1–5 章", "version": 1, "createdAt": "…", "updatedAt": "…", "deletedAt": null } ] }
```

`kind`：`exam` | `assignment`。排序 `due_at ASC`。

## 10. `POST /exams`

```json
{ "title": "數學期中考", "dueAt": "2026-11-05T09:00:00+08:00", "kind": "exam", "note": "第 1–5 章" }
```

- `dueAt` 接受含時區位移的字串，伺服器一律存 UTC（上例存成 `2026-11-05T01:00:00.000Z`）
- `kind` 預設 `exam`，`note` 預設 `""`
- `201` 回傳 Exam

## 11. `PATCH /exams/:id`

同 Note：必帶 `version`；衝突時 `details.serverVersion` + `details.serverExam`。

## 12. `DELETE /exams/:id`

軟刪除，`200 { "ok": true }`。

## 13. `GET /backup/export`

```json
{
  "format": "noteapp-backup",
  "formatVersion": 1,
  "exportedAt": "2026-10-23T14:10:57.040Z",
  "user": { "id": "u_spencer", "username": "Spencer" },
  "notes": [ … ],
  "exams": [ … ]
}
```

含已軟刪除的資料（`deletedAt` 非 null），確保還原後行為一致。

## 14. `GET /backup/status`

```json
{ "lastBackupAt": "2026-10-23T14:10:57.040Z", "hoursSince": 0.1, "stale": false, "storageKey": "backups/2026-10-23T14-10-57-040Z.json" }
```

`stale`：超過 48 小時或從未備份 → `true`（前端標紅，A10）。

## 15. `POST /backup/run`

立即備份到 D1 的 `backups` 表，回傳 `{ key, at, notes, exams }`。保留最近 14 份（見 `docs/adr/004-backup-storage.md`）。

## 16. `POST /backup/import`

Body 為 `GET /backup/export` 的完整內容。**整批覆蓋**目前資料，回傳 `{ notes, exams }` 筆數。

---

## CORS

允許來源由 `ALLOWED_ORIGINS`（逗號分隔）決定：

| 環境 | 值 |
|---|---|
| 開發 | `http://localhost:5173,http://127.0.0.1:5173,http://tauri.localhost,https://tauri.localhost,tauri://localhost` |
| 正式 | `http://tauri.localhost,https://tauri.localhost,tauri://localhost` |

實測與決策見 `docs/adr/003-cors.md`。
