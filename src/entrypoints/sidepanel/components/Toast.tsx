import type { ToastState } from '../hooks/useToast';

interface ToastProps extends ToastState {
  onDismiss: () => void;
}

export function Toast({ message, action, onDismiss }: ToastProps) {
  return (
    <div className="fixed right-4 bottom-4 left-4 z-20 flex items-center gap-3 rounded-2xl bg-gray-950 px-4 py-3 text-sm text-white shadow-xl">
      <p className="min-w-0 flex-1">{message}</p>

      {action ? (
        <button
          type="button"
          onClick={action.onAction}
          className="shrink-0 font-medium underline underline-offset-2"
        >
          {action.label}
        </button>
      ) : null}

      <button
        type="button"
        onClick={onDismiss}
        className="shrink-0 rounded-md px-2 py-1 text-xs text-gray-300 transition hover:bg-white/10 hover:text-white"
      >
        Dismiss
      </button>
    </div>
  );
}
