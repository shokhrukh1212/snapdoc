import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ScreenshotLightbox } from '../ScreenshotLightbox';
import { getStepCardAnnotationBounds } from '../StepCard';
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
      innerText: 'Publish Q2 release notes new',
      placeholder: null,
      dataTestId: 'task-title',
      boundingRect: {
        top: 120,
        left: 240,
        width: 260,
        height: 40,
        right: 500,
        bottom: 160,
        pageTop: 120,
        pageLeft: 240,
      },
      parentContext: null,
    },
    screenshotDataUrl: 'data:image/png;base64,full',
    croppedScreenshotDataUrl: 'data:image/png;base64,crop',
    caption: 'Click Publish Q2 release notes new',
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

describe('ScreenshotLightbox', () => {
  it('renders the annotation overlay for the full screenshot view', () => {
    const html = renderToStaticMarkup(
      createElement(ScreenshotLightbox, {
        open: true,
        steps: [makeStep()],
        currentIndex: 0,
        onClose: () => {},
        onNavigate: () => {},
      }),
    );

    expect(html).toContain('border-amber-400');
    expect(html).toContain('left:18.75%');
    expect(html).toContain('top:15%');
  });

  it('derives thumbnail bounds from the accepted live crop rect', () => {
    const step = makeStep({
      resolvedCapture: {
        strategy: 'exact-element',
        selector: '[data-testid="task-title"]',
        targetRect: {
          top: 120,
          left: 240,
          width: 260,
          height: 40,
          right: 500,
          bottom: 160,
          pageTop: 120,
          pageLeft: 240,
          pageRight: 500,
          pageBottom: 160,
        },
        cropRect: {
          top: 60,
          left: 180,
          width: 420,
          height: 180,
          right: 600,
          bottom: 240,
          pageTop: 60,
          pageLeft: 180,
          pageRight: 600,
          pageBottom: 240,
        },
        text: 'Publish Q2 release notes new',
        value: 'Publish Q2 release notes new',
      },
    });

    const bounds = getStepCardAnnotationBounds(step);

    expect(bounds.thumbnail.x).toBeCloseTo(14.285, 2);
    expect(bounds.thumbnail.y).toBeCloseTo(33.333, 2);
    expect(bounds.thumbnail.width).toBeCloseTo(61.904, 2);
    expect(bounds.thumbnail.height).toBeCloseTo(22.222, 2);
  });
});
