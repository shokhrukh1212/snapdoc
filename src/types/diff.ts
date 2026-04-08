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
  matchMethod: 'selector' | 'testid' | 'aria' | 'text' | 'id' | 'scored' | null;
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
  diagnostics?: DiffDiagnostics;
}

export interface DiffStepResult {
  stepId: string;
  status: DiffStepStatus;
  details?: string;
  changeTypes?: ChangeType[];
  changeDetails?: ChangeDetail[];
  changeSummary?: string | null;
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
}

export interface DiffReviewSummary {
  totalSteps: number;
  changedCount: number;
  reviewedCount: number;
  reviewableCount: number;
}
