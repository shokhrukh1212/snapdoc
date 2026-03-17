import type { CaptureSession } from '../../../lib/storage';

interface CaptureControlsProps {
  status: CaptureSession['status'];
  stepCount: number;
  onStart: () => void;
  onStop: () => void;
}

export function CaptureControls({
  status,
  stepCount,
  onStart,
  onStop,
}: CaptureControlsProps) {
  const isCapturing = status === 'capturing' || status === 'processing';
  const isBusy = status === 'processing';

  return (
    <div className="rounded-3xl bg-white p-6 shadow-sm ring-1 ring-gray-200">
      <div className="flex flex-col items-center gap-5 text-center">
        <div className="space-y-2">
          <p className="text-sm font-medium uppercase tracking-[0.2em] text-gray-400">
            Capture Session
          </p>
          <h2 className="text-2xl font-semibold text-gray-900">
            {isCapturing ? 'Capturing your workflow' : 'Ready to start'}
          </h2>
          <p className="text-sm leading-6 text-gray-600">
            {isCapturing
              ? 'Interact with the active tab normally. Each meaningful click is saved.'
              : 'Start capture, switch to your target app, and work through the flow once.'}
          </p>
        </div>

        {stepCount > 0 ? (
          <div className="rounded-full bg-amber-100 px-4 py-1 text-sm font-medium text-amber-900">
            {stepCount} step{stepCount === 1 ? '' : 's'} captured
          </div>
        ) : null}

        <div className="relative">
          {isCapturing ? (
            <span className="absolute inset-0 animate-ping rounded-full bg-red-200/70" />
          ) : null}

          <button
            type="button"
            onClick={isCapturing ? onStop : onStart}
            disabled={isBusy}
            className={`relative min-w-44 rounded-full px-6 py-4 text-base font-semibold text-white transition ${
              isCapturing
                ? 'bg-red-600 hover:bg-red-500'
                : 'bg-gray-950 hover:bg-gray-800'
            } disabled:cursor-not-allowed disabled:bg-gray-400`}
          >
            {isCapturing ? 'Stop Capture' : 'Start Capture'}
          </button>
        </div>
      </div>
    </div>
  );
}
