import { Component, ReactNode } from 'react';

interface Props { children: ReactNode; }
interface State { hasError: boolean; error: Error | null; }

export class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: any) {
    console.error('[ErrorBoundary]', error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div style={{
          display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
          height: '100vh', padding: 40, textAlign: 'center', fontFamily: 'system-ui',
        }}>
          <div style={{ fontSize: 48, marginBottom: 16 }}>&#9888;</div>
          <h1 style={{ fontSize: 20, marginBottom: 8 }}>حدث خطأ غير متوقع</h1>
          <p style={{ color: '#64748b', marginBottom: 20, maxWidth: 400 }}>
            حدث خطأ في التطبيق. يُرجى إعادة التشغيل.
          </p>
          <details style={{ marginBottom: 20, maxWidth: 500, textAlign: 'right' }}>
            <summary style={{ cursor: 'pointer', color: '#64748b' }}>تفاصيل الخطأ</summary>
            <pre style={{ marginTop: 8, padding: 12, background: '#f1f5f9', borderRadius: 8, fontSize: 12, direction: 'ltr', textAlign: 'left', overflow: 'auto' }}>
              {this.state.error?.message}
              {'\n'}
              {this.state.error?.stack}
            </pre>
          </details>
          <button
            onClick={() => window.location.reload()}
            style={{ padding: '8px 24px', background: '#6366f1', color: 'white', border: 'none', borderRadius: 8, cursor: 'pointer', fontSize: 14 }}
          >
            إعادة التشغيل
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
