import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';

type ToastTone = 'success' | 'error' | 'info';

interface ToastItem {
  id: number;
  message: string;
  tone: ToastTone;
}

interface ToastContextValue {
  toast: (message: string, tone?: ToastTone) => void;
}

const ToastContext = createContext<ToastContextValue>({ toast: () => {} });

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);

  const toast = useCallback((message: string, tone: ToastTone = 'success') => {
    const id = Date.now() + Math.random();
    setItems((prev) => [...prev.slice(-3), { id, message, tone }]);
    window.setTimeout(() => {
      setItems((prev) => prev.filter((item) => item.id !== id));
    }, 3400);
  }, []);

  const dismiss = useCallback((id: number) => {
    setItems((prev) => prev.filter((item) => item.id !== id));
  }, []);

  return (
    <ToastContext.Provider value={{ toast }}>
      {children}
      <div
        className="fixed bottom-5 right-5 z-50 flex flex-col gap-2 pointer-events-none"
        aria-live="polite"
      >
        {items.map((item) => (
          <div
            key={item.id}
            className="ms-animate-rise pointer-events-auto flex items-center gap-2.5 bg-white text-[var(--ms-text-primary)] border border-[var(--ms-border-card)] rounded-[8px] px-3.5 py-2.5 text-[13px] min-w-[240px] max-w-[400px]"
            style={{ boxShadow: 'var(--shadow-s4)' }}
          >
            {item.tone === 'success' && (
              <CheckCircle2 className="w-4 h-4 text-[#2EA121] shrink-0" />
            )}
            {item.tone === 'error' && (
              <AlertCircle className="w-4 h-4 text-[#F54A45] shrink-0" />
            )}
            {item.tone === 'info' && (
              <Info className="w-4 h-4 text-[var(--ms-accent)] shrink-0" />
            )}
            <span className="flex-1 leading-5">{item.message}</span>
            <button
              type="button"
              onClick={() => dismiss(item.id)}
              className="text-[var(--ms-text-placeholder)] hover:text-[var(--ms-text-primary)] p-0.5 rounded cursor-pointer"
              aria-label="关闭提示"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  return useContext(ToastContext).toast;
}
