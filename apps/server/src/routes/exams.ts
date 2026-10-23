import { Hono } from 'hono';
import {
  AppError,
  examCreateSchema,
  examPatchSchema,
  examsQuerySchema,
  toUtcIso,
} from '@note/shared';
import type { Exam } from '@note/shared';
import type { AppEnv } from '../env.js';
import { nowIso, parse } from '../lib/http.js';

export const examRoutes = new Hono<AppEnv>();

interface ExamRow {
  id: string;
  title: string;
  due_at: string;
  kind: string;
  note: string;
  version: number;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

function mapExam(row: ExamRow): Exam {
  return {
    id: row.id,
    title: row.title,
    dueAt: row.due_at,
    kind: row.kind === 'assignment' ? 'assignment' : 'exam',
    note: row.note,
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
  };
}

async function findExam(db: D1Database, userId: string, id: string): Promise<Exam | null> {
  const row = await db
    .prepare(
      'SELECT id, title, due_at, kind, note, version, created_at, updated_at, deleted_at FROM exams WHERE id = ? AND user_id = ? AND deleted_at IS NULL',
    )
    .bind(id, userId)
    .first<ExamRow>();
  return row ? mapExam(row) : null;
}

examRoutes.get('/', async (c) => {
  const query = parse(examsQuerySchema, c.req.query());
  const where: string[] = ['user_id = ?', 'deleted_at IS NULL'];
  const params: unknown[] = [c.get('userId')];

  if (query.from) {
    where.push('due_at >= ?');
    params.push(toUtcIso(query.from));
  }
  if (query.to) {
    where.push('due_at <= ?');
    params.push(toUtcIso(query.to));
  }

  const { results } = await c.env.DB.prepare(
    `SELECT id, title, due_at, kind, note, version, created_at, updated_at, deleted_at
     FROM exams WHERE ${where.join(' AND ')} ORDER BY due_at ASC, id ASC`,
  )
    .bind(...params)
    .all<ExamRow>();

  return c.json({ items: (results ?? []).map(mapExam) });
});

examRoutes.post('/', async (c) => {
  const body = parse(examCreateSchema, await c.req.json().catch(() => ({})));
  const now = nowIso();
  const id = crypto.randomUUID();
  const userId = c.get('userId');

  await c.env.DB.prepare(
    'INSERT INTO exams (id, user_id, title, due_at, kind, note, version, created_at, updated_at, deleted_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, NULL)',
  )
    .bind(id, userId, body.title, toUtcIso(body.dueAt), body.kind, body.note, now, now)
    .run();

  const created = await findExam(c.env.DB, userId, id);
  if (!created) throw new AppError('INTERNAL', '測驗建立後無法讀回');
  return c.json(created, 201);
});

examRoutes.get('/:id', async (c) => {
  const exam = await findExam(c.env.DB, c.get('userId'), c.req.param('id'));
  if (!exam) throw new AppError('NOT_FOUND', '找不到這筆測驗/截止日');
  return c.json(exam);
});

examRoutes.patch('/:id', async (c) => {
  const userId = c.get('userId');
  const id = c.req.param('id');
  const body = parse(examPatchSchema, await c.req.json().catch(() => ({})));

  const existing = await findExam(c.env.DB, userId, id);
  if (!existing) throw new AppError('NOT_FOUND', '找不到這筆測驗/截止日');

  if (existing.version !== body.version) {
    throw new AppError('CONFLICT', '版本不一致', {
      serverVersion: existing.version,
      serverExam: existing,
    });
  }

  const title = body.title ?? existing.title;
  const dueAt = body.dueAt ? toUtcIso(body.dueAt) : existing.dueAt;
  const kind = body.kind ?? existing.kind;
  const note = body.note ?? existing.note;

  await c.env.DB.prepare(
    'UPDATE exams SET title = ?, due_at = ?, kind = ?, note = ?, version = version + 1, updated_at = ? WHERE id = ? AND user_id = ? AND version = ?',
  )
    .bind(title, dueAt, kind, note, nowIso(), id, userId, body.version)
    .run();

  const updated = await findExam(c.env.DB, userId, id);
  if (!updated) throw new AppError('INTERNAL', '更新後無法讀回');
  return c.json(updated);
});

examRoutes.delete('/:id', async (c) => {
  const userId = c.get('userId');
  const id = c.req.param('id');
  const existing = await findExam(c.env.DB, userId, id);
  if (!existing) throw new AppError('NOT_FOUND', '找不到這筆測驗/截止日');

  await c.env.DB.prepare(
    'UPDATE exams SET deleted_at = ?, updated_at = ?, version = version + 1 WHERE id = ? AND user_id = ?',
  )
    .bind(nowIso(), nowIso(), id, userId)
    .run();

  return c.json({ ok: true }, 200);
});
