import { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { BackupPayload } from '@note/shared';
import { API_BASE, exportBackup, getBackupStatus, importBackup, logout, runBackup } from '../lib/api';
import { formatDateTime } from '../lib/date';
import { ConfirmDialog } from '../components/ConfirmDialog';

const USER_KEY = 'noteapp.user';

function readUsername(): string {
  try {
    return localStorage.getItem(USER_KEY) ?? '—';
  } catch {
    return '—';
  }
}

export default function SettingsPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);

  const [busy, setBusy] = useState<'backup' | 'export' | 'import' | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pendingImport, setPendingImport] = useState<BackupPayload | null>(null);

  const statusQuery = useQuery({ queryKey: ['backup-status'], queryFn: getBackupStatus });

  const status = statusQuery.data;

  async function handleRunBackup(): Promise<void> {
    setBusy('backup');
    setError(null);
    setMessage(null);
    try {
      const result = await runBackup();
      setMessage(`備份完成：${result.notes} 則筆記、${result.exams} 筆測驗。`);
      await queryClient.invalidateQueries({ queryKey: ['backup-status'] });
    } catch (err) {
      setError(err instanceof Error ? err.message : '備份失敗');
    } finally {
      setBusy(null);
    }
  }

  async function handleExport(): Promise<void> {
    setBusy('export');
    setError(null);
    setMessage(null);
    try {
      const payload = await exportBackup();
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `noteapp-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      setMessage(`已匯出 ${payload.notes.length} 則筆記、${payload.exams.length} 筆測驗。`);
    } catch (err) {
      setError(err instanceof Error ? err.message : '匯出失敗');
    } finally {
      setBusy(null);
    }
  }

  async function handleFilePicked(file: File): Promise<void> {
    setError(null);
    setMessage(null);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as BackupPayload;
      if (parsed.format !== 'noteapp-backup' || !Array.isArray(parsed.notes) || !Array.isArray(parsed.exams)) {
        setError('這不是有效的備份檔。');
        return;
      }
      setPendingImport(parsed);
    } catch {
      setError('無法解析這個檔案。');
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  async function confirmImport(): Promise<void> {
    if (!pendingImport) return;
    setBusy('import');
    try {
      const result = await importBackup(pendingImport);
      setPendingImport(null);
      setMessage(`還原完成：${result.notes} 則筆記、${result.exams} 筆測驗。`);
      await queryClient.invalidateQueries();
    } catch (err) {
      setError(err instanceof Error ? err.message : '還原失敗');
      setPendingImport(null);
    } finally {
      setBusy(null);
    }
  }

  async function handleLogout(): Promise<void> {
    await logout();
    navigate('/login', { replace: true });
  }

  const stale = status?.stale ?? true;

  return (
    <div className="settings-page">
      <h1 className="page-title">設定</h1>

      {message ? <div className="notice notice-ok">{message}</div> : null}
      {error ? <div className="notice notice-error">{error}</div> : null}

      <section className="card">
        <h2 className="card-title">帳號</h2>
        <dl className="kv">
          <dt>使用者</dt>
          <dd>{readUsername()}</dd>
          <dt>登入方式</dt>
          <dd>單一帳號，token 30 天有效</dd>
        </dl>
        <button type="button" className="btn" onClick={() => void handleLogout()}>
          登出
        </button>
      </section>

      <section className={`card${stale ? ' card-alert' : ''}`}>
        <h2 className="card-title">
          備份心跳
          {stale ? <span className="badge badge-danger">需要注意</span> : <span className="badge badge-ok">正常</span>}
        </h2>

        {statusQuery.isLoading ? (
          <p className="muted">讀取中…</p>
        ) : statusQuery.isError ? (
          <p className="muted">無法取得備份狀態。</p>
        ) : (
          <dl className="kv">
            <dt>上次備份</dt>
            <dd>{status?.lastBackupAt ? formatDateTime(status.lastBackupAt) : '從未備份'}</dd>
            <dt>距今</dt>
            <dd className={stale ? 'text-danger' : undefined}>
              {status?.hoursSince === null || status?.hoursSince === undefined
                ? '—'
                : `${status.hoursSince} 小時`}
              {stale ? '（超過 48 小時或從未備份）' : ''}
            </dd>
            <dt>儲存位置</dt>
            <dd className="mono">{status?.r2Key ?? '—'}</dd>
          </dl>
        )}

        <div className="card-actions">
          <button type="button" className="btn btn-primary" onClick={() => void handleRunBackup()} disabled={busy !== null}>
            {busy === 'backup' ? '備份中…' : '立即備份'}
          </button>
          <button type="button" className="btn" onClick={() => void handleExport()} disabled={busy !== null}>
            {busy === 'export' ? '匯出中…' : '匯出 JSON'}
          </button>
          <button type="button" className="btn" onClick={() => fileRef.current?.click()} disabled={busy !== null}>
            還原備份…
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void handleFilePicked(file);
            }}
          />
        </div>
        <p className="hint">備份由每日排程寫入私有 R2 bucket，保留最近 14 份。</p>
      </section>

      <section className="card">
        <h2 className="card-title">關於</h2>
        <dl className="kv">
          <dt>版本</dt>
          <dd>v1.0</dd>
          <dt>API</dt>
          <dd className="mono">{API_BASE}</dd>
          <dt>時區</dt>
          <dd>Asia/Macau（UTC+8）</dd>
        </dl>
      </section>

      <ConfirmDialog
        open={pendingImport !== null}
        title="還原備份？"
        message={
          pendingImport
            ? `這會以備份檔覆蓋目前所有資料（${pendingImport.notes.length} 則筆記、${pendingImport.exams.length} 筆測驗）。`
            : ''
        }
        confirmLabel="覆蓋並還原"
        danger
        busy={busy === 'import'}
        onConfirm={() => void confirmImport()}
        onCancel={() => setPendingImport(null)}
      />
    </div>
  );
}
