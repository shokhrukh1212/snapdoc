import { describe, expect, it } from 'vitest';
import {
  applyReviewDecision,
  applyReviewedDiffItems,
  buildAfterStep,
  buildCaptionFromDiff,
  buildDiffReviewSummary,
  buildWordDiff,
  isReviewableItem,
  isReviewedItem,
  synthesizeDiffReviewItems,
} from '../diff-review';
import type { DiffCheckResult } from '../../types/diff';
import type { CapturedStep, SnapdocProject } from '../../types/step';
import { applyBulkDecision } from '../diff-review-commit';

// ---------------------------------------------------------------------------
// Test fixtures
// ---------------------------------------------------------------------------

function makeStep(overrides: Partial<CapturedStep> = {}): CapturedStep {
  return {
    id: 'step-1',
    index: 0,
    url: 'https://example.com',
    pageTitle: 'Example Page',
    timestamp: 1000,
    stepType: 'click',
    selector: '.btn',
    elementMetadata: {
      tagName: 'button',
      id: null,
      classList: ['btn', 'primary'],
      ariaLabel: null,
      innerText: 'Save changes',
      placeholder: null,
      dataTestId: null,
      boundingRect: {
        top: 100,
        left: 200,
        width: 120,
        height: 40,
        right: 320,
        bottom: 140,
        pageTop: 100,
        pageLeft: 200,
      },
      parentContext: {
        tagName: 'form',
        role: null,
        ariaLabel: null,
        textSnippet: 'Contact form',
        nearestLandmarkLabel: null,
      },
    },
    screenshotDataUrl: null,
    croppedScreenshotDataUrl: null,
    caption: 'Click Save changes',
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

function makeProject(steps: CapturedStep[]): SnapdocProject {
  return {
    id: 'proj-1',
    name: 'Test project',
    createdAt: 1000,
    updatedAt: 2000,
    steps,
    status: 'editing',
  };
}

function makeDiffResult(
  results: DiffCheckResult['results'],
): DiffCheckResult {
  return {
    projectId: 'proj-1',
    checkedAt: 3000,
    results,
    loginWarnings: [],
    permissionWarnings: [],
  };
}

// ---------------------------------------------------------------------------
// buildWordDiff
// ---------------------------------------------------------------------------

describe('buildWordDiff', () => {
  it('returns all-equal parts for identical strings', () => {
    const parts = buildWordDiff('Click Save', 'Click Save');
    expect(parts.every((p) => p.type === 'equal')).toBe(true);
  });

  it('marks added and removed words correctly', () => {
    const parts = buildWordDiff('Click Save', 'Click Submit');
    const removed = parts.filter((p) => p.type === 'removed').map((p) => p.text.trim());
    const added = parts.filter((p) => p.type === 'added').map((p) => p.text.trim());
    expect(removed).toContain('Save');
    expect(added).toContain('Submit');
  });

  it('handles empty before', () => {
    const parts = buildWordDiff('', 'New content');
    expect(parts.every((p) => p.type === 'added')).toBe(true);
  });

  it('handles empty after', () => {
    const parts = buildWordDiff('Old content', '');
    expect(parts.every((p) => p.type === 'removed')).toBe(true);
  });

  it('handles both empty', () => {
    const parts = buildWordDiff('', '');
    expect(parts).toHaveLength(0);
  });
});

describe('buildAfterStep', () => {
  it('rebuilds accepted captions and geometry from the resolved after capture target', () => {
    const step = makeStep({
      caption: "click 'Publish Q2 release notes'",
      selector: '[data-testid="task-title-old"]',
      elementMetadata: {
        tagName: 'button',
        id: null,
        classList: ['task-title'],
        ariaLabel: null,
        innerText: 'Publish Q2 release notes',
        placeholder: null,
        dataTestId: 'task-title-old',
        boundingRect: {
          top: 100,
          left: 200,
          width: 180,
          height: 40,
          right: 380,
          bottom: 140,
          pageTop: 100,
          pageLeft: 200,
        },
        parentContext: null,
      },
    });

    const after = buildAfterStep(
      step,
      {
        primary: 'title_changed',
        afterValue: 'Publish Q2 release notes new',
        afterPreviewStatus: 'available',
        diagnostics: {
          selector: '[data-testid="task-title-old"]',
          originalTagName: 'button',
          matchedTagName: 'button',
          matchedText: 'Publish Q2 release notes new',
          matchedHtmlSnippet: null,
          originalTop: 100,
          currentTop: 100,
          originalLeft: 200,
          currentLeft: 200,
          originalPageTop: 100,
          currentPageTop: 100,
          originalPageLeft: 200,
          currentPageLeft: 200,
          matchMethod: 'confirmed_selector',
          matchConfidence: 0.95,
        },
        semanticTargetType: 'title',
      },
      {
        strategy: 'exact-element',
        selector: '[data-testid="task-title-new"]',
        targetRect: {
          top: 140,
          left: 260,
          width: 240,
          height: 42,
          right: 500,
          bottom: 182,
          pageTop: 140,
          pageLeft: 260,
          pageRight: 500,
          pageBottom: 182,
        },
        cropRect: {
          top: 20,
          left: 80,
          width: 500,
          height: 280,
          right: 580,
          bottom: 300,
          pageTop: 20,
          pageLeft: 80,
          pageRight: 580,
          pageBottom: 300,
        },
        text: 'Publish Q2 release notes new',
        value: 'Publish Q2 release notes new',
        viewport: { width: 1280, height: 800, devicePixelRatio: 1 },
      },
    );

    expect(after.caption).toContain('Publish Q2 release notes new');
    expect(after.selector).toBe('[data-testid="task-title-new"]');
    expect(after.elementMetadata.boundingRect.left).toBe(260);
    expect(after.resolvedCapture?.cropRect?.width).toBe(500);
  });
});

// ---------------------------------------------------------------------------
// synthesizeDiffReviewItems -- Case 1: text changed
// ---------------------------------------------------------------------------

describe('synthesizeDiffReviewItems - Case 1: text changed', () => {
  it('classifies as changed with text_changed type and descriptive summary', () => {
    const step = makeStep({
      id: 'step-1',
      caption: 'Click Q2 Marketing Campaign',
      elementMetadata: {
        tagName: 'h2',
        id: null,
        classList: [],
        ariaLabel: null,
        innerText: 'Q2 Marketing Campaign',
        placeholder: null,
        dataTestId: null,
        boundingRect: { top: 50, left: 10, width: 200, height: 30, right: 210, bottom: 80, pageTop: 50, pageLeft: 10 },
        parentContext: null,
      },
    });

    const project = makeProject([step]);
    const diffResult = makeDiffResult([{
      stepId: 'step-1',
      status: 'changed',
      changeTypes: ['text_changed'],
      changeDetails: [{
        type: 'text_changed',
        oldText: 'Q2 Marketing Campaign',
        newText: 'Q2 Launch Plan',
      }],
      changeSummary: "The title changed from 'Q2 Marketing Campaign' to 'Q2 Launch Plan'",
      diagnostics: {
        selector: '.title',
        originalTagName: 'h2',
        matchedTagName: 'h2',
        matchedText: 'Q2 Launch Plan',
        matchedHtmlSnippet: '<h2>Q2 Launch Plan</h2>',
        originalTop: 50,
        currentTop: 50,
        originalLeft: 10,
        currentLeft: 10,
        originalPageTop: 50,
        currentPageTop: 50,
        originalPageLeft: 10,
        currentPageLeft: 10,
        matchMethod: 'scored',
        matchConfidence: 0.72,
      },
    }]);

    const items = synthesizeDiffReviewItems(project, diffResult);
    expect(items).toHaveLength(1);
    const item = items[0];
    expect(item.status).toBe('changed');
    expect(item.changeTypes).toContain('text_changed');
    expect(item.changeSummary).toContain('Q2 Marketing Campaign');
    expect(item.changeSummary).toContain('Q2 Launch Plan');
    expect(item.changeSummary).toMatch(/title changed/i);
    // Must NOT say "updated h2 element"
    expect(item.changeSummary).not.toMatch(/updated h2 element/i);
    expect(item.changeSummary).not.toMatch(/click the updated/i);
  });

  it('builds a title-focused fallback when changeSummary is missing', () => {
    const step = makeStep({
      id: 'step-1b',
      caption: 'Click Q2 Marketing Campaign',
      elementMetadata: {
        tagName: 'h2',
        id: null,
        classList: [],
        ariaLabel: null,
        innerText: 'Q2 Marketing Campaign',
        placeholder: null,
        dataTestId: null,
        boundingRect: { top: 50, left: 10, width: 200, height: 30, right: 210, bottom: 80, pageTop: 50, pageLeft: 10 },
        parentContext: null,
      },
    });

    const project = makeProject([step]);
    const diffResult = makeDiffResult([{
      stepId: 'step-1b',
      status: 'changed',
      changeTypes: ['text_changed'],
      changeDetails: [{
        type: 'text_changed',
        oldText: 'Q2 Marketing Campaign',
        newText: 'Q2 Launch Plan',
      }],
      changeSummary: null,
      diagnostics: {
        selector: '.title',
        originalTagName: 'h2',
        matchedTagName: 'h2',
        matchedText: 'Q2 Launch Plan',
        matchedHtmlSnippet: '<h2>Q2 Launch Plan</h2>',
        originalTop: 50,
        currentTop: 50,
        originalLeft: 10,
        currentLeft: 10,
        originalPageTop: 50,
        currentPageTop: 50,
        originalPageLeft: 10,
        currentPageLeft: 10,
        matchMethod: 'scored',
        matchConfidence: 0.72,
      },
    }]);

    const items = synthesizeDiffReviewItems(project, diffResult);
    expect(items[0]?.changeSummary).toBe("The title changed from 'Q2 Marketing Campaign' to 'Q2 Launch Plan'");
  });

  it('clears after screenshots when afterPreviewStatus is unavailable', () => {
    const step = makeStep({
      id: 'step-1c',
      screenshotDataUrl: 'data:image/jpeg;base64,before',
      croppedScreenshotDataUrl: 'data:image/jpeg;base64,before-crop',
      elementMetadata: {
        tagName: 'h2',
        id: null,
        classList: [],
        ariaLabel: null,
        innerText: 'Q2 Marketing Campaign',
        placeholder: null,
        dataTestId: null,
        boundingRect: { top: 50, left: 10, width: 200, height: 30, right: 210, bottom: 80, pageTop: 50, pageLeft: 10 },
        parentContext: null,
      },
    });

    const project = makeProject([step]);
    const diffResult = makeDiffResult([{
      stepId: 'step-1c',
      status: 'changed',
      changeTypes: ['text_changed'],
      changeDetails: [],
      changeSummary: "Title changed from 'Q2 Marketing Campaign' to 'Q2 Launch Plan'",
      primary: 'title_changed',
      beforeValue: 'Q2 Marketing Campaign',
      afterValue: 'Q2 Launch Plan',
      afterPreviewStatus: 'unavailable',
      diagnostics: {
        selector: '.title',
        originalTagName: 'h2',
        matchedTagName: 'h2',
        matchedText: 'Q2 Launch Plan',
        matchedHtmlSnippet: '<h2>Q2 Launch Plan</h2>',
        originalTop: 50,
        currentTop: 50,
        originalLeft: 10,
        currentLeft: 10,
        originalPageTop: 50,
        currentPageTop: 50,
        originalPageLeft: 10,
        currentPageLeft: 10,
        matchMethod: 'confirmed_selector',
        matchConfidence: 0.82,
      },
    }]);

    const items = synthesizeDiffReviewItems(project, diffResult);
    expect(items[0]?.afterPreviewStatus).toBe('unavailable');
    expect(items[0]?.after?.screenshotDataUrl).toBeNull();
    expect(items[0]?.after?.croppedScreenshotDataUrl).toBeNull();
  });

  it('defaults changed items to pending preview capture and forwards captureTarget', () => {
    const step = makeStep({
      id: 'step-1d',
      screenshotDataUrl: 'data:image/jpeg;base64,before',
      croppedScreenshotDataUrl: 'data:image/jpeg;base64,before-crop',
      elementMetadata: {
        tagName: 'h2',
        id: null,
        classList: [],
        ariaLabel: null,
        innerText: 'Q2 Marketing Campaign',
        placeholder: null,
        dataTestId: null,
        boundingRect: { top: 50, left: 10, width: 200, height: 30, right: 210, bottom: 80, pageTop: 50, pageLeft: 10 },
        parentContext: null,
      },
    });

    const project = makeProject([step]);
    const diffResult = makeDiffResult([{
      stepId: 'step-1d',
      status: 'changed',
      changeTypes: ['text_changed'],
      changeDetails: [],
      changeSummary: "Title changed from 'Q2 Marketing Campaign' to 'Q2 Launch Plan'",
      primary: 'title_changed',
      beforeValue: 'Q2 Marketing Campaign',
      afterValue: 'Q2 Launch Plan',
      captureTarget: {
        url: 'https://example.com/tasks',
        matchedSelector: '[data-testid="task-title"]',
        containerSelector: '[data-testid="task-card"]',
        semanticTargetType: 'title',
        semanticRole: 'title-input',
        expectedCurrentValue: 'Q2 Launch Plan',
        expectedTagName: 'h2',
        matchedBoundingRect: {
          top: 50,
          left: 10,
          width: 200,
          height: 30,
          right: 210,
          bottom: 80,
          pageTop: 50,
          pageLeft: 10,
        },
      },
      diagnostics: {
        selector: '.title',
        originalTagName: 'h2',
        matchedTagName: 'h2',
        matchedText: 'Q2 Launch Plan',
        matchedHtmlSnippet: '<h2>Q2 Launch Plan</h2>',
        originalTop: 50,
        currentTop: 50,
        originalLeft: 10,
        currentLeft: 10,
        originalPageTop: 50,
        currentPageTop: 50,
        originalPageLeft: 10,
        currentPageLeft: 10,
        matchMethod: 'confirmed_selector',
        matchConfidence: 0.82,
      },
    }]);

    const items = synthesizeDiffReviewItems(project, diffResult);
    expect(items[0]?.afterPreviewStatus).toBe('pending');
    expect(items[0]?.captureTarget?.matchedSelector).toBe('[data-testid="task-title"]');
    expect(items[0]?.captureTarget?.expectedCurrentValue).toBe('Q2 Launch Plan');
    expect(items[0]?.after?.screenshotDataUrl).toBeNull();
    expect(items[0]?.after?.croppedScreenshotDataUrl).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Case 2: element moved
// ---------------------------------------------------------------------------

describe('synthesizeDiffReviewItems - Case 2: element moved', () => {
  it('classifies as changed with moved type and position summary', () => {
    const step = makeStep({
      id: 'step-2',
      caption: 'Click Design task card',
      elementMetadata: {
        tagName: 'div',
        id: null,
        classList: ['task-card'],
        ariaLabel: null,
        innerText: 'Design review',
        placeholder: null,
        dataTestId: 'task-design-review',
        boundingRect: { top: 200, left: 50, width: 240, height: 80, right: 290, bottom: 280, pageTop: 200, pageLeft: 50 },
        parentContext: { tagName: 'section', role: null, ariaLabel: 'In Progress', textSnippet: 'In Progress', nearestLandmarkLabel: 'In Progress' },
      },
    });

    const project = makeProject([step]);
    const diffResult = makeDiffResult([{
      stepId: 'step-2',
      status: 'changed',
      changeTypes: ['moved'],
      changeDetails: [{
        type: 'moved',
        oldPageTop: 200,
        oldPageLeft: 50,
        newPageTop: 600,
        newPageLeft: 50,
      }],
      changeSummary: "'Design review' moved from 'In Progress' to 'Done'",
      diagnostics: {
        selector: '[data-testid="task-design-review"]',
        originalTagName: 'div',
        matchedTagName: 'div',
        matchedText: 'Design review',
        matchedHtmlSnippet: '<div>Design review</div>',
        originalTop: 200,
        currentTop: 600,
        originalLeft: 50,
        currentLeft: 50,
        originalPageTop: 200,
        currentPageTop: 600,
        originalPageLeft: 50,
        currentPageLeft: 50,
        matchMethod: 'scored',
        matchConfidence: 0.88,
      },
    }]);

    const items = synthesizeDiffReviewItems(project, diffResult);
    const item = items[0];
    expect(item.status).toBe('changed');
    expect(item.changeTypes).toContain('moved');
    expect(item.changeSummary).toMatch(/moved/i);
    expect(item.changeSummary).toMatch(/In Progress|Done/i);
    // Must NOT say "updated div element"
    expect(item.changeSummary).not.toMatch(/updated div element/i);
    // Must NOT say "click" in the summary (that's an action, not a change description)
    // The changeSummary should describe what changed, not what to click
    expect(item.changeSummary?.toLowerCase()).not.toContain('click design review');
  });

  it('preserves userEditedCaption for move-only changes', () => {
    const step = makeStep({
      id: 'step-2',
      caption: 'Click the task card',
      userEditedCaption: 'Click the Design review task',
      elementMetadata: {
        tagName: 'div',
        id: null,
        classList: ['task-card'],
        ariaLabel: null,
        innerText: 'Design review',
        placeholder: null,
        dataTestId: null,
        boundingRect: { top: 200, left: 50, width: 240, height: 80, right: 290, bottom: 280, pageTop: 200, pageLeft: 50 },
        parentContext: null,
      },
    });

    const project = makeProject([step]);
    const diffResult = makeDiffResult([{
      stepId: 'step-2',
      status: 'changed',
      changeTypes: ['moved'],
      changeDetails: [{ type: 'moved', oldPageTop: 200, oldPageLeft: 50, newPageTop: 600, newPageLeft: 50 }],
      changeSummary: "'Design review' moved to a different place on the page",
      diagnostics: {
        selector: '.task-card',
        originalTagName: 'div',
        matchedTagName: 'div',
        matchedText: 'Design review',
        matchedHtmlSnippet: null,
        originalTop: 200,
        currentTop: 600,
        originalLeft: 50,
        currentLeft: 50,
        originalPageTop: 200,
        currentPageTop: 600,
        originalPageLeft: 50,
        currentPageLeft: 50,
        matchMethod: 'scored',
        matchConfidence: 0.85,
      },
    }]);

    const items = synthesizeDiffReviewItems(project, diffResult);
    const item = items[0];
    // For move-only changes, user's caption should be preserved on the after step
    expect(item.after?.userEditedCaption).toBe('Click the Design review task');
  });
});

// ---------------------------------------------------------------------------
// Case 3: element removed
// ---------------------------------------------------------------------------

describe('synthesizeDiffReviewItems - Case 3: element removed', () => {
  it('classifies as deleted with a descriptive removal message', () => {
    const step = makeStep({
      id: 'step-3',
      caption: 'Click Sam Rivera',
      elementMetadata: {
        tagName: 'div',
        id: null,
        classList: ['team-member'],
        ariaLabel: null,
        innerText: 'Sam Rivera',
        placeholder: null,
        dataTestId: null,
        boundingRect: { top: 400, left: 10, width: 150, height: 60, right: 160, bottom: 460, pageTop: 400, pageLeft: 10 },
        parentContext: { tagName: 'ul', role: 'list', ariaLabel: 'Team members', textSnippet: 'Team members', nearestLandmarkLabel: 'Team members' },
      },
    });

    const project = makeProject([step]);
    const diffResult = makeDiffResult([{
      stepId: 'step-3',
      status: 'missing',
      changeTypes: ['removed'],
      changeDetails: [],
      changeSummary: "The user 'Sam Rivera' is no longer listed in 'Team members'",
      diagnostics: {
        selector: '.team-member:nth-child(3)',
        originalTagName: 'div',
        matchedTagName: null,
        matchedText: null,
        matchedHtmlSnippet: null,
        originalTop: 400,
        currentTop: null,
        originalLeft: 10,
        currentLeft: null,
        originalPageTop: 400,
        currentPageTop: null,
        originalPageLeft: 10,
        currentPageLeft: null,
        matchMethod: null,
        matchConfidence: 0.12, // below confident threshold
      },
    }]);

    const items = synthesizeDiffReviewItems(project, diffResult);
    const item = items[0];
    expect(item.status).toBe('deleted');
    expect(item.changeTypes).toContain('removed');
    // Must say something meaningful about removal
    expect(item.changeSummary).toMatch(/Sam Rivera|no longer listed|Team members/i);
    // Must NOT say "updated div element"
    expect(item.changeSummary).not.toMatch(/updated div element/i);
    // The before step should be preserved for context
    expect(item.before).toBeDefined();
    expect(item.after).toBeUndefined();
  });

  it('builds a user-focused fallback removal message when changeSummary is missing', () => {
    const step = makeStep({
      id: 'step-3b',
      caption: 'Click Sam Rivera',
      elementMetadata: {
        tagName: 'div',
        id: null,
        classList: ['team-member'],
        ariaLabel: null,
        innerText: 'Sam Rivera',
        placeholder: null,
        dataTestId: null,
        boundingRect: { top: 400, left: 10, width: 150, height: 60, right: 160, bottom: 460, pageTop: 400, pageLeft: 10 },
        parentContext: { tagName: 'ul', role: 'list', ariaLabel: 'Team members', textSnippet: 'Team members', nearestLandmarkLabel: 'Team members' },
      },
    });

    const project = makeProject([step]);
    const diffResult = makeDiffResult([{
      stepId: 'step-3b',
      status: 'missing',
      changeTypes: ['removed'],
      changeDetails: [],
      changeSummary: null,
      diagnostics: {
        selector: '.team-member:nth-child(3)',
        originalTagName: 'div',
        matchedTagName: null,
        matchedText: null,
        matchedHtmlSnippet: null,
        originalTop: 400,
        currentTop: null,
        originalLeft: 10,
        currentLeft: null,
        originalPageTop: 400,
        currentPageTop: null,
        originalPageLeft: 10,
        currentPageLeft: null,
        matchMethod: null,
        matchConfidence: 0.12,
      },
    }]);

    const items = synthesizeDiffReviewItems(project, diffResult);
    expect(items[0]?.changeSummary).toBe("The user 'Sam Rivera' is no longer listed in 'Team members'");
  });
});

// ---------------------------------------------------------------------------
// Case 4: element replaced (different tag, different text)
// ---------------------------------------------------------------------------

describe('synthesizeDiffReviewItems - Case 4: element replaced', () => {
  it('classifies as changed with replaced type', () => {
    const step = makeStep({
      id: 'step-4',
      caption: 'Click the submit button',
      elementMetadata: {
        tagName: 'button',
        id: null,
        classList: ['submit'],
        ariaLabel: null,
        innerText: 'Submit',
        placeholder: null,
        dataTestId: null,
        boundingRect: { top: 300, left: 100, width: 100, height: 40, right: 200, bottom: 340, pageTop: 300, pageLeft: 100 },
        parentContext: null,
      },
    });

    const project = makeProject([step]);
    const diffResult = makeDiffResult([{
      stepId: 'step-4',
      status: 'changed',
      changeTypes: ['replaced'],
      changeDetails: [{ type: 'replaced', oldTag: 'button', newTag: 'a' }],
      changeSummary: "The button 'Submit' is now a link",
      diagnostics: {
        selector: '.submit',
        originalTagName: 'button',
        matchedTagName: 'a',
        matchedText: 'Submit',
        matchedHtmlSnippet: null,
        originalTop: 300,
        currentTop: 300,
        originalLeft: 100,
        currentLeft: 100,
        originalPageTop: 300,
        currentPageTop: 300,
        originalPageLeft: 100,
        currentPageLeft: 100,
        matchMethod: 'scored',
        matchConfidence: 0.55,
      },
    }]);

    const items = synthesizeDiffReviewItems(project, diffResult);
    const item = items[0];
    expect(item.status).toBe('changed');
    expect(item.changeTypes).toContain('replaced');
    expect(item.changeSummary).toBe("The button 'Submit' is now a link");
    expect(item.changeSummary).not.toMatch(/updated element|updated button/i);
  });
});

// ---------------------------------------------------------------------------
// Case 5: style-only change (unchanged classification)
// ---------------------------------------------------------------------------

describe('synthesizeDiffReviewItems - Case 5: style-only change', () => {
  it('classifies as unchanged when no semantic changes detected', () => {
    const step = makeStep({ id: 'step-5', caption: 'Click Save' });
    const project = makeProject([step]);
    const diffResult = makeDiffResult([{
      stepId: 'step-5',
      status: 'unchanged',
      changeTypes: [],
      changeDetails: [],
      changeSummary: null,
    }]);

    const items = synthesizeDiffReviewItems(project, diffResult);
    const item = items[0];
    expect(item.status).toBe('unchanged');
    expect(isReviewableItem(item)).toBe(false);
    expect(item.changeSummary).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// buildDiffReviewSummary
// ---------------------------------------------------------------------------

describe('buildDiffReviewSummary', () => {
  it('counts changed and deleted items as reviewable', () => {
    const step1 = makeStep({ id: 's1' });
    const step2 = makeStep({ id: 's2' });
    const step3 = makeStep({ id: 's3' });
    const project = makeProject([step1, step2, step3]);
    const diffResult = makeDiffResult([
      { stepId: 's1', status: 'unchanged', changeTypes: [], changeDetails: [], changeSummary: null },
      { stepId: 's2', status: 'changed', changeTypes: ['text_changed'], changeDetails: [], changeSummary: 'Content changed' },
      { stepId: 's3', status: 'missing', changeTypes: ['removed'], changeDetails: [], changeSummary: 'Removed' },
    ]);

    const items = synthesizeDiffReviewItems(project, diffResult);
    const summary = buildDiffReviewSummary(items);

    expect(summary.totalSteps).toBe(3);
    expect(summary.changedCount).toBe(2); // changed + deleted
    expect(summary.reviewableCount).toBe(2);
    expect(summary.reviewedCount).toBe(0); // all pending
  });

  it('counts items reviewed when decision is not pending', () => {
    const step1 = makeStep({ id: 's1' });
    const project = makeProject([step1]);
    const diffResult = makeDiffResult([
      { stepId: 's1', status: 'changed', changeTypes: ['moved'], changeDetails: [], changeSummary: 'Moved' },
    ]);

    const items = synthesizeDiffReviewItems(project, diffResult);
    // Manually accept
    items[0].reviewDecision = 'accepted';

    const summary = buildDiffReviewSummary(items);
    expect(summary.reviewedCount).toBe(1);
    expect(summary.reviewableCount).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Accepted captions
// ---------------------------------------------------------------------------

describe('buildCaptionFromDiff', () => {
  it('formats explicit diff captions', () => {
    expect(
      buildCaptionFromDiff({
        type: 'status_changed',
        oldValue: 'In Progress',
        newValue: 'To Do',
      }),
    ).toBe("Changed status from 'In Progress' to 'To Do'");

    expect(
      buildCaptionFromDiff({
        type: 'title_changed',
        oldValue: 'Publish Q2 release notes',
        newValue: 'Publish Q2 release notes new',
      }),
    ).toBe("Renamed from 'Publish Q2 release notes' to 'Publish Q2 release notes new'");

    expect(
      buildCaptionFromDiff({
        type: 'assignee_changed',
        oldValue: 'Sam Rivera',
        newValue: 'Jordan Lee',
      }),
    ).toBe("Changed assignee from 'Sam Rivera' to 'Jordan Lee'");

    expect(
      buildCaptionFromDiff({
        type: 'assignee_removed',
        oldValue: 'SR Sam Rivera',
      }),
    ).toBe("Removed assignee 'SR Sam Rivera'");

    expect(
      buildCaptionFromDiff({
        type: 'field_changed',
        fieldName: 'Priority',
        oldValue: 'P2',
        newValue: 'P1',
      }),
    ).toBe("Changed Priority from 'P2' to 'P1'");

    expect(
      buildCaptionFromDiff({
        type: 'field_removed',
        fieldName: 'Priority',
      }),
    ).toBe('Removed Priority');

    expect(
      buildCaptionFromDiff({
        type: 'field_added',
        fieldName: 'Priority',
        newValue: 'P1',
      }),
    ).toBe("Set Priority to 'P1'");

    expect(
      buildCaptionFromDiff({
        type: 'item_deleted',
        label: 'Design review',
      }),
    ).toBe("Deleted 'Design review'");

    expect(
      buildCaptionFromDiff({
        type: 'item_created',
        label: 'Design review',
      }),
    ).toBe("Created 'Design review'");
  });

  it('falls back to description and then original caption', () => {
    expect(
      buildCaptionFromDiff({
        type: 'button_changed',
        description: 'Button label updated',
        originalCaption: 'click Save',
      }),
    ).toBe('Button label updated');

    expect(
      buildCaptionFromDiff({
        type: 'title_changed',
        originalCaption: 'click Publish Q2 release notes',
      }),
    ).toBe('click Publish Q2 release notes');
  });
});

describe('accepted caption rewrite', () => {
  it('single-step accept rewrites the accepted caption from the diff outcome', () => {
    const step = makeStep({
      id: 'step-cap-1',
      caption: 'click Publish Q2 release notes',
      elementMetadata: {
        tagName: 'button',
        id: null,
        classList: [],
        ariaLabel: null,
        innerText: 'Publish Q2 release notes',
        placeholder: null,
        dataTestId: null,
        boundingRect: { top: 100, left: 200, width: 120, height: 40, right: 320, bottom: 140, pageTop: 100, pageLeft: 200 },
        parentContext: null,
      },
    });

    const project = makeProject([step]);
    const diffResult = makeDiffResult([{
      stepId: 'step-cap-1',
      status: 'changed',
      primary: 'title_changed',
      beforeValue: 'Publish Q2 release notes',
      afterValue: 'Publish Q2 release notes new',
      changeTypes: ['text_changed'],
      changeDetails: [{ type: 'text_changed', oldText: 'Publish Q2 release notes', newText: 'Publish Q2 release notes new' }],
      changeSummary: "Title changed from 'Publish Q2 release notes' to 'Publish Q2 release notes new'",
      diagnostics: {
        selector: '.btn',
        originalTagName: 'button',
        matchedTagName: 'button',
        matchedText: 'Publish Q2 release notes new',
        matchedHtmlSnippet: null,
        originalTop: 100,
        currentTop: 100,
        originalLeft: 200,
        currentLeft: 200,
        originalPageTop: 100,
        currentPageTop: 100,
        originalPageLeft: 200,
        currentPageLeft: 200,
        matchMethod: 'confirmed_selector',
        matchConfidence: 0.95,
      },
      semanticTargetType: 'title',
    }]);

    const item = synthesizeDiffReviewItems(project, diffResult)[0];
    const accepted = applyReviewDecision(item, 'accepted');

    expect(accepted.after?.caption).toBe("Renamed from 'Publish Q2 release notes' to 'Publish Q2 release notes new'");
    expect(accepted.after?.userEditedCaption).toBeNull();
    expect(accepted.captionDiff.some((part) => part.type !== 'equal')).toBe(true);
  });

  it('accept all rewrites every accepted changed item caption', () => {
    const titleStep = makeStep({
      id: 'step-title',
      caption: 'click Publish Q2 release notes',
      elementMetadata: {
        tagName: 'button',
        id: null,
        classList: [],
        ariaLabel: null,
        innerText: 'Publish Q2 release notes',
        placeholder: null,
        dataTestId: null,
        boundingRect: { top: 100, left: 200, width: 120, height: 40, right: 320, bottom: 140, pageTop: 100, pageLeft: 200 },
        parentContext: null,
      },
    });
    const statusStep = makeStep({
      id: 'step-status',
      caption: 'click In Progress',
      elementMetadata: {
        tagName: 'button',
        id: null,
        classList: [],
        ariaLabel: 'Status',
        innerText: 'In Progress',
        placeholder: null,
        dataTestId: null,
        boundingRect: { top: 150, left: 200, width: 120, height: 40, right: 320, bottom: 190, pageTop: 150, pageLeft: 200 },
        parentContext: null,
        semanticRole: 'status-control',
      },
    });
    const assigneeStep = makeStep({
      id: 'step-assignee',
      caption: 'click SR Sam Rivera',
      elementMetadata: {
        tagName: 'button',
        id: null,
        classList: [],
        ariaLabel: 'Assignee',
        innerText: 'SR Sam Rivera',
        placeholder: null,
        dataTestId: null,
        boundingRect: { top: 200, left: 200, width: 120, height: 40, right: 320, bottom: 240, pageTop: 200, pageLeft: 200 },
        parentContext: null,
        semanticRole: 'assignee-slot',
      },
    });

    const project = makeProject([titleStep, statusStep, assigneeStep]);
    const diffResult = makeDiffResult([
      {
        stepId: 'step-title',
        status: 'changed',
        primary: 'title_changed',
        beforeValue: 'Publish Q2 release notes',
        afterValue: 'Publish Q2 release notes new',
        changeTypes: ['text_changed'],
        changeDetails: [],
        changeSummary: "Title changed from 'Publish Q2 release notes' to 'Publish Q2 release notes new'",
        diagnostics: {
          selector: '.title',
          originalTagName: 'button',
          matchedTagName: 'button',
          matchedText: 'Publish Q2 release notes new',
          matchedHtmlSnippet: null,
          originalTop: 100,
          currentTop: 100,
          originalLeft: 200,
          currentLeft: 200,
          originalPageTop: 100,
          currentPageTop: 100,
          originalPageLeft: 200,
          currentPageLeft: 200,
          matchMethod: 'confirmed_selector',
          matchConfidence: 0.95,
        },
        semanticTargetType: 'title',
      },
      {
        stepId: 'step-status',
        status: 'changed',
        primary: 'status_changed',
        beforeValue: 'In Progress',
        afterValue: 'To Do',
        changeTypes: ['text_changed'],
        changeDetails: [],
        changeSummary: "Status changed from 'In Progress' to 'To Do'",
        diagnostics: {
          selector: '.status',
          originalTagName: 'button',
          matchedTagName: 'button',
          matchedText: 'To Do',
          matchedHtmlSnippet: null,
          originalTop: 150,
          currentTop: 150,
          originalLeft: 200,
          currentLeft: 200,
          originalPageTop: 150,
          currentPageTop: 150,
          originalPageLeft: 200,
          currentPageLeft: 200,
          matchMethod: 'confirmed_selector',
          matchConfidence: 0.95,
        },
        semanticTargetType: 'status',
      },
      {
        stepId: 'step-assignee',
        status: 'changed',
        primary: 'assignee_removed',
        beforeValue: 'SR Sam Rivera',
        afterValue: 'Unassigned',
        changeTypes: ['text_changed'],
        changeDetails: [],
        changeSummary: "Assignee 'SR Sam Rivera' was removed",
        diagnostics: {
          selector: '.assignee',
          originalTagName: 'button',
          matchedTagName: 'button',
          matchedText: 'Unassigned',
          matchedHtmlSnippet: null,
          originalTop: 200,
          currentTop: 200,
          originalLeft: 200,
          currentLeft: 200,
          originalPageTop: 200,
          currentPageTop: 200,
          originalPageLeft: 200,
          currentPageLeft: 200,
          matchMethod: 'confirmed_selector',
          matchConfidence: 0.95,
        },
        semanticTargetType: 'assignee',
      },
    ]);

    const items = applyBulkDecision(synthesizeDiffReviewItems(project, diffResult), 'accept');
    expect(items.map((item) => item.after?.caption)).toEqual([
      "Renamed from 'Publish Q2 release notes' to 'Publish Q2 release notes new'",
      "Changed status from 'In Progress' to 'To Do'",
      "Removed assignee 'SR Sam Rivera'",
    ]);
  });

  it('persists rewritten accepted captions into the final steps', () => {
    const step = makeStep({
      id: 'step-apply',
      caption: 'click In Progress',
      elementMetadata: {
        tagName: 'button',
        id: null,
        classList: [],
        ariaLabel: 'Status',
        innerText: 'In Progress',
        placeholder: null,
        dataTestId: null,
        boundingRect: { top: 100, left: 200, width: 120, height: 40, right: 320, bottom: 140, pageTop: 100, pageLeft: 200 },
        parentContext: null,
        semanticRole: 'status-control',
      },
    });

    const items = applyBulkDecision(
      synthesizeDiffReviewItems(
        makeProject([step]),
        makeDiffResult([{
          stepId: 'step-apply',
          status: 'changed',
          primary: 'status_changed',
          beforeValue: 'In Progress',
          afterValue: 'To Do',
          changeTypes: ['text_changed'],
          changeDetails: [],
          changeSummary: "Status changed from 'In Progress' to 'To Do'",
          diagnostics: {
            selector: '.status',
            originalTagName: 'button',
            matchedTagName: 'button',
            matchedText: 'To Do',
            matchedHtmlSnippet: null,
            originalTop: 100,
            currentTop: 100,
            originalLeft: 200,
            currentLeft: 200,
            originalPageTop: 100,
            currentPageTop: 100,
            originalPageLeft: 200,
            currentPageLeft: 200,
            matchMethod: 'confirmed_selector',
            matchConfidence: 0.95,
          },
          semanticTargetType: 'status',
        }]),
      ),
      'accept',
    );

    const [appliedStep] = applyReviewedDiffItems([step], items);
    expect(appliedStep.caption).toBe("Changed status from 'In Progress' to 'To Do'");
  });

  it('reject leaves the original click caption unchanged', () => {
    const step = makeStep({
      id: 'step-reject',
      caption: 'click SR Sam Rivera',
      elementMetadata: {
        tagName: 'button',
        id: null,
        classList: [],
        ariaLabel: 'Assignee',
        innerText: 'SR Sam Rivera',
        placeholder: null,
        dataTestId: null,
        boundingRect: { top: 100, left: 200, width: 120, height: 40, right: 320, bottom: 140, pageTop: 100, pageLeft: 200 },
        parentContext: null,
        semanticRole: 'assignee-slot',
      },
    });

    const item = synthesizeDiffReviewItems(
      makeProject([step]),
      makeDiffResult([{
        stepId: 'step-reject',
        status: 'changed',
        primary: 'assignee_removed',
        beforeValue: 'SR Sam Rivera',
        afterValue: 'Unassigned',
        changeTypes: ['text_changed'],
        changeDetails: [],
        changeSummary: "Assignee 'SR Sam Rivera' was removed",
        diagnostics: {
          selector: '.assignee',
          originalTagName: 'button',
          matchedTagName: 'button',
          matchedText: 'Unassigned',
          matchedHtmlSnippet: null,
          originalTop: 100,
          currentTop: 100,
          originalLeft: 200,
          currentLeft: 200,
          originalPageTop: 100,
          currentPageTop: 100,
          originalPageLeft: 200,
          currentPageLeft: 200,
          matchMethod: 'confirmed_selector',
          matchConfidence: 0.95,
        },
        semanticTargetType: 'assignee',
      }]),
    )[0];

    const rejected = applyReviewDecision(item, 'rejected');
    expect(rejected.after?.caption).toBe(item.after?.caption);
  });
});

// ---------------------------------------------------------------------------
// isReviewableItem / isReviewedItem
// ---------------------------------------------------------------------------

describe('isReviewableItem / isReviewedItem', () => {
  it('unchanged items are not reviewable', () => {
    const step = makeStep();
    const project = makeProject([step]);
    const diffResult = makeDiffResult([
      { stepId: step.id, status: 'unchanged', changeTypes: [], changeDetails: [], changeSummary: null },
    ]);
    const items = synthesizeDiffReviewItems(project, diffResult);
    expect(isReviewableItem(items[0])).toBe(false);
  });

  it('changed items are reviewable and start as not reviewed', () => {
    const step = makeStep();
    const project = makeProject([step]);
    const diffResult = makeDiffResult([
      { stepId: step.id, status: 'changed', changeTypes: ['text_changed'], changeDetails: [], changeSummary: 'Changed' },
    ]);
    const items = synthesizeDiffReviewItems(project, diffResult);
    expect(isReviewableItem(items[0])).toBe(true);
    expect(isReviewedItem(items[0])).toBe(false);
  });

  it('item becomes reviewed after setting a decision', () => {
    const step = makeStep();
    const project = makeProject([step]);
    const diffResult = makeDiffResult([
      { stepId: step.id, status: 'changed', changeTypes: ['moved'], changeDetails: [], changeSummary: 'Moved' },
    ]);
    const items = synthesizeDiffReviewItems(project, diffResult);
    items[0].reviewDecision = 'rejected';
    expect(isReviewedItem(items[0])).toBe(true);
  });
});
