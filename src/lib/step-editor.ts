import type { CapturedStep } from '../types/step';

function normalize(value: string | null | undefined): string | null {
  const normalized = value?.replace(/\s+/g, ' ').trim();
  return normalized ? normalized : null;
}

export function isManualStep(step: CapturedStep): boolean {
  return step.selector.trim().length === 0;
}

export function getDefaultTargetElement(step: CapturedStep): string {
  const candidates = [
    step.elementMetadata.ariaLabel,
    step.elementMetadata.associatedLabel,
    step.elementMetadata.innerText,
    step.elementMetadata.placeholder,
    step.elementMetadata.dataTestId,
  ];

  for (const candidate of candidates) {
    const normalized = normalize(candidate);
    if (normalized) {
      return normalized;
    }
  }

  if (isManualStep(step)) {
    return '';
  }

  const pageTitle = normalize(step.pageTitle);
  if (pageTitle) {
    return pageTitle;
  }

  return 'selected element';
}

export function getResolvedStepType(step: CapturedStep): CapturedStep['stepType'] {
  return step.userEditedStepType ?? step.stepType;
}

export function getResolvedTargetElement(step: CapturedStep): string {
  return normalize(step.userEditedTargetElement) ?? getDefaultTargetElement(step);
}

function lowercaseFirst(value: string): string {
  return value ? value.charAt(0).toLowerCase() + value.slice(1) : value;
}

export function getResolvedCaption(step: CapturedStep): string {
  if (isManualStep(step)) {
    const raw = normalize(step.userEditedCaption) ?? normalize(step.caption) ?? '';
    return lowercaseFirst(raw);
  }

  const raw =
    normalize(step.userEditedCaption) ??
    normalize(step.caption) ??
    normalize(step.elementMetadata.ariaLabel) ??
    normalize(step.elementMetadata.innerText) ??
    `Step ${step.index + 1}: ${getResolvedTargetElement(step)}`;

  return lowercaseFirst(raw);
}

export function getResolvedNotes(step: CapturedStep): string {
  return normalize(step.userNotes) ?? '';
}
