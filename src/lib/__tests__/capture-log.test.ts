import { describe, expect, it } from 'vitest';
import {
  buildCaptureLogItem,
  formatCaptureLogTimestamp,
  getCaptureLogDescription,
  getCaptureLogIconKey,
  getCaptureLogTypeLabel,
} from '../capture-log';
import type { CapturedStep } from '../../types/step';

function makeStep(overrides: Partial<CapturedStep> = {}): CapturedStep {
  return {
    id: 'step-1',
    index: 0,
    url: 'https://example.com/tasks',
    pageTitle: 'Tasks',
    timestamp: new Date(2024, 0, 1, 20, 11, 51).getTime(),
    stepType: 'click',
    selector: '.save-button',
    elementMetadata: {
      tagName: 'button',
      id: null,
      classList: ['save-button'],
      ariaLabel: null,
      innerText: 'Save changes',
      placeholder: null,
      dataTestId: null,
      boundingRect: {
        top: 10,
        left: 10,
        width: 120,
        height: 40,
        right: 130,
        bottom: 50,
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

describe('capture-log presenters', () => {
  it('formats click steps into uppercase type, icon key, and readable description', () => {
    const step = makeStep();

    expect(getCaptureLogTypeLabel(step)).toBe('CLICK');
    expect(getCaptureLogIconKey(step)).toBe('click');
    expect(getCaptureLogDescription(step)).toBe('Clicked Save changes');
  });

  it('uses the page title for navigation descriptions', () => {
    const step = makeStep({
      stepType: 'navigate',
      pageTitle: 'Account Settings',
      elementMetadata: {
        ...makeStep().elementMetadata,
        innerText: null,
      },
    });

    expect(getCaptureLogDescription(step)).toBe('Opened Account Settings');
  });

  it('formats timestamps as 2-digit times', () => {
    expect(formatCaptureLogTimestamp(new Date(2024, 0, 1, 20, 11, 51).getTime(), 'en-US')).toBe(
      '08:11:51 PM',
    );
  });

  it('builds a full log item payload', () => {
    const item = buildCaptureLogItem(makeStep(), 'en-US');

    expect(item).toEqual({
      id: 'step-1',
      iconKey: 'click',
      typeLabel: 'CLICK',
      description: 'Clicked Save changes',
      timestampLabel: '08:11:51 PM',
    });
  });
});
