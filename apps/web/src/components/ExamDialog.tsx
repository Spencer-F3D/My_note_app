import { useEffect, useState } from 'react';
import type { Exam, ExamKind } from '@note/shared';
import { ApiError, createExam, deleteExam, patchExam } from '../lib/api';
import { isoToLocalInput, localInputToIso, todayKey } from '../lib/date';
import { Modal } from './Modal';
import { ConfirmDialog } from './ConfirmDialog';

interface ExamDialogProps {
  open: boolean;
  /** null = 新增 */
  exam: Exam | null;
  defaultDateKey?: string;
  onClose: () => void;
  onSaved: () => void;
}

export function ExamDialog({ open, exam, defaultDateKey, onClose, onSaved }: ExamDialogProps) {
  const [title, setTitle] = useState('');
  const [dueLocal, setDueLocal] = useState('');
  const [kind, setKind] = useState<ExamKind>('exam');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setBusy(false);
    setConfirmDelete(false);

    if (exam) {
      setTitle(exam.title);
      setDueLocal(isoToLocalInput(exam.dueAt));
      setKind(exam.kind);
      setNote(exam.note);
    } else {
      setTitle('');
      setDueLocal(`${defaultDateKey ?? todayKey()}T09:00`);
      setKind('exam');
      setNote('');
    }
  }, [open, exam, defaultDateKey]);

  async function handleSubmit(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    if (busy) return;

    const trimmed = title.trim();
    if (!trimmed) {
      setError('請輸入標題。');
      return;
    }
    if (!dueLocal) {
      setError('請選擇日期與時間。');
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const dueAt = localInputToIso(dueLocal);
      if (exam) {
        await patchExam(exam.id, { title: trimmed, dueAt, kind, note, version: exam.version });
      } else {
        await createExam({ title: trimmed, dueAt, kind, note });
      }
      onSaved();
      onClose();
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setError('這筆資料已在別處修改，請關閉後重新整理再試。');
      } else {
        setError(err instanceof Error ? err.message : '儲存失敗');
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(): Promise<void> {
    if (!exam) return;
    setDeleting(true);
    try {
      await deleteExam(exam.id);
      setConfirmDelete(false);
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '刪除失敗');
    } finally {
      setDeleting(false);
    }
  }

  return (
    <>
      <Modal
        open={open}
        title={exam ? '編輯測驗 / 截止日' : '新增測驗 / 截止日'}
        onClose={onClose}
        footer={
          <>
            {exam ? (
              <button type="button" className="btn btn-danger-ghost" onClick={() => setConfirmDelete(true)} disabled={busy}>
                刪除
              </button>
            ) : null}
            <span className="modal-spacer" />
            <button type="button" className="btn" onClick={onClose} disabled={busy}>
              取消
            </button>
            <button type="submit" form="exam-form" className="btn btn-primary" disabled={busy}>
              {busy ? '儲存中…' : '儲存'}
            </button>
          </>
        }
      >
        <form id="exam-form" className="form-grid" onSubmit={handleSubmit}>
          <label className="field">
            <span className="field-label">標題</span>
            <input
              className="input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="例如：數學期中考"
              maxLength={200}
              autoFocus
              required
            />
          </label>

          <label className="field">
            <span className="field-label">日期與時間（Asia/Macau）</span>
            <input
              className="input"
              type="datetime-local"
              value={dueLocal}
              onChange={(e) => setDueLocal(e.target.value)}
              required
            />
          </label>

          <label className="field">
            <span className="field-label">類型</span>
            <select className="input" value={kind} onChange={(e) => setKind(e.target.value as ExamKind)}>
              <option value="exam">測驗</option>
              <option value="assignment">作業 / 截止日</option>
            </select>
          </label>

          <label className="field">
            <span className="field-label">備註（選填）</span>
            <textarea
              className="input textarea-small"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="範圍、教室、注意事項…"
              rows={3}
              maxLength={5000}
            />
          </label>

          {error ? (
            <div className="form-error" role="alert">
              {error}
            </div>
          ) : null}
        </form>
      </Modal>

      <ConfirmDialog
        open={confirmDelete}
        title="刪除這筆測驗 / 截止日？"
        message="刪除後不會出現在日曆中（軟刪除，可由備份還原）。"
        confirmLabel="刪除"
        danger
        busy={deleting}
        onConfirm={() => void handleDelete()}
        onCancel={() => setConfirmDelete(false)}
      />
    </>
  );
}
