/**
 * P4-9 / A5：兩端交錯一致性測試（10 組）
 *
 *   node scripts/consistency-check.mjs
 *   node scripts/consistency-check.mjs --base https://noteapp.labelbuddy-ai.workers.dev
 *
 * 用兩個獨立 token 模擬「電腦端」與「手機端」。
 * 判準：0 次靜默覆蓋；每次衝突都必須回 409 並帶 serverVersion。
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const outDir = join(root, 'docs', 'evidence');
mkdirSync(outDir, { recursive: true });

const baseArgIndex = process.argv.indexOf('--base');
const BASE = baseArgIndex >= 0 ? process.argv[baseArgIndex + 1] : 'http://127.0.0.1:8787';
const serverRoot = join(root, 'apps', 'server');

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

async function request(path, init = {}, token) {
  const headers = new Headers(init.headers);
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (init.body !== undefined) headers.set('Content-Type', 'application/json');
  const res = await fetch(`${BASE}${path}`, { ...init, headers });
  const text = await res.text();
  let body = null;
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = text;
    }
  }
  return { status: res.status, body };
}

async function login() {
  const r = await request('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username: vars.SEED_USERNAME, password: vars.SEED_PASSWORD }),
  });
  if (r.status !== 200) throw new Error(`login failed: ${r.status}`);
  return r.body.token;
}

const A = await login(); // 電腦端
const B = await login(); // 手機端

const results = [];
function record(id, name, ok, detail) {
  results.push({ id, name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  [${id}] ${name} — ${detail}`);
}

const newNote = async (title, content = '') => {
  const r = await request('/notes', { method: 'POST', body: JSON.stringify({ title, content }) }, A);
  return r.body;
};
const patchNote = (id, body, token) => request(`/notes/${id}`, { method: 'PATCH', body: JSON.stringify(body) }, token);
const delNote = (id, token) => request(`/notes/${id}`, { method: 'DELETE' }, token);
const getNote = (id, token) => request(`/notes/${id}`, {}, token);

const newExam = async (title, dueAt) => {
  const r = await request('/exams', { method: 'POST', body: JSON.stringify({ title, dueAt, kind: 'exam', note: '' }) }, A);
  return r.body;
};
const patchExam = (id, body, token) => request(`/exams/${id}`, { method: 'PATCH', body: JSON.stringify(body) }, token);
const delExam = (id, token) => request(`/exams/${id}`, { method: 'DELETE' }, token);

/* ── 1. 同時編輯（先後）：後寫者必須收到 409，且看得到伺服器版本 ── */
{
  const note = await newNote('C1 同時編輯', 'v1');
  const a = await patchNote(note.id, { content: 'A 的內容', version: 1 }, A);
  const b = await patchNote(note.id, { content: 'B 的內容', version: 1 }, B);
  const server = await getNote(note.id, A);
  const ok =
    a.status === 200 &&
    b.status === 409 &&
    b.body?.error?.code === 'CONFLICT' &&
    b.body?.error?.details?.serverVersion === 2 &&
    b.body?.error?.details?.serverNote?.content === 'A 的內容' &&
    server.body.content === 'A 的內容';
  record('C1', '同時編輯（先後）→ 後寫者 409，無靜默覆蓋', ok, `A=${a.status} B=${b.status} serverVersion=${b.body?.error?.details?.serverVersion}`);
  await delNote(note.id, A);
}

/* ── 2. 真正並發：兩個請求同時送同一版本，只能有一個成功 ── */
{
  const note = await newNote('C2 並發', 'v1');
  const [r1, r2] = await Promise.all([
    patchNote(note.id, { content: '並發 A', version: 1 }, A),
    patchNote(note.id, { content: '並發 B', version: 1 }, B),
  ]);
  const statuses = [r1.status, r2.status].sort((x, y) => x - y);
  const server = await getNote(note.id, A);
  const ok = statuses[0] === 200 && statuses[1] === 409 && server.body.version === 2;
  record('C2', '同時送出同一版本 → 恰好一個 200、一個 409', ok, `statuses=${statuses.join('/')} version=${server.body.version}`);
  await delNote(note.id, A);
}

/* ── 3. 一端改、另一端刪 ── */
{
  const note = await newNote('C3 改後刪', 'v1');
  const a = await patchNote(note.id, { content: 'A 改', version: 1 }, A);
  const bDel = await delNote(note.id, B);
  const aAgain = await patchNote(note.id, { content: 'A 再改', version: 2 }, A);
  const ok = a.status === 200 && bDel.status === 200 && aAgain.status === 404;
  record('C3', '一端改、另一端刪 → 後續寫入 404', ok, `A=${a.status} Bdel=${bDel.status} A再改=${aAgain.status}`);
}

/* ── 4. 一端刪、另一端改 ── */
{
  const note = await newNote('C4 刪後改', 'v1');
  const bDel = await delNote(note.id, B);
  const a = await patchNote(note.id, { content: 'A 改', version: 1 }, A);
  const ok = bDel.status === 200 && a.status === 404;
  record('C4', '一端刪、另一端改 → 寫入 404', ok, `Bdel=${bDel.status} A=${a.status}`);
}

/* ── 5. 軟刪除後跨端不可見 ── */
{
  const note = await newNote('C5 刪除可見性', 'x');
  const beforeList = await request('/notes?q=C5', {}, B);
  const del = await delNote(note.id, A);
  const afterList = await request('/notes?q=C5', {}, B);
  const before = beforeList.body.items.some((n) => n.id === note.id);
  const after = afterList.body.items.some((n) => n.id === note.id);
  const ok = before === true && del.status === 200 && after === false;
  record('C5', 'A 刪除後 B 的清單看不到（軟刪除）', ok, `before=${before} after=${after}`);
}

/* ── 6. 寫後跨端立即可見 ── */
{
  const marker = `C6-${Date.now()}`;
  const note = await newNote(`C6 可見性 ${marker}`, '內容');
  const list = await request(`/notes?q=${encodeURIComponent(marker)}`, {}, B);
  const seen = list.body.items.some((n) => n.id === note.id);
  record('C6', 'A 新增後 B 立刻查得到（無手動同步）', seen === true, `seen=${seen}`);
  await delNote(note.id, A);
}

/* ── 7. 測驗同時編輯 → 409 帶 serverExam ── */
{
  const exam = await newExam('C7 測驗衝突', '2031-03-01T09:00:00+08:00');
  const a = await patchExam(exam.id, { title: 'A 改', version: 1 }, A);
  const b = await patchExam(exam.id, { title: 'B 改', version: 1 }, B);
  const ok =
    a.status === 200 &&
    b.status === 409 &&
    b.body?.error?.details?.serverVersion === 2 &&
    b.body?.error?.details?.serverExam?.title === 'A 改';
  record('C7', '測驗同時編輯 → 409 並附 serverExam', ok, `A=${a.status} B=${b.status} serverVersion=${b.body?.error?.details?.serverVersion}`);
  await delExam(exam.id, A);
}

/* ── 8. 測驗：一端改、另一端刪 ── */
{
  const exam = await newExam('C8 測驗改刪', '2031-04-01T09:00:00+08:00');
  const a = await patchExam(exam.id, { title: 'A 改', version: 1 }, A);
  const bDel = await delExam(exam.id, B);
  const aAgain = await patchExam(exam.id, { title: 'A 再改', version: 2 }, A);
  const ok = a.status === 200 && bDel.status === 200 && aAgain.status === 404;
  record('C8', '測驗一端改、另一端刪 → 後續 404', ok, `A=${a.status} Bdel=${bDel.status} A再改=${aAgain.status}`);
}

/* ── 9. 過期版本重試（模擬斷網後帶著舊草稿回來） ── */
{
  const note = await newNote('C9 離線草稿', '原始');
  const snapshot = await getNote(note.id, B); // B 帶著 v1 離線
  const a = await patchNote(note.id, { content: 'A 在線上改了', version: 1 }, A);
  const bRetry = await patchNote(note.id, { content: 'B 的離線草稿', version: snapshot.body.version }, B);
  const server = await getNote(note.id, A);
  const ok =
    a.status === 200 &&
    bRetry.status === 409 &&
    bRetry.body?.error?.details?.serverNote?.content === 'A 在線上改了' &&
    server.body.content === 'A 在線上改了';
  record('C9', '離線草稿帶舊版本重試 → 409 且不覆蓋線上內容', ok, `A=${a.status} Bretry=${bRetry.status} server="${server.body.content}"`);
  await delNote(note.id, A);
}

/* ── 10. 連續交錯 5 次：版本嚴格遞增，每次成功 +1，無跳號 ── */
{
  const note = await newNote('C10 連續交錯', 'v1');
  let version = 1;
  const statuses = [];
  for (let i = 0; i < 5; i++) {
    const token = i % 2 === 0 ? A : B;
    const r = await patchNote(note.id, { content: `第 ${i + 1} 次寫入`, version }, token);
    statuses.push(r.status);
    if (r.status === 200) version = r.body.version;
  }
  const server = await getNote(note.id, A);
  const allOk = statuses.every((s) => s === 200);
  const ok = allOk && server.body.version === 6 && server.body.content === '第 5 次寫入';
  record('C10', '兩端連續交錯 5 次 → 版本 1→6，內容為最後寫入', ok, `statuses=${statuses.join('/')} version=${server.body.version}`);
  await delNote(note.id, A);
}

const passed = results.filter((r) => r.ok).length;
const summary = { base: BASE, at: new Date().toISOString(), total: results.length, passed, results };
writeFileSync(join(outDir, 'consistency-10.json'), JSON.stringify(summary, null, 2), 'utf8');

console.log(`\n${passed}/${results.length} passed`);
if (passed !== results.length) process.exit(1);
