import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ApiError, NetworkError, login } from '../lib/api';
import { setToken } from '../lib/auth';

const REMEMBER_KEY = 'noteapp.username';
export const USER_KEY = 'noteapp.user';

export default function LoginPage() {
  const navigate = useNavigate();
  const remembered = (() => {
    try {
      return localStorage.getItem(REMEMBER_KEY) ?? '';
    } catch {
      return '';
    }
  })();

  const [username, setUsername] = useState(remembered);
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(remembered !== '');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function handleSubmit(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);

    try {
      const result = await login(username.trim(), password);
      setToken(result.token);
      try {
        localStorage.setItem(USER_KEY, result.user.username);
        if (remember) localStorage.setItem(REMEMBER_KEY, username.trim());
        else localStorage.removeItem(REMEMBER_KEY);
      } catch {
        /* 忽略儲存失敗 */
      }
      navigate('/notes', { replace: true });
    } catch (err) {
      if (err instanceof NetworkError) {
        setError('無法連線到伺服器，請確認後端已啟動。');
      } else if (err instanceof ApiError) {
        if (err.status === 429) setError('嘗試次數過多，請 1 分鐘後再試。');
        else if (err.status === 401) setError('帳號或密碼錯誤。');
        else setError(err.message);
      } else {
        setError('登入失敗，請稍後再試。');
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login-page">
      <form className="login-card" onSubmit={handleSubmit}>
        <div className="login-brand">
          <span className="brand-mark" aria-hidden="true">
            記
          </span>
          <h1>課堂筆記</h1>
          <p>純文字筆記 + 測驗日曆</p>
        </div>

        <label className="field">
          <span className="field-label">帳號</span>
          <input
            className="input"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            autoComplete="username"
            autoFocus
            required
          />
        </label>

        <label className="field">
          <span className="field-label">密碼</span>
          <input
            className="input"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
            required
          />
        </label>

        <label className="checkbox-row">
          <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
          <span>記住我</span>
        </label>

        {error ? (
          <div className="form-error" role="alert">
            {error}
          </div>
        ) : null}

        <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
          {busy ? '登入中…' : '登入'}
        </button>

        <p className="login-foot">單一帳號自用，無註冊功能。</p>
      </form>
    </div>
  );
}
