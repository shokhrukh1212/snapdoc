import type {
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
      return 'Enter';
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

function replaceFirstIgnoreCase(source: string, target: string, replacement: string): string {
  if (!source || !target) {
    return source;
  }

  const lowerSource = source.toLocaleLowerCase();
  const lowerTarget = target.toLocaleLowerCase();
  const index = lowerSource.indexOf(lowerTarget);

  if (index === -1) {
    return source;
  }

  return `${source.slice(0, index)}${replacement}${source.slice(index + target.length)}`;
}

function synthesizeAfterCaption(step: CapturedStep, result: DiffStepResult): string {
  const baseCaption = getResolvedCaption(step);
  const targetElement = getResolvedTargetElement(step) || getDefaultTargetElement(step);
  const matchedText = normalizeText(result.diagnostics?.matchedText);
  const matchedTag = normalizeText(result.diagnostics?.matchedTagName);

  if (matchedText && matchedText !== normalizeText(targetElement)) {
    const replaced = replaceFirstIgnoreCase(baseCaption, targetElement, matchedText);
    if (replaced !== baseCaption) {
      return replaced;
    }

    return `${getActionVerb(step)} ${matchedText}`;
  }

  if (matchedTag && matchedTag !== normalizeText(step.elementMetadata.tagName)) {
    return `${getActionVerb(step)} the updated ${matchedTag} element`;
  }

  if (result.details?.includes('Moved from')) {
    return `${baseCaption} in the updated position`;
  }

  return `${baseCaption} (updated)`;
}

function buildAfterStep(step: CapturedStep, result: DiffStepResult): CapturedStep {
  const nextStep = cloneStep(step);
  const nextCaption = synthesizeAfterCaption(step, result);
  const diagnostics = result.diagnostics;

  nextStep.caption = nextCaption;
  nextStep.userEditedCaption = null;

  if (diagnostics?.matchedTagName) {
    nextStep.elementMetadata.tagName = diagnostics.matchedTagName;
  }

  if (diagnostics?.matchedText !== undefined && diagnostics?.matchedText !== null) {
    nextStep.elementMetadata.innerText = diagnostics.matchedText;
  }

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
    case 'new':
      return 'included';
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
    case 'new':
      return 'skipped';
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
  const originalGuideItems = items.filter((item) => item.status !== 'new');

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
      });
      continue;
    }

    if (result.status === 'missing') {
      items.push({
        id: step.id,
        stepId: step.id,
        status: 'deleted',
        before: step,
        captionDiff: buildWordDiff(getResolvedCaption(step), ''),
        reviewDecision: 'pending',
      });
      continue;
    }

    const afterStep = buildAfterStep(step, result);
    items.push({
      id: step.id,
      stepId: step.id,
      status: 'changed',
      before: step,
      after: afterStep,
      captionDiff: buildWordDiff(getResolvedCaption(step), getResolvedCaption(afterStep)),
      reviewDecision: 'pending',
    });
  }

  return items;
}

export function applyReviewedDiffItems(
  steps: CapturedStep[],
  items: DiffReviewItem[],
): CapturedStep[] {
  const itemMap = new Map(items.map((item) => [item.stepId, item]));
  const pendingNewItems = items.filter(
    (item) => item.status === 'new' && item.reviewDecision === 'included' && item.after,
  );
  const nextSteps: CapturedStep[] = [];

  for (const step of steps) {
    const item = itemMap.get(step.id);

    if (!item || item.status === 'unchanged') {
      nextSteps.push(cloneStep(step));
    } else if (item.status === 'changed') {
      nextSteps.push(
        cloneStep(item.reviewDecision === 'accepted' && item.after ? item.after : step),
      );
    } else if (item.status === 'deleted') {
      if (item.reviewDecision !== 'removed') {
        nextSteps.push(cloneStep(step));
      }
    }

    for (const newItem of pendingNewItems.filter(
      (candidate) => candidate.insertAfterStepId === step.id,
    )) {
      nextSteps.push(cloneStep(newItem.after!));
    }
  }

  return nextSteps.map((step, index) => ({
    ...step,
    index,
  }));
}
