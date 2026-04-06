import type { CaptureSession } from '../../../lib/storage';
import { TRUST_CAPTURE_SUMMARY } from '../../../lib/trust-copy';

interface CaptureControlsProps {
  status: CaptureSession['status'];
  stepCount: number;
  isFinalizingCapture: boolean;
  captionStatus: 'idle' | 'generating' | 'complete' | 'error';
  captionSource: 'ai' | 'fallback' | null;
  recentActionLabels: string[];
  onStart: () => void;
  onStop: () => void;
}

export function CaptureControls({
  status,
  stepCount,
  isFinalizingCapture,
  captionStatus,
  captionSource,
  recentActionLabels,
  onStart,
  onStop,
}: CaptureControlsProps) {
  const isProcessing =
    isFinalizingCapture ||
    captionStatus === 'generating';
  const isCapturing =
    status === 'capturing' || (status === 'processing' && !isProcessing);
  const isBusy = isProcessing;
  const hasCapturedSteps = stepCount > 0;
  const liveStatusTitle = isProcessing
    ? hasCapturedSteps
      ? `Preparing ${stepCount} captured step${stepCount === 1 ? '' : 's'}`
      : 'Finalizing your guide'
    : isCapturing
      ? `Captured ${stepCount} step${stepCount === 1 ? '' : 's'}`
      : 'No active capture';
  const liveStatusCopy = isProcessing
    ? hasCapturedSteps
      ? `Snapdoc is saving this capture and generating captions${captionSource ? ` with ${captionSource}` : ''}. The editor opens automatically when it is ready.`
      : `Snapdoc is wrapping up this capture${captionSource ? ` and generating captions with ${captionSource}` : ''}. The editor opens automatically when it is ready.`
    : isCapturing
      ? TRUST_CAPTURE_SUMMARY
      : 'Start a new capture and Snapdoc will begin counting steps from zero.';

  return (
    <div className="rounded-[24px] border border-[var(--snapdoc-border)] bg-[var(--snapdoc-card-bg)] p-5 shadow-[var(--snapdoc-shadow-card)]">
      <div className="flex flex-col gap-4">
        <div className="space-y-1.5 text-center">
          <p className="snap-type-badge">
            Capture Session
          </p>
          <h2 className="snap-type-guide-title">
            {isProcessing
              ? 'Saving your guide'
              : isCapturing
                ? 'Capturing your workflow'
                : 'Ready to start'}
          </h2>
          <p className="text-[13px] text-[var(--snapdoc-text-secondary)]">
            {isProcessing
              ? 'Your capture is complete. Snapdoc is packaging the guide and will open the editor automatically.'
              : isCapturing
                ? 'Keep working in the current tab. Snapdoc saves each meaningful action as it happens.'
                : 'Press Start, perform the flow once, then come back here to review the guide.'}
          </p>
        </div>

        <div
          className={`rounded-[16px] px-4 py-3.5 text-center ring-1 ${
            isProcessing
              ? 'bg-blue-50 ring-blue-200'
              : 'bg-amber-50 ring-amber-200'
          }`}
        >
          <p className={`snap-type-badge ${isProcessing ? 'text-blue-700' : 'text-amber-700'}`}>
            {isProcessing ? 'Working now' : 'Live status'}
          </p>
          <p
            className={`mt-1.5 text-lg font-semibold transition ${
              isProcessing ? 'text-blue-950' : 'text-amber-950'
            }`}
          >
            {liveStatusTitle}
          </p>
          <p className={`mt-1 text-[13px] ${isProcessing ? 'text-blue-800' : 'text-amber-800'}`}>
            {liveStatusCopy}
          </p>
        </div>

        <div className="relative mx-auto">
          {isCapturing ? (
            <span className="absolute inset-0 animate-ping rounded-lg bg-red-200/70" />
          ) : null}
          {isProcessing ? (
            <span className="absolute inset-0 animate-pulse rounded-lg bg-blue-200/70" />
          ) : null}

          <button
            type="button"
            onClick={isCapturing ? onStop : onStart}
            disabled={isBusy}
            className={`snap-focus-ring relative inline-flex min-h-11 items-center justify-center rounded-lg px-6 text-[13px] font-semibold text-white transition ${
              isProcessing
                ? 'bg-blue-600'
                : isCapturing
                ? 'bg-red-600 hover:bg-red-500'
                : 'bg-gray-950 hover:bg-gray-800'
            } disabled:cursor-wait disabled:bg-blue-400`}
          >
            {isProcessing
              ? 'Preparing editor...'
              : isCapturing
                ? 'Stop Capture'
                : 'Start Capture'}
          </button>
        </div>

        {recentActionLabels.length > 0 ? (
          <div className="rounded-[16px] border border-[var(--snapdoc-border)] bg-[var(--snapdoc-hover-bg)] px-4 py-3.5">
            <p className="snap-type-badge">
              Recent actions
            </p>
            <div className="mt-2.5 space-y-1.5">
              {recentActionLabels.map((label) => (
                <div
                  key={label}
                  className="rounded-[10px] bg-[var(--snapdoc-card-bg)] px-3 py-2 text-[13px] text-[var(--snapdoc-text-primary)] ring-1 ring-[var(--snapdoc-border)]"
                >
                  {label}
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
