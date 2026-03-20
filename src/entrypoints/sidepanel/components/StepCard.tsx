import { useEffect, useMemo, useRef, useState } from 'react';
import { getStepTypeLabel } from '../../../lib/step-presenters';
import type { CapturedStep } from '../../../types/step';

interface StepCardProps {
  step: CapturedStep;
  stepNumber: number;
  onCaptionEdit: (stepId: string, newCaption: string) => void;
  onDelete: (stepId: string) => void;
  onPreview: (stepId: string) => void;
  isDragging?: boolean;
}

export function StepCard({
  step,
  stepNumber,
  onCaptionEdit,
  onDelete,
  onPreview,
  isDragging = false,
}: StepCardProps) {
  const caption = useMemo(
    () => step.userEditedCaption ?? step.caption ?? 'No caption generated yet',
    [step.caption, step.userEditedCaption],
  );
  const [isEditing, setIsEditing] = useState(false);
  const [draftCaption, setDraftCaption] = useState(caption);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (!isEditing) {
      setDraftCaption(caption);
    }
  }, [caption, isEditing]);

  useEffect(() => {
    if (!isEditing || !textareaRef.current) {
      return;
    }

    const textarea = textareaRef.current;
    const caretPosition = textarea.value.length;
    textarea.focus();
    textarea.setSelectionRange(caretPosition, caretPosition);
  }, [isEditing]);

  function saveCaption() {
    const nextCaption = draftCaption.trim();
    setIsEditing(false);

    if (nextCaption && nextCaption !== caption) {
      onCaptionEdit(step.id, nextCaption);
    }
  }

  const imageUrl = step.croppedScreenshotDataUrl ?? step.screenshotDataUrl;
  const stepTypeLabel = getStepTypeLabel(step);

  return (
    <article
      className={`overflow-hidden rounded-[32px] bg-white shadow-sm ring-1 ring-gray-200 transition [content-visibility:auto] [contain-intrinsic-size:420px] ${
        isDragging ? 'scale-[0.99] shadow-lg ring-gray-300' : ''
      }`}
    >
      <div className="relative">
        <div className="absolute top-3 left-3 z-10 rounded-full bg-gray-950 px-3 py-1 text-xs font-semibold text-white">
          Step {stepNumber}
        </div>

        <button
          type="button"
          onClick={() => {
            onDelete(step.id);
          }}
          className="absolute top-3 right-3 z-10 rounded-full bg-white/90 px-3 py-1 text-xs font-medium text-gray-700 shadow-sm transition hover:bg-red-50 hover:text-red-600"
        >
          Delete
        </button>

        {imageUrl ? (
          <button
            type="button"
            onClick={() => {
              onPreview(step.id);
            }}
            className="block w-full bg-gray-100"
          >
            <img
              src={imageUrl}
              alt={`Step ${stepNumber}`}
              loading="lazy"
              decoding="async"
              className="h-auto max-h-80 w-full object-cover transition hover:scale-[1.01]"
            />
          </button>
        ) : (
          <div className="flex h-40 items-center justify-center bg-gray-100 text-sm text-gray-500">
            Screenshot unavailable
          </div>
        )}
      </div>

      <div className="space-y-3 p-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <p className="text-xs font-medium uppercase tracking-[0.18em] text-gray-400">
              {stepTypeLabel}
            </p>
            <span className="rounded-full bg-gray-100 px-2 py-1 text-[11px] font-medium text-gray-600">
              {step.pageTitle}
            </span>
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

        {isEditing ? (
          <textarea
            ref={textareaRef}
            value={draftCaption}
            onChange={(event) => {
              setDraftCaption(event.target.value);
            }}
            onBlur={saveCaption}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault();
                saveCaption();
              }

              if (event.key === 'Escape') {
                event.preventDefault();
                setDraftCaption(caption);
                setIsEditing(false);
              }
            }}
            autoFocus
            rows={3}
            className="w-full resize-none rounded-2xl border border-gray-300 px-3 py-2 text-sm leading-6 text-gray-900 outline-none ring-0 transition focus:border-gray-950"
          />
        ) : (
          <button
            type="button"
            onClick={() => {
              setIsEditing(true);
            }}
            className="w-full rounded-2xl bg-gray-50 px-3 py-3 text-left text-sm leading-6 text-gray-800 transition hover:bg-gray-100"
          >
            {caption}
          </button>
        )}

        <div className="flex items-center justify-between gap-3 text-xs text-gray-500">
          <span className="truncate">{step.url}</span>
          <span className="shrink-0">#{step.index + 1}</span>
        </div>
      </div>
    </article>
  );
}
