# ADR 003 — CORS 與 webview Origin

- 日期：2026-10-23
- 狀態：已採用（P0-6）

## 問題

Tauri 的 webview 不是瀏覽器分頁，`Origin` 標頭不是 `http://localhost:5173`。若後端白名單寫錯，App 內所有請求會被 CORS 擋掉（風險 R2）。

## 做法

1. 建一支**丟棄式** stub worker（`apps/stub-origin/`），只回傳收到的 `Origin`。
2. 由 App 的 webview 呼叫它，並用 `wrangler tail` / 本機 log 讀出真實值。
3. 把結果寫進 `ALLOWED_ORIGINS`。

## 實測結果

**直接證據（打包後的 App，2026-10-23）**：對 `noteapp.exe` 的 WebView2 做 UIA 檢查，文件節點顯示：

```
Document "課堂筆記" value="http://tauri.localhost/#/login"
```

即真實 Origin 為 **`http://tauri.localhost`**。

**端到端證據**：在同一個打包後的 App 內輸入帳密並登入，成功進入 `#/notes` 並載入 5 則筆記（見 `docs/evidence/tauri-after-login2.png`）。若 Origin 不在白名單，回應不會帶 `Access-Control-Allow-Origin`，webview 會直接擋掉請求並顯示「無法連線到伺服器」；實際登入成功，證明白名單與 CORS 設定正確。

| 情境 | Origin | 是否列入白名單 |
|---|---|---|
| Vite 開發伺服器 | `http://127.0.0.1:5173` | 是（僅開發） |
| **Tauri v2（Windows，打包後）** | **`http://tauri.localhost`** | **是（已實測）** |
| Tauri v2（備援，https 協定） | `https://tauri.localhost` | 是 |
| Tauri v1 遺留 | `tauri://localhost` | 是（保險） |

驗證方式：

```powershell
# 終端 A
cd apps/stub-origin
npx wrangler dev --port 8788

# 終端 B：從瀏覽器或 App webview 開
#   http://127.0.0.1:8788/  → 回 {"origin": "..."}
```

本機以 curl 模擬的結果：

```powershell
curl.exe -s -H "Origin: http://tauri.localhost" http://127.0.0.1:8788/
# {"origin":"http://tauri.localhost","userAgent":"curl/..."}
```

單元測試另外覆蓋了三件事（`apps/server/test/api.test.ts` → `describe('CORS')`）：

1. 白名單內的 Origin 會回 `Access-Control-Allow-Origin`
2. 白名單外的不回
3. `OPTIONS` 預檢回 204 且 `Access-Control-Allow-Methods` 含 `PATCH`

## 決策

- 採**白名單**，不用 `*`：避免任何本機程式都能呼叫。
- 若日後 Tauri 版本改變 Origin 且無法列舉，改用 `tauri-plugin-http` 從 Rust 發請求（計劃書的備案）。目前不需要。
- 正式環境的 `ALLOWED_ORIGINS` 只留 Tauri 的三個值，不含 Vite 開發位址。

## 後果

換 Tauri 版本或改用 Electron 時，必須重跑本 ADR 的實測步驟。
