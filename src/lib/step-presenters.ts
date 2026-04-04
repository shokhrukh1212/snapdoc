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
    case 'scroll':
      return 'Scroll';
    case 'select':
      return 'Select';
    case 'click':
    default:
      return 'Click';
  }
}

export function describeRecentAction(step: CapturedStep): string {
  const meta = step.elementMetadata;

  // Checkbox / radio: use "Check/Uncheck" or "Select" with the associated label
  if (meta.inputType === 'checkbox' || meta.inputType === 'radio') {
    const labelText = meta.associatedLabel || getPrimaryLabel(meta);
    if (meta.inputType === 'radio') {
      return labelText ? `Selected ${labelText}` : 'Selected an option';
    }
    const verb = meta.checked ? 'Checked' : 'Unchecked';
    return labelText ? `${verb} ${labelText}` : `${verb} a checkbox`;
  }

  const label = getPrimaryLabel(meta);

  switch (step.stepType) {
    case 'input':
      return label ? `Entered ${label}` : 'Entered text';
    case 'navigate':
      return label ? `Opened ${label}` : 'Opened a new page';
    case 'scroll':
      return label ? `Scrolled to ${label}` : 'Scrolled the page';
    case 'select':
      return label ? `Selected ${label}` : 'Selected an option';
    case 'click':
    default:
      return label ? `Clicked ${label}` : 'Clicked an element';
  }
}
