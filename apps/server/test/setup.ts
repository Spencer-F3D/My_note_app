import { applyD1Migrations, env } from 'cloudflare:test';
import type { D1Migration } from '@cloudflare/vitest-pool-workers';
import { beforeAll } from 'vitest';
import { formatPasswordHash, pbkdf2Hex } from '../src/lib/crypto.js';

export const TEST_USERNAME = 'Spencer';
export const TEST_PASSWORD = 'Spencer_13';
export const TEST_SALT = '8dea53eb20ac269a3807016bacd5dd2968dbdc2dbb37169a7c5af2cc364aee46';
export const TEST_ITERATIONS = 100_000;

beforeAll(async () => {
  // TEST_MIGRATIONS 由 vitest.config.ts 的 miniflare.bindings 注入
  const testEnv = env as unknown as { DB: D1Database; TEST_MIGRATIONS: D1Migration[] };
  await applyD1Migrations(testEnv.DB, testEnv.TEST_MIGRATIONS);

  const hash = await pbkdf2Hex(TEST_PASSWORD, TEST_SALT, TEST_ITERATIONS);
  await testEnv.DB.prepare(
    'INSERT INTO users (id, username, password_hash, created_at) VALUES (?, ?, ?, ?) ON CONFLICT(username) DO UPDATE SET password_hash = excluded.password_hash',
  )
    .bind('u_spencer', TEST_USERNAME, formatPasswordHash(TEST_ITERATIONS, TEST_SALT, hash), new Date().toISOString())
    .run();
});
