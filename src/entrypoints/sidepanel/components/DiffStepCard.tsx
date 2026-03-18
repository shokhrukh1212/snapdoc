import type { DiffStepStatus } from '../../../types/diff';
import type { CapturedStep } from '../../../types/step';

interface DiffStepCardProps {
  step: CapturedStep;
  stepNumber: number;
  status: DiffStepStatus;
  details?: string;
  onRecapture: (stepId: string) => void;
}

const STATUS_STYLES: Record<
  DiffStepStatus,
  { label: string; className: string }
> = {
  unchanged: {
    label: 'Unchanged',
    className: 'bg-green-100 text-green-700',
  },
  changed: {
    label: 'Changed',
    className: 'bg-yellow-100 text-yellow-700',
  },
  missing: {
    label: 'Missing',
    className: 'bg-red-100 text-red-700',
  },
};

export function DiffStepCard({
  step,
  stepNumber,
  status,
  details,
  onRecapture,
}: DiffStepCardProps) {
  const imageUrl = step.croppedScreenshotDataUrl ?? step.screenshotDataUrl;
  const caption = step.userEditedCaption ?? step.caption ?? 'No caption generated yet';
  const badge = STATUS_STYLES[status];

  return (
    <article className="overflow-hidden rounded-3xl bg-white shadow-sm ring-1 ring-gray-200">
      <div className="relative">
        <div className="absolute top-3 left-3 z-10 rounded-full bg-gray-950 px-3 py-1 text-xs font-semibold text-white">
          Step {stepNumber}
        </div>

        {imageUrl ? (
          <img
            src={imageUrl}
            alt={`Step ${stepNumber}`}
            className="h-auto max-h-56 w-full object-cover"
          />
        ) : (
          <div className="flex h-40 items-center justify-center bg-gray-100 text-sm text-gray-500">
            Screenshot unavailable
          </div>
        )}
      </div>

      <div className="space-y-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className={`rounded-full px-3 py-1 text-xs font-semibold ${badge.className}`}>
            {badge.label}
          </span>
          <span className="truncate text-xs text-gray-500">{step.pageTitle}</span>
        </div>

        <p className="text-sm leading-6 text-gray-800">{caption}</p>

        {details ? (
          <p className="text-sm text-gray-600">{details}</p>
        ) : null}

        <div className="flex items-center justify-between gap-3 text-xs text-gray-500">
          <span className="truncate">{step.url}</span>
          {status === 'changed' || status === 'missing' ? (
            <button
              type="button"
              onClick={() => {
                onRecapture(step.id);
              }}
              className="shrink-0 rounded-xl border border-gray-300 px-3 py-2 text-xs font-medium text-gray-700 transition hover:bg-gray-50"
            >
              Re-capture
            </button>
          ) : null}
        </div>
      </div>
    </article>
  );
}
