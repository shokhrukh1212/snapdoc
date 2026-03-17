import type { CropRegion } from '../types/offscreen-messages';
import type { BoundingRect } from '../types/step';

const DEFAULT_PADDING = 40;

export function computeCropRegion(
  boundingRect: BoundingRect,
  devicePixelRatio: number,
  imageWidth: number,
  imageHeight: number,
  padding: number = DEFAULT_PADDING,
): CropRegion {
  const scaledPadding = padding * devicePixelRatio;
  const left = boundingRect.left * devicePixelRatio;
  const top = boundingRect.top * devicePixelRatio;
  const width = boundingRect.width * devicePixelRatio;
  const height = boundingRect.height * devicePixelRatio;

  const x = Math.max(0, Math.floor(left - scaledPadding));
  const y = Math.max(0, Math.floor(top - scaledPadding));
  const right = Math.min(imageWidth, Math.ceil(left + width + scaledPadding));
  const bottom = Math.min(imageHeight, Math.ceil(top + height + scaledPadding));

  return {
    x,
    y,
    width: right - x,
    height: bottom - y,
  };
}
