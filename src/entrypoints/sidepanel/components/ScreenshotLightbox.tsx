import { useEffect } from 'react';
import type { CapturedStep } from '../../../types/step';
import { Modal } from './Modal';
import { getStepCardAnnotationBounds } from './StepCard';

interface ScreenshotLightboxProps {
  open: boolean;
  steps: CapturedStep[];
  currentIndex: number;
  onClose: () => void;
  onNavigate: (nextIndex: number) => void;
}

export function ScreenshotLightbox({
  open,
  steps,
  currentIndex,
  onClose,
  onNavigate,
}: ScreenshotLightboxProps) {
  useEffect(() => {
    if (!open) {
      return;
    }

    function handleKeyDown(event: KeyboardEvent): void {
      if (event.key === 'ArrowLeft' && currentIndex > 0) {
        onNavigate(currentIndex - 1);
      }

      if (event.key === 'ArrowRight' && currentIndex < steps.length - 1) {
        onNavigate(currentIndex + 1);
      }
    }

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [currentIndex, onNavigate, open, steps.length]);

  const currentStep = steps[currentIndex];
  const imageUrl =
    currentStep?.screenshotDataUrl ?? currentStep?.croppedScreenshotDataUrl ?? null;
  const detailAnnotationBounds = currentStep
    ? getStepCardAnnotationBounds(currentStep).detail
    : null;

  return (
    <Modal
      open={open && !!currentStep}
      onClose={onClose}
      size="xl"
      title={currentStep ? `Step ${currentIndex + 1}` : undefined}
      description={currentStep?.userEditedCaption ?? currentStep?.caption ?? undefined}
    >
      <div className="space-y-4">
        <div className="relative overflow-hidden rounded-[24px] bg-gray-100">
          {imageUrl ? (
            <img
              src={imageUrl}
              alt={`Step ${currentIndex + 1}`}
              className="max-h-[70vh] w-full object-contain"
            />
          ) : (
            <div className="flex min-h-[320px] items-center justify-center text-[13px] text-[var(--snapdoc-text-secondary)]">
              Screenshot unavailable
            </div>
          )}
          {imageUrl && detailAnnotationBounds ? (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute rounded-[4px] border-2 border-amber-400 bg-amber-400/15 shadow-[0_0_0_1px_rgba(251,191,36,0.24)]"
              style={{
                left: `${detailAnnotationBounds.x}%`,
                top: `${detailAnnotationBounds.y}%`,
                width: `${detailAnnotationBounds.width}%`,
                height: `${detailAnnotationBounds.height}%`,
              }}
            />
          ) : null}
        </div>

        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => {
              onNavigate(Math.max(0, currentIndex - 1));
            }}
            disabled={currentIndex === 0}
            className="snap-focus-ring snap-ghost-button rounded-xl border border-[var(--snapdoc-border)] px-4 py-2 text-[13px] font-medium text-[#525252] disabled:cursor-not-allowed disabled:text-[var(--snapdoc-text-muted)]"
          >
            Previous
          </button>
          <p className="snap-type-url">
            {currentIndex + 1} of {steps.length}
          </p>
          <button
            type="button"
            onClick={() => {
              onNavigate(Math.min(steps.length - 1, currentIndex + 1));
            }}
            disabled={currentIndex >= steps.length - 1}
            className="snap-focus-ring snap-ghost-button rounded-xl border border-[var(--snapdoc-border)] px-4 py-2 text-[13px] font-medium text-[#525252] disabled:cursor-not-allowed disabled:text-[var(--snapdoc-text-muted)]"
          >
            Next
          </button>
        </div>
      </div>
    </Modal>
  );
}
