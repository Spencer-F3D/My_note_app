import type {
  ApiError as ApiErrorBody,
  BackupPayload,
  BackupStatus,
  Exam,
  ExamCreateInput,
  ExamPatchInput,
  ExamsListResponse,
  LoginResponse,
  Note,
  NoteCreateInput,
  NotePatchInput,
  NotesListResponse,
  RestoreResult,
} from '@note/shared';
import { getToken, setToken } from './auth';
import { reportNetworkError, reportNetworkOk } from './net';

export const API_BASE: string =
  (import.meta.env.VITE_API_BASE as string | undefined)?.replace(/\/+$/, '') ?? 'http://127.0.0.1:8787';

export class ApiError extends Error {
  readonly code: string;
  readonly status: number;
  readonly details: Record<string, unknown> | undefined;

  constructor(status: number, code: string, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export class NetworkError extends Error {
  constructor(message = '無法連線到伺服器') {
    super(message);
    this.name = 'NetworkError';
  }
}

interface RequestOptions {
  method?: string;
  body?: unknown;
  signal?: AbortSignal;
  /** 登入請求不觸發 401 自動登出 */
  skipAuthRedirect?: boolean;
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const headers = new Headers();
  if (options.body !== undefined) headers.set('Content-Type', 'application/json');

  const token = getToken();
  if (token) headers.set('Authorization', `Bearer ${token}`);

  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method: options.method ?? 'GET',
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: options.signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    reportNetworkError();
    throw new NetworkError();
  }

  reportNetworkOk();

  if (response.status === 204) return undefined as T;

  const text = await response.text();
  let parsed: unknown = null;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = null;
    }
  }

  if (!response.ok) {
    const body = parsed as ApiErrorBody | null;
    const code = body?.error?.code ?? 'INTERNAL';
    const message = body?.error?.message ?? `請求失敗（${response.status}）`;
    if (response.status === 401 && !options.skipAuthRedirect) setToken(null);
    throw new ApiError(response.status, code, message, body?.error?.details);
  }

  return parsed as T;
}

/* ─────────────────────────── 認證 ─────────────────────────── */

export function login(username: string, password: string): Promise<LoginResponse> {
  return request<LoginResponse>('/auth/login', {
    method: 'POST',
    body: { username, password },
    skipAuthRedirect: true,
  });
}

export async function logout(): Promise<void> {
  try {
    await request<{ ok: boolean }>('/auth/logout', { method: 'POST' });
  } finally {
    setToken(null);
  }
}

/* ─────────────────────────── 筆記 ─────────────────────────── */

export function listNotes(params: { q?: string; cursor?: string; limit?: number } = {}): Promise<NotesListResponse> {
  const search = new URLSearchParams();
  if (params.q) search.set('q', params.q);
  if (params.cursor) search.set('cursor', params.cursor);
  if (params.limit) search.set('limit', String(params.limit));
  const qs = search.toString();
  return request<NotesListResponse>(`/notes${qs ? `?${qs}` : ''}`);
}

export function getNote(id: string): Promise<Note> {
  return request<Note>(`/notes/${encodeURIComponent(id)}`);
}

export function createNote(input: NoteCreateInput): Promise<Note> {
  return request<Note>('/notes', { method: 'POST', body: input });
}

export function patchNote(id: string, input: NotePatchInput): Promise<Note> {
  return request<Note>(`/notes/${encodeURIComponent(id)}`, { method: 'PATCH', body: input });
}

export function deleteNote(id: string): Promise<{ ok: boolean }> {
  return request<{ ok: boolean }>(`/notes/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

/* ─────────────────────────── 測驗 ─────────────────────────── */

export function listExams(params: { from?: string; to?: string } = {}): Promise<ExamsListResponse> {
  const search = new URLSearchParams();
  if (params.from) search.set('from', params.from);
  if (params.to) search.set('to', params.to);
  const qs = search.toString();
  return request<ExamsListResponse>(`/exams${qs ? `?${qs}` : ''}`);
}

export function createExam(input: ExamCreateInput): Promise<Exam> {
  return request<Exam>('/exams', { method: 'POST', body: input });
}

export function patchExam(id: string, input: ExamPatchInput): Promise<Exam> {
  return request<Exam>(`/exams/${encodeURIComponent(id)}`, { method: 'PATCH', body: input });
}

export function deleteExam(id: string): Promise<{ ok: boolean }> {
  return request<{ ok: boolean }>(`/exams/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

/* ─────────────────────────── 備份 ─────────────────────────── */

export function getBackupStatus(): Promise<BackupStatus> {
  return request<BackupStatus>('/backup/status');
}

export function runBackup(): Promise<{ key: string; at: string; notes: number; exams: number }> {
  return request('/backup/run', { method: 'POST' });
}

export function exportBackup(): Promise<BackupPayload> {
  return request<BackupPayload>('/backup/export');
}

export function importBackup(payload: BackupPayload): Promise<RestoreResult> {
  return request<RestoreResult>('/backup/import', { method: 'POST', body: payload });
}
