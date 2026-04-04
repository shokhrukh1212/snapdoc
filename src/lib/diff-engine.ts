import type {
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

function injectedDiffCheck(
  steps: DiffCheckInput[],
  positionThreshold: number,
  horizontalPositionThreshold: number,
): DiffCheckOutput[] {
  const shadowSelectorSeparator = ' >>> ';
  const MAX_TEXT_LENGTH = 200;
  const MAX_HTML_LENGTH = 240;

  const normalizeText = (value: string | null | undefined): string | null => {
    if (!value) {
      return null;
    }

    const normalized = value.replace(/\s+/g, ' ').trim();
    return normalized ? normalized.slice(0, MAX_TEXT_LENGTH) : null;
  };

  const toHtmlSnippet = (value: string | null | undefined): string | null => {
    const normalized = normalizeText(value);
    return normalized ? normalized.slice(0, MAX_HTML_LENGTH) : null;
  };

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
      .map((segment) => segment.trim())
      .filter(Boolean);

    if (segments.length === 0) {
      return null;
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

    return matches[0] ?? null;
  };

  const findElementWithFallback = (
    step: DiffCheckInput,
  ): { element: Element; matchMethod: 'selector' | 'testid' | 'aria' | 'text' } | null => {
    const primary = findElementBySelector(step.selector);
    if (primary) {
      return { element: primary, matchMethod: 'selector' };
    }

    if (step.originalDataTestId) {
      try {
        const byTestId = document.querySelector(
          `[data-testid="${step.originalDataTestId.replace(/"/g, '\\"')}"]`,
        );
        if (byTestId) {
          return { element: byTestId, matchMethod: 'testid' };
        }
      } catch {
        // ignore invalid selector
      }
    }

    if (step.originalAriaLabel) {
      try {
        const tag = step.originalTagName ?? '';
        const escaped = step.originalAriaLabel.replace(/"/g, '\\"');
        const byAria =
          document.querySelector(`${tag}[aria-label="${escaped}"]`) ??
          document.querySelector(`[aria-label="${escaped}"]`);
        if (byAria) {
          return { element: byAria, matchMethod: 'aria' };
        }
      } catch {
        // ignore invalid selector
      }
    }

    if (step.originalText && step.originalTagName) {
      const normalizedTarget = normalizeText(step.originalText);
      if (normalizedTarget) {
        const candidates = Array.from(
          document.querySelectorAll(step.originalTagName),
        );
        const originalPageTop =
          step.originalBoundingRect.pageTop ?? step.originalBoundingRect.top;
        let bestMatch: Element | null = null;
        let bestDistance = Infinity;

        for (const candidate of candidates) {
          const candidateText = normalizeText(
            (candidate as HTMLElement).innerText ?? candidate.textContent,
          );
          if (candidateText === normalizedTarget) {
            const rect = candidate.getBoundingClientRect();
            const pageTop = rect.top + window.scrollY;
            const distance = Math.abs(pageTop - originalPageTop);
            if (distance < bestDistance) {
              bestDistance = distance;
              bestMatch = candidate;
            }
          }
        }

        if (bestMatch) {
          return { element: bestMatch, matchMethod: 'text' };
        }
      }
    }

    return null;
  };

  return steps.map((step) => {
    const baseDiagnostics = {
      selector: step.selector,
      originalTagName: step.originalTagName,
      matchedTagName: null,
      matchedText: null,
      matchedHtmlSnippet: null,
      originalTop: step.originalBoundingRect.top,
      currentTop: null,
      originalLeft: step.originalBoundingRect.left,
      currentLeft: null,
      originalPageTop: step.originalBoundingRect.pageTop ?? null,
      currentPageTop: null,
      originalPageLeft: step.originalBoundingRect.pageLeft ?? null,
      currentPageLeft: null,
      matchMethod: null,
    };

    try {
      const found = findElementWithFallback(step);

      if (!found || !(found.element instanceof HTMLElement)) {
        console.debug('[Snapdoc] Diff check selector missing', baseDiagnostics);
        return {
          stepId: step.stepId,
          status: 'missing',
          details: 'Element no longer found',
          diagnostics: baseDiagnostics,
        };
      }

      const { element, matchMethod } = found;
      const matchedTagName = element.tagName.toLowerCase();
      const currentText = normalizeText(element.innerText ?? element.textContent) ?? '';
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
        matchMethod,
      };

      console.debug('[Snapdoc] Diff check element match', diagnostics);

      const changes: string[] = [];

      if (step.originalTagName && matchedTagName !== step.originalTagName) {
        changes.push(`Tag changed from ${step.originalTagName} to ${matchedTagName}`);
      }
      const originalText = normalizeText(step.originalText) ?? '';

      if (currentText !== originalText) {
        changes.push(
          `Text changed: ${originalText || 'empty'} -> ${currentText || 'empty'}`,
        );
      }

      const originalPageTop =
        step.originalBoundingRect.pageTop ?? step.originalBoundingRect.top;
      const topDelta = Math.abs(currentPageTop - originalPageTop);

      const originalPageLeft =
        step.originalBoundingRect.pageLeft ?? step.originalBoundingRect.left;
      const leftDelta = Math.abs(currentPageLeft - originalPageLeft);

      if (topDelta > positionThreshold || leftDelta > horizontalPositionThreshold) {
        changes.push(
          `Moved from (${Math.round(originalPageLeft)}, ${Math.round(originalPageTop)}) to (${Math.round(currentPageLeft)}, ${Math.round(currentPageTop)})`,
        );
      }

      return {
        stepId: step.stepId,
        status: changes.length > 0 ? 'changed' : 'unchanged',
        ...(changes.length > 0 ? { details: changes.join(', ') } : {}),
        diagnostics,
      };
    } catch {
      console.debug('[Snapdoc] Diff check selector failed', baseDiagnostics);
      return {
        stepId: step.stepId,
        status: 'missing',
        details: 'Selector check failed',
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
      args: [inputs, POSITION_THRESHOLD_PX, HORIZONTAL_POSITION_THRESHOLD_PX],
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
          diagnostics: result.diagnostics,
        })),
        ...manualSteps.map((step) => ({
          stepId: step.id,
          status: 'unchanged' as const,
          details: 'Manual step skipped during diff check',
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
