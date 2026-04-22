import { describe, expect, it } from 'vitest';
import {
  deriveCapturePageState,
  type RetainedCaptureSnapshot,
} from '../capture-page-state';
import type { CapturedStep } from '../../types/step';

function makeStep(id: string): CapturedStep {
  return {
    id,
    index: 0,
    url: 'https://example.com',
    pageTitle: 'Example',
    timestamp: 1000,
    stepType: 'click',
    selector: '.target',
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
  };
}

function makeSnapshot(steps: CapturedStep[]): RetainedCaptureSnapshot {
  return {
    steps,
    startedAt: 1000,
  };
}

describe('deriveCapturePageState', () => {
  it('returns the live capture state while capturing', () => {
    const liveSteps = [makeStep('step-1'), makeStep('step-2')];

    const state = deriveCapturePageState({
      session: {
        status: 'capturing',
        steps: liveSteps,
        startedAt: 1000,
      },
      retainedSnapshot: null,
      isFinalizingCapture: false,
      captureError: null,
      captionStatus: 'idle',
      captionError: null,
    });

    expect(state.mode).toBe('capturing');
    expect(state.stepCount).toBe(2);
    expect(state.steps).toEqual(liveSteps);
    expect(state.sessionLogStatusLabel).toBe('ACTIVE');
  });

  it('uses the retained snapshot while processing after stop', () => {
    const retainedSteps = [makeStep('step-1')];

    const state = deriveCapturePageState({
      session: {
        status: 'idle',
        steps: [],
        startedAt: null,
      },
      retainedSnapshot: makeSnapshot(retainedSteps),
      isFinalizingCapture: true,
      captureError: null,
      captionStatus: 'generating',
      captionError: null,
    });

    expect(state.mode).toBe('processing');
    expect(state.stepCount).toBe(1);
    expect(state.steps).toEqual(retainedSteps);
    expect(state.sessionLogStatusLabel).toBe('PROCESSING');
  });

  it('keeps the retained snapshot visible for error rendering', () => {
    const retainedSteps = [makeStep('step-1')];

    const state = deriveCapturePageState({
      session: {
        status: 'idle',
        steps: [],
        startedAt: null,
      },
      retainedSnapshot: makeSnapshot(retainedSteps),
      isFinalizingCapture: false,
      captureError: null,
      captionStatus: 'error',
      captionError: 'Caption generation failed',
    });

    expect(state.mode).toBe('error');
    expect(state.stepCount).toBe(1);
    expect(state.steps).toEqual(retainedSteps);
    expect(state.errorMessage).toBe('Caption generation failed');
    expect(state.sessionLogStatusLabel).toBe('ERROR');
  });

  it('returns idle with an empty log once processing is complete', () => {
    const state = deriveCapturePageState({
      session: {
        status: 'idle',
        steps: [],
        startedAt: null,
      },
      retainedSnapshot: makeSnapshot([makeStep('step-1')]),
      isFinalizingCapture: false,
      captureError: null,
      captionStatus: 'complete',
      captionError: null,
    });

    expect(state.mode).toBe('idle');
    expect(state.stepCount).toBe(0);
    expect(state.steps).toEqual([]);
    expect(state.sessionLogStatusLabel).toBe('IDLE');
  });
});
