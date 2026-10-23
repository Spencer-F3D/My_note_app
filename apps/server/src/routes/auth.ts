import { Hono } from 'hono';
import { AppError, loginSchema } from '@note/shared';
import type { LoginResponse } from '@note/shared';
import type { AppEnv } from '../env.js';
import { parse } from '../lib/http.js';
import { parsePasswordHash, pbkdf2Hex, randomHex, timingSafeEqual } from '../lib/crypto.js';
import { requireAuth, tokenKey } from '../lib/auth.js';

export const authRoutes = new Hono<AppEnv>();

const MAX_ATTEMPTS = 5;
const WINDOW_SECONDS = 60;

interface UserRow {
  id: string;
  username: string;
  password_hash: string;
}

function clientIp(c: { req: { header: (n: string) => string | undefined } }): string {
  return c.req.header('CF-Connecting-IP') ?? 'local';
}

authRoutes.post('/login', async (c) => {
  const rlKey = `rl:login:${clientIp(c)}`;
  const used = Number.parseInt((await c.env.KV.get(rlKey)) ?? '0', 10);
  if (used >= MAX_ATTEMPTS) {
    throw new AppError('RATE_LIMITED', '登入嘗試過於頻繁，請 1 分鐘後再試');
  }

  const body = parse(loginSchema, await c.req.json().catch(() => ({})));

  const row = await c.env.DB.prepare(
    'SELECT id, username, password_hash FROM users WHERE username = ?',
  )
    .bind(body.username)
    .first<UserRow>();

  const fail = async (): Promise<never> => {
    await c.env.KV.put(rlKey, String(used + 1), { expirationTtl: WINDOW_SECONDS });
    throw new AppError('UNAUTHORIZED', '帳號或密碼錯誤');
  };

  if (!row) await fail();

  const parsed = parsePasswordHash((row as UserRow).password_hash);
  if (!parsed) throw new AppError('INTERNAL', '密碼雜湊格式毀損，請重新執行 seed');

  const candidate = await pbkdf2Hex(body.password, parsed.saltHex, parsed.iterations);
  if (!timingSafeEqual(candidate, parsed.hashHex)) await fail();

  const ttl = Number.parseInt(c.env.TOKEN_TTL_SECONDS ?? '2592000', 10) || 2592000;
  const token = randomHex(32);
  const user = { id: (row as UserRow).id, username: (row as UserRow).username };

  await c.env.KV.put(await tokenKey(token), JSON.stringify({ userId: user.id, username: user.username }), {
    expirationTtl: ttl,
  });
  await c.env.KV.delete(rlKey);

  const payload: LoginResponse = {
    token,
    expiresAt: new Date(Date.now() + ttl * 1000).toISOString(),
    user,
  };
  return c.json(payload, 200);
});

authRoutes.post('/logout', requireAuth, async (c) => {
  const header = c.req.header('Authorization') ?? '';
  const match = /^Bearer\s+(\S+)$/i.exec(header.trim());
  if (match?.[1]) await c.env.KV.delete(await tokenKey(match[1]));
  return c.json({ ok: true }, 200);
});
