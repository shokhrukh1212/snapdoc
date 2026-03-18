import type { ParentContext, StepElementMetadata } from '../types/step';

const INTERACTIVE_SELECTOR = [
  'button',
  'a[href]',
  'input',
  'select',
  'textarea',
  'label',
  '[role="button"]',
  '[role="link"]',
  '[role="checkbox"]',
  '[role="radio"]',
  '[role="tab"]',
  '[role="menuitem"]',
  '[contenteditable="true"]',
].join(', ');

function toTextSnippet(value: string | null | undefined, maxLength: number): string | null {
  if (!value) {
    return null;
  }

  const normalized = value.replace(/\s+/g, ' ').trim();
  return normalized ? normalized.slice(0, maxLength) : null;
}

function toBoundingRect(element: Element): StepElementMetadata['boundingRect'] {
  const rect = element.getBoundingClientRect();

  return {
    top: rect.top,
    left: rect.left,
    width: rect.width,
    height: rect.height,
    right: rect.right,
    bottom: rect.bottom,
    pageTop: rect.top + window.scrollY,
    pageLeft: rect.left + window.scrollX,
    pageRight: rect.right + window.scrollX,
    pageBottom: rect.bottom + window.scrollY,
  };
}

export function resolveCaptureElement(element: Element): Element {
  return element.closest(INTERACTIVE_SELECTOR) ?? element;
}

export function extractParentContext(element: Element): ParentContext | null {
  const parent = element.parentElement;
  if (!parent || parent.tagName === 'BODY' || parent.tagName === 'HTML') {
    return null;
  }

  return {
    tagName: parent.tagName.toLowerCase(),
    role: parent.getAttribute('role'),
    ariaLabel: parent.getAttribute('aria-label'),
    textSnippet: toTextSnippet(parent.textContent, 100),
  };
}

export function extractElementMetadata(element: Element): StepElementMetadata {
  const htmlElement = element as HTMLElement;

  return {
    tagName: element.tagName.toLowerCase(),
    id: element.id || null,
    classList: Array.from(element.classList),
    ariaLabel: element.getAttribute('aria-label'),
    innerText: toTextSnippet(htmlElement.innerText ?? element.textContent, 200),
    placeholder: element.getAttribute('placeholder'),
    dataTestId: element.getAttribute('data-testid'),
    boundingRect: toBoundingRect(element),
    parentContext: extractParentContext(element),
  };
}
