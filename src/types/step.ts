export interface BoundingRect {
  top: number;
  left: number;
  width: number;
  height: number;
  right: number;
  bottom: number;
  pageTop?: number;
  pageLeft?: number;
  pageRight?: number;
  pageBottom?: number;
}

export interface ParentContext {
  tagName: string;
  role: string | null;
  ariaLabel: string | null;
  textSnippet: string | null;
  /** Nearest semantic ancestor label (e.g. Kanban column name, section heading) */
  nearestLandmarkLabel: string | null;
}

export interface CaptureViewport {
  width: number;
  height: number;
  devicePixelRatio: number;
}

export interface StepElementMetadata {
  tagName: string;
  id: string | null;
  classList: string[];
  ariaLabel: string | null;
  innerText: string | null;
  placeholder: string | null;
  dataTestId: string | null;
  boundingRect: BoundingRect;
  parentContext: ParentContext | null;
  /** For <input> elements: the input type (checkbox, radio, text, etc.) */
  inputType?: string | null;
  /** For checkbox/radio: the checked state AFTER the user interaction */
  checked?: boolean | null;
  /** Human-readable label text from the associated <label> or aria-label */
  associatedLabel?: string | null;
}

export interface CapturedStep {
  id: string;
  index: number;
  url: string;
  pageTitle: string;
  timestamp: number;
  stepType: 'click' | 'input' | 'navigate' | 'scroll' | 'select' | 'checkbox';
  selector: string;
  elementMetadata: StepElementMetadata;
  screenshotDataUrl: string | null;
  croppedScreenshotDataUrl: string | null;
  caption: string | null;
  userEditedCaption: string | null;
  userEditedStepType: 'click' | 'input' | 'navigate' | 'scroll' | 'select' | 'checkbox' | null;
  userEditedTargetElement: string | null;
  userNotes: string | null;
  captureViewport: CaptureViewport | null;
  annotationApplied: boolean;
}

export type ProjectStatus =
  | 'capturing'
  | 'processing'
  | 'editing'
  | 'exported';

export interface SnapdocProject {
  id: string;
  name: string;
  nameSource?: 'auto' | 'user';
  sourceDomain?: string | null;
  createdAt: number;
  updatedAt: number;
  steps: CapturedStep[];
  status: ProjectStatus;
}
