import { createContext, useContext, useState, useCallback, useRef, ReactNode } from 'react';
import { CheckCircle2, XCircle, AlertTriangle, Info, X } from 'lucide-react';

type ToastType = 'success' | 'error' | 'warning' | 'info';
interface ToastItem { id: number; type: ToastType; message: string; }

interface ToastCtx { toast: (msg: string, type?: ToastType) => void; }
const Ctx = createContext<ToastCtx>({ toast: () => {} });
export const useToast = () => useContext(Ctx);

const ICONS = {
  success: <CheckCircle2 size={18} />,
  error:   <XCircle size={18} />,
  warning: <AlertTriangle size={18} />,
  info:    <Info size={18} />,
};

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const nextIdRef = useRef(0);

  // Keep at most 3 on screen; a flood of toasts otherwise scrolls off-viewport.
  const MAX_VISIBLE = 3;

  const toast = useCallback((message: string, type: ToastType = 'info') => {
    const id = ++nextIdRef.current;
    setToasts(p => [...p, { id, type, message }].slice(-MAX_VISIBLE));
    setTimeout(() => setToasts(p => p.filter(t => t.id !== id)), type === 'error' ? 5000 : 3000);
  }, []);

  const remove = (id: number) => setToasts(p => p.filter(t => t.id !== id));

  return (
    <Ctx.Provider value={{ toast }}>
      {children}
      <div className="toast-container" role="status" aria-live="polite" aria-atomic="false">
        {toasts.map(t => (
          <div key={t.id} className={`toast toast-${t.type}`}>
            {ICONS[t.type]}
            <span style={{ flex: 1 }}>{t.message}</span>
            <button
              className="btn-icon"
              onClick={() => remove(t.id)}
              aria-label="إغلاق الإشعار"
              style={{ color: 'inherit', width: 32, height: 32 }}
            >
              <X size={14} />
            </button>
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}
