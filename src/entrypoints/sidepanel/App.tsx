import { useEffect, useState } from 'react';
import type { SnapdocMessage } from '../../types/messages';

type CaptureState = {
  status: 'idle' | 'capturing' | 'processing' | 'editing' | 'error';
  stepCount: number;
  errorMessage: string | null;
  captionStatus: 'idle' | 'generating' | 'complete' | 'error';
  captionSource: 'ai' | 'fallback' | null;
  captionError: string | null;
};

const INITIAL_STATE: CaptureState = {
  status: 'idle',
  stepCount: 0,
  errorMessage: null,
  captionStatus: 'idle',
  captionSource: null,
  captionError: null,
};

function isSnapdocMessage(value: unknown): value is SnapdocMessage {
  return (
    typeof value === 'object' &&
    value !== null &&
    'type' in value &&
    typeof value.type === 'string'
  );
}

export function App() {
  const [state, setState] = useState<CaptureState>(INITIAL_STATE);
  const [pendingAction, setPendingAction] = useState<'start' | 'stop' | null>(null);

  useEffect(() => {
    const handleMessage = (message: unknown): void => {
      if (!isSnapdocMessage(message)) {
        return;
      }

      switch (message.type) {
        case 'CAPTURE_STATUS':
          setPendingAction(null);
          setState((current) => ({
            ...current,
            status: message.payload.status,
            stepCount: message.payload.stepCount,
            errorMessage: message.payload.errorMessage ?? null,
          }));
          break;

        case 'CAPTION_PROGRESS':
          setState((current) => ({
            ...current,
            captionStatus: message.payload.status,
            captionSource: message.payload.source ?? current.captionSource,
            captionError: message.payload.error ?? null,
          }));
          break;

        default:
          break;
      }
    };

    browser.runtime.onMessage.addListener(handleMessage);

    return () => {
      browser.runtime.onMessage.removeListener(handleMessage);
    };
  }, []);

  async function startCapture(): Promise<void> {
    setPendingAction('start');
    setState((current) => ({
      ...current,
      errorMessage: null,
      captionStatus: 'idle',
      captionSource: null,
      captionError: null,
    }));

    try {
      await browser.runtime.sendMessage({ type: 'START_CAPTURE' });
    } catch (error) {
      setPendingAction(null);
      setState((current) => ({
        ...current,
        errorMessage:
          error instanceof Error ? error.message : 'Failed to start capture',
      }));
    }
  }

  async function stopCapture(): Promise<void> {
    setPendingAction('stop');

    try {
      await browser.runtime.sendMessage({ type: 'STOP_CAPTURE' });
      setPendingAction(null);
    } catch (error) {
      setPendingAction(null);
      setState((current) => ({
        ...current,
        errorMessage:
          error instanceof Error ? error.message : 'Failed to stop capture',
      }));
    }
  }

  const isCapturing = state.status === 'capturing' || state.status === 'processing';

  return (
    <div className="min-h-screen bg-gray-50 p-4 text-gray-900">
      <div className="mx-auto flex max-w-md flex-col gap-4 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-gray-200">
        <div>
          <h1 className="text-2xl font-bold">Snapdoc</h1>
          <p className="mt-1 text-sm text-gray-600">
            Phase 4 test panel for capture and AI captions.
          </p>
        </div>

        <div className="rounded-xl bg-gray-100 p-3 text-sm">
          <p>
            <span className="font-medium">Capture status:</span>{' '}
            {pendingAction === 'start'
              ? 'starting'
              : pendingAction === 'stop'
                ? 'stopping'
                : state.status}
          </p>
          <p className="mt-1">
            <span className="font-medium">Steps captured:</span> {state.stepCount}
          </p>
          <p className="mt-1">
            <span className="font-medium">Caption status:</span> {state.captionStatus}
            {state.captionSource ? ` (${state.captionSource})` : ''}
          </p>
        </div>

        <div className="flex gap-3">
          <button
            type="button"
            onClick={() => {
              void startCapture();
            }}
            disabled={isCapturing || pendingAction !== null}
            className="flex-1 rounded-xl bg-gray-900 px-4 py-3 text-sm font-medium text-white disabled:cursor-not-allowed disabled:bg-gray-400"
          >
            Start Capture
          </button>
          <button
            type="button"
            onClick={() => {
              void stopCapture();
            }}
            disabled={!isCapturing || pendingAction !== null}
            className="flex-1 rounded-xl bg-white px-4 py-3 text-sm font-medium text-gray-900 ring-1 ring-gray-300 disabled:cursor-not-allowed disabled:text-gray-400"
          >
            Stop Capture
          </button>
        </div>

        <div className="rounded-xl border border-dashed border-gray-300 p-3 text-xs text-gray-600">
          <p>1. Click Start Capture.</p>
          <p>2. Interact with the target webpage.</p>
          <p>3. Return here and click Stop Capture.</p>
          <p>4. Wait for caption status to become complete.</p>
        </div>

        {state.errorMessage ? (
          <div className="rounded-xl bg-red-50 p-3 text-sm text-red-700">
            {state.errorMessage}
          </div>
        ) : null}

        {state.captionError ? (
          <div className="rounded-xl bg-amber-50 p-3 text-sm text-amber-700">
            {state.captionError}
          </div>
        ) : null}
      </div>
    </div>
  );
}
