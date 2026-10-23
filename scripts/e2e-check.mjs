/**
 * 端到端互動檢查（headless Chrome + CDP）
 *   node scripts/e2e-check.mjs
 *
 * 驗證：
 *  1. 編輯後 2 秒自動儲存（狀態文字 + 後端內容）
 *  2. 版本衝突時跳出二選一對話框
 *  3. 選「保留本機」後以本機內容覆蓋，版本遞增
 */
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const outDir = resolve(root, 'docs', 'evidence');
mkdirSync(outDir, { recursive: true });

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9334;
const APP = process.env.APP_URL ?? 'http://127.0.0.1:5173/';
const API = process.env.API_URL ?? 'http://127.0.0.1:8787';

const token = readFileSync(join(tmpdir(), 'noteapp-token.txt'), 'utf8').trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

async function api(path, init = {}) {
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);
  if (init.body) headers.set('Content-Type', 'application/json');
  const res = await fetch(`${API}${path}`, { ...init, headers });
  return { status: res.status, body: res.status === 204 ? null : await res.json() };
}

const userDir = mkdtempSync(join(tmpdir(), 'noteapp-e2e-'));
const chrome = spawn(
  CHROME,
  [
    '--headless=new',
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${userDir}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-gpu',
    '--hide-scrollbars',
    '--window-size=1440,900',
    'about:blank',
  ],
  { stdio: 'ignore' },
);

async function waitForEndpoint() {
  for (let i = 0; i < 80; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/version`);
      if (res.ok) return await res.json();
    } catch {
      /* retry */
    }
    await sleep(250);
  }
  throw new Error('chrome did not start');
}

await waitForEndpoint();
const tab = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json();

const ws = new WebSocket(tab.webSocketDebuggerUrl);
let nextId = 0;
const pending = new Map();
ws.addEventListener('message', (event) => {
  const msg = JSON.parse(event.data);
  if (msg.id && pending.has(msg.id)) {
    pending.get(msg.id)(msg);
    pending.delete(msg.id);
  }
});
function send(method, params = {}) {
  return new Promise((resolvePromise) => {
    const id = ++nextId;
    pending.set(id, resolvePromise);
    ws.send(JSON.stringify({ id, method, params }));
  });
}
await new Promise((r) => ws.addEventListener('open', r, { once: true }));

await send('Page.enable');
await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

async function evaluate(expression) {
  const result = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (result.result?.exceptionDetails) {
    throw new Error(`evaluate failed: ${JSON.stringify(result.result.exceptionDetails)}`);
  }
  return result.result?.result?.value;
}
async function shot(name) {
  const result = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(outDir, name), Buffer.from(result.result.data, 'base64'));
  console.log('saved', name);
}

/* 進站 + 注入 token */
await send('Page.navigate', { url: `${APP}#/login` });
await sleep(1500);
await evaluate(`localStorage.setItem('noteapp.token', ${JSON.stringify(token)}); localStorage.setItem('noteapp.user','Spencer');`);
await send('Page.navigate', { url: `${APP}#/notes` });
await sleep(400);
await send('Page.reload', { ignoreCache: true });
await sleep(2500);

/* 開第一則筆記 */
const noteId = await evaluate(`
  (() => {
    const item = document.querySelector('.note-item');
    if (!item) return null;
    item.click();
    return item.getAttribute('data-note-id');
  })()
`);
check('筆記清單可載入並可選取', Boolean(noteId), noteId ?? 'no note');
if (!noteId) {
  ws.close();
  chrome.kill();
  process.exit(1);
}
await sleep(1500);

const before = await api(`/notes/${noteId}`);
const versionBefore = before.body.version;

/* 輸入 → 等 2 秒 debounce */
const marker = `\n[自動儲存測試 ${Date.now()}]`;
await evaluate(`document.querySelector('.editor-content').focus(); 'focused'`);
await send('Input.insertText', { text: marker });
await sleep(600);
const statusDuring = await evaluate(`document.querySelector('.save-status')?.textContent ?? ''`);

await sleep(3200);
const statusAfter = await evaluate(`document.querySelector('.save-status')?.textContent ?? ''`);
check('輸入後顯示「未儲存」', statusDuring.includes('未儲存'), statusDuring);
check('2 秒後顯示「已儲存」', statusAfter.includes('已儲存'), statusAfter);

const afterSave = await api(`/notes/${noteId}`);
check(
  '後端內容已寫入',
  typeof afterSave.body.content === 'string' && afterSave.body.content.includes(marker),
  `version ${versionBefore} → ${afterSave.body.version}`,
);
check('版本號遞增 1', afterSave.body.version === versionBefore + 1, `${afterSave.body.version}`);

/* 製造衝突：直接從 API 改同一筆 */
const serverText = `伺服器端修改 ${Date.now()}`;
const remote = await api(`/notes/${noteId}`, {
  method: 'PATCH',
  body: JSON.stringify({ content: serverText, version: afterSave.body.version }),
});
check('（前置）由 API 造成版本衝突', remote.status === 200, `status ${remote.status}`);

/* 在 UI 繼續輸入 → 觸發 409 */
await evaluate(`document.querySelector('.editor-content').focus(); 'focused'`);
await send('Input.insertText', { text: '\n本機端再改一次' });
await sleep(3500);

const conflictVisible = await evaluate(`Boolean(document.querySelector('.modal-wide'))`);
check('衝突時跳出二選一對話框', conflictVisible === true, String(conflictVisible));
if (conflictVisible) await shot('ui-11-conflict.png');

/* 選保留本機 */
if (conflictVisible) {
  await evaluate(`
    (() => {
      const btn = [...document.querySelectorAll('.modal-foot button')].find((b) => b.textContent.includes('保留本機'));
      if (btn) btn.click();
      return !!btn;
    })()
  `);
  await sleep(2500);
}

const dialogGone = await evaluate(`Boolean(document.querySelector('.modal-wide'))`);
check('選擇後對話框關閉', dialogGone === false, String(dialogGone));

const resolved = await api(`/notes/${noteId}`);
check(
  '保留本機 → 後端內容為本機版本',
  resolved.body.content.includes('本機端再改一次') && !resolved.body.content.includes(serverText),
  `version ${resolved.body.version}`,
);

await shot('ui-12-after-conflict.png');

ws.close();
chrome.kill();

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length === 0 ? 0 : 1);
