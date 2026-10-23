import { Hono } from 'hono';
import { backupPayloadSchema, restoreResultSchema } from '@note/shared';
import type { AppEnv } from '../env.js';
import { parse } from '../lib/http.js';
import { buildBackup, getBackupStatus, getSingleUser, restoreBackup, runBackup } from '../lib/backup.js';

export const backupRoutes = new Hono<AppEnv>();

/** 全量 JSON 匯出（需 token） */
backupRoutes.get('/export', async (c) => {
  const user = await getSingleUser(c.env);
  const payload = await buildBackup(c.env, user);
  return c.json(payload);
});

/** 還原（供 P4-5 還原演練；整批覆蓋） */
backupRoutes.post('/import', async (c) => {
  const payload = parse(backupPayloadSchema, await c.req.json().catch(() => ({})));
  const result = await restoreBackup(c.env, payload);
  return c.json(restoreResultSchema.parse(result));
});

/** 備份心跳狀態（A10） */
backupRoutes.get('/status', async (c) => {
  return c.json(await getBackupStatus(c.env));
});

/** 手動觸發一次備份（A10 手動觸發） */
backupRoutes.post('/run', async (c) => {
  const result = await runBackup(c.env);
  return c.json(result);
});
