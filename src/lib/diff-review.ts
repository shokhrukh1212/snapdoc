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

function quoteText(value: string | null | undefined, maxLength = 60): string | null {
  const normalized = normalizeText(value);
  if (!normalized) {
    return null;
  }

  return `'${normalized.slice(0, maxLength)}'`;
}

function getTargetKind(step: CapturedStep, matchedTagName?: string | null): 'title' | 'button' | 'link' | 'field' | 'user' | 'item' {
  const tagName = (matchedTagName ?? step.elementMetadata.tagName ?? '').toLowerCase();
  const contextText = normalizeText([
    step.elementMetadata.parentContext?.nearestLandmarkLabel,
    step.elementMetadata.parentContext?.ariaLabel,
    step.elementMetadata.parentContext?.textSnippet,
  ]
    .filter(Boolean)
    .join(' ')).toLowerCase();

  if (/^h[1-6]$/.test(tagName)) {
    return 'title';
  }

  if (tagName === 'button') {
    return 'button';
  }

  if (tagName === 'a') {
    return 'link';
  }

  if (tagName === 'input' || tagName === 'textarea' || tagName === 'select') {
    return 'field';
  }

  if (/(member|members|assignee|owner|reviewer|user|users|team|people|person|contact)/.test(contextText)) {
    return 'user';
  }

  return 'item';
}

function getReadableTagType(tagName: string | null | undefined): string {
  switch ((tagName ?? '').toLowerCase()) {
    case 'a':
      return 'link';
    case 'button':
      return 'button';
    case 'input':
    case 'textarea':
    case 'select':
      return 'field';
    default:
      if (/^h[1-6]$/.test((tagName ?? '').toLowerCase())) {
        return 'title';
      }
      return 'element';
  }
}

function withArticle(noun: string): string {
  return /^[aeiou]/i.test(noun) ? `an ${noun}` : `a ${noun}`;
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

function buildRemovalDescription(step: CapturedStep, matchedTagName?: string | null): string {
  const targetLabelQuoted = quoteText(getTargetLabel(step));
  const targetKind = getTargetKind(step, matchedTagName);
  const parentLabel = quoteText(
    step.elementMetadata.parentContext?.nearestLandmarkLabel
      ?? step.elementMetadata.parentContext?.ariaLabel,
  );

  if (targetKind === 'user' && targetLabelQuoted && parentLabel) {
    return `The user ${targetLabelQuoted} is no longer listed in ${parentLabel}`;
  }

  if (targetKind === 'title' && targetLabelQuoted) {
    return `The title ${targetLabelQuoted} is no longer on the page`;
  }

  if (targetLabelQuoted && parentLabel) {
    return `${targetLabelQuoted} is no longer in ${parentLabel}`;
  }

  if (targetLabelQuoted) {
    return `The ${targetKind} ${targetLabelQuoted} is no longer on the page`;
  }

  return `The ${targetKind} is no longer on the page`;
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
  const targetLabelQuoted = quoteText(targetLabel);
  const targetKind = getTargetKind(step, diagnostics?.matchedTagName);

  if (changeTypes.includes('removed')) {
    return buildRemovalDescription(step, diagnostics?.matchedTagName);
  }

  const parts: string[] = [];

  if (changeTypes.includes('replaced')) {
    const oldType = getReadableTagType(step.elementMetadata.tagName);
    const newType = getReadableTagType(diagnostics?.matchedTagName);

    if (targetLabelQuoted && oldType !== 'element') {
      parts.push(`The ${oldType} ${targetLabelQuoted} is now ${withArticle(newType)}`);
    } else if (oldType !== 'element') {
      parts.push(`The ${oldType} is now ${withArticle(newType)}`);
    } else {
      parts.push(`The element is now ${withArticle(newType)}`);
    }
  }

  if (changeTypes.includes('text_changed')) {
    const oldText = normalizeText(step.elementMetadata.innerText).slice(0, 60);
    const newText = normalizeText(diagnostics?.matchedText).slice(0, 60);
    if (oldText && newText) {
      const oldQuoted = quoteText(oldText);
      const newQuoted = quoteText(newText);

      if (targetKind === 'title') {
        parts.push(`The title changed from ${oldQuoted} to ${newQuoted}`);
      } else if (targetKind === 'button') {
        parts.push(`The button text changed from ${oldQuoted} to ${newQuoted}`);
      } else if (targetKind === 'link') {
        parts.push(`The link text changed from ${oldQuoted} to ${newQuoted}`);
      } else if (targetKind === 'field') {
        parts.push(`The field label changed from ${oldQuoted} to ${newQuoted}`);
      } else {
        parts.push(`The text changed from ${oldQuoted} to ${newQuoted}`);
      }
    } else if (newText) {
      const newQuoted = quoteText(newText);
      if (targetKind === 'title') {
        parts.push(`The title now shows ${newQuoted}`);
      } else {
        parts.push(`The ${targetKind} now shows ${newQuoted}`);
      }
    } else {
      parts.push(targetKind === 'field' ? 'The field label was cleared' : 'The text was cleared');
    }
  }

  if (changeTypes.includes('moved')) {
    const fromLabel = quoteText(step.elementMetadata.parentContext?.nearestLandmarkLabel);

    if (fromLabel && targetLabelQuoted) {
      parts.push(`${targetLabelQuoted} moved from ${fromLabel} to a different place on the page`);
    } else if (targetKind === 'title') {
      parts.push('The title moved to a different place on the page');
    } else if (targetLabelQuoted) {
      parts.push(`${targetLabelQuoted} moved to a different place on the page`);
    } else {
      parts.push(`The ${targetKind} moved to a different place on the page`);
    }
  }

  if (changeTypes.includes('context_changed')) {
    if (targetKind === 'user' && targetLabelQuoted) {
      parts.push(`The user ${targetLabelQuoted} is now shown in a different section`);
    } else if (targetLabelQuoted) {
      parts.push(`${targetLabelQuoted} is now in a different section of the page`);
    } else {
      parts.push(`The ${targetKind} is now in a different section of the page`);
    }
  }

  if (changeTypes.includes('attribute_changed')) {
    parts.push('Element attributes changed');
  }

  if (changeTypes.includes('structure_changed')) {
    if (targetLabelQuoted) {
      parts.push(`The surrounding layout around ${targetLabelQuoted} changed`);
    } else {
      parts.push('The surrounding layout changed');
    }
  }

  if (changeTypes.includes('low_confidence_match')) {
    const conf = diagnostics?.matchConfidence;
    const pct = conf !== null && conf !== undefined ? ` (${Math.round(conf * 100)}% confidence)` : '';
    parts.push(`Low confidence match${pct} — manual review recommended`);
  }

  if (parts.length === 0) {
    if (targetLabelQuoted) {
      return `The ${targetKind} ${targetLabelQuoted} was updated`;
    }

    return `The ${targetKind} was updated`;
  }

  return parts.join('; ');
}

/**
 * Build the "after" step used in the diff review pane.
 *
 * Critical invariant: caption NEVER becomes the change description.
 * - `caption` on `CapturedStep` = user's action ("Click 'Publish Q2 release notes'")
 * - `changeSummary` on `DiffReviewItem` = what changed ("Title changed from X to Y")
 * These must NEVER be conflated.
 *
 * For text_changed: try to update caption to reference the new target text.
 * For moved/structure/context changed: preserve original caption entirely.
 */
function buildAfterStep(step: CapturedStep, result: DiffStepResult): CapturedStep {
  const nextStep = cloneStep(step);
  const changeTypes = result.changeTypes ?? [];
  const diagnostics = result.diagnostics;

  const isTextChanged = changeTypes.includes('text_changed') || changeTypes.includes('replaced');

  // Update matched tag name in metadata
  if (diagnostics?.matchedTagName) {
    nextStep.elementMetadata.tagName = diagnostics.matchedTagName;
  }

  // Update matched text in metadata and try to refresh action caption
  if (diagnostics?.matchedText !== undefined && diagnostics?.matchedText !== null) {
    const oldInnerText = normalizeText(step.elementMetadata.innerText);
    const newInnerText = normalizeText(diagnostics.matchedText);
    nextStep.elementMetadata.innerText = diagnostics.matchedText;

    // For text_changed: try to refresh the action caption by replacing the
    // old target text with the new text.
    // e.g. "Click 'Publish Q2 release notes'" → "Click 'Publish Q2 release notes new'"
    if (isTextChanged && step.userEditedCaption === null && oldInnerText && newInnerText) {
      const existingCaption = normalizeText(step.caption);
      const oldSlice = oldInnerText.slice(0, 60);
      const newSlice = newInnerText.slice(0, 60);
      const quotedOld = `'${oldSlice}'`;
      if (existingCaption && existingCaption.includes(quotedOld)) {
        nextStep.caption = existingCaption.replace(quotedOld, `'${newSlice}'`);
      }
      // If caption couldn't be updated, keep it as-is (still valid action description)
    }
    // For non-text changes: keep original caption unchanged
  }

  // For text_changed: clear userEditedCaption so the caption chain can use updated data.
  // For all other changes: preserve userEditedCaption so accepted steps keep the user's wording.
  if (isTextChanged) {
    nextStep.userEditedCaption = null;
  } else {
    nextStep.userEditedCaption = step.userEditedCaption;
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
      items.push({
        id: step.id,
        stepId: step.id,
        status: 'deleted',
        before: step,
        captionDiff: buildWordDiff(getResolvedCaption(step), ''),
        reviewDecision: 'pending',
        changeTypes: result.changeTypes ?? ['removed' as ChangeType],
        changeSummary: result.changeSummary ?? buildRemovalDescription(step),
        matchConfidence: result.diagnostics?.matchConfidence ?? null,
      });
      continue;
    }

    // status === 'changed'
    const afterStep = buildAfterStep(step, result);
    const beforeCaption = getResolvedCaption(step);
    const afterCaption = getResolvedCaption(afterStep);
    const changeDescription = synthesizeChangeDescription(step, result);

    items.push({
      id: step.id,
      stepId: step.id,
      status: 'changed',
      before: step,
      after: afterStep,
      // Word diff compares the before action caption to the updated after action caption
      captionDiff: buildWordDiff(beforeCaption, afterCaption),
      reviewDecision: 'pending',
      changeTypes: result.changeTypes ?? [],
      // changeSummary is shown in the review UI only -- never stored on the step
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
