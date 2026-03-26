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
    <div className="rounded-[28px] bg-white p-6 shadow-sm ring-1 ring-gray-200">
      <div className="flex flex-col gap-5">
        <div className="space-y-2 text-center">
          <p className="text-sm font-medium uppercase tracking-[0.2em] text-gray-400">
            Capture Session
          </p>
          <h2 className="text-2xl font-semibold text-gray-900">
            {isProcessing
              ? 'Saving your guide'
              : isCapturing
                ? 'Capturing your workflow'
                : 'Ready to start'}
          </h2>
          <p className="text-sm leading-6 text-gray-600">
            {isProcessing
              ? 'Your capture is complete. Snapdoc is packaging the guide and will open the editor automatically.'
              : isCapturing
                ? 'Keep working in the current tab. Snapdoc saves each meaningful action as it happens.'
                : 'Press Start, perform the flow once, then come back here to review the guide.'}
          </p>
        </div>

        <div
          className={`rounded-[24px] px-4 py-4 text-center ring-1 ${
            isProcessing
              ? 'bg-blue-50 ring-blue-200'
              : 'bg-amber-50 ring-amber-200'
          }`}
        >
          <p className="text-xs font-medium uppercase tracking-[0.16em] text-amber-700">
            {isProcessing ? 'Working now' : 'Live status'}
          </p>
          <p
            className={`mt-2 text-2xl font-semibold transition ${
              isProcessing ? 'text-blue-950' : 'text-amber-950'
            }`}
          >
            {liveStatusTitle}
          </p>
          <p className={`mt-2 text-sm ${isProcessing ? 'text-blue-800' : 'text-amber-800'}`}>
            {liveStatusCopy}
          </p>
        </div>

        <div className="relative mx-auto">
          {isCapturing ? (
            <span className="absolute inset-0 animate-ping rounded-full bg-red-200/70" />
          ) : null}
          {isProcessing ? (
            <span className="absolute inset-0 animate-pulse rounded-full bg-blue-200/70" />
          ) : null}

          <button
            type="button"
            onClick={isCapturing ? onStop : onStart}
            disabled={isBusy}
            className={`relative min-w-44 rounded-full px-6 py-4 text-base font-semibold text-white transition ${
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
          <div className="rounded-[24px] border border-gray-200 bg-gray-50 px-4 py-4">
            <p className="text-xs font-medium uppercase tracking-[0.16em] text-gray-500">
              Recent actions
            </p>
            <div className="mt-3 space-y-2">
              {recentActionLabels.map((label) => (
                <div
                  key={label}
                  className="rounded-2xl bg-white px-3 py-2 text-sm text-gray-700 ring-1 ring-gray-200"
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
