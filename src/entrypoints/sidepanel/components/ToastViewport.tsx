import { createPortal } from 'react-dom';

export type ToastKind = 'action' | 'success' | 'error';

export interface ToastViewModel {
  id: string;
  type: ToastKind;
  message: string;
  state: 'entering' | 'visible' | 'exiting';
  action?: {
    label: string;
    onAction: () => void;
  };
}

interface ToastViewportProps {
  toasts: ToastViewModel[];
  onDismiss: (id: string) => void;
}

function CloseIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" className="h-3.5 w-3.5">
      <path
        d="M4 4L12 12M12 4L4 12"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
    </svg>
  );
}

const ACCENT_CLASSES: Record<ToastKind, string> = {
  action: 'border-l-blue-600',
  success: 'border-l-emerald-500',
  error: 'border-l-red-500',
};

export function ToastViewport({ toasts, onDismiss }: ToastViewportProps) {
  if (typeof document === 'undefined' || toasts.length === 0) {
    return null;
  }

  return createPortal(
    <div className="snap-z-toast pointer-events-none fixed inset-x-0 bottom-6 flex justify-center px-4">
      <div className="flex w-full max-w-[400px] flex-col gap-2">
        {toasts.map((toast) => (
          <div
            key={toast.id}
            className={`pointer-events-auto group flex items-center gap-3 rounded-[10px] border border-[var(--snapdoc-border)] border-l-[3px] bg-white px-4 py-3 text-[14px] text-[var(--snapdoc-text-primary)] shadow-lg transition-all ${
              ACCENT_CLASSES[toast.type]
            } ${
              toast.state === 'exiting'
                ? 'translate-y-3 opacity-0 duration-150 ease-in'
                : toast.state === 'entering'
                  ? 'translate-y-3 opacity-0 duration-200 ease-out'
                  : 'translate-y-0 opacity-100 duration-200 ease-out'
            }`}
          >
            <p className="min-w-0 flex-1 truncate">{toast.message}</p>

            {toast.action ? (
              <button
                type="button"
                onClick={toast.action.onAction}
                className="snap-focus-ring shrink-0 text-[13px] font-semibold text-[var(--snapdoc-accent)] transition hover:underline"
              >
                {toast.action.label}
              </button>
            ) : null}

            <button
              type="button"
              onClick={() => {
                onDismiss(toast.id);
              }}
              className="snap-focus-ring snap-ghost-button shrink-0 rounded-md p-1 text-[var(--snapdoc-text-muted)] opacity-0 group-hover:opacity-100 group-focus-within:opacity-100"
              aria-label="Dismiss notification"
            >
              <CloseIcon />
            </button>
          </div>
        ))}
      </div>
    </div>,
    document.body,
  );
}
