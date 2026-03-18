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
const LOGIN_WALL_THRESHOLD = 0.5;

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
): DiffCheckOutput[] {
  const shadowSelectorSeparator = ' >>> ';

  const findElement = (selector: string): Element | null => {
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

  return steps.map((step) => {
    try {
      const element = findElement(step.selector);

      if (!(element instanceof HTMLElement)) {
        return {
          stepId: step.stepId,
          status: 'missing',
          details: 'Element not found',
        };
      }

      const changes: string[] = [];
      const currentText = element.innerText?.trim().slice(0, 200) ?? '';
      const originalText = step.originalText?.trim() ?? '';

      if (currentText !== originalText) {
        changes.push('Text changed');
      }

      const rect = element.getBoundingClientRect();
      const topDelta = Math.abs(rect.top - step.originalBoundingRect.top);
      const leftDelta = Math.abs(rect.left - step.originalBoundingRect.left);
      const referenceWidth = Math.max(
        rect.width,
        step.originalBoundingRect.width,
        1,
      );
      const meaningfulHorizontalShift =
        leftDelta > positionThreshold && leftDelta > referenceWidth * 0.5;

      if (topDelta > positionThreshold || meaningfulHorizontalShift) {
        changes.push('Position changed');
      }

      return {
        stepId: step.stepId,
        status: changes.length > 0 ? 'changed' : 'unchanged',
        ...(changes.length > 0 ? { details: changes.join(', ') } : {}),
      };
    } catch {
      return {
        stepId: step.stepId,
        status: 'missing',
        details: 'Selector check failed',
      };
    }
  });
}

async function checkStepsOnUrl(
  tabId: number,
  url: string,
  steps: CapturedStep[],
): Promise<{ results: DiffStepResult[]; possibleLoginWall: boolean }> {
  await chrome.tabs.update(tabId, { url });
  await waitForTabLoad(tabId);
  await delay(POST_LOAD_DELAY_MS);

  const inputs: DiffCheckInput[] = steps.map((step) => ({
    stepId: step.id,
    selector: step.selector,
    originalText: step.elementMetadata.innerText,
    originalBoundingRect: {
      top: step.elementMetadata.boundingRect.top,
      left: step.elementMetadata.boundingRect.left,
      width: step.elementMetadata.boundingRect.width,
      height: step.elementMetadata.boundingRect.height,
    },
  }));

  const injectionResults = await chrome.scripting.executeScript({
    target: { tabId },
    func: injectedDiffCheck,
    args: [inputs, POSITION_THRESHOLD_PX],
  });

  const outputs = (injectionResults[0]?.result ?? []) as DiffCheckOutput[];
  const missingCount = outputs.filter((result) => result.status === 'missing').length;
  const possibleLoginWall =
    steps.length > 1 && missingCount / steps.length > LOGIN_WALL_THRESHOLD;

  return {
    results: outputs.map((result) => ({
      stepId: result.stepId,
      status: result.status,
      details: possibleLoginWall ? 'Page may require login' : result.details,
    })),
    possibleLoginWall,
  };
}

export async function checkForChanges(
  project: SnapdocProject,
  onProgress?: (checkedUrls: number, totalUrls: number) => void,
): Promise<DiffCheckResult> {
  const urlGroups = groupStepsByUrl(project.steps);
  const totalUrls = urlGroups.size;
  let checkedUrls = 0;

  const allResults: DiffStepResult[] = [];
  const loginWarnings: string[] = [];

  const tab = await chrome.tabs.create({
    url: 'about:blank',
    active: false,
  });

  if (typeof tab.id !== 'number') {
    throw new Error('Failed to create background tab for diff check');
  }

  try {
    for (const [url, steps] of urlGroups) {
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
  };
}
