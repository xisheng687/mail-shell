import { useEffect, type ReactNode } from 'react';
import { X } from 'lucide-react';

interface DrawerProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  widthClass?: string;
  footer?: ReactNode;
  children: ReactNode;
}

export function Drawer({
  open,
  onClose,
  title,
  subtitle,
  widthClass = 'w-full max-w-[560px]',
  footer,
  children,
}: DrawerProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-40 flex justify-end">
      <div
        className="ms-animate-fade fixed inset-0 bg-[var(--ms-text-primary)]/30"
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        role="dialog"
        aria-modal="true"
        className={`ms-animate-drawer ms-drawer-panel relative z-10 h-full ${widthClass} bg-white border-l border-[var(--ms-border-card)] flex flex-col`}
        style={{ boxShadow: 'var(--shadow-s4)' }}
      >
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-[var(--ms-divider)] shrink-0">
          <div className="min-w-0">
            <h3 className="text-[16px] font-semibold text-[var(--ms-text-primary)] leading-6 m-0">
              {title}
            </h3>
            {subtitle && (
              <p className="text-[12px] text-[var(--ms-text-muted)] mt-0.5 mb-0 truncate">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 flex items-center justify-center rounded-[6px] text-[var(--ms-text-muted)] hover:bg-[var(--ms-divider)] hover:text-[var(--ms-text-primary)] cursor-pointer"
            aria-label="关闭"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>

        {footer && (
          <div className="px-5 py-3 border-t border-[var(--ms-divider)] bg-[var(--ms-surface-subpanel)] flex items-center justify-end gap-2 shrink-0">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  maxWidthClass?: string;
  footer?: ReactNode;
  children: ReactNode;
}

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  maxWidthClass = 'max-w-[540px]',
  footer,
  children,
}: ModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center p-4">
      <div
        className="ms-animate-fade fixed inset-0 bg-[var(--ms-text-primary)]/35"
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        role="dialog"
        aria-modal="true"
        className={`ms-animate-pop ms-modal-panel relative z-10 w-full ${maxWidthClass} bg-white border border-[var(--ms-border-card)] rounded-[10px] flex flex-col max-h-[88vh]`}
        style={{ boxShadow: 'var(--shadow-s4)' }}
      >
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-[var(--ms-divider)] shrink-0">
          <div className="min-w-0">
            <h3 className="text-[16px] font-semibold text-[var(--ms-text-primary)] leading-6 m-0">
              {title}
            </h3>
            {subtitle && (
              <p className="text-[12px] text-[var(--ms-text-muted)] mt-0.5 mb-0">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 flex items-center justify-center rounded-[6px] text-[var(--ms-text-muted)] hover:bg-[var(--ms-divider)] hover:text-[var(--ms-text-primary)] cursor-pointer"
            aria-label="关闭"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>

        {footer && (
          <div className="px-5 py-3 border-t border-[var(--ms-divider)] bg-[var(--ms-surface-subpanel)] flex items-center justify-end gap-2 rounded-b-[10px] shrink-0">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
