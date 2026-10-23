/**
 * 用 headless Chrome + CDP 截圖，做 UI 目視檢查。
 *   node scripts/ui-check.mjs
 * 產出 docs/evidence/ui-*.png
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
const PORT = 9333;
const APP = process.env.APP_URL ?? 'http://127.0.0.1:5173/';

const tokenFile = join(tmpdir(), 'noteapp-token.txt');
let token = '';
try {
  token = readFileSync(tokenFile, 'utf8').trim();
} catch {
  console.error('missing token file');
  process.exit(1);
}

const userDir = mkdtempSync(join(tmpdir(), 'noteapp-ui-'));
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

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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

const tabRes = await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' });
const tab = await tabRes.json();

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

async function viewport(width, height, mobile = false) {
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
}

async function goto(url, waitMs = 1600) {
  await send('Page.navigate', { url });
  await sleep(waitMs);
}

async function reload(waitMs = 2000) {
  await send('Page.reload', { ignoreCache: true });
  await sleep(waitMs);
}

async function gotoAuthed(hash, waitMs = 2000) {
  await send('Page.navigate', { url: `${APP}${hash}` });
  await sleep(400);
  await reload(waitMs);
}

async function evaluate(expression) {
  const result = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  return result.result?.result?.value;
}

async function shot(name) {
  const result = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  writeFileSync(join(outDir, name), Buffer.from(result.result.data, 'base64'));
  console.log('saved', name);
}

/* 1. login */
await viewport(1440, 900);
await goto(`${APP}#/login`);
await shot('ui-01-login.png');

/* 2. inject token, reload so the module re-reads storage */
await evaluate(
  `localStorage.setItem('noteapp.token', ${JSON.stringify(token)}); localStorage.setItem('noteapp.user','Spencer');`,
);
await gotoAuthed('#/notes', 2400);
await shot('ui-02-notes.png');

/* 3. open a note */
const itemCount = await evaluate(`document.querySelectorAll('.note-item').length`);
if (itemCount > 1) {
  await evaluate(`document.querySelectorAll('.note-item')[1].click(); 'clicked'`);
}
await sleep(1400);
await shot('ui-03-editor.png');

/* 4. search (ASCII query avoids encoding issues) */
await evaluate(`
  (() => {
    const input = document.querySelector('.search-input');
    if (!input) return 'no input';
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    setter.call(input, 'ICT');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    return 'ok';
  })()
`);
await sleep(1300);
await shot('ui-04-search.png');

/* 5. calendar month */
await gotoAuthed('#/calendar', 2200);
await shot('ui-05-calendar-month.png');

/* 6. calendar week */
await evaluate(`document.querySelectorAll('.segmented button')[1]?.click(); 'week'`);
await sleep(1300);
await shot('ui-06-calendar-week.png');

/* 7. new exam dialog */
await evaluate(`document.querySelector('.cal-actions .btn-primary')?.click(); 'dialog'`);
await sleep(900);
await shot('ui-07-exam-dialog.png');

/* 8. settings */
await gotoAuthed('#/settings', 2200);
await shot('ui-08-settings.png');

/* 9. mobile notes */
await viewport(390, 844, true);
await gotoAuthed('#/notes', 2200);
await shot('ui-09-mobile-notes.png');

/* 10. mobile calendar */
await gotoAuthed('#/calendar', 2200);
await shot('ui-10-mobile-calendar.png');

ws.close();
chrome.kill();
console.log('done');
