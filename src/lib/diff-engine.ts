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
const CONFIDENT_MATCH_THRESHOLD = 0.40;
/** Confidence below this even if matched is flagged as low-confidence. */
const LOW_CONFIDENCE_THRESHOLD = 0.60;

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
      summaryParts.push(
        `Element replaced (was ${step.originalTagName ?? 'unknown'}, now ${matchedTag})`,
      );
    } else if (tagChanged) {
      changeTypes.push('attribute_changed');
      changeDetails.push({
        type: 'attribute_changed',
        attribute: 'tagName',
        oldValue: step.originalTagName,
        newValue: matchedTag,
      });
    }

    // Text content changed
    if (currentText !== originalText && textSim < 0.95) {
      changeTypes.push('text_changed');
      changeDetails.push({
        type: 'text_changed',
        oldText: originalText,
        newText: currentText,
      });
      if (originalText && currentText) {
        const oldQuoted = `'${originalText.slice(0, 60)}'`;
        const newQuoted = `'${currentText.slice(0, 60)}'`;
        summaryParts.push(`Content changed from ${oldQuoted} to ${newQuoted}`);
      } else if (!originalText && currentText) {
        summaryParts.push(`Content added: '${currentText.slice(0, 60)}'`);
      } else {
        summaryParts.push('Content removed');
      }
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
      summaryParts.push('Element moved to a new position');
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

    // Parent structure changed
    if (step.originalParentContext) {
      const parent = element.parentElement;
      if (parent) {
        const parentTag = parent.tagName.toLowerCase();
        const parentRole = parent.getAttribute('role');
        const parentAria = parent.getAttribute('aria-label');
        const parentHtml = parent instanceof HTMLElement ? parent : null;
        const parentText = normalizeText(parentHtml?.innerText ?? parent.textContent).slice(0, 100);

        const parentTagChanged = parentTag !== step.originalParentContext.tagName;
        const parentRoleChanged = parentRole !== step.originalParentContext.role;
        const parentContextSim = step.originalParentContext.textSnippet
          ? jaccardSimilarity(step.originalParentContext.textSnippet, parentText)
          : 1;

        if ((parentTagChanged || parentRoleChanged) && parentContextSim < 0.5) {
          changeTypes.push('structure_changed');
          changeDetails.push({
            type: 'structure_changed',
            description: `Parent context changed from ${step.originalParentContext.tagName} to ${parentTag}`,
          });
          summaryParts.push('Surrounding structure changed');
        }
      }
    }

    const changeSummary =
      summaryParts.length > 0 ? summaryParts.join('; ') : 'Element updated';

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
        const originalLabel = normalizeText(step.originalText) || step.originalAriaLabel || step.originalTagName || 'element';
        return {
          stepId: step.stepId,
          status: 'missing' as const,
          details: 'Original target not found on page',
          changeTypes: ['removed' as ChangeType],
          changeDetails: [] as ChangeDetail[],
          changeSummary: `The element '${originalLabel.slice(0, 60)}' was removed or could not be found`,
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

      // Build a legacy details string for backwards compatibility
      const legacyDetails = changeSummary;

      return {
        stepId: step.stepId,
        status: 'changed' as const,
        details: legacyDetails,
        changeTypes,
        changeDetails,
        changeSummary,
        diagnostics,
      };
    } catch {
      const originalLabel = normalizeText(step.originalText) || step.originalTagName || 'element';
      return {
        stepId: step.stepId,
        status: 'missing' as const,
        details: 'Selector check failed',
        changeTypes: ['removed' as ChangeType],
        changeDetails: [] as ChangeDetail[],
        changeSummary: `The element '${originalLabel.slice(0, 60)}' could not be checked`,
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
      originalParentContext: step.elementMetadata.parentContext,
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

export async function checkForChanges(
  project: SnapdocProject,
  onProgress?: (checkedUrls: number, totalUrls: number) => void,
  options?: {
    allowedOrigins?: Set<string>;
  },
): Promise<DiffCheckResult> {
  const urlGroups = groupStepsByUrl(project.steps);
  const totalUrls = urlGroups.size;
  let checkedUrls = 0;

  const allResults: DiffStepResult[] = [];
  const loginWarnings: string[] = [];
  const permissionWarnings: string[] = [];

  const tab = await chrome.tabs.create({
    url: 'about:blank',
    active: false,
  });

  if (typeof tab.id !== 'number') {
    throw new Error('Failed to create background tab for diff check');
  }

  try {
    for (const [url, steps] of urlGroups) {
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

      const { results, possibleLoginWall } = await checkStepsOnUrl(tab.id, url, steps);

      allResults.push(...results);

      if (possibleLoginWall) {
        loginWarnings.push(url);
      }

      checkedUrls += 1;
      onProgress?.(checkedUrls, totalUrls);
    }
  } finally {
    await chrome.tabs.remove(tab.id).catch(() => undefined);
  }

  return {
    projectId: project.id,
    checkedAt: Date.now(),
    results: allResults,
    loginWarnings,
    permissionWarnings,
  };
}
