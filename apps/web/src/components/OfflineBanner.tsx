import { useEffect, useState } from 'react';
import { onNetworkError, onNetworkOk } from '../lib/net';

/** 斷網橫幅 + 重試（P4-6 / A7） */
export function OfflineBanner() {
  const [offline, setOffline] = useState(() => !navigator.onLine);
  const [requestFailed, setRequestFailed] = useState(false);

  useEffect(() => {
    const handleOnline = (): void => {
      setOffline(false);
      setRequestFailed(false);
    };
    const handleOffline = (): void => setOffline(true);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    const offError = onNetworkError(() => setRequestFailed(true));
    const offOk = onNetworkOk(() => setRequestFailed(false));

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      offError();
      offOk();
    };
  }, []);

  if (!offline && !requestFailed) return null;

  return (
    <div className="offline-banner" role="status">
      <span className="offline-dot" aria-hidden="true" />
      <span>{offline ? '目前沒有網路連線，變更會在恢復後才儲存。' : '連線不穩定，部分請求失敗。'}</span>
      <button type="button" className="btn btn-small" onClick={() => window.location.reload()}>
        重試
      </button>
    </div>
  );
}
