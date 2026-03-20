import { useEffect } from 'react';
import type { CapturedStep } from '../../../types/step';
import { Modal } from './Modal';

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
    currentStep?.croppedScreenshotDataUrl ?? currentStep?.screenshotDataUrl ?? null;

  return (
    <Modal
      open={open && !!currentStep}
      onClose={onClose}
      size="xl"
      title={currentStep ? `Step ${currentIndex + 1}` : undefined}
      description={currentStep?.userEditedCaption ?? currentStep?.caption ?? undefined}
    >
      <div className="space-y-4">
        <div className="overflow-hidden rounded-[24px] bg-gray-100">
          {imageUrl ? (
            <img
              src={imageUrl}
              alt={`Step ${currentIndex + 1}`}
              className="max-h-[70vh] w-full object-contain"
            />
          ) : (
            <div className="flex min-h-[320px] items-center justify-center text-sm text-gray-500">
              Screenshot unavailable
            </div>
          )}
        </div>

        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => {
              onNavigate(Math.max(0, currentIndex - 1));
            }}
            disabled={currentIndex === 0}
            className="rounded-2xl border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 transition hover:bg-gray-50 disabled:cursor-not-allowed disabled:text-gray-400"
          >
            Previous
          </button>
          <p className="text-sm text-gray-500">
            {currentIndex + 1} of {steps.length}
          </p>
          <button
            type="button"
            onClick={() => {
              onNavigate(Math.min(steps.length - 1, currentIndex + 1));
            }}
            disabled={currentIndex >= steps.length - 1}
            className="rounded-2xl border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 transition hover:bg-gray-50 disabled:cursor-not-allowed disabled:text-gray-400"
          >
            Next
          </button>
        </div>
      </div>
    </Modal>
  );
}
