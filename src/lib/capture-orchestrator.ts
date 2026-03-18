import type { SnapdocProject } from '../types/step';
import type { CaptureSession } from './storage';

type SessionStatus = CaptureSession['status'];

const ALLOWED_TRANSITIONS: Record<SessionStatus, SessionStatus[]> = {
  idle: ['capturing'],
  capturing: ['processing', 'editing', 'idle', 'error'],
  processing: ['capturing', 'editing', 'error', 'idle'],
  editing: ['capturing', 'idle'],
  error: ['idle', 'capturing'],
};

export function transitionCaptureSession(
  session: CaptureSession,
  nextStatus: SessionStatus,
  overrides: Partial<CaptureSession> = {},
): CaptureSession {
  if (
    session.status !== nextStatus &&
    !ALLOWED_TRANSITIONS[session.status].includes(nextStatus)
  ) {
    throw new Error(
      `Invalid capture session transition: ${session.status} -> ${nextStatus}`,
    );
  }

  return {
    ...session,
    ...overrides,
    status: nextStatus,
  };
}

export function createCaptureSession(activeTabId: number): CaptureSession {
  return {
    status: 'capturing',
    activeTabId,
    steps: [],
    startedAt: Date.now(),
    recaptureMode: false,
    recaptureProjectId: null,
    recaptureStepId: null,
  };
}

export function appendStepToSession(
  session: CaptureSession,
  step: CaptureSession['steps'][number],
): CaptureSession {
  const existingIndex = session.steps.findIndex(
    (existingStep) => existingStep.id === step.id,
  );

  if (existingIndex === -1) {
    return {
      ...session,
      steps: [...session.steps, step],
    };
  }

  const steps = [...session.steps];
  steps[existingIndex] = step;

  return {
    ...session,
    steps,
  };
}

export function createProjectFromSession(session: CaptureSession): SnapdocProject {
  const createdAt = session.startedAt ?? Date.now();

  return {
    id: crypto.randomUUID(),
    name: `Guide ${new Date(createdAt).toISOString()}`,
    createdAt,
    updatedAt: Date.now(),
    steps: session.steps,
    status: 'editing',
  };
}
