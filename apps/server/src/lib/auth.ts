import { AppError } from '@note/shared';
import type { MiddlewareHandler } from 'hono';
import type { AppEnv } from '../env.js';
import { sha256Hex } from './crypto.js';

export const TOKEN_PREFIX = 'tok:';

export function tokenKey(token: string): Promise<string> {
  return sha256Hex(token).then((h) => `${TOKEN_PREFIX}${h}`);
}

export const requireAuth: MiddlewareHandler<AppEnv> = async (c, next) => {
  const header = c.req.header('Authorization') ?? '';
  const match = /^Bearer\s+(\S+)$/i.exec(header.trim());
  if (!match) throw new AppError('UNAUTHORIZED', '缺少存取 token');

  const token = match[1] as string;
  const raw = await c.env.KV.get(await tokenKey(token));
  if (!raw) throw new AppError('UNAUTHORIZED', 'token 無效或已過期，請重新登入');

  const session = JSON.parse(raw) as { userId: string; username: string };
  c.set('userId', session.userId);
  c.set('username', session.username);
  await next();
};
