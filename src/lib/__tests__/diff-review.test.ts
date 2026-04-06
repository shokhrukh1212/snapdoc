import { describe, expect, it } from 'vitest';
import {
  buildDiffReviewSummary,
  buildWordDiff,
  isReviewableItem,
  isReviewedItem,
  synthesizeDiffReviewItems,
} from '../diff-review';
import type { DiffCheckResult } from '../../types/diff';
import type { CapturedStep, SnapdocProject } from '../../types/step';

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
      changeSummary: "Content changed from 'Q2 Marketing Campaign' to 'Q2 Launch Plan'",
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
    // Must NOT say "updated h2 element"
    expect(item.changeSummary).not.toMatch(/updated h2 element/i);
    expect(item.changeSummary).not.toMatch(/click the updated/i);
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
        parentContext: { tagName: 'section', role: null, ariaLabel: 'In Progress', textSnippet: 'In Progress' },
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
      changeSummary: 'Element moved to a new position',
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
      changeSummary: 'Element moved to a new position',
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
        parentContext: { tagName: 'ul', role: 'list', ariaLabel: 'Team members', textSnippet: 'Team members' },
      },
    });

    const project = makeProject([step]);
    const diffResult = makeDiffResult([{
      stepId: 'step-3',
      status: 'missing',
      changeTypes: ['removed'],
      changeDetails: [],
      changeSummary: "The element 'Sam Rivera' was removed or could not be found",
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
    expect(item.changeSummary).toMatch(/Sam Rivera|removed|not found/i);
    // Must NOT say "updated div element"
    expect(item.changeSummary).not.toMatch(/updated div element/i);
    // The before step should be preserved for context
    expect(item.before).toBeDefined();
    expect(item.after).toBeUndefined();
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
      changeSummary: 'Element replaced (was button, now a)',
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
    expect(item.changeSummary).toMatch(/replaced|button|now a/i);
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
