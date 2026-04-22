import type { CapturedStep } from '../types/step';
import type { CaptureSession } from './storage';

export type CapturePageMode = 'idle' | 'capturing' | 'processing' | 'error';

export interface RetainedCaptureSnapshot {
  steps: CapturedStep[];
  startedAt: number | null;
}

export interface CapturePageStateInput {
  session: Pick<CaptureSession, 'status' | 'steps' | 'startedAt'>;
  retainedSnapshot: RetainedCaptureSnapshot | null;
  isFinalizingCapture: boolean;
  captureError: string | null;
  captionStatus: 'idle' | 'generating' | 'complete' | 'error';
  captionError: string | null;
}

export interface CapturePageState {
  mode: CapturePageMode;
  steps: CapturedStep[];
  stepCount: number;
  sessionLogStatusLabel: string;
  errorMessage: string | null;
}

export function deriveCapturePageState(
  input: CapturePageStateInput,
): CapturePageState {
  const hasLiveCapture = input.session.status === 'capturing';
  const shouldShowRetained =
    input.isFinalizingCapture || input.captionStatus === 'error';
  const retainedSteps = shouldShowRetained
    ? input.retainedSnapshot?.steps ?? []
    : [];
  const displaySteps = hasLiveCapture ? input.session.steps : retainedSteps;
  const errorMessage = input.captureError ?? input.captionError ?? null;

  if (errorMessage) {
    return {
      mode: 'error',
      steps: displaySteps,
      stepCount: displaySteps.length,
      sessionLogStatusLabel: 'ERROR',
      errorMessage,
    };
  }

  if (hasLiveCapture) {
    return {
      mode: 'capturing',
      steps: input.session.steps,
      stepCount: input.session.steps.length,
      sessionLogStatusLabel: 'ACTIVE',
      errorMessage: null,
    };
  }

  if (input.isFinalizingCapture || input.captionStatus === 'generating') {
    return {
      mode: 'processing',
      steps: retainedSteps,
      stepCount: retainedSteps.length,
      sessionLogStatusLabel: 'PROCESSING',
      errorMessage: null,
    };
  }

  return {
    mode: 'idle',
    steps: [],
    stepCount: 0,
    sessionLogStatusLabel: 'IDLE',
    errorMessage: null,
  };
}
