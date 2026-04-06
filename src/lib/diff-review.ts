import type {
  ChangeType,
  DiffCheckResult,
  DiffReviewDecision,
  DiffReviewItem,
  DiffReviewSummary,
  DiffStepResult,
  WordDiffPart,
} from '../types/diff';
import type { BoundingRect, CapturedStep, SnapdocProject } from '../types/step';
import {
  getDefaultTargetElement,
  getResolvedCaption,
  getResolvedStepType,
  getResolvedTargetElement,
} from './step-editor';

function cloneBoundingRect(rect: BoundingRect): BoundingRect {
  return { ...rect };
}

function cloneStep(step: CapturedStep): CapturedStep {
  return {
    ...step,
    elementMetadata: {
      ...step.elementMetadata,
      classList: [...step.elementMetadata.classList],
      boundingRect: cloneBoundingRect(step.elementMetadata.boundingRect),
      parentContext: step.elementMetadata.parentContext
        ? { ...step.elementMetadata.parentContext }
        : null,
    },
  };
}

function normalizeText(value: string | null | undefined): string {
  return value?.replace(/\s+/g, ' ').trim() ?? '';
}

function getActionVerb(step: CapturedStep): string {
  switch (getResolvedStepType(step)) {
    case 'input':
      return 'Enter text in';
    case 'navigate':
      return 'Open';
    case 'scroll':
      return 'Scroll to';
    case 'select':
      return 'Select';
    case 'click':
    default:
      return 'Click';
  }
}

/**
 * Derive the best short label for the captured target element.
 * Prefers aria-label > innerText > page title > fallback.
 */
function getTargetLabel(step: CapturedStep): string {
  const normalized =
    normalizeText(step.elementMetadata.ariaLabel) ||
    normalizeText(step.elementMetadata.innerText) ||
    normalizeText(getResolvedTargetElement(step)) ||
    normalizeText(getDefaultTargetElement(step)) ||
    'this element';

  return normalized.slice(0, 80);
}

/**
 * Build a human-readable change description for use in the "after" pane.
 * Does NOT rewrite the user's original action -- instead describes what changed
 * about the original target.
 *
 * This is the key fix: we use structured changeTypes from the engine rather than
 * trying to infer the change from DOM tag names.
 */
function synthesizeChangeDescription(
  step: CapturedStep,
  result: DiffStepResult,
): string {
  // Prefer the engine-generated summary which was built at classification time
  // with full context (old text, new text, position coordinates, etc.)
  if (result.changeSummary) {
    return result.changeSummary;
  }

  // Fallback: derive from changeTypes if changeSummary is missing (e.g. older data)
  const changeTypes = result.changeTypes ?? [];
  const diagnostics = result.diagnostics;
  const targetLabel = getTargetLabel(step);

  if (changeTypes.includes('removed')) {
    return `The element '${targetLabel}' was removed from the page`;
  }

  const parts: string[] = [];

  if (changeTypes.includes('replaced')) {
    const oldTag = diagnostics?.originalTagName ?? step.elementMetadata.tagName;
    const newTag = diagnostics?.matchedTagName ?? 'unknown';
    parts.push(`Element replaced (was ${oldTag}, now ${newTag})`);
  }

  if (changeTypes.includes('text_changed')) {
    const oldText = normalizeText(step.elementMetadata.innerText).slice(0, 60);
    const newText = normalizeText(diagnostics?.matchedText).slice(0, 60);
    if (oldText && newText) {
      parts.push(`Content changed from '${oldText}' to '${newText}'`);
    } else if (newText) {
      parts.push(`Content updated to '${newText}'`);
    } else {
      parts.push('Content changed');
    }
  }

  if (changeTypes.includes('moved')) {
    parts.push('Element moved to a new position');
  }

  if (changeTypes.includes('attribute_changed')) {
    parts.push('Element attributes changed');
  }

  if (changeTypes.includes('structure_changed')) {
    parts.push('Surrounding structure changed');
  }

  if (changeTypes.includes('low_confidence_match')) {
    const conf = diagnostics?.matchConfidence;
    const pct = conf !== null && conf !== undefined ? ` (${Math.round(conf * 100)}% confidence)` : '';
    parts.push(`Low confidence match${pct} -- manual review recommended`);
  }

  if (parts.length === 0) {
    return `'${targetLabel}' was updated`;
  }

  return parts.join('; ');
}

/**
 * Build the "after" step used in the diff review pane.
 *
 * Key behaviour changes vs. old implementation:
 * - The caption describes WHAT CHANGED, not a new click instruction.
 * - userEditedCaption is preserved if the change is only positional (move only).
 * - The original step action verb is kept; only the change description changes.
 */
function buildAfterStep(step: CapturedStep, result: DiffStepResult): CapturedStep {
  const nextStep = cloneStep(step);
  const changeTypes = result.changeTypes ?? [];
  const diagnostics = result.diagnostics;

  // Build the change description caption
  const changeDescription = synthesizeChangeDescription(step, result);
  nextStep.caption = changeDescription;

  // Only clear userEditedCaption if the text content actually changed.
  // For pure moves, respect what the user wrote -- only update position metadata.
  const isTextChanged = changeTypes.includes('text_changed') || changeTypes.includes('replaced');
  if (!isTextChanged) {
    // Preserve user's caption; only metadata needs updating
    nextStep.userEditedCaption = step.userEditedCaption;
  } else {
    nextStep.userEditedCaption = null;
  }

  // Update matched tag name in metadata
  if (diagnostics?.matchedTagName) {
    nextStep.elementMetadata.tagName = diagnostics.matchedTagName;
  }

  // Update matched text in metadata
  if (diagnostics?.matchedText !== undefined && diagnostics?.matchedText !== null) {
    nextStep.elementMetadata.innerText = diagnostics.matchedText;
  }

  // Update position metadata
  if (
    diagnostics?.currentTop !== null &&
    diagnostics?.currentTop !== undefined &&
    diagnostics?.currentLeft !== null &&
    diagnostics?.currentLeft !== undefined
  ) {
    const rect = nextStep.elementMetadata.boundingRect;
    const width = rect.width;
    const height = rect.height;
    const top = diagnostics.currentTop;
    const left = diagnostics.currentLeft;

    nextStep.elementMetadata.boundingRect = {
      ...rect,
      top,
      left,
      right: left + width,
      bottom: top + height,
      pageTop: diagnostics.currentPageTop ?? rect.pageTop,
      pageLeft: diagnostics.currentPageLeft ?? rect.pageLeft,
      pageRight:
        diagnostics.currentPageLeft !== null && diagnostics.currentPageLeft !== undefined
          ? diagnostics.currentPageLeft + width
          : rect.pageRight,
      pageBottom:
        diagnostics.currentPageTop !== null && diagnostics.currentPageTop !== undefined
          ? diagnostics.currentPageTop + height
          : rect.pageBottom,
    };
  }

  return nextStep;
}

function tokenizeWords(value: string): string[] {
  const matches = value.match(/\S+\s*/g);
  return matches ?? [];
}

export function buildWordDiff(before: string, after: string): WordDiffPart[] {
  const left = tokenizeWords(before);
  const right = tokenizeWords(after);
  const table = Array.from({ length: left.length + 1 }, () =>
    Array<number>(right.length + 1).fill(0),
  );

  for (let i = left.length - 1; i >= 0; i -= 1) {
    for (let j = right.length - 1; j >= 0; j -= 1) {
      if (left[i] === right[j]) {
        table[i][j] = table[i + 1][j + 1] + 1;
      } else {
        table[i][j] = Math.max(table[i + 1][j], table[i][j + 1]);
      }
    }
  }

  const parts: WordDiffPart[] = [];
  let i = 0;
  let j = 0;

  const pushPart = (type: WordDiffPart['type'], text: string) => {
    if (!text) {
      return;
    }

    const last = parts[parts.length - 1];
    if (last?.type === type) {
      last.text += text;
      return;
    }

    parts.push({ type, text });
  };

  while (i < left.length && j < right.length) {
    if (left[i] === right[j]) {
      pushPart('equal', left[i]);
      i += 1;
      j += 1;
      continue;
    }

    if (table[i + 1][j] >= table[i][j + 1]) {
      pushPart('removed', left[i]);
      i += 1;
      continue;
    }

    pushPart('added', right[j]);
    j += 1;
  }

  while (i < left.length) {
    pushPart('removed', left[i]);
    i += 1;
  }

  while (j < right.length) {
    pushPart('added', right[j]);
    j += 1;
  }

  return parts;
}

export function getAcceptDecision(status: DiffReviewItem['status']): DiffReviewDecision {
  switch (status) {
    case 'changed':
      return 'accepted';
    case 'deleted':
      return 'removed';
    case 'unchanged':
    default:
      return 'accepted';
  }
}

export function getRejectDecision(status: DiffReviewItem['status']): DiffReviewDecision {
  switch (status) {
    case 'changed':
      return 'rejected';
    case 'deleted':
      return 'kept';
    case 'unchanged':
    default:
      return 'rejected';
  }
}

export function isReviewableItem(item: DiffReviewItem): boolean {
  return item.status !== 'unchanged';
}

export function isReviewedItem(item: DiffReviewItem): boolean {
  return !isReviewableItem(item) || item.reviewDecision !== 'pending';
}

export function buildDiffReviewSummary(items: DiffReviewItem[]): DiffReviewSummary {
  const reviewableItems = items.filter(isReviewableItem);
  const originalGuideItems = items;

  return {
    totalSteps: originalGuideItems.length,
    changedCount: reviewableItems.length,
    reviewedCount: reviewableItems.filter(isReviewedItem).length,
    reviewableCount: reviewableItems.length,
  };
}

export function getNextReviewableStepId(
  items: DiffReviewItem[],
  currentStepId: string | null,
  direction: 'next' | 'previous',
): string | null {
  const reviewable = items.filter(isReviewableItem);

  if (reviewable.length === 0) {
    return null;
  }

  if (!currentStepId) {
    return direction === 'next'
      ? reviewable[0]?.stepId ?? null
      : reviewable[reviewable.length - 1]?.stepId ?? null;
  }

  const currentIndex = reviewable.findIndex((item) => item.stepId === currentStepId);
  if (currentIndex === -1) {
    return direction === 'next'
      ? reviewable[0]?.stepId ?? null
      : reviewable[reviewable.length - 1]?.stepId ?? null;
  }

  if (direction === 'next') {
    return reviewable[Math.min(reviewable.length - 1, currentIndex + 1)]?.stepId ?? null;
  }

  return reviewable[Math.max(0, currentIndex - 1)]?.stepId ?? null;
}

export function synthesizeDiffReviewItems(
  project: SnapdocProject,
  diffResult: DiffCheckResult,
): DiffReviewItem[] {
  const resultMap = new Map(diffResult.results.map((result) => [result.stepId, result]));
  const items: DiffReviewItem[] = [];

  for (const step of project.steps) {
    const result = resultMap.get(step.id);

    if (!result || result.status === 'permission-required') {
      items.push({
        id: step.id,
        stepId: step.id,
        status: 'unchanged',
        before: step,
        after: step,
        captionDiff: buildWordDiff(getResolvedCaption(step), getResolvedCaption(step)),
        reviewDecision: 'accepted',
        changeTypes: [],
        changeSummary: null,
        matchConfidence: null,
      });
      continue;
    }

    if (result.status === 'unchanged') {
      items.push({
        id: step.id,
        stepId: step.id,
        status: 'unchanged',
        before: step,
        after: step,
        captionDiff: buildWordDiff(getResolvedCaption(step), getResolvedCaption(step)),
        reviewDecision: 'accepted',
        changeTypes: result.changeTypes ?? [],
        changeSummary: null,
        matchConfidence: result.diagnostics?.matchConfidence ?? null,
      });
      continue;
    }

    if (result.status === 'missing') {
      const targetLabel = getTargetLabel(step);
      items.push({
        id: step.id,
        stepId: step.id,
        status: 'deleted',
        before: step,
        captionDiff: buildWordDiff(getResolvedCaption(step), ''),
        reviewDecision: 'pending',
        changeTypes: result.changeTypes ?? ['removed' as ChangeType],
        changeSummary: result.changeSummary ?? `The element '${targetLabel}' was removed from the page`,
        matchConfidence: result.diagnostics?.matchConfidence ?? null,
      });
      continue;
    }

    // status === 'changed'
    const afterStep = buildAfterStep(step, result);
    const beforeCaption = getResolvedCaption(step);
    const changeDescription = synthesizeChangeDescription(step, result);

    items.push({
      id: step.id,
      stepId: step.id,
      status: 'changed',
      before: step,
      after: afterStep,
      // Word diff compares original caption to the change description
      captionDiff: buildWordDiff(beforeCaption, changeDescription),
      reviewDecision: 'pending',
      changeTypes: result.changeTypes ?? [],
      changeSummary: changeDescription,
      matchConfidence: result.diagnostics?.matchConfidence ?? null,
    });
  }

  return items;
}

export function applyReviewedDiffItems(
  steps: CapturedStep[],
  items: DiffReviewItem[],
): CapturedStep[] {
  const itemMap = new Map(items.map((item) => [item.stepId, item]));
  const nextSteps: CapturedStep[] = [];

  for (const step of steps) {
    const item = itemMap.get(step.id);

    if (!item || item.status === 'unchanged') {
      nextSteps.push(cloneStep(step));
    } else if (item.status === 'changed') {
      // When accepting a changed item, apply the after step which has updated
      // metadata but preserves the original user action in the caption.
      nextSteps.push(
        cloneStep(item.reviewDecision === 'accepted' && item.after ? item.after : step),
      );
    } else if (item.status === 'deleted') {
      if (item.reviewDecision !== 'removed') {
        nextSteps.push(cloneStep(step));
      }
    }
  }

  return nextSteps.map((step, index) => ({
    ...step,
    index,
  }));
}
