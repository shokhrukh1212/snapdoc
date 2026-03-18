import { applyAnnotation, isAnnotationElement, removeAnnotation } from '../lib/annotation';
import {
  extractElementMetadata,
  resolveCaptureElement,
} from '../lib/element-extractor';
import { setupNavigationDetection } from '../lib/navigation-detector';
import { generateSelector } from '../lib/selector-generator';
import { buildShadowSelector, getShadowHostChain, resolveDeepTarget } from '../lib/shadow-dom';
import type { SnapdocMessage } from '../types/messages';
import type { CapturedStep } from '../types/step';

interface SnapdocDebugWindow extends Window {
  __snapdocStartCapture?: () => void;
  __snapdocStopCapture?: () => void;
}

function isSnapdocMessage(value: unknown): value is SnapdocMessage {
  return (
    typeof value === 'object' &&
    value !== null &&
    'type' in value &&
    typeof value.type === 'string'
  );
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

export default defineContentScript({
  matches: ['<all_urls>'],
  main(ctx) {
    let captureActive = false;
    let stepIndex = 0;
    let navigationCleanup: (() => void) | null = null;

    const sendMessage = async (message: SnapdocMessage): Promise<void> => {
      try {
        await browser.runtime.sendMessage(message);
      } catch (error) {
        console.warn(
          '[Snapdoc] Message send failed (background may not be listening yet):',
          error,
        );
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
        selector,
        elementMetadata,
        screenshotDataUrl: null,
        croppedScreenshotDataUrl: null,
        caption: null,
        userEditedCaption: null,
        annotationApplied: false,
      };

      stepIndex += 1;

      console.debug('[Snapdoc] Click captured', {
        selector,
        elementMetadata,
        target: captureElement,
      });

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
          navigationCleanup = setupNavigationDetection(ctx, (url, title) => {
            console.debug('[Snapdoc] Navigation detected', { url, title });
            void sendMessage({
              type: 'NAVIGATION_DETECTED',
              payload: {
                url,
                title,
                timestamp: Date.now(),
              },
            });
          });
          break;

        case 'STOP_CAPTURE':
          if (!captureActive) {
            return;
          }

          captureActive = false;
          navigationCleanup?.();
          navigationCleanup = null;
          break;

        case 'INJECT_ANNOTATION':
          if (
            applyAnnotation(message.payload.stepId, message.payload.selector)
          ) {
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

    ctx.addEventListener(
      document,
      'click',
      (event) => {
        if (event instanceof MouseEvent) {
          handleClick(event);
        }
      },
      { capture: true },
    );
    browser.runtime.onMessage.addListener(handleMessage);

    ctx.onInvalidated(() => {
      navigationCleanup?.();
      browser.runtime.onMessage.removeListener(handleMessage);
    });

    if (import.meta.env.COMMAND === 'serve') {
      const debugWindow = window as SnapdocDebugWindow;
      debugWindow.__snapdocStartCapture = () => {
        void sendMessage({ type: 'START_CAPTURE' });
      };
      debugWindow.__snapdocStopCapture = () => {
        void sendMessage({ type: 'STOP_CAPTURE' });
      };
    }

    console.log('Snapdoc content script loaded on:', window.location.href);
  },
});
