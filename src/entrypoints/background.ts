import {
  appendStepToSession,
  createCaptureSession,
  createProjectFromSession,
  transitionCaptureSession,
} from "../lib/capture-orchestrator";
import {
  clearActiveSession,
  DEFAULT_CAPTURE_SESSION,
  getActiveSession,
  getProject,
  saveActiveSession,
  saveProject,
  type CaptureSession,
} from "../lib/storage";
import { getUnsupportedPageReason, isCapturableUrl } from "../lib/page-support";
import { generateCaptions, generateFallbackCaptions } from "../lib/ai-caption";
import { openEditorTab } from "../lib/editor-url";
import { resolvePreviewTargetInDocument } from "../lib/diff-preview-resolver";
import { hasOriginPermission } from "../lib/site-permissions";
import type { MessageOfType, SnapdocMessage } from "../types/messages";
import type {
  DiffAfterPreviewFailureReason,
  DiffCapturePreview,
  DiffCaptureRequestStep,
} from "../types/diff";
import type { OffscreenMessage } from "../types/offscreen-messages";
import type { BoundingRect, CapturedStep } from "../types/step";

const ANNOTATION_TIMEOUT_MS = 3000;
const ANNOTATION_REMOVE_TIMEOUT_MS = 1000;
const ANNOTATION_PAINT_DELAY_MS = 50;
const CROP_PADDING = 180;
const RECORDING_STATE_STORAGE_KEY = "snapdoc:isRecording";
const RECORDING_BADGE_TEXT = "REC";
const RECORDING_BADGE_BACKGROUND_COLOR = "#FF0000";
const RECORDING_BADGE_TEXT_COLOR = "#FFFFFF";
const DEFAULT_ACTION_TITLE = "Snapdoc";
const ACTIVE_CAPTURE_ACTION_TITLE = "Snapdoc is capturing your workflow";
const DEFAULT_ACTION_ICON_PATH = {
  "16": "icons/icon-16.png",
  "32": "icons/icon-32.png",
} as const;
const RECORDING_ACTION_ICON_PATH = {
  "16": "icons/icon-rec-16.png",
  "32": "icons/icon-rec-32.png",
} as const;

let isRecording = false;

/**
 * Promise queue that serializes step processing. Each processStep call
 * chains onto the previous one so steps are processed (and persisted) in
 * the exact order they were received — preventing out-of-order persistence
 * and read-modify-write race conditions on session.steps.
 */
let stepProcessingQueue: Promise<void> = Promise.resolve();

type ActionApiWithBadgeTextColor = typeof chrome.action & {
  setBadgeTextColor?: (details: { color: string }) => Promise<void>;
};

function isCapturableTab(
  tab: chrome.tabs.Tab | undefined
): tab is chrome.tabs.Tab & { id: number; windowId: number } {
  if (!tab || typeof tab.id !== "number" || typeof tab.windowId !== "number") {
    return false;
  }

  return isCapturableUrl(tab.url);
}

async function ensureCaptureScriptInjected(tabId: number): Promise<void> {
  await chrome.scripting.executeScript({
    target: { tabId },
    files: ["page-script.js"],
  });
}

function isSnapdocMessage(value: unknown): value is SnapdocMessage {
  return (
    typeof value === "object" &&
    value !== null &&
    "type" in value &&
    typeof value.type === "string"
  );
}

function isOffscreenMessage(value: unknown): value is OffscreenMessage {
  return (
    typeof value === "object" &&
    value !== null &&
    "type" in value &&
    typeof value.type === "string" &&
    (value.type === "CROP_COMPLETE" ||
      value.type === "CROP_ERROR" ||
      value.type === "CROP_IMAGE")
  );
}

function delay(timeoutMs: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, timeoutMs);
  });
}

function getErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message) {
    return error.message;
  }

  if (
    typeof error === "object" &&
    error !== null &&
    "message" in error &&
    typeof (error as { message?: unknown }).message === "string"
  ) {
    return (error as { message: string }).message;
  }

  if (typeof error === "string" && error) {
    return error;
  }

  try {
    return JSON.stringify(error);
  } catch {
    return fallback;
  }
}

function isMissingReceiverError(error: unknown): boolean {
  return (
    error instanceof Error &&
    error.message.includes(
      "Could not establish connection. Receiving end does not exist."
    )
  );
}

async function notifyRuntime(message: SnapdocMessage): Promise<void> {
  try {
    await browser.runtime.sendMessage(message);
  } catch (error) {
    if (!isMissingReceiverError(error)) {
      console.debug("[Snapdoc] Runtime broadcast skipped", error);
    }
  }
}

async function notifyCaptureStatus(
  status: MessageOfType<"CAPTURE_STATUS">["payload"]["status"],
  errorMessage?: string,
  projectId?: string
): Promise<void> {
  const session = await getActiveSession();

  await notifyRuntime({
    type: "CAPTURE_STATUS",
    payload: {
      status,
      stepCount: session.steps.length,
      ...(errorMessage ? { errorMessage } : {}),
      ...(projectId ? { projectId } : {}),
    },
  });
}

async function ensureOriginPermission(
  tab: chrome.tabs.Tab & { id: number; windowId: number }
): Promise<void> {
  const origin = new URL(tab.url ?? "").origin;

  if (!(await hasOriginPermission(origin))) {
    throw new Error(
      `Snapdoc needs access to ${
        new URL(origin).hostname
      } before it can capture this site.`
    );
  }
}

function isRecordingSessionActive(session: CaptureSession): boolean {
  return session.status === "capturing" || session.status === "processing";
}

async function setRecordingBadge(): Promise<void> {
  await chrome.action.setTitle({
    title: ACTIVE_CAPTURE_ACTION_TITLE,
  });
  await chrome.action.setBadgeText({
    text: RECORDING_BADGE_TEXT,
  });
  await chrome.action.setBadgeBackgroundColor({
    color: RECORDING_BADGE_BACKGROUND_COLOR,
  });
  const actionApi = chrome.action as ActionApiWithBadgeTextColor;
  if (typeof actionApi.setBadgeTextColor === "function") {
    await actionApi.setBadgeTextColor({
      color: RECORDING_BADGE_TEXT_COLOR,
    });
  }
  await chrome.action.setIcon({
    path: RECORDING_ACTION_ICON_PATH,
  });
}

async function clearRecordingBadge(): Promise<void> {
  await chrome.action.setTitle({
    title: DEFAULT_ACTION_TITLE,
  });
  await chrome.action.setBadgeText({
    text: "",
  });
  await chrome.action.setIcon({
    path: DEFAULT_ACTION_ICON_PATH,
  });
}

async function persistRecordingState(recording: boolean): Promise<void> {
  isRecording = recording;
  await chrome.storage.local.set({
    [RECORDING_STATE_STORAGE_KEY]: recording,
  });
}

async function setRecordingState(recording: boolean): Promise<void> {
  try {
    await persistRecordingState(recording);

    if (recording) {
      await setRecordingBadge();
      await logActionPinState();
    } else {
      await clearRecordingBadge();
    }
  } catch (error) {
    console.error("[Snapdoc] setRecordingState failed", error);
  }
}

async function restoreRecordingState(): Promise<void> {
  try {
    const [{ [RECORDING_STATE_STORAGE_KEY]: storedRecordingState }, session] =
      await Promise.all([
        chrome.storage.local.get(RECORDING_STATE_STORAGE_KEY),
        getActiveSession(),
      ]);
    const shouldShowRecordingBadge =
      storedRecordingState === true || isRecordingSessionActive(session);

    await persistRecordingState(shouldShowRecordingBadge);

    if (shouldShowRecordingBadge) {
      await setRecordingBadge();
    } else {
      await clearRecordingBadge();
    }
  } catch (error) {
    console.error("[Snapdoc] restoreRecordingState failed", error);
  }
}

async function logActionPinState(): Promise<void> {
  try {
    const userSettings = await chrome.action.getUserSettings();

    if (userSettings.isOnToolbar) {
      return;
    }

    console.warn(
      "[Snapdoc] Action is not pinned. Chrome will show the badge in the Extensions menu until Snapdoc is pinned to the toolbar."
    );
  } catch (error) {
    console.warn("[Snapdoc] Unable to read action pin state", error);
  }
}

export default defineBackground(() => {
  void chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });

  async function ensureOffscreenDocument(): Promise<void> {
    if (await chrome.offscreen.hasDocument()) {
      return;
    }

    await chrome.offscreen.createDocument({
      url: "offscreen.html",
      reasons: [chrome.offscreen.Reason.BLOBS],
      justification: "Crop screenshot images using Canvas API",
    });
  }

  async function resolveCaptureTab(): Promise<
    | {
        tab: chrome.tabs.Tab & { id: number; windowId: number };
        error?: undefined;
      }
    | {
        tab?: undefined;
        error: string;
      }
  > {
    const [activeTab] = await chrome.tabs.query({
      active: true,
      currentWindow: true,
    });

    if (!activeTab) {
      return {
        error: "Open a webpage to start capture.",
      };
    }

    const unsupportedReason = getUnsupportedPageReason(activeTab.url);
    if (unsupportedReason) {
      return {
        error: unsupportedReason,
      };
    }

    if (!isCapturableTab(activeTab)) {
      return {
        error: "Open a normal website tab to start capture.",
      };
    }

    return {
      tab: activeTab,
    };
  }

  async function sendToTab(
    tabId: number,
    message: SnapdocMessage
  ): Promise<boolean> {
    try {
      await chrome.tabs.sendMessage(tabId, message);
      return true;
    } catch (error) {
      console.warn("[Snapdoc] Failed to send message to tab", {
        tabId,
        messageType: message.type,
        error,
      });
      return false;
    }
  }

  async function resumeCaptureInTab(tabId: number): Promise<void> {
    const session = await getActiveSession();
    if (session.activeTabId !== tabId || session.status !== "capturing") {
      return;
    }

    await ensureCaptureScriptInjected(tabId);
    await sendToTab(tabId, {
      type: "START_CAPTURE",
    });
  }

  function waitForMessage<TType extends SnapdocMessage["type"]>(
    type: TType,
    stepId: string,
    timeoutMs: number = ANNOTATION_TIMEOUT_MS
  ): Promise<MessageOfType<TType> | null> {
    return new Promise((resolve) => {
      const timeoutId = setTimeout(() => {
        chrome.runtime.onMessage.removeListener(listener);
        resolve(null);
      }, timeoutMs);

      const listener = (message: unknown): void => {
        if (!isSnapdocMessage(message) || message.type !== type) {
          return;
        }

        if (
          !("payload" in message) ||
          typeof message.payload !== "object" ||
          message.payload === null ||
          !("stepId" in message.payload) ||
          message.payload.stepId !== stepId
        ) {
          return;
        }

        clearTimeout(timeoutId);
        chrome.runtime.onMessage.removeListener(listener);
        resolve(message as MessageOfType<TType>);
      };

      chrome.runtime.onMessage.addListener(listener);
    });
  }

  async function cropViaOffscreen(
    stepId: string,
    screenshotDataUrl: string,
    boundingRect: BoundingRect,
    devicePixelRatio: number
  ): Promise<string | null> {
    await ensureOffscreenDocument();

    const response = await chrome.runtime.sendMessage({
      type: "CROP_IMAGE",
      payload: {
        stepId,
        screenshotDataUrl,
        boundingRect,
        devicePixelRatio,
        padding: CROP_PADDING,
      },
    });

    if (!isOffscreenMessage(response)) {
      console.warn("[Snapdoc] Offscreen crop returned an invalid response");
      return null;
    }

    if (response.type === "CROP_ERROR") {
      console.warn("[Snapdoc] Offscreen crop failed", response.payload);
      return null;
    }

    if (response.type === "CROP_COMPLETE") {
      return response.payload.croppedDataUrl;
    }

    return null;
  }

  async function persistStep(step: CapturedStep): Promise<void> {
    const session = await getActiveSession();
    const nextSession = appendStepToSession(session, step);

    await saveActiveSession(nextSession);
    await notifyRuntime({
      type: "SCREENSHOT_READY",
      payload: {
        stepId: step.id,
        screenshotDataUrl: step.screenshotDataUrl ?? "",
        croppedScreenshotDataUrl: step.croppedScreenshotDataUrl,
      },
    });
  }

  async function generateAndApplyCaptions(projectId: string): Promise<void> {
    const project = await getProject(projectId);
    if (!project || project.steps.length === 0) {
      return;
    }

    await notifyRuntime({
      type: "CAPTION_PROGRESS",
      payload: { projectId, status: "generating" },
    });

    try {
      const result = await generateCaptions(project.steps);

      const updatedSteps = project.steps.map((step, index) => ({
        ...step,
        caption: result.captions[index] ?? step.caption,
      }));

      await saveProject({
        ...project,
        status: "editing",
        steps: updatedSteps,
        updatedAt: Date.now(),
      });

      await notifyRuntime({
        type: "CAPTION_PROGRESS",
        payload: {
          projectId,
          status: "complete",
          source: result.source,
          ...(result.error ? { error: result.error } : {}),
        },
      });

      console.debug("[Snapdoc] Captions generated", {
        projectId,
        source: result.source,
        count: result.captions.length,
      });
    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : "Caption generation failed";

      await notifyRuntime({
        type: "CAPTION_PROGRESS",
        payload: { projectId, status: "error", error: errorMessage },
      });

      console.error("[Snapdoc] Caption generation failed", {
        projectId,
        error,
      });
    }
  }

  async function processStep(
    tabId: number,
    step: CapturedStep,
    devicePixelRatio: number
  ): Promise<void> {
    const currentSession = await getActiveSession();
    if (
      currentSession.status !== "capturing" &&
      currentSession.status !== "processing"
    ) {
      console.debug(
        "[Snapdoc] Ignoring step because capture session is not active"
      );
      return;
    }

    if (currentSession.activeTabId !== tabId) {
      console.debug("[Snapdoc] Ignoring step from non-active capture tab", {
        tabId,
        activeTabId: currentSession.activeTabId,
      });
      return;
    }

    await saveActiveSession(
      transitionCaptureSession(currentSession, "processing")
    );
    await notifyCaptureStatus("processing");

    let annotationApplied = false;
    let screenshotDataUrl: string | null = null;

    try {
      const annotationAppliedPromise = waitForMessage(
        "ANNOTATION_APPLIED",
        step.id
      );

      await sendToTab(tabId, {
        type: "INJECT_ANNOTATION",
        payload: {
          stepId: step.id,
          selector: step.selector,
        },
      });

      annotationApplied = (await annotationAppliedPromise) !== null;

      if (!annotationApplied) {
        console.warn("[Snapdoc] Annotation apply timed out", {
          stepId: step.id,
          selector: step.selector,
        });
      }

      await delay(ANNOTATION_PAINT_DELAY_MS);

      const tab = await chrome.tabs.get(tabId);
      screenshotDataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, {
        format: "jpeg",
        quality: 85,
      });
    } catch (error) {
      const message = getErrorMessage(error, "Failed to capture screenshot");

      console.error("[Snapdoc] Step processing failed", {
        stepId: step.id,
        error,
        message,
      });

      const session = await getActiveSession();
      await saveActiveSession(transitionCaptureSession(session, "error"));
      await setRecordingState(false);
      await notifyCaptureStatus("error", message);
      return;
    } finally {
      const annotationRemovedPromise = waitForMessage(
        "ANNOTATION_REMOVED",
        step.id,
        ANNOTATION_REMOVE_TIMEOUT_MS
      );

      await sendToTab(tabId, {
        type: "REMOVE_ANNOTATION",
        payload: {
          stepId: step.id,
        },
      });

      await annotationRemovedPromise;
    }

    try {
      const croppedScreenshotDataUrl = screenshotDataUrl
        ? await cropViaOffscreen(
            step.id,
            screenshotDataUrl,
            step.elementMetadata.boundingRect,
            devicePixelRatio
          )
        : null;

      const completedStep: CapturedStep = {
        ...step,
        annotationApplied,
        screenshotDataUrl,
        croppedScreenshotDataUrl,
      };

      await persistStep(completedStep);

      const session = await getActiveSession();
      if (session.status === "processing") {
        await saveActiveSession(transitionCaptureSession(session, "capturing"));
        await notifyCaptureStatus("capturing");
      }
    } catch (error) {
      const message = getErrorMessage(
        error,
        "Failed to finalize captured step"
      );

      console.error("[Snapdoc] Failed to finalize captured step", {
        stepId: step.id,
        error,
      });

      const session = await getActiveSession();
      await saveActiveSession(transitionCaptureSession(session, "error"));
      await setRecordingState(false);
      await notifyCaptureStatus("error", message);
    }
  }

  const DIFF_CAPTURE_PAGE_LOAD_TIMEOUT_MS = 15_000;
  const DIFF_CAPTURE_POST_LOAD_DELAY_MS = 800;
  const DIFF_CAPTURE_SETTLE_DELAY_MS = 180;
  const DIFF_CAPTURE_RETRY_DELAYS_MS = [300, 700] as const;

  function buildUnavailablePreview(
    stepId: string,
    reason: DiffAfterPreviewFailureReason,
  ): DiffCapturePreview {
    return {
      stepId,
      status: 'unavailable',
      screenshotDataUrl: null,
      croppedScreenshotDataUrl: null,
      afterPreviewFailureReason: reason,
      resolvedCapture: null,
    };
  }

  function normalizeDiffCaptureUrl(url: string): string {
    try {
      const parsed = new URL(url);
      parsed.hash = '';
      parsed.search = '';
      return parsed.toString().replace(/\/$/, '');
    } catch {
      return url;
    }
  }

  function groupDiffCaptureStepsByUrl(
    steps: DiffCaptureRequestStep[],
  ): Array<{ url: string; steps: DiffCaptureRequestStep[] }> {
    const groups = new Map<string, DiffCaptureRequestStep[]>();

    for (const step of steps) {
      const existing = groups.get(step.url) ?? [];
      existing.push(step);
      groups.set(step.url, existing);
    }

    return Array.from(groups.entries()).map(([url, groupedSteps]) => ({
      url,
      steps: orderDiffCaptureSteps(groupedSteps),
    }));
  }

  function orderDiffCaptureSteps(
    steps: DiffCaptureRequestStep[],
  ): DiffCaptureRequestStep[] {
    return [...steps].sort((left, right) => {
      const leftContainer = left.captureTarget?.containerSelector ?? '';
      const rightContainer = right.captureTarget?.containerSelector ?? '';

      if (leftContainer !== rightContainer) {
        return leftContainer.localeCompare(rightContainer);
      }

      const leftTop =
        left.captureTarget?.matchedBoundingRect?.pageTop
        ?? left.captureTarget?.matchedBoundingRect?.top
        ?? 0;
      const rightTop =
        right.captureTarget?.matchedBoundingRect?.pageTop
        ?? right.captureTarget?.matchedBoundingRect?.top
        ?? 0;

      if (leftTop !== rightTop) {
        return leftTop - rightTop;
      }

      const leftLeft =
        left.captureTarget?.matchedBoundingRect?.pageLeft
        ?? left.captureTarget?.matchedBoundingRect?.left
        ?? 0;
      const rightLeft =
        right.captureTarget?.matchedBoundingRect?.pageLeft
        ?? right.captureTarget?.matchedBoundingRect?.left
        ?? 0;

      return leftLeft - rightLeft;
    });
  }

  function orderDiffCaptureGroups(
    groups: Array<{ url: string; steps: DiffCaptureRequestStep[] }>,
    currentUrl: string | null,
  ): Array<{ url: string; steps: DiffCaptureRequestStep[] }> {
    if (!currentUrl) {
      return groups;
    }

    const currentUrlNormalized = normalizeDiffCaptureUrl(currentUrl);
    const currentGroup = groups.find(
      (group) => normalizeDiffCaptureUrl(group.url) === currentUrlNormalized,
    );

    if (!currentGroup) {
      return groups;
    }

    return [
      currentGroup,
      ...groups.filter((group) => group !== currentGroup),
    ];
  }

  function waitForDiffCaptureTabLoad(tabId: number): Promise<void> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        chrome.tabs.onUpdated.removeListener(listener);
        reject(new Error(`Page load timed out after ${DIFF_CAPTURE_PAGE_LOAD_TIMEOUT_MS}ms`));
      }, DIFF_CAPTURE_PAGE_LOAD_TIMEOUT_MS);

      const listener = (updatedTabId: number, changeInfo: chrome.tabs.TabChangeInfo) => {
        if (updatedTabId === tabId && changeInfo.status === 'complete') {
          clearTimeout(timer);
          chrome.tabs.onUpdated.removeListener(listener);
          resolve();
        }
      };

      chrome.tabs.onUpdated.addListener(listener);
    });
  }

  async function notifyDiffCaptureProgress(
    projectId: string,
    phase: MessageOfType<'DIFF_CAPTURE_PROGRESS'>['payload']['phase'],
    completedSteps: number,
    totalSteps: number,
    currentUrl: string | null,
    error?: string,
  ): Promise<void> {
    await notifyRuntime({
      type: 'DIFF_CAPTURE_PROGRESS',
      payload: {
        projectId,
        phase,
        completedSteps,
        totalSteps,
        currentUrl,
        ...(error ? { error } : {}),
      },
    });
  }

  async function captureTabViewportState(
    tabId: number,
  ): Promise<{ url: string; scrollX: number; scrollY: number }> {
    const tab = await chrome.tabs.get(tabId);
    const result = await chrome.scripting.executeScript({
      target: { tabId },
      func: () => ({
        url: location.href,
        scrollX: window.scrollX,
        scrollY: window.scrollY,
      }),
    });

    const payload = result[0]?.result;

    return {
      url: typeof payload?.url === 'string' ? payload.url : tab.url ?? '',
      scrollX: typeof payload?.scrollX === 'number' ? payload.scrollX : 0,
      scrollY: typeof payload?.scrollY === 'number' ? payload.scrollY : 0,
    };
  }

  async function restoreTabViewportState(
    tabId: number,
    state: { url: string; scrollX: number; scrollY: number },
  ): Promise<void> {
    const currentTab = await chrome.tabs.get(tabId).catch(() => undefined);
    if (!currentTab) {
      return;
    }

    if (normalizeDiffCaptureUrl(currentTab.url ?? '') !== normalizeDiffCaptureUrl(state.url)) {
      await chrome.tabs.update(tabId, { url: state.url });
      await waitForDiffCaptureTabLoad(tabId);
      await delay(DIFF_CAPTURE_POST_LOAD_DELAY_MS);
    }

    await chrome.scripting.executeScript({
      target: { tabId },
      func: (scrollX: number, scrollY: number) => {
        window.scrollTo({ left: scrollX, top: scrollY, behavior: 'instant' });
      },
      args: [state.scrollX, state.scrollY],
    }).catch(() => undefined);
  }

  async function activateDiffCaptureTab(
    tabId: number,
  ): Promise<chrome.tabs.Tab & { id: number; windowId: number }> {
    const tab = await chrome.tabs.update(tabId, { active: true });
    if (!isCapturableTab(tab)) {
      throw new Error('Open one of the guide pages before capturing after screenshots.');
    }

    await delay(DIFF_CAPTURE_SETTLE_DELAY_MS);
    return tab;
  }

  async function resolvePreviewTargetInTab(
    tabId: number,
    step: DiffCaptureRequestStep,
  ): Promise<Awaited<ReturnType<typeof resolvePreviewTargetInDocument>>> {
    const scriptResult = await chrome.scripting.executeScript({
      target: { tabId },
      func: resolvePreviewTargetInDocument,
      args: [step],
    });

    return scriptResult[0]?.result ?? {
      status: 'unavailable',
      rect: null,
      viewport: null,
      selector: null,
      text: null,
      value: null,
      strategy: null,
      afterPreviewFailureReason: 'capture_failed',
    };
  }

  function buildCaptureCropRect(
    rect: BoundingRect,
    viewport: { width: number; height: number },
  ): BoundingRect {
    const left = Math.max(0, rect.left - CROP_PADDING);
    const top = Math.max(0, rect.top - CROP_PADDING);
    const right = Math.min(viewport.width, rect.right + CROP_PADDING);
    const bottom = Math.min(viewport.height, rect.bottom + CROP_PADDING);
    const width = Math.max(1, right - left);
    const height = Math.max(1, bottom - top);

    return {
      top,
      left,
      width,
      height,
      right: left + width,
      bottom: top + height,
      pageTop: typeof rect.pageTop === 'number' ? Math.max(0, rect.pageTop - CROP_PADDING) : undefined,
      pageLeft: typeof rect.pageLeft === 'number' ? Math.max(0, rect.pageLeft - CROP_PADDING) : undefined,
      pageRight:
        typeof rect.pageLeft === 'number'
          ? Math.max(0, rect.pageLeft - CROP_PADDING) + width
          : undefined,
      pageBottom:
        typeof rect.pageTop === 'number'
          ? Math.max(0, rect.pageTop - CROP_PADDING) + height
          : undefined,
    };
  }

  async function capturePreviewScreenshotFromTab(
    tabId: number,
    step: DiffCaptureRequestStep,
  ): Promise<DiffCapturePreview> {
    const shouldRetryReason = (reason: DiffAfterPreviewFailureReason | null | undefined): boolean =>
      reason === 'capture_failed'
      || reason === 'selector_miss'
      || reason === 'slot_not_found';

    let lastFailure: DiffCapturePreview = buildUnavailablePreview(step.stepId, 'capture_failed');

    for (let attemptIndex = 0; attemptIndex <= DIFF_CAPTURE_RETRY_DELAYS_MS.length; attemptIndex += 1) {
      try {
        const target = await resolvePreviewTargetInTab(tabId, step);
        if (target.status !== 'available' || !target.rect || !target.viewport) {
          lastFailure = {
            stepId: step.stepId,
            status: 'unavailable',
            screenshotDataUrl: null,
            croppedScreenshotDataUrl: null,
            afterPreviewFailureReason: target.afterPreviewFailureReason ?? 'selector_miss',
            resolvedCapture: null,
          };
        } else {
          await delay(DIFF_CAPTURE_SETTLE_DELAY_MS);
          const loadedTab = await chrome.tabs.get(tabId);
          const screenshotDataUrl = await chrome.tabs.captureVisibleTab(
            loadedTab.windowId,
            { format: 'jpeg', quality: 85 },
          );

          const croppedScreenshotDataUrl = await cropViaOffscreen(
            step.stepId,
            screenshotDataUrl,
            target.rect,
            target.viewport.devicePixelRatio,
          );
          const cropRect = buildCaptureCropRect(target.rect, target.viewport);

          return {
            stepId: step.stepId,
            status: 'available',
            screenshotDataUrl,
            croppedScreenshotDataUrl,
            afterPreviewFailureReason: null,
            resolvedCapture: {
              strategy: target.strategy,
              selector: target.selector,
              targetRect: target.rect,
              cropRect,
              text: target.text,
              value: target.value,
              viewport: target.viewport,
            },
          };
        }
      } catch {
        lastFailure = buildUnavailablePreview(step.stepId, 'capture_failed');
      }

      if (
        attemptIndex >= DIFF_CAPTURE_RETRY_DELAYS_MS.length
        || !shouldRetryReason(lastFailure.afterPreviewFailureReason)
      ) {
        return lastFailure;
      }

      await delay(DIFF_CAPTURE_RETRY_DELAYS_MS[attemptIndex]);
    }

    return lastFailure;
  }

  async function captureDiffReviewPreviews(
    projectId: string,
    steps: DiffCaptureRequestStep[],
    captureTabId?: number,
  ): Promise<Record<string, DiffCapturePreview>> {
    if (steps.length === 0) {
      return {};
    }

    const [initialActiveTab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const resolvedCaptureTabId =
      typeof captureTabId === 'number'
        ? captureTabId
        : typeof initialActiveTab?.id === 'number'
          ? initialActiveTab.id
          : null;

    if (resolvedCaptureTabId === null) {
      return Object.fromEntries(
        steps.map((step) => [step.stepId, buildUnavailablePreview(step.stepId, 'capture_failed')]),
      );
    }

    const captureTabState = await captureTabViewportState(resolvedCaptureTabId);
    const orderedGroups = orderDiffCaptureGroups(
      groupDiffCaptureStepsByUrl(steps),
      captureTabState.url,
    );
    const totalSteps = steps.length;
    let completedSteps = 0;
    const previews = new Map<string, DiffCapturePreview>();

    try {
      await activateDiffCaptureTab(resolvedCaptureTabId);
      await notifyDiffCaptureProgress(
        projectId,
        'capturing',
        completedSteps,
        totalSteps,
        captureTabState.url,
      );

      for (const group of orderedGroups) {
        const currentTab = await chrome.tabs.get(resolvedCaptureTabId).catch(() => undefined);
        if (normalizeDiffCaptureUrl(currentTab?.url ?? '') !== normalizeDiffCaptureUrl(group.url)) {
          try {
            await chrome.tabs.update(resolvedCaptureTabId, { url: group.url });
            await waitForDiffCaptureTabLoad(resolvedCaptureTabId);
            await delay(DIFF_CAPTURE_POST_LOAD_DELAY_MS);
          } catch {
            for (const step of group.steps) {
              previews.set(step.stepId, buildUnavailablePreview(step.stepId, 'navigation_failed'));
              completedSteps += 1;
            }
            await notifyDiffCaptureProgress(
              projectId,
              'capturing',
              completedSteps,
              totalSteps,
              group.url,
            );
            continue;
          }
        }

        for (const step of group.steps) {
          await notifyDiffCaptureProgress(
            projectId,
            'capturing',
            completedSteps,
            totalSteps,
            group.url,
          );

          const preview = await capturePreviewScreenshotFromTab(resolvedCaptureTabId, step);
          previews.set(step.stepId, preview);

          completedSteps += 1;
          await delay(DIFF_CAPTURE_SETTLE_DELAY_MS);

          await notifyDiffCaptureProgress(
            projectId,
            'capturing',
            completedSteps,
            totalSteps,
            group.url,
          );
        }
      }
    } finally {
      await notifyDiffCaptureProgress(
        projectId,
        'restoring',
        completedSteps,
        totalSteps,
        captureTabState.url,
      );

      await restoreTabViewportState(resolvedCaptureTabId, captureTabState).catch(() => undefined);

      if (
        initialActiveTab
        && typeof initialActiveTab.id === 'number'
        && initialActiveTab.id !== resolvedCaptureTabId
      ) {
        await chrome.tabs.update(initialActiveTab.id, { active: true }).catch(() => undefined);
      }
    }

    return Object.fromEntries(previews.entries());
  }

  async function handleStartCapture(): Promise<void> {
    try {
      const resolvedCaptureTab = await resolveCaptureTab();

      if (!resolvedCaptureTab.tab) {
        throw new Error(resolvedCaptureTab.error);
      }

      const activeTab = resolvedCaptureTab.tab;
      await ensureOriginPermission(activeTab);

      stepProcessingQueue = Promise.resolve();
      await saveActiveSession(createCaptureSession(activeTab.id));
      await setRecordingState(true);
      await ensureCaptureScriptInjected(activeTab.id);

      const started = await sendToTab(activeTab.id, {
        type: "START_CAPTURE",
      });

      if (!started) {
        throw new Error("Failed to initialize capture in the active tab");
      }

      await notifyCaptureStatus("capturing");
    } catch (error) {
      const message = getErrorMessage(error, "Failed to start capture");

      console.error("[Snapdoc] Failed to start capture", error);
      await clearActiveSession();
      await setRecordingState(false);
      await notifyCaptureStatus("error", message);
    }
  }

  async function handleStartRecapture(
    projectId: string,
    stepId: string,
    tabId: number
  ): Promise<void> {
    try {
      const tab = await chrome.tabs.get(tabId);
      if (!isCapturableTab(tab)) {
        throw new Error("Open the target website before starting re-capture.");
      }

      await ensureOriginPermission(tab);

      await saveActiveSession({
        ...DEFAULT_CAPTURE_SESSION,
        status: "capturing",
        activeTabId: tabId,
        startedAt: Date.now(),
        recaptureMode: true,
        recaptureProjectId: projectId,
        recaptureStepId: stepId,
      });
      await setRecordingState(true);
      await ensureCaptureScriptInjected(tabId);

      const started = await sendToTab(tabId, {
        type: "START_CAPTURE",
      });

      if (!started) {
        throw new Error("Failed to start re-capture in the active tab");
      }

      await notifyCaptureStatus("capturing");
    } catch (error) {
      const message = getErrorMessage(error, "Failed to start re-capture");

      console.error("[Snapdoc] Failed to start re-capture", error);
      await clearActiveSession();
      await setRecordingState(false);
      await notifyRuntime({
        type: "RECAPTURE_COMPLETE",
        payload: {
          projectId,
          stepId,
          success: false,
          error: message,
        },
      });
    }
  }

  async function handleRecaptureComplete(
    session: CaptureSession
  ): Promise<void> {
    const { recaptureProjectId, recaptureStepId, activeTabId } = session;

    if (!recaptureProjectId || !recaptureStepId) {
      return;
    }

    try {
      const newStep = session.steps[session.steps.length - 1];
      if (!newStep) {
        throw new Error("No captured step found in session");
      }

      const project = await getProject(recaptureProjectId);
      if (!project) {
        throw new Error("Project not found");
      }

      const targetIndex = project.steps.findIndex(
        (step) => step.id === recaptureStepId
      );
      if (targetIndex === -1) {
        throw new Error("Target step not found in project");
      }

      const originalStep = project.steps[targetIndex];
      const [fallbackCaption] = generateFallbackCaptions([
        {
          ...newStep,
          index: originalStep.index,
        },
      ]);

      const replacedStep: CapturedStep = {
        ...newStep,
        id: recaptureStepId,
        index: originalStep.index,
        caption: fallbackCaption,
        userEditedCaption: null,
        userEditedStepType: null,
        userEditedTargetElement: null,
        userNotes: null,
      };

      const updatedSteps = [...project.steps];
      updatedSteps[targetIndex] = replacedStep;

      await saveProject({
        ...project,
        status: "editing",
        steps: updatedSteps,
        updatedAt: Date.now(),
      });

      if (activeTabId !== null) {
        await sendToTab(activeTabId, {
          type: "STOP_CAPTURE",
        });
      }

      await clearActiveSession();
      await setRecordingState(false);
      await notifyCaptureStatus("idle");
      await notifyRuntime({
        type: "RECAPTURE_COMPLETE",
        payload: {
          projectId: recaptureProjectId,
          stepId: recaptureStepId,
          success: true,
        },
      });
    } catch (error) {
      const message = getErrorMessage(error, "Re-capture failed");

      console.error("[Snapdoc] Re-capture completion failed", error);

      if (activeTabId !== null) {
        await sendToTab(activeTabId, {
          type: "STOP_CAPTURE",
        });
      }

      await clearActiveSession();
      await setRecordingState(false);
      await notifyCaptureStatus("idle");
      await notifyRuntime({
        type: "RECAPTURE_COMPLETE",
        payload: {
          projectId: recaptureProjectId,
          stepId: recaptureStepId,
          success: false,
          error: message,
        },
      });
    }
  }

  async function handleStopRecapture(): Promise<void> {
    const session = await getActiveSession();

    if (session.activeTabId !== null) {
      await sendToTab(session.activeTabId, {
        type: "STOP_CAPTURE",
      });
    }

    await clearActiveSession();
    await setRecordingState(false);
    await notifyCaptureStatus("idle");
  }

  async function handleStopCapture(): Promise<void> {
    const session = await getActiveSession();

    if (session.activeTabId !== null) {
      await sendToTab(session.activeTabId, {
        type: "STOP_CAPTURE",
      });
    }

    let projectId: string | null = null;

    if (session.steps.length > 0) {
      const project = createProjectFromSession(session);
      await saveProject(project);
      projectId = project.id;
    }

    await clearActiveSession();
    await setRecordingState(false);
    await notifyCaptureStatus("idle", undefined, projectId ?? undefined);

    if (projectId) {
      void openEditorTab(projectId);
      void generateAndApplyCaptions(projectId);
    }
  }

  chrome.runtime.onMessage.addListener((message: unknown, sender, sendResponse) => {
    if (!isSnapdocMessage(message)) {
      return false;
    }

    switch (message.type) {
      case "CLICK_CAPTURED": {
        const tabId = sender.tab?.id ?? message.payload.tabId;
        if (typeof tabId !== "number") {
          console.warn("[Snapdoc] Received click event without a valid tab ID");
          return false;
        }

        // Chain onto the queue so steps are processed sequentially.
        // This prevents out-of-order persistence and race conditions
        // when multiple clicks arrive before the previous screenshot
        // finishes.
        stepProcessingQueue = stepProcessingQueue.then(async () => {
          await processStep(
            tabId,
            message.payload.step,
            message.payload.devicePixelRatio
          );

          const session = await getActiveSession();
          if (session.recaptureMode) {
            await handleRecaptureComplete(session);
          }
        }).catch((error) => {
          console.error("[Snapdoc] Step processing queue error:", error);
        });
        return false;
      }

      case "START_CAPTURE":
        void handleStartCapture();
        return false;

      case "STOP_CAPTURE":
        void handleStopCapture();
        return false;

      case "START_RECAPTURE":
        void handleStartRecapture(
          message.payload.projectId,
          message.payload.stepId,
          message.payload.tabId
        );
        return false;

      case "STOP_RECAPTURE":
        void handleStopRecapture();
        return false;

      case "NAVIGATION_DETECTED": {
        const tabId = sender.tab?.id;
        if (typeof tabId !== "number") {
          return false;
        }

        stepProcessingQueue = stepProcessingQueue.then(async () => {
          const session = await getActiveSession();
          if (
            session.status !== "capturing" ||
            session.activeTabId !== tabId ||
            session.recaptureMode
          ) {
            return;
          }

          const { url, title, timestamp } = message.payload;
          const step: CapturedStep = {
            id: crypto.randomUUID(),
            index: session.steps.length,
            url,
            pageTitle: title,
            timestamp,
            stepType: "navigate",
            selector: "",
            elementMetadata: {
              tagName: "body",
              id: null,
              classList: [],
              ariaLabel: null,
              innerText: null,
              placeholder: null,
              dataTestId: null,
              boundingRect: {
                top: 0,
                left: 0,
                width: 0,
                height: 0,
                right: 0,
                bottom: 0,
              },
              parentContext: null,
            },
            screenshotDataUrl: null,
            croppedScreenshotDataUrl: null,
            caption: null,
            userEditedCaption: null,
            userEditedStepType: null,
            userEditedTargetElement: null,
            userNotes: null,
            captureViewport: null,
            resolvedCapture: null,
            annotationApplied: false,
          };

          await saveActiveSession(
            transitionCaptureSession(session, "processing")
          );
          await notifyCaptureStatus("processing");

          try {
            const tab = await chrome.tabs.get(tabId);
            const screenshotDataUrl = await chrome.tabs.captureVisibleTab(
              tab.windowId,
              { format: "jpeg", quality: 85 }
            );

            const completedStep: CapturedStep = {
              ...step,
              screenshotDataUrl,
            };

            await persistStep(completedStep);
          } catch (error) {
            console.warn("[Snapdoc] Navigation screenshot failed", error);
            await persistStep(step);
          } finally {
            const updatedSession = await getActiveSession();
            if (updatedSession.status === "processing") {
              await saveActiveSession(
                transitionCaptureSession(updatedSession, "capturing")
              );
              await notifyCaptureStatus("capturing");
            }
          }
        }).catch((error) => {
          console.error("[Snapdoc] Navigation step queue error:", error);
        });
        return false;
      }

      case "GENERATE_CAPTIONS":
        void generateAndApplyCaptions(message.payload.projectId);
        return false;

      case "CAPTURE_DIFF_REVIEW_PREVIEWS":
        void (async () => {
          try {
            const previews = await captureDiffReviewPreviews(
              message.payload.projectId,
              message.payload.steps,
              message.payload.captureTabId,
            );

            sendResponse({
              ok: true,
              previews,
            });
          } catch (error) {
            sendResponse({
              ok: false,
              error: getErrorMessage(error, 'After preview capture failed'),
            });
            await notifyDiffCaptureProgress(
              message.payload.projectId,
              'restoring',
              0,
              message.payload.steps.length,
              null,
              getErrorMessage(error, 'After preview capture failed'),
            );
          }
        })();
        return true;

      default:
        return false;
    }
  });

  chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
    if (changeInfo.status !== "complete" || !isCapturableTab(tab)) {
      return;
    }

    void resumeCaptureInTab(tabId);
  });

  void (async () => {
    await restoreRecordingState();
    await logActionPinState();

    const session = await getActiveSession();
    if (isRecording && session.activeTabId !== null) {
      try {
        await resumeCaptureInTab(session.activeTabId);
      } catch (error) {
        console.warn("[Snapdoc] Failed to resume capture after startup", error);
        await clearActiveSession();
        await setRecordingState(false);
      }
    }
  })();

  chrome.action.onUserSettingsChanged.addListener(() => {
    void (async () => {
      await logActionPinState();
      await restoreRecordingState();
    })();
  });

});
