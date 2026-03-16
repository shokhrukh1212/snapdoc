type SelectorRoot = Document | ShadowRoot;

const DYNAMIC_ID_PATTERNS = [
  /[0-9a-f]{8}-/i,
  /\d{10,}/,
  /react/i,
  /:r/i,
  /ember/i,
  /^:[\w-]+:$/,
];

const DYNAMIC_CLASS_PATTERNS = [
  /[0-9a-f]{6,}/i,
  /\d{4,}/,
  /^css-/i,
  /^jsx-/i,
  /^sc-/i,
  /^chakra-/i,
  /^mantine-/i,
  /^ember/i,
  /^react/i,
];

function escapeIdentifier(value: string): string {
  return CSS.escape(value);
}

function escapeAttributeValue(value: string): string {
  return value.replaceAll('\\', '\\\\').replaceAll('"', '\\"');
}

function isUniqueSelector(
  root: SelectorRoot,
  selector: string,
  element: Element,
): boolean {
  try {
    const matches = root.querySelectorAll(selector);
    return matches.length === 1 && matches[0] === element;
  } catch {
    return false;
  }
}

function isRootBoundary(
  element: Element,
  root: SelectorRoot,
): boolean {
  if (root instanceof ShadowRoot) {
    return element.parentNode === root;
  }

  return element.tagName === 'BODY';
}

function buildNthChildPath(
  element: Element,
  root: SelectorRoot,
): string {
  const segments: string[] = [];
  let current: Element | null = element;

  while (current) {
    const parent: Element | null = current.parentElement;
    const siblings = parent ? Array.from(parent.children) : [];
    const index = parent ? siblings.indexOf(current) + 1 : 1;

    segments.unshift(
      `${current.tagName.toLowerCase()}:nth-child(${index})`,
    );

    if (isRootBoundary(current, root)) {
      break;
    }

    current = parent;
  }

  return root instanceof ShadowRoot ? segments.join(' > ') : `body > ${segments.slice(1).join(' > ')}`;
}

function isStableClassName(className: string): boolean {
  return !DYNAMIC_CLASS_PATTERNS.some((pattern) => pattern.test(className));
}

function tryClassComboSelector(
  element: Element,
  root: SelectorRoot,
): string | null {
  const stableClasses = Array.from(element.classList)
    .filter(Boolean)
    .filter(isStableClassName)
    .slice(0, 6);

  if (stableClasses.length === 0) {
    return null;
  }

  const tagName = element.tagName.toLowerCase();

  for (const className of stableClasses) {
    const selector = `${tagName}.${escapeIdentifier(className)}`;
    if (isUniqueSelector(root, selector, element)) {
      return selector;
    }
  }

  for (let index = 0; index < stableClasses.length; index += 1) {
    for (let nextIndex = index + 1; nextIndex < stableClasses.length; nextIndex += 1) {
      const selector = `${tagName}.${escapeIdentifier(stableClasses[index])}.${escapeIdentifier(stableClasses[nextIndex])}`;
      if (isUniqueSelector(root, selector, element)) {
        return selector;
      }
    }
  }

  return null;
}

export function isDynamicId(id: string): boolean {
  return DYNAMIC_ID_PATTERNS.some((pattern) => pattern.test(id));
}

export function generateSelector(
  element: Element,
  root: SelectorRoot = document,
): string {
  const dataTestId = element.getAttribute('data-testid');
  if (dataTestId) {
    const attributeSelector = `[data-testid="${escapeAttributeValue(dataTestId)}"]`;
    if (isUniqueSelector(root, attributeSelector, element)) {
      return attributeSelector;
    }

    const tagSelector = `${element.tagName.toLowerCase()}${attributeSelector}`;
    if (isUniqueSelector(root, tagSelector, element)) {
      return tagSelector;
    }
  }

  if (element.id && !isDynamicId(element.id)) {
    const idSelector = `#${escapeIdentifier(element.id)}`;
    if (isUniqueSelector(root, idSelector, element)) {
      return idSelector;
    }
  }

  const ariaLabel = element.getAttribute('aria-label');
  if (ariaLabel) {
    const attributeSelector = `[aria-label="${escapeAttributeValue(ariaLabel)}"]`;
    if (isUniqueSelector(root, attributeSelector, element)) {
      return attributeSelector;
    }

    const tagSelector = `${element.tagName.toLowerCase()}${attributeSelector}`;
    if (isUniqueSelector(root, tagSelector, element)) {
      return tagSelector;
    }
  }

  const classSelector = tryClassComboSelector(element, root);
  if (classSelector) {
    return classSelector;
  }

  return buildNthChildPath(element, root);
}
