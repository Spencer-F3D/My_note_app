# 還原演練紀錄（P4-5）

日期：2026-10-23T14:48:41.591Z
環境：本機 `wrangler dev` + 本機 D1（`noteapp-dev`）

## 步驟與結果

| 步驟 | 結果 |
|---|---|
| 1. 匯出（`GET /backup/export`） | notes = **6**、exams = **6** |
| 2. 清空資料庫（`DELETE FROM notes; DELETE FROM exams;`） | notes = 0、exams = 0 ✅ |
| 3. 還原（`POST /backup/import`） | HTTP 200，回報 notes = 6、exams = 6 |
| 4. 再匯出並比對 | notes = 6、exams = 6 ✅ 筆數一致 |

## 內容一致性

對「排序後的完整欄位（id/title/content/dueAt/kind/note/version/createdAt/updatedAt/deletedAt）」取 SHA-256：

- 匯出前：`1a475f9f8d40a10829f420552f5db9c79825b0fdb4fa7e6516f142bb3d63b590`
- 還原後：`1a475f9f8d40a10829f420552f5db9c79825b0fdb4fa7e6516f142bb3d63b590`
- 結果：**完全一致** ✅

## 結論

匯出 → 清空 → 還原後，筆數與每一筆內容（含軟刪除狀態與版本號）皆 100% 一致。A4 通過。

## 重跑方式

```powershell
node scripts/restore-drill.mjs
```

> 注意：此腳本會清空本機資料庫，只在測試環境執行。
