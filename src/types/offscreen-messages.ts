import type { BoundingRect } from './step';

export interface CropRegion {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface CropImageMessage {
  type: 'CROP_IMAGE';
  payload: {
    stepId: string;
    screenshotDataUrl: string;
    boundingRect: BoundingRect;
    devicePixelRatio: number;
    padding: number;
  };
}

export interface CropCompleteMessage {
  type: 'CROP_COMPLETE';
  payload: {
    stepId: string;
    croppedDataUrl: string;
  };
}

export interface CropErrorMessage {
  type: 'CROP_ERROR';
  payload: {
    stepId: string;
    error: string;
  };
}

export type OffscreenMessage =
  | CropCompleteMessage
  | CropErrorMessage
  | CropImageMessage;
