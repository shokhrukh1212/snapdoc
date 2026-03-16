import { deepQuerySelector } from './shadow-dom';

interface SavedAnnotationState {
  element: HTMLElement;
  outline: string;
  outlineOffset: string;
}

const activeAnnotations = new Map<string, SavedAnnotationState>();

function findElement(selector: string): Element | null {
  if (selector.includes('>>>')) {
    return deepQuerySelector(selector);
  }

  return document.querySelector(selector);
}

export function applyAnnotation(stepId: string, selector: string): boolean {
  const element = findElement(selector);
  if (!(element instanceof HTMLElement)) {
    return false;
  }

  activeAnnotations.set(stepId, {
    element,
    outline: element.style.outline,
    outlineOffset: element.style.outlineOffset,
  });

  element.style.outline = '3px solid #FFD700';
  element.style.outlineOffset = '2px';
  element.setAttribute('data-snapdoc-annotation', stepId);

  return true;
}

export function removeAnnotation(stepId: string): boolean {
  const savedState = activeAnnotations.get(stepId);
  if (!savedState) {
    return false;
  }

  savedState.element.style.outline = savedState.outline;
  savedState.element.style.outlineOffset = savedState.outlineOffset;
  savedState.element.removeAttribute('data-snapdoc-annotation');

  activeAnnotations.delete(stepId);
  return true;
}

export function isAnnotationElement(element: Element): boolean {
  return element.closest('[data-snapdoc-annotation]') !== null;
}
