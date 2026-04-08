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
import { hasOriginPermission } from "../lib/site-permissions";
import type { MessageOfType, SnapdocMessage } from "../types/messages";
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

  /**
   * Capture a screenshot of a single step from a specific tab (already loaded).
   * Scrolls the element into view, captures the tab, and crops.
   */
  async function captureStepScreenshotFromTab(
    tabId: number,
    step: CapturedStep,
  ): Promise<{ screenshotDataUrl: string; croppedScreenshotDataUrl: string | null } | null> {
    try {
      const scriptResult = await chrome.scripting.executeScript({
        target: { tabId },
        func: (selector: string) => {
          try {
            const el = document.querySelector(selector) as HTMLElement | null;
            if (!el) return null;
            el.scrollIntoView({ block: 'nearest', behavior: 'instant' });
            const r = el.getBoundingClientRect();
            return {
              rect: {
                top: r.top,
                left: r.left,
                width: r.width,
                height: r.height,
                right: r.right,
                bottom: r.bottom,
                pageTop: r.top + window.scrollY,
                pageLeft: r.left + window.scrollX,
                pageRight: r.right + window.scrollX,
                pageBottom: r.bottom + window.scrollY,
              },
              devicePixelRatio: window.devicePixelRatio || 1,
            };
          } catch {
            return null;
          }
        },
        args: [step.selector],
      });

      const result = scriptResult[0]?.result;
      if (!result) return null;

      const loadedTab = await chrome.tabs.get(tabId);
      const screenshotDataUrl = await chrome.tabs.captureVisibleTab(
        loadedTab.windowId,
        { format: 'jpeg', quality: 85 },
      );

      const croppedScreenshotDataUrl = await cropViaOffscreen(
        step.id,
        screenshotDataUrl,
        result.rect,
        result.devicePixelRatio,
      );

      return { screenshotDataUrl, croppedScreenshotDataUrl };
    } catch {
      return null;
    }
  }

  async function handleRefreshDiffScreenshots(
    projectId: string,
    stepIds: string[],
    activeTabId?: number,
  ): Promise<void> {
    const PAGE_LOAD_TIMEOUT_MS = 15_000;
    const POST_LOAD_DELAY_MS = 1_000;

    function waitForTabLoadLocal(tabId: number): Promise<void> {
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          chrome.tabs.onUpdated.removeListener(listener);
          reject(new Error(`Page load timed out after ${PAGE_LOAD_TIMEOUT_MS}ms`));
        }, PAGE_LOAD_TIMEOUT_MS);
        const listener = (id: number, changeInfo: chrome.tabs.TabChangeInfo) => {
          if (id === tabId && changeInfo.status === 'complete') {
            clearTimeout(timer);
            chrome.tabs.onUpdated.removeListener(listener);
            resolve();
          }
        };
        chrome.tabs.onUpdated.addListener(listener);
      });
    }

    await notifyRuntime({
      type: 'DIFF_SCREENSHOTS_PROGRESS',
      payload: { projectId, status: 'refreshing' },
    });

    try {
      const project = await getProject(projectId);
      if (!project) {
        await notifyRuntime({
          type: 'DIFF_SCREENSHOTS_PROGRESS',
          payload: { projectId, status: 'error', error: 'Project not found' },
        });
        return;
      }

      const targetStepIds = new Set(stepIds);
      const targetSteps = project.steps.filter((s) => targetStepIds.has(s.id));
      if (targetSteps.length === 0) {
        await notifyRuntime({
          type: 'DIFF_SCREENSHOTS_PROGRESS',
          payload: { projectId, status: 'complete', updatedCount: 0 },
        });
        return;
      }

      const updatedStepsMap = new Map<string, Partial<CapturedStep>>();

      // Determine which steps can be captured from the active tab (no navigation needed).
      // When an activeTabId is provided, query its current URL and match it against steps.
      let activeTabUrl: string | null = null;
      if (typeof activeTabId === 'number') {
        const activeTabInfo = await chrome.tabs.get(activeTabId).catch(() => undefined);
        activeTabUrl = activeTabInfo?.url ?? null;
      }

      const normalizeUrl = (url: string) => {
        try {
          const u = new URL(url);
          u.hash = '';
          return u.toString().replace(/\/$/, '');
        } catch {
          return url;
        }
      };

      const stepsForActiveTab: CapturedStep[] = [];
      const stepsNeedingNavigation: CapturedStep[] = [];

      for (const step of targetSteps) {
        if (!step.selector) continue;
        const stepUrlNorm = normalizeUrl(step.url);
        const activeUrlNorm = activeTabUrl ? normalizeUrl(activeTabUrl) : null;

        if (activeTabId !== undefined && activeUrlNorm === stepUrlNorm) {
          stepsForActiveTab.push(step);
        } else {
          stepsNeedingNavigation.push(step);
        }
      }

      // Phase 1: Capture from active tab (preserves client-side state)
      for (const step of stepsForActiveTab) {
        const captured = await captureStepScreenshotFromTab(activeTabId!, step);
        if (captured) {
          updatedStepsMap.set(step.id, captured);
        }
      }

      // Phase 2: Capture remaining steps by navigating a background tab
      if (stepsNeedingNavigation.length > 0) {
        // Group by URL to minimize navigations
        const urlGroups = new Map<string, CapturedStep[]>();
        for (const step of stepsNeedingNavigation) {
          const existing = urlGroups.get(step.url) ?? [];
          existing.push(step);
          urlGroups.set(step.url, existing);
        }

        const bgTab = await chrome.tabs.create({ url: 'about:blank', active: false });
        if (typeof bgTab.id !== 'number') {
          throw new Error('Failed to create background tab for screenshot refresh');
        }

        try {
          for (const [url, steps] of urlGroups) {
            await chrome.tabs.update(bgTab.id, { url });
            await waitForTabLoadLocal(bgTab.id);
            await delay(POST_LOAD_DELAY_MS);

            for (const step of steps) {
              const captured = await captureStepScreenshotFromTab(bgTab.id, step);
              if (captured) {
                updatedStepsMap.set(step.id, captured);
              } else {
                console.warn('[Snapdoc] Screenshot refresh failed for step', { stepId: step.id });
              }
            }
          }
        } finally {
          await chrome.tabs.remove(bgTab.id).catch(() => undefined);
        }
      }

      if (updatedStepsMap.size > 0) {
        const freshProject = await getProject(projectId);
        if (freshProject) {
          const updatedProject = {
            ...freshProject,
            updatedAt: Date.now(),
            steps: freshProject.steps.map((s) => {
              const update = updatedStepsMap.get(s.id);
              return update ? { ...s, ...update } : s;
            }),
          };
          await saveProject(updatedProject);
        }
      }

      await notifyRuntime({
        type: 'DIFF_SCREENSHOTS_PROGRESS',
        payload: { projectId, status: 'complete', updatedCount: updatedStepsMap.size },
      });

      console.debug('[Snapdoc] Screenshot refresh complete', {
        projectId,
        updatedCount: updatedStepsMap.size,
      });
    } catch (error) {
      const message = getErrorMessage(error, 'Screenshot refresh failed');
      console.error('[Snapdoc] Screenshot refresh failed', { projectId, error });
      await notifyRuntime({
        type: 'DIFF_SCREENSHOTS_PROGRESS',
        payload: { projectId, status: 'error', error: message },
      });
    }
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

  chrome.runtime.onMessage.addListener((message: unknown, sender) => {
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

      case "REFRESH_DIFF_SCREENSHOTS":
        void handleRefreshDiffScreenshots(
          message.payload.projectId,
          message.payload.stepIds,
          message.payload.activeTabId,
        );
        return false;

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
