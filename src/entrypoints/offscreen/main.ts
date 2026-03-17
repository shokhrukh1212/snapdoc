import { computeCropRegion } from '../../lib/screenshot-cropper';
import type { CropImageMessage, OffscreenMessage } from '../../types/offscreen-messages';

function isCropImageMessage(message: unknown): message is CropImageMessage {
  return (
    typeof message === 'object' &&
    message !== null &&
    'type' in message &&
    message.type === 'CROP_IMAGE'
  );
}

async function cropImage(
  screenshotDataUrl: string,
  boundingRect: CropImageMessage['payload']['boundingRect'],
  devicePixelRatio: number,
  padding: number,
): Promise<string> {
  const image = new Image();
  await new Promise<void>((resolve, reject) => {
    image.onload = () => resolve();
    image.onerror = () => reject(new Error('Failed to load screenshot image'));
    image.src = screenshotDataUrl;
  });

  const cropRegion = computeCropRegion(
    boundingRect,
    devicePixelRatio,
    image.naturalWidth,
    image.naturalHeight,
    padding,
  );

  const canvas = document.getElementById('crop-canvas');
  if (!(canvas instanceof HTMLCanvasElement)) {
    throw new Error('Crop canvas element not found');
  }

  canvas.width = cropRegion.width;
  canvas.height = cropRegion.height;

  const context = canvas.getContext('2d');
  if (!context) {
    throw new Error('Failed to initialize 2D canvas context');
  }

  context.drawImage(
    image,
    cropRegion.x,
    cropRegion.y,
    cropRegion.width,
    cropRegion.height,
    0,
    0,
    cropRegion.width,
    cropRegion.height,
  );

  return canvas.toDataURL('image/jpeg', 0.85);
}

chrome.runtime.onMessage.addListener((message: unknown, _sender, sendResponse) => {
  if (!isCropImageMessage(message)) {
    return false;
  }

  const {
    stepId,
    screenshotDataUrl,
    boundingRect,
    devicePixelRatio,
    padding,
  } = message.payload;

  cropImage(screenshotDataUrl, boundingRect, devicePixelRatio, padding)
    .then((croppedDataUrl) => {
      const response: OffscreenMessage = {
        type: 'CROP_COMPLETE',
        payload: {
          stepId,
          croppedDataUrl,
        },
      };

      sendResponse(response);
    })
    .catch((error: unknown) => {
      const response: OffscreenMessage = {
        type: 'CROP_ERROR',
        payload: {
          stepId,
          error: error instanceof Error ? error.message : 'Unknown crop error',
        },
      };

      sendResponse(response);
    });

  return true;
});

console.log('[Snapdoc] Offscreen document loaded');
