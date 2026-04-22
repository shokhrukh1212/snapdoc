import type { CapturedStep } from '../types/step';
import { getResolvedStepType } from './step-editor';
import { describeRecentAction } from './step-presenters';

export type CaptureLogIconKey =
  | 'click'
  | 'input'
  | 'navigate'
  | 'scroll'
  | 'select'
  | 'checkbox';

export interface CaptureLogItem {
  id: string;
  iconKey: CaptureLogIconKey;
  typeLabel: string;
  description: string;
  timestampLabel: string;
}

function normalize(value: string | null | undefined): string | null {
  const normalized = value?.replace(/\s+/g, ' ').trim();
  return normalized ? normalized : null;
}

function capitalizeSentence(value: string): string {
  if (!value) {
    return value;
  }

  return value.charAt(0).toUpperCase() + value.slice(1);
}

function buildDescription(step: CapturedStep): string {
  const resolvedType = getResolvedStepType(step);

  if (resolvedType === 'navigate') {
    const pageTitle = normalize(step.pageTitle);
    if (pageTitle) {
      return `Opened ${pageTitle}`;
    }
  }

  return capitalizeSentence(describeRecentAction(step));
}

export function getCaptureLogIconKey(step: CapturedStep): CaptureLogIconKey {
  return getResolvedStepType(step);
}

export function getCaptureLogTypeLabel(step: CapturedStep): string {
  return getResolvedStepType(step).toUpperCase();
}

export function getCaptureLogDescription(step: CapturedStep): string {
  return buildDescription(step);
}

export function formatCaptureLogTimestamp(
  timestamp: number,
  locales?: string | string[],
): string {
  return new Date(timestamp).toLocaleTimeString(locales, {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function buildCaptureLogItem(
  step: CapturedStep,
  locales?: string | string[],
): CaptureLogItem {
  return {
    id: step.id,
    iconKey: getCaptureLogIconKey(step),
    typeLabel: getCaptureLogTypeLabel(step),
    description: getCaptureLogDescription(step),
    timestampLabel: formatCaptureLogTimestamp(step.timestamp, locales),
  };
}
