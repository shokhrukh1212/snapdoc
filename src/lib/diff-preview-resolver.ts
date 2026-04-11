import type {
  DiffAfterPreviewFailureReason,
  DiffCaptureStrategy,
  DiffCaptureRequestStep,
} from '../types/diff';
import type {
  BoundingRect,
  CaptureViewport,
  SemanticContainerIdentity,
} from '../types/step';

export interface ResolvedPreviewTarget {
  status: 'available' | 'unavailable';
  rect: BoundingRect | null;
  viewport: CaptureViewport | null;
  selector: string | null;
  text: string | null;
  value: string | null;
  strategy: DiffCaptureStrategy | null;
  afterPreviewFailureReason: DiffAfterPreviewFailureReason | null;
}

export async function resolvePreviewTargetInDocument(
  requestStep: DiffCaptureRequestStep,
): Promise<ResolvedPreviewTarget> {
  const normalizeText = (value: string | null | undefined): string =>
    value ? value.replace(/\s+/g, ' ').trim() : '';

  const semanticType =
    requestStep.captureTarget?.semanticTargetType
    ?? requestStep.semanticTargetType
    ?? 'generic';
  const semanticRole = normalizeText(
    requestStep.captureTarget?.semanticRole
    || requestStep.semanticRole,
  ).toLowerCase();
  const captureStrategy =
    requestStep.captureStrategy
    ?? requestStep.captureTarget?.captureStrategy
    ?? 'exact-element';
  const expectedValues = Array.from(
    new Set(
      [
        ...(requestStep.expectedValues ?? []),
        ...(requestStep.captureTarget?.expectedValues ?? []),
        ...(requestStep.knownValues ?? []),
        requestStep.captureTarget?.expectedCurrentValue ?? null,
      ]
        .map((value) => normalizeText(value))
        .filter(Boolean),
    ),
  );
  const nullSentinels = Array.from(
    new Set(
      [
        ...(requestStep.nullSentinels ?? []),
        ...(requestStep.captureTarget?.nullSentinels ?? []),
      ]
        .map((value) => normalizeText(value).toLowerCase())
        .filter(Boolean),
    ),
  );
  const expectedRect = requestStep.captureTarget?.matchedBoundingRect ?? null;
  const allowContainerFallback =
    requestStep.allowContainerFallback
    || requestStep.captureTarget?.allowContainerFallback
    || false;

  const tokenize = (value: string): Set<string> =>
    new Set((normalizeText(value).toLowerCase().match(/\w+/g) ?? []));

  const jaccardSimilarity = (left: string | null | undefined, right: string | null | undefined): number => {
    const leftText = normalizeText(left);
    const rightText = normalizeText(right);

    if (!leftText && !rightText) return 1;
    if (!leftText || !rightText) return 0;

    const leftTokens = tokenize(leftText);
    const rightTokens = tokenize(rightText);
    let intersection = 0;

    for (const token of leftTokens) {
      if (rightTokens.has(token)) {
        intersection += 1;
      }
    }

    const union = leftTokens.size + rightTokens.size - intersection;
    return union === 0 ? 1 : intersection / union;
  };

  const safeGlobalQuery = (selector: string | null | undefined): Element | null => {
    if (!selector) {
      return null;
    }

    try {
      return document.querySelector(selector);
    } catch {
      return null;
    }
  };

  const dedupeElements = (elements: Array<Element | null | undefined>): Element[] => {
    const seen = new Set<Element>();
    const unique: Element[] = [];

    for (const element of elements) {
      if (!element || seen.has(element)) {
        continue;
      }

      seen.add(element);
      unique.push(element);
    }

    return unique;
  };

  const getCurrentValue = (element: Element): string => {
    if (element instanceof HTMLInputElement) {
      return normalizeText(
        element.value
        || element.getAttribute('aria-label')
        || element.placeholder
        || element.innerText,
      );
    }

    if (element instanceof HTMLTextAreaElement) {
      return normalizeText(
        element.value
        || element.getAttribute('aria-label')
        || element.placeholder
        || element.innerText,
      );
    }

    if (element instanceof HTMLSelectElement) {
      return normalizeText(
        element.options[element.selectedIndex]?.text
        || element.value
        || element.getAttribute('aria-label')
        || element.innerText,
      );
    }

    return normalizeText(
      (element as HTMLElement).innerText
      || element.textContent
      || element.getAttribute('aria-label')
      || '',
    );
  };

  const getCurrentText = (element: Element): string =>
    normalizeText(
      (element as HTMLElement).innerText
      || element.textContent
      || element.getAttribute('aria-label')
      || '',
    );

  const getRectPositionAffinity = (element: Element, referenceRect: BoundingRect | null = expectedRect): number => {
    if (!referenceRect) {
      return 0;
    }

    const rect = element.getBoundingClientRect();
    const expectedCenterX = referenceRect.left + (referenceRect.width / 2);
    const expectedCenterY = referenceRect.top + (referenceRect.height / 2);
    const currentCenterX = rect.left + (rect.width / 2);
    const currentCenterY = rect.top + (rect.height / 2);
    const deltaX = currentCenterX - expectedCenterX;
    const deltaY = currentCenterY - expectedCenterY;
    const distance = Math.sqrt((deltaX ** 2) + (deltaY ** 2));
    const maxDistance = Math.max(window.innerWidth, window.innerHeight, 1);

    return Math.max(0, 1 - (distance / maxDistance));
  };

  const isNullSentinel = (value: string): boolean => {
    const normalized = normalizeText(value).toLowerCase();
    return !normalized || nullSentinels.includes(normalized);
  };

  const getStableAttrScore = (element: Element): number => {
    if (
      requestStep.originalDataTestId
      && element.getAttribute('data-testid') === requestStep.originalDataTestId
    ) {
      return 1;
    }

    if (requestStep.originalId && element.id === requestStep.originalId) {
      return 1;
    }

    return 0;
  };

  const getTagCompatibility = (element: Element): number => {
    const expectedTag = normalizeText(
      requestStep.captureTarget?.expectedTagName
      || requestStep.originalTagName,
    ).toLowerCase();
    const currentTag = element.tagName.toLowerCase();

    if (!expectedTag) {
      return 1;
    }

    return currentTag === expectedTag ? 1 : 0;
  };

  const getValueCompatibility = (value: string): number => {
    if (isNullSentinel(value)) {
      return 1;
    }

    let best = 0;
    for (const expectedValue of expectedValues) {
      best = Math.max(best, jaccardSimilarity(expectedValue, value));
    }
    return best;
  };

  const getSemanticHintScore = (element: Element): number => {
    const candidateRoleText = normalizeText(
      [
        element.getAttribute('role'),
        element.getAttribute('aria-label'),
        element.getAttribute('data-testid'),
        Array.from(element.classList).join(' '),
      ]
        .filter(Boolean)
        .join(' '),
    ).toLowerCase();

    if (!candidateRoleText) {
      return 0;
    }

    if (semanticRole && candidateRoleText.includes(semanticRole)) {
      return 1;
    }

    switch (semanticType) {
      case 'assignee':
        return /(assignee|owner|reviewer|member|user|person|people)/.test(candidateRoleText) ? 1 : 0;
      case 'status':
        return /(status|state|stage|progress)/.test(candidateRoleText) ? 1 : 0;
      case 'title':
        return /(title|name|subject|summary|heading)/.test(candidateRoleText) ? 1 : 0;
      default:
        return 0;
    }
  };

  const getSemanticQuery = (): string => {
    switch (semanticType) {
      case 'title':
        return 'input, textarea, h1, h2, h3, h4, h5, h6, [aria-label*="title" i], [data-testid*="title" i], [class*="title" i], [name*="title" i]';
      case 'status':
        return 'select, button, [role="option"], [role="combobox"], [aria-label*="status" i], [data-testid*="status" i], [class*="status" i]';
      case 'assignee':
        return '[aria-label*="assignee" i], [data-testid*="assignee" i], [class*="assignee" i], [class*="member" i], [class*="user" i], button, span, div';
      case 'button':
        return 'button, [role="button"], a';
      case 'field':
        return 'input, textarea, select, [role="textbox"], [role="combobox"]';
      case 'generic':
      default:
        return requestStep.captureTarget?.expectedTagName || requestStep.originalTagName || '*';
    }
  };

  const getStableNodeId = (element: Element): string | null =>
    element.getAttribute('data-card-id')
    || element.getAttribute('data-id')
    || element.getAttribute('data-key')
    || element.id
    || null;

  const buildElementFingerprint = (element: Element, depth = 4): string => {
    const parts: string[] = [];
    let current: Element | null = element;

    for (let index = 0; index < depth && current; index += 1) {
      const parent = current.parentElement;
      const siblingIndex = parent ? Array.from(parent.children).indexOf(current) : 0;
      parts.push(
        [
          current.tagName.toLowerCase(),
          current.getAttribute('role') ?? '',
          current.getAttribute('data-testid') ?? '',
          current.getAttribute('data-id') ?? '',
          current.id ?? '',
          siblingIndex,
        ].join(':'),
      );
      current = parent;
    }

    return parts.join(' > ');
  };

  const getContainerLabel = (element: Element): string => {
    const heading = Array.from(element.querySelectorAll('h1, h2, h3, h4, h5, h6, [role="heading"]'))
      .map((candidate) => normalizeText(candidate.textContent))
      .find(Boolean);

    return normalizeText(
      heading
      || element.getAttribute('aria-label')
      || element.getAttribute('data-testid')
      || element.textContent,
    ).slice(0, 160);
  };

  const escapeCssIdentifier = (value: string): string => {
    if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') {
      return CSS.escape(value);
    }

    return value.replace(/[^a-zA-Z0-9_-]/g, (char) => `\\${char}`);
  };

  const escapeAttributeValue = (value: string): string => {
    if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') {
      return CSS.escape(value);
    }

    return value.replace(/"/g, '\\"');
  };

  const isUniqueCaptureSelector = (selector: string, element: Element): boolean => {
    try {
      const matches = document.querySelectorAll(selector);
      return matches.length === 1 && matches[0] === element;
    } catch {
      return false;
    }
  };

  const buildCaptureSelector = (element: Element | null | undefined): string | null => {
    if (!element) {
      return null;
    }

    const dataTestId = element.getAttribute('data-testid');
    if (dataTestId) {
      const selector = `[data-testid="${escapeAttributeValue(dataTestId)}"]`;
      if (isUniqueCaptureSelector(selector, element)) {
        return selector;
      }
    }

    if (element.id) {
      const selector = `#${escapeCssIdentifier(element.id)}`;
      if (isUniqueCaptureSelector(selector, element)) {
        return selector;
      }
    }

    const tag = element.tagName.toLowerCase();
    const stableClasses = Array.from(element.classList)
      .filter((className) => className && !/\d{3,}/.test(className))
      .slice(0, 2);

    for (const className of stableClasses) {
      const selector = `${tag}.${escapeCssIdentifier(className)}`;
      if (isUniqueCaptureSelector(selector, element)) {
        return selector;
      }
    }

    if (stableClasses.length === 2) {
      const selector = `${tag}.${escapeCssIdentifier(stableClasses[0]!)}.${escapeCssIdentifier(stableClasses[1]!)}`;
      if (isUniqueCaptureSelector(selector, element)) {
        return selector;
      }
    }

    const segments: string[] = [];
    let current: Element | null = element;

    while (current && current.tagName !== 'HTML') {
      const currentTag = current.tagName.toLowerCase();
      const parent = current.parentElement;
      let segment = currentTag;

      if (parent) {
        const sameTagSiblings = Array.from(parent.children).filter(
          (candidate) => candidate.tagName === current?.tagName,
        );

        if (sameTagSiblings.length > 1) {
          segment += `:nth-of-type(${sameTagSiblings.indexOf(current) + 1})`;
        }
      }

      segments.unshift(segment);
      const selector = segments.join(' > ');
      if (isUniqueCaptureSelector(selector, element)) {
        return selector;
      }

      current = parent;
    }

    return segments.join(' > ') || null;
  };

  const isContainerishElement = (element: Element): boolean => {
    const tag = element.tagName.toLowerCase();
    const role = element.getAttribute('role');
    const hintText = normalizeText(
      [
        tag,
        role,
        element.getAttribute('data-testid'),
        Array.from(element.classList).join(' '),
        getStableNodeId(element),
      ]
        .filter(Boolean)
        .join(' '),
    ).toLowerCase();

    return Boolean(
      getStableNodeId(element)
      || role === 'article'
      || role === 'listitem'
      || role === 'row'
      || role === 'dialog'
      || tag === 'article'
      || tag === 'li'
      || tag === 'tr'
      || tag === 'dialog'
      || tag === 'section'
      || /(card|item|task|row|panel|dialog|modal|column|lane|section|group|list)/.test(hintText),
    );
  };

  const getContainerCandidates = (): Element[] =>
    Array.from(document.querySelectorAll('*')).filter(isContainerishElement);

  const getNearestContainerishAncestor = (element: Element | null): Element | null => {
    let current = element?.parentElement ?? null;

    while (current) {
      if (isContainerishElement(current)) {
        return current;
      }

      current = current.parentElement;
    }

    return null;
  };

  const scoreContainerIdentity = (
    element: Element,
    identity: SemanticContainerIdentity | null | undefined,
  ): number => {
    if (!identity) {
      return 0;
    }

    let score = 0;

    if (identity.id && getStableNodeId(element) === identity.id) {
      score += 0.35;
    }

    if (identity.role && element.getAttribute('role') === identity.role) {
      score += 0.10;
    }

    if (identity.label) {
      score += 0.25 * jaccardSimilarity(identity.label, getContainerLabel(element));
    }

    if (identity.fingerprint) {
      score += 0.20 * jaccardSimilarity(identity.fingerprint, buildElementFingerprint(element, 3));
    }

    score += 0.10 * getRectPositionAffinity(element);
    return score;
  };

  const resolveContainerFromIdentity = (
    identity: SemanticContainerIdentity | null | undefined,
  ): Element | null => {
    if (!identity) {
      return null;
    }

    const selectorCandidate = safeGlobalQuery(identity.selector);
    if (selectorCandidate && isContainerishElement(selectorCandidate)) {
      return selectorCandidate;
    }

    const candidates = getContainerCandidates();
    let bestCandidate: { element: Element; score: number } | null = null;

    for (const candidate of candidates) {
      const score = scoreContainerIdentity(candidate, identity);
      if (!bestCandidate || score > bestCandidate.score) {
        bestCandidate = { element: candidate, score };
      }
    }

    return bestCandidate && bestCandidate.score >= 0.30 ? bestCandidate.element : null;
  };

  const resolveCaptureContainer = (directCandidates: Element[]): Element | null => {
    const selectorCandidate = safeGlobalQuery(requestStep.captureTarget?.containerSelector);
    const identityCandidate = resolveContainerFromIdentity(requestStep.containerIdentity);
    const ancestorCandidates = directCandidates
      .map((candidate) => getNearestContainerishAncestor(candidate))
      .filter((candidate): candidate is Element => Boolean(candidate));
    const candidates = dedupeElements([
      selectorCandidate,
      identityCandidate,
      ...ancestorCandidates,
    ]);

    let bestCandidate: { element: Element; score: number } | null = null;

    for (const candidate of candidates) {
      let score = 0;

      if (selectorCandidate === candidate) {
        score += 0.30;
      }

      score += scoreContainerIdentity(candidate, requestStep.containerIdentity);
      score += 0.15 * getRectPositionAffinity(candidate);

      if (directCandidates.some((directCandidate) => candidate.contains(directCandidate))) {
        score += 0.20;
      }

      if (!bestCandidate || score > bestCandidate.score) {
        bestCandidate = { element: candidate, score };
      }
    }

    return bestCandidate && bestCandidate.score >= 0.25
      ? bestCandidate.element
      : selectorCandidate ?? identityCandidate ?? ancestorCandidates[0] ?? null;
  };

  const scoreExactElementCandidate = (element: Element, container: Element | null): number => {
    const valueCompatibility = getValueCompatibility(getCurrentValue(element));
    const tagCompatibility = getTagCompatibility(element);
    if (tagCompatibility === 0) {
      return 0;
    }

    const containerAffinity = container?.contains(element) ? 1 : 0;

    return (
      (0.35 * tagCompatibility)
      + (0.30 * valueCompatibility)
      + (0.20 * getRectPositionAffinity(element))
      + (0.10 * getStableAttrScore(element))
      + (0.05 * containerAffinity)
    );
  };

  const matchesExactElementCandidate = (element: Element, container: Element | null): boolean => {
    const score = scoreExactElementCandidate(element, container);
    const positionAffinity = getRectPositionAffinity(element);
    return score >= 0.55 || (score >= 0.45 && positionAffinity >= 0.8);
  };

  const scoreSemanticSlotCandidate = (element: Element, container: Element | null): number => {
    const currentValue = getCurrentValue(element);
    const containerAffinity = container && container.contains(element) ? 1 : 0;

    return (
      (0.30 * getSemanticHintScore(element))
      + (0.25 * containerAffinity)
      + (0.20 * getRectPositionAffinity(element))
      + (0.10 * getStableAttrScore(element))
      + (0.10 * getValueCompatibility(currentValue))
      + (0.05 * getTagCompatibility(element))
    );
  };

  const scrollAndMeasure = async (
    element: HTMLElement,
    strategy: DiffCaptureStrategy,
  ): Promise<ResolvedPreviewTarget> => {
    element.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => {
        requestAnimationFrame(() => resolve());
      });
    });

    const rect = element.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) {
      return {
        status: 'unavailable',
        rect: null,
        viewport: null,
        selector: null,
        text: null,
        value: null,
        strategy,
        afterPreviewFailureReason: 'capture_failed',
      };
    }

    return {
      status: 'available',
      rect: {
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
      },
      viewport: {
        width: window.innerWidth,
        height: window.innerHeight,
        devicePixelRatio: window.devicePixelRatio || 1,
      },
      selector: buildCaptureSelector(element),
      text: getCurrentText(element),
      value: getCurrentValue(element),
      strategy,
      afterPreviewFailureReason: null,
    };
  };

  const getSemanticCandidates = (container: Element | null): Element[] => {
    const root: ParentNode = container ?? document;
    try {
      return Array.from(root.querySelectorAll(getSemanticQuery()));
    } catch {
      return Array.from(root.querySelectorAll(requestStep.originalTagName || '*'));
    }
  };

  const pickBestSemanticCandidate = (
    container: Element | null,
    scorer: (element: Element, resolvedContainer: Element | null) => number,
    threshold: number,
  ): Element | null => {
    const candidates = getSemanticCandidates(container);
    let bestCandidate: { element: Element; score: number } | null = null;

    for (const candidate of candidates) {
      const score = scorer(candidate, container);
      if (!bestCandidate || score > bestCandidate.score) {
        bestCandidate = { element: candidate, score };
      }
    }

    return bestCandidate && bestCandidate.score >= threshold ? bestCandidate.element : null;
  };

  const resolveExactElement = async (): Promise<ResolvedPreviewTarget> => {
    const globalDirectCandidates = dedupeElements([
      safeGlobalQuery(requestStep.captureTarget?.matchedSelector),
      safeGlobalQuery(requestStep.slotSelector || requestStep.captureTarget?.slotSelector),
      safeGlobalQuery(requestStep.selector),
    ]);
    const container = resolveCaptureContainer(globalDirectCandidates);

    let bestDirectCandidate: { element: Element; score: number } | null = null;
    for (const candidate of globalDirectCandidates) {
      const score = scoreExactElementCandidate(candidate, container);
      if (!bestDirectCandidate || score > bestDirectCandidate.score) {
        bestDirectCandidate = { element: candidate, score };
      }
    }

    if (bestDirectCandidate && matchesExactElementCandidate(bestDirectCandidate.element, container)) {
      return scrollAndMeasure(bestDirectCandidate.element as HTMLElement, 'exact-element');
    }

    if (container) {
      const semanticCandidate = pickBestSemanticCandidate(
        container,
        scoreExactElementCandidate,
        0.60,
      );

      if (semanticCandidate instanceof HTMLElement) {
        return scrollAndMeasure(semanticCandidate, 'exact-element');
      }
    }

      return {
        status: 'unavailable',
        rect: null,
        viewport: null,
        selector: null,
        text: null,
        value: null,
        strategy: 'exact-element',
        afterPreviewFailureReason: 'selector_miss',
      };
  };

  const resolveSemanticSlot = async (): Promise<ResolvedPreviewTarget> => {
    const globalDirectCandidates = dedupeElements([
      safeGlobalQuery(requestStep.slotSelector || requestStep.captureTarget?.slotSelector),
      safeGlobalQuery(requestStep.captureTarget?.matchedSelector),
      safeGlobalQuery(requestStep.selector),
    ]);
    const container = resolveCaptureContainer(globalDirectCandidates);

    let bestDirectSlot: { element: Element; score: number } | null = null;
    for (const candidate of globalDirectCandidates) {
      const score = scoreSemanticSlotCandidate(candidate, container);
      if (!bestDirectSlot || score > bestDirectSlot.score) {
        bestDirectSlot = { element: candidate, score };
      }
    }

    if (bestDirectSlot && bestDirectSlot.score >= 0.45) {
      return scrollAndMeasure(bestDirectSlot.element as HTMLElement, 'semantic-slot');
    }

    if (!container) {
      return {
        status: 'unavailable',
        rect: null,
        viewport: null,
        selector: null,
        text: null,
        value: null,
        strategy: 'semantic-slot',
        afterPreviewFailureReason: 'container_not_found',
      };
    }

    const semanticSlot = pickBestSemanticCandidate(
      container,
      scoreSemanticSlotCandidate,
      0.45,
    );

    if (semanticSlot instanceof HTMLElement) {
      return scrollAndMeasure(semanticSlot, 'semantic-slot');
    }

    if (allowContainerFallback && container instanceof HTMLElement) {
      return scrollAndMeasure(container, 'container-fallback');
    }

    return {
      status: 'unavailable',
      rect: null,
      viewport: null,
      selector: null,
      text: null,
      value: null,
      strategy: 'semantic-slot',
      afterPreviewFailureReason: 'slot_not_found',
    };
  };

  const resolveContainerFallback = async (): Promise<ResolvedPreviewTarget> => {
    const globalCandidates = dedupeElements([
      safeGlobalQuery(requestStep.captureTarget?.matchedSelector),
      safeGlobalQuery(requestStep.selector),
    ]);
    const container = resolveCaptureContainer(globalCandidates);

    if (!(container instanceof HTMLElement)) {
      return {
        status: 'unavailable',
        rect: null,
        viewport: null,
        selector: null,
        text: null,
        value: null,
        strategy: 'container-fallback',
        afterPreviewFailureReason: 'container_not_found',
      };
    }

    return scrollAndMeasure(container, 'container-fallback');
  };

  switch (captureStrategy) {
    case 'semantic-slot':
      return resolveSemanticSlot();
    case 'container-fallback':
      return resolveContainerFallback();
    case 'exact-element':
    default:
      return resolveExactElement();
  }
}
