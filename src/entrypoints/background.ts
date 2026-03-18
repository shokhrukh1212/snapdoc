import {
  appendStepToSession,
  createCaptureSession,
  createProjectFromSession,
  transitionCaptureSession,
} from '../lib/capture-orchestrator';
import {
  clearActiveSession,
  DEFAULT_CAPTURE_SESSION,
  getActiveSession,
  getProject,
  saveActiveSession,
  saveProject,
  type CaptureSession,
} from '../lib/storage';
import { getUnsupportedPageReason, isCapturableUrl } from '../lib/page-support';
import {
  generateCaptions,
  generateFallbackCaptions,
} from '../lib/ai-caption';
import type {
  MessageOfType,
  SnapdocMessage,
} from '../types/messages';
import type { OffscreenMessage } from '../types/offscreen-messages';
import type { BoundingRect, CapturedStep } from '../types/step';

const ANNOTATION_TIMEOUT_MS = 3000;
const ANNOTATION_REMOVE_TIMEOUT_MS = 1000;
const ANNOTATION_PAINT_DELAY_MS = 50;
const CROP_PADDING = 40;

function isCapturableTab(
  tab: chrome.tabs.Tab | undefined,
): tab is chrome.tabs.Tab & { id: number; windowId: number } {
  if (!tab || typeof tab.id !== 'number' || typeof tab.windowId !== 'number') {
    return false;
  }

  return isCapturableUrl(tab.url);
}

function isSnapdocMessage(value: unknown): value is SnapdocMessage {
  return (
    typeof value === 'object' &&
    value !== null &&
    'type' in value &&
    typeof value.type === 'string'
  );
}

function isOffscreenMessage(value: unknown): value is OffscreenMessage {
  return (
    typeof value === 'object' &&
    value !== null &&
    'type' in value &&
    typeof value.type === 'string' &&
    (value.type === 'CROP_COMPLETE' ||
      value.type === 'CROP_ERROR' ||
      value.type === 'CROP_IMAGE')
  );
}

function delay(timeoutMs: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, timeoutMs);
  });
}

function isMissingReceiverError(error: unknown): boolean {
  return (
    error instanceof Error &&
    error.message.includes('Could not establish connection. Receiving end does not exist.')
  );
}

async function notifyRuntime(message: SnapdocMessage): Promise<void> {
  try {
    await browser.runtime.sendMessage(message);
  } catch (error) {
    if (!isMissingReceiverError(error)) {
      console.debug('[Snapdoc] Runtime broadcast skipped', error);
    }
  }
}

async function notifyCaptureStatus(
  status: MessageOfType<'CAPTURE_STATUS'>['payload']['status'],
  errorMessage?: string,
  projectId?: string,
): Promise<void> {
  const session = await getActiveSession();

  await notifyRuntime({
    type: 'CAPTURE_STATUS',
    payload: {
      status,
      stepCount: session.steps.length,
      ...(errorMessage ? { errorMessage } : {}),
      ...(projectId ? { projectId } : {}),
    },
  });
}

export default defineBackground(() => {
  void chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });

  async function ensureOffscreenDocument(): Promise<void> {
    if (await chrome.offscreen.hasDocument()) {
      return;
    }

    await chrome.offscreen.createDocument({
      url: 'offscreen.html',
      reasons: [chrome.offscreen.Reason.BLOBS],
      justification: 'Crop screenshot images using Canvas API',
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
        error: 'Open a webpage to start capture.',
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
        error: 'Open a normal website tab to start capture.',
      };
    }

    return {
      tab: activeTab,
    };
  }

  async function sendToTab(
    tabId: number,
    message: SnapdocMessage,
  ): Promise<boolean> {
    try {
      await chrome.tabs.sendMessage(tabId, message);
      return true;
    } catch (error) {
      console.warn('[Snapdoc] Failed to send message to tab', {
        tabId,
        messageType: message.type,
        error,
      });
      return false;
    }
  }

  async function resumeCaptureInTab(tabId: number): Promise<void> {
    const session = await getActiveSession();
    if (session.activeTabId !== tabId || session.status !== 'capturing') {
      return;
    }

    await sendToTab(tabId, {
      type: 'START_CAPTURE',
    });
  }

  function waitForMessage<TType extends SnapdocMessage['type']>(
    type: TType,
    stepId: string,
    timeoutMs: number = ANNOTATION_TIMEOUT_MS,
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
          !('payload' in message) ||
          typeof message.payload !== 'object' ||
          message.payload === null ||
          !('stepId' in message.payload) ||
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
    devicePixelRatio: number,
  ): Promise<string | null> {
    await ensureOffscreenDocument();

    const response = await chrome.runtime.sendMessage({
      type: 'CROP_IMAGE',
      payload: {
        stepId,
        screenshotDataUrl,
        boundingRect,
        devicePixelRatio,
        padding: CROP_PADDING,
      },
    });

    if (!isOffscreenMessage(response)) {
      console.warn('[Snapdoc] Offscreen crop returned an invalid response');
      return null;
    }

    if (response.type === 'CROP_ERROR') {
      console.warn('[Snapdoc] Offscreen crop failed', response.payload);
      return null;
    }

    if (response.type === 'CROP_COMPLETE') {
      return response.payload.croppedDataUrl;
    }

    return null;
  }

  async function persistStep(step: CapturedStep): Promise<void> {
    const session = await getActiveSession();
    const nextSession = appendStepToSession(session, step);

    await saveActiveSession(nextSession);
    await notifyRuntime({
      type: 'SCREENSHOT_READY',
      payload: {
        stepId: step.id,
        screenshotDataUrl: step.screenshotDataUrl ?? '',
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
      type: 'CAPTION_PROGRESS',
      payload: { projectId, status: 'generating' },
    });

    try {
      const result = await generateCaptions(project.steps);

      const updatedSteps = project.steps.map((step, index) => ({
        ...step,
        caption: result.captions[index] ?? step.caption,
      }));

      await saveProject({
        ...project,
        steps: updatedSteps,
        updatedAt: Date.now(),
      });

      await notifyRuntime({
        type: 'CAPTION_PROGRESS',
        payload: {
          projectId,
          status: 'complete',
          source: result.source,
          ...(result.error ? { error: result.error } : {}),
        },
      });

      console.debug('[Snapdoc] Captions generated', {
        projectId,
        source: result.source,
        count: result.captions.length,
      });
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Caption generation failed';

      await notifyRuntime({
        type: 'CAPTION_PROGRESS',
        payload: { projectId, status: 'error', error: errorMessage },
      });

      console.error('[Snapdoc] Caption generation failed', { projectId, error });
    }
  }

  async function processStep(
    tabId: number,
    step: CapturedStep,
    devicePixelRatio: number,
  ): Promise<void> {
    const currentSession = await getActiveSession();
    if (
      currentSession.status !== 'capturing' &&
      currentSession.status !== 'processing'
    ) {
      console.debug('[Snapdoc] Ignoring step because capture session is not active');
      return;
    }

    if (currentSession.activeTabId !== tabId) {
      console.debug('[Snapdoc] Ignoring step from non-active capture tab', {
        tabId,
        activeTabId: currentSession.activeTabId,
      });
      return;
    }

    await saveActiveSession(
      transitionCaptureSession(currentSession, 'processing'),
    );
    await notifyCaptureStatus('processing');

    let annotationApplied = false;
    let screenshotDataUrl: string | null = null;

    try {
      const annotationAppliedPromise = waitForMessage(
        'ANNOTATION_APPLIED',
        step.id,
      );

      await sendToTab(tabId, {
        type: 'INJECT_ANNOTATION',
        payload: {
          stepId: step.id,
          selector: step.selector,
        },
      });

      annotationApplied = (await annotationAppliedPromise) !== null;

      if (!annotationApplied) {
        console.warn('[Snapdoc] Annotation apply timed out', {
          stepId: step.id,
          selector: step.selector,
        });
      }

      await delay(ANNOTATION_PAINT_DELAY_MS);

      const tab = await chrome.tabs.get(tabId);
      screenshotDataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, {
        format: 'jpeg',
        quality: 85,
      });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Failed to capture screenshot';

      console.error('[Snapdoc] Step processing failed', {
        stepId: step.id,
        error,
      });

      const session = await getActiveSession();
      await saveActiveSession(
        transitionCaptureSession(session, 'error'),
      );
      await notifyCaptureStatus('error', message);
      return;
    } finally {
      const annotationRemovedPromise = waitForMessage(
        'ANNOTATION_REMOVED',
        step.id,
        ANNOTATION_REMOVE_TIMEOUT_MS,
      );

      await sendToTab(tabId, {
        type: 'REMOVE_ANNOTATION',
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
            devicePixelRatio,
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
      if (session.status === 'processing') {
        await saveActiveSession(
          transitionCaptureSession(session, 'capturing'),
        );
        await notifyCaptureStatus('capturing');
      }
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Failed to finalize captured step';

      console.error('[Snapdoc] Failed to finalize captured step', {
        stepId: step.id,
        error,
      });

      const session = await getActiveSession();
      await saveActiveSession(
        transitionCaptureSession(session, 'error'),
      );
      await notifyCaptureStatus('error', message);
    }
  }

  async function handleStartCapture(): Promise<void> {
    try {
      const resolvedCaptureTab = await resolveCaptureTab();

      if (!resolvedCaptureTab.tab) {
        throw new Error(resolvedCaptureTab.error);
      }

      const activeTab = resolvedCaptureTab.tab;

      await saveActiveSession(createCaptureSession(activeTab.id));

      const started = await sendToTab(activeTab.id, {
        type: 'START_CAPTURE',
      });

      if (!started) {
        throw new Error('Failed to initialize capture in the active tab');
      }

      await notifyCaptureStatus('capturing');
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Failed to start capture';

      console.error('[Snapdoc] Failed to start capture', error);
      await clearActiveSession();
      await notifyCaptureStatus('error', message);
    }
  }

  async function handleStartRecapture(
    projectId: string,
    stepId: string,
    tabId: number,
  ): Promise<void> {
    try {
      await saveActiveSession({
        ...DEFAULT_CAPTURE_SESSION,
        status: 'capturing',
        activeTabId: tabId,
        startedAt: Date.now(),
        recaptureMode: true,
        recaptureProjectId: projectId,
        recaptureStepId: stepId,
      });

      const started = await sendToTab(tabId, {
        type: 'START_CAPTURE',
      });

      if (!started) {
        throw new Error('Failed to start re-capture in the active tab');
      }

      await notifyCaptureStatus('capturing');
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Failed to start re-capture';

      console.error('[Snapdoc] Failed to start re-capture', error);
      await clearActiveSession();
      await notifyRuntime({
        type: 'RECAPTURE_COMPLETE',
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
    session: CaptureSession,
  ): Promise<void> {
    const { recaptureProjectId, recaptureStepId, activeTabId } = session;

    if (!recaptureProjectId || !recaptureStepId) {
      return;
    }

    try {
      const newStep = session.steps[session.steps.length - 1];
      if (!newStep) {
        throw new Error('No captured step found in session');
      }

      const project = await getProject(recaptureProjectId);
      if (!project) {
        throw new Error('Project not found');
      }

      const targetIndex = project.steps.findIndex(
        (step) => step.id === recaptureStepId,
      );
      if (targetIndex === -1) {
        throw new Error('Target step not found in project');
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
      };

      const updatedSteps = [...project.steps];
      updatedSteps[targetIndex] = replacedStep;

      await saveProject({
        ...project,
        steps: updatedSteps,
        updatedAt: Date.now(),
      });

      if (activeTabId !== null) {
        await sendToTab(activeTabId, {
          type: 'STOP_CAPTURE',
        });
      }

      await clearActiveSession();
      await notifyCaptureStatus('idle');
      await notifyRuntime({
        type: 'RECAPTURE_COMPLETE',
        payload: {
          projectId: recaptureProjectId,
          stepId: recaptureStepId,
          success: true,
        },
      });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Re-capture failed';

      console.error('[Snapdoc] Re-capture completion failed', error);

      if (activeTabId !== null) {
        await sendToTab(activeTabId, {
          type: 'STOP_CAPTURE',
        });
      }

      await clearActiveSession();
      await notifyCaptureStatus('idle');
      await notifyRuntime({
        type: 'RECAPTURE_COMPLETE',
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
        type: 'STOP_CAPTURE',
      });
    }

    await clearActiveSession();
    await notifyCaptureStatus('idle');
  }

  async function handleStopCapture(): Promise<void> {
    const session = await getActiveSession();

    if (session.activeTabId !== null) {
      await sendToTab(session.activeTabId, {
        type: 'STOP_CAPTURE',
      });
    }

    let projectId: string | null = null;

    if (session.steps.length > 0) {
      const project = createProjectFromSession(session);
      await saveProject(project);
      projectId = project.id;
    }

    await saveActiveSession({
      ...session,
      status: 'idle',
      activeTabId: null,
    });
    await notifyCaptureStatus('idle', undefined, projectId ?? undefined);

    if (projectId) {
      void generateAndApplyCaptions(projectId);
    }
  }

  chrome.runtime.onMessage.addListener((message: unknown, sender) => {
    if (!isSnapdocMessage(message)) {
      return false;
    }

    switch (message.type) {
      case 'CLICK_CAPTURED': {
        const tabId = sender.tab?.id ?? message.payload.tabId;
        if (typeof tabId !== 'number') {
          console.warn('[Snapdoc] Received click event without a valid tab ID');
          return false;
        }

        void (async () => {
          await processStep(
            tabId,
            message.payload.step,
            message.payload.devicePixelRatio,
          );

          const session = await getActiveSession();
          if (session.recaptureMode) {
            await handleRecaptureComplete(session);
          }
        })();
        return false;
      }

      case 'START_CAPTURE':
        void handleStartCapture();
        return false;

      case 'STOP_CAPTURE':
        void handleStopCapture();
        return false;

      case 'START_RECAPTURE':
        void handleStartRecapture(
          message.payload.projectId,
          message.payload.stepId,
          message.payload.tabId,
        );
        return false;

      case 'STOP_RECAPTURE':
        void handleStopRecapture();
        return false;

      case 'NAVIGATION_DETECTED':
        console.debug('[Snapdoc] Navigation detected', message.payload);
        return false;

      case 'GENERATE_CAPTIONS':
        void generateAndApplyCaptions(message.payload.projectId);
        return false;

      default:
        return false;
    }
  });

  chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
    if (changeInfo.status !== 'complete' || !isCapturableTab(tab)) {
      return;
    }

    void resumeCaptureInTab(tabId);
  });

  console.log('Snapdoc service worker initialized');
});
