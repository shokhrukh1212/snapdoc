import { checkForChanges } from './diff-engine';
import {
  getHttpOrigins,
  hasOriginPermission,
  requestOriginPermission,
} from './site-permissions';
import { getProject } from './storage';
import {
  buildAfterStep,
  buildWordDiff,
  synthesizeDiffReviewItems,
} from './diff-review';
import { getResolvedCaption } from './step-editor';
import type {
  DiffCapturePreview,
  DiffCaptureRequestStep,
  DiffReviewItem,
} from '../types/diff';

export function getDiffReviewErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : 'Failed to check for changes';

  if (/showing error page/i.test(message)) {
    return 'Could not load one of the guide pages for diff check. Make sure it is reachable and try again.';
  }

  return message;
}

function normalizeUrlForMatch(url: string): string {
  try {
    const parsed = new URL(url);
    parsed.hash = '';
    parsed.search = '';
    return parsed.toString().replace(/\/$/, '');
  } catch {
    return url;
  }
}

function buildPreviewCaptureRequests(
  items: DiffReviewItem[],
  stepIds?: string[],
): DiffCaptureRequestStep[] {
  const targetStepIds = stepIds ? new Set(stepIds) : null;

  return items
    .filter((item) =>
      item.status === 'changed'
      && item.before
      && item.after
      && (!targetStepIds || targetStepIds.has(item.stepId)),
    )
    .map((item) => ({
      stepId: item.stepId,
      url: item.captureTarget?.url ?? item.before!.url,
      selector: item.after!.selector || item.before!.selector,
      originalTagName: item.after!.elementMetadata.tagName || item.before!.elementMetadata.tagName,
      originalText: item.after!.elementMetadata.innerText ?? item.before!.elementMetadata.innerText,
      originalAriaLabel: item.after!.elementMetadata.ariaLabel ?? item.before!.elementMetadata.ariaLabel,
      originalDataTestId: item.after!.elementMetadata.dataTestId ?? item.before!.elementMetadata.dataTestId,
      originalId: item.after!.elementMetadata.id ?? item.before!.elementMetadata.id,
      primary: item.primary ?? null,
      captureStrategy: item.captureTarget?.captureStrategy ?? null,
      slotSelector: item.captureTarget?.slotSelector ?? null,
      expectedValues: item.captureTarget?.expectedValues ?? [],
      nullSentinels:
        item.captureTarget?.nullSentinels
        ?? item.before!.elementMetadata.nullSentinels
        ?? [],
      allowContainerFallback: item.captureTarget?.allowContainerFallback ?? false,
      semanticTargetType: item.semanticTargetType ?? item.before!.elementMetadata.semanticTargetType ?? null,
      semanticRole: item.after!.elementMetadata.semanticRole ?? item.before!.elementMetadata.semanticRole ?? null,
      containerIdentity: item.before!.elementMetadata.containerIdentity ?? null,
      groupContext: item.before!.elementMetadata.groupContext ?? null,
      knownValues: item.before!.elementMetadata.knownValues ?? [],
      captureTarget: item.captureTarget ?? null,
    }));
}

function mergePreviewCaptureResults(
  items: DiffReviewItem[],
  previews: Record<string, DiffCapturePreview>,
  requestedStepIds?: string[],
): DiffReviewItem[] {
  const targetStepIds = requestedStepIds ? new Set(requestedStepIds) : null;

  return items.map((item) => {
    const isTargeted =
      item.status === 'changed' && (!targetStepIds || targetStepIds.has(item.stepId));
    if (!isTargeted || !item.after) {
      return item;
    }

    const preview = previews[item.stepId];
    if (!preview) {
      return {
        ...item,
        after: {
          ...item.after,
          screenshotDataUrl: null,
          croppedScreenshotDataUrl: null,
        },
        afterPreviewStatus: 'unavailable',
        afterPreviewFailureReason: 'capture_failed',
        resolvedCapture: null,
      };
    }

    if (preview.status !== 'available') {
      return {
        ...item,
        after: {
          ...item.after,
          screenshotDataUrl: null,
          croppedScreenshotDataUrl: null,
        },
        afterPreviewStatus: 'unavailable',
        afterPreviewFailureReason: preview.afterPreviewFailureReason ?? 'capture_failed',
        resolvedCapture: null,
      };
    }

    const rebuiltAfter = item.before
      ? buildAfterStep(
          item.before,
          {
            primary: item.primary,
            afterValue: item.afterValue,
            afterPreviewStatus: 'available',
            diagnostics: item.diagnostics,
            semanticTargetType: item.semanticTargetType,
          },
          preview.resolvedCapture,
        )
      : item.after;

    rebuiltAfter.screenshotDataUrl = preview.screenshotDataUrl;
    rebuiltAfter.croppedScreenshotDataUrl = preview.croppedScreenshotDataUrl;
    const beforeCaption = item.before ? getResolvedCaption(item.before) : '';
    const afterCaption = getResolvedCaption(rebuiltAfter);

    return {
      ...item,
      after: rebuiltAfter,
      captionDiff: buildWordDiff(beforeCaption, afterCaption),
      afterPreviewStatus: 'available',
      afterPreviewFailureReason: null,
      resolvedCapture: preview.resolvedCapture,
    };
  });
}

export function markDiffReviewItemsPendingPreviewCapture(
  items: DiffReviewItem[],
  stepIds?: string[],
): DiffReviewItem[] {
  const targetStepIds = stepIds ? new Set(stepIds) : null;

  return items.map((item) => {
    const isTargeted =
      item.status === 'changed' && (!targetStepIds || targetStepIds.has(item.stepId));
    if (!isTargeted || !item.after) {
      return item;
    }

    return {
      ...item,
      after: {
        ...item.after,
        screenshotDataUrl: null,
        croppedScreenshotDataUrl: null,
      },
      afterPreviewStatus: 'pending',
      afterPreviewFailureReason: null,
      resolvedCapture: null,
    };
  });
}

async function queryPreferredProjectTab(urls: string[]): Promise<{ id: number; url: string } | null> {
  const normalizedUrls = new Set(urls.map((url) => normalizeUrlForMatch(url)));
  const origins = new Set(
    urls.map((url) => {
      try {
        return new URL(url).origin;
      } catch {
        return url;
      }
    }),
  );

  try {
    const tabs = await chrome.tabs.query({ currentWindow: true });
    const candidates = tabs.filter(
      (tab): tab is chrome.tabs.Tab & { id: number; url: string } =>
        typeof tab.id === 'number' && typeof tab.url === 'string' && /^https?:/i.test(tab.url),
    );

    const exactActive = candidates.find(
      (tab) => tab.active && normalizedUrls.has(normalizeUrlForMatch(tab.url)),
    );
    if (exactActive) {
      return { id: exactActive.id, url: exactActive.url };
    }

    const exact = candidates.find((tab) => normalizedUrls.has(normalizeUrlForMatch(tab.url)));
    if (exact) {
      return { id: exact.id, url: exact.url };
    }

    const activeOriginMatch = candidates.find((tab) => {
      try {
        return tab.active && origins.has(new URL(tab.url).origin);
      } catch {
        return false;
      }
    });
    if (activeOriginMatch) {
      return { id: activeOriginMatch.id, url: activeOriginMatch.url };
    }

    const originMatch = candidates.find((tab) => {
      try {
        return origins.has(new URL(tab.url).origin);
      } catch {
        return false;
      }
    });
    if (originMatch) {
      return { id: originMatch.id, url: originMatch.url };
    }
  } catch (error) {
    console.debug('[Snapdoc] queryPreferredProjectTab failed:', error);
  }

  return null;
}

export async function captureDiffReviewPreviews(
  projectId: string,
  items: DiffReviewItem[],
  options?: {
    stepIds?: string[];
    captureTabId?: number;
  },
): Promise<DiffReviewItem[]> {
  const requests = buildPreviewCaptureRequests(items, options?.stepIds);
  if (requests.length === 0) {
    return items;
  }

  const captureTab =
    typeof options?.captureTabId === 'number'
      ? { id: options.captureTabId }
      : await queryPreferredProjectTab(requests.map((request) => request.url));

  if (!captureTab) {
    return mergePreviewCaptureResults(items, {}, options?.stepIds);
  }

  try {
    const response = await browser.runtime.sendMessage({
      type: 'CAPTURE_DIFF_REVIEW_PREVIEWS',
      payload: {
        projectId,
        steps: requests,
        captureTabId: captureTab.id,
      },
    }) as {
      ok?: boolean;
      previews?: Record<string, DiffCapturePreview>;
    } | undefined;

    const previews = response?.ok ? response.previews ?? {} : {};
    return mergePreviewCaptureResults(items, previews, options?.stepIds);
  } catch {
    return mergePreviewCaptureResults(items, {}, options?.stepIds);
  }
}

export async function runDiffReviewCheck(
  projectId: string,
  options?: {
    onProgress?: (checked: number, total: number) => void;
    onPermissionPrompt?: (copy: string | null) => void;
  },
) {
  const project = await getProject(projectId);

  if (!project) {
    throw new Error('Project not found');
  }

  const origins = getHttpOrigins(project.steps.map((step) => step.url));
  const allowedOrigins = new Set<string>();

  for (const origin of origins) {
    if (await hasOriginPermission(origin)) {
      allowedOrigins.add(origin);
      continue;
    }

    const hostname = new URL(origin).hostname;
    options?.onPermissionPrompt?.(
      `To check for changes on this site, Snapdoc needs temporary access to ${hostname}.`,
    );

    const granted = await requestOriginPermission(origin);

    if (granted) {
      allowedOrigins.add(origin);
    }
  }

  options?.onPermissionPrompt?.(null);

  const activeTab = await queryPreferredProjectTab(project.steps.map((step) => step.url));

  const diffResult = await checkForChanges(
    project,
    options?.onProgress,
    { allowedOrigins, activeTab: activeTab ?? undefined },
  );
  const baseItems = synthesizeDiffReviewItems(project, diffResult);
  const items = await captureDiffReviewPreviews(projectId, baseItems, {
    captureTabId: activeTab?.id,
  });

  return {
    project,
    diffResult,
    items,
  };
}
