import type {
  ChangeDetail,
  ChangeType,
  DiffCheckInput,
  DiffCheckOutput,
  DiffCheckResult,
  DiffStepResult,
} from '../types/diff';
import type { CapturedStep, SnapdocProject } from '../types/step';

const PAGE_LOAD_TIMEOUT_MS = 15_000;
const POST_LOAD_DELAY_MS = 1_000;
const POSITION_THRESHOLD_PX = 50;
const HORIZONTAL_POSITION_THRESHOLD_PX = 100;
const LOGIN_WALL_THRESHOLD = 0.5;

/** Minimum confidence to treat a candidate as a match (not removed). */
const CONFIDENT_MATCH_THRESHOLD = 0.30;
/** Confidence below this even if matched is flagged as low-confidence. */
const LOW_CONFIDENCE_THRESHOLD = 0.55;

function isErrorPageUrl(url: string | undefined): boolean {
  return typeof url === 'string' && url.startsWith('chrome-error://');
}

function buildPageLoadFailureResults(
  steps: CapturedStep[],
  details = 'Page could not be loaded for diff check',
): { results: DiffStepResult[]; possibleLoginWall: boolean } {
  return {
    results: steps.map((step) => ({
      stepId: step.id,
      status: 'missing' as const,
      details,
      changeTypes: ['removed' as ChangeType],
      changeDetails: [],
      changeSummary: 'Page could not be loaded',
    })),
    possibleLoginWall: false,
  };
}

function isKnownErrorPageFailure(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /showing error page/i.test(message);
}

function groupStepsByUrl(steps: CapturedStep[]): Map<string, CapturedStep[]> {
  const groups = new Map<string, CapturedStep[]>();

  for (const step of steps) {
    const existing = groups.get(step.url) ?? [];
    existing.push(step);
    groups.set(step.url, existing);
  }

  return groups;
}

function waitForTabLoad(
  tabId: number,
  timeoutMs = PAGE_LOAD_TIMEOUT_MS,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      chrome.tabs.onUpdated.removeListener(listener);
      reject(new Error(`Page load timed out after ${timeoutMs}ms`));
    }, timeoutMs);

    const listener = (
      id: number,
      changeInfo: chrome.tabs.TabChangeInfo,
    ) => {
      if (id === tabId && changeInfo.status === 'complete') {
        clearTimeout(timer);
        chrome.tabs.onUpdated.removeListener(listener);
        resolve();
      }
    };

    chrome.tabs.onUpdated.addListener(listener);
  });
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/**
 * Injected into the target page via chrome.scripting.executeScript.
 * Must be fully self-contained: no imports, no closures over outer scope.
 */
function injectedDiffCheck(
  steps: DiffCheckInput[],
  positionThreshold: number,
  horizontalPositionThreshold: number,
  confidentMatchThreshold: number,
  lowConfidenceThreshold: number,
): DiffCheckOutput[] {
  const shadowSelectorSeparator = ' >>> ';
  const MAX_TEXT_LENGTH = 200;
  const MAX_HTML_LENGTH = 240;

  // ---------------------------------------------------------------------------
  // Text utilities
  // ---------------------------------------------------------------------------

  const normalizeText = (value: string | null | undefined): string => {
    if (!value) return '';
    return value.replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT_LENGTH);
  };

  const toHtmlSnippet = (value: string | null | undefined): string | null => {
    const n = normalizeText(value);
    return n ? n.slice(0, MAX_HTML_LENGTH) : null;
  };

  /** Tokenize into lowercase words for Jaccard similarity. */
  const tokenize = (text: string): Set<string> => {
    const tokens = text.toLowerCase().match(/\w+/g) ?? [];
    return new Set(tokens);
  };

  /**
   * Token-level Jaccard similarity in [0, 1].
   * Returns 1 when both texts are empty (identity), 0 when disjoint.
   */
  const jaccardSimilarity = (a: string, b: string): number => {
    const normA = normalizeText(a);
    const normB = normalizeText(b);
    if (!normA && !normB) return 1;
    if (!normA || !normB) return 0;
    const tokA = tokenize(normA);
    const tokB = tokenize(normB);
    let intersection = 0;
    for (const t of tokA) {
      if (tokB.has(t)) intersection += 1;
    }
    const union = tokA.size + tokB.size - intersection;
    return union === 0 ? 1 : intersection / union;
  };

  // ---------------------------------------------------------------------------
  // Nearest landmark label (inline -- cannot use imports in injected function)
  // ---------------------------------------------------------------------------

  const SEMANTIC_CONTAINER_TAGS_SET = new Set([
    'section', 'article', 'nav', 'header', 'main', 'aside',
    'li', 'td', 'th', 'tr', 'ul', 'ol',
    'dialog', 'details', 'summary', 'figure',
  ]);

  const findNearestLandmarkLabel = (element: Element): string | null => {
    let el: Element | null = element.parentElement;
    for (let depth = 0; depth < 5 && el; depth++) {
      if (el.tagName === 'BODY' || el.tagName === 'HTML') break;

      // 1. aria-label is the most reliable
      const ariaLabel = el.getAttribute('aria-label');
      if (ariaLabel?.trim()) return ariaLabel.trim().slice(0, 60);

      const role = el.getAttribute('role');
      const dataTestId = el.getAttribute('data-testid');
      const tag = el.tagName.toLowerCase();

      if (role || dataTestId || SEMANTIC_CONTAINER_TAGS_SET.has(tag)) {
        // 2. Look for a heading inside the container as the label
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

        // 4. For containers with lots of text, use the first line as a label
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
  };

  const quoteText = (value: string | null | undefined, maxLength = 60): string | null => {
    const normalized = normalizeText(value);
    if (!normalized) {
      return null;
    }

    return `'${normalized.slice(0, maxLength)}'`;
  };

  const getTargetLabel = (step: DiffCheckInput): string | null => {
    const candidates = [
      step.originalAriaLabel,
      step.originalText,
      step.originalDataTestId,
      step.originalId,
    ];

    for (const candidate of candidates) {
      const normalized = normalizeText(candidate);
      if (normalized) {
        return normalized.slice(0, 80);
      }
    }

    return null;
  };

  const getContextText = (step: DiffCheckInput): string => normalizeText(
    [
      step.originalParentContext?.nearestLandmarkLabel,
      step.originalParentContext?.ariaLabel,
      step.originalParentContext?.textSnippet,
    ]
      .filter(Boolean)
      .join(' '),
  ).toLowerCase();

  const getTargetKind = (
    step: DiffCheckInput,
    matchedTagName?: string | null,
  ): 'title' | 'button' | 'link' | 'field' | 'image' | 'user' | 'item' => {
    const tagName = (matchedTagName ?? step.originalTagName ?? '').toLowerCase();
    const contextText = getContextText(step);

    if (/^h[1-6]$/.test(tagName)) {
      return 'title';
    }

    if (tagName === 'button') {
      return 'button';
    }

    if (tagName === 'a') {
      return 'link';
    }

    if (tagName === 'input' || tagName === 'textarea' || tagName === 'select') {
      return 'field';
    }

    if (tagName === 'img' || tagName === 'svg') {
      return 'image';
    }

    if (/(member|members|assignee|owner|reviewer|user|users|team|people|person|contact)/.test(contextText)) {
      return 'user';
    }

    return 'item';
  };

  const getReadableTagType = (tagName: string | null | undefined): string => {
    switch ((tagName ?? '').toLowerCase()) {
      case 'a':
        return 'link';
      case 'button':
        return 'button';
      case 'input':
      case 'textarea':
      case 'select':
        return 'field';
      case 'img':
      case 'svg':
        return 'image';
      case 'li':
      case 'tr':
        return 'item';
      default:
        if (/^h[1-6]$/.test((tagName ?? '').toLowerCase())) {
          return 'title';
        }
        return 'element';
    }
  };

  const withArticle = (noun: string): string => (/^[aeiou]/i.test(noun) ? `an ${noun}` : `a ${noun}`);

  const buildTextChangeSummary = (
    step: DiffCheckInput,
    matchedTagName: string,
    currentText: string,
  ): string => {
    const kind = getTargetKind(step, matchedTagName);
    const originalText = normalizeText(step.originalText);
    const oldQuoted = quoteText(originalText);
    const newQuoted = quoteText(currentText);

    if (originalText && currentText) {
      if (kind === 'title') {
        return `The title changed from ${oldQuoted} to ${newQuoted}`;
      }

      if (kind === 'button') {
        return `The button text changed from ${oldQuoted} to ${newQuoted}`;
      }

      if (kind === 'link') {
        return `The link text changed from ${oldQuoted} to ${newQuoted}`;
      }

      if (kind === 'field') {
        return `The field label changed from ${oldQuoted} to ${newQuoted}`;
      }

      return `The text changed from ${oldQuoted} to ${newQuoted}`;
    }

    if (!originalText && currentText) {
      if (kind === 'title') {
        return `The title now shows ${newQuoted}`;
      }

      if (kind === 'button') {
        return `The button now shows ${newQuoted}`;
      }

      return `The ${kind} now shows ${newQuoted}`;
    }

    if (kind === 'field') {
      return 'The field label was cleared';
    }

    if (kind === 'title') {
      return 'The title was cleared';
    }

    return 'The text was cleared';
  };

  const buildMovedSummary = (
    step: DiffCheckInput,
    matchedTagName: string,
    currentLandmark: string | null,
  ): string => {
    const kind = getTargetKind(step, matchedTagName);
    const label = getTargetLabel(step);
    const originalLandmark = normalizeText(step.originalParentContext?.nearestLandmarkLabel)
      || normalizeText(step.originalParentContext?.ariaLabel);
    const labelQuoted = quoteText(label);
    const fromQuoted = quoteText(originalLandmark);
    const toQuoted = quoteText(currentLandmark);

    if (originalLandmark && currentLandmark && originalLandmark !== currentLandmark) {
      if (kind === 'user' && labelQuoted) {
        return `The user ${labelQuoted} moved from ${fromQuoted} to ${toQuoted}`;
      }

      if (kind === 'title') {
        return `The title moved from ${fromQuoted} to ${toQuoted}`;
      }

      if (labelQuoted) {
        return `${labelQuoted} moved from ${fromQuoted} to ${toQuoted}`;
      }

      return `The ${kind} moved from ${fromQuoted} to ${toQuoted}`;
    }

    if (kind === 'title') {
      return 'The title moved to a different place on the page';
    }

    if (kind === 'user' && labelQuoted) {
      return `The user ${labelQuoted} moved to a different place on the page`;
    }

    if (labelQuoted) {
      return `${labelQuoted} moved to a different place on the page`;
    }

    return `The ${kind} moved to a different place on the page`;
  };

  const buildRemovalSummary = (step: DiffCheckInput): string => {
    const kind = getTargetKind(step);
    const label = getTargetLabel(step);
    const labelQuoted = quoteText(label);
    const landmark = normalizeText(step.originalParentContext?.nearestLandmarkLabel)
      || normalizeText(step.originalParentContext?.ariaLabel);
    const landmarkQuoted = quoteText(landmark);

    if (kind === 'user' && labelQuoted && landmarkQuoted) {
      return `The user ${labelQuoted} is no longer listed in ${landmarkQuoted}`;
    }

    if (kind === 'user' && labelQuoted) {
      return `The user ${labelQuoted} is no longer on the page`;
    }

    if (kind === 'title' && labelQuoted) {
      return `The title ${labelQuoted} is no longer on the page`;
    }

    if (labelQuoted && landmarkQuoted) {
      return `${labelQuoted} is no longer in ${landmarkQuoted}`;
    }

    if (labelQuoted) {
      return `The ${kind} ${labelQuoted} is no longer on the page`;
    }

    return `The ${kind} could not be found on the page`;
  };

  const buildReplacementSummary = (
    step: DiffCheckInput,
    matchedTagName: string,
  ): string => {
    const oldType = getReadableTagType(step.originalTagName);
    const newType = getReadableTagType(matchedTagName);
    const labelQuoted = quoteText(getTargetLabel(step));

    if (labelQuoted && oldType !== 'element') {
      return `The ${oldType} ${labelQuoted} is now ${withArticle(newType)}`;
    }

    if (oldType !== 'element') {
      return `The ${oldType} is now ${withArticle(newType)}`;
    }

    return `The element is now ${withArticle(newType)}`;
  };

  const buildContextChangedSummary = (
    step: DiffCheckInput,
    matchedTagName: string,
    currentLandmark: string | null,
    parentAria: string | null,
  ): string => {
    const kind = getTargetKind(step, matchedTagName);
    const labelQuoted = quoteText(getTargetLabel(step));
    const originalLandmark = normalizeText(step.originalParentContext?.nearestLandmarkLabel)
      || normalizeText(step.originalParentContext?.ariaLabel);
    const destination = normalizeText(currentLandmark) || normalizeText(parentAria);
    const fromQuoted = quoteText(originalLandmark);
    const toQuoted = quoteText(destination);

    if (fromQuoted && toQuoted && originalLandmark && destination && originalLandmark !== destination) {
      if (kind === 'user' && labelQuoted) {
        return `The user ${labelQuoted} is now listed in ${toQuoted} instead of ${fromQuoted}`;
      }

      if (labelQuoted) {
        return `${labelQuoted} is now in ${toQuoted} instead of ${fromQuoted}`;
      }

      return `The ${kind} is now in ${toQuoted} instead of ${fromQuoted}`;
    }

    if (kind === 'user' && labelQuoted) {
      return `The user ${labelQuoted} is now shown in a different section`;
    }

    if (labelQuoted) {
      return `${labelQuoted} is now in a different section of the page`;
    }

    return `The ${kind} is now in a different section of the page`;
  };

  const buildStructureChangedSummary = (step: DiffCheckInput): string => {
    const labelQuoted = quoteText(getTargetLabel(step));
    if (labelQuoted) {
      return `The surrounding layout around ${labelQuoted} changed`;
    }

    return 'The surrounding layout changed';
  };

  // ---------------------------------------------------------------------------
  // Selector resolution (with shadow DOM support)
  // ---------------------------------------------------------------------------

  const findElementBySelector = (selector: string): Element | null => {
    try {
      if (!selector.includes(shadowSelectorSeparator)) {
        return document.querySelector(selector);
      }
    } catch {
      return null;
    }

    const segments = selector
      .split(shadowSelectorSeparator)
      .map((s) => s.trim())
      .filter(Boolean);

    if (segments.length === 0) return null;

    let matches = Array.from(document.querySelectorAll(segments[0]));

    for (const segment of segments.slice(1)) {
      const nextMatches: Element[] = [];
      for (const match of matches) {
        if (!match.shadowRoot) continue;
        nextMatches.push(...Array.from(match.shadowRoot.querySelectorAll(segment)));
      }
      matches = nextMatches;
    }

    return matches[0] ?? null;
  };

  // ---------------------------------------------------------------------------
  // Identity-first matching
  // ---------------------------------------------------------------------------

  type CandidateSource = 'selector' | 'stable_attr' | 'fingerprint' | 'semantic' | 'global';

  interface CandidateRecord {
    element: Element;
    sources: Set<CandidateSource>;
    global: boolean;
  }

  interface ScoredCandidate {
    element: Element;
    sources: CandidateSource[];
    score: number;
    global: boolean;
  }

  interface MatchResult {
    method: NonNullable<DiffCheckOutput['matchMethod']>;
    element: Element | null;
    score: number;
    selectorResolved: boolean;
    selectorDrifted: boolean;
    containerElement: Element | null;
    groupElement: Element | null;
  }

  const containerCache = new Map<string, Element | null>();

  const queryWithinRoot = (
    root: ParentNode,
    selector: string | null | undefined,
  ): Element | null => {
    if (!selector) return null;
    const candidate = findElementBySelector(selector);
    if (!candidate) return null;
    if (root === document) return candidate;
    return root instanceof Element && root.contains(candidate) ? candidate : null;
  };

  const getAllElements = (root: ParentNode): Element[] => {
    if (root === document) {
      return Array.from(document.querySelectorAll('*'));
    }

    return root instanceof Element ? Array.from(root.querySelectorAll('*')) : [];
  };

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

  const escapeAttributeValue = (value: string): string =>
    value.replaceAll('\\', '\\\\').replaceAll('"', '\\"');

  const escapeCssIdentifier = (value: string): string => {
    if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') {
      return CSS.escape(value);
    }

    return value.replace(/[^a-zA-Z0-9_-]/g, (char) => `\\${char}`);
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
    if (!element) return null;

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

    for (let index = 0; index < stableClasses.length; index += 1) {
      const selector = `${tag}.${escapeCssIdentifier(stableClasses[index]!)}`;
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

    const fallback = segments.join(' > ');
    return fallback || null;
  };

  const uniqueNormalizedValues = (values: Array<string | null | undefined>): string[] =>
    Array.from(
      new Set(
        values
          .map((value) => normalizeText(value))
          .filter(Boolean),
      ),
    );

  const getCaptureStrategyForPrimary = (
    primary: DiffCheckOutput['primary'],
  ): 'exact-element' | 'semantic-slot' | 'container-fallback' => {
    switch (primary) {
      case 'assignee_removed':
        return 'semantic-slot';
      case 'removed':
        return 'container-fallback';
      case 'title_changed':
      case 'status_changed':
      case 'button_changed':
      case 'field_changed':
      case 'text_changed':
      case 'assignee_changed':
      case 'replaced':
      case 'context_changed':
      case 'invalid':
      case 'unchanged':
      default:
        return 'exact-element';
    }
  };

  const matchesSemanticSlotHint = (
    step: DiffCheckInput,
    element: Element,
  ): boolean => {
    const semanticType = inferSemanticTargetType(step, element.tagName.toLowerCase());
    const hintText = normalizeText(
      [
        element.tagName.toLowerCase(),
        element.getAttribute('role'),
        element.getAttribute('aria-label'),
        element.getAttribute('data-testid'),
        Array.from(element.classList).join(' '),
      ]
        .filter(Boolean)
        .join(' '),
    ).toLowerCase();

    if (step.semanticRole && hintText.includes(step.semanticRole.toLowerCase())) {
      return true;
    }

    switch (semanticType) {
      case 'assignee':
        return /(assignee|owner|reviewer|member|user|person|people)/.test(hintText);
      case 'status':
        return /(status|state|stage|progress)/.test(hintText);
      case 'title':
        return /(title|name|subject|summary|heading)/.test(hintText);
      default:
        return false;
    }
  };

  const findSemanticSlotElement = (
    step: DiffCheckInput,
    match: MatchResult,
  ): Element | null => {
    if (!match.element) {
      return null;
    }

    const containerBoundary = match.containerElement ?? match.groupElement ?? null;
    let current: Element | null = match.element;
    let best: Element | null = matchesSemanticSlotHint(step, match.element) ? match.element : null;

    while (current && current !== containerBoundary) {
      if (matchesSemanticSlotHint(step, current)) {
        best = current;
      }
      current = current.parentElement;
    }

    return best ?? match.element;
  };

  const getStableNodeId = (element: Element): string | null =>
    element.getAttribute('data-card-id')
    || element.getAttribute('data-id')
    || element.getAttribute('data-key')
    || element.id
    || null;

  const inferSemanticTargetType = (
    step: DiffCheckInput,
    matchedTagName?: string | null,
  ): NonNullable<DiffCheckInput['semanticTargetType']> => {
    if (step.semanticTargetType) {
      return step.semanticTargetType;
    }

    const tagName = (matchedTagName ?? step.originalTagName ?? '').toLowerCase();
    const hintText = normalizeText(
      [
        step.semanticRole,
        step.originalAriaLabel,
        step.originalText,
        step.originalParentContext?.nearestLandmarkLabel,
        step.originalParentContext?.ariaLabel,
      ]
        .filter(Boolean)
        .join(' '),
    ).toLowerCase();

    if (/(status|state|stage|progress)/.test(hintText)) return 'status';
    if (/(assignee|owner|reviewer|member|user|people|person|contact)/.test(hintText)) return 'assignee';
    if (/(title|name|subject|summary|heading)/.test(hintText) || /^h[1-6]$/.test(tagName)) return 'title';
    if (tagName === 'button' || tagName === 'a') return 'button';
    if (tagName === 'input' || tagName === 'textarea' || tagName === 'select') return 'field';
    return 'generic';
  };

  const getOriginalSemanticValue = (step: DiffCheckInput): string => {
    if (step.fieldState) {
      if (step.semanticTargetType === 'status') {
        return normalizeText(step.fieldState.selectedOption || step.fieldState.value || step.originalText);
      }

      if (step.semanticTargetType === 'field' || step.semanticTargetType === 'title') {
        return normalizeText(step.fieldState.value || step.originalText || step.fieldState.associatedLabel);
      }
    }

    return normalizeText(step.originalText || step.originalAriaLabel);
  };

  const getCurrentFieldState = (element: Element) => {
    if (element instanceof HTMLInputElement) {
      return {
        value: normalizeText(element.value) || null,
        selectedOption: null,
        checked: element.type === 'checkbox' || element.type === 'radio' ? element.checked : null,
        associatedLabel: normalizeText(element.getAttribute('aria-label')) || null,
        placeholder: normalizeText(element.getAttribute('placeholder')) || null,
      };
    }

    if (element instanceof HTMLSelectElement) {
      return {
        value: normalizeText(element.value) || null,
        selectedOption: normalizeText(element.options[element.selectedIndex]?.text || element.value) || null,
        checked: null,
        associatedLabel: normalizeText(element.getAttribute('aria-label')) || null,
        placeholder: null,
      };
    }

    if (element instanceof HTMLTextAreaElement) {
      return {
        value: normalizeText(element.value) || null,
        selectedOption: null,
        checked: null,
        associatedLabel: normalizeText(element.getAttribute('aria-label')) || null,
        placeholder: normalizeText(element.getAttribute('placeholder')) || null,
      };
    }

    return {
      value: null,
      selectedOption: null,
      checked: null,
      associatedLabel: normalizeText(element.getAttribute('aria-label')) || null,
      placeholder: null,
    };
  };

  const getCurrentSemanticValue = (step: DiffCheckInput, element: Element): string => {
    const semanticType = inferSemanticTargetType(step, element.tagName.toLowerCase());
    const fieldState = getCurrentFieldState(element);
    const htmlEl = element instanceof HTMLElement ? element : null;
    const text = normalizeText(htmlEl?.innerText ?? element.textContent);

    switch (semanticType) {
      case 'status':
        return normalizeText(fieldState.selectedOption || fieldState.value || text);
      case 'title':
        return normalizeText(fieldState.value || text);
      case 'assignee':
        return normalizeText(text || fieldState.associatedLabel || element.getAttribute('aria-label'));
      case 'button':
        return normalizeText(text || element.getAttribute('aria-label'));
      case 'field':
        return normalizeText(fieldState.value || fieldState.selectedOption || text || fieldState.associatedLabel);
      case 'generic':
      default:
        return normalizeText(text || element.getAttribute('aria-label'));
    }
  };

  const getOriginalGroupLabel = (step: DiffCheckInput): string =>
    normalizeText(
      step.groupContext?.label
      || step.originalParentContext?.nearestLandmarkLabel
      || step.originalParentContext?.ariaLabel,
    );

  const getCurrentGroupLabel = (element: Element): string =>
    normalizeText(findNearestLandmarkLabel(element));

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

  const getContainerCandidates = (root: ParentNode): Element[] =>
    getAllElements(root).filter(isContainerishElement);

  const resolveContainerIdentity = (
    identity: DiffCheckInput['groupContext'] | DiffCheckInput['containerIdentity'],
    scopeRoot: ParentNode,
    cachePrefix: string,
  ): Element | null => {
    if (!identity) {
      return null;
    }

    const cacheKey = `${cachePrefix}:${JSON.stringify(identity)}`;
    if (containerCache.has(cacheKey)) {
      return containerCache.get(cacheKey) ?? null;
    }

    let resolved: Element | null = null;

    if (identity.selector) {
      resolved = queryWithinRoot(scopeRoot, identity.selector);
    }

    if (!resolved && identity.id) {
      const stableCandidates = getAllElements(scopeRoot).filter((candidate) => {
        const stableId = getStableNodeId(candidate);
        return stableId === identity.id;
      });
      resolved = stableCandidates[0] ?? null;
    }

    if (!resolved) {
      const candidates = getContainerCandidates(scopeRoot);
      let bestCandidate: { element: Element; score: number } | null = null;

      for (const candidate of candidates) {
        let candidateScore = 0;

        if (identity.label) {
          const labelSimilarity = jaccardSimilarity(
            identity.label,
            normalizeText(findNearestLandmarkLabel(candidate) || (candidate as HTMLElement).innerText || candidate.textContent),
          );
          candidateScore += 0.45 * labelSimilarity;
        }

        if (identity.fingerprint) {
          candidateScore += 0.35 * jaccardSimilarity(identity.fingerprint, buildElementFingerprint(candidate, 3));
        }

        if (identity.role && candidate.getAttribute('role') === identity.role) {
          candidateScore += 0.15;
        }

        if (identity.id && getStableNodeId(candidate) === identity.id) {
          candidateScore += 0.20;
        }

        if (!bestCandidate || candidateScore > bestCandidate.score) {
          bestCandidate = { element: candidate, score: candidateScore };
        }
      }

      if (bestCandidate && bestCandidate.score >= 0.35) {
        resolved = bestCandidate.element;
      }
    }

    containerCache.set(cacheKey, resolved ?? null);
    return resolved ?? null;
  };

  const buildSemanticQuery = (step: DiffCheckInput): string => {
    switch (inferSemanticTargetType(step)) {
      case 'title':
        return 'h1, h2, h3, h4, h5, h6, input, textarea, [aria-label*="title" i], [data-testid*="title" i], [class*="title" i]';
      case 'status':
        return 'select, [role="option"], [aria-label*="status" i], [data-testid*="status" i], [class*="status" i], button';
      case 'assignee':
        return '[aria-label*="assignee" i], [data-testid*="assignee" i], [class*="assignee" i], [class*="member" i], [class*="user" i], button, span, div';
      case 'button':
        return 'button, [role="button"], a';
      case 'field':
        return 'input, textarea, select, [role="textbox"], [role="combobox"]';
      case 'generic':
      default:
        return step.originalTagName || '*';
    }
  };

  const isUserLikeValue = (value: string): boolean =>
    /^(?:[A-Z]{1,3}\s+)?[A-Z][a-z]+(?:\s+[A-Z][a-z]+){0,2}$/.test(value);

  const isSemanticCompatible = (step: DiffCheckInput, element: Element): boolean => {
    const semanticType = inferSemanticTargetType(step);
    const tag = element.tagName.toLowerCase();
    const value = getCurrentSemanticValue(step, element);
    const hintText = normalizeText(
      [
        element.getAttribute('aria-label'),
        element.getAttribute('data-testid'),
        element.getAttribute('role'),
        Array.from(element.classList).join(' '),
        value,
      ]
        .filter(Boolean)
        .join(' '),
    ).toLowerCase();

    switch (semanticType) {
      case 'title':
        return /^h[1-6]$/.test(tag) || tag === 'input' || tag === 'textarea' || /(title|name|summary|subject)/.test(hintText);
      case 'status':
        return tag === 'select' || /(status|state|stage|progress)/.test(hintText) || (step.knownValues ?? []).includes(value);
      case 'assignee':
        return /(assignee|owner|reviewer|member|user|people|person|contact)/.test(hintText)
          || isUserLikeValue(value)
          || (step.nullSentinels ?? []).includes(value.toLowerCase());
      case 'button':
        return tag === 'button' || element.getAttribute('role') === 'button' || tag === 'a';
      case 'field':
        return tag === 'input' || tag === 'textarea' || tag === 'select';
      case 'generic':
      default:
        return true;
    }
  };

  const hasGroupConflict = (step: DiffCheckInput, element: Element): boolean => {
    const originalGroupLabel = getOriginalGroupLabel(step);
    if (!originalGroupLabel) return false;

    const candidateGroupLabel = getCurrentGroupLabel(element);
    if (!candidateGroupLabel) return false;

    return jaccardSimilarity(originalGroupLabel, candidateGroupLabel) < 0.25;
  };

  const classOverlapScore = (step: DiffCheckInput, element: Element): number => {
    if (!step.originalClassList.length) {
      return 0;
    }

    const candidateClasses = new Set(Array.from(element.classList));
    let overlap = 0;
    for (const className of step.originalClassList) {
      if (candidateClasses.has(className)) {
        overlap += 1;
      }
    }

    const union = new Set([...step.originalClassList, ...Array.from(element.classList)]).size;
    return union === 0 ? 0 : overlap / union;
  };

  const positionScore = (step: DiffCheckInput, element: Element): number => {
    const rect = element.getBoundingClientRect();
    const currentPageTop = rect.top + window.scrollY;
    const currentPageLeft = rect.left + window.scrollX;
    const originalPageTop = step.originalBoundingRect.pageTop ?? step.originalBoundingRect.top;
    const originalPageLeft = step.originalBoundingRect.pageLeft ?? step.originalBoundingRect.left;
    const topDelta = Math.abs(currentPageTop - originalPageTop);
    const leftDelta = Math.abs(currentPageLeft - originalPageLeft);
    return Math.max(0, 1 - (topDelta + leftDelta) / 2500);
  };

  const stableAttributeMatched = (step: DiffCheckInput, element: Element): boolean =>
    Boolean(
      (step.originalDataTestId && element.getAttribute('data-testid') === step.originalDataTestId)
      || (step.originalId && element.id === step.originalId),
    );

  const scoreCandidate = (
    step: DiffCheckInput,
    candidate: CandidateRecord,
    resolvedContainer: Element | null,
    resolvedGroup: Element | null,
  ): number => {
    const element = candidate.element;
    const selectorScore = candidate.sources.has('selector') ? 1 : 0;
    const stableAttrScore = stableAttributeMatched(step, element) ? 1 : 0;
    const semanticValueScore = jaccardSimilarity(
      getOriginalSemanticValue(step),
      getCurrentSemanticValue(step, element),
    );
    const containerScore =
      resolvedContainer
        ? (resolvedContainer.contains(element) ? 1 : resolvedGroup?.contains(element) ? 0.6 : 0)
        : resolvedGroup
          ? (resolvedGroup.contains(element) ? 0.75 : 0)
          : candidate.global
            ? (!step.containerIdentity && !step.groupContext ? 0.8 : 0.2)
            : 0.5;
    const fingerprintScore = step.structuralFingerprint?.parentChain
      ? jaccardSimilarity(step.structuralFingerprint.parentChain, buildElementFingerprint(element, 4))
      : 0;
    const tagRoleScore =
      step.originalTagName && element.tagName.toLowerCase() === step.originalTagName
        ? 1
        : element.getAttribute('role') && element.getAttribute('role') === step.originalParentContext?.role
          ? 0.7
          : 0;

    return Math.min(
      1,
      0.25 * selectorScore
      + 0.20 * stableAttrScore
      + 0.20 * semanticValueScore
      + 0.15 * containerScore
      + 0.10 * fingerprintScore
      + 0.05 * tagRoleScore
      + 0.03 * classOverlapScore(step, element)
      + 0.02 * positionScore(step, element),
    );
  };

  const addCandidate = (
    candidateMap: Map<Element, CandidateRecord>,
    element: Element | null | undefined,
    source: CandidateSource,
    global = false,
  ) => {
    if (!element) return;

    const existing = candidateMap.get(element);
    if (existing) {
      existing.sources.add(source);
      existing.global = existing.global && global;
      return;
    }

    candidateMap.set(element, {
      element,
      sources: new Set([source]),
      global,
    });
  };

  const findFingerprintCandidates = (step: DiffCheckInput, root: ParentNode): Element[] => {
    const query = step.originalTagName || '*';
    const candidates = Array.from(root.querySelectorAll(query));
    const scored = candidates
      .map((element) => ({
        element,
        score: step.structuralFingerprint?.parentChain
          ? jaccardSimilarity(step.structuralFingerprint.parentChain, buildElementFingerprint(element, 4))
          : 0,
      }))
      .filter((entry) => entry.score >= 0.25 && isSemanticCompatible(step, entry.element))
      .sort((left, right) => right.score - left.score)
      .slice(0, 4)
      .map((entry) => entry.element);

    return scored;
  };

  const findSemanticCandidates = (step: DiffCheckInput, root: ParentNode): Element[] => {
    const query = buildSemanticQuery(step);
    let candidates: Element[] = [];

    try {
      candidates = Array.from(root.querySelectorAll(query));
    } catch {
      candidates = Array.from(root.querySelectorAll(step.originalTagName || '*'));
    }

    const originalValue = getOriginalSemanticValue(step);

    return candidates
      .filter((candidate) => isSemanticCompatible(step, candidate))
      .sort((left, right) =>
        jaccardSimilarity(originalValue, getCurrentSemanticValue(step, right))
        - jaccardSimilarity(originalValue, getCurrentSemanticValue(step, left)))
      .slice(0, 6);
  };

  const collectCandidates = (
    step: DiffCheckInput,
    scopedRoot: ParentNode,
    allowGlobalFallback: boolean,
  ): { candidateMap: Map<Element, CandidateRecord>; selectorCandidate: Element | null } => {
    const candidateMap = new Map<Element, CandidateRecord>();
    const selectorCandidate = queryWithinRoot(scopedRoot, step.selector) || findElementBySelector(step.selector);

    addCandidate(candidateMap, selectorCandidate, 'selector');

    if (step.originalDataTestId) {
      try {
        const escaped = escapeAttributeValue(step.originalDataTestId);
        addCandidate(candidateMap, scopedRoot.querySelector(`[data-testid="${escaped}"]`), 'stable_attr');
      } catch {
        // ignore
      }
    }

    if (step.originalId) {
      const scopedElements = getAllElements(scopedRoot);
      addCandidate(
        candidateMap,
        scopedElements.find((candidate) => candidate.id === step.originalId) ?? null,
        'stable_attr',
      );
    }

    for (const candidate of findFingerprintCandidates(step, scopedRoot)) {
      addCandidate(candidateMap, candidate, 'fingerprint');
    }

    for (const candidate of findSemanticCandidates(step, scopedRoot)) {
      addCandidate(candidateMap, candidate, 'semantic');
    }

    if (allowGlobalFallback) {
      if (step.originalDataTestId) {
        try {
          const escaped = escapeAttributeValue(step.originalDataTestId);
          addCandidate(candidateMap, document.querySelector(`[data-testid="${escaped}"]`), 'global', true);
        } catch {
          // ignore
        }
      }

      if (step.originalId) {
        addCandidate(candidateMap, document.getElementById(step.originalId), 'global', true);
      }

      for (const candidate of findFingerprintCandidates(step, document)) {
        addCandidate(candidateMap, candidate, 'global', true);
      }

      for (const candidate of findSemanticCandidates(step, document)) {
        addCandidate(candidateMap, candidate, 'global', true);
      }
    }

    return { candidateMap, selectorCandidate };
  };

  const resolveMatch = (step: DiffCheckInput): MatchResult => {
    const resolvedGroup = resolveContainerIdentity(step.groupContext ?? null, document, 'group');
    const scopedContainerRoot = resolvedGroup ?? document;
    const resolvedContainer = resolveContainerIdentity(step.containerIdentity ?? null, scopedContainerRoot, 'container');
    const scopedRoot = resolvedContainer ?? resolvedGroup ?? document;

    const { candidateMap, selectorCandidate } = collectCandidates(
      step,
      scopedRoot,
      !resolvedContainer,
    );

    let bestScoped: ScoredCandidate | null = null;
    let bestGlobal: ScoredCandidate | null = null;
    let selectorDrift: ScoredCandidate | null = null;

    for (const record of candidateMap.values()) {
      const score = scoreCandidate(step, record, resolvedContainer, resolvedGroup);
      const scored: ScoredCandidate = {
        element: record.element,
        sources: Array.from(record.sources),
        score,
        global: record.global,
      };

      const conflicts = hasGroupConflict(step, record.element) && !record.sources.has('selector');
      if (conflicts) {
        continue;
      }

      if (selectorCandidate && record.element === selectorCandidate && score >= 0.35) {
        selectorDrift = scored;
      }

      if (record.global) {
        if (!bestGlobal || scored.score > bestGlobal.score) {
          bestGlobal = scored;
        }
      } else if (!bestScoped || scored.score > bestScoped.score) {
        bestScoped = scored;
      }
    }

    if (
      selectorCandidate
      && bestScoped
      && bestScoped.element === selectorCandidate
      && bestScoped.score >= 0.60
      && !hasGroupConflict(step, bestScoped.element)
    ) {
      return {
        method: 'confirmed_selector',
        element: bestScoped.element,
        score: bestScoped.score,
        selectorResolved: true,
        selectorDrifted: false,
        containerElement: resolvedContainer,
        groupElement: resolvedGroup,
      };
    }

    if (
      bestScoped
      && bestScoped.score >= 0.50
      && !bestScoped.global
    ) {
      const method =
        bestScoped.sources.includes('stable_attr')
          ? 'scoped_attribute'
          : bestScoped.sources.includes('fingerprint')
            ? 'scoped_fingerprint'
            : bestScoped.sources.includes('semantic')
              ? 'scoped_semantic'
              : 'selector_drift';

      return {
        method,
        element: bestScoped.element,
        score: bestScoped.score,
        selectorResolved: Boolean(selectorCandidate),
        selectorDrifted: method === 'selector_drift' || Boolean(selectorDrift),
        containerElement: resolvedContainer,
        groupElement: resolvedGroup,
      };
    }

    if (selectorDrift && selectorDrift.score >= 0.35 && !hasGroupConflict(step, selectorDrift.element)) {
      return {
        method: 'selector_drift',
        element: selectorDrift.element,
        score: selectorDrift.score,
        selectorResolved: true,
        selectorDrifted: true,
        containerElement: resolvedContainer,
        groupElement: resolvedGroup,
      };
    }

    if (
      bestGlobal
      && bestGlobal.score >= 0.70
      && !hasGroupConflict(step, bestGlobal.element)
    ) {
      return {
        method: 'global_fallback',
        element: bestGlobal.element,
        score: bestGlobal.score,
        selectorResolved: Boolean(selectorCandidate),
        selectorDrifted: Boolean(selectorCandidate),
        containerElement: resolvedContainer,
        groupElement: resolvedGroup,
      };
    }

    return {
      method: 'missing',
      element: null,
      score: selectorDrift?.score ?? bestScoped?.score ?? bestGlobal?.score ?? 0,
      selectorResolved: Boolean(selectorCandidate),
      selectorDrifted: Boolean(selectorDrift),
      containerElement: resolvedContainer,
      groupElement: resolvedGroup,
    };
  };

  const buildContainerContext = (
    step: DiffCheckInput,
    matchedElement: Element | null,
  ): DiffCheckOutput['containerContext'] => {
    const originalGroupLabel = getOriginalGroupLabel(step);
    const matchedGroupLabel = matchedElement ? getCurrentGroupLabel(matchedElement) : '';

    if (!originalGroupLabel || !matchedGroupLabel || originalGroupLabel === matchedGroupLabel) {
      return {
        containerMoved: false,
        movedFrom: originalGroupLabel || null,
        movedTo: matchedGroupLabel || null,
        confidence: matchedElement ? 0.7 : 0,
      };
    }

    return {
      containerMoved: true,
      movedFrom: originalGroupLabel || null,
      movedTo: matchedGroupLabel || null,
      confidence: 0.85,
    };
  };

  const buildEvidence = (
    step: DiffCheckInput,
    match: MatchResult,
  ): DiffCheckOutput['evidence'] => {
    if (!match.element) {
      return {
        selectorResolved: match.selectorResolved,
        selectorDrifted: match.selectorDrifted,
        stableAttributeMatched: false,
        fingerprintMatched: false,
        semanticValueMatched: false,
        tagChanged: false,
        ariaLabelChanged: false,
        classChanges: [],
        positionDeltaPx: null,
      };
    }

    const rect = match.element.getBoundingClientRect();
    const currentPageTop = rect.top + window.scrollY;
    const currentPageLeft = rect.left + window.scrollX;
    const originalPageTop = step.originalBoundingRect.pageTop ?? step.originalBoundingRect.top;
    const originalPageLeft = step.originalBoundingRect.pageLeft ?? step.originalBoundingRect.left;
    const currentAria = match.element.getAttribute('aria-label');
    const currentClasses = new Set(Array.from(match.element.classList));
    const classChanges = Array.from(
      new Set([
        ...step.originalClassList.filter((className) => !currentClasses.has(className)),
        ...Array.from(currentClasses).filter((className) => !step.originalClassList.includes(className)),
      ]),
    ).slice(0, 8);

    return {
      selectorResolved: match.selectorResolved,
      selectorDrifted: match.selectorDrifted,
      stableAttributeMatched: stableAttributeMatched(step, match.element),
      fingerprintMatched: Boolean(
        step.structuralFingerprint?.parentChain
        && jaccardSimilarity(step.structuralFingerprint.parentChain, buildElementFingerprint(match.element, 4)) >= 0.5
      ),
      semanticValueMatched: jaccardSimilarity(
        getOriginalSemanticValue(step),
        getCurrentSemanticValue(step, match.element),
      ) >= 0.8,
      tagChanged: Boolean(step.originalTagName && match.element.tagName.toLowerCase() !== step.originalTagName),
      ariaLabelChanged: Boolean(step.originalAriaLabel && currentAria !== step.originalAriaLabel),
      classChanges,
      positionDeltaPx: {
        x: Math.round(currentPageLeft - originalPageLeft),
        y: Math.round(currentPageTop - originalPageTop),
      },
    };
  };

  const buildReviewHints = (
    step: DiffCheckInput,
    match: MatchResult,
    primary: DiffCheckOutput['primary'],
  ): string[] => {
    const hints: string[] = [];

    if (match.method === 'selector_drift') {
      hints.push('Original selector drifted; verify the matched element is still the same control.');
    }

    if (match.method === 'global_fallback') {
      hints.push('Matched outside the original container; confirm the element identity.');
    }

    if (match.method === 'missing' && inferSemanticTargetType(step) === 'assignee') {
      hints.push('Assignee slot could not be resolved; verify whether the assignee was removed.');
    }

    if (primary === 'context_changed') {
      hints.push('Container or section changed; verify the workflow still points to the right place.');
    }

    return hints;
  };

  const deriveLegacyChanges = (
    step: DiffCheckInput,
    match: MatchResult,
    primary: DiffCheckOutput['primary'],
    beforeValue: string | null,
    afterValue: string | null,
    evidence: NonNullable<DiffCheckOutput['evidence']>,
  ): { changeTypes: ChangeType[]; changeDetails: ChangeDetail[] } => {
    const changeTypes: ChangeType[] = [];
    const changeDetails: ChangeDetail[] = [];

    if (!primary || primary === 'unchanged') {
      return { changeTypes, changeDetails };
    }

    if (primary === 'removed' || (primary === 'assignee_removed' && !match.element)) {
      changeTypes.push('removed');
      return { changeTypes, changeDetails };
    }

    if (primary === 'replaced') {
      changeTypes.push('replaced');
      changeDetails.push({
        type: 'replaced',
        oldTag: step.originalTagName ?? '',
        newTag: match.element?.tagName.toLowerCase() ?? '',
      });
    } else if (
      primary === 'title_changed'
      || primary === 'status_changed'
      || primary === 'assignee_changed'
      || primary === 'assignee_removed'
      || primary === 'button_changed'
      || primary === 'field_changed'
      || primary === 'text_changed'
    ) {
      changeTypes.push('text_changed');
      changeDetails.push({
        type: 'text_changed',
        oldText: beforeValue ?? '',
        newText: afterValue ?? '',
      });
    } else if (primary === 'context_changed') {
      changeTypes.push('context_changed');
      changeDetails.push({
        type: 'context_changed',
        oldParentLabel: step.originalParentContext?.nearestLandmarkLabel ?? null,
        newParentLabel: match.element ? findNearestLandmarkLabel(match.element) : null,
      });
    }

    if (evidence.tagChanged && !changeTypes.includes('replaced')) {
      changeTypes.push('attribute_changed');
      changeDetails.push({
        type: 'attribute_changed',
        attribute: 'tagName',
        oldValue: step.originalTagName,
        newValue: match.element?.tagName.toLowerCase() ?? null,
      });
    }

    if (evidence.ariaLabelChanged) {
      changeTypes.push('attribute_changed');
      changeDetails.push({
        type: 'attribute_changed',
        attribute: 'aria-label',
        oldValue: step.originalAriaLabel,
        newValue: match.element?.getAttribute('aria-label') ?? null,
      });
    }

    if (match.score < lowConfidenceThreshold || match.method === 'selector_drift' || match.method === 'global_fallback') {
      changeTypes.push('low_confidence_match');
      changeDetails.push({ type: 'low_confidence_match', confidence: match.score });
    }

    return {
      changeTypes: Array.from(new Set(changeTypes)),
      changeDetails,
    };
  };

  const buildPrimarySummary = (
    step: DiffCheckInput,
    primary: DiffCheckOutput['primary'],
    beforeValue: string | null,
    afterValue: string | null,
    containerContext: DiffCheckOutput['containerContext'],
    matchedTag: string | null,
  ): string | null => {
    switch (primary) {
      case 'title_changed':
        return `Title changed from ${quoteText(beforeValue) ?? "'untitled'"} to ${quoteText(afterValue) ?? "'untitled'"}`;
      case 'status_changed':
        return `Status changed from ${quoteText(beforeValue) ?? "'unknown'"} to ${quoteText(afterValue) ?? "'unknown'"}`;
      case 'assignee_removed':
        return beforeValue ? `Assignee ${quoteText(beforeValue)} was removed` : 'Assignee was removed';
      case 'assignee_changed':
        return `Assignee changed from ${quoteText(beforeValue) ?? "'unknown'"} to ${quoteText(afterValue) ?? "'unknown'"}`;
      case 'button_changed':
        return `Button label changed from ${quoteText(beforeValue) ?? "'blank'"} to ${quoteText(afterValue) ?? "'blank'"}`;
      case 'field_changed':
        return `Field changed from ${quoteText(beforeValue) ?? "'blank'"} to ${quoteText(afterValue) ?? "'blank'"}`;
      case 'replaced':
        return buildReplacementSummary(step, matchedTag ?? step.originalTagName ?? 'element');
      case 'removed':
        return buildRemovalSummary(step);
      case 'context_changed':
        if (containerContext?.containerMoved && containerContext.movedFrom && containerContext.movedTo) {
          return `Moved from ${quoteText(containerContext.movedFrom)} to ${quoteText(containerContext.movedTo)}`;
        }
        return buildContextChangedSummary(step, matchedTag ?? step.originalTagName ?? 'element', containerContext?.movedTo ?? null, null);
      case 'text_changed':
        return buildTextChangeSummary(step, matchedTag ?? step.originalTagName ?? 'element', afterValue ?? '');
      case 'invalid':
        return 'The element no longer matches the expected control type';
      case 'unchanged':
      default:
        return null;
    }
  };

  const buildCaptureTarget = (
    step: DiffCheckInput,
    match: MatchResult,
    primary: DiffCheckOutput['primary'],
    afterValue: string | null,
  ): DiffCheckOutput['captureTarget'] => {
    if (!match.element) {
      return null;
    }

    const rect = match.element.getBoundingClientRect();
    const currentPageTop = rect.top + window.scrollY;
    const currentPageLeft = rect.left + window.scrollX;
    const matchedBoundingRect = {
      top: rect.top,
      left: rect.left,
      width: rect.width,
      height: rect.height,
      right: rect.right,
      bottom: rect.bottom,
      pageTop: currentPageTop,
      pageLeft: currentPageLeft,
      pageRight: currentPageLeft + rect.width,
      pageBottom: currentPageTop + rect.height,
    };

    const captureStrategy = getCaptureStrategyForPrimary(primary);
    const slotElement = findSemanticSlotElement(step, match);
    const currentSemanticValue = getCurrentSemanticValue(step, match.element) || null;
    const nullSentinels = uniqueNormalizedValues(step.nullSentinels ?? []);
    const expectedValues =
      captureStrategy === 'semantic-slot'
        ? uniqueNormalizedValues([currentSemanticValue, afterValue, ...nullSentinels])
        : uniqueNormalizedValues([afterValue, currentSemanticValue]);

    const captureContainerElement = (() => {
      const explicitContainer =
        match.containerElement && match.containerElement.contains(match.element)
          ? match.containerElement
          : null;
      const boundary = match.groupElement ?? null;
      let current: Element | null = match.element;
      let nearestContainer: Element | null = explicitContainer;

      while (current && current !== boundary) {
        if (current !== match.element && isContainerishElement(current)) {
          nearestContainer = current;
          break;
        }

        current = current.parentElement;
      }

      return nearestContainer ?? match.groupElement ?? match.element.parentElement;
    })();

    return {
      url: location.href,
      primary: primary ?? null,
      captureStrategy,
      matchedSelector: buildCaptureSelector(match.element),
      containerSelector: buildCaptureSelector(captureContainerElement),
      slotSelector: captureStrategy === 'semantic-slot' ? buildCaptureSelector(slotElement) : null,
      semanticTargetType: inferSemanticTargetType(step, match.element.tagName.toLowerCase()),
      semanticRole: step.semanticRole ?? null,
      expectedCurrentValue: afterValue ?? currentSemanticValue,
      expectedValues,
      nullSentinels,
      allowContainerFallback: captureStrategy === 'container-fallback',
      expectedTagName: match.element.tagName.toLowerCase(),
      matchedBoundingRect,
    };
  };

  const classifySemanticChange = (
    step: DiffCheckInput,
    match: MatchResult,
  ) => {
    const semanticType = inferSemanticTargetType(step, match.element?.tagName.toLowerCase() ?? null);
    const containerContext = buildContainerContext(step, match.element);
    const evidence = buildEvidence(step, match);
    const requiresManualReview =
      match.score < lowConfidenceThreshold
      || match.method === 'selector_drift'
      || match.method === 'global_fallback';

    if (!match.element) {
      const primary = semanticType === 'assignee' ? 'assignee_removed' : 'removed';
      const beforeValue = getOriginalSemanticValue(step) || null;
      const afterValue = null;
      return {
        primary,
        beforeValue,
        afterValue,
        summary: buildPrimarySummary(step, primary, beforeValue, afterValue, containerContext, null),
        semanticType,
        requiresManualReview,
        reviewHints: buildReviewHints(step, match, primary),
        containerContext,
        evidence,
      };
    }

    const matchedTag = match.element.tagName.toLowerCase();
    const currentValue = getCurrentSemanticValue(step, match.element);
    const originalValue = getOriginalSemanticValue(step);
    const fieldState = getCurrentFieldState(match.element);
    const tagChanged = Boolean(step.originalTagName && matchedTag !== step.originalTagName);
    const textSimilarity = jaccardSimilarity(originalValue, currentValue);
    const nullSentinels = (step.nullSentinels ?? []).map((value) => value.toLowerCase());

    let primary: DiffCheckOutput['primary'] = 'unchanged';
    let beforeValue: string | null = originalValue || null;
    let afterValue: string | null = currentValue || null;

    switch (semanticType) {
      case 'title':
        if (originalValue !== currentValue) primary = 'title_changed';
        break;
      case 'status':
        if (originalValue !== currentValue && currentValue) primary = 'status_changed';
        break;
      case 'assignee':
        if (!currentValue || nullSentinels.includes(currentValue.toLowerCase())) {
          primary = 'assignee_removed';
          afterValue = null;
        } else if (originalValue !== currentValue) {
          primary = 'assignee_changed';
        }
        break;
      case 'button':
        if (originalValue !== currentValue) primary = 'button_changed';
        break;
      case 'field': {
        const originalField = step.fieldState;
        const currentFieldValue =
          normalizeText(fieldState.value || fieldState.selectedOption)
          || (fieldState.checked === null ? '' : fieldState.checked ? 'checked' : 'unchecked')
          || normalizeText(fieldState.associatedLabel)
          || normalizeText(fieldState.placeholder);
        const originalFieldValue =
          normalizeText(originalField?.value || originalField?.selectedOption)
          || (originalField?.checked === null || originalField?.checked === undefined
            ? ''
            : originalField.checked
              ? 'checked'
              : 'unchecked')
          || normalizeText(originalField?.associatedLabel)
          || normalizeText(originalField?.placeholder)
          || originalValue;

        beforeValue = originalFieldValue || null;
        afterValue = currentFieldValue || null;
        if (beforeValue !== afterValue) {
          primary = 'field_changed';
        }
        break;
      }
      case 'generic':
      default:
        if (tagChanged && textSimilarity < 0.3) {
          primary = 'replaced';
        } else if (originalValue !== currentValue) {
          primary = 'text_changed';
        }
        break;
    }

    if (primary === 'unchanged' && containerContext?.containerMoved) {
      primary = 'context_changed';
    }

    const summary = buildPrimarySummary(step, primary, beforeValue, afterValue, containerContext, matchedTag);

    return {
      primary,
      beforeValue,
      afterValue,
      summary,
      semanticType,
      requiresManualReview,
      reviewHints: buildReviewHints(step, match, primary),
      containerContext,
      evidence,
    };
  };

  // ---------------------------------------------------------------------------
  // Main per-step processing
  // ---------------------------------------------------------------------------

  return steps.map((step) => {
    const baseDiagnostics = {
      selector: step.selector,
      originalTagName: step.originalTagName,
      matchedTagName: null as string | null,
      matchedText: null as string | null,
      matchedHtmlSnippet: null as string | null,
      originalTop: step.originalBoundingRect.top,
      currentTop: null as number | null,
      originalLeft: step.originalBoundingRect.left,
      currentLeft: null as number | null,
      originalPageTop: step.originalBoundingRect.pageTop ?? null,
      currentPageTop: null as number | null,
      originalPageLeft: step.originalBoundingRect.pageLeft ?? null,
      currentPageLeft: null as number | null,
      matchMethod: null as DiffCheckOutput['diagnostics'] extends undefined ? never : NonNullable<DiffCheckOutput['diagnostics']>['matchMethod'],
      matchConfidence: null as number | null,
    };

    try {
      const match = resolveMatch(step);

      if (!match.element || !(match.element instanceof HTMLElement)) {
        const classified = classifySemanticChange(step, match);
        const derived = deriveLegacyChanges(
          step,
          match,
          classified.primary,
          classified.beforeValue,
          classified.afterValue,
          classified.evidence ?? {
            selectorResolved: match.selectorResolved,
            selectorDrifted: match.selectorDrifted,
            stableAttributeMatched: false,
            fingerprintMatched: false,
            semanticValueMatched: false,
            tagChanged: false,
            ariaLabelChanged: false,
            classChanges: [],
            positionDeltaPx: null,
          },
        );
        return {
          stepId: step.stepId,
          status: 'missing' as const,
          details: 'Original target not found on page',
          changeTypes: derived.changeTypes.length ? derived.changeTypes : ['removed' as ChangeType],
          changeDetails: derived.changeDetails,
          changeSummary: classified.summary ?? buildRemovalSummary(step),
          primary: classified.primary,
          beforeValue: classified.beforeValue,
          afterValue: classified.afterValue,
          matchMethod: match.method,
          semanticTargetType: classified.semanticType,
          requiresManualReview: classified.requiresManualReview,
          reviewHints: classified.reviewHints,
          containerContext: classified.containerContext,
          evidence: classified.evidence,
          afterPreviewStatus: 'not-needed' as const,
          afterPreviewFailureReason: null,
          captureTarget: null,
          diagnostics: {
            ...baseDiagnostics,
            matchMethod: match.method,
            matchConfidence: match.score ?? null,
          },
        };
      }

      const { element } = match;
      const htmlEl = element as HTMLElement;
      const matchedTagName = element.tagName.toLowerCase();
      const currentText = normalizeText(htmlEl.innerText ?? htmlEl.textContent);
      const rect = element.getBoundingClientRect();
      const currentPageTop = rect.top + window.scrollY;
      const currentPageLeft = rect.left + window.scrollX;

      const diagnostics = {
        ...baseDiagnostics,
        matchedTagName,
        matchedText: currentText || null,
        matchedHtmlSnippet: toHtmlSnippet(element.outerHTML),
        currentTop: rect.top,
        currentLeft: rect.left,
        currentPageTop,
        currentPageLeft,
        matchMethod: match.method,
        matchConfidence: match.score,
      };

      const classified = classifySemanticChange(step, match);
      const derived = deriveLegacyChanges(
        step,
        match,
        classified.primary,
        classified.beforeValue,
        classified.afterValue,
        classified.evidence ?? {
          selectorResolved: match.selectorResolved,
          selectorDrifted: match.selectorDrifted,
          stableAttributeMatched: false,
          fingerprintMatched: false,
          semanticValueMatched: false,
          tagChanged: false,
          ariaLabelChanged: false,
          classChanges: [],
          positionDeltaPx: null,
        },
      );

      if (classified.primary === 'unchanged') {
        return {
          stepId: step.stepId,
          status: 'unchanged' as const,
          changeTypes: [] as ChangeType[],
          changeDetails: [] as ChangeDetail[],
          changeSummary: null,
          primary: classified.primary,
          beforeValue: classified.beforeValue,
          afterValue: classified.afterValue,
          matchMethod: match.method,
          semanticTargetType: classified.semanticType,
          requiresManualReview: classified.requiresManualReview,
          reviewHints: classified.reviewHints,
          containerContext: classified.containerContext,
          evidence: classified.evidence,
          captureTarget: null,
          afterPreviewStatus: 'not-needed' as const,
          afterPreviewFailureReason: null,
          diagnostics,
        };
      }

      const isMissingResult =
        classified.primary === 'removed'
        || (classified.primary === 'assignee_removed' && !match.element);

      if (isMissingResult) {
        return {
          stepId: step.stepId,
          status: 'missing' as const,
          details: classified.summary ?? buildRemovalSummary(step),
          changeTypes: derived.changeTypes,
          changeDetails: derived.changeDetails,
          changeSummary: classified.summary ?? buildRemovalSummary(step),
          primary: classified.primary,
          beforeValue: classified.beforeValue,
          afterValue: classified.afterValue,
          matchMethod: match.method,
          semanticTargetType: classified.semanticType,
          requiresManualReview: classified.requiresManualReview,
          reviewHints: classified.reviewHints,
          containerContext: classified.containerContext,
          evidence: classified.evidence,
          afterPreviewStatus: 'not-needed' as const,
          afterPreviewFailureReason: null,
          captureTarget: null,
          diagnostics,
        };
      }

      return {
        stepId: step.stepId,
        status: 'changed' as const,
        details: classified.summary ?? 'The element changed',
        changeTypes: derived.changeTypes,
        changeDetails: derived.changeDetails,
        changeSummary: classified.summary,
        primary: classified.primary,
        beforeValue: classified.beforeValue,
        afterValue: classified.afterValue,
        matchMethod: match.method,
        semanticTargetType: classified.semanticType,
        requiresManualReview: classified.requiresManualReview,
        reviewHints: classified.reviewHints,
        containerContext: classified.containerContext,
        evidence: classified.evidence,
        afterPreviewStatus: 'pending' as const,
        afterPreviewFailureReason: null,
        captureTarget: buildCaptureTarget(
          step,
          match,
          classified.primary,
          classified.afterValue ?? null,
        ),
        diagnostics,
      };
    } catch {
      return {
        stepId: step.stepId,
        status: 'missing' as const,
        details: 'Selector check failed',
        changeTypes: ['removed' as ChangeType],
        changeDetails: [] as ChangeDetail[],
        changeSummary: buildRemovalSummary(step),
        primary: 'removed' as const,
        beforeValue: getOriginalSemanticValue(step) || null,
        afterValue: null,
        matchMethod: 'missing' as const,
        semanticTargetType: inferSemanticTargetType(step),
        requiresManualReview: true,
        reviewHints: ['The diff check failed before the element could be classified.'],
        containerContext: {
          containerMoved: false,
          movedFrom: getOriginalGroupLabel(step) || null,
          movedTo: null,
          confidence: 0,
        },
        evidence: {
          selectorResolved: false,
          selectorDrifted: false,
          stableAttributeMatched: false,
          fingerprintMatched: false,
          semanticValueMatched: false,
          tagChanged: false,
          ariaLabelChanged: false,
          classChanges: [],
          positionDeltaPx: null,
        },
        afterPreviewStatus: 'not-needed' as const,
        afterPreviewFailureReason: null,
        captureTarget: null,
        diagnostics: baseDiagnostics,
      };
    }
  });
}

async function checkStepsOnUrl(
  tabId: number,
  url: string,
  steps: CapturedStep[],
): Promise<{ results: DiffStepResult[]; possibleLoginWall: boolean }> {
  const manualSteps = steps.filter((step) => step.selector.trim().length === 0);
  const diffableSteps = steps.filter((step) => step.selector.trim().length > 0);

  if (diffableSteps.length === 0) {
    return {
      results: manualSteps.map((step) => ({
        stepId: step.id,
        status: 'unchanged' as const,
        details: 'Manual step skipped during diff check',
        changeTypes: [],
        changeDetails: [],
        changeSummary: null,
      })),
      possibleLoginWall: false,
    };
  }

  try {
    await chrome.tabs.update(tabId, { url });
    await waitForTabLoad(tabId);
    await delay(POST_LOAD_DELAY_MS);

    const loadedTab = await chrome.tabs.get(tabId).catch(() => undefined);
    if (isErrorPageUrl(loadedTab?.url)) {
      return buildPageLoadFailureResults(steps);
    }

    const inputs: DiffCheckInput[] = diffableSteps.map((step) => ({
      stepId: step.id,
      selector: step.selector,
      originalText: step.elementMetadata.innerText,
      originalTagName: step.elementMetadata.tagName,
      originalDataTestId: step.elementMetadata.dataTestId,
      originalAriaLabel: step.elementMetadata.ariaLabel,
      originalId: step.elementMetadata.id,
      originalClassList: step.elementMetadata.classList,
      originalParentContext: step.elementMetadata.parentContext
        ? {
            tagName: step.elementMetadata.parentContext.tagName,
            role: step.elementMetadata.parentContext.role,
            ariaLabel: step.elementMetadata.parentContext.ariaLabel,
            textSnippet: step.elementMetadata.parentContext.textSnippet,
            nearestLandmarkLabel: step.elementMetadata.parentContext.nearestLandmarkLabel ?? null,
          }
        : null,
      originalBoundingRect: {
        top: step.elementMetadata.boundingRect.top,
        left: step.elementMetadata.boundingRect.left,
        width: step.elementMetadata.boundingRect.width,
        height: step.elementMetadata.boundingRect.height,
        pageTop: step.elementMetadata.boundingRect.pageTop,
        pageLeft: step.elementMetadata.boundingRect.pageLeft,
      },
      metadataVersion: step.elementMetadata.metadataVersion,
      semanticTargetType: step.elementMetadata.semanticTargetType ?? null,
      semanticRole: step.elementMetadata.semanticRole ?? null,
      containerIdentity: step.elementMetadata.containerIdentity ?? null,
      groupContext: step.elementMetadata.groupContext ?? null,
      structuralFingerprint: step.elementMetadata.structuralFingerprint ?? null,
      fieldState: step.elementMetadata.fieldState ?? null,
      knownValues: step.elementMetadata.knownValues ?? [],
      nullSentinels: step.elementMetadata.nullSentinels ?? [],
      isUserIdentity: step.elementMetadata.isUserIdentity ?? false,
    }));

    const injectionResults = await chrome.scripting.executeScript({
      target: { tabId },
      func: injectedDiffCheck,
      args: [
        inputs,
        POSITION_THRESHOLD_PX,
        HORIZONTAL_POSITION_THRESHOLD_PX,
        CONFIDENT_MATCH_THRESHOLD,
        LOW_CONFIDENCE_THRESHOLD,
      ],
    });

    const outputs = (injectionResults[0]?.result ?? []) as DiffCheckOutput[];
    console.debug('[Snapdoc] Diff outputs', { url, outputs });
    const missingCount = outputs.filter((result) => result.status === 'missing').length;
    const possibleLoginWall =
      diffableSteps.length > 1 &&
      missingCount / diffableSteps.length > LOGIN_WALL_THRESHOLD;

    return {
      results: [
        ...outputs.map((result) => ({
          stepId: result.stepId,
          status: result.status,
          details:
            possibleLoginWall && result.status === 'missing'
              ? 'Page may require login'
              : result.details,
          changeTypes: result.changeTypes,
          changeDetails: result.changeDetails,
          changeSummary:
            possibleLoginWall && result.status === 'missing'
              ? 'Page may require login to check this step'
              : result.changeSummary,
          primary: result.primary,
          beforeValue: result.beforeValue,
          afterValue: result.afterValue,
          matchMethod: result.matchMethod,
          semanticTargetType: result.semanticTargetType,
          requiresManualReview: result.requiresManualReview,
          reviewHints: result.reviewHints,
          containerContext: result.containerContext,
          evidence: result.evidence,
          afterPreviewStatus: result.afterPreviewStatus,
          afterPreviewFailureReason: result.afterPreviewFailureReason,
          captureTarget: result.captureTarget,
          diagnostics: result.diagnostics,
        })),
        ...manualSteps.map((step) => ({
          stepId: step.id,
          status: 'unchanged' as const,
          details: 'Manual step skipped during diff check',
          changeTypes: [] as ChangeType[],
          changeDetails: [],
          changeSummary: null,
          primary: 'unchanged' as const,
          beforeValue: null,
          afterValue: null,
          matchMethod: null,
          semanticTargetType: step.elementMetadata.semanticTargetType ?? null,
          requiresManualReview: false,
          reviewHints: [],
          containerContext: null,
          evidence: null,
          afterPreviewStatus: 'not-needed' as const,
          afterPreviewFailureReason: null,
          captureTarget: null,
        })),
      ],
      possibleLoginWall,
    };
  } catch (error) {
    if (isKnownErrorPageFailure(error)) {
      return buildPageLoadFailureResults(steps);
    }

    throw error;
  }
}

/**
 * Inject and run the diff check against an already-loaded tab without navigating.
 * Used when the active tab URL matches a step URL — preserves all client-side state
 * (React state, localStorage, etc.) that would be lost if the page were reloaded.
 */
async function checkStepsOnActiveTab(
  tabId: number,
  steps: CapturedStep[],
): Promise<{ results: DiffStepResult[]; possibleLoginWall: boolean }> {
  const manualSteps = steps.filter((step) => step.selector.trim().length === 0);
  const diffableSteps = steps.filter((step) => step.selector.trim().length > 0);

  if (diffableSteps.length === 0) {
    return {
      results: manualSteps.map((step) => ({
        stepId: step.id,
        status: 'unchanged' as const,
        details: 'Manual step skipped during diff check',
        changeTypes: [],
        changeDetails: [],
        changeSummary: null,
      })),
      possibleLoginWall: false,
    };
  }

  const inputs: DiffCheckInput[] = diffableSteps.map((step) => ({
    stepId: step.id,
    selector: step.selector,
    originalText: step.elementMetadata.innerText,
    originalTagName: step.elementMetadata.tagName,
    originalDataTestId: step.elementMetadata.dataTestId,
    originalAriaLabel: step.elementMetadata.ariaLabel,
    originalId: step.elementMetadata.id,
    originalClassList: step.elementMetadata.classList,
    originalParentContext: step.elementMetadata.parentContext
      ? {
          tagName: step.elementMetadata.parentContext.tagName,
          role: step.elementMetadata.parentContext.role,
          ariaLabel: step.elementMetadata.parentContext.ariaLabel,
          textSnippet: step.elementMetadata.parentContext.textSnippet,
          nearestLandmarkLabel: step.elementMetadata.parentContext.nearestLandmarkLabel ?? null,
        }
      : null,
    originalBoundingRect: {
      top: step.elementMetadata.boundingRect.top,
      left: step.elementMetadata.boundingRect.left,
      width: step.elementMetadata.boundingRect.width,
      height: step.elementMetadata.boundingRect.height,
      pageTop: step.elementMetadata.boundingRect.pageTop,
      pageLeft: step.elementMetadata.boundingRect.pageLeft,
    },
    metadataVersion: step.elementMetadata.metadataVersion,
    semanticTargetType: step.elementMetadata.semanticTargetType ?? null,
    semanticRole: step.elementMetadata.semanticRole ?? null,
    containerIdentity: step.elementMetadata.containerIdentity ?? null,
    groupContext: step.elementMetadata.groupContext ?? null,
    structuralFingerprint: step.elementMetadata.structuralFingerprint ?? null,
    fieldState: step.elementMetadata.fieldState ?? null,
    knownValues: step.elementMetadata.knownValues ?? [],
    nullSentinels: step.elementMetadata.nullSentinels ?? [],
    isUserIdentity: step.elementMetadata.isUserIdentity ?? false,
  }));

  const injectionResults = await chrome.scripting.executeScript({
    target: { tabId },
    func: injectedDiffCheck,
    args: [
      inputs,
      POSITION_THRESHOLD_PX,
      HORIZONTAL_POSITION_THRESHOLD_PX,
      CONFIDENT_MATCH_THRESHOLD,
      LOW_CONFIDENCE_THRESHOLD,
    ],
  });

  const outputs = (injectionResults[0]?.result ?? []) as DiffCheckOutput[];
  console.debug('[Snapdoc] Diff outputs (active tab)', { tabId, outputs });
  const missingCount = outputs.filter((result) => result.status === 'missing').length;
  const possibleLoginWall =
    diffableSteps.length > 1 &&
    missingCount / diffableSteps.length > LOGIN_WALL_THRESHOLD;

  return {
    results: [
      ...outputs.map((result) => ({
        stepId: result.stepId,
        status: result.status,
        details: result.details,
        changeTypes: result.changeTypes,
        changeDetails: result.changeDetails,
        changeSummary: result.changeSummary,
        primary: result.primary,
        beforeValue: result.beforeValue,
        afterValue: result.afterValue,
        matchMethod: result.matchMethod,
        semanticTargetType: result.semanticTargetType,
        requiresManualReview: result.requiresManualReview,
        reviewHints: result.reviewHints,
        containerContext: result.containerContext,
        evidence: result.evidence,
        afterPreviewStatus: result.afterPreviewStatus,
        afterPreviewFailureReason: result.afterPreviewFailureReason,
        captureTarget: result.captureTarget,
        diagnostics: result.diagnostics,
      })),
      ...manualSteps.map((step) => ({
        stepId: step.id,
        status: 'unchanged' as const,
        details: 'Manual step skipped during diff check',
        changeTypes: [] as ChangeType[],
        changeDetails: [],
        changeSummary: null,
        primary: 'unchanged' as const,
        beforeValue: null,
        afterValue: null,
        matchMethod: null,
        semanticTargetType: step.elementMetadata.semanticTargetType ?? null,
        requiresManualReview: false,
        reviewHints: [],
        containerContext: null,
        evidence: null,
        afterPreviewStatus: 'not-needed' as const,
        afterPreviewFailureReason: null,
        captureTarget: null,
      })),
    ],
    possibleLoginWall,
  };
}

/**
 * Normalize a URL for comparison purposes — strip hash, query, trailing slash.
 * Used to match step URLs against the active tab URL.
 */
function normalizeUrlForMatch(url: string): string {
  try {
    const u = new URL(url);
    u.hash = '';
    u.search = '';
    return u.toString().replace(/\/$/, '');
  } catch {
    return url;
  }
}

export async function checkForChanges(
  project: SnapdocProject,
  onProgress?: (checkedUrls: number, totalUrls: number) => void,
  options?: {
    allowedOrigins?: Set<string>;
    /** Active tab to check directly without navigation (preserves client-side state). */
    activeTab?: { id: number; url: string };
  },
): Promise<DiffCheckResult> {
  const urlGroups = groupStepsByUrl(project.steps);
  const totalUrls = urlGroups.size;
  let checkedUrls = 0;

  const allResults: DiffStepResult[] = [];
  const loginWarnings: string[] = [];
  const permissionWarnings: string[] = [];

  // When an active tab is provided, check steps on it directly — preserving all
  // client-side React state that would be lost if the page were reloaded.
  const activeTabId = options?.activeTab?.id ?? null;
  const activeTabUrl = options?.activeTab?.url ? normalizeUrlForMatch(options.activeTab.url) : null;

  console.debug('[Snapdoc] checkForChanges: activeTab =', { activeTabId, activeTabUrl, stepUrls: [...urlGroups.keys()] });

  const urlsHandledByActiveTab = new Set<string>();

  if (activeTabId !== null && activeTabUrl !== null) {
    for (const [url] of urlGroups) {
      if (normalizeUrlForMatch(url) === activeTabUrl) {
        urlsHandledByActiveTab.add(url);
      }
    }
  }

  console.debug('[Snapdoc] URLs handled by active tab:', [...urlsHandledByActiveTab]);

  const urlsNeedingNavigation = [...urlGroups.keys()].filter(
    (url) => !urlsHandledByActiveTab.has(url),
  );

  // Phase 1: check steps on the active tab (no navigation, no reload)
  for (const url of urlsHandledByActiveTab) {
    const steps = urlGroups.get(url)!;
    const origin = new URL(url).origin;

    if (options?.allowedOrigins && !options.allowedOrigins.has(origin)) {
      allResults.push(
        ...steps.map((step) => ({
          stepId: step.id,
          status: 'permission-required' as const,
          details: `Access to ${new URL(url).hostname} was not granted.`,
          changeTypes: [] as ChangeType[],
          changeDetails: [],
          changeSummary: null,
        })),
      );
      permissionWarnings.push(origin);
      checkedUrls += 1;
      onProgress?.(checkedUrls, totalUrls);
      continue;
    }

    try {
      console.debug('[Snapdoc] Injecting diff check into active tab', { tabId: activeTabId, url, stepCount: steps.length });
      const { results, possibleLoginWall } = await checkStepsOnActiveTab(activeTabId!, steps);
      console.debug('[Snapdoc] Active-tab diff results:', results);
      allResults.push(...results);
      if (possibleLoginWall) loginWarnings.push(url);
    } catch (error) {
      console.warn('[Snapdoc] Active-tab diff check failed, falling back to navigation', error);
      urlsNeedingNavigation.push(url);
    }

    checkedUrls += 1;
    onProgress?.(checkedUrls, totalUrls);
  }

  // Phase 2: check remaining steps by navigating a background tab
  if (urlsNeedingNavigation.length > 0) {
    const bgTab = await chrome.tabs.create({ url: 'about:blank', active: false });

    if (typeof bgTab.id !== 'number') {
      throw new Error('Failed to create background tab for diff check');
    }

    try {
      for (const url of urlsNeedingNavigation) {
        const steps = urlGroups.get(url)!;
        const origin = new URL(url).origin;

        if (options?.allowedOrigins && !options.allowedOrigins.has(origin)) {
          allResults.push(
            ...steps.map((step) => ({
              stepId: step.id,
              status: 'permission-required' as const,
              details: `Access to ${new URL(url).hostname} was not granted.`,
              changeTypes: [] as ChangeType[],
              changeDetails: [],
              changeSummary: null,
            })),
          );
          permissionWarnings.push(origin);
          checkedUrls += 1;
          onProgress?.(checkedUrls, totalUrls);
          continue;
        }

        const { results, possibleLoginWall } = await checkStepsOnUrl(bgTab.id, url, steps);
        allResults.push(...results);
        if (possibleLoginWall) loginWarnings.push(url);

        checkedUrls += 1;
        onProgress?.(checkedUrls, totalUrls);
      }
    } finally {
      await chrome.tabs.remove(bgTab.id).catch(() => undefined);
    }
  }

  return {
    projectId: project.id,
    checkedAt: Date.now(),
    results: allResults,
    loginWarnings,
    permissionWarnings,
  };
}
