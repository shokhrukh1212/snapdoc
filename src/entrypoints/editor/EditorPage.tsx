import { useCallback, useEffect, useRef, useState } from 'react';
import {
  applyReviewDecision,
  buildDiffReviewSummary,
  getAcceptDecision,
  getRejectDecision,
} from '../../lib/diff-review';
import {
  applyBulkDecision,
  buildAppliedDiffReviewProject,
  commitDiffReviewResult,
  formatAppliedReviewChangesMessage,
} from '../../lib/diff-review-commit';
import {
  getDiffCheckInProgressPercent,
  settleDiffCheckProgress,
} from '../../lib/diff-check-progress';
import {
  captureDiffReviewPreviews,
  getDiffReviewErrorMessage,
  markDiffReviewItemsPendingPreviewCapture,
  runDiffReviewCheck,
} from '../../lib/diff-review-check';
import { getProject } from '../../lib/storage';
import type {
  DiffCaptureProgressPhase,
  DiffReviewDecision,
  DiffReviewItem,
} from '../../types/diff';
import type { BoundingRect, CapturedStep, SnapdocProject } from '../../types/step';
import { ConfirmDialog } from '../sidepanel/components/ConfirmDialog';
import { DiffReviewView } from '../sidepanel/components/DiffReviewView';
import { EmptyState } from '../sidepanel/components/EmptyState';
import { ExportMenu } from '../sidepanel/components/ExportMenu';
import type { StepCardStepPatch } from '../sidepanel/components/StepCard';
import { useNavigation } from '../sidepanel/context/NavigationContext';
import { useProjects } from '../sidepanel/hooks/useProjects';
import { useToast } from '../sidepanel/hooks/useToast';
import {
  SnapdocEditor,
  type SnapdocEditorGuide,
} from './components/SnapdocEditor';

function isCaptionProgressPayload(
  value: unknown,
  projectId: string | null,
): value is {
  projectId: string;
  status: 'generating' | 'complete' | 'error';
  error?: string;
} {
  return (
    typeof value === 'object' &&
    value !== null &&
    'projectId' in value &&
    value.projectId === projectId &&
    'status' in value &&
    (value.status === 'generating' ||
      value.status === 'complete' ||
      value.status === 'error')
  );
}

function SpinnerIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" className="h-4 w-4 animate-spin">
      <circle
        cx="10"
        cy="10"
        r="7"
        fill="none"
        stroke="currentColor"
        strokeOpacity="0.25"
        strokeWidth="2"
      />
      <path
        d="M10 3a7 7 0 0 1 7 7"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}

interface DiffReviewSnapshot {
  items: DiffReviewItem[];
  selectedReviewStepId: string | null;
}

interface DiffCaptureProgressState {
  phase: DiffCaptureProgressPhase;
  completedSteps: number;
  totalSteps: number;
  currentUrl: string | null;
  error: string | null;
}

const INITIAL_DIFF_CAPTURE_PROGRESS: DiffCaptureProgressState = {
  phase: 'comparing',
  completedSteps: 0,
  totalSteps: 0,
  currentUrl: null,
  error: null,
};

function getPreviewCapturePhaseLabel(phase: DiffCaptureProgressPhase): string {
  switch (phase) {
    case 'capturing':
      return 'Capturing screenshots';
    case 'restoring':
      return 'Restoring page';
    case 'comparing':
    default:
      return 'Comparing UI';
  }
}

function getUnavailablePreviewStepIds(items: DiffReviewItem[]): string[] {
  return items
    .filter((item) => item.status === 'changed' && item.afterPreviewStatus !== 'available')
    .map((item) => item.stepId);
}

function hasAcceptedPreviewGap(items: DiffReviewItem[]): boolean {
  return items.some(
    (item) =>
      item.status === 'changed'
      && item.reviewDecision === 'accepted'
      && item.afterPreviewStatus !== 'available',
  );
}

function hasAcceptAllPreviewGap(items: DiffReviewItem[]): boolean {
  return items.some(
    (item) => item.status === 'changed' && item.afterPreviewStatus !== 'available',
  );
}

const EMPTY_BOUNDING_RECT: BoundingRect = {
  top: 0,
  left: 0,
  width: 0,
  height: 0,
  right: 0,
  bottom: 0,
};

function applyStepPatch(
  project: SnapdocProject,
  stepId: string,
  patch: StepCardStepPatch,
): SnapdocProject {
  const nextSteps = project.steps.map((step) =>
    step.id === stepId
      ? {
          ...step,
          ...(patch.userEditedCaption !== undefined
            ? { userEditedCaption: patch.userEditedCaption }
            : {}),
          ...(patch.userEditedStepType !== undefined
            ? { userEditedStepType: patch.userEditedStepType }
            : {}),
          ...(patch.userEditedTargetElement !== undefined
            ? { userEditedTargetElement: patch.userEditedTargetElement }
            : {}),
          ...(patch.userNotes !== undefined ? { userNotes: patch.userNotes } : {}),
          ...(patch.screenshotDataUrl !== undefined
            ? { screenshotDataUrl: patch.screenshotDataUrl }
            : {}),
          ...(patch.croppedScreenshotDataUrl !== undefined
            ? { croppedScreenshotDataUrl: patch.croppedScreenshotDataUrl }
            : {}),
          ...(patch.annotationApplied !== undefined
            ? { annotationApplied: patch.annotationApplied }
            : {}),
        }
      : step,
  );

  return {
    ...project,
    steps: nextSteps,
    updatedAt: Date.now(),
    status: 'editing',
  };
}

function createSnapshot(
  items: DiffReviewItem[],
  selectedReviewStepId: string | null,
): DiffReviewSnapshot {
  return { items, selectedReviewStepId };
}

function reindexSteps(steps: CapturedStep[]): CapturedStep[] {
  return steps.map((step, index) => ({
    ...step,
    index,
  }));
}

function buildBlankStep(
  steps: CapturedStep[],
  projectName: string,
): CapturedStep {
  const fallbackStep = steps.at(-1) ?? null;

  return {
    id: crypto.randomUUID(),
    index: steps.length,
    url: fallbackStep?.url ?? '',
    pageTitle: fallbackStep?.pageTitle ?? projectName,
    timestamp: Date.now(),
    stepType: 'click',
    selector: '',
    elementMetadata: {
      tagName: 'div',
      id: null,
      classList: [],
      ariaLabel: null,
      innerText: null,
      placeholder: null,
      dataTestId: null,
      boundingRect: EMPTY_BOUNDING_RECT,
      parentContext: null,
    },
    screenshotDataUrl: null,
    croppedScreenshotDataUrl: null,
    caption: '',
    userEditedCaption: null,
    userEditedStepType: null,
    userEditedTargetElement: null,
    userNotes: null,
    captureViewport: null,
    resolvedCapture: null,
    annotationApplied: false,
  };
}

export function EditorPage({
  initialMode = 'steps',
}: {
  initialMode?: 'steps' | 'diff-review';
}) {
  const { params, navigateTo } = useNavigation();
  const { renameProject, updateProject } = useProjects();
  const toast = useToast();
  const [project, setProject] = useState<SnapdocProject | null>(null);
  const [loading, setLoading] = useState(true);
  const [captionStatus, setCaptionStatus] = useState<
    'idle' | 'generating' | 'complete' | 'error'
  >('idle');
  const [captionError, setCaptionError] = useState<string | null>(null);
  const [showRegenerateConfirm, setShowRegenerateConfirm] = useState(false);
  const [isCheckingForChanges, setIsCheckingForChanges] = useState(false);
  const [editorMode, setEditorMode] = useState<'steps' | 'checking-diff' | 'diff-review'>(
    initialMode === 'diff-review' ? 'checking-diff' : 'steps',
  );
  const [diffCheckProgress, setDiffCheckProgress] = useState({ checked: 0, total: 0 });
  const [diffCaptureProgress, setDiffCaptureProgress] = useState<DiffCaptureProgressState>(
    INITIAL_DIFF_CAPTURE_PROGRESS,
  );
  const [displayDiffCheckProgressPercent, setDisplayDiffCheckProgressPercent] = useState(0);
  const [permissionPromptCopy, setPermissionPromptCopy] = useState<string | null>(null);
  const [diffReviewItems, setDiffReviewItems] = useState<DiffReviewItem[]>([]);
  const [selectedReviewStepId, setSelectedReviewStepId] = useState<string | null>(null);
  const [diffUndoStack, setDiffUndoStack] = useState<DiffReviewSnapshot[]>([]);
  const [previewRetryStepIds, setPreviewRetryStepIds] = useState<string[]>([]);
  const projectRef = useRef<SnapdocProject | null>(null);
  const initialDiffModeAttemptedRef = useRef(false);
  const diffCheckStartedAtRef = useRef<number | null>(null);
  const diffCheckRunIdRef = useRef(0);

  const projectId = params.projectId ?? null;

  const loadProject = useCallback(async () => {
    if (!projectId) {
      setProject(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    const loadedProject = await getProject(projectId);
    setProject(loadedProject);
    projectRef.current = loadedProject;
    setLoading(false);

    // If any steps still have no AI caption and we haven't received a
    // CAPTION_PROGRESS message yet, show skeletons immediately so there
    // is no flash from fallback text → AI caption.
    if (loadedProject?.steps.some((s) => s.caption === null)) {
      setCaptionStatus((prev) => (prev === 'idle' ? 'generating' : prev));
    }
  }, [projectId]);

  useEffect(() => {
    void loadProject();
  }, [loadProject]);

  useEffect(() => {
    const handleMessage = (message: unknown): void => {
      if (
        typeof message !== 'object' ||
        message === null ||
        !('type' in message) ||
        message.type !== 'CAPTION_PROGRESS' ||
        !('payload' in message) ||
        !isCaptionProgressPayload(message.payload, projectId)
      ) {
        return;
      }

      const payload = message.payload;
      setCaptionStatus(payload.status);
      setCaptionError(payload.error ?? null);

      if (payload.status === 'complete') {
        setIsCheckingForChanges(false);
        void loadProject();
      }
    };

    browser.runtime.onMessage.addListener(handleMessage);
    return () => {
      browser.runtime.onMessage.removeListener(handleMessage);
    };
  }, [loadProject, projectId]);

  useEffect(() => {
    const handleDiffCaptureProgress = (message: unknown): void => {
      if (
        typeof message !== 'object' ||
        message === null ||
        !('type' in message) ||
        (message as { type: string }).type !== 'DIFF_CAPTURE_PROGRESS' ||
        !('payload' in message)
      ) {
        return;
      }

      const payload = (
        message as {
          payload: {
            projectId: string;
            phase: DiffCaptureProgressPhase;
            completedSteps: number;
            totalSteps: number;
            currentUrl: string | null;
            error?: string;
          };
        }
      ).payload;

      if (payload.projectId !== projectId) {
        return;
      }

      setDiffCaptureProgress({
        phase: payload.phase,
        completedSteps: payload.completedSteps,
        totalSteps: payload.totalSteps,
        currentUrl: payload.currentUrl,
        error: payload.error ?? null,
      });

      if (payload.phase === 'capturing') {
        const capturePercent =
          payload.totalSteps === 0
            ? 95
            : 70 + (payload.completedSteps / payload.totalSteps) * 25;
        setDisplayDiffCheckProgressPercent((current) => Math.max(current, capturePercent));
      }

      if (payload.phase === 'restoring') {
        setDisplayDiffCheckProgressPercent((current) => Math.max(current, 97));
      }
    };

    browser.runtime.onMessage.addListener(handleDiffCaptureProgress);
    return () => {
      browser.runtime.onMessage.removeListener(handleDiffCaptureProgress);
    };
  }, [projectId]);

  async function persistTitle(nextTitle: string): Promise<void> {
    if (!projectId) {
      return;
    }

    await renameProject(projectId, nextTitle);
    await loadProject();
  }

  async function markProjectAsExported(): Promise<void> {
    if (!projectRef.current) {
      return;
    }

    const exportedProject = {
      ...projectRef.current,
      status: 'exported' as const,
    };

    setProject(exportedProject);
    projectRef.current = exportedProject;
    await updateProject(exportedProject);
  }

  async function persistStepUpdate(
    stepId: string,
    patch: StepCardStepPatch,
  ): Promise<void> {
    if (!projectRef.current) {
      return;
    }

    const previousProject = projectRef.current;
    const nextProject = applyStepPatch(previousProject, stepId, patch);

    setProject(nextProject);
    projectRef.current = nextProject;

    try {
      await updateProject(nextProject);
    } catch (error) {
      setProject(previousProject);
      projectRef.current = previousProject;
      toast.error(error instanceof Error ? error.message : 'Failed to save step changes');
    }
  }

  async function persistSteps(nextSteps: CapturedStep[]): Promise<void> {
    if (!projectRef.current) {
      return;
    }

    const previousProject = projectRef.current;
    const nextProject = {
      ...previousProject,
      steps: nextSteps,
      updatedAt: Date.now(),
      status: 'editing' as const,
    };

    setProject(nextProject);
    projectRef.current = nextProject;

    try {
      await updateProject(nextProject);
    } catch (error) {
      setProject(previousProject);
      projectRef.current = previousProject;
      toast.error(error instanceof Error ? error.message : 'Failed to save step changes');
    }
  }

  async function handleStepsReorder(nextSteps: CapturedStep[]): Promise<void> {
    await persistSteps(nextSteps);
  }

  async function handleAddStep(): Promise<void> {
    if (!projectRef.current) {
      return;
    }

    const nextStep = buildBlankStep(projectRef.current.steps, projectRef.current.name);
    const nextSteps = reindexSteps([...projectRef.current.steps, nextStep]);

    await persistSteps(nextSteps);
  }

  async function restoreDeletedStep(
    deletedStep: CapturedStep,
    index: number,
  ): Promise<void> {
    if (!projectRef.current) {
      return;
    }

    const nextSteps = [...projectRef.current.steps];
    nextSteps.splice(Math.min(index, nextSteps.length), 0, deletedStep);
    await persistSteps(reindexSteps(nextSteps));
  }

  async function handleDeleteStep(stepId: string): Promise<void> {
    if (!projectRef.current) {
      return;
    }

    const deleteIndex = projectRef.current.steps.findIndex((step) => step.id === stepId);

    if (deleteIndex === -1) {
      return;
    }

    const deletedStep = projectRef.current.steps[deleteIndex];
    const nextSteps = reindexSteps(
      projectRef.current.steps.filter((step) => step.id !== stepId),
    );

    await persistSteps(nextSteps);
    toast.action(`Step ${deleteIndex + 1} deleted`, {
      undo: () => {
        void restoreDeletedStep(deletedStep, deleteIndex);
      },
    });
  }

  async function handleRegenerateCaptions(): Promise<void> {
    if (!projectId) {
      return;
    }

    setShowRegenerateConfirm(false);
    setCaptionStatus('generating');
    setCaptionError(null);
    await browser.runtime.sendMessage({
      type: 'GENERATE_CAPTIONS',
      payload: { projectId },
    });
  }

  const diffSummary = buildDiffReviewSummary(diffReviewItems);
  const unavailablePreviewStepIds = getUnavailablePreviewStepIds(diffReviewItems);
  const isRetryingPreviewCapture = previewRetryStepIds.length > 0;
  const isAcceptAllBlocked = hasAcceptAllPreviewGap(diffReviewItems);
  const isApplyBlocked = hasAcceptedPreviewGap(diffReviewItems);
  const diffCapturePhaseLabel = getPreviewCapturePhaseLabel(diffCaptureProgress.phase);

  const startDiffReview = useCallback(async () => {
    if (!projectId) {
      return;
    }

    const runId = diffCheckRunIdRef.current + 1;
    diffCheckRunIdRef.current = runId;
    diffCheckStartedAtRef.current = Date.now();
    setIsCheckingForChanges(true);
    setEditorMode('checking-diff');
    setDiffCheckProgress({ checked: 0, total: 0 });
    setDiffCaptureProgress(INITIAL_DIFF_CAPTURE_PROGRESS);
    setDisplayDiffCheckProgressPercent(getDiffCheckInProgressPercent(0, 0));

    try {
      const checked = await runDiffReviewCheck(projectId, {
        onProgress: (checkedCount, total) => {
          if (diffCheckRunIdRef.current !== runId) {
            return;
          }

          setDiffCheckProgress({ checked: checkedCount, total });
          setDiffCaptureProgress((current) => ({
            ...current,
            phase: 'comparing',
          }));
          setDisplayDiffCheckProgressPercent((current) =>
            Math.max(current, getDiffCheckInProgressPercent(checkedCount, total)),
          );
        },
        onPermissionPrompt: setPermissionPromptCopy,
      });

      await settleDiffCheckProgress(
        diffCheckStartedAtRef.current ?? Date.now(),
        (value) => {
          if (diffCheckRunIdRef.current === runId) {
            setDisplayDiffCheckProgressPercent(value);
          }
        },
      );

      if (diffCheckRunIdRef.current !== runId) {
        return;
      }

      const firstReviewable =
        checked.items.find((item) => item.status !== 'unchanged')?.stepId ?? null;

      setProject(checked.project);
      projectRef.current = checked.project;
      setDiffReviewItems(checked.items);
      setSelectedReviewStepId(firstReviewable);
      setDiffUndoStack([]);
      setDiffCaptureProgress(INITIAL_DIFF_CAPTURE_PROGRESS);
      setEditorMode('diff-review');
    } catch (error) {
      if (diffCheckRunIdRef.current !== runId) {
        return;
      }

      setDiffCaptureProgress(INITIAL_DIFF_CAPTURE_PROGRESS);
      setEditorMode('steps');
      setDisplayDiffCheckProgressPercent(0);
      toast.error(getDiffReviewErrorMessage(error));
    } finally {
      if (diffCheckRunIdRef.current === runId) {
        setIsCheckingForChanges(false);
        setPermissionPromptCopy(null);
        diffCheckStartedAtRef.current = null;
      }
    }
  }, [projectId, toast]);

  useEffect(() => {
    if (
      initialMode !== 'diff-review' ||
      loading ||
      !projectId ||
      initialDiffModeAttemptedRef.current
    ) {
      return;
    }

    initialDiffModeAttemptedRef.current = true;
    void startDiffReview();
  }, [initialMode, loading, projectId, startDiffReview]);

  function pushDiffSnapshot() {
    setDiffUndoStack((current) =>
      [...current, createSnapshot(diffReviewItems, selectedReviewStepId)].slice(-10),
    );
  }

  function applyDecision(stepId: string, decision: DiffReviewDecision) {
    pushDiffSnapshot();
    setDiffReviewItems((current) =>
      current.map((item) =>
        item.stepId === stepId ? applyReviewDecision(item, decision) : item,
      ),
    );
  }

  function handleAccept(stepId: string) {
    const item = diffReviewItems.find((candidate) => candidate.stepId === stepId);
    if (!item) {
      return;
    }

    applyDecision(stepId, getAcceptDecision(item.status));
    toast.action('Change accepted', {
      undo: () => {
        setDiffUndoStack((current) => {
          const snapshot = current[current.length - 1];
          if (!snapshot) {
            return current;
          }

          setDiffReviewItems(snapshot.items);
          setSelectedReviewStepId(snapshot.selectedReviewStepId);
          return current.slice(0, -1);
        });
      },
    });
  }

  function handleReject(stepId: string) {
    const item = diffReviewItems.find((candidate) => candidate.stepId === stepId);
    if (!item) {
      return;
    }

    applyDecision(stepId, getRejectDecision(item.status));
    toast.action('Change rejected', {
      undo: () => {
        setDiffUndoStack((current) => {
          const snapshot = current[current.length - 1];
          if (!snapshot) {
            return current;
          }

          setDiffReviewItems(snapshot.items);
          setSelectedReviewStepId(snapshot.selectedReviewStepId);
          return current.slice(0, -1);
        });
      },
    });
  }

  async function retryDiffReviewPreviewCapture(stepIds?: string[]): Promise<void> {
    if (!projectId) {
      return;
    }

    const targetStepIds = stepIds ?? getUnavailablePreviewStepIds(diffReviewItems);
    if (targetStepIds.length === 0) {
      return;
    }

    const pendingItems = markDiffReviewItemsPendingPreviewCapture(diffReviewItems, targetStepIds);
    setDiffReviewItems(pendingItems);
    setPreviewRetryStepIds(targetStepIds);
    setDiffCaptureProgress({
      phase: 'capturing',
      completedSteps: 0,
      totalSteps: targetStepIds.length,
      currentUrl: null,
      error: null,
    });

    try {
      const updatedItems = await captureDiffReviewPreviews(projectId, pendingItems, {
        stepIds: targetStepIds,
      });
      setDiffReviewItems(updatedItems);

      const failedStepIds = getUnavailablePreviewStepIds(
        updatedItems.filter((item) => targetStepIds.includes(item.stepId)),
      );

      if (failedStepIds.length > 0) {
        toast.error(
          failedStepIds.length === 1
            ? 'One screenshot is still unavailable.'
            : `${failedStepIds.length} screenshots are still unavailable.`,
        );
      } else {
        toast.success(
          targetStepIds.length === 1
            ? 'Screenshot updated'
            : `${targetStepIds.length} screenshots updated`,
        );
      }
    } catch (error) {
      toast.error(getDiffReviewErrorMessage(error));
    } finally {
      setPreviewRetryStepIds([]);
      setDiffCaptureProgress(INITIAL_DIFF_CAPTURE_PROGRESS);
    }
  }

  function resetDiffReviewState(): void {
    setDiffReviewItems([]);
    setSelectedReviewStepId(null);
    setDiffUndoStack([]);
    setPreviewRetryStepIds([]);
    setDiffCaptureProgress(INITIAL_DIFF_CAPTURE_PROGRESS);
  }

  function exitDiffReview(): void {
    resetDiffReviewState();
    setEditorMode('steps');
    setIsCheckingForChanges(false);
  }

  function restoreDiffReviewSnapshot(snapshot: DiffReviewSnapshot): void {
    setDiffReviewItems(snapshot.items);
    setSelectedReviewStepId(snapshot.selectedReviewStepId);
    setDiffUndoStack([]);
    setEditorMode('diff-review');
    setIsCheckingForChanges(false);
  }

  async function persistCommittedDiffProject(nextProject: SnapdocProject): Promise<void> {
    await updateProject(nextProject);
  }

  function finalizeCommittedDiffProject(nextProject: SnapdocProject): void {
    setProject(nextProject);
    projectRef.current = nextProject;
    resetDiffReviewState();
    setEditorMode('steps');
    setIsCheckingForChanges(false);
  }

  async function restoreCommittedDiffProject(
    originalProject: SnapdocProject,
  ): Promise<void> {
    try {
      await updateProject(originalProject);
      setProject(originalProject);
      projectRef.current = originalProject;
      resetDiffReviewState();
      setEditorMode('steps');
      setIsCheckingForChanges(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to restore guide changes');
    }
  }

  async function handleAcceptAll(): Promise<void> {
    if (!projectRef.current) {
      return;
    }

    const originalProject = projectRef.current;
    const originalEditorSteps = projectRef.current.steps;
    const acceptedItems = applyBulkDecision(diffReviewItems, 'accept');
    if (hasAcceptAllPreviewGap(acceptedItems)) {
      toast.error('Capture the updated screenshots before applying all changes.');
      return;
    }
    const { nextProject } = buildAppliedDiffReviewProject(
      originalProject,
      originalEditorSteps,
      acceptedItems,
    );

    try {
      await commitDiffReviewResult({
        originalProject,
        originalEditorSteps,
        nextProject,
        persistProject: persistCommittedDiffProject,
        finalizeCommit: finalizeCommittedDiffProject,
        showUndoToast: (message, undo) => {
          toast.action(message, { undo });
        },
        toastMessage: 'All changes applied',
        onUndo: async ({ originalProject: previousProject }) => {
          await restoreCommittedDiffProject(previousProject);
        },
      });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to apply guide changes');
    }
  }

  function handleRejectAll(): void {
    const snapshot = createSnapshot(diffReviewItems, selectedReviewStepId);
    exitDiffReview();
    toast.action('All changes rejected', {
      undo: () => {
        restoreDiffReviewSnapshot(snapshot);
      },
    });
  }

  async function handleApplyChanges(): Promise<void> {
    if (!projectRef.current) {
      return;
    }

    const originalProject = projectRef.current;
    const originalEditorSteps = projectRef.current.steps;
    if (hasAcceptedPreviewGap(diffReviewItems)) {
      toast.error('Accepted changes still need updated screenshots before they can be applied.');
      return;
    }
    const { nextProject, appliedCount } = buildAppliedDiffReviewProject(
      originalProject,
      originalEditorSteps,
      diffReviewItems,
    );

    try {
      await commitDiffReviewResult({
        originalProject,
        originalEditorSteps,
        nextProject,
        persistProject: persistCommittedDiffProject,
        finalizeCommit: finalizeCommittedDiffProject,
        showUndoToast: (message, undo) => {
          toast.action(message, { undo });
        },
        toastMessage: formatAppliedReviewChangesMessage(appliedCount),
        onUndo: async ({ originalProject: previousProject }) => {
          await restoreCommittedDiffProject(previousProject);
        },
      });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to apply guide changes');
    }
  }

  function handleCancelDiffReview(): void {
    exitDiffReview();
  }

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50 px-6 text-sm text-gray-500">
        Loading guide...
      </div>
    );
  }

  if (!project) {
    return (
      <div className="min-h-screen bg-gray-50 px-4 py-8">
        <div className="mx-auto max-w-[960px]">
          <EmptyState
            title="Project not found"
            description="The selected guide could not be loaded. Return to the library and choose another project."
            action={{
              label: 'Back to Library',
              onClick: () => {
                navigateTo('library');
              },
            }}
          />
        </div>
      </div>
    );
  }

  const guide: SnapdocEditorGuide = {
    title: project.name,
    steps: project.steps,
    capturedAt: new Date(project.createdAt),
  };

  return (
    <>
      <SnapdocEditor
        guide={guide}
        onTitleSave={(title) => persistTitle(title)}
        onStepUpdate={(stepId, patch) => {
          void persistStepUpdate(stepId, patch);
        }}
        onStepsReorder={handleStepsReorder}
        onDeleteStep={handleDeleteStep}
        onCheckForChanges={() => {
          void startDiffReview();
        }}
        onRegenerateCaptions={() => {
          setShowRegenerateConfirm(true);
        }}
        onAddStep={handleAddStep}
        checkForChangesDisabled={!projectId || project.steps.length === 0 || editorMode !== 'steps'}
        isCheckingForChanges={isCheckingForChanges}
        regenerateDisabled={project.steps.length === 0 || editorMode !== 'steps'}
        addStepDisabled={editorMode !== 'steps'}
        isRegeneratingCaptions={captionStatus === 'generating'}
        emptyStateAction={{
          label: 'Open Side Panel',
          onClick: () => {
            navigateTo('library');
          },
        }}
        content={
          editorMode === 'checking-diff' ? (
            <section className="space-y-4 rounded-[24px] border border-[var(--snapdoc-border)] bg-white p-5 shadow-[var(--snapdoc-shadow-card)]">
              <div>
                <h2 className="snap-type-guide-title">Checking for changes</h2>
                <p className="mt-2 text-[13px] text-[var(--snapdoc-text-secondary)]">
                  Snapdoc is comparing your saved guide against the current UI.
                </p>
                <p className="mt-1 snap-type-url">
                  {diffCaptureProgress.phase === 'comparing'
                    ? `Checking URL ${Math.max(diffCheckProgress.checked, 0)} of ${diffCheckProgress.total || guide.steps.length}`
                    : `${diffCapturePhaseLabel} ${Math.min(diffCaptureProgress.completedSteps, diffCaptureProgress.totalSteps)} of ${diffCaptureProgress.totalSteps}`}
                </p>
                {diffCaptureProgress.phase !== 'comparing' && diffCaptureProgress.currentUrl ? (
                  <p className="mt-1 break-all text-[13px] text-[var(--snapdoc-text-secondary)]">
                    {diffCaptureProgress.currentUrl}
                  </p>
                ) : null}
                {permissionPromptCopy ? (
                  <p className="mt-3 rounded-[12px] bg-blue-50 px-4 py-3 text-[13px] text-blue-800">
                    {permissionPromptCopy}
                  </p>
                ) : null}
                {diffCaptureProgress.error ? (
                  <p className="mt-3 rounded-[12px] bg-amber-50 px-4 py-3 text-[13px] text-amber-800">
                    {diffCaptureProgress.error}
                  </p>
                ) : null}
              </div>

              <div className="h-2 overflow-hidden rounded-full bg-[var(--snapdoc-page-bg)]">
                <div
                  className="h-full rounded-full bg-[var(--snapdoc-accent)] transition-[width] duration-300 ease-out"
                  style={{
                    width: `${displayDiffCheckProgressPercent}%`,
                  }}
                />
              </div>
            </section>
          ) : editorMode === 'diff-review' ? (
            <DiffReviewView
              items={diffReviewItems}
              summary={diffSummary}
              selectedReviewStepId={selectedReviewStepId}
              onSelectedReviewStepChange={setSelectedReviewStepId}
              onAccept={handleAccept}
              onReject={handleReject}
              onAcceptAll={() => {
                void handleAcceptAll();
              }}
              onRejectAll={() => {
                handleRejectAll();
              }}
              onUndo={() => {
                setDiffUndoStack((current) => {
                  const snapshot = current[current.length - 1];
                  if (!snapshot) {
                    return current;
                  }

                  setDiffReviewItems(snapshot.items);
                  setSelectedReviewStepId(snapshot.selectedReviewStepId);
                  return current.slice(0, -1);
                });
              }}
              onApplyChanges={() => {
                void handleApplyChanges();
              }}
              onRetryAllScreenshots={
                unavailablePreviewStepIds.length > 0
                  ? () => {
                      void retryDiffReviewPreviewCapture();
                    }
                  : undefined
              }
              onRetryStepScreenshot={(stepId) => {
                void retryDiffReviewPreviewCapture([stepId]);
              }}
              disableAcceptAll={isAcceptAllBlocked || isRetryingPreviewCapture}
              disableApplyChanges={isApplyBlocked || isRetryingPreviewCapture}
              isRetryingScreenshots={isRetryingPreviewCapture}
              onCancel={handleCancelDiffReview}
            />
          ) : undefined
        }
        notice={
          captionError ? (
            <div className="rounded-[10px] border border-amber-200 bg-amber-50 px-4 py-3 text-[13px] text-amber-900">
              {captionError}
            </div>
          ) : null
        }
        exportAction={
          <ExportMenu
            project={project}
            triggerLabel="Export"
            exportingLabel="Exporting..."
            disabled={project.steps.length === 0}
            triggerClassName="snap-focus-ring snap-primary-button inline-flex min-h-9 items-center justify-center rounded-lg bg-[#2563EB] px-4 text-[13px] font-semibold text-white disabled:cursor-not-allowed disabled:opacity-40"
            onExportMessage={(message, isError) => {
              if (isError) {
                toast.error(`Export failed: ${message}`);
                return;
              }

              toast.success(message);
            }}
            onExportSuccess={() => {
              void markProjectAsExported();
            }}
          />
        }
      />

      <ConfirmDialog
        open={showRegenerateConfirm}
        title="Replace existing captions?"
        description="Regenerating captions will overwrite the current generated text. Manual edits should be reviewed afterward."
        confirmLabel="Regenerate captions"
        onCancel={() => {
          setShowRegenerateConfirm(false);
        }}
        onConfirm={() => {
          void handleRegenerateCaptions();
        }}
      />
    </>
  );
}
