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

export type SemanticTargetType =
  | 'title'
  | 'status'
  | 'assignee'
  | 'button'
  | 'field'
  | 'generic';

export interface SemanticContainerIdentity {
  selector: string | null;
  label: string | null;
  role: string | null;
  id: string | null;
  index: number | null;
  fingerprint: string | null;
}

export interface StructuralFingerprint {
  parentChain: string;
  siblingIndex: number | null;
  siblingCount: number | null;
}

export interface FieldState {
  value: string | null;
  selectedOption: string | null;
  checked: boolean | null;
  placeholder: string | null;
  associatedLabel: string | null;
}

export interface CaptureViewport {
  width: number;
  height: number;
  devicePixelRatio: number;
}

export interface ResolvedCaptureTarget {
  strategy: 'exact-element' | 'semantic-slot' | 'container-fallback' | null;
  selector: string | null;
  targetRect: BoundingRect | null;
  cropRect: BoundingRect | null;
  text: string | null;
  value: string | null;
}

export interface StepElementMetadata {
  metadataVersion?: number;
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
  semanticTargetType?: SemanticTargetType | null;
  semanticRole?: string | null;
  containerIdentity?: SemanticContainerIdentity | null;
  groupContext?: SemanticContainerIdentity | null;
  structuralFingerprint?: StructuralFingerprint | null;
  fieldState?: FieldState | null;
  knownValues?: string[];
  nullSentinels?: string[];
  isUserIdentity?: boolean;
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
  resolvedCapture: ResolvedCaptureTarget | null;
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
