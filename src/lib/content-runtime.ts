import {
  extractElementMetadata,
  resolveCaptureElement,
} from './element-extractor';
import { setupNavigationDetection } from './navigation-detector';
import { generateSelector } from './selector-generator';
import {
  buildShadowSelector,
  deepQuerySelector,
  getShadowHostChain,
  resolveDeepTarget,
} from './shadow-dom';
import type { SnapdocMessage } from '../types/messages';
import type { CapturedStep } from '../types/step';

declare global {
  interface Window {
    __snapdocRuntimeInitialized?: boolean;
  }
}

function isSnapdocMessage(value: unknown): value is SnapdocMessage {
  return (
    typeof value === 'object' &&
    value !== null &&
    'type' in value &&
    typeof value.type === 'string'
  );
}

function inferStepType(target: Element): CapturedStep['stepType'] {
  const tagName = target.tagName.toLowerCase();

  if (tagName === 'select') {
    return 'select';
  }

  if (target instanceof HTMLInputElement) {
    const inputType = target.type.toLowerCase();
    if (inputType === 'checkbox') {
      return 'checkbox';
    }
    if (inputType === 'radio') {
      return 'click';
    }
    return 'input';
  }

  if (
    tagName === 'textarea' ||
    (target instanceof HTMLElement && target.isContentEditable)
  ) {
    return 'input';
  }

  if (
    tagName === 'a' ||
    target.getAttribute('role') === 'link' ||
    target.getAttribute('href')
  ) {
    return 'navigate';
  }

  return 'click';
}

function buildTargetSelector(target: Element): string {
  const hostChain = getShadowHostChain(target);
  if (hostChain.length === 0) {
    return generateSelector(target);
  }

  const segments: string[] = [];
  let root: Document | ShadowRoot = document;

  for (const host of hostChain) {
    segments.push(generateSelector(host, root));
    root = host.shadowRoot ?? root;
  }

  segments.push(generateSelector(target, root));

  return buildShadowSelector(segments) ?? generateSelector(target);
}

const ANNOTATION_ID_PREFIX = 'snapdoc-annotation-';

function getAnnotationElementId(stepId: string): string {
  return `${ANNOTATION_ID_PREFIX}${stepId}`;
}

function applyAnnotation(stepId: string, selector: string): boolean {
  const target = deepQuerySelector(selector);

  if (!target || !(target instanceof HTMLElement)) {
    return false;
  }

  const rect = target.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) {
    return false;
  }

  const existing = document.getElementById(getAnnotationElementId(stepId));
  existing?.remove();

  const overlay = document.createElement('div');
  const computedStyle = window.getComputedStyle(target);

  overlay.id = getAnnotationElementId(stepId);
  overlay.setAttribute('aria-hidden', 'true');
  overlay.style.position = 'fixed';
  overlay.style.top = `${rect.top}px`;
  overlay.style.left = `${rect.left}px`;
  overlay.style.width = `${rect.width}px`;
  overlay.style.height = `${rect.height}px`;
  overlay.style.pointerEvents = 'none';
  overlay.style.zIndex = '2147483647';
  overlay.style.border = '4px solid #facc15';
  overlay.style.borderRadius = computedStyle.borderRadius || '16px';
  overlay.style.boxShadow = '0 0 0 3px rgba(250, 204, 21, 0.4)';
  overlay.style.background = 'transparent';
  overlay.style.transition = 'none';

  document.documentElement.appendChild(overlay);
  return true;
}

function removeAnnotation(stepId: string): void {
  document.getElementById(getAnnotationElementId(stepId))?.remove();
}

export function initializeSnapdocContent(): void {
  if (window.__snapdocRuntimeInitialized) {
    return;
  }

  window.__snapdocRuntimeInitialized = true;

  let captureActive = false;
  let stepIndex = 0;
  let navigationCleanup: (() => void) | null = null;
  let lastCapturedAt = 0;
  let lastCapturedSelector = '';
  let lastCapturedElement: Element | null = null;

  const sendMessage = async (message: SnapdocMessage): Promise<void> => {
    try {
      await browser.runtime.sendMessage(message);
    } catch (error) {
      console.warn('[Snapdoc] Message send failed:', error);
    }
  };

  const handleChange = (event: Event): void => {
    if (!captureActive) {
      return;
    }

    const target = event.target;
    if (!(target instanceof HTMLSelectElement) || !target.isConnected) {
      return;
    }

    const captureElement = resolveCaptureElement(target);
    if (!(captureElement instanceof HTMLSelectElement)) {
      return;
    }

    const selector = buildTargetSelector(captureElement);
    const now = Date.now();
    const timeSinceLastCapture = now - lastCapturedAt;
    const sameElement = captureElement === lastCapturedElement;
    const sameSelector = selector === lastCapturedSelector;
    if (timeSinceLastCapture < 500 && (sameElement || sameSelector)) {
      lastCapturedAt = now;
      return;
    }

    lastCapturedAt = now;
    lastCapturedSelector = selector;
    lastCapturedElement = captureElement;

    const elementMetadata = extractElementMetadata(captureElement);
    // Override innerText with the selected option label so captions read
    // "Selected Europe" instead of "Selected United States Europe APAC"
    const selectedText =
      captureElement.options[captureElement.selectedIndex]?.text?.trim() ||
      captureElement.value;
    const metadata = {
      ...elementMetadata,
      innerText: selectedText || elementMetadata.innerText,
    };

    const step: CapturedStep = {
      id: crypto.randomUUID(),
      index: stepIndex,
      url: window.location.href,
      pageTitle: document.title,
      timestamp: Date.now(),
      stepType: 'select',
      selector,
      elementMetadata: metadata,
      screenshotDataUrl: null,
      croppedScreenshotDataUrl: null,
      caption: null,
      userEditedCaption: null,
      userEditedStepType: null,
      userEditedTargetElement: null,
      userNotes: null,
      captureViewport: {
        width: window.innerWidth,
        height: window.innerHeight,
        devicePixelRatio: window.devicePixelRatio,
      },
      resolvedCapture: null,
      annotationApplied: false,
    };

    stepIndex += 1;

    void sendMessage({
      type: 'CLICK_CAPTURED',
      payload: {
        tabId: 0,
        step,
        devicePixelRatio: window.devicePixelRatio,
      },
    });
  };

  const handleClick = (event: MouseEvent): void => {
    if (!captureActive) {
      return;
    }

    const target = resolveDeepTarget(event);
    if (!target || !target.isConnected) {
      return;
    }

    const captureElement = resolveCaptureElement(target);
    if (!captureElement) {
      return;
    }

    // <select> interactions are handled by handleChange so we get the actual
    // selected value and avoid capturing two steps (open + close) per selection.
    if (captureElement instanceof HTMLSelectElement) {
      return;
    }

    const selector = buildTargetSelector(captureElement);

    const now = Date.now();
    const timeSinceLastCapture = now - lastCapturedAt;
    const sameElement = captureElement === lastCapturedElement;
    const sameSelector = selector === lastCapturedSelector;
    if (timeSinceLastCapture < 500 && (sameElement || sameSelector)) {
      lastCapturedAt = now;
      console.log(
        '[Snapdoc:Capture] DEBOUNCE BLOCKED:',
        selector,
        timeSinceLastCapture + 'ms',
        sameElement ? '(same element)' : '(same selector)',
      );
      return;
    }
    console.log(
      '[Snapdoc:Capture] click passed debounce, capturing:',
      selector,
      '| timeSince:', timeSinceLastCapture + 'ms',
      '| sameEl:', sameElement,
      '| sameSel:', sameSelector,
    );
    lastCapturedAt = now;
    lastCapturedSelector = selector;
    lastCapturedElement = captureElement;
    const elementMetadata = extractElementMetadata(captureElement);

    const step: CapturedStep = {
      id: crypto.randomUUID(),
      index: stepIndex,
      url: window.location.href,
      pageTitle: document.title,
      timestamp: Date.now(),
      stepType: inferStepType(captureElement),
      selector,
      elementMetadata,
      screenshotDataUrl: null,
      croppedScreenshotDataUrl: null,
      caption: null,
      userEditedCaption: null,
      userEditedStepType: null,
      userEditedTargetElement: null,
      userNotes: null,
      captureViewport: {
        width: window.innerWidth,
        height: window.innerHeight,
        devicePixelRatio: window.devicePixelRatio,
      },
      resolvedCapture: null,
      annotationApplied: false,
    };

    stepIndex += 1;

    void sendMessage({
      type: 'CLICK_CAPTURED',
      payload: {
        tabId: 0,
        step,
        devicePixelRatio: window.devicePixelRatio,
      },
    });
  };

  const handleMessage = (message: unknown): void => {
    if (!isSnapdocMessage(message)) {
      return;
    }

    switch (message.type) {
      case 'START_CAPTURE':
        if (captureActive) {
          return;
        }

        captureActive = true;
        stepIndex = 0;
        navigationCleanup = setupNavigationDetection(
          (target, type, listener, options) => {
            target.addEventListener(type, listener, options);
          },
          (url, title) => {
            // Suppress navigation events that are side effects of a captured
            // click (e.g., clicking a nav link). The click step already
            // documents the user's action; a separate navigation step would
            // be a duplicate.
            const timeSinceLastClick = Date.now() - lastCapturedAt;
            if (lastCapturedAt > 0 && timeSinceLastClick < 1500) {
              console.log(
                '[Snapdoc:Capture] suppressed navigation step — click captured',
                timeSinceLastClick,
                'ms ago, url:',
                url,
              );
              return;
            }
            console.log('[Snapdoc:Capture] navigation step captured (no recent click):', url);
            void sendMessage({
              type: 'NAVIGATION_DETECTED',
              payload: {
                url,
                title,
                timestamp: Date.now(),
              },
            });
          },
        );
        break;

      case 'STOP_CAPTURE':
        captureActive = false;
        document
          .querySelectorAll<HTMLElement>(`[id^="${ANNOTATION_ID_PREFIX}"]`)
          .forEach((element) => {
            element.remove();
          });
        navigationCleanup?.();
        navigationCleanup = null;
        break;

      case 'INJECT_ANNOTATION':
        if (applyAnnotation(message.payload.stepId, message.payload.selector)) {
          void sendMessage({
            type: 'ANNOTATION_APPLIED',
            payload: { stepId: message.payload.stepId },
          });
        }
        break;

      case 'REMOVE_ANNOTATION':
        removeAnnotation(message.payload.stepId);
        void sendMessage({
          type: 'ANNOTATION_REMOVED',
          payload: { stepId: message.payload.stepId },
        });
        break;

      default:
        break;
    }
  };

  document.addEventListener('click', handleClick, { capture: true });
  document.addEventListener('change', handleChange, { capture: true });
  browser.runtime.onMessage.addListener(handleMessage);
}
