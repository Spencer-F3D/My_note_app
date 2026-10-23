import type { BackupPayload, BackupStatus, Exam, Note, RestoreResult } from '@note/shared';
import type { Env } from '../env.js';

export const RETENTION = 14;
export const BACKUP_PREFIX = 'backups/';
export const STALE_HOURS = 48;

export interface SingleUser {
  id: string;
  username: string;
}

interface NoteRow {
  id: string;
  title: string;
  content: string;
  version: number;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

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

export async function getSingleUser(env: Env): Promise<SingleUser> {
  const row = await env.DB.prepare('SELECT id, username FROM users ORDER BY created_at ASC LIMIT 1').first<SingleUser>();
  if (!row) throw new Error('資料庫沒有使用者，請先執行 seed');
  return row;
}

export async function buildBackup(env: Env, user: SingleUser): Promise<BackupPayload> {
  const notesQuery = await env.DB.prepare(
    'SELECT id, title, content, version, created_at, updated_at, deleted_at FROM notes WHERE user_id = ? ORDER BY updated_at DESC',
  )
    .bind(user.id)
    .all<NoteRow>();
  const examsQuery = await env.DB.prepare(
    'SELECT id, title, due_at, kind, note, version, created_at, updated_at, deleted_at FROM exams WHERE user_id = ? ORDER BY due_at ASC',
  )
    .bind(user.id)
    .all<ExamRow>();

  const notes: Note[] = (notesQuery.results ?? []).map((r) => ({
    id: r.id,
    title: r.title,
    content: r.content,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    deletedAt: r.deleted_at,
  }));

  const exams: Exam[] = (examsQuery.results ?? []).map((r) => ({
    id: r.id,
    title: r.title,
    dueAt: r.due_at,
    kind: r.kind === 'assignment' ? 'assignment' : 'exam',
    note: r.note,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    deletedAt: r.deleted_at,
  }));

  return {
    format: 'noteapp-backup',
    formatVersion: 1,
    exportedAt: new Date().toISOString(),
    user: { id: user.id, username: user.username },
    notes,
    exams,
  };
}

export async function getMeta(env: Env, key: string): Promise<string | null> {
  const row = await env.DB.prepare('SELECT value FROM meta WHERE key = ?').bind(key).first<{ value: string }>();
  return row?.value ?? null;
}

export async function setMeta(env: Env, key: string, value: string): Promise<void> {
  await env.DB.prepare(
    'INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
  )
    .bind(key, value)
    .run();
}

/** 寫入 R2、更新心跳、修剪至 14 份 */
export async function runBackup(env: Env): Promise<{ key: string; at: string; notes: number; exams: number }> {
  const user = await getSingleUser(env);
  const payload = await buildBackup(env, user);
  const at = payload.exportedAt;
  const key = `${BACKUP_PREFIX}${at.replace(/[:.]/g, '-')}.json`;

  await env.BACKUP.put(key, JSON.stringify(payload), {
    httpMetadata: { contentType: 'application/json; charset=utf-8' },
  });
  await setMeta(env, 'last_backup_at', at);
  await setMeta(env, 'last_backup_key', key);

  await pruneOldBackups(env);

  return { key, at, notes: payload.notes.length, exams: payload.exams.length };
}

async function pruneOldBackups(env: Env): Promise<void> {
  const listed = await env.BACKUP.list({ prefix: BACKUP_PREFIX, limit: 1000 });
  const keys = listed.objects
    .map((o) => o.key)
    .filter((k) => k.endsWith('.json'))
    .sort();
  const excess = keys.slice(0, Math.max(0, keys.length - RETENTION));
  for (const key of excess) await env.BACKUP.delete(key);
}

export async function getBackupStatus(env: Env): Promise<BackupStatus> {
  const last = await getMeta(env, 'last_backup_at');
  const key = await getMeta(env, 'last_backup_key');
  if (!last) return { lastBackupAt: null, hoursSince: null, stale: true, r2Key: null };

  const hours = (Date.now() - new Date(last).getTime()) / 3_600_000;
  return {
    lastBackupAt: last,
    hoursSince: Math.round(hours * 10) / 10,
    stale: hours > STALE_HOURS,
    r2Key: key,
  };
}

/** 還原演練用：整批覆蓋（僅供單帳號自用） */
export async function restoreBackup(env: Env, payload: BackupPayload): Promise<RestoreResult> {
  const user = await getSingleUser(env);

  const statements: D1PreparedStatement[] = [
    env.DB.prepare('DELETE FROM notes WHERE user_id = ?').bind(user.id),
    env.DB.prepare('DELETE FROM exams WHERE user_id = ?').bind(user.id),
  ];

  for (const n of payload.notes) {
    statements.push(
      env.DB.prepare(
        'INSERT INTO notes (id, user_id, title, content, version, created_at, updated_at, deleted_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      ).bind(n.id, user.id, n.title, n.content, n.version, n.createdAt, n.updatedAt, n.deletedAt ?? null),
    );
  }

  for (const e of payload.exams) {
    statements.push(
      env.DB.prepare(
        'INSERT INTO exams (id, user_id, title, due_at, kind, note, version, created_at, updated_at, deleted_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      ).bind(e.id, user.id, e.title, e.dueAt, e.kind, e.note, e.version, e.createdAt, e.updatedAt, e.deletedAt ?? null),
    );
  }

  await env.DB.batch(statements);

  return { notes: payload.notes.length, exams: payload.exams.length };
}
