import type { DiffReviewItem } from '../types/diff';
import type { CapturedStep, SnapdocProject } from '../types/step';
import { applyReviewedDiffItems, getAcceptDecision, getRejectDecision } from './diff-review';

export interface DiffReviewUndoContext {
  originalProject: SnapdocProject;
  originalEditorSteps: CapturedStep[];
  nextProject: SnapdocProject;
}

interface CommitDiffReviewResultOptions {
  originalProject: SnapdocProject;
  originalEditorSteps: CapturedStep[];
  nextProject: SnapdocProject;
  persistProject: (project: SnapdocProject) => Promise<void>;
  finalizeCommit: (project: SnapdocProject) => void;
  showUndoToast: (message: string, undo: () => void) => void;
  toastMessage: string;
  onUndo: (context: DiffReviewUndoContext) => Promise<void> | void;
}

export function applyBulkDecision(
  items: DiffReviewItem[],
  kind: 'accept' | 'reject',
): DiffReviewItem[] {
  return items.map((item) =>
    item.status === 'unchanged'
      ? item
      : {
          ...item,
          reviewDecision:
            kind === 'accept'
              ? getAcceptDecision(item.status)
              : getRejectDecision(item.status),
        },
  );
}

export function countAppliedReviewItems(items: DiffReviewItem[]): number {
  return items.filter((item) => {
    if (item.status === 'changed') {
      return item.reviewDecision === 'accepted';
    }

    if (item.status === 'new') {
      return item.reviewDecision === 'included';
    }

    if (item.status === 'deleted') {
      return item.reviewDecision === 'removed';
    }

    return false;
  }).length;
}

export function formatAppliedReviewChangesMessage(count: number): string {
  return `${count} change${count === 1 ? '' : 's'} applied`;
}

export function buildAppliedDiffReviewProject(
  project: SnapdocProject,
  editorSteps: CapturedStep[],
  items: DiffReviewItem[],
): {
  nextProject: SnapdocProject;
  nextSteps: CapturedStep[];
  appliedCount: number;
} {
  const nextSteps = applyReviewedDiffItems(editorSteps, items);

  return {
    nextProject: {
      ...project,
      steps: nextSteps,
      updatedAt: Date.now(),
      status: 'editing',
    },
    nextSteps,
    appliedCount: countAppliedReviewItems(items),
  };
}

export async function commitDiffReviewResult({
  originalProject,
  originalEditorSteps,
  nextProject,
  persistProject,
  finalizeCommit,
  showUndoToast,
  toastMessage,
  onUndo,
}: CommitDiffReviewResultOptions): Promise<void> {
  await persistProject(nextProject);
  finalizeCommit(nextProject);
  showUndoToast(toastMessage, () => {
    void onUndo({
      originalProject,
      originalEditorSteps,
      nextProject,
    });
  });
}
