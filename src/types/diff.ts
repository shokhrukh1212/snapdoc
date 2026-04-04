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
  matchMethod: 'selector' | 'testid' | 'aria' | 'text' | null;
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
  diagnostics?: DiffDiagnostics;
}

export interface DiffStepResult {
  stepId: string;
  status: DiffStepStatus;
  details?: string;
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
}

export interface DiffReviewSummary {
  totalSteps: number;
  changedCount: number;
  reviewedCount: number;
  reviewableCount: number;
}
