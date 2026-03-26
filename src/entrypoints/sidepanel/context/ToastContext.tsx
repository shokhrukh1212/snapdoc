import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  ToastViewport,
  type ToastKind,
  type ToastViewModel,
} from '../components/ToastViewport';

const MAX_VISIBLE_TOASTS = 3;
const EXIT_DURATION_MS = 150;
const TOAST_DURATIONS: Record<ToastKind, number> = {
  action: 5000,
  success: 4000,
  error: 8000,
};

interface ToastRecord extends ToastViewModel {
  createdAt: number;
}

interface ToastContextValue {
  action: (
    message: string,
    options?: { undo?: () => void },
  ) => string;
  success: (message: string) => string;
  error: (
    message: string,
    options?: { retry?: () => void },
  ) => string;
  dismiss: (id: string) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

function buildAction(
  kind: ToastKind,
  options?: { undo?: () => void; retry?: () => void },
): ToastRecord['action'] {
  if (kind === 'action' && options?.undo) {
    return {
      label: 'Undo',
      onAction: options.undo,
    };
  }

  if (kind === 'error' && options?.retry) {
    return {
      label: 'Retry',
      onAction: options.retry,
    };
  }

  return undefined;
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastRecord[]>([]);
  const timeoutRefs = useRef<Map<string, number>>(new Map());
  const removeTimeoutRefs = useRef<Map<string, number>>(new Map());

  const dismiss = useCallback((id: string) => {
    setToasts((current) =>
      current.map((toast) =>
        toast.id === id && toast.state !== 'exiting'
          ? { ...toast, state: 'exiting' }
          : toast,
      ),
    );

    const existingTimeout = timeoutRefs.current.get(id);
    if (existingTimeout) {
      window.clearTimeout(existingTimeout);
      timeoutRefs.current.delete(id);
    }

    if (removeTimeoutRefs.current.has(id)) {
      return;
    }

    const removeTimeout = window.setTimeout(() => {
      setToasts((current) => current.filter((toast) => toast.id !== id));
      removeTimeoutRefs.current.delete(id);
    }, EXIT_DURATION_MS);

    removeTimeoutRefs.current.set(id, removeTimeout);
  }, []);

  const enqueue = useCallback(
    (
      type: ToastKind,
      message: string,
      options?: { undo?: () => void; retry?: () => void },
    ): string => {
      const id = crypto.randomUUID();
      const action = buildAction(type, options);
      const nextToast: ToastRecord = {
        id,
        type,
        message,
        action:
          action &&
          {
            ...action,
            onAction: () => {
              action.onAction();
              dismiss(id);
            },
          },
        createdAt: Date.now(),
        state: 'entering',
      };

      let overflowToastId: string | null = null;

      setToasts((current) => {
        const visibleToasts = current.filter((toast) => toast.state !== 'exiting');
        if (visibleToasts.length >= MAX_VISIBLE_TOASTS) {
          overflowToastId = visibleToasts[0]?.id ?? null;
        }

        return [...current, nextToast];
      });

      window.requestAnimationFrame(() => {
        setToasts((current) =>
          current.map((toast) =>
            toast.id === id ? { ...toast, state: 'visible' } : toast,
          ),
        );
      });

      const timeoutId = window.setTimeout(() => {
        dismiss(id);
      }, TOAST_DURATIONS[type]);
      timeoutRefs.current.set(id, timeoutId);

      if (overflowToastId) {
        dismiss(overflowToastId);
      }

      return id;
    },
    [dismiss],
  );

  useEffect(() => {
    return () => {
      timeoutRefs.current.forEach((timeoutId) => {
        window.clearTimeout(timeoutId);
      });
      removeTimeoutRefs.current.forEach((timeoutId) => {
        window.clearTimeout(timeoutId);
      });
      timeoutRefs.current.clear();
      removeTimeoutRefs.current.clear();
    };
  }, []);

  const value = useMemo<ToastContextValue>(
    () => ({
      action: (message, options) => enqueue('action', message, options),
      success: (message) => enqueue('success', message),
      error: (message, options) => enqueue('error', message, options),
      dismiss,
    }),
    [dismiss, enqueue],
  );

  return (
    <ToastContext.Provider value={value}>
      {children}
      <ToastViewport toasts={toasts} onDismiss={dismiss} />
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const context = useContext(ToastContext);

  if (!context) {
    throw new Error('useToast must be used within a ToastProvider');
  }

  return context;
}
