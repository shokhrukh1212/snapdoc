import { describe, expect, it } from 'vitest';
import { getProjectPreviewImage } from '../project-preview';
import type { CapturedStep, SnapdocProject } from '../../types/step';

function makeStep(overrides: Partial<CapturedStep> = {}): CapturedStep {
  return {
    id: 'step-1',
    index: 0,
    url: 'https://example.com/path',
    pageTitle: 'Example page',
    timestamp: 1000,
    stepType: 'click',
    selector: '#target',
    elementMetadata: {
      tagName: 'button',
      id: null,
      classList: [],
      ariaLabel: null,
      innerText: 'Continue',
      placeholder: null,
      dataTestId: null,
      boundingRect: {
        top: 0,
        left: 0,
        width: 10,
        height: 10,
        right: 10,
        bottom: 10,
      },
      parentContext: null,
    },
    screenshotDataUrl: null,
    croppedScreenshotDataUrl: null,
    caption: null,
    userEditedCaption: null,
    userEditedStepType: null,
    userEditedTargetElement: null,
    userNotes: null,
    captureViewport: null,
    resolvedCapture: null,
    annotationApplied: false,
    ...overrides,
  };
}

function makeProject(steps: CapturedStep[]): Pick<SnapdocProject, 'steps'> {
  return { steps };
}

describe('getProjectPreviewImage', () => {
  it('prefers the first cropped screenshot across project steps', () => {
    const project = makeProject([
      makeStep({ screenshotDataUrl: 'full-1' }),
      makeStep({ screenshotDataUrl: 'full-2', croppedScreenshotDataUrl: 'crop-2' }),
      makeStep({ croppedScreenshotDataUrl: 'crop-3' }),
    ]);

    expect(getProjectPreviewImage(project)).toBe('crop-2');
  });

  it('falls back to the first full screenshot when no cropped preview exists', () => {
    const project = makeProject([
      makeStep({ screenshotDataUrl: 'full-1' }),
      makeStep({ screenshotDataUrl: 'full-2' }),
    ]);

    expect(getProjectPreviewImage(project)).toBe('full-1');
  });

  it('returns null when no saved screenshots are available', () => {
    const project = makeProject([
      makeStep(),
      makeStep({ screenshotDataUrl: '   ', croppedScreenshotDataUrl: '' }),
    ]);

    expect(getProjectPreviewImage(project)).toBeNull();
  });
});
