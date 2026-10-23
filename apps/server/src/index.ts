import { Hono } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import { ZodError } from 'zod';
import { AppError } from '@note/shared';
import type { AppEnv, Env } from './env.js';
import { requireAuth } from './lib/auth.js';
import { runBackup } from './lib/backup.js';
import { authRoutes } from './routes/auth.js';
import { noteRoutes } from './routes/notes.js';
import { examRoutes } from './routes/exams.js';
import { backupRoutes } from './routes/backup.js';

const app = new Hono<AppEnv>();

/* ── CORS：依 P0-6 實測 Origin 設定（見 docs/adr/003-cors.md）── */
app.use('*', async (c, next) => {
  const allowList = (c.env.ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const origin = c.req.header('Origin');

  if (origin && (allowList.includes('*') || allowList.includes(origin))) {
    c.header('Access-Control-Allow-Origin', origin);
    c.header('Vary', 'Origin');
    c.header('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    c.header('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
    c.header('Access-Control-Max-Age', '86400');
  }

  if (c.req.method === 'OPTIONS') return c.body(null, 204);
  await next();
});

app.get('/health', async (c) => {
  let db: 'ok' | 'error' = 'ok';
  try {
    await c.env.DB.prepare('SELECT 1').first();
  } catch {
    db = 'error';
  }
  return c.json({ ok: db === 'ok', service: 'noteapp', time: new Date().toISOString(), db });
});

app.route('/auth', authRoutes);

const notes = new Hono<AppEnv>();
notes.use('*', requireAuth);
notes.route('/', noteRoutes);
app.route('/notes', notes);

const exams = new Hono<AppEnv>();
exams.use('*', requireAuth);
exams.route('/', examRoutes);
app.route('/exams', exams);

const backup = new Hono<AppEnv>();
backup.use('*', requireAuth);
backup.route('/', backupRoutes);
app.route('/backup', backup);

app.notFound((c) => c.json({ error: { code: 'NOT_FOUND', message: '找不到這個端點' } }, 404));

app.onError((err, c) => {
  if (err instanceof AppError) {
    const body = {
      error: {
        code: err.code,
        message: err.message,
        ...(err.details ? { details: err.details } : {}),
      },
    };
    return c.json(body, err.status as ContentfulStatusCode);
  }

  if (err instanceof ZodError) {
    return c.json(
      {
        error: {
          code: 'VALIDATION_ERROR',
          message: '輸入格式不正確',
          details: { issues: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) },
        },
      },
      400,
    );
  }

  console.error('Unhandled error:', err);
  return c.json({ error: { code: 'INTERNAL', message: '伺服器內部錯誤' } }, 500);
});

export default {
  fetch: app.fetch,
  async scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(
      runBackup(env)
        .then((r) => console.log(`[backup] ok ${r.key} notes=${r.notes} exams=${r.exams}`))
        .catch((e: unknown) => console.error('[backup] failed', e)),
    );
  },
} satisfies ExportedHandler<Env>;

export { app };
