# 驗收報告（v1.0）

日期：2026-10-23
環境：Windows 11 / Node 24.20 / pnpm 10.34.7 / Rust 1.99.1 / Chrome 143（headless 驗證用）

## 總結

| # | 標準 | 結果 | 證據 |
|---|---|---|---|
| A1 | 手機記錄夠快 | ⛔ 未驗證 | APK 已產出（`release/…-android.apk`）；無實機可計時 |
| A2 | 跨裝置可見 | ⚠️ 部分 | 同一後端、無手動同步；未做兩台實機計時 |
| A3 | 日曆不漏 | ✅ 通過 | `scripts/acceptance-check.mjs`（自動化） |
| A4 | 資料不丟 | ✅ 通過 | `docs/restore-drill.md` |
| A5 | 兩端一致 | ✅ 通過 | `scripts/consistency-check.mjs`（10 組，10/10）+ `scripts/e2e-check.mjs`（UI 二選一） |
| A6 | 認證有效 | ✅ 通過 | `scripts/acceptance-check.mjs` + 42 項單元測試 |
| A7 | 輸入不白打 | ✅ 通過 | `scripts/acceptance-check.mjs`（CDP 斷網） |
| A8 | 額度安全 | ⛔ 未驗證 | 需連續 3 個工作天真實使用（計劃書 §8） |
| A9 | 可安裝 | ⚠️ 部分 | 兩平台產物已出、簽章已驗；Android 未實機側載 |
| A10 | 備份心跳可見 | ✅ 通過 | `scripts/acceptance-check.mjs`（自動化） |

**測試總覽**

| 類型 | 數量 | 結果 |
|---|---|---|
| API 單元／整合測試（vitest + Workers pool） | 42 | 42 通過 |
| 端到端冒煙（`smoke.ps1`，實際 HTTP） | 26 | 26 通過 |
| UI 互動測試（headless Chrome + CDP） | 9 | 9 通過 |
| 兩端交錯一致性（P4-9） | 10 | 10 通過 |
| 驗收自動化（A3/A6/A7/A10） | 4 | 4 通過 |
| 還原演練 | 1 | 通過 |

---

## A3 日曆不漏 ✅

建立 5 筆邊界測驗並驗證存放與查詢：

| 案例 | 輸入（澳門時間） | 存放（UTC） | 顯示日期 | 結果 |
|---|---|---|---|---|
| 月初 | 2029-02-01 00:30 | 2029-01-31T16:30Z | 2029-02-01 | ✅ |
| 月末 | 2029-02-28 23:00 | 2029-02-28T15:00Z | 2029-02-28 | ✅ |
| 23:59 當日 | 2029-02-15 23:59 | 2029-02-15T15:59Z | 2029-02-15 | ✅ |
| 逾期 | 2029-02-10 09:00 | 2029-02-10T01:00Z | 2029-02-10 | ✅ |
| 下月 | 2029-03-01 00:10 | 2029-02-28T16:10Z | 2029-03-01 | ✅ |

- 5 筆全部落在正確日期（以 `Asia/Macau` 換算）
- 查詢 `2029-02-01 ~ 2029-02-28` 只回 4 筆，下月那筆正確被排除
- 月／週雙視圖、逾期標記見 `docs/evidence/ui-05-calendar-month.png`、`ui-06-calendar-week.png`

## A4 資料不丟 ✅

`docs/restore-drill.md`：6 則筆記、6 筆測驗 → 清空（0/0）→ 還原 → 再匯出。
筆數一致，且排序後完整欄位的 SHA-256 **完全相同**（含 `version`、`deletedAt`）。

## A6 認證有效 ✅

| 情境 | 期望 | 實際 |
|---|---|---|
| 無 token | 401 | 401 |
| 錯誤／已撤銷 token | 401 | 401 |
| 錯誤密碼 | 401 | 401 |
| 同 IP 連續 6 次失敗 | 429 | 429 |
| 登出後再用同一 token | 401 | 401 |
| token 過期 | 401 且前端回登入頁 | 401；`RequireAuth` 導向 `#/login`（非白屏） |

## A7 輸入不白打 ✅

以 CDP `Network.emulateNetworkConditions` 斷網後在編輯器輸入：

1. 斷網橫幅出現（`.offline-banner`）✅
2. 內容寫入 `localStorage`（`noteapp.draft:<id>`）✅
3. 恢復連線後再輸入一次 → 自動儲存成功，後端內容含測試字串 ✅

## A10 備份心跳 ✅

1. `POST /backup/run` → `GET /backup/status`：`stale=false`、`hoursSince < 1` ✅
2. 把 `meta.last_backup_at` 改成 72 小時前 → `stale=true`、`hoursSince≈80`（前端標紅）✅
3. 再次備份 → `stale=false` ✅

**保留策略實測**：連續觸發 16 次 `POST /backup/run`，`backups` 表最終保留 **14** 列（自動刪除最舊 2 份），符合 P4-4「保留 14 份」。同一測試已納入 `apps/server/test/api.test.ts`（`連續備份 16 次只保留 14 份`）作為回歸測試。

---

## A1 / A2 / A8 / A9 的說明（未達「全綠」）

### A1 手機記錄夠快 — 未驗證（APK 已產出）

Android APK 已建置並簽章（`release/課堂筆記-v1.0.0-android.apk`），UI 也為此做了三件事：

1. **冷啟動直達新增筆記**：Android 首次進 `/notes` 自動開一則新筆記（若最新一則已是空白草稿則沿用，避免堆垃圾）
2. **標題自動聚焦**：新增後 60 ms 聚焦標題輸入框
3. **單鍵完成**：編輯器工具列多了「完成」，一鍵儲存並回清單（手機觸控區 ≥ 40 px）

**但沒有實機，無法計時**：本機未連接 USB 裝置；`VirtualizationFirmwareEnabled=False` 且無 system image，模擬器不可行。因此「中位數 ≤ 10 s、點擊 ≤ 3 次」無數據，**不得視為通過**。

待辦（接上手機即可）：

```powershell
adb install -r "release\課堂筆記-v1.0.0-android.apk"
# 從桌面圖示冷啟動計時 10 次，記錄中位數與點擊數
```

### A2 跨裝置可見 — 部分

架構上只有一個後端、沒有「同步」按鈕，任何一端寫入後另一端重查即可見
（前端 `staleTime: 5s` + `refetchOnWindowFocus`）。衝突測試已證明跨客戶端讀寫一致。
**但未在兩台實機、同一 WiFi、RTT<100ms 條件下計時，不能算通過。**

### A5 兩端一致 — 通過

2026-10-24 以兩個獨立 token 模擬「電腦端」與「手機端」，執行 `scripts/consistency-check.mjs`，10/10 通過：

| 案例 | 實測結果 |
|---|---|
| C1 同時編輯（先後） | 後寫者 409，附 `serverVersion` 與 `serverNote` |
| C2 真正並發同一版本 | 恰好一個 200、一個 409 |
| C3 一端改、另一端刪 | 後續寫入 404 |
| C4 一端刪、另一端改 | 寫入 404 |
| C5 A 刪除後 B 清單 | B 看不到（軟刪除） |
| C6 A 新增後 B 立即查 | B 立即可見，無同步按鈕 |
| C7 測驗同時編輯 | 409 並附 `serverExam` |
| C8 測驗一端改、另一端刪 | 後續寫入 404 |
| C9 離線草稿帶舊版本重試 | 409，不覆蓋線上內容 |
| C10 兩端連續交錯 5 次 | 版本 1→6 嚴格遞增，無靜默覆蓋 |

完整輸出：`docs/evidence/consistency-10.json`。
UI 層另由 `scripts/e2e-check.mjs` 驗證「衝突對話框 → 保留本機 → 後端內容正確」（9/9 通過）。

### A8 額度安全 — 未驗證

計劃書要求在 W12 起連續 3 個工作天、每天 ≥1 小時真實使用後看儀表板。
本次交付無法替代真實使用時間，**不得視為通過**。

### A9 可安裝 — 部分（兩平台產物都有，Android 未實機安裝）

Windows：

- ✅ `release/課堂筆記-v1.0.0-windows.msi`（1.62 MiB）已產出
- ✅ `noteapp.exe` 實際啟動，視窗標題「課堂筆記」
- ✅ 在打包後的 App 內以真實帳密登入成功，載入 5 則筆記（`docs/evidence/tauri-after-login2.png`）
- ✅ **改指向雲端後端重新打包，App 內登入成功並載入雲端資料**（`docs/evidence/tauri-cloud-login.png`，Origin `http://tauri.localhost` → HTTPS Worker → D1）
- ⚠️ 未在「乾淨的 Windows」上安裝 MSI（本機已有開發環境）

Android：

- ✅ `release/課堂筆記-v1.0.0-android.apk`（5.46 MiB）已產出並簽章
- ✅ `aapt2 dump badging`：`com.spencer.noteapp`、label「課堂筆記」、minSdk 24 / targetSdk 36
- ✅ `apksigner verify --print-certs`：CN=Spencer，SHA-256 `55460421…`
- ✅ 內含 `lib/arm64-v8a/libnoteapp_lib.so`（3.91 MiB）
- ⛔ **未實機側載啟動**：無 USB 裝置、無模擬器（虛擬化未開）

---

## 雲端部署驗證（2026-10-23）

Worker：<https://noteapp.labelbuddy-ai.workers.dev>（Cloudflare 免費方案，APAC）

| 檢查 | 結果 |
|---|---|
| `GET /health` | `{"ok":true,"db":"ok"}` ✅ |
| 無 token 存取 `/notes` | 401 ✅ |
| 正式環境冒煙（26 項，真實 HTTPS） | 26/26 ✅ |
| D1 migration（0001 + 0002） | 遠端套用成功 ✅ |
| 單一帳號 seed | 寫入成功 ✅ |
| Cron trigger | `0 18 * * *` 已部署 ✅ |

> 注意：正式資料庫**刻意保持空白**（只建帳號），沒有把本機示範資料搬上去，避免你的真實筆記與測試資料混在一起。

## 已知限制（不影響上述判定）

1. Android 版未打包（環境限制，非程式問題）
2. 未做離線可寫與自動同步（計劃書凍結清單）
3. 未做日曆提醒通知（凍結清單）
4. Token 存 `localStorage` 而非 tauri store（見 `docs/security-note.md`）

## 重跑方式

```powershell
# 後端與前端需先啟動
pnpm --filter @note/server dev
pnpm --filter @note/web dev

# 各層驗證
pnpm --filter @note/server test          # 42
pnpm --filter @note/server smoke         # 26
node scripts/e2e-check.mjs               # 9
node scripts/acceptance-check.mjs        # 4
node scripts/restore-drill.mjs           # 1（會清空本機資料庫）
node scripts/ui-check.mjs                # 10 張截圖
```
