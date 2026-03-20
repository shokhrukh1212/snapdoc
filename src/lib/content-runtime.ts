import { applyAnnotation, isAnnotationElement, removeAnnotation } from './annotation';
import {
  extractElementMetadata,
  resolveCaptureElement,
} from './element-extractor';
import { setupNavigationDetection } from './navigation-detector';
import { generateSelector } from './selector-generator';
import {
  buildShadowSelector,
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

const CAPTURE_NOTICE_ID = 'snapdoc-capture-notice';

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

  if (
    tagName === 'input' ||
    tagName === 'textarea' ||
    tagName === 'select' ||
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

function showCaptureNotice(message: string): void {
  const existing = document.getElementById(CAPTURE_NOTICE_ID);
  existing?.remove();

  const notice = document.createElement('div');
  notice.id = CAPTURE_NOTICE_ID;
  notice.textContent = message;
  notice.style.position = 'fixed';
  notice.style.top = '20px';
  notice.style.right = '20px';
  notice.style.zIndex = '2147483647';
  notice.style.padding = '10px 14px';
  notice.style.borderRadius = '14px';
  notice.style.background = 'rgba(17, 24, 39, 0.92)';
  notice.style.color = '#fff';
  notice.style.fontFamily = 'ui-sans-serif, system-ui, sans-serif';
  notice.style.fontSize = '13px';
  notice.style.boxShadow = '0 20px 40px rgba(15, 23, 42, 0.22)';
  notice.style.pointerEvents = 'none';
  notice.style.transition = 'opacity 180ms ease';
  notice.style.opacity = '1';
  notice.setAttribute('data-snapdoc-annotation', 'true');

  document.documentElement.append(notice);

  window.setTimeout(() => {
    notice.style.opacity = '0';
  }, 1800);

  window.setTimeout(() => {
    notice.remove();
  }, 2100);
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

export function initializeSnapdocContent(): void {
  if (window.__snapdocRuntimeInitialized) {
    return;
  }

  window.__snapdocRuntimeInitialized = true;

  let captureActive = false;
  let stepIndex = 0;
  let navigationCleanup: (() => void) | null = null;

  const sendMessage = async (message: SnapdocMessage): Promise<void> => {
    try {
      await browser.runtime.sendMessage(message);
    } catch (error) {
      console.warn('[Snapdoc] Message send failed:', error);
    }
  };

  const handleClick = (event: MouseEvent): void => {
    if (!captureActive) {
      return;
    }

    const target = resolveDeepTarget(event);
    if (!target || !target.isConnected || isAnnotationElement(target)) {
      return;
    }

    const captureElement = resolveCaptureElement(target);
    const selector = buildTargetSelector(captureElement);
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
        showCaptureNotice('Snapdoc is capturing your actions');
        navigationCleanup = setupNavigationDetection(
          (target, type, listener, options) => {
            target.addEventListener(type, listener, options);
          },
          (url, title) => {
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
        if (removeAnnotation(message.payload.stepId)) {
          void sendMessage({
            type: 'ANNOTATION_REMOVED',
            payload: { stepId: message.payload.stepId },
          });
        }
        break;

      default:
        break;
    }
  };

  document.addEventListener('click', handleClick, { capture: true });
  browser.runtime.onMessage.addListener(handleMessage);
}
