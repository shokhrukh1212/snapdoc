import { useEffect, useMemo, useRef } from 'react';
import {
  buildDiffReviewSummary,
  getNextReviewableStepId,
  isReviewableItem,
} from '../../../lib/diff-review';
import { getResolvedCaption } from '../../../lib/step-editor';
import type {
  DiffAfterPreviewFailureReason,
  DiffPrimaryType,
  DiffReviewItem,
  DiffReviewSummary,
  WordDiffPart,
} from '../../../types/diff';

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
  onRetryAllScreenshots?: () => void;
  onRetryStepScreenshot?: (stepId: string) => void;
  disableAcceptAll?: boolean;
  disableApplyChanges?: boolean;
  isRetryingScreenshots?: boolean;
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
  if (side === 'after' && item.afterPreviewStatus === 'unavailable') {
    return null;
  }
  const step = side === 'before' ? item.before : item.after;
  return step?.croppedScreenshotDataUrl ?? step?.screenshotDataUrl ?? null;
}

const PRIMARY_BADGE: Partial<Record<DiffPrimaryType, { label: string; className: string }>> = {
  title_changed: { label: 'Title changed', className: 'bg-amber-100 text-amber-800' },
  status_changed: { label: 'Status changed', className: 'bg-blue-100 text-blue-800' },
  assignee_removed: { label: 'Assignee removed', className: 'bg-red-100 text-red-800' },
  assignee_changed: { label: 'Assignee changed', className: 'bg-orange-100 text-orange-800' },
  button_changed: { label: 'Button changed', className: 'bg-amber-100 text-amber-800' },
  field_changed: { label: 'Field changed', className: 'bg-amber-100 text-amber-800' },
  removed: { label: 'Removed', className: 'bg-red-100 text-red-800' },
  replaced: { label: 'Replaced', className: 'bg-orange-100 text-orange-800' },
  context_changed: { label: 'Context changed', className: 'bg-sky-100 text-sky-800' },
  text_changed: { label: 'Text changed', className: 'bg-amber-100 text-amber-800' },
  invalid: { label: 'Invalid', className: 'bg-gray-100 text-gray-700' },
};

function PrimaryBadge({ primary }: { primary: DiffReviewItem['primary'] }) {
  if (!primary || !(primary in PRIMARY_BADGE)) return null;
  const badge = PRIMARY_BADGE[primary]!;
  return (
    <span
      className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium ${badge.className}`}
    >
      {badge.label}
    </span>
  );
}

/** Confidence indicator shown when match confidence is below high threshold. */
function ConfidenceWarning({ confidence }: { confidence: number | null | undefined }) {
  if (confidence === null || confidence === undefined || confidence >= 0.60) return null;

  const pct = Math.round(confidence * 100);
  return (
    <p className="mt-1 flex items-center gap-1 text-[11px] text-amber-700">
      <svg viewBox="0 0 16 16" fill="currentColor" className="h-3 w-3 shrink-0" aria-hidden="true">
        <path d="M8 1a7 7 0 1 0 0 14A7 7 0 0 0 8 1zm-.75 4a.75.75 0 0 1 1.5 0v3.5a.75.75 0 0 1-1.5 0V5zm.75 6.5a.875.875 0 1 1 0-1.75.875.875 0 0 1 0 1.75z" />
      </svg>
      Match confidence: {pct}% — manual review recommended
    </p>
  );
}

function formatAfterPreviewFailureReason(
  reason: DiffAfterPreviewFailureReason | null | undefined,
): string | null {
  switch (reason) {
    case 'container_not_found':
      return 'Could not locate the surrounding card for the updated UI.';
    case 'slot_not_found':
      return 'Could not locate the updated semantic slot on the page.';
    case 'selector_miss':
      return 'Could not re-resolve the updated element from the page.';
    case 'capture_failed':
      return 'Snapdoc found the change, but the screenshot capture failed.';
    case 'navigation_failed':
      return 'Snapdoc could not load the page needed for this screenshot.';
    default:
      return null;
  }
}

function DiffPane({
  label,
  imageUrl,
  tintClassName,
  caption,
  captionDiff,
  useDiff = false,
  isChangePane = false,
  changeSummary,
  emptyStateMessage,
}: {
  label: string;
  imageUrl: string | null;
  tintClassName: string;
  caption: string;
  captionDiff?: WordDiffPart[];
  useDiff?: boolean;
  isChangePane?: boolean;
  changeSummary?: string | null;
  emptyStateMessage?: string;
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
            {emptyStateMessage ?? 'Screenshot unavailable'}
          </div>
        )}
      </div>
      <div className="mt-3 rounded-[10px] bg-white/80 px-3 py-2">
        {isChangePane && changeSummary ? (
          <p className="snap-type-caption leading-6 text-[var(--snapdoc-text-primary)]">
            {changeSummary}
          </p>
        ) : (
          <p className="snap-type-caption leading-6">
            {useDiff && captionDiff ? renderWordDiff(captionDiff) : caption}
          </p>
        )}
      </div>
    </div>
  );
}

function ContainerNote({ item }: { item: DiffReviewItem }) {
  if (!item.containerContext?.containerMoved) return null;

  const from = item.containerContext.movedFrom ?? 'previous section';
  const to = item.containerContext.movedTo ?? 'new section';

  return (
    <p className="text-[12px] text-sky-700">
      Container moved from '{from}' to '{to}'
    </p>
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
  onRetryAllScreenshots,
  onRetryStepScreenshot,
  disableAcceptAll = false,
  disableApplyChanges = false,
  isRetryingScreenshots = false,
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
  const hasUnavailableScreenshots = items.some(
    (item) => item.status === 'changed' && item.afterPreviewStatus !== 'available',
  );
  const acceptedPreviewBlockerCount = items.filter(
    (item) =>
      item.status === 'changed'
      && item.reviewDecision === 'accepted'
      && item.afterPreviewStatus !== 'available',
  ).length;
  const totalPreviewBlockerCount = items.filter(
    (item) => item.status === 'changed' && item.afterPreviewStatus !== 'available',
  ).length;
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
                {hasUnavailableScreenshots && onRetryAllScreenshots ? (
                  <button
                    type="button"
                    onClick={onRetryAllScreenshots}
                    disabled={isRetryingScreenshots}
                    className="snap-focus-ring snap-ghost-button rounded-xl border border-[var(--snapdoc-border)] px-4 py-2 text-[13px] font-medium text-[#525252] disabled:cursor-not-allowed disabled:text-[var(--snapdoc-text-muted)]"
                  >
                    {isRetryingScreenshots ? 'Retrying Screenshots...' : 'Retry Screenshots'}
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={allReviewed ? onApplyChanges : onAcceptAll}
                  disabled={allReviewed ? disableApplyChanges : disableAcceptAll}
                  className={`snap-focus-ring snap-primary-button rounded-xl px-4 py-2 text-[13px] font-semibold text-white ${
                    allReviewed ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-[var(--snapdoc-accent)]'
                  } disabled:cursor-not-allowed disabled:opacity-50`}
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
            {acceptedPreviewBlockerCount > 0 ? (
              <p className="text-[12px] font-medium text-amber-700">
                {acceptedPreviewBlockerCount === 1
                  ? '1 accepted change is still missing an after screenshot.'
                  : `${acceptedPreviewBlockerCount} accepted changes are still missing after screenshots.`}
              </p>
            ) : totalPreviewBlockerCount > 0 ? (
              <p className="text-[12px] font-medium text-amber-700">
                {totalPreviewBlockerCount === 1
                  ? '1 change is still missing an after screenshot.'
                  : `${totalPreviewBlockerCount} changes are still missing after screenshots.`}
              </p>
            ) : null}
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
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <p className="text-[13px] font-semibold text-[var(--snapdoc-text-primary)]">
                          Step {index + 1}
                        </p>
                        <PrimaryBadge primary={item.primary} />
                        <ContainerNote item={item} />
                        <ConfidenceWarning confidence={item.matchConfidence} />
                        {item.afterPreviewStatus === 'unavailable' && item.afterPreviewFailureReason ? (
                          <p className="text-[12px] text-amber-700">
                            {formatAfterPreviewFailureReason(item.afterPreviewFailureReason)}
                          </p>
                        ) : null}
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        {item.afterPreviewStatus !== 'available' && onRetryStepScreenshot ? (
                          <button
                            type="button"
                            onClick={() => {
                              onRetryStepScreenshot(item.stepId);
                            }}
                            disabled={isRetryingScreenshots}
                            className="snap-focus-ring rounded-xl border border-[var(--snapdoc-border)] px-3 py-2 text-[13px] font-medium text-[#525252] transition hover:bg-[var(--snapdoc-page-bg)] disabled:cursor-not-allowed disabled:text-[var(--snapdoc-text-muted)]"
                          >
                            {isRetryingScreenshots ? 'Retrying...' : 'Retry Screenshot'}
                          </button>
                        ) : null}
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
                        label="What changed"
                        imageUrl={getImageUrl(item, 'after')}
                        tintClassName="border-emerald-200 bg-emerald-50/70"
                        caption={afterCaption}
                        captionDiff={item.captionDiff}
                        useDiff
                        isChangePane
                        changeSummary={item.changeSummary}
                        emptyStateMessage={
                          item.afterPreviewStatus === 'pending'
                            ? 'Capturing after screenshot...'
                            : item.afterPreviewStatus === 'unavailable'
                              ? 'After screenshot unavailable'
                              : undefined
                        }
                      />
                    </div>
                  </div>
                </div>
              </article>
            );
          }

          // status === 'deleted'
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
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div>
                        <p className="text-[13px] font-semibold text-[var(--snapdoc-text-primary)]">
                          Element Removed
                        </p>
                        <p className="snap-type-url mt-0.5 truncate">{beforeCaption}</p>
                      </div>
                      {item.changeSummary ? (
                        <p className="text-[12px] text-red-700">{item.changeSummary}</p>
                      ) : null}
                      <ConfidenceWarning confidence={item.matchConfidence} />
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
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
                    label="Original step (no longer found)"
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
