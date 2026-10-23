/**
 * 驗收自動化：A3 / A6 / A7 / A10
 *   node scripts/acceptance-check.mjs
 *
 * A4（還原）由 scripts/restore-drill.mjs 負責。
 * A1/A2/A5/A8/A9 需要實機或跨裝置，見 docs/acceptance-report.md。
 */
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const serverRoot = join(root, 'apps', 'server');
const outDir = join(root, 'docs', 'evidence');
mkdirSync(outDir, { recursive: true });

const API = process.env.API_URL ?? 'http://127.0.0.1:8787';
const APP = process.env.APP_URL ?? 'http://127.0.0.1:5173/';
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9335;

const vars = Object.fromEntries(
  readFileSync(join(serverRoot, '.dev.vars'), 'utf8')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'))
    .map((l) => {
      const i = l.indexOf('=');
      return [l.slice(0, i), l.slice(i + 1)];
    }),
);

const results = [];
function check(id, name, ok, detail = '') {
  results.push({ id, name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  [${id}] ${name}${detail ? ` — ${detail}` : ''}`);
}

async function api(path, init = {}, token) {
  const headers = new Headers(init.headers);
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (init.body) headers.set('Content-Type', 'application/json');
  const res = await fetch(`${API}${path}`, { ...init, headers });
  let body = null;
  const text = await res.text();
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = text;
    }
  }
  return { status: res.status, body };
}

const login = await api('/auth/login', {
  method: 'POST',
  body: JSON.stringify({ username: vars.SEED_USERNAME, password: vars.SEED_PASSWORD }),
});
const token = login.body.token;

/* ───────────── A6 認證有效 ───────────── */
{
  const noToken = await api('/notes');
  const badToken = await api('/notes', {}, 'deadbeef'.repeat(8));
  const wrongPw = await api('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username: vars.SEED_USERNAME, password: 'wrong' }),
  });

  let rateLimited = 0;
  for (let i = 0; i < 6; i++) {
    const r = await api('/auth/login', {
      method: 'POST',
      headers: { 'CF-Connecting-IP': '198.51.100.23' },
      body: JSON.stringify({ username: vars.SEED_USERNAME, password: `bad-${i}` }),
    });
    rateLimited = r.status;
  }

  check(
    'A6',
    '無 token / 錯誤 token / 錯誤密碼 / 超限 → 401/401/401/429',
    noToken.status === 401 && badToken.status === 401 && wrongPw.status === 401 && rateLimited === 429,
    `${noToken.status}/${badToken.status}/${wrongPw.status}/${rateLimited}`,
  );
}

/* ───────────── A3 日曆不漏 ───────────── */
{
  const cases = [
    { title: 'A3 月初', dueAt: '2029-02-01T00:30:00+08:00', expectDay: '2029-02-01' },
    { title: 'A3 月末', dueAt: '2029-02-28T23:00:00+08:00', expectDay: '2029-02-28' },
    { title: 'A3 23:59', dueAt: '2029-02-15T23:59:00+08:00', expectDay: '2029-02-15' },
    { title: 'A3 逾期', dueAt: '2029-02-10T09:00:00+08:00', expectDay: '2029-02-10' },
    { title: 'A3 下月', dueAt: '2029-03-01T00:10:00+08:00', expectDay: '2029-03-01' },
  ];

  const created = [];
  for (const c of cases) {
    const r = await api(
      '/exams',
      { method: 'POST', body: JSON.stringify({ title: c.title, dueAt: c.dueAt, kind: 'exam', note: '' }) },
      token,
    );
    if (r.status === 201) created.push({ ...c, id: r.body.id, stored: r.body.dueAt });
  }

  // 以「澳門牆上時間」驗證存放的 UTC 是否對應正確日期
  const macauKey = (iso) => {
    const d = new Date(new Date(iso).getTime() + 8 * 3600 * 1000);
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
  };

  const allOnRightDay = created.every((c) => macauKey(c.stored) === c.expectDay);

  // 區間查詢：2 月應只回 4 筆（下月那筆不在）
  const feb = await api('/exams?from=2029-02-01T00:00:00%2B08:00&to=2029-02-28T23:59:59%2B08:00', {}, token);
  const febCount = feb.body.items.filter((e) => e.title.startsWith('A3')).length;

  check(
    'A3',
    '5 個邊界測驗落在正確日期；區間查詢不含下月',
    created.length === 5 && allOnRightDay && febCount === 4,
    `created=${created.length} rightDay=${allOnRightDay} feb=${febCount}`,
  );

  // 清理
  for (const c of created) await api(`/exams/${c.id}`, { method: 'DELETE' }, token);
}

/* ───────────── A10 備份心跳 ───────────── */
{
  const run = await api('/backup/run', { method: 'POST' }, token);
  const fresh = await api('/backup/status', {}, token);
  const freshOk = run.status === 200 && fresh.body.stale === false;

  // 把心跳改成 3 天前，模擬「48 小時沒備份」
  const sql = "UPDATE meta SET value = datetime('now','-72 hours') WHERE key = 'last_backup_at';";
  const sqlPath = join(tmpdir(), `noteapp-a10-${Date.now()}.sql`);
  writeFileSync(sqlPath, sql, 'utf8');
  execFileSync(
    process.execPath,
    [
      join(serverRoot, 'node_modules', 'wrangler', 'bin', 'wrangler.js'),
      'd1',
      'execute',
      'noteapp-dev',
      '--local',
      '--file',
      sqlPath,
    ],
    { cwd: serverRoot, stdio: 'ignore' },
  );

  const stale = await api('/backup/status', {}, token);
  const staleOk = stale.body.stale === true && stale.body.hoursSince > 48;

  await api('/backup/run', { method: 'POST' }, token);
  const recovered = await api('/backup/status', {}, token);

  check(
    'A10',
    '手動備份後心跳更新；超過 48h 轉紅；再備份恢復',
    freshOk && staleOk && recovered.body.stale === false,
    `fresh=${fresh.body.stale} stale=${stale.body.stale}(${stale.body.hoursSince}h) recovered=${recovered.body.stale}`,
  );
}

/* ───────────── A7 斷網不白打（CDP） ───────────── */
{
  const userDir = mkdtempSync(join(tmpdir(), 'noteapp-a7-'));
  const chrome = spawn(
    CHROME,
    [
      '--headless=new',
      `--remote-debugging-port=${PORT}`,
      `--user-data-dir=${userDir}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-gpu',
      '--window-size=1200,800',
      'about:blank',
    ],
    { stdio: 'ignore' },
  );

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  let endpoint = null;
  for (let i = 0; i < 80; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${PORT}/json/version`);
      if (r.ok) {
        endpoint = await r.json();
        break;
      }
    } catch {
      /* retry */
    }
    await sleep(250);
  }
  if (!endpoint) throw new Error('chrome did not start');

  const tab = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json();
  const ws = new WebSocket(tab.webSocketDebuggerUrl);
  let nextId = 0;
  const pending = new Map();
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) {
      pending.get(m.id)(m);
      pending.delete(m.id);
    }
  });
  const send = (method, params = {}) =>
    new Promise((res) => {
      const id = ++nextId;
      pending.set(id, res);
      ws.send(JSON.stringify({ id, method, params }));
    });
  await new Promise((r) => ws.addEventListener('open', r, { once: true }));
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Network.enable');

  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    return r.result?.result?.value;
  };

  await send('Page.navigate', { url: `${APP}#/login` });
  await sleep(1500);
  await evaluate(
    `localStorage.setItem('noteapp.token', ${JSON.stringify(token)}); localStorage.setItem('noteapp.user','Spencer');`,
  );
  await send('Page.navigate', { url: `${APP}#/notes` });
  await sleep(400);
  await send('Page.reload', { ignoreCache: true });
  await sleep(2500);

  const noteId = await evaluate(`
    (() => {
      const item = document.querySelector('.note-item');
      if (!item) return null;
      item.click();
      return item.getAttribute('data-note-id');
    })()
  `);
  await sleep(1200);

  const editorReady = await evaluate(`Boolean(document.querySelector('.editor-content'))`);
  console.log(`  [debug] url=${await evaluate('location.href')} noteId=${noteId} editorReady=${editorReady}`);
  if (!editorReady) {
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(outDir, 'ui-debug-a7.png'), Buffer.from(shot.result.data, 'base64'));
    console.log('  [debug] screenshot saved: ui-debug-a7.png');
  }

  // 斷網
  await send('Network.emulateNetworkConditions', {
    offline: true,
    latency: 0,
    downloadThroughput: 0,
    uploadThroughput: 0,
  });
  await sleep(300);

  const marker = `\n[離線測試 ${Date.now()}]`;
  await evaluate(`document.querySelector('.editor-content').focus(); 'focused'`);
  await send('Input.insertText', { text: marker });
  await sleep(3000);

  const bannerVisible = await evaluate(`Boolean(document.querySelector('.offline-banner'))`);
  const draftSaved = await evaluate(
    `Boolean(localStorage.getItem('noteapp.draft:' + ${JSON.stringify(noteId)}))`,
  );

  // 恢復連線
  await send('Network.emulateNetworkConditions', {
    offline: false,
    latency: 0,
    downloadThroughput: -1,
    uploadThroughput: -1,
  });
  await sleep(500);
  await evaluate(`document.querySelector('.editor-content').focus(); 'focused'`);
  await send('Input.insertText', { text: ' ' });
  await sleep(3500);

  const persisted = await api(`/notes/${noteId}`, {}, token);
  const savedToServer =
    typeof persisted.body.content === 'string' && persisted.body.content.includes('離線測試');

  check(
    'A7',
    '斷網有提示、內容存 localStorage、恢復後成功儲存',
    bannerVisible === true && draftSaved === true && savedToServer === true,
    `banner=${bannerVisible} draft=${draftSaved} server=${savedToServer}`,
  );

  ws.close();
  chrome.kill();
}

const outFile = join(outDir, 'acceptance-auto.json');
writeFileSync(outFile, JSON.stringify(results, null, 2), 'utf8');
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length === 0 ? 0 : 1);
