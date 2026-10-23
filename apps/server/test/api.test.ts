import { env, SELF } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { tokenKey } from '../src/lib/auth.js';
import { TEST_PASSWORD, TEST_USERNAME } from './setup.js';

const BASE = 'http://example.com';

interface ApiResult {
  status: number;
  json: any;
  res: Response;
}

async function api(path: string, init: RequestInit = {}, token?: string): Promise<ApiResult> {
  const headers = new Headers(init.headers);
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (init.body !== undefined && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const res = await SELF.fetch(`${BASE}${path}`, { ...init, headers });
  const text = await res.text();
  let json: any = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  return { status: res.status, json, res };
}

function jsonBody(value: unknown): RequestInit {
  return { method: 'POST', body: JSON.stringify(value) };
}

async function login(): Promise<string> {
  const r = await api('/auth/login', jsonBody({ username: TEST_USERNAME, password: TEST_PASSWORD }));
  expect(r.status).toBe(200);
  return r.json.token as string;
}

let token = '';

beforeEach(async () => {
  token = await login();
});

/* ─────────────────────────────── 健康檢查 ─────────────────────────────── */

describe('GET /health', () => {
  it('回傳 200 且 db ok', async () => {
    const r = await api('/health');
    expect(r.status).toBe(200);
    expect(r.json.ok).toBe(true);
    expect(r.json.db).toBe('ok');
  });
});

/* ─────────────────────────────── 認證 ─────────────────────────────── */

describe('認證', () => {
  it('錯誤密碼 → 401', async () => {
    const r = await api('/auth/login', jsonBody({ username: TEST_USERNAME, password: 'nope' }));
    expect(r.status).toBe(401);
    expect(r.json.error.code).toBe('UNAUTHORIZED');
  });

  it('不存在的帳號 → 401', async () => {
    const r = await api('/auth/login', jsonBody({ username: 'ghost', password: 'x' }));
    expect(r.status).toBe(401);
  });

  it('缺少欄位 → 400 VALIDATION_ERROR', async () => {
    const r = await api('/auth/login', jsonBody({ username: TEST_USERNAME }));
    expect(r.status).toBe(400);
    expect(r.json.error.code).toBe('VALIDATION_ERROR');
  });

  it('登入成功 → token 與 expiresAt', async () => {
    const r = await api('/auth/login', jsonBody({ username: TEST_USERNAME, password: TEST_PASSWORD }));
    expect(r.status).toBe(200);
    expect(typeof r.json.token).toBe('string');
    expect(r.json.token.length).toBe(64);
    expect(new Date(r.json.expiresAt).getTime()).toBeGreaterThan(Date.now());
    expect(r.json.user.username).toBe(TEST_USERNAME);
  });

  it('無 token → 401', async () => {
    const r = await api('/notes');
    expect(r.status).toBe(401);
    expect(r.json.error.code).toBe('UNAUTHORIZED');
  });

  it('過期／撤銷 token → 401', async () => {
    const temp = await login();
    await env.KV.delete(await tokenKey(temp));
    const r = await api('/notes', {}, temp);
    expect(r.status).toBe(401);
  });

  it('格式錯誤的 Authorization → 401', async () => {
    const r = await api('/notes', { headers: { Authorization: 'Token abc' } });
    expect(r.status).toBe(401);
  });

  it('連續 6 次錯誤登入 → 第 6 次 429', async () => {
    const ip = '203.0.113.77';
    const headers = { 'CF-Connecting-IP': ip };
    let last = 0;
    for (let i = 0; i < 6; i++) {
      const r = await api('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username: TEST_USERNAME, password: `wrong-${i}` }),
        headers,
      });
      last = r.status;
      if (i < 5) expect(r.status).toBe(401);
    }
    expect(last).toBe(429);
  });

  it('登出後 token 立即失效', async () => {
    const t = await login();
    const out = await api('/auth/logout', { method: 'POST' }, t);
    expect(out.status).toBe(200);
    const r = await api('/notes', {}, t);
    expect(r.status).toBe(401);
  });
});

/* ─────────────────────────────── 筆記 ─────────────────────────────── */

describe('筆記端點', () => {
  it('POST /notes → 201 並回傳 version 1', async () => {
    const r = await api('/notes', jsonBody({ title: '生物', content: '細胞' }), token);
    expect(r.status).toBe(201);
    expect(r.json.version).toBe(1);
    expect(r.json.title).toBe('生物');
    expect(r.json.id).toBeTruthy();
  });

  it('POST /notes 空 body → 201 使用預設值', async () => {
    const r = await api('/notes', jsonBody({}), token);
    expect(r.status).toBe(201);
    expect(r.json.title).toBe('');
  });

  it('POST /notes 標題過長 → 400', async () => {
    const r = await api('/notes', jsonBody({ title: 'x'.repeat(201) }), token);
    expect(r.status).toBe(400);
    expect(r.json.error.code).toBe('VALIDATION_ERROR');
  });

  it('GET /notes/:id → 200', async () => {
    const created = await api('/notes', jsonBody({ title: 'A', content: 'B' }), token);
    const r = await api(`/notes/${created.json.id}`, {}, token);
    expect(r.status).toBe(200);
    expect(r.json.id).toBe(created.json.id);
  });

  it('GET /notes/:id 不存在 → 404', async () => {
    const r = await api('/notes/does-not-exist', {}, token);
    expect(r.status).toBe(404);
    expect(r.json.error.code).toBe('NOT_FOUND');
  });

  it('PATCH → 200 且 version + 1', async () => {
    const created = await api('/notes', jsonBody({ title: 'A', content: 'B' }), token);
    const r = await api(
      `/notes/${created.json.id}`,
      { method: 'PATCH', body: JSON.stringify({ content: 'C', version: 1 }) },
      token,
    );
    expect(r.status).toBe(200);
    expect(r.json.version).toBe(2);
    expect(r.json.content).toBe('C');
  });

  it('PATCH 版本不符 → 409 CONFLICT 並附 serverVersion/serverNote', async () => {
    const created = await api('/notes', jsonBody({ title: 'A', content: 'B' }), token);
    await api(
      `/notes/${created.json.id}`,
      { method: 'PATCH', body: JSON.stringify({ content: 'C', version: 1 }) },
      token,
    );
    const r = await api(
      `/notes/${created.json.id}`,
      { method: 'PATCH', body: JSON.stringify({ content: 'D', version: 1 }) },
      token,
    );
    expect(r.status).toBe(409);
    expect(r.json.error.code).toBe('CONFLICT');
    expect(r.json.error.details.serverVersion).toBe(2);
    expect(r.json.error.details.serverNote.content).toBe('C');
  });

  it('PATCH 缺少 version → 400', async () => {
    const created = await api('/notes', jsonBody({ title: 'A' }), token);
    const r = await api(
      `/notes/${created.json.id}`,
      { method: 'PATCH', body: JSON.stringify({ content: 'X' }) },
      token,
    );
    expect(r.status).toBe(400);
  });

  it('GET /notes 清單 → 200', async () => {
    const r = await api('/notes', {}, token);
    expect(r.status).toBe(200);
    expect(Array.isArray(r.json.items)).toBe(true);
  });

  it('GET /notes?q= 搜尋命中', async () => {
    await api('/notes', jsonBody({ title: '唯一關鍵字ZZZ', content: '' }), token);
    const r = await api('/notes?q=ZZZ', {}, token);
    expect(r.status).toBe(200);
    expect(r.json.items.length).toBeGreaterThanOrEqual(1);
  });

  it('搜尋含 % 與 _ 時不當成萬用字元', async () => {
    await api('/notes', jsonBody({ title: '進度 100%', content: '' }), token);
    const hit = await api('/notes?q=100%25', {}, token);
    expect(hit.json.items.length).toBeGreaterThanOrEqual(1);
    const miss = await api('/notes?q=100%25zzz', {}, token);
    expect(miss.json.items.length).toBe(0);
  });

  it('cursor 分頁可續接', async () => {
    await api('/notes', jsonBody({ title: 'P1' }), token);
    await api('/notes', jsonBody({ title: 'P2' }), token);
    const first = await api('/notes?limit=1', {}, token);
    expect(first.json.items.length).toBe(1);
    expect(first.json.nextCursor).toBeTruthy();
    const second = await api(`/notes?limit=1&cursor=${encodeURIComponent(first.json.nextCursor)}`, {}, token);
    expect(second.json.items.length).toBe(1);
    expect(second.json.items[0].id).not.toBe(first.json.items[0].id);
  });

  it('DELETE 軟刪除後 GET → 404', async () => {
    const created = await api('/notes', jsonBody({ title: 'DEL' }), token);
    const del = await api(`/notes/${created.json.id}`, { method: 'DELETE' }, token);
    expect(del.status).toBe(200);
    const r = await api(`/notes/${created.json.id}`, {}, token);
    expect(r.status).toBe(404);
  });

  it('DELETE 不存在 → 404', async () => {
    const r = await api('/notes/nope', { method: 'DELETE' }, token);
    expect(r.status).toBe(404);
  });
});

/* ─────────────────────────────── 測驗 ─────────────────────────────── */

describe('測驗端點', () => {
  it('POST /exams → 201，dueAt 轉為 UTC', async () => {
    const r = await api(
      '/exams',
      jsonBody({ title: '數學', dueAt: '2026-11-05T09:00:00+08:00', kind: 'exam', note: '' }),
      token,
    );
    expect(r.status).toBe(201);
    expect(r.json.dueAt).toBe('2026-11-05T01:00:00.000Z');
    expect(r.json.version).toBe(1);
  });

  it('POST /exams 缺少標題 → 400', async () => {
    const r = await api('/exams', jsonBody({ dueAt: '2026-11-05T09:00:00Z' }), token);
    expect(r.status).toBe(400);
  });

  it('POST /exams 日期格式錯誤 → 400', async () => {
    const r = await api('/exams', jsonBody({ title: 'X', dueAt: 'not-a-date' }), token);
    expect(r.status).toBe(400);
  });

  it('GET /exams?from=&to= 只回區間內', async () => {
    await api('/exams', jsonBody({ title: '區間內', dueAt: '2028-05-15T00:00:00Z' }), token);
    await api('/exams', jsonBody({ title: '區間外', dueAt: '2028-09-15T00:00:00Z' }), token);
    const r = await api('/exams?from=2028-05-01T00:00:00Z&to=2028-05-31T23:59:59Z', {}, token);
    expect(r.status).toBe(200);
    expect(r.json.items.length).toBe(1);
    expect(r.json.items[0].title).toBe('區間內');
  });

  it('GET /exams 無區間 → 200', async () => {
    const r = await api('/exams', {}, token);
    expect(r.status).toBe(200);
    expect(Array.isArray(r.json.items)).toBe(true);
  });

  it('PATCH → 200 且 version + 1', async () => {
    const created = await api('/exams', jsonBody({ title: 'A', dueAt: '2026-12-01T00:00:00Z' }), token);
    const r = await api(
      `/exams/${created.json.id}`,
      { method: 'PATCH', body: JSON.stringify({ title: 'B', version: 1 }) },
      token,
    );
    expect(r.status).toBe(200);
    expect(r.json.title).toBe('B');
    expect(r.json.version).toBe(2);
  });

  it('PATCH 版本不符 → 409 CONFLICT', async () => {
    const created = await api('/exams', jsonBody({ title: 'A', dueAt: '2026-12-01T00:00:00Z' }), token);
    await api(
      `/exams/${created.json.id}`,
      { method: 'PATCH', body: JSON.stringify({ title: 'B', version: 1 }) },
      token,
    );
    const r = await api(
      `/exams/${created.json.id}`,
      { method: 'PATCH', body: JSON.stringify({ title: 'C', version: 1 }) },
      token,
    );
    expect(r.status).toBe(409);
    expect(r.json.error.details.serverVersion).toBe(2);
  });

  it('DELETE → 200 後 GET 404', async () => {
    const created = await api('/exams', jsonBody({ title: 'D', dueAt: '2026-12-02T00:00:00Z' }), token);
    const del = await api(`/exams/${created.json.id}`, { method: 'DELETE' }, token);
    expect(del.status).toBe(200);
    const r = await api(`/exams/${created.json.id}`, {}, token);
    expect(r.status).toBe(404);
  });

  it('GET /exams/:id 不存在 → 404', async () => {
    const r = await api('/exams/nope', {}, token);
    expect(r.status).toBe(404);
  });
});

/* ─────────────────────────────── 備份 ─────────────────────────────── */

describe('備份端點', () => {
  it('GET /backup/export → 200 且格式正確', async () => {
    await api('/notes', jsonBody({ title: '備份用' }), token);
    const r = await api('/backup/export', {}, token);
    expect(r.status).toBe(200);
    expect(r.json.format).toBe('noteapp-backup');
    expect(r.json.formatVersion).toBe(1);
    expect(Array.isArray(r.json.notes)).toBe(true);
    expect(Array.isArray(r.json.exams)).toBe(true);
  });

  it('GET /backup/export 無 token → 401', async () => {
    const r = await api('/backup/export');
    expect(r.status).toBe(401);
  });

  it('POST /backup/run → 200 並更新 last_backup_at', async () => {
    const run = await api('/backup/run', { method: 'POST' }, token);
    expect(run.status).toBe(200);
    expect(run.json.key.startsWith('backups/')).toBe(true);

    const status = await api('/backup/status', {}, token);
    expect(status.status).toBe(200);
    expect(status.json.lastBackupAt).toBeTruthy();
    expect(status.json.stale).toBe(false);
    expect(status.json.hoursSince).toBeLessThan(1);
  });

  it('連續備份 16 次只保留 14 份', async () => {
    for (let i = 0; i < 16; i++) {
      const r = await api('/backup/run', { method: 'POST' }, token);
      expect(r.status).toBe(200);
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    const row = await env.DB.prepare('SELECT COUNT(*) AS n FROM backups').first<{ n: number }>();
    expect(row?.n).toBe(14);
  });

  it('POST /backup/import 還原後筆數一致', async () => {
    await api('/notes', jsonBody({ title: '還原測試' }), token);
    const exported = await api('/backup/export', {}, token);
    const count = exported.json.notes.length;

    const restored = await api('/backup/import', { method: 'POST', body: JSON.stringify(exported.json) }, token);
    expect(restored.status).toBe(200);
    expect(restored.json.notes).toBe(count);

    const after = await api('/backup/export', {}, token);
    expect(after.json.notes.length).toBe(count);
  });
});

/* ─────────────────────────────── CORS ─────────────────────────────── */

describe('CORS', () => {
  it('允許清單內的 Origin 會回 Access-Control-Allow-Origin', async () => {
    const r = await api('/health', { headers: { Origin: 'http://localhost:5173' } });
    expect(r.res.status === 200 || r.res.status === 204).toBe(true);
    expect(r.res.headers.get('Access-Control-Allow-Origin')).toBe('http://localhost:5173');
  });

  it('清單外的 Origin 不回 Allow-Origin', async () => {
    const r = await api('/health', { headers: { Origin: 'https://evil.example' } });
    expect(r.res.headers.get('Access-Control-Allow-Origin')).toBeNull();
  });

  it('OPTIONS 預檢 → 204', async () => {
    const r = await api('/notes', {
      method: 'OPTIONS',
      headers: { Origin: 'http://tauri.localhost', 'Access-Control-Request-Method': 'GET' },
    });
    expect(r.status).toBe(204);
    expect(r.res.headers.get('Access-Control-Allow-Methods')).toContain('PATCH');
  });
});

/* ─────────────────────────────── 404 ─────────────────────────────── */

describe('未知端點', () => {
  it('GET /nope → 404 且格式一致', async () => {
    const r = await api('/nope');
    expect(r.status).toBe(404);
    expect(r.json.error.code).toBe('NOT_FOUND');
  });
});
