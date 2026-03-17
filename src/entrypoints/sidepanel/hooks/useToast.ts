import { useCallback, useEffect, useRef, useState } from 'react';

export interface ToastState {
  message: string;
  action?: {
    label: string;
    onAction: () => void;
  };
}

export function useToast(durationMs: number = 5000) {
  const [toast, setToast] = useState<ToastState | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const dismissToast = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setToast(null);
  }, []);

  const showToast = useCallback(
    (nextToast: ToastState) => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }

      setToast(nextToast);
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        setToast(null);
      }, durationMs);
    },
    [durationMs],
  );

  useEffect(() => dismissToast, [dismissToast]);

  return { toast, showToast, dismissToast };
}
