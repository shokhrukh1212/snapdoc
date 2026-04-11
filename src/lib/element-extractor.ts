import { generateSelector, isDynamicId } from './selector-generator';
import type {
  FieldState,
  ParentContext,
  SemanticContainerIdentity,
  SemanticTargetType,
  StepElementMetadata,
} from '../types/step';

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

function normalizeText(value: string | null | undefined): string {
  return value?.replace(/\s+/g, ' ').trim() ?? '';
}

function normalizeList(values: Array<string | null | undefined>): string[] {
  return values
    .map((value) => normalizeText(value))
    .filter(Boolean);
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

const CONTAINER_CLASS_HINT = /(card|item|task|row|panel|dialog|modal|list-item|board-item|cell|tile)/i;
const GROUP_CLASS_HINT = /(column|lane|section|group|list|board|table|grid|toolbar|nav|sidebar)/i;
const TITLE_HINT = /(title|name|subject|summary|heading)/i;
const STATUS_HINT = /(status|state|stage|workflow|progress)/i;
const ASSIGNEE_HINT = /(assignee|owner|reviewer|member|user|people|person|contact)/i;
const USER_NAME_HINT = /^(?:[A-Z]{1,3}\s+)?[A-Z][a-z]+(?:\s+[A-Z][a-z]+){0,2}$/;

function getStableNodeId(element: Element): string | null {
  const candidates = [
    element.getAttribute('data-card-id'),
    element.getAttribute('data-id'),
    element.getAttribute('data-key'),
    element.id,
  ];

  for (const candidate of candidates) {
    if (!candidate) continue;
    if (candidate === element.id && isDynamicId(candidate)) continue;
    return candidate;
  }

  return null;
}

function getOwnOrHeadingText(element: Element): string | null {
  const aria = normalizeText(element.getAttribute('aria-label'));
  if (aria) return aria.slice(0, 80);

  const heading = element.querySelector('h1, h2, h3, h4, h5, h6, [role="heading"]');
  if (heading instanceof HTMLElement) {
    const headingText = normalizeText(heading.innerText || heading.textContent);
    if (headingText && headingText.length <= 80) {
      return headingText.slice(0, 80);
    }
  }

  if (element instanceof HTMLInputElement || element instanceof HTMLSelectElement || element instanceof HTMLTextAreaElement) {
    const label = findAssociatedLabel(element);
    if (label) return label.slice(0, 80);
  }

  const text = normalizeText((element as HTMLElement).innerText ?? element.textContent);
  if (!text) return null;
  if (text.length <= 80) return text;

  const shortLine = text
    .split(/[\n\r]/)
    .map((line) => line.trim())
    .find((line) => line.length > 0 && line.length <= 60);
  return shortLine ? shortLine.slice(0, 60) : null;
}

function getElementHintText(element: Element): string {
  return normalizeList([
    element.getAttribute('aria-label'),
    element.getAttribute('data-testid'),
    element.getAttribute('role'),
    element.tagName.toLowerCase(),
    Array.from(element.classList).join(' '),
    getOwnOrHeadingText(element),
  ]).join(' ');
}

function getElementIndex(element: Element): number | null {
  const parent = element.parentElement;
  if (!parent) return null;
  const siblings = Array.from(parent.children);
  const index = siblings.indexOf(element);
  return index >= 0 ? index : null;
}

function buildContainerIdentity(element: Element | null): SemanticContainerIdentity | null {
  if (!element) return null;

  let selector: string | null = null;
  try {
    selector = generateSelector(element);
  } catch {
    selector = null;
  }

  return {
    selector,
    label: getOwnOrHeadingText(element),
    role: element.getAttribute('role') ?? element.tagName.toLowerCase(),
    id: getStableNodeId(element),
    index: getElementIndex(element),
    fingerprint: buildAncestorFingerprint(element, 3),
  };
}

function buildAncestorFingerprint(element: Element, depth: number): string {
  const parts: string[] = [];
  let current: Element | null = element;

  for (let index = 0; index < depth && current; index += 1) {
    const parent = current.parentElement;
    const siblingIndex = parent ? Array.from(parent.children).indexOf(current) : 0;
    parts.push(
      [
        current.tagName.toLowerCase(),
        current.getAttribute('role') ?? '',
        getStableNodeId(current) ?? '',
        siblingIndex >= 0 ? siblingIndex : '',
      ].join(':'),
    );
    current = parent;
  }

  return parts.join(' > ');
}

function findNearestItemContainer(element: Element): Element | null {
  let current: Element | null = element.parentElement;

  while (current && current.tagName !== 'BODY' && current.tagName !== 'HTML') {
    const tag = current.tagName.toLowerCase();
    const role = current.getAttribute('role');
    const hintText = getElementHintText(current);

    if (
      getStableNodeId(current) ||
      role === 'article' ||
      role === 'listitem' ||
      role === 'row' ||
      role === 'dialog' ||
      tag === 'article' ||
      tag === 'li' ||
      tag === 'tr' ||
      tag === 'dialog' ||
      CONTAINER_CLASS_HINT.test(hintText)
    ) {
      return current;
    }

    current = current.parentElement;
  }

  return null;
}

function findNearestGroupContainer(element: Element, itemContainer: Element | null): Element | null {
  let current: Element | null = (itemContainer ?? element).parentElement;

  while (current && current.tagName !== 'BODY' && current.tagName !== 'HTML') {
    const tag = current.tagName.toLowerCase();
    const role = current.getAttribute('role');
    const hintText = getElementHintText(current);
    const label = getOwnOrHeadingText(current);

    if (
      role === 'region' ||
      role === 'group' ||
      role === 'list' ||
      role === 'table' ||
      tag === 'section' ||
      tag === 'main' ||
      tag === 'aside' ||
      tag === 'nav' ||
      GROUP_CLASS_HINT.test(hintText) ||
      (label && label.length <= 40)
    ) {
      return current;
    }

    current = current.parentElement;
  }

  return null;
}

function inferSemanticRole(
  element: Element,
  semanticTargetType: SemanticTargetType,
  labelText: string,
): string | null {
  switch (semanticTargetType) {
    case 'title':
      return element.tagName.toLowerCase() === 'input' ? 'title-input' : 'title-text';
    case 'status':
      return element.tagName.toLowerCase() === 'select' ? 'status-select' : 'status-control';
    case 'assignee':
      return 'assignee-slot';
    case 'button':
      return 'action-button';
    case 'field':
      if (TITLE_HINT.test(labelText)) return 'title-field';
      if (STATUS_HINT.test(labelText)) return 'status-field';
      if (ASSIGNEE_HINT.test(labelText)) return 'assignee-field';
      return 'form-field';
    case 'generic':
    default:
      return null;
  }
}

function inferSemanticTargetType(
  element: Element,
  associatedLabel: string | null,
  innerText: string | null,
): SemanticTargetType {
  const tag = element.tagName.toLowerCase();
  const role = normalizeText(element.getAttribute('role'));
  const hintText = normalizeList([
    associatedLabel,
    innerText,
    element.getAttribute('aria-label'),
    element.getAttribute('data-testid'),
    Array.from(element.classList).join(' '),
    role,
  ]).join(' ').toLowerCase();

  if (STATUS_HINT.test(hintText)) return 'status';
  if (ASSIGNEE_HINT.test(hintText)) return 'assignee';
  if (TITLE_HINT.test(hintText) || /^h[1-6]$/.test(tag)) return 'title';
  if (tag === 'button' || role === 'button') return 'button';
  if (tag === 'input' || tag === 'textarea' || tag === 'select') return 'field';
  return 'generic';
}

function inferIsUserIdentity(
  element: Element,
  associatedLabel: string | null,
  innerText: string | null,
): boolean {
  const text = normalizeText(innerText) || normalizeText(associatedLabel) || normalizeText(element.getAttribute('aria-label'));
  if (!text) return false;
  if (ASSIGNEE_HINT.test(getElementHintText(element))) return true;
  return USER_NAME_HINT.test(text);
}

function extractKnownValues(element: Element, semanticTargetType: SemanticTargetType): string[] {
  if (element instanceof HTMLSelectElement) {
    return Array.from(element.options)
      .map((option) => normalizeText(option.text))
      .filter(Boolean)
      .slice(0, 12);
  }

  if (semanticTargetType !== 'status') {
    return [];
  }

  const parent = element.parentElement;
  if (!parent) {
    return [];
  }

  const values = Array.from(parent.children)
    .map((child) => getOwnOrHeadingText(child))
    .map((text) => normalizeText(text))
    .filter((text) => text.length > 0 && text.length <= 40);

  return Array.from(new Set(values)).slice(0, 12);
}

function getNullSentinels(semanticTargetType: SemanticTargetType): string[] {
  switch (semanticTargetType) {
    case 'assignee':
      return ['unassigned', 'none', 'no assignee', ''];
    case 'field':
      return ['', 'none', 'n/a'];
    case 'title':
      return ['', 'untitled'];
    case 'status':
    default:
      return [];
  }
}

function extractFieldState(
  element: Element,
  placeholder: string | null,
  associatedLabel: string | null,
): FieldState | null {
  if (element instanceof HTMLInputElement) {
    return {
      value: normalizeText(element.value) || null,
      selectedOption: null,
      checked: element.type === 'checkbox' || element.type === 'radio' ? element.checked : null,
      placeholder,
      associatedLabel,
    };
  }

  if (element instanceof HTMLSelectElement) {
    return {
      value: normalizeText(element.value) || null,
      selectedOption: normalizeText(
        element.options[element.selectedIndex]?.text ?? element.value,
      ) || null,
      checked: null,
      placeholder,
      associatedLabel,
    };
  }

  if (element instanceof HTMLTextAreaElement) {
    return {
      value: normalizeText(element.value) || null,
      selectedOption: null,
      checked: null,
      placeholder,
      associatedLabel,
    };
  }

  return null;
}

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
  const innerText = toTextSnippet(htmlElement.innerText ?? element.textContent, 200);
  const placeholder = element.getAttribute('placeholder');
  const associatedLabel = findAssociatedLabel(element);
  const itemContainer = findNearestItemContainer(element);
  const groupContainer = findNearestGroupContainer(element, itemContainer);
  const semanticTargetType = inferSemanticTargetType(element, associatedLabel, innerText);
  const fieldState = extractFieldState(element, placeholder, associatedLabel);

  const metadata: StepElementMetadata = {
    metadataVersion: 2,
    tagName: element.tagName.toLowerCase(),
    id: element.id || null,
    classList: Array.from(element.classList),
    ariaLabel: element.getAttribute('aria-label'),
    innerText,
    placeholder,
    dataTestId: element.getAttribute('data-testid'),
    boundingRect: toBoundingRect(element),
    parentContext: extractParentContext(element),
    associatedLabel,
    semanticTargetType,
    semanticRole: inferSemanticRole(element, semanticTargetType, getElementHintText(element)),
    containerIdentity: buildContainerIdentity(itemContainer),
    groupContext: buildContainerIdentity(groupContainer),
    structuralFingerprint: {
      parentChain: buildAncestorFingerprint(element, 4),
      siblingIndex: getElementIndex(element),
      siblingCount: element.parentElement?.children.length ?? null,
    },
    fieldState,
    knownValues: extractKnownValues(element, semanticTargetType),
    nullSentinels: getNullSentinels(semanticTargetType),
    isUserIdentity: inferIsUserIdentity(element, associatedLabel, innerText),
  };

  // For input elements, capture the input type, state, and visible label
  if (element instanceof HTMLInputElement) {
    metadata.inputType = element.type.toLowerCase();
    if (metadata.inputType === 'checkbox' || metadata.inputType === 'radio') {
      metadata.checked = element.checked;
    }
  }

  // For select and textarea, also capture the visible label
  if (element instanceof HTMLSelectElement || element instanceof HTMLTextAreaElement) {
    metadata.associatedLabel = associatedLabel;
  }

  return metadata;
}
