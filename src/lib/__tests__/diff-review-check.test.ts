import { describe, expect, it } from 'vitest';
import { markDiffReviewItemsPendingPreviewCapture } from '../diff-review-check';
import type { DiffReviewItem } from '../../types/diff';
import type { CapturedStep } from '../../types/step';

function makeStep(id: string): CapturedStep {
  return {
    id,
    index: 0,
    url: 'https://example.com/tasks',
    pageTitle: 'Example Tasks',
    timestamp: 1000,
    stepType: 'click',
    selector: '[data-testid="task-title"]',
    elementMetadata: {
      tagName: 'button',
      id: null,
      classList: ['task-title'],
      ariaLabel: null,
      innerText: 'Publish Q2 release notes',
      placeholder: null,
      dataTestId: 'task-title',
      boundingRect: {
        top: 40,
        left: 24,
        width: 200,
        height: 32,
        right: 224,
        bottom: 72,
        pageTop: 40,
        pageLeft: 24,
      },
      parentContext: null,
    },
    screenshotDataUrl: 'data:image/png;base64,full',
    croppedScreenshotDataUrl: 'data:image/png;base64,crop',
    caption: 'Click Publish Q2 release notes',
    userEditedCaption: null,
    userEditedStepType: null,
    userEditedTargetElement: null,
    userNotes: null,
    captureViewport: { width: 1280, height: 800, devicePixelRatio: 1 },
    resolvedCapture: null,
    annotationApplied: false,
  };
}

function makeChangedItem(stepId: string): DiffReviewItem {
  const before = makeStep(stepId);
  const after = {
    ...before,
    screenshotDataUrl: 'data:image/png;base64,after-full',
    croppedScreenshotDataUrl: 'data:image/png;base64,after-crop',
  };

  return {
    id: `review-${stepId}`,
    stepId,
    status: 'changed',
    before,
    after,
    captionDiff: [],
    reviewDecision: 'pending',
    changeTypes: ['text_changed'],
    changeSummary: 'Title changed',
    matchConfidence: 0.9,
    primary: 'title_changed',
    beforeValue: 'Publish Q2 release notes',
    afterValue: 'Publish Q2 release notes new',
    matchMethod: 'confirmed_selector',
    semanticTargetType: 'title',
    requiresManualReview: false,
    reviewHints: [],
    containerContext: null,
    evidence: null,
    afterPreviewStatus: 'available',
    captureTarget: {
      url: 'https://example.com/tasks',
      matchedSelector: '[data-testid="task-title"]',
      containerSelector: '[data-testid="task-card"]',
      semanticTargetType: 'title',
      semanticRole: 'title-input',
      expectedCurrentValue: 'Publish Q2 release notes new',
      expectedTagName: 'button',
      matchedBoundingRect: before.elementMetadata.boundingRect,
    },
  };
}

describe('markDiffReviewItemsPendingPreviewCapture', () => {
  it('clears screenshots and marks only targeted changed steps as pending', () => {
    const changedA = makeChangedItem('step-1');
    const changedB = makeChangedItem('step-2');
    const unchanged: DiffReviewItem = {
      ...changedA,
      id: 'review-step-3',
      stepId: 'step-3',
      status: 'unchanged',
      before: makeStep('step-3'),
      after: makeStep('step-3'),
      reviewDecision: 'accepted',
      changeTypes: [],
      changeSummary: null,
      primary: 'unchanged',
      beforeValue: null,
      afterValue: null,
      matchMethod: null,
      semanticTargetType: null,
      afterPreviewStatus: 'not-needed',
      captureTarget: null,
    };

    const result = markDiffReviewItemsPendingPreviewCapture(
      [changedA, changedB, unchanged],
      ['step-2'],
    );

    expect(result[0]?.afterPreviewStatus).toBe('available');
    expect(result[0]?.after?.screenshotDataUrl).toBe('data:image/png;base64,after-full');
    expect(result[1]?.afterPreviewStatus).toBe('pending');
    expect(result[1]?.after?.screenshotDataUrl).toBeNull();
    expect(result[1]?.after?.croppedScreenshotDataUrl).toBeNull();
    expect(result[2]?.afterPreviewStatus).toBe('not-needed');
  });
});
