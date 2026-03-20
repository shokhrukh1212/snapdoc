import type { CapturedStep, StepElementMetadata } from '../types/step';

function getPrimaryLabel(metadata: StepElementMetadata): string | null {
  const candidates = [
    metadata.ariaLabel,
    metadata.innerText,
    metadata.placeholder,
    metadata.dataTestId,
  ];

  for (const candidate of candidates) {
    const normalized = candidate?.replace(/\s+/g, ' ').trim();

    if (normalized) {
      return normalized.length > 40 ? `${normalized.slice(0, 40)}...` : normalized;
    }
  }

  return null;
}

export function getStepTypeLabel(step: CapturedStep): string {
  switch (step.stepType) {
    case 'input':
      return 'Input';
    case 'navigate':
      return 'Navigate';
    case 'click':
    default:
      return 'Click';
  }
}

export function describeRecentAction(step: CapturedStep): string {
  const label = getPrimaryLabel(step.elementMetadata);

  switch (step.stepType) {
    case 'input':
      return label ? `Entered ${label}` : 'Entered text';
    case 'navigate':
      return label ? `Opened ${label}` : 'Opened a new page';
    case 'click':
    default:
      return label ? `Clicked ${label}` : 'Clicked an element';
  }
}
