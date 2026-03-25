import { useEffect, useMemo, useRef } from 'react';
import {
  buildDiffReviewSummary,
  getNextReviewableStepId,
  isReviewableItem,
} from '../../../lib/diff-review';
import { getResolvedCaption } from '../../../lib/step-editor';
import type { DiffReviewItem, DiffReviewSummary, WordDiffPart } from '../../../types/diff';

interface DiffReviewViewProps {
  items: DiffReviewItem[];
  summary?: DiffReviewSummary;
  selectedReviewStepId: string | null;
  onSelectedReviewStepChange: (stepId: string | null) => void;
  onAccept: (stepId: string) => void;
  onReject: (stepId: string) => void;
  onAcceptAll: () => void;
  onRejectAll: () => void;
  onUndo: () => void;
  onApplyChanges: () => void;
  onCancel: () => void;
}

function CheckIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <path
        d="M5 10.5 8.25 13.75 15 7"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function renderWordDiff(parts: WordDiffPart[]) {
  return parts.map((part, index) => {
    if (part.type === 'added') {
      return (
        <span
          key={`${part.type}-${index}`}
          className="rounded bg-emerald-100/80 px-0.5 text-emerald-800 underline decoration-emerald-500 decoration-2 underline-offset-2"
        >
          {part.text}
        </span>
      );
    }

    if (part.type === 'removed') {
      return (
        <span
          key={`${part.type}-${index}`}
          className="rounded bg-red-100/80 px-0.5 text-red-700 line-through decoration-red-500 decoration-2"
        >
          {part.text}
        </span>
      );
    }

    return <span key={`${part.type}-${index}`}>{part.text}</span>;
  });
}

function getImageUrl(item: DiffReviewItem, side: 'before' | 'after'): string | null {
  const step = side === 'before' ? item.before : item.after;
  return step?.croppedScreenshotDataUrl ?? step?.screenshotDataUrl ?? null;
}

function DiffPane({
  label,
  imageUrl,
  tintClassName,
  caption,
  captionDiff,
  useDiff = false,
}: {
  label: string;
  imageUrl: string | null;
  tintClassName: string;
  caption: string;
  captionDiff?: WordDiffPart[];
  useDiff?: boolean;
}) {
  return (
    <div className={`rounded-[12px] border p-3 ${tintClassName}`}>
      <p className="snap-type-badge mb-2">{label}</p>
      <div className="overflow-hidden rounded-[10px] border border-black/5 bg-white">
        {imageUrl ? (
          <img
            src={imageUrl}
            alt={`${label} screenshot`}
            className="h-[180px] w-full object-cover"
            loading="lazy"
            decoding="async"
          />
        ) : (
          <div className="flex h-[180px] items-center justify-center bg-[var(--snapdoc-page-bg)] text-[13px] text-[var(--snapdoc-text-secondary)]">
            Screenshot unavailable
          </div>
        )}
      </div>
      <div className="mt-3 rounded-[10px] bg-white/80 px-3 py-2">
        <p className="snap-type-caption leading-6">
          {useDiff && captionDiff ? renderWordDiff(captionDiff) : caption}
        </p>
      </div>
    </div>
  );
}

export function DiffReviewView({
  items,
  summary: providedSummary,
  selectedReviewStepId,
  onSelectedReviewStepChange,
  onAccept,
  onReject,
  onAcceptAll,
  onRejectAll,
  onUndo,
  onApplyChanges,
  onCancel,
}: DiffReviewViewProps) {
  const summary = useMemo(
    () => providedSummary ?? buildDiffReviewSummary(items),
    [items, providedSummary],
  );
  const cardRefs = useRef(new Map<string, HTMLElement | null>());
  const hasNoChanges = summary.changedCount === 0;
  const allReviewed =
    summary.reviewableCount > 0 && summary.reviewedCount >= summary.reviewableCount;
  const selectedItem =
    items.find((item) => item.stepId === selectedReviewStepId && isReviewableItem(item)) ?? null;
  const matchingStepsLabel = `${summary.totalSteps} step${summary.totalSteps === 1 ? '' : 's'} match`;

  useEffect(() => {
    if (!selectedReviewStepId) {
      return;
    }

    cardRefs.current.get(selectedReviewStepId)?.scrollIntoView({
      block: 'nearest',
      behavior: 'smooth',
    });
  }, [selectedReviewStepId]);

  useEffect(() => {
    function isTypingTarget(target: EventTarget | null): boolean {
      return (
        target instanceof HTMLElement &&
        (target instanceof HTMLInputElement ||
          target instanceof HTMLTextAreaElement ||
          target instanceof HTMLSelectElement ||
          target.isContentEditable)
      );
    }

    function handleKeyDown(event: KeyboardEvent): void {
      if (isTypingTarget(event.target)) {
        return;
      }

      if (event.metaKey || event.ctrlKey) {
        if (event.key.toLowerCase() === 'z') {
          event.preventDefault();
          onUndo();
        }

        return;
      }

      if (hasNoChanges) {
        return;
      }

      if (event.key === 'ArrowDown') {
        event.preventDefault();
        onSelectedReviewStepChange(getNextReviewableStepId(items, selectedReviewStepId, 'next'));
        return;
      }

      if (event.key === 'ArrowUp') {
        event.preventDefault();
        onSelectedReviewStepChange(
          getNextReviewableStepId(items, selectedReviewStepId, 'previous'),
        );
        return;
      }

      if (!selectedItem) {
        return;
      }

      if (event.key.toLowerCase() === 'a') {
        event.preventDefault();
        onAccept(selectedItem.stepId);
        return;
      }

      if (event.key.toLowerCase() === 'r') {
        event.preventDefault();
        onReject(selectedItem.stepId);
        return;
      }

      if (event.key === 'Enter' && allReviewed) {
        event.preventDefault();
        onApplyChanges();
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [
    hasNoChanges,
    allReviewed,
    items,
    onAccept,
    onApplyChanges,
    onReject,
    onSelectedReviewStepChange,
    onUndo,
    selectedItem,
    selectedReviewStepId,
  ]);

  return (
    <section className="space-y-4 rounded-[24px] border border-[var(--snapdoc-border)] bg-white p-5 shadow-[var(--snapdoc-shadow-card)] transition-opacity duration-200 ease-out">
      <div className="space-y-2">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              {hasNoChanges ? (
                <>
                  <span className="flex h-8 w-8 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
                    <CheckIcon className="h-5 w-5" />
                  </span>
                  <h2 className="snap-type-guide-title">No Changes Detected</h2>
                  <span className="inline-flex h-7 items-center rounded-full bg-emerald-100 px-3 text-[12px] font-medium text-emerald-800">
                    {matchingStepsLabel}
                  </span>
                </>
              ) : (
                <>
                  <h2 className="snap-type-guide-title">Changes Detected</h2>
                  <span className="inline-flex h-7 items-center rounded-full bg-amber-100 px-3 text-[12px] font-medium text-amber-800">
                    {summary.changedCount} of {summary.totalSteps} steps changed
                  </span>
                </>
              )}
            </div>
            {hasNoChanges ? (
              <p className="text-[13px] text-[var(--snapdoc-text-secondary)]">
                {`All ${summary.totalSteps} steps match the current page.`}
              </p>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {hasNoChanges ? (
              <button
                type="button"
                onClick={onCancel}
                className="snap-focus-ring snap-primary-button rounded-xl bg-emerald-600 px-4 py-2 text-[13px] font-semibold text-white hover:bg-emerald-700"
              >
                Done
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={allReviewed ? onApplyChanges : onAcceptAll}
                  className={`snap-focus-ring snap-primary-button rounded-xl px-4 py-2 text-[13px] font-semibold text-white ${
                    allReviewed ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-[var(--snapdoc-accent)]'
                  }`}
                >
                  {allReviewed ? 'Apply Changes' : 'Accept All'}
                </button>
                <button
                  type="button"
                  onClick={onRejectAll}
                  className="snap-focus-ring snap-ghost-button rounded-xl border border-[var(--snapdoc-border)] px-4 py-2 text-[13px] font-medium text-[#525252]"
                >
                  Reject All
                </button>
                <button
                  type="button"
                  onClick={onCancel}
                  className="snap-focus-ring text-[13px] font-medium text-[var(--snapdoc-text-secondary)] hover:text-[var(--snapdoc-text-primary)]"
                >
                  Cancel
                </button>
              </>
            )}
          </div>
        </div>

        {!hasNoChanges ? (
          <>
            <p className="text-[12px] font-medium text-[#6B7280]">
              {summary.reviewedCount} of {summary.reviewableCount} changes reviewed
            </p>
            <div className="h-1 w-full overflow-hidden rounded-[2px] bg-[#E5E7EB]">
              <div
                className="h-full rounded-[2px] bg-[var(--snapdoc-accent)] transition-[width] duration-300 ease-out"
                style={{
                  width:
                    summary.reviewableCount === 0
                      ? '100%'
                      : `${(summary.reviewedCount / summary.reviewableCount) * 100}%`,
                }}
              />
            </div>
          </>
        ) : null}
      </div>

      <div className="space-y-3">
        {items.map((item, index) => {
          const isSelected = selectedReviewStepId === item.stepId && isReviewableItem(item);
          const beforeCaption = item.before ? getResolvedCaption(item.before) : '';
          const afterCaption = item.after ? getResolvedCaption(item.after) : '';

          if (item.status === 'unchanged') {
            return (
              <div
                key={item.id}
                className={`flex min-h-12 items-center gap-3 rounded-[12px] border px-4 text-[12px] ${
                  hasNoChanges
                    ? 'border-emerald-200 bg-emerald-50/70 text-emerald-900'
                    : 'border-[var(--snapdoc-border)] bg-[var(--snapdoc-page-bg)] text-[var(--snapdoc-text-muted)]'
                }`}
              >
                <span className="font-semibold">{index + 1}.</span>
                <span className="truncate">{beforeCaption}</span>
                {hasNoChanges ? (
                  <span className="ml-auto inline-flex items-center gap-1 rounded-full bg-white px-2 py-1 text-[11px] font-medium text-emerald-700">
                    <CheckIcon className="h-3.5 w-3.5" />
                    No change
                  </span>
                ) : null}
              </div>
            );
          }

          if (item.status === 'changed') {
            return (
              <article
                key={item.id}
                ref={(element) => {
                  cardRefs.current.set(item.stepId, element);
                }}
                className={`rounded-[16px] border border-amber-200 bg-white shadow-[var(--snapdoc-shadow-card)] ${
                  isSelected ? 'outline outline-2 outline-offset-2 outline-blue-600' : ''
                }`}
              >
                <div className="flex">
                  <span className="w-[3px] shrink-0 rounded-l-[16px] bg-amber-400" />
                  <div className="flex-1 space-y-4 p-4">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <p className="text-[13px] font-semibold text-[var(--snapdoc-text-primary)]">
                          Step {index + 1}
                        </p>
                        <p className="snap-type-url">
                          Needs review
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            onAccept(item.stepId);
                          }}
                          className="snap-focus-ring rounded-xl bg-emerald-600 px-3 py-2 text-[13px] font-semibold text-white transition hover:bg-emerald-700"
                        >
                          Accept
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onReject(item.stepId);
                          }}
                          className="snap-focus-ring rounded-xl bg-red-600 px-3 py-2 text-[13px] font-semibold text-white transition hover:bg-red-700"
                        >
                          Reject
                        </button>
                      </div>
                    </div>

                    <div className="grid gap-4 md:grid-cols-[1fr_auto_1fr]">
                      <DiffPane
                        label="Before"
                        imageUrl={getImageUrl(item, 'before')}
                        tintClassName="border-red-200 bg-red-50/70"
                        caption={beforeCaption}
                      />
                      <div className="hidden items-center justify-center md:flex">
                        <div className="h-full w-px bg-[var(--snapdoc-border)]" />
                      </div>
                      <DiffPane
                        label="After"
                        imageUrl={getImageUrl(item, 'after')}
                        tintClassName="border-emerald-200 bg-emerald-50/70"
                        caption={afterCaption}
                        captionDiff={item.captionDiff}
                        useDiff
                      />
                    </div>
                  </div>
                </div>
              </article>
            );
          }

          if (item.status === 'new') {
            return (
              <article
                key={item.id}
                ref={(element) => {
                  cardRefs.current.set(item.stepId, element);
                }}
                className={`rounded-[16px] border border-emerald-200 bg-white shadow-[var(--snapdoc-shadow-card)] ${
                  isSelected ? 'outline outline-2 outline-offset-2 outline-blue-600' : ''
                }`}
              >
                <div className="flex">
                  <span className="w-[3px] shrink-0 rounded-l-[16px] bg-emerald-500" />
                  <div className="flex-1 space-y-4 p-4">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2">
                        <p className="text-[13px] font-semibold text-[var(--snapdoc-text-primary)]">
                          New Step
                        </p>
                        <span className="inline-flex h-6 items-center rounded-full bg-emerald-100 px-2 text-[11px] font-medium uppercase tracking-[0.05em] text-emerald-700">
                          New Step
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            onAccept(item.stepId);
                          }}
                          className="snap-focus-ring rounded-xl bg-emerald-600 px-3 py-2 text-[13px] font-semibold text-white transition hover:bg-emerald-700"
                        >
                          Include
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onReject(item.stepId);
                          }}
                          className="snap-focus-ring rounded-xl bg-gray-200 px-3 py-2 text-[13px] font-semibold text-[#525252] transition hover:bg-gray-300"
                        >
                          Skip
                        </button>
                      </div>
                    </div>

                    <DiffPane
                      label="After"
                      imageUrl={getImageUrl(item, 'after')}
                      tintClassName="border-emerald-200 bg-emerald-50/70"
                      caption={afterCaption}
                    />
                  </div>
                </div>
              </article>
            );
          }

          return (
            <article
              key={item.id}
              ref={(element) => {
                cardRefs.current.set(item.stepId, element);
              }}
              className={`rounded-[16px] border border-red-200 bg-white/70 opacity-60 shadow-[var(--snapdoc-shadow-card)] ${
                isSelected ? 'outline outline-2 outline-offset-2 outline-blue-600' : ''
              }`}
            >
              <div className="flex">
                <span className="w-[3px] shrink-0 rounded-l-[16px] bg-red-500" />
                <div className="flex-1 space-y-4 p-4">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <p className="text-[13px] font-semibold text-[var(--snapdoc-text-primary)]">
                        Removed Step
                      </p>
                      <p className="snap-type-url">{beforeCaption}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          onReject(item.stepId);
                        }}
                        className="snap-focus-ring rounded-xl bg-gray-200 px-3 py-2 text-[13px] font-semibold text-[#525252] transition hover:bg-gray-300"
                      >
                        Keep
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onAccept(item.stepId);
                        }}
                        className="snap-focus-ring rounded-xl bg-red-600 px-3 py-2 text-[13px] font-semibold text-white transition hover:bg-red-700"
                      >
                        Remove
                      </button>
                    </div>
                  </div>

                  <DiffPane
                    label="Before"
                    imageUrl={getImageUrl(item, 'before')}
                    tintClassName="border-red-200 bg-red-50/70"
                    caption={beforeCaption}
                  />
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
