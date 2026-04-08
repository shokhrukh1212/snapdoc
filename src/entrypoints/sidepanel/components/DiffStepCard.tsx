import type { CSSProperties } from 'react';
import { getStepTypeLabel } from '../../../lib/step-presenters';
import type { ChangeType, DiffDiagnostics, DiffStepStatus } from '../../../types/diff';
import type { CapturedStep } from '../../../types/step';

interface DiffStepCardProps {
  step: CapturedStep;
  stepNumber: number;
  status: DiffStepStatus;
  details?: string;
  changeTypes?: ChangeType[];
  changeSummary?: string | null;
  matchConfidence?: number | null;
  diagnostics?: DiffDiagnostics;
  onPreview: (stepId: string) => void;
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
    label: 'Removed',
    className: 'bg-red-100 text-red-700',
  },
  'permission-required': {
    label: 'Permission required',
    className: 'bg-blue-100 text-blue-700',
  },
};

/** Derive a concise status label from structured changeTypes when available. */
function getPrimaryStatusLabel(
  status: DiffStepStatus,
  changeTypes: ChangeType[] | undefined,
): string {
  if (status === 'missing') return 'Removed';
  if (status === 'unchanged') return 'Unchanged';
  if (status === 'permission-required') return 'Permission required';

  if (!changeTypes || changeTypes.length === 0) return 'Changed';

  // Priority ordering for the primary badge
  if (changeTypes.includes('removed')) return 'Removed';
  if (changeTypes.includes('replaced')) return 'Replaced';
  if (changeTypes.includes('text_changed') && changeTypes.includes('moved')) return 'Text & Moved';
  if (changeTypes.includes('text_changed')) return 'Text changed';
  if (changeTypes.includes('moved')) return 'Moved';
  if (changeTypes.includes('context_changed')) return 'Context changed';
  if (changeTypes.includes('attribute_changed')) return 'Attribute changed';
  if (changeTypes.includes('structure_changed')) return 'Structure changed';

  return 'Changed';
}

function buildOverlayStyle(
  step: CapturedStep,
  details: string | undefined,
  diagnostics: DiffDiagnostics | undefined,
): {
  show: boolean;
  original: CSSProperties;
  current: CSSProperties;
} {
  if (!details || !diagnostics || diagnostics.currentTop === null || diagnostics.currentLeft === null) {
    return {
      show: false,
      original: {},
      current: {},
    };
  }

  const topOffset = Math.min(step.elementMetadata.boundingRect.top, 40);
  const leftOffset = Math.min(step.elementMetadata.boundingRect.left, 40);
  const deltaTop = diagnostics.currentTop - diagnostics.originalTop;
  const deltaLeft = diagnostics.currentLeft - diagnostics.originalLeft;
  const highConfidence = Math.abs(deltaTop) <= 160 && Math.abs(deltaLeft) <= 160;

  if (!highConfidence) {
    return {
      show: false,
      original: {},
      current: {},
    };
  }

  const boxWidth = Math.max(step.elementMetadata.boundingRect.width, 44);
  const boxHeight = Math.max(step.elementMetadata.boundingRect.height, 32);

  return {
    show: true,
    original: {
      top: `${topOffset}px`,
      left: `${leftOffset}px`,
      width: `${boxWidth}px`,
      height: `${boxHeight}px`,
    },
    current: {
      top: `${Math.max(8, topOffset + deltaTop)}px`,
      left: `${Math.max(8, leftOffset + deltaLeft)}px`,
      width: `${boxWidth}px`,
      height: `${boxHeight}px`,
    },
  };
}

export function DiffStepCard({
  step,
  stepNumber,
  status,
  details,
  changeTypes,
  changeSummary,
  matchConfidence,
  diagnostics,
  onPreview,
  onRecapture,
}: DiffStepCardProps) {
  const imageUrl = step.croppedScreenshotDataUrl ?? step.screenshotDataUrl;
  const caption = step.userEditedCaption ?? step.caption ?? 'No caption generated yet';
  const primaryLabel = getPrimaryStatusLabel(status, changeTypes);
  const badge = STATUS_STYLES[status];
  const stepTypeLabel = getStepTypeLabel(step);
  const overlay = buildOverlayStyle(step, details, diagnostics);

  // Use changeSummary if available, otherwise fall back to details
  const displayedDetails = changeSummary || details;

  const isLowConfidence =
    matchConfidence !== null &&
    matchConfidence !== undefined &&
    matchConfidence < 0.60 &&
    status === 'changed';

  return (
    <article className="overflow-hidden rounded-[32px] bg-white shadow-sm ring-1 ring-gray-200 [content-visibility:auto] [contain-intrinsic-size:380px]">
      <div className="relative">
        <div className="absolute top-3 left-3 z-10 rounded-full bg-gray-950 px-3 py-1 text-xs font-semibold text-white">
          Step {stepNumber}
        </div>

        {imageUrl ? (
          <button
            type="button"
            onClick={() => {
              onPreview(step.id);
            }}
            className="relative block w-full bg-gray-100"
          >
            <img
              src={imageUrl}
              alt={`Step ${stepNumber}`}
              loading="lazy"
              decoding="async"
              className="h-auto max-h-80 w-full object-cover transition hover:scale-[1.01]"
            />
            {overlay.show ? (
              <>
                <span
                  className="pointer-events-none absolute border-2 border-red-500"
                  style={overlay.original}
                />
                <span
                  className="pointer-events-none absolute border-2 border-green-500"
                  style={overlay.current}
                />
              </>
            ) : null}
          </button>
        ) : (
          <div className="flex h-40 items-center justify-center bg-gray-100 text-sm text-gray-500">
            Screenshot unavailable
          </div>
        )}
      </div>

      <div className="space-y-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`rounded-full px-3 py-1 text-xs font-semibold ${badge.className}`}>
              {primaryLabel}
            </span>
            <span className="rounded-full bg-gray-100 px-2 py-1 text-[11px] text-gray-600">
              {stepTypeLabel}
            </span>
            {isLowConfidence ? (
              <span className="rounded-full bg-amber-50 px-2 py-1 text-[11px] text-amber-700">
                Low confidence
              </span>
            ) : null}
          </div>
          <button
            type="button"
            onClick={() => {
              onPreview(step.id);
            }}
            className="text-xs font-medium text-gray-500 transition hover:text-gray-900"
          >
            Zoom
          </button>
        </div>

        <p className="text-sm leading-6 text-gray-800">{caption}</p>

        {displayedDetails ? (
          <p className="text-sm text-gray-600">{displayedDetails}</p>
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
