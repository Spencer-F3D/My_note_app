/**
 * 全站唯一的 API 合約。
 *
 * 權責規則（見 README）：
 *  1. 只有 packages/shared 可以定義型別，apps/* 不得複製型別。
 *  2. 改此檔必須獨立 commit，訊息以 `schema:` 開頭。
 *  3. 改完必跑 `pnpm -r typecheck`。
 */
import { z } from 'zod';

/* ────────────────────────────── 錯誤 ────────────────────────────── */

export const ERROR_CODES = [
  'UNAUTHORIZED',
  'FORBIDDEN',
  'NOT_FOUND',
  'VALIDATION_ERROR',
  'CONFLICT',
  'RATE_LIMITED',
  'INTERNAL',
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

/** 錯誤碼 → HTTP 狀態碼（附錄 B 統一錯誤格式） */
export const ERROR_STATUS: Record<ErrorCode, number> = {
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  VALIDATION_ERROR: 400,
  CONFLICT: 409,
  RATE_LIMITED: 429,
  INTERNAL: 500,
};

export const apiErrorSchema = z.object({
  error: z.object({
    code: z.enum(ERROR_CODES),
    message: z.string(),
    details: z.record(z.unknown()).optional(),
  }),
});

export type ApiError = z.infer<typeof apiErrorSchema>;

/* ────────────────────────────── 共用 ────────────────────────────── */

/** ISO 8601 UTC，一律以 `Z` 結尾 */
export const utcIsoSchema = z.string().datetime({ offset: true });

export const idSchema = z.string().min(1).max(64);

/* ────────────────────────────── 使用者 ────────────────────────────── */

export const userSchema = z.object({
  id: idSchema,
  username: z.string().min(1).max(64),
});

export type User = z.infer<typeof userSchema>;

export const loginSchema = z.object({
  username: z.string().min(1).max(64),
  password: z.string().min(1).max(200),
});

export type LoginInput = z.infer<typeof loginSchema>;

export const loginResponseSchema = z.object({
  token: z.string().min(1),
  /** token 到期時間（UTC ISO） */
  expiresAt: utcIsoSchema,
  user: userSchema,
});

export type LoginResponse = z.infer<typeof loginResponseSchema>;

/* ────────────────────────────── 筆記 ────────────────────────────── */

export const noteSchema = z.object({
  id: idSchema,
  title: z.string(),
  content: z.string(),
  version: z.number().int().positive(),
  createdAt: utcIsoSchema,
  updatedAt: utcIsoSchema,
  deletedAt: utcIsoSchema.nullable().optional(),
});

export type Note = z.infer<typeof noteSchema>;

export const noteCreateSchema = z.object({
  title: z.string().max(200).default(''),
  content: z.string().max(200_000).default(''),
});

export type NoteCreateInput = z.infer<typeof noteCreateSchema>;

export const notePatchSchema = z.object({
  title: z.string().max(200).optional(),
  content: z.string().max(200_000).optional(),
  /** 樂觀鎖：必須帶上 client 看到的版本號 */
  version: z.number().int().positive(),
});

export type NotePatchInput = z.infer<typeof notePatchSchema>;

export const notesQuerySchema = z.object({
  q: z.string().max(200).optional(),
  cursor: z.string().max(500).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

export type NotesQuery = z.infer<typeof notesQuerySchema>;

export const notesListResponseSchema = z.object({
  items: z.array(noteSchema),
  nextCursor: z.string().nullable(),
});

export type NotesListResponse = z.infer<typeof notesListResponseSchema>;

/* ────────────────────────────── 測驗 ────────────────────────────── */

export const EXAM_KINDS = ['exam', 'assignment'] as const;
export type ExamKind = (typeof EXAM_KINDS)[number];

export const examKindSchema = z.enum(EXAM_KINDS);

export const examSchema = z.object({
  id: idSchema,
  title: z.string(),
  /** ISO 8601 UTC */
  dueAt: utcIsoSchema,
  kind: examKindSchema,
  note: z.string(),
  version: z.number().int().positive(),
  createdAt: utcIsoSchema,
  updatedAt: utcIsoSchema,
  deletedAt: utcIsoSchema.nullable().optional(),
});

export type Exam = z.infer<typeof examSchema>;

export const examCreateSchema = z.object({
  title: z.string().min(1).max(200),
  dueAt: utcIsoSchema,
  kind: examKindSchema.default('exam'),
  note: z.string().max(5_000).default(''),
});

export type ExamCreateInput = z.infer<typeof examCreateSchema>;

export const examPatchSchema = z.object({
  title: z.string().min(1).max(200).optional(),
  dueAt: utcIsoSchema.optional(),
  kind: examKindSchema.optional(),
  note: z.string().max(5_000).optional(),
  version: z.number().int().positive(),
});

export type ExamPatchInput = z.infer<typeof examPatchSchema>;

export const examsQuerySchema = z.object({
  /** 區間起（含），UTC ISO */
  from: z.string().datetime({ offset: true }).optional(),
  /** 區間迄（含），UTC ISO */
  to: z.string().datetime({ offset: true }).optional(),
});

export type ExamsQuery = z.infer<typeof examsQuerySchema>;

export const examsListResponseSchema = z.object({
  items: z.array(examSchema),
});

export type ExamsListResponse = z.infer<typeof examsListResponseSchema>;

/* ────────────────────────────── 備份 ────────────────────────────── */

export const backupPayloadSchema = z.object({
  format: z.literal('noteapp-backup'),
  formatVersion: z.literal(1),
  exportedAt: utcIsoSchema,
  user: userSchema,
  notes: z.array(noteSchema),
  exams: z.array(examSchema),
});

export type BackupPayload = z.infer<typeof backupPayloadSchema>;

export const backupStatusSchema = z.object({
  lastBackupAt: utcIsoSchema.nullable(),
  /** 距上次備份小時數；從未備份為 null */
  hoursSince: z.number().nullable(),
  /** 超過 48 h 或從未備份 → true（主控台標紅） */
  stale: z.boolean(),
  /** 最近一份備份的儲存鍵（backups/<ISO>.json） */
  storageKey: z.string().nullable(),
});

export type BackupStatus = z.infer<typeof backupStatusSchema>;

export const restoreResultSchema = z.object({
  notes: z.number().int(),
  exams: z.number().int(),
});

export type RestoreResult = z.infer<typeof restoreResultSchema>;

/* ────────────────────────────── 健康檢查 ────────────────────────────── */

export const healthSchema = z.object({
  ok: z.boolean(),
  service: z.string(),
  time: utcIsoSchema,
  db: z.enum(['ok', 'error']),
});

export type Health = z.infer<typeof healthSchema>;

/* ────────────────────────────── 工具 ────────────────────────────── */

/** 任意時間字串 → UTC ISO（`Z` 結尾）。無法解析時丟錯。 */
export function toUtcIso(value: string | Date): string {
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) throw new Error(`Invalid date: ${String(value)}`);
  return d.toISOString();
}

/* 不依賴 btoa/atob：Worker 與瀏覽器都能跑，避免 lib 差異 */

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function bytesToBase64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i] as number;
    const b1 = bytes[i + 1];
    const b2 = bytes[i + 2];
    out += B64[b0 >> 2] as string;
    out += B64[((b0 & 3) << 4) | ((b1 ?? 0) >> 4)] as string;
    out += b1 === undefined ? '=' : (B64[((b1 & 15) << 2) | ((b2 ?? 0) >> 6)] as string);
    out += b2 === undefined ? '=' : (B64[b2 & 63] as string);
  }
  return out;
}

function base64ToBytes(input: string): Uint8Array {
  const clean = input.replace(/[^A-Za-z0-9+/]/g, '');
  const out: number[] = [];
  for (let i = 0; i < clean.length; i += 4) {
    const c0 = B64.indexOf(clean[i] as string);
    const c1 = B64.indexOf(clean[i + 1] ?? 'A');
    const c2 = clean[i + 2] === undefined ? -1 : B64.indexOf(clean[i + 2] as string);
    const c3 = clean[i + 3] === undefined ? -1 : B64.indexOf(clean[i + 3] as string);
    if (c0 < 0 || c1 < 0) throw new Error('bad base64');
    out.push(((c0 << 2) | (c1 >> 4)) & 0xff);
    if (c2 >= 0) out.push(((c1 << 4) | (c2 >> 2)) & 0xff);
    if (c3 >= 0) out.push(((c2 << 6) | c3) & 0xff);
  }
  return new Uint8Array(out);
}

/** 產生 cursor（base64url of `${updatedAt}|${id}`） */
export function encodeCursor(updatedAt: string, id: string): string {
  const raw = `${updatedAt}|${id}`;
  const b64 = bytesToBase64(new TextEncoder().encode(raw));
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function decodeCursor(cursor: string): { updatedAt: string; id: string } | null {
  try {
    const b64 = cursor.replace(/-/g, '+').replace(/_/g, '/');
    const raw = new TextDecoder().decode(base64ToBytes(b64));
    const idx = raw.lastIndexOf('|');
    if (idx <= 0) return null;
    return { updatedAt: raw.slice(0, idx), id: raw.slice(idx + 1) };
  } catch {
    return null;
  }
}
