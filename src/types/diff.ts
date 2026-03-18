export type DiffStepStatus = 'unchanged' | 'changed' | 'missing';

export interface DiffCheckInput {
  stepId: string;
  selector: string;
  originalText: string | null;
  originalBoundingRect: {
    top: number;
    left: number;
    width: number;
    height: number;
  };
}

export interface DiffCheckOutput {
  stepId: string;
  status: DiffStepStatus;
  details?: string;
}

export interface DiffStepResult {
  stepId: string;
  status: DiffStepStatus;
  details?: string;
}

export interface DiffCheckResult {
  projectId: string;
  checkedAt: number;
  results: DiffStepResult[];
  loginWarnings: string[];
}
