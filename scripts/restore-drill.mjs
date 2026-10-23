/**
 * 還原演練（P4-5）：匯出 → 清空 → 還原 → 逐筆比對。
 *
 *   node scripts/restore-drill.mjs
 *
 * 會直接對本機 D1 執行 DELETE（模擬「測試庫被清空」），
 * 再把剛才的匯出檔匯入，最後比對筆數與內容雜湊。
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const serverRoot = join(root, 'apps', 'server');
const API = process.env.API_URL ?? 'http://127.0.0.1:8787';

const devVars = readFileSync(join(serverRoot, '.dev.vars'), 'utf8');
const vars = Object.fromEntries(
  devVars
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'))
    .map((l) => {
      const i = l.indexOf('=');
      return [l.slice(0, i), l.slice(i + 1)];
    }),
);

async function login() {
  const res = await fetch(`${API}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: vars.SEED_USERNAME, password: vars.SEED_PASSWORD }),
  });
  if (!res.ok) throw new Error(`login failed: ${res.status}`);
  return (await res.json()).token;
}

function signature(payload) {
  const normalize = (items) =>
    [...items]
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((x) => ({
        id: x.id,
        title: x.title,
        content: x.content ?? '',
        dueAt: x.dueAt ?? null,
        kind: x.kind ?? null,
        note: x.note ?? null,
        version: x.version,
        createdAt: x.createdAt,
        updatedAt: x.updatedAt,
        deletedAt: x.deletedAt ?? null,
      }));
  const canonical = JSON.stringify({ notes: normalize(payload.notes), exams: normalize(payload.exams) });
  return createHash('sha256').update(canonical).digest('hex');
}

const token = await login();
const auth = { Authorization: `Bearer ${token}` };

const before = await (await fetch(`${API}/backup/export`, { headers: auth })).json();
const sigBefore = signature(before);
console.log(`before: notes=${before.notes.length} exams=${before.exams.length} sig=${sigBefore.slice(0, 16)}`);

const exportPath = join(tmpdir(), `noteapp-drill-${Date.now()}.json`);
writeFileSync(exportPath, JSON.stringify(before, null, 2), 'utf8');

/* 清空（模擬測試庫） */
const sqlPath = join(tmpdir(), 'noteapp-drill-wipe.sql');
writeFileSync(sqlPath, 'DELETE FROM notes;\nDELETE FROM exams;\n', 'utf8');
execFileSync(
  process.execPath,
  [join(serverRoot, 'node_modules', 'wrangler', 'bin', 'wrangler.js'), 'd1', 'execute', 'noteapp-dev', '--local', '--file', sqlPath],
  { cwd: serverRoot, stdio: 'inherit' },
);

const empty = await (await fetch(`${API}/backup/export`, { headers: auth })).json();
console.log(`after wipe: notes=${empty.notes.length} exams=${empty.exams.length}`);

/* 還原 */
const importRes = await fetch(`${API}/backup/import`, {
  method: 'POST',
  headers: { ...auth, 'Content-Type': 'application/json' },
  body: JSON.stringify(before),
});
const importBody = await importRes.json();
console.log(`import: ${importRes.status} ${JSON.stringify(importBody)}`);

const after = await (await fetch(`${API}/backup/export`, { headers: auth })).json();
const sigAfter = signature(after);
console.log(`after restore: notes=${after.notes.length} exams=${after.exams.length} sig=${sigAfter.slice(0, 16)}`);

const okCounts = after.notes.length === before.notes.length && after.exams.length === before.exams.length;
const okSig = sigAfter === sigBefore;
const emptyOk = empty.notes.length === 0 && empty.exams.length === 0;

const report = `# 還原演練紀錄（P4-5）

日期：${new Date().toISOString()}
環境：本機 \`wrangler dev\` + 本機 D1（\`noteapp-dev\`）

## 步驟與結果

| 步驟 | 結果 |
|---|---|
| 1. 匯出（\`GET /backup/export\`） | notes = **${before.notes.length}**、exams = **${before.exams.length}** |
| 2. 清空資料庫（\`DELETE FROM notes; DELETE FROM exams;\`） | notes = ${empty.notes.length}、exams = ${empty.exams.length} ${emptyOk ? '✅' : '❌'} |
| 3. 還原（\`POST /backup/import\`） | HTTP ${importRes.status}，回報 notes = ${importBody.notes ?? '?'}、exams = ${importBody.exams ?? '?'} |
| 4. 再匯出並比對 | notes = ${after.notes.length}、exams = ${after.exams.length} ${okCounts ? '✅ 筆數一致' : '❌ 筆數不符'} |

## 內容一致性

對「排序後的完整欄位（id/title/content/dueAt/kind/note/version/createdAt/updatedAt/deletedAt）」取 SHA-256：

- 匯出前：\`${sigBefore}\`
- 還原後：\`${sigAfter}\`
- 結果：${okSig ? '**完全一致** ✅' : '**不一致** ❌'}

## 結論

${okCounts && okSig && emptyOk ? '匯出 → 清空 → 還原後，筆數與每一筆內容（含軟刪除狀態與版本號）皆 100% 一致。A4 通過。' : '演練未通過，需檢查備份/還原邏輯。'}

## 重跑方式

\`\`\`powershell
node scripts/restore-drill.mjs
\`\`\`

> 注意：此腳本會清空本機資料庫，只在測試環境執行。
`;

writeFileSync(join(root, 'docs', 'restore-drill.md'), report, 'utf8');
console.log('wrote docs/restore-drill.md');

if (!(okCounts && okSig && emptyOk)) {
  console.error('DRILL FAILED');
  process.exit(1);
}
console.log('DRILL PASSED');
