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
  '[role="option"]',
  '[role="switch"]',
  '[role="treeitem"]',
  '[role="combobox"]',
  '[contenteditable="true"]',
  '[tabindex]:not([tabindex="-1"])',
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

export function resolveCaptureElement(element: Element): Element | null {
  const tag = element.tagName;
  if (tag === 'BODY' || tag === 'HTML') {
    console.log('[Snapdoc:Capture] junk filter: ignored click on', tag);
    return null;
  }

  const interactive = element.closest(INTERACTIVE_SELECTOR);

  if (interactive) {
    // Normalize label clicks to their associated checkbox/radio input.
    // This prevents double-capture: clicking a <label> causes the browser
    // to dispatch a synthetic click on its associated <input>, producing
    // two separate events. By resolving both to the same input element,
    // the debounce in content-runtime.ts sees the same selector and blocks
    // the second one.
    if (interactive.tagName === 'LABEL') {
      const label = interactive as HTMLLabelElement;
      const forId = label.htmlFor;
      const associatedInput: HTMLInputElement | null = forId
        ? (document.getElementById(forId) as HTMLInputElement | null)
        : label.querySelector<HTMLInputElement>(
            'input[type="checkbox"], input[type="radio"]',
          );
      if (
        associatedInput &&
        (associatedInput.type === 'checkbox' ||
          associatedInput.type === 'radio')
      ) {
        console.log(
          '[Snapdoc:Capture] label→input normalization for',
          associatedInput.type,
        );
        return associatedInput;
      }
    }
    return interactive;
  }

  // Fallback: walk up to 3 ancestor levels looking for an element with
  // cursor:pointer and meaningful text content (catches custom clickable
  // elements that lack ARIA roles or semantic tags).
  let el: Element | null = element;
  for (let depth = 0; depth < 3 && el; depth++) {
    if (el.tagName === 'BODY' || el.tagName === 'HTML') break;
    if (el instanceof HTMLElement) {
      const computed = window.getComputedStyle(el);
      const text = el.innerText?.trim();
      if (computed.cursor === 'pointer' && text && text.length > 0 && text.length < 200) {
        console.log('[Snapdoc:Capture] cursor:pointer fallback matched:', el.tagName, text.slice(0, 40));
        return el;
      }
    }
    el = el.parentElement;
  }

  console.log('[Snapdoc:Capture] junk filter: no interactive element found for', element.tagName);
  return null;
}

/**
 * Semantic HTML tags that are likely to be meaningful containers.
 * Used to find the nearest "landmark" ancestor for better context.
 */
const SEMANTIC_CONTAINER_TAGS = new Set([
  'section', 'article', 'nav', 'header', 'main', 'aside',
  'li', 'td', 'th', 'tr', 'ul', 'ol',
  'dialog', 'details', 'summary', 'figure',
]);

/**
 * Walk up to 5 ancestor levels to find the nearest semantic container's label.
 * Returns aria-label, data-testid, or short text content of the nearest
 * landmark element. Used to identify "column names" for Kanban moves, etc.
 */
function findNearestLandmarkLabel(element: Element): string | null {
  let el: Element | null = element.parentElement;
  for (let depth = 0; depth < 5 && el; depth++) {
    if (el.tagName === 'BODY' || el.tagName === 'HTML') break;

    // 1. aria-label is the most reliable
    const ariaLabel = el.getAttribute('aria-label');
    if (ariaLabel?.trim()) return ariaLabel.trim().slice(0, 60);

    const role = el.getAttribute('role');
    const dataTestId = el.getAttribute('data-testid');
    const tag = el.tagName.toLowerCase();

    if (role || dataTestId || SEMANTIC_CONTAINER_TAGS.has(tag)) {
      // 2. Look for a heading inside the container
      const heading = el.querySelector('h1, h2, h3, h4, h5, h6, [role="heading"]');
      if (heading) {
        const headingText = (heading as HTMLElement).innerText?.replace(/\s+/g, ' ').trim();
        if (headingText && headingText.length > 0 && headingText.length <= 80) {
          return headingText.slice(0, 60);
        }
      }

      // 3. Short direct text content
      const htmlEl = el instanceof HTMLElement ? el : null;
      const text = htmlEl?.innerText?.replace(/\s+/g, ' ').trim() ?? '';
      if (text && text.length > 0 && text.length <= 80) return text.slice(0, 60);

      // 4. For long text containers, use the first line
      if (text && text.length > 80) {
        const firstLine = text.split(/[\n\r]/).find((line: string) => line.trim().length > 0)?.trim();
        if (firstLine && firstLine.length <= 60) return firstLine;
      }

      if (dataTestId) return dataTestId;
      if (role) return role;
    }

    el = el.parentElement;
  }
  return null;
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
    nearestLandmarkLabel: findNearestLandmarkLabel(element),
  };
}

/**
 * For checkbox/radio inputs, find the human-readable label text.
 * Checks: <label for="id">, wrapping <label>, aria-label, aria-labelledby.
 */
function findAssociatedLabel(element: Element): string | null {
  // 1. aria-label on the element itself
  const ariaLabel = element.getAttribute('aria-label');
  if (ariaLabel?.trim()) return ariaLabel.trim();

  // 2. aria-labelledby → read the referenced element's text
  const labelledBy = element.getAttribute('aria-labelledby');
  if (labelledBy) {
    const labelEl = document.getElementById(labelledBy);
    if (labelEl?.textContent?.trim()) return labelEl.textContent.trim();
  }

  // 3. <label for="elementId"> anywhere in the document
  if (element.id) {
    const labelFor = document.querySelector<HTMLLabelElement>(
      `label[for="${CSS.escape(element.id)}"]`,
    );
    if (labelFor?.textContent?.trim()) return labelFor.textContent.trim();
  }

  // 4. Wrapping <label> ancestor
  const closestLabel = element.closest('label');
  if (closestLabel?.textContent?.trim()) return closestLabel.textContent.trim();

  // 5. Adjacent sibling text (common pattern: <input> <span>Label</span>)
  const nextSibling = element.nextElementSibling;
  if (
    nextSibling &&
    (nextSibling.tagName === 'SPAN' || nextSibling.tagName === 'LABEL') &&
    nextSibling.textContent?.trim()
  ) {
    return nextSibling.textContent.trim();
  }

  return null;
}

export function extractElementMetadata(element: Element): StepElementMetadata {
  const htmlElement = element as HTMLElement;

  const metadata: StepElementMetadata = {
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

  // For input elements, capture the input type, state, and visible label
  if (element instanceof HTMLInputElement) {
    metadata.inputType = element.type.toLowerCase();
    metadata.associatedLabel = findAssociatedLabel(element);
    if (metadata.inputType === 'checkbox' || metadata.inputType === 'radio') {
      metadata.checked = element.checked;
    }
  }

  // For select and textarea, also capture the visible label
  if (element instanceof HTMLSelectElement || element instanceof HTMLTextAreaElement) {
    metadata.associatedLabel = findAssociatedLabel(element);
  }

  return metadata;
}
