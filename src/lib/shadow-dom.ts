const SHADOW_SELECTOR_SEPARATOR = ' >>> ';

function isElement(value: unknown): value is Element {
  return value instanceof Element;
}

export function resolveDeepTarget(event: MouseEvent): Element | null {
  const [target] = event.composedPath();
  if (isElement(target)) {
    return target;
  }

  return isElement(event.target) ? event.target : null;
}

export function getShadowHostChain(element: Element): Element[] {
  const hosts: Element[] = [];
  let root = element.getRootNode();

  while (root instanceof ShadowRoot) {
    hosts.unshift(root.host);
    root = root.host.getRootNode();
  }

  return hosts;
}

export function buildShadowSelector(segments: string[]): string | null {
  if (segments.length === 0) {
    return null;
  }

  return segments.join(SHADOW_SELECTOR_SEPARATOR);
}

export function deepQuerySelector(selector: string): Element | null {
  const [match] = deepQuerySelectorAll(selector);
  return match ?? null;
}

export function deepQuerySelectorAll(selector: string): Element[] {
  const segments = selector
    .split(SHADOW_SELECTOR_SEPARATOR)
    .map((segment) => segment.trim())
    .filter(Boolean);

  if (segments.length === 0) {
    return [];
  }

  let matches = Array.from(document.querySelectorAll(segments[0]));

  for (const segment of segments.slice(1)) {
    const nextMatches: Element[] = [];

    for (const match of matches) {
      if (!match.shadowRoot) {
        continue;
      }

      nextMatches.push(...Array.from(match.shadowRoot.querySelectorAll(segment)));
    }

    matches = nextMatches;
  }

  return matches;
}
