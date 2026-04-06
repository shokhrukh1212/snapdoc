import type { CapturedStep, StepElementMetadata } from '../types/step';

function getPrimaryLabel(metadata: StepElementMetadata): string | null {
  const candidates = [
    metadata.ariaLabel,
    metadata.associatedLabel,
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
    case 'checkbox':
      return 'checkbox';
    case 'input':
      return 'input';
    case 'navigate':
      return 'navigate';
    case 'scroll':
      return 'scroll';
    case 'select':
      return 'select';
    case 'click':
    default:
      return 'click';
  }
}

export function describeRecentAction(step: CapturedStep): string {
  const meta = step.elementMetadata;

  // Checkbox / radio: use "check/uncheck" or "select" with the associated label
  if (meta.inputType === 'checkbox' || meta.inputType === 'radio') {
    const labelText = meta.associatedLabel || getPrimaryLabel(meta);
    if (meta.inputType === 'radio') {
      return labelText ? `selected ${labelText}` : 'selected an option';
    }
    const verb = meta.checked ? 'checked' : 'unchecked';
    return labelText ? `${verb} ${labelText}` : `${verb} a checkbox`;
  }

  const label = getPrimaryLabel(meta);

  switch (step.stepType) {
    case 'checkbox': {
      const verb = meta.checked ? 'checked' : 'unchecked';
      return label ? `${verb} ${label}` : `${verb} a checkbox`;
    }
    case 'input':
      return label ? `enter text in ${label}` : 'enter text in the field';
    case 'navigate':
      return label ? `opened ${label}` : 'opened a new page';
    case 'scroll':
      return label ? `scrolled to ${label}` : 'scrolled the page';
    case 'select':
      return label ? `selected ${label}` : 'selected an option';
    case 'click':
    default:
      return label ? `clicked ${label}` : 'clicked an element';
  }
}
