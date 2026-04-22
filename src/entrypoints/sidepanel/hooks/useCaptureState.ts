import { useCallback, useEffect, useMemo, useState } from 'react';
import { deriveCapturePageState, type RetainedCaptureSnapshot } from '../../../lib/capture-page-state';
import {
  captureSessionItem,
  DEFAULT_CAPTURE_SESSION,
} from '../../../lib/storage';
import { getUnsupportedPageReason } from '../../../lib/page-support';
import {
  ensureCapturePermissionFromUserGesture,
  ensureOriginPermissionFromUserGesture,
} from '../../../lib/site-permissions';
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
  const [isFinalizingCapture, setIsFinalizingCapture] = useState(false);
  const [finalizedStepCount, setFinalizedStepCount] = useState(0);
  const [retainedSnapshot, setRetainedSnapshot] = useState<RetainedCaptureSnapshot | null>(null);
  const [liveDurationSeconds, setLiveDurationSeconds] = useState(0);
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

        if (message.payload.status === 'capturing' || message.payload.status === 'error') {
          setIsFinalizingCapture(false);
          setFinalizedStepCount(0);
        }

        if (message.payload.status === 'idle' && !message.payload.projectId) {
          setIsFinalizingCapture(false);
          setFinalizedStepCount(0);
          setRetainedSnapshot(null);
        }
      }

      if (message.type === 'CAPTION_PROGRESS') {
        setCaptionStatus(message.payload.status);
        setCaptionSource(message.payload.source ?? null);
        setCaptionError(message.payload.error ?? null);

        if (message.payload.status === 'generating') {
          setIsFinalizingCapture(true);
        }

        if (message.payload.status === 'complete' || message.payload.status === 'error') {
          setIsFinalizingCapture(false);
          setFinalizedStepCount(0);
        }

        if (message.payload.status === 'complete') {
          setRetainedSnapshot(null);
        }
      }
    };

    browser.runtime.onMessage.addListener(handleMessage);

    return () => {
      browser.runtime.onMessage.removeListener(handleMessage);
    };
  }, []);

  useEffect(() => {
    if (session.status !== 'capturing') {
      return;
    }

    setRetainedSnapshot({
      steps: session.steps,
      startedAt: session.startedAt,
    });
  }, [session.startedAt, session.status, session.steps]);

  useEffect(() => {
    if (session.status !== 'capturing' || session.startedAt === null) {
      setLiveDurationSeconds(0);
      return;
    }

    const updateDuration = () => {
      setLiveDurationSeconds(
        Math.max(0, Math.floor((Date.now() - session.startedAt!) / 1000)),
      );
    };

    updateDuration();
    const intervalId = window.setInterval(updateDuration, 1000);

    return () => {
      window.clearInterval(intervalId);
    };
  }, [session.startedAt, session.status]);

  const startCapture = useCallback(async () => {
    setIsFinalizingCapture(false);
    setRetainedSnapshot(null);
    setCaptionStatus('idle');
    setCaptionSource(null);
    setCaptionError(null);
    setCaptureError(null);
    setFinalizedStepCount(0);
    setLiveDurationSeconds(0);
    setLastProjectId(null);

    const [activeTab] = await chrome.tabs.query({
      active: true,
      currentWindow: true,
    });

    const unsupportedReason = getUnsupportedPageReason(activeTab?.url);
    if (unsupportedReason) {
      setCaptureError(unsupportedReason);
      return;
    }

    await ensureCapturePermissionFromUserGesture();
    await ensureOriginPermissionFromUserGesture(
      activeTab?.url,
      'Open a supported website before starting capture.',
    );

    await browser.runtime.sendMessage({ type: 'START_CAPTURE' });
  }, []);

  const stopCapture = useCallback(async () => {
    const stepCount = session.steps.length;
    setRetainedSnapshot(
      stepCount > 0
        ? {
            steps: session.steps,
            startedAt: session.startedAt,
          }
        : null,
    );
    setFinalizedStepCount(stepCount);
    setIsFinalizingCapture(stepCount > 0);
    await browser.runtime.sendMessage({ type: 'STOP_CAPTURE' });
  }, [session.startedAt, session.steps]);

  const capturePageState = useMemo(
    () =>
      deriveCapturePageState({
        session,
        retainedSnapshot,
        isFinalizingCapture,
        captureError,
        captionStatus,
        captionError,
      }),
    [
      captionError,
      captionStatus,
      captureError,
      isFinalizingCapture,
      retainedSnapshot,
      session,
    ],
  );

  return {
    session,
    lastProjectId,
    isFinalizingCapture,
    finalizedStepCount,
    captionStatus,
    captionSource,
    captionError,
    captureError,
    retainedSnapshot,
    liveDurationSeconds,
    displayMode: capturePageState.mode,
    displaySteps: capturePageState.steps,
    displayStepCount: capturePageState.stepCount,
    sessionLogStatusLabel: capturePageState.sessionLogStatusLabel,
    displayErrorMessage: capturePageState.errorMessage,
    startCapture,
    stopCapture,
  };
}
