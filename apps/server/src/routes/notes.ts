import { Hono } from 'hono';
import {
  AppError,
  decodeCursor,
  encodeCursor,
  noteCreateSchema,
  notePatchSchema,
  notesQuerySchema,
} from '@note/shared';
import type { Note } from '@note/shared';
import type { AppEnv } from '../env.js';
import { escapeLike, nowIso, parse } from '../lib/http.js';

export const noteRoutes = new Hono<AppEnv>();

interface NoteRow {
  id: string;
  title: string;
  content: string;
  version: number;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

function mapNote(row: NoteRow): Note {
  return {
    id: row.id,
    title: row.title,
    content: row.content,
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
  };
}

async function findNote(db: D1Database, userId: string, id: string): Promise<Note | null> {
  const row = await db
    .prepare(
      'SELECT id, title, content, version, created_at, updated_at, deleted_at FROM notes WHERE id = ? AND user_id = ? AND deleted_at IS NULL',
    )
    .bind(id, userId)
    .first<NoteRow>();
  return row ? mapNote(row) : null;
}

noteRoutes.get('/', async (c) => {
  const query = parse(notesQuerySchema, c.req.query());
  const limit = query.limit ?? 50;

  const where: string[] = ['user_id = ?', 'deleted_at IS NULL'];
  const params: unknown[] = [c.get('userId')];

  if (query.q && query.q.trim() !== '') {
    const like = `%${escapeLike(query.q.trim())}%`;
    where.push("(title LIKE ? ESCAPE '\\' OR content LIKE ? ESCAPE '\\')");
    params.push(like, like);
  }

  if (query.cursor) {
    const decoded = decodeCursor(query.cursor);
    if (!decoded) throw new AppError('VALIDATION_ERROR', 'cursor 格式不正確');
    where.push('(updated_at < ? OR (updated_at = ? AND id < ?))');
    params.push(decoded.updatedAt, decoded.updatedAt, decoded.id);
  }

  const sql = `SELECT id, title, content, version, created_at, updated_at, deleted_at
               FROM notes WHERE ${where.join(' AND ')}
               ORDER BY updated_at DESC, id DESC LIMIT ?`;
  params.push(limit + 1);

  const { results } = await c.env.DB.prepare(sql)
    .bind(...params)
    .all<NoteRow>();

  const rows = results ?? [];
  const hasMore = rows.length > limit;
  const page = hasMore ? rows.slice(0, limit) : rows;
  const last = page[page.length - 1];

  return c.json({
    items: page.map(mapNote),
    nextCursor: hasMore && last ? encodeCursor(last.updated_at, last.id) : null,
  });
});

noteRoutes.post('/', async (c) => {
  const body = parse(noteCreateSchema, await c.req.json().catch(() => ({})));
  const now = nowIso();
  const id = crypto.randomUUID();
  const userId = c.get('userId');

  await c.env.DB.prepare(
    'INSERT INTO notes (id, user_id, title, content, version, created_at, updated_at, deleted_at) VALUES (?, ?, ?, ?, 1, ?, ?, NULL)',
  )
    .bind(id, userId, body.title, body.content, now, now)
    .run();

  const created = await findNote(c.env.DB, userId, id);
  if (!created) throw new AppError('INTERNAL', '筆記建立後無法讀回');
  return c.json(created, 201);
});

noteRoutes.get('/:id', async (c) => {
  const note = await findNote(c.env.DB, c.get('userId'), c.req.param('id'));
  if (!note) throw new AppError('NOT_FOUND', '找不到這則筆記');
  return c.json(note);
});

noteRoutes.patch('/:id', async (c) => {
  const userId = c.get('userId');
  const id = c.req.param('id');
  const body = parse(notePatchSchema, await c.req.json().catch(() => ({})));

  const existing = await findNote(c.env.DB, userId, id);
  if (!existing) throw new AppError('NOT_FOUND', '找不到這則筆記');

  if (existing.version !== body.version) {
    throw new AppError('CONFLICT', '版本不一致', {
      serverVersion: existing.version,
      serverNote: existing,
    });
  }

  const title = body.title ?? existing.title;
  const content = body.content ?? existing.content;
  const now = nowIso();

  await c.env.DB.prepare(
    'UPDATE notes SET title = ?, content = ?, version = version + 1, updated_at = ? WHERE id = ? AND user_id = ? AND version = ?',
  )
    .bind(title, content, now, id, userId, body.version)
    .run();

  const updated = await findNote(c.env.DB, userId, id);
  if (!updated) throw new AppError('INTERNAL', '更新後無法讀回');
  return c.json(updated);
});

noteRoutes.delete('/:id', async (c) => {
  const userId = c.get('userId');
  const id = c.req.param('id');
  const existing = await findNote(c.env.DB, userId, id);
  if (!existing) throw new AppError('NOT_FOUND', '找不到這則筆記');

  await c.env.DB.prepare(
    'UPDATE notes SET deleted_at = ?, updated_at = ?, version = version + 1 WHERE id = ? AND user_id = ?',
  )
    .bind(nowIso(), nowIso(), id, userId)
    .run();

  return c.json({ ok: true }, 200);
});
