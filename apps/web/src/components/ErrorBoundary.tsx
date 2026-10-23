import { Component } from 'react';
import type { ErrorInfo, ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  error: Error | null;
}

/** 全域 React Error Boundary（P4-8）：崩潰時顯示可復原畫面，而不是白屏 */
export class ErrorBoundary extends Component<Props, State> {
  override state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('React ErrorBoundary 攔截到錯誤：', error, info.componentStack);
  }

  override render(): ReactNode {
    const { error } = this.state;
    if (!error) return this.props.children;

    return (
      <div className="crash">
        <div className="crash-card">
          <h1>畫面發生錯誤</h1>
          <p>已攔截錯誤，資料不會因此遺失。你可以重新載入繼續使用。</p>
          <pre className="crash-detail">{error.message}</pre>
          <div className="crash-actions">
            <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>
              重新載入
            </button>
            <button type="button" className="btn" onClick={() => this.setState({ error: null })}>
              回到畫面
            </button>
          </div>
        </div>
      </div>
    );
  }
}
