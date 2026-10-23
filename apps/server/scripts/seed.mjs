#!/usr/bin/env node
/**
 * 建立／覆寫單一帳號。
 *
 *   node ./scripts/seed.mjs --local
 *   node ./scripts/seed.mjs --remote
 *
 * 帳密來源（優先序）：
 *   1. 環境變數 SEED_USERNAME / SEED_PASSWORD / AUTH_SALT
 *   2. apps/server/.dev.vars
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pbkdf2Sync } from 'node:crypto';

const here = dirname(fileURLToPath(import.meta.url));
const serverRoot = resolve(here, '..');
const devVarsPath = resolve(serverRoot, '.dev.vars');

function loadDevVars() {
  if (!existsSync(devVarsPath)) return {};
  const out = {};
  for (const line of readFileSync(devVarsPath, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq < 0) continue;
    out[trimmed.slice(0, eq).trim()] = trimmed.slice(eq + 1).trim();
  }
  return out;
}

const devVars = loadDevVars();
const username = process.env.SEED_USERNAME ?? devVars.SEED_USERNAME ?? 'Spencer';
const password = process.env.SEED_PASSWORD ?? devVars.SEED_PASSWORD;
const saltHex = process.env.AUTH_SALT ?? devVars.AUTH_SALT;
const iterations = Number.parseInt(process.env.PBKDF2_ITERATIONS ?? '100000', 10);

if (!password) {
  console.error('缺少 SEED_PASSWORD（環境變數或 .dev.vars）');
  process.exit(1);
}
if (!saltHex || !/^[0-9a-f]+$/i.test(saltHex) || saltHex.length % 2 !== 0) {
  console.error('缺少或格式錯誤的 AUTH_SALT（需為偶數長度 hex）');
  process.exit(1);
}

const hashHex = pbkdf2Sync(password, Buffer.from(saltHex, 'hex'), iterations, 32, 'sha256').toString('hex');
const passwordHash = `pbkdf2$${iterations}$${saltHex}$${hashHex}`;

const remote = process.argv.includes('--remote');
const dbName = remote ? 'noteapp-prod' : 'noteapp-dev';
const now = new Date().toISOString();

const sql = `INSERT INTO users (id, username, password_hash, created_at) VALUES ('u_${username.toLowerCase()}', '${username.replace(/'/g, "''")}', '${passwordHash}', '${now}') ON CONFLICT(username) DO UPDATE SET password_hash = excluded.password_hash;`;

// 用暫存 .sql 檔而不是 --command：避免換行／引號在 cmd.exe 被拆開
const tmpSql = join(tmpdir(), `noteapp-seed-${Date.now()}.sql`);
writeFileSync(tmpSql, sql + '\n', 'utf8');

const wranglerBin = resolve(serverRoot, 'node_modules', 'wrangler', 'bin', 'wrangler.js');
if (!existsSync(wranglerBin)) {
  console.error('找不到 wrangler，請先在 apps/server 執行 pnpm install');
  process.exit(1);
}

const args = [
  wranglerBin,
  'd1',
  'execute',
  dbName,
  remote ? '--remote' : '--local',
  ...(remote ? ['--env', 'production'] : []),
  '--file',
  tmpSql,
];
console.log(`[seed] ${remote ? 'REMOTE' : 'LOCAL'} ${dbName} user=${username} iterations=${iterations}`);

try {
  execFileSync(process.execPath, args, { cwd: serverRoot, stdio: 'inherit' });
  console.log('[seed] 完成');
} catch (error) {
  console.error('[seed] 失敗：', error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  rmSync(tmpSql, { force: true });
}
