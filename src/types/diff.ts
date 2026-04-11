import type {
  BoundingRect,
  CaptureViewport,
  FieldState,
  SemanticContainerIdentity,
  SemanticTargetType,
  StructuralFingerprint,
} from './step';

/**
 * Structured change type for a diff result.
 * Multiple types can coexist on a single result (e.g. text_changed + moved).
 */
export type ChangeType =
  | 'text_changed'
  | 'moved'
  | 'removed'
  | 'replaced'
  | 'attribute_changed'
  | 'structure_changed'
  | 'context_changed'
  | 'low_confidence_match';

export interface TextChangeDetail {
  type: 'text_changed';
  oldText: string;
  newText: string;
}

export interface MoveDetail {
  type: 'moved';
  oldPageTop: number;
  oldPageLeft: number;
  newPageTop: number;
  newPageLeft: number;
}

export interface AttributeChangeDetail {
  type: 'attribute_changed';
  attribute: string;
  oldValue: string | null;
  newValue: string | null;
}

export interface ReplacedDetail {
  type: 'replaced';
  oldTag: string;
  newTag: string;
}

export interface StructureChangeDetail {
  type: 'structure_changed';
  description: string;
}

export interface ContextChangeDetail {
  type: 'context_changed';
  oldParentLabel: string | null;
  newParentLabel: string | null;
}

export interface LowConfidenceDetail {
  type: 'low_confidence_match';
  confidence: number;
}

export type ChangeDetail =
  | TextChangeDetail
  | MoveDetail
  | AttributeChangeDetail
  | ReplacedDetail
  | StructureChangeDetail
  | ContextChangeDetail
  | LowConfidenceDetail;

export type DiffPrimaryType =
  | 'unchanged'
  | 'title_changed'
  | 'status_changed'
  | 'assignee_removed'
  | 'assignee_changed'
  | 'button_changed'
  | 'field_changed'
  | 'removed'
  | 'replaced'
  | 'context_changed'
  | 'text_changed'
  | 'invalid';

export type DetectedChangeType =
  | 'status_changed'
  | 'title_changed'
  | 'assignee_changed'
  | 'assignee_removed'
  | 'field_changed'
  | 'field_removed'
  | 'field_added'
  | 'item_deleted'
  | 'item_created'
  | 'button_changed'
  | 'replaced'
  | 'removed'
  | 'context_changed'
  | 'text_changed'
  | 'invalid';

export interface DetectedChange {
  type: DetectedChangeType;
  oldValue?: string | null;
  newValue?: string | null;
  fieldName?: string | null;
  label?: string | null;
  description?: string | null;
  originalCaption?: string | null;
}

export type DiffMatchMethod =
  | 'confirmed_selector'
  | 'selector_drift'
  | 'scoped_attribute'
  | 'scoped_fingerprint'
  | 'scoped_semantic'
  | 'global_fallback'
  | 'legacy_fallback'
  | 'missing'
  | null;

export type AfterPreviewStatus = 'pending' | 'available' | 'unavailable' | 'not-needed';

export type DiffCaptureProgressPhase = 'comparing' | 'capturing' | 'restoring';

export type DiffCaptureStrategy =
  | 'exact-element'
  | 'semantic-slot'
  | 'container-fallback';

export type DiffAfterPreviewFailureReason =
  | 'container_not_found'
  | 'slot_not_found'
  | 'selector_miss'
  | 'capture_failed'
  | 'navigation_failed';

export interface DiffCaptureTarget {
  url: string;
  primary: DiffPrimaryType | null;
  captureStrategy: DiffCaptureStrategy;
  matchedSelector: string | null;
  containerSelector: string | null;
  slotSelector: string | null;
  semanticTargetType: SemanticTargetType | null;
  semanticRole: string | null;
  expectedCurrentValue: string | null;
  expectedValues: string[];
  nullSentinels: string[];
  allowContainerFallback: boolean;
  expectedTagName: string | null;
  matchedBoundingRect: BoundingRect | null;
}

export interface DiffResolvedCapture {
  strategy: DiffCaptureStrategy | null;
  selector: string | null;
  targetRect: BoundingRect | null;
  cropRect: BoundingRect | null;
  text: string | null;
  value: string | null;
  viewport: CaptureViewport | null;
}

export interface DiffCapturePreview {
  stepId: string;
  status: 'available' | 'unavailable';
  screenshotDataUrl: string | null;
  croppedScreenshotDataUrl: string | null;
  afterPreviewFailureReason: DiffAfterPreviewFailureReason | null;
  resolvedCapture: DiffResolvedCapture | null;
}

export interface DiffCaptureRequestStep {
  stepId: string;
  url: string;
  selector: string;
  originalTagName: string | null;
  originalText: string | null;
  originalAriaLabel: string | null;
  originalDataTestId: string | null;
  originalId: string | null;
  primary: DiffPrimaryType | null;
  captureStrategy: DiffCaptureStrategy | null;
  slotSelector: string | null;
  expectedValues: string[];
  nullSentinels: string[];
  allowContainerFallback: boolean;
  semanticTargetType: SemanticTargetType | null;
  semanticRole: string | null;
  containerIdentity?: SemanticContainerIdentity | null;
  groupContext?: SemanticContainerIdentity | null;
  knownValues?: string[];
  captureTarget: DiffCaptureTarget | null;
}

export interface DiffContainerContext {
  containerMoved: boolean;
  movedFrom: string | null;
  movedTo: string | null;
  confidence: number;
}

export interface DiffEvidence {
  selectorResolved: boolean;
  selectorDrifted: boolean;
  stableAttributeMatched: boolean;
  fingerprintMatched: boolean;
  semanticValueMatched: boolean;
  tagChanged: boolean;
  ariaLabelChanged: boolean;
  classChanges: string[];
  positionDeltaPx: {
    x: number;
    y: number;
  } | null;
}

export interface DiffDiagnostics {
  selector: string;
  originalTagName: string | null;
  matchedTagName: string | null;
  matchedText: string | null;
  matchedHtmlSnippet: string | null;
  originalTop: number;
  currentTop: number | null;
  originalLeft: number;
  currentLeft: number | null;
  originalPageTop: number | null;
  currentPageTop: number | null;
  originalPageLeft: number | null;
  currentPageLeft: number | null;
  matchMethod: DiffMatchMethod;
  /** Confidence score 0–1; null when element was not found at all */
  matchConfidence: number | null;
}

export type DiffStepStatus =
  | 'unchanged'
  | 'changed'
  | 'missing'
  | 'permission-required';

export interface DiffCheckInput {
  stepId: string;
  selector: string;
  originalText: string | null;
  originalTagName: string | null;
  originalDataTestId: string | null;
  originalAriaLabel: string | null;
  originalId: string | null;
  originalClassList: string[];
  originalParentContext: {
    tagName: string;
    role: string | null;
    ariaLabel: string | null;
    textSnippet: string | null;
    nearestLandmarkLabel: string | null;
  } | null;
  originalBoundingRect: {
    top: number;
    left: number;
    width: number;
    height: number;
    pageTop?: number;
    pageLeft?: number;
  };
  metadataVersion?: number;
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

export interface DiffCheckOutput {
  stepId: string;
  status: DiffStepStatus;
  details?: string;
  /** Structured list of detected changes -- authoritative for downstream use */
  changeTypes: ChangeType[];
  changeDetails: ChangeDetail[];
  /** Human-readable summary of what changed, generated at classification time */
  changeSummary: string | null;
  primary?: DiffPrimaryType;
  beforeValue?: string | null;
  afterValue?: string | null;
  matchMethod?: DiffMatchMethod;
  semanticTargetType?: SemanticTargetType | null;
  requiresManualReview?: boolean;
  reviewHints?: string[];
  containerContext?: DiffContainerContext | null;
  evidence?: DiffEvidence | null;
  afterPreviewStatus?: AfterPreviewStatus;
  afterPreviewFailureReason?: DiffAfterPreviewFailureReason | null;
  captureTarget?: DiffCaptureTarget | null;
  diagnostics?: DiffDiagnostics;
}

export interface DiffStepResult {
  stepId: string;
  status: DiffStepStatus;
  details?: string;
  changeTypes?: ChangeType[];
  changeDetails?: ChangeDetail[];
  changeSummary?: string | null;
  primary?: DiffPrimaryType;
  beforeValue?: string | null;
  afterValue?: string | null;
  matchMethod?: DiffMatchMethod;
  semanticTargetType?: SemanticTargetType | null;
  requiresManualReview?: boolean;
  reviewHints?: string[];
  containerContext?: DiffContainerContext | null;
  evidence?: DiffEvidence | null;
  afterPreviewStatus?: AfterPreviewStatus;
  afterPreviewFailureReason?: DiffAfterPreviewFailureReason | null;
  captureTarget?: DiffCaptureTarget | null;
  diagnostics?: DiffDiagnostics;
}

export interface DiffCheckResult {
  projectId: string;
  checkedAt: number;
  results: DiffStepResult[];
  loginWarnings: string[];
  permissionWarnings: string[];
}

export type WordDiffPartType = 'equal' | 'added' | 'removed';

export interface WordDiffPart {
  type: WordDiffPartType;
  text: string;
}

export type DiffReviewStatus = 'unchanged' | 'changed' | 'deleted';

export type DiffReviewDecision =
  | 'pending'
  | 'accepted'
  | 'rejected'
  | 'kept'
  | 'removed';

export interface DiffReviewItem {
  id: string;
  stepId: string;
  status: DiffReviewStatus;
  before?: import('./step').CapturedStep;
  after?: import('./step').CapturedStep;
  captionDiff: WordDiffPart[];
  reviewDecision: DiffReviewDecision;
  /** Structured change types from the engine, forwarded for UI display */
  changeTypes?: ChangeType[];
  /** Authoritative human-readable description of what changed */
  changeSummary?: string | null;
  /** Match confidence (0–1); below 0.4 means low-confidence match */
  matchConfidence?: number | null;
  primary?: DiffPrimaryType;
  beforeValue?: string | null;
  afterValue?: string | null;
  matchMethod?: DiffMatchMethod;
  semanticTargetType?: SemanticTargetType | null;
  requiresManualReview?: boolean;
  reviewHints?: string[];
  containerContext?: DiffContainerContext | null;
  evidence?: DiffEvidence | null;
  afterPreviewStatus?: AfterPreviewStatus;
  afterPreviewFailureReason?: DiffAfterPreviewFailureReason | null;
  captureTarget?: DiffCaptureTarget | null;
  resolvedCapture?: DiffResolvedCapture | null;
  diagnostics?: DiffDiagnostics;
}

export interface DiffReviewSummary {
  totalSteps: number;
  changedCount: number;
  reviewedCount: number;
  reviewableCount: number;
}
