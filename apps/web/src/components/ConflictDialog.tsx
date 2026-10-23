import type { Note } from '@note/shared';
import { Modal } from './Modal';

interface ConflictDialogProps {
  open: boolean;
  server: Note;
  local: { title: string; content: string };
  busy?: boolean;
  onKeepLocal: () => void;
  onKeepServer: () => void;
  onCancel: () => void;
}

function DiffColumn({ label, value, other, tone }: { label: string; value: string; other: string; tone: 'local' | 'server' }) {
  const changed = value !== other;
  return (
    <div className={`diff-col diff-${tone}`}>
      <div className="diff-head">
        <span>{label}</span>
        {changed ? <span className="diff-badge">已變更</span> : <span className="diff-badge diff-same">相同</span>}
      </div>
      <pre className="diff-body">{value || '（空白）'}</pre>
    </div>
  );
}

/** 衝突二選一 + 兩欄差異對照（P4-2 / A5） */
export function ConflictDialog({ open, server, local, busy, onKeepLocal, onKeepServer, onCancel }: ConflictDialogProps) {
  return (
    <Modal
      open={open}
      title="這則筆記在別處被修改了"
      wide
      onClose={onCancel}
      footer={
        <>
          <button type="button" className="btn" onClick={onCancel} disabled={busy}>
            稍後再決定
          </button>
          <button type="button" className="btn" onClick={onKeepServer} disabled={busy}>
            保留雲端版本
          </button>
          <button type="button" className="btn btn-primary" onClick={onKeepLocal} disabled={busy}>
            保留本機版本
          </button>
        </>
      }
    >
      <p className="conflict-hint">
        伺服器上的版本是 v{server.version}。請選擇要保留哪一份，未被選中的內容會被覆蓋。
      </p>

      <div className="diff-title-row">
        <DiffColumn label="本機（你剛才的編輯）" value={local.title} other={server.title} tone="local" />
        <DiffColumn label="雲端（另一台裝置）" value={server.title} other={local.title} tone="server" />
      </div>

      <div className="diff-title-row">
        <DiffColumn label="本機內容" value={local.content} other={server.content} tone="local" />
        <DiffColumn label="雲端內容" value={server.content} other={local.content} tone="server" />
      </div>
    </Modal>
  );
}
