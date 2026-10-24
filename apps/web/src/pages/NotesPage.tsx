import { useCallback, useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Note } from '@note/shared';
import { ApiError, NetworkError, createNote, deleteNote, getNote, listNotes, patchNote } from '../lib/api';
import { formatDateTime } from '../lib/date';
import { useDebouncedValue } from '../lib/useDebouncedValue';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { ConflictDialog } from '../components/ConflictDialog';

interface Draft {
  title: string;
  content: string;
  version: number;
}

type SaveStatus = 'idle' | 'unsaved' | 'saving' | 'saved' | 'error' | 'offline';

const STATUS_LABEL: Record<SaveStatus, string> = {
  idle: '',
  unsaved: '未儲存',
  saving: '儲存中…',
  saved: '已儲存',
  error: '儲存失敗',
  offline: '離線，尚未儲存',
};

const draftKey = (id: string): string => `noteapp.draft:${id}`;

function readStoredDraft(id: string): { title: string; content: string } | null {
  try {
    const raw = localStorage.getItem(draftKey(id));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { title?: unknown; content?: unknown };
    if (typeof parsed.title !== 'string' || typeof parsed.content !== 'string') return null;
    return { title: parsed.title, content: parsed.content };
  } catch {
    return null;
  }
}

function writeStoredDraft(id: string, draft: { title: string; content: string }): void {
  try {
    localStorage.setItem(draftKey(id), JSON.stringify(draft));
  } catch {
    /* 空間不足時忽略 */
  }
}

function clearStoredDraft(id: string): void {
  try {
    localStorage.removeItem(draftKey(id));
  } catch {
    /* ignore */
  }
}

function previewOf(content: string): string {
  const flat = content.replace(/\s+/g, ' ').trim();
  return flat.length > 70 ? `${flat.slice(0, 70)}…` : flat;
}

function highlight(text: string, query: string): React.ReactNode {
  const q = query.trim();
  if (!q) return text;
  const lower = text.toLowerCase();
  const idx = lower.indexOf(q.toLowerCase());
  if (idx < 0) return text;
  return (
    <>
      {text.slice(0, idx)}
      <mark>{text.slice(idx, idx + q.length)}</mark>
      {text.slice(idx + q.length)}
    </>
  );
}

export default function NotesPage() {
  const queryClient = useQueryClient();

  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search.trim(), 300);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [status, setStatus] = useState<SaveStatus>('idle');
  const [loadingNote, setLoadingNote] = useState(false);
  const [recovered, setRecovered] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const [conflict, setConflict] = useState<{ server: Note; local: Draft } | null>(null);
  const [conflictBusy, setConflictBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [mobileEditing, setMobileEditing] = useState(false);

  const savedRef = useRef<{ title: string; content: string }>({ title: '', content: '' });
  const draftRef = useRef<Draft | null>(null);
  const selectedRef = useRef<string | null>(null);
  const titleRef = useRef<HTMLInputElement>(null);
  const coldStartDone = useRef(false);
  draftRef.current = draft;
  selectedRef.current = selectedId;

  const isAndroid = /android/i.test(navigator.userAgent);

  const notesQuery = useQuery({
    queryKey: ['notes', debouncedSearch],
    queryFn: () => listNotes({ q: debouncedSearch || undefined, limit: 100 }),
  });

  const save = useCallback(
    async (options: { version?: number; draft?: Draft } = {}): Promise<void> => {
      const id = selectedRef.current;
      const current = options.draft ?? draftRef.current;
      if (!id || !current) return;

      const version = options.version ?? current.version;
      setStatus('saving');

      try {
        const updated = await patchNote(id, {
          title: current.title,
          content: current.content,
          version,
        });
        savedRef.current = { title: updated.title, content: updated.content };
        setDraft((prev) => (prev ? { ...prev, version: updated.version } : prev));
        clearStoredDraft(id);
        setRecovered(false);
        setStatus('saved');
        void queryClient.invalidateQueries({ queryKey: ['notes'] });
      } catch (err) {
        if (err instanceof ApiError && err.status === 409) {
          const server = (err.details?.serverNote as Note | undefined) ?? null;
          if (server) {
            setConflict({ server, local: current });
            setStatus('idle');
            return;
          }
        }
        if (err instanceof NetworkError) {
          setStatus('offline');
          return;
        }
        setStatus('error');
        setErrorBanner(err instanceof Error ? err.message : '儲存失敗');
      }
    },
    [queryClient],
  );

  /* 切換筆記時載入內容（含 localStorage 草稿恢復） */
  useEffect(() => {
    if (!selectedId) {
      setDraft(null);
      savedRef.current = { title: '', content: '' };
      setStatus('idle');
      setRecovered(false);
      return;
    }

    let cancelled = false;
    setLoadingNote(true);
    setErrorBanner(null);

    getNote(selectedId)
      .then((note) => {
        if (cancelled) return;
        const base = { title: note.title, content: note.content };
        const stored = readStoredDraft(selectedId);
        const useStored = stored !== null && (stored.title !== base.title || stored.content !== base.content);
        setDraft({
          title: useStored && stored ? stored.title : note.title,
          content: useStored && stored ? stored.content : note.content,
          version: note.version,
        });
        savedRef.current = base;
        setRecovered(useStored);
        setStatus(useStored ? 'unsaved' : 'saved');
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (err instanceof ApiError && err.status === 404) {
          setErrorBanner('這則筆記已不存在（可能已被刪除）。');
          setSelectedId(null);
        } else {
          setErrorBanner(err instanceof Error ? err.message : '讀取失敗');
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingNote(false);
      });

    return () => {
      cancelled = true;
    };
  }, [selectedId]);

  /* 2 秒 debounce 自動儲存 + localStorage 暫存（P2-3 / P4-7） */
  useEffect(() => {
    if (!selectedId || !draft) return;
    const dirty = draft.title !== savedRef.current.title || draft.content !== savedRef.current.content;
    if (!dirty) return;

    writeStoredDraft(selectedId, { title: draft.title, content: draft.content });
    setStatus('unsaved');

    const timer = setTimeout(() => {
      void save();
    }, 2000);
    return () => clearTimeout(timer);
  }, [draft, selectedId, save]);

  const flush = useCallback(async (): Promise<void> => {
    const id = selectedRef.current;
    const current = draftRef.current;
    if (!id || !current) return;
    const dirty = current.title !== savedRef.current.title || current.content !== savedRef.current.content;
    if (!dirty) return;
    try {
      await save();
    } catch {
      /* save 已自行處理錯誤 */
    }
  }, [save]);

  const selectNote = useCallback(
    async (id: string | null): Promise<void> => {
      if (id === selectedRef.current) {
        setMobileEditing(id !== null);
        return;
      }
      await flush();
      setSelectedId(id);
      setMobileEditing(id !== null);
    },
    [flush],
  );

  const handleNew = useCallback(async (): Promise<void> => {
    await flush();
    try {
      const note = await createNote({ title: '', content: '' });
      await queryClient.invalidateQueries({ queryKey: ['notes'] });
      savedRef.current = { title: note.title, content: note.content };
      setDraft({ title: note.title, content: note.content, version: note.version });
      setSelectedId(note.id);
      setMobileEditing(true);
      setStatus('idle');
      window.setTimeout(() => titleRef.current?.focus(), 60);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : '新增失敗');
    }
  }, [flush, queryClient]);

  /* P3-3 Android 冷啟動直達新增筆記：每次啟動一次，且沿用已存在的空白草稿 */
  useEffect(() => {
    if (!isAndroid || coldStartDone.current) return;
    if (!notesQuery.isSuccess || selectedRef.current) return;

    try {
      if (sessionStorage.getItem('noteapp.coldstart') === '1') return;
      sessionStorage.setItem('noteapp.coldstart', '1');
    } catch {
      /* 私密模式 */
    }

    coldStartDone.current = true;
    const latest = notesQuery.data?.items?.[0];
    if (latest && latest.title.trim() === '' && latest.content.trim() === '') {
      void selectNote(latest.id);
      return;
    }
    void handleNew();
  }, [isAndroid, notesQuery.isSuccess, notesQuery.data, selectNote, handleNew]);

  const handleDelete = useCallback(async (): Promise<void> => {
    const id = selectedRef.current;
    if (!id) return;
    setDeleting(true);
    try {
      await deleteNote(id);
      clearStoredDraft(id);
      setConfirmDelete(false);
      setSelectedId(null);
      setDraft(null);
      setMobileEditing(false);
      await queryClient.invalidateQueries({ queryKey: ['notes'] });
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : '刪除失敗');
    } finally {
      setDeleting(false);
    }
  }, [queryClient]);

  const keepLocal = useCallback(async (): Promise<void> => {
    if (!conflict) return;
    setConflictBusy(true);
    try {
      const local = conflict.local;
      await save({ version: conflict.server.version, draft: local });
      setConflict(null);
    } finally {
      setConflictBusy(false);
    }
  }, [conflict, save]);

  const keepServer = useCallback((): void => {
    if (!conflict) return;
    const server = conflict.server;
    savedRef.current = { title: server.title, content: server.content };
    setDraft({ title: server.title, content: server.content, version: server.version });
    if (selectedRef.current) clearStoredDraft(selectedRef.current);
    setRecovered(false);
    setStatus('idle');
    setConflict(null);
    void queryClient.invalidateQueries({ queryKey: ['notes'] });
  }, [conflict, queryClient]);

  /* Ctrl/Cmd + S 立即儲存 */
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.preventDefault();
        void save();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [save]);

  const items = notesQuery.data?.items ?? [];

  return (
    <div className={`notes-page${mobileEditing ? ' is-editing' : ''}`}>
      <aside className="note-list">
        <div className="list-head">
          <button type="button" className="btn btn-primary btn-block" onClick={() => void handleNew()}>
            ＋ 新增筆記
          </button>
          <div className="search-wrap">
            <input
              className="input search-input"
              type="search"
              placeholder="搜尋標題或內容…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="搜尋筆記"
            />
            {search ? (
              <button type="button" className="search-clear" onClick={() => setSearch('')} aria-label="清除搜尋">
                ✕
              </button>
            ) : null}
          </div>
        </div>

        <div className="list-scroll">
          {notesQuery.isLoading ? <div className="list-hint">載入中…</div> : null}
          {notesQuery.isError ? <div className="list-hint">無法載入筆記，請確認後端。</div> : null}
          {!notesQuery.isLoading && !notesQuery.isError && items.length === 0 ? (
            <div className="list-hint">{debouncedSearch ? '沒有符合的筆記。' : '還沒有筆記，按上方「新增筆記」。'}</div>
          ) : null}

          {items.map((note) => (
            <button
              key={note.id}
              type="button"
              className={`note-item${note.id === selectedId ? ' is-active' : ''}`}
              data-note-id={note.id}
              onClick={() => void selectNote(note.id)}
            >
              <span className="note-item-title">{highlight(note.title || '無標題', debouncedSearch)}</span>
              <span className="note-item-preview">{highlight(previewOf(note.content) || '（空白）', debouncedSearch)}</span>
              <span className="note-item-meta">{formatDateTime(note.updatedAt)}</span>
            </button>
          ))}
        </div>

        <div className="list-foot">{debouncedSearch ? `${items.length} 筆符合` : `共 ${items.length} 則`}</div>
      </aside>

      <section className="editor-pane">
        {errorBanner ? (
          <div className="editor-banner" role="alert">
            <span>{errorBanner}</span>
            <button type="button" className="icon-btn" onClick={() => setErrorBanner(null)} aria-label="關閉提示">
              ✕
            </button>
          </div>
        ) : null}

        {loadingNote ? <div className="editor-empty">載入中…</div> : null}

        {!loadingNote && !draft ? (
          <div className="editor-empty">
            <div className="empty-illustration" aria-hidden="true">
              ✎
            </div>
            <p>選一則筆記開始編輯，或按「新增筆記」。</p>
            <p className="empty-sub">輸入後 2 秒自動儲存，Ctrl+S 可立即儲存。</p>
          </div>
        ) : null}

        {!loadingNote && draft ? (
          <>
            <div className="editor-toolbar">
              <button type="button" className="btn btn-ghost editor-back" onClick={() => setMobileEditing(false)}>
                ← 返回
              </button>
              <span className={`save-status status-${status}`}>{STATUS_LABEL[status]}</span>
              <button type="button" className="btn btn-danger-ghost" onClick={() => setConfirmDelete(true)}>
                刪除
              </button>
              <button
                type="button"
                className="btn btn-primary editor-done"
                onClick={() => {
                  void flush();
                  setMobileEditing(false);
                }}
              >
                完成
              </button>
            </div>

            {recovered ? <div className="recovered-note">已恢復上次未儲存的內容，確認後會自動儲存。</div> : null}

            <input
              ref={titleRef}
              className="editor-title"
              value={draft.title}
              placeholder="標題"
              onChange={(e) => {
                const value = e.target.value;
                setDraft((prev) => (prev ? { ...prev, title: value } : prev));
              }}
              maxLength={200}
              aria-label="筆記標題"
            />

            <textarea
              className="editor-content"
              value={draft.content}
              placeholder="開始輸入筆記…"
              onChange={(e) => {
                const value = e.target.value;
                setDraft((prev) => (prev ? { ...prev, content: value } : prev));
              }}
              spellCheck={false}
              aria-label="筆記內容"
            />
          </>
        ) : null}
      </section>

      <ConfirmDialog
        open={confirmDelete}
        title="刪除這則筆記？"
        message="刪除後不會出現在清單中（軟刪除，可由備份還原）。"
        confirmLabel="刪除"
        danger
        busy={deleting}
        onConfirm={() => void handleDelete()}
        onCancel={() => setConfirmDelete(false)}
      />

      {conflict ? (
        <ConflictDialog
          open
          server={conflict.server}
          local={{ title: conflict.local.title, content: conflict.local.content }}
          busy={conflictBusy}
          onKeepLocal={() => void keepLocal()}
          onKeepServer={keepServer}
          onCancel={() => setConflict(null)}
        />
      ) : null}
    </div>
  );
}
