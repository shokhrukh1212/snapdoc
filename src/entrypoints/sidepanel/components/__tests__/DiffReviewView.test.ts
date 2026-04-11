import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DiffReviewView } from '../DiffReviewView';
import type { DiffReviewItem } from '../../../../types/diff';
import type { CapturedStep } from '../../../../types/step';

function makeStep(overrides: Partial<CapturedStep> = {}): CapturedStep {
  return {
    id: 'step-1',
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
      parentContext: {
        tagName: 'article',
        role: 'article',
        ariaLabel: null,
        textSnippet: 'In Progress',
        nearestLandmarkLabel: 'In Progress',
      },
    },
    screenshotDataUrl: 'data:image/png;base64,before',
    croppedScreenshotDataUrl: 'data:image/png;base64,before-crop',
    caption: 'Click Publish Q2 release notes',
    userEditedCaption: null,
    userEditedStepType: null,
    userEditedTargetElement: null,
    userNotes: null,
    captureViewport: { width: 1280, height: 800, devicePixelRatio: 1 },
    resolvedCapture: null,
    annotationApplied: false,
    ...overrides,
  };
}

function makeChangedItem(): DiffReviewItem {
  const baseStep = makeStep();

  return {
    id: 'review-step-1',
    stepId: 'step-1',
    status: 'changed',
    before: baseStep,
    after: makeStep({
      screenshotDataUrl: null,
      croppedScreenshotDataUrl: null,
      caption: 'Click Publish Q2 release notes new',
      elementMetadata: {
        ...baseStep.elementMetadata,
        innerText: 'Publish Q2 release notes new',
      },
    }),
    captionDiff: [
      { type: 'equal', text: 'Click Publish Q2 release notes' },
      { type: 'added', text: ' new' },
    ],
    reviewDecision: 'pending',
    changeTypes: ['text_changed'],
    changeSummary: "Title changed from 'Publish Q2 release notes' to 'Publish Q2 release notes new'",
    matchConfidence: 0.82,
    primary: 'title_changed',
    beforeValue: 'Publish Q2 release notes',
    afterValue: 'Publish Q2 release notes new',
    matchMethod: 'confirmed_selector',
    semanticTargetType: 'title',
    requiresManualReview: false,
    reviewHints: [],
    containerContext: {
      containerMoved: true,
      movedFrom: 'In Progress',
      movedTo: 'To Do',
      confidence: 1,
    },
    evidence: {
      selectorResolved: true,
      selectorDrifted: false,
      stableAttributeMatched: true,
      fingerprintMatched: true,
      semanticValueMatched: false,
      tagChanged: false,
      ariaLabelChanged: false,
      classChanges: [],
      positionDeltaPx: { x: 0, y: 0 },
    },
    afterPreviewStatus: 'unavailable',
  };
}

describe('DiffReviewView', () => {
  it('renders changed items when the after screenshot is unavailable', () => {
    const html = renderToStaticMarkup(
      createElement(DiffReviewView, {
        items: [makeChangedItem()],
        selectedReviewStepId: 'step-1',
        onSelectedReviewStepChange: () => {},
        onAccept: () => {},
        onReject: () => {},
        onAcceptAll: () => {},
        onRejectAll: () => {},
        onUndo: () => {},
        onApplyChanges: () => {},
        onCancel: () => {},
      }),
    );

    expect(html).toContain('Title changed');
    expect(html).toContain('After screenshot unavailable');
    expect(html).toContain("Container moved from &#x27;In Progress&#x27; to &#x27;To Do&#x27;");
  });

  it('renders retry controls and pending screenshot copy during transactional capture', () => {
    const pendingItem: DiffReviewItem = {
      ...makeChangedItem(),
      afterPreviewStatus: 'pending',
    };

    const html = renderToStaticMarkup(
      createElement(DiffReviewView, {
        items: [pendingItem],
        selectedReviewStepId: 'step-1',
        onSelectedReviewStepChange: () => {},
        onAccept: () => {},
        onReject: () => {},
        onAcceptAll: () => {},
        onRejectAll: () => {},
        onUndo: () => {},
        onApplyChanges: () => {},
        onRetryAllScreenshots: () => {},
        onRetryStepScreenshot: () => {},
        disableAcceptAll: true,
        isRetryingScreenshots: false,
        onCancel: () => {},
      }),
    );

    expect(html).toContain('Retry Screenshots');
    expect(html).toContain('Retry Screenshot');
    expect(html).toContain('Capturing after screenshot...');
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Accept All<\/button>/);
  });
});
