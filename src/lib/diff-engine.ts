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
  // Candidate gathering -- multiple independent signals
  // ---------------------------------------------------------------------------

  /**
   * Gather all candidate elements from independent signals.
   * Returns a deduplicated list; selector-matched element comes first if found.
   */
  const gatherCandidates = (step: DiffCheckInput): Element[] => {
    const seen = new Set<Element>();
    const candidates: Element[] = [];

    const add = (el: Element | null | undefined) => {
      if (el && !seen.has(el)) {
        seen.add(el);
        candidates.push(el);
      }
    };

    // 1. Primary CSS selector
    add(findElementBySelector(step.selector));

    // 2. data-testid
    if (step.originalDataTestId) {
      try {
        const escaped = step.originalDataTestId.replace(/"/g, '\\"');
        add(document.querySelector(`[data-testid="${escaped}"]`));
      } catch { /* invalid selector */ }
    }

    // 3. id attribute
    if (step.originalId) {
      try {
        add(document.getElementById(step.originalId));
      } catch { /* ignore */ }
    }

    // 4. aria-label on same tag
    if (step.originalAriaLabel && step.originalTagName) {
      try {
        const escaped = step.originalAriaLabel.replace(/"/g, '\\"');
        add(document.querySelector(`${step.originalTagName}[aria-label="${escaped}"]`));
        add(document.querySelector(`[aria-label="${escaped}"]`));
      } catch { /* ignore */ }
    }

    // 5. All same-tag elements (text matching done in scoring)
    if (step.originalTagName && step.originalText) {
      try {
        const tagCandidates = Array.from(
          document.querySelectorAll(step.originalTagName),
        );
        for (const el of tagCandidates) {
          add(el);
        }
      } catch { /* ignore */ }
    }

    return candidates;
  };

  // ---------------------------------------------------------------------------
  // Confidence scoring
  // ---------------------------------------------------------------------------

  interface ScoredCandidate {
    element: Element;
    score: number;
  }

  /**
   * Score a candidate element against the original step identity.
   * Returns a value in [0, 1]. Higher is more confident.
   *
   * Weight budget:
   *   text similarity       0.35
   *   data-testid / id      0.20
   *   aria-label            0.15
   *   parent context        0.10
   *   tag name              0.10
   *   class overlap         0.05
   *   position proximity    0.05
   */
  const scoreCandidate = (el: Element, step: DiffCheckInput): number => {
    const htmlEl = el instanceof HTMLElement ? el : null;
    let score = 0;

    // --- text similarity (0.35) ---
    const candidateText = normalizeText(htmlEl?.innerText ?? el.textContent);
    const originalText = normalizeText(step.originalText);
    score += 0.35 * jaccardSimilarity(originalText, candidateText);

    // --- data-testid / id stable attrs (0.20) ---
    if (step.originalDataTestId) {
      const candidateTestId = el.getAttribute('data-testid');
      if (candidateTestId === step.originalDataTestId) {
        score += 0.20;
      }
    } else if (step.originalId) {
      const candidateId = el.id;
      if (candidateId && candidateId === step.originalId) {
        score += 0.20;
      }
    }

    // --- aria-label (0.15) ---
    if (step.originalAriaLabel) {
      const candidateAria = el.getAttribute('aria-label');
      if (candidateAria === step.originalAriaLabel) {
        score += 0.15;
      } else if (candidateAria) {
        // partial credit for similar aria labels
        score += 0.15 * jaccardSimilarity(step.originalAriaLabel, candidateAria);
      }
    }

    // --- parent context (0.10) ---
    if (step.originalParentContext) {
      const parent = el.parentElement;
      if (parent) {
        const parentTag = parent.tagName.toLowerCase();
        const parentRole = parent.getAttribute('role');
        const parentAria = parent.getAttribute('aria-label');
        const parentHtml = parent instanceof HTMLElement ? parent : null;
        const parentText = normalizeText(parentHtml?.innerText ?? parent.textContent).slice(0, 100);

        let parentScore = 0;
        if (parentTag === step.originalParentContext.tagName) parentScore += 0.4;
        if (parentRole !== null && parentRole === step.originalParentContext.role) parentScore += 0.3;
        if (parentAria !== null && parentAria === step.originalParentContext.ariaLabel) parentScore += 0.3;
        if (step.originalParentContext.textSnippet) {
          parentScore += 0.3 * jaccardSimilarity(step.originalParentContext.textSnippet, parentText);
        }
        score += 0.10 * Math.min(1, parentScore);
      }
    }

    // --- tag name (0.10) ---
    if (step.originalTagName) {
      if (el.tagName.toLowerCase() === step.originalTagName) {
        score += 0.10;
      }
    }

    // --- class overlap (0.05) ---
    if (step.originalClassList.length > 0) {
      const candidateClasses = new Set(Array.from(el.classList));
      let overlap = 0;
      for (const cls of step.originalClassList) {
        if (candidateClasses.has(cls)) overlap += 1;
      }
      const union = new Set([...step.originalClassList, ...Array.from(el.classList)]).size;
      score += 0.05 * (union === 0 ? 0 : overlap / union);
    }

    // --- position proximity (0.05, weak signal) ---
    const rect = el.getBoundingClientRect();
    const currentPageTop = rect.top + window.scrollY;
    const currentPageLeft = rect.left + window.scrollX;
    const originalPageTop = step.originalBoundingRect.pageTop ?? step.originalBoundingRect.top;
    const originalPageLeft = step.originalBoundingRect.pageLeft ?? step.originalBoundingRect.left;
    const topDelta = Math.abs(currentPageTop - originalPageTop);
    const leftDelta = Math.abs(currentPageLeft - originalPageLeft);
    // Decay quickly: within 200px full credit, beyond 2000px no credit
    const posProximity = Math.max(0, 1 - (topDelta + leftDelta) / 2000);
    score += 0.05 * posProximity;

    return Math.min(1, score);
  };

  /**
   * Find best matching candidate with confidence score.
   * Returns null if no candidate exceeds CONFIDENT_MATCH_THRESHOLD.
   */
  const findBestCandidate = (
    step: DiffCheckInput,
  ): ScoredCandidate | null => {
    const candidates = gatherCandidates(step);
    if (candidates.length === 0) return null;

    let best: ScoredCandidate | null = null;

    for (const el of candidates) {
      const s = scoreCandidate(el, step);
      if (!best || s > best.score) {
        best = { element: el, score: s };
      }
    }

    if (!best || best.score < confidentMatchThreshold) {
      return null;
    }

    return best;
  };

  // ---------------------------------------------------------------------------
  // Change classification (independent from matching)
  // ---------------------------------------------------------------------------

  const classifyChanges = (
    step: DiffCheckInput,
    element: Element,
    matchScore: number,
  ): { changeTypes: ChangeType[]; changeDetails: ChangeDetail[]; changeSummary: string } => {
    const htmlEl = element instanceof HTMLElement ? element : null;
    const changeTypes: ChangeType[] = [];
    const changeDetails: ChangeDetail[] = [];
    const summaryParts: string[] = [];

    const matchedTag = element.tagName.toLowerCase();
    const currentText = normalizeText(htmlEl?.innerText ?? element.textContent);
    const originalText = normalizeText(step.originalText);

    const rect = element.getBoundingClientRect();
    const currentPageTop = rect.top + window.scrollY;
    const currentPageLeft = rect.left + window.scrollX;
    const originalPageTop = step.originalBoundingRect.pageTop ?? step.originalBoundingRect.top;
    const originalPageLeft = step.originalBoundingRect.pageLeft ?? step.originalBoundingRect.left;
    const topDelta = Math.abs(currentPageTop - originalPageTop);
    const leftDelta = Math.abs(currentPageLeft - originalPageLeft);

    // Low confidence match
    if (matchScore < lowConfidenceThreshold) {
      changeTypes.push('low_confidence_match');
      changeDetails.push({ type: 'low_confidence_match', confidence: matchScore });
    }

    // Tag replacement (implies structural replacement)
    const tagChanged = step.originalTagName && matchedTag !== step.originalTagName;
    const textSim = jaccardSimilarity(originalText, currentText);
    if (tagChanged && textSim < 0.3) {
      changeTypes.push('replaced');
      changeDetails.push({
        type: 'replaced',
        oldTag: step.originalTagName ?? '',
        newTag: matchedTag,
      });
      summaryParts.push(buildReplacementSummary(step, matchedTag));
    } else if (tagChanged) {
      changeTypes.push('attribute_changed');
      changeDetails.push({
        type: 'attribute_changed',
        attribute: 'tagName',
        oldValue: step.originalTagName,
        newValue: matchedTag,
      });
    }

    // Text content changed -- any normalized text difference is a change.
    // Jaccard (textSim) is for scoring/confidence only, not a filter here.
    if (currentText !== originalText) {
      changeTypes.push('text_changed');
      changeDetails.push({
        type: 'text_changed',
        oldText: originalText,
        newText: currentText,
      });
      summaryParts.push(buildTextChangeSummary(step, matchedTag, currentText));
    }

    // Position moved
    if (topDelta > positionThreshold || leftDelta > horizontalPositionThreshold) {
      changeTypes.push('moved');
      changeDetails.push({
        type: 'moved',
        oldPageTop: Math.round(originalPageTop),
        oldPageLeft: Math.round(originalPageLeft),
        newPageTop: Math.round(currentPageTop),
        newPageLeft: Math.round(currentPageLeft),
      });

      // Try to build a meaningful "moved from X to Y" summary using landmark labels
      const currentLandmark = findNearestLandmarkLabel(element);
      summaryParts.push(buildMovedSummary(step, matchedTag, currentLandmark));
    }

    // Attribute changes (aria-label, data-testid)
    if (step.originalAriaLabel) {
      const currentAria = element.getAttribute('aria-label');
      if (currentAria !== step.originalAriaLabel) {
        if (!changeTypes.includes('attribute_changed')) {
          changeTypes.push('attribute_changed');
        }
        changeDetails.push({
          type: 'attribute_changed',
          attribute: 'aria-label',
          oldValue: step.originalAriaLabel,
          newValue: currentAria,
        });
      }
    }

    // Parent structure / context changed
    if (step.originalParentContext) {
      const parent = element.parentElement;
      if (parent) {
        const parentTag = parent.tagName.toLowerCase();
        const parentRole = parent.getAttribute('role');
        const parentHtml = parent instanceof HTMLElement ? parent : null;
        const parentText = normalizeText(parentHtml?.innerText ?? parent.textContent).slice(0, 100);

        const parentTagChanged = parentTag !== step.originalParentContext.tagName;
        const parentRoleChanged = parentRole !== step.originalParentContext.role;
        const parentContextSim = step.originalParentContext.textSnippet
          ? jaccardSimilarity(step.originalParentContext.textSnippet, parentText)
          : 1;

        // Detect context change: either tag/role changed with textual mismatch,
        // OR same tag/role but surrounding context dramatically different (e.g. moved column)
        const structurallyChanged = (parentTagChanged || parentRoleChanged) && parentContextSim < 0.5;
        const contextuallyShifted = !parentTagChanged && !parentRoleChanged && parentContextSim < 0.5;

        if (structurallyChanged || contextuallyShifted) {
          // Use context_changed when the element itself is stable but environment changed
          const elementStable = !changeTypes.includes('text_changed') && !changeTypes.includes('replaced');
          const originalLandmark = step.originalParentContext.nearestLandmarkLabel ?? null;
          const currentLandmark = findNearestLandmarkLabel(element);

          if (elementStable) {
            // Heuristic: if the match confidence is low AND the element has moved a
            // large distance, the engine likely matched a different element with
            // similar text (e.g. "Sam Rivera" in TEAM MEMBERS vs. the assignee badge).
            // Reclassify as 'removed' so the step is correctly flagged as missing.
            const suspiciousMatch = matchScore < 0.50 && (topDelta + leftDelta) > 300;

            if (suspiciousMatch) {
              changeTypes.push('removed');
              changeDetails.push({ type: 'low_confidence_match', confidence: matchScore });
              summaryParts.push(buildRemovalSummary(step));
            } else {
              changeTypes.push('context_changed');
              changeDetails.push({
                type: 'context_changed',
                oldParentLabel: originalLandmark,
                newParentLabel: currentLandmark,
              });
              const parentAria = element.parentElement?.getAttribute('aria-label')?.trim() ?? null;
              summaryParts.push(buildContextChangedSummary(step, matchedTag, currentLandmark, parentAria));
            }
          } else {
            changeTypes.push('structure_changed');
            changeDetails.push({
              type: 'structure_changed',
              description: `Parent context changed from ${step.originalParentContext.tagName} to ${parentTag}`,
            });
            summaryParts.push(buildStructureChangedSummary(step));
          }
        }
      }
    }

    const uniqueSummaryParts = summaryParts.filter((part, index) => summaryParts.indexOf(part) === index);
    const fallbackLabel = quoteText(getTargetLabel(step));
    const fallbackKind = getTargetKind(step, matchedTag);
    const changeSummary =
      uniqueSummaryParts.length > 0
        ? uniqueSummaryParts.join('; ')
        : fallbackLabel
          ? `The ${fallbackKind} ${fallbackLabel} was updated`
          : `The ${fallbackKind} was updated`;

    return { changeTypes, changeDetails, changeSummary };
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
      const best = findBestCandidate(step);

      if (!best || !(best.element instanceof HTMLElement)) {
        // No confident match found -- classify as removed
        return {
          stepId: step.stepId,
          status: 'missing' as const,
          details: 'Original target not found on page',
          changeTypes: ['removed' as ChangeType],
          changeDetails: [] as ChangeDetail[],
          changeSummary: buildRemovalSummary(step),
          diagnostics: { ...baseDiagnostics, matchConfidence: best?.score ?? null },
        };
      }

      const { element, score } = best;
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
        matchMethod: 'scored' as const,
        matchConfidence: score,
      };

      // Classify changes independently
      const { changeTypes, changeDetails, changeSummary } = classifyChanges(step, element, score);

      if (changeTypes.length === 0) {
        return {
          stepId: step.stepId,
          status: 'unchanged' as const,
          changeTypes: [] as ChangeType[],
          changeDetails: [] as ChangeDetail[],
          changeSummary: null,
          diagnostics,
        };
      }

      // When classifyChanges reclassifies a suspicious match as 'removed', promote
      // the status to 'missing' so the review UI shows the step as deleted.
      if (changeTypes.includes('removed')) {
        return {
          stepId: step.stepId,
          status: 'missing' as const,
          details: changeSummary,
          changeTypes,
          changeDetails,
          changeSummary,
          diagnostics,
        };
      }

      return {
        stepId: step.stepId,
        status: 'changed' as const,
        details: changeSummary,
        changeTypes,
        changeDetails,
        changeSummary,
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
          diagnostics: result.diagnostics,
        })),
        ...manualSteps.map((step) => ({
          stepId: step.id,
          status: 'unchanged' as const,
          details: 'Manual step skipped during diff check',
          changeTypes: [] as ChangeType[],
          changeDetails: [],
          changeSummary: null,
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
        diagnostics: result.diagnostics,
      })),
      ...manualSteps.map((step) => ({
        stepId: step.id,
        status: 'unchanged' as const,
        details: 'Manual step skipped during diff check',
        changeTypes: [] as ChangeType[],
        changeDetails: [],
        changeSummary: null,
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
