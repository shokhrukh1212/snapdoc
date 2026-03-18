import { useCallback, useEffect, useState } from 'react';
import {
  captureSessionItem,
  DEFAULT_CAPTURE_SESSION,
} from '../../../lib/storage';
import type { SnapdocMessage } from '../../../types/messages';
import { useChromeStorage } from './useChromeStorage';

function isSnapdocMessage(value: unknown): value is SnapdocMessage {
  return (
    typeof value === 'object' &&
    value !== null &&
    'type' in value &&
    typeof value.type === 'string'
  );
}

export function useCaptureState() {
  const [session] = useChromeStorage(captureSessionItem, DEFAULT_CAPTURE_SESSION);
  const [lastProjectId, setLastProjectId] = useState<string | null>(null);
  const [captionStatus, setCaptionStatus] = useState<
    'idle' | 'generating' | 'complete' | 'error'
  >('idle');
  const [captionSource, setCaptionSource] = useState<'ai' | 'fallback' | null>(
    null,
  );
  const [captionError, setCaptionError] = useState<string | null>(null);
  const [captureError, setCaptureError] = useState<string | null>(null);

  useEffect(() => {
    const handleMessage = (message: unknown): void => {
      if (!isSnapdocMessage(message)) {
        return;
      }

      if (message.type === 'CAPTURE_STATUS' && message.payload.projectId) {
        setLastProjectId(message.payload.projectId);
      }

      if (message.type === 'CAPTURE_STATUS') {
        setCaptureError(message.payload.errorMessage ?? null);
      }

      if (message.type === 'CAPTION_PROGRESS') {
        setCaptionStatus(message.payload.status);
        setCaptionSource(message.payload.source ?? null);
        setCaptionError(message.payload.error ?? null);
      }
    };

    browser.runtime.onMessage.addListener(handleMessage);

    return () => {
      browser.runtime.onMessage.removeListener(handleMessage);
    };
  }, []);

  const startCapture = useCallback(async () => {
    setCaptionStatus('idle');
    setCaptionSource(null);
    setCaptionError(null);
    setCaptureError(null);
    setLastProjectId(null);
    await browser.runtime.sendMessage({ type: 'START_CAPTURE' });
  }, []);

  const stopCapture = useCallback(async () => {
    await browser.runtime.sendMessage({ type: 'STOP_CAPTURE' });
  }, []);

  return {
    session,
    lastProjectId,
    captionStatus,
    captionSource,
    captionError,
    captureError,
    startCapture,
    stopCapture,
  };
}
