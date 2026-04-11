import type { CapturedStep } from './step';
import type {
  DiffCaptureProgressPhase,
  DiffCapturePreview,
  DiffCaptureRequestStep,
} from './diff';

export interface ClickCapturedMessage {
  type: 'CLICK_CAPTURED';
  payload: {
    tabId: number;
    frameId?: number;
    step: CapturedStep;
    devicePixelRatio: number;
  };
}

export interface NavigationDetectedMessage {
  type: 'NAVIGATION_DETECTED';
  payload: {
    url: string;
    title: string;
    timestamp: number;
  };
}

export interface StartCaptureMessage {
  type: 'START_CAPTURE';
}

export interface StopCaptureMessage {
  type: 'STOP_CAPTURE';
}

export interface OpenLibraryInSidePanelMessage {
  type: 'OPEN_LIBRARY_IN_SIDE_PANEL';
}

export interface CaptureStatusMessage {
  type: 'CAPTURE_STATUS';
  payload: {
    status: 'idle' | 'capturing' | 'processing' | 'editing' | 'error';
    stepCount: number;
    errorMessage?: string;
    projectId?: string;
  };
}

export interface ScreenshotReadyMessage {
  type: 'SCREENSHOT_READY';
  payload: {
    stepId: string;
    screenshotDataUrl: string;
    croppedScreenshotDataUrl: string | null;
  };
}

export interface InjectAnnotationMessage {
  type: 'INJECT_ANNOTATION';
  payload: {
    stepId: string;
    selector: string;
  };
}

export interface RemoveAnnotationMessage {
  type: 'REMOVE_ANNOTATION';
  payload: {
    stepId: string;
  };
}

export interface AnnotationAppliedMessage {
  type: 'ANNOTATION_APPLIED';
  payload: {
    stepId: string;
  };
}

export interface AnnotationRemovedMessage {
  type: 'ANNOTATION_REMOVED';
  payload: {
    stepId: string;
  };
}

export interface DiffCheckStepMessage {
  type: 'DIFF_CHECK_STEP';
  payload: {
    projectId: string;
    stepId: string;
    selector: string;
    url: string;
  };
}

export interface DiffCheckResultMessage {
  type: 'DIFF_CHECK_RESULT';
  payload: {
    projectId: string;
    stepId: string;
    status: 'unchanged' | 'changed' | 'missing';
    details?: string;
  };
}

export interface StartRecaptureMessage {
  type: 'START_RECAPTURE';
  payload: {
    projectId: string;
    stepId: string;
    tabId: number;
  };
}

export interface StopRecaptureMessage {
  type: 'STOP_RECAPTURE';
}

export interface RecaptureCompleteMessage {
  type: 'RECAPTURE_COMPLETE';
  payload: {
    projectId: string;
    stepId: string;
    success: boolean;
    error?: string;
  };
}

export interface GenerateCaptionsMessage {
  type: 'GENERATE_CAPTIONS';
  payload: {
    projectId: string;
  };
}

export interface CaptureDiffReviewPreviewsMessage {
  type: 'CAPTURE_DIFF_REVIEW_PREVIEWS';
  payload: {
    projectId: string;
    steps: DiffCaptureRequestStep[];
    captureTabId?: number;
  };
}

export interface DiffCaptureProgressMessage {
  type: 'DIFF_CAPTURE_PROGRESS';
  payload: {
    projectId: string;
    phase: DiffCaptureProgressPhase;
    completedSteps: number;
    totalSteps: number;
    currentUrl: string | null;
    error?: string;
  };
}

export interface CaptionProgressMessage {
  type: 'CAPTION_PROGRESS';
  payload: {
    projectId: string;
    status: 'generating' | 'complete' | 'error';
    source?: 'ai' | 'fallback';
    error?: string;
  };
}

export type SnapdocMessage =
  | AnnotationAppliedMessage
  | AnnotationRemovedMessage
  | CaptionProgressMessage
  | CaptureStatusMessage
  | CaptureDiffReviewPreviewsMessage
  | ClickCapturedMessage
  | DiffCheckResultMessage
  | DiffCaptureProgressMessage
  | DiffCheckStepMessage
  | GenerateCaptionsMessage
  | InjectAnnotationMessage
  | NavigationDetectedMessage
  | OpenLibraryInSidePanelMessage
  | RecaptureCompleteMessage
  | RemoveAnnotationMessage
  | ScreenshotReadyMessage
  | StartRecaptureMessage
  | StartCaptureMessage
  | StopRecaptureMessage
  | StopCaptureMessage;

export type MessageOfType<TType extends SnapdocMessage['type']> = Extract<
  SnapdocMessage,
  { type: TType }
>;
