import { useEffect, useState } from 'react';
import type { MessageOfType, SnapdocMessage } from '../../../types/messages';
import type { CapturedStep } from '../../../types/step';

interface RecaptureFlowProps {
  projectId: string;
  step: CapturedStep;
  onCancel: () => void;
  onComplete: (stepId: string) => void;
}

function waitForTabLoad(tabId: number, timeoutMs = 15_000): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      chrome.tabs.onUpdated.removeListener(listener);
      reject(new Error('Timed out waiting for the page to load'));
    }, timeoutMs);

    const listener = (
      updatedTabId: number,
      changeInfo: chrome.tabs.TabChangeInfo,
    ) => {
      if (updatedTabId === tabId && changeInfo.status === 'complete') {
        clearTimeout(timer);
        chrome.tabs.onUpdated.removeListener(listener);
        resolve();
      }
    };

    chrome.tabs.onUpdated.addListener(listener);
  });
}

function isRecaptureMessage(
  value: unknown,
  projectId: string,
  stepId: string,
): value is MessageOfType<'RECAPTURE_COMPLETE'> {
  return (
    typeof value === 'object' &&
    value !== null &&
    'type' in value &&
    value.type === 'RECAPTURE_COMPLETE' &&
    'payload' in value &&
    typeof value.payload === 'object' &&
    value.payload !== null &&
    'projectId' in value.payload &&
    value.payload.projectId === projectId &&
    'stepId' in value.payload &&
    value.payload.stepId === stepId
  );
}

export function RecaptureFlow({
  projectId,
  step,
  onCancel,
  onComplete,
}: RecaptureFlowProps) {
  const [status, setStatus] = useState('Preparing the page for re-capture...');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    const handleMessage = (message: unknown): void => {
      if (!isRecaptureMessage(message, projectId, step.id)) {
        return;
      }

      if (message.payload.success) {
        setStatus('Step updated');
        onComplete(step.id);
        return;
      }

      setError(message.payload.error ?? 'Re-capture failed');
    };

    const start = async (): Promise<void> => {
      try {
        const [activeTab] = await chrome.tabs.query({
          active: true,
          currentWindow: true,
        });

        if (!activeTab || typeof activeTab.id !== 'number') {
          throw new Error('No active tab available for re-capture');
        }

        const sameUrl = activeTab.url === step.url && activeTab.status === 'complete';

        await chrome.tabs.update(activeTab.id, { url: step.url });

        if (!sameUrl) {
          await waitForTabLoad(activeTab.id);
        }

        if (cancelled) {
          return;
        }

        setStatus('Navigate to the page and click the replacement element');

        const message: SnapdocMessage = {
          type: 'START_RECAPTURE',
          payload: {
            projectId,
            stepId: step.id,
            tabId: activeTab.id,
          },
        };

        await browser.runtime.sendMessage(message);
      } catch (startError) {
        setError(
          startError instanceof Error
            ? startError.message
            : 'Failed to start re-capture',
        );
      }
    };

    browser.runtime.onMessage.addListener(handleMessage);
    void start();

    return () => {
      cancelled = true;
      browser.runtime.onMessage.removeListener(handleMessage);
    };
  }, [onComplete, projectId, step.id, step.url]);

  async function handleCancel(): Promise<void> {
    await browser.runtime.sendMessage({ type: 'STOP_RECAPTURE' });
    onCancel();
  }

  return (
    <section className="rounded-3xl bg-white p-5 shadow-sm ring-1 ring-gray-200">
      <div className="space-y-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-[0.18em] text-gray-400">
            Re-capture
          </p>
          <h2 className="mt-2 text-lg font-semibold text-gray-900">
            Replace Step {step.index + 1}
          </h2>
        </div>

        <div className="rounded-2xl bg-gray-50 p-4 text-sm leading-6 text-gray-700">
          <p>{step.userEditedCaption ?? step.caption ?? 'No caption generated yet'}</p>
          <p className="mt-2 break-all text-xs text-gray-500">{step.url}</p>
        </div>

        <div className="flex items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <span className="inline-flex h-2.5 w-2.5 animate-pulse rounded-full bg-amber-500" />
          <span>{status}</span>
        </div>

        {error ? (
          <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
          </div>
        ) : null}

        <button
          type="button"
          onClick={() => {
            void handleCancel();
          }}
          className="rounded-2xl border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 transition hover:bg-gray-50"
        >
          Cancel
        </button>
      </div>
    </section>
  );
}
