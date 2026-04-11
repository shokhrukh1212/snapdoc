import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import {
  applyReviewDecision,
  buildDiffReviewSummary,
  getAcceptDecision,
  getNextReviewableStepId,
  getRejectDecision,
} from '../../../lib/diff-review';
import {
  applyBulkDecision,
  buildAppliedDiffReviewProject,
  commitDiffReviewResult,
  formatAppliedReviewChangesMessage,
} from '../../../lib/diff-review-commit';
import {
  getDiffCheckInProgressPercent,
  settleDiffCheckProgress,
} from '../../../lib/diff-check-progress';
import {
  captureDiffReviewPreviews,
  getDiffReviewErrorMessage,
  markDiffReviewItemsPendingPreviewCapture,
  runDiffReviewCheck as loadDiffReviewCheck,
} from '../../../lib/diff-review-check';
import { getProjectSourceDomain } from '../../../lib/project-metadata';
import { getDefaultTargetElement, getResolvedCaption } from '../../../lib/step-editor';
import { getProject } from '../../../lib/storage';
import type {
  DiffCaptureProgressPhase,
  DiffReviewDecision,
  DiffReviewItem,
} from '../../../types/diff';
import type { BoundingRect, CapturedStep, SnapdocProject } from '../../../types/step';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { DiffReviewView } from '../components/DiffReviewView';
import { EmptyState } from '../components/EmptyState';
import { ExportMenu } from '../components/ExportMenu';
import { KeyboardShortcutsModal } from '../components/KeyboardShortcutsModal';
import { NavHeader } from '../components/NavHeader';
import { StepList } from '../components/StepList';
import type { StepCardStepPatch } from '../components/StepCard';
import { useNavigation } from '../context/NavigationContext';
import { useEditorShortcuts } from '../hooks/useEditorShortcuts';
import { useProjects } from '../hooks/useProjects';
import { useToast } from '../hooks/useToast';

const DELETE_ANIMATION_MS = 200;
const HINT_TIMEOUT_MS = 5000;
const MAX_UNDO_ENTRIES = 10;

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

type HistoryEntry =
  | {
      type: 'reorder';
      previousSteps: CapturedStep[];
      nextSteps: CapturedStep[];
    }
  | {
      type: 'delete';
      step: CapturedStep;
      index: number;
    }
  | {
      type: 'caption-edit';
      stepId: string;
      previousUserEditedCaption: string | null;
      nextUserEditedCaption: string | null;
    };

interface EditorState {
  steps: CapturedStep[];
  expandedStepId: string | null;
  selectedStepId: string | null;
  insertionMode: boolean;
  deletingStepId: string | null;
  activeDragId: string | null;
  dropIndicatorIndex: number | null;
  undoStack: HistoryEntry[];
  redoStack: HistoryEntry[];
  pendingDeleteConfirmStepId: string | null;
  focusInstructionStepId: string | null;
  showShortcutsHelp: boolean;
  showKeyboardHint: boolean;
  editRequestToken: number;
}

type EditorAction =
  | { type: 'load'; steps: CapturedStep[] }
  | { type: 'setExpandedStepId'; stepId: string | null }
  | { type: 'setSelectedStepId'; stepId: string | null }
  | { type: 'toggleInsertionMode' }
  | { type: 'setInsertionMode'; value: boolean }
  | { type: 'markDeleting'; stepId: string | null }
  | { type: 'setPendingDeleteConfirmStepId'; stepId: string | null }
  | { type: 'setDragState'; activeDragId: string | null; dropIndicatorIndex: number | null }
  | { type: 'setShowShortcutsHelp'; value: boolean }
  | { type: 'setShowKeyboardHint'; value: boolean }
  | { type: 'requestCaptionEdit' }
  | {
      type: 'commitReorder';
      previousSteps: CapturedStep[];
      nextSteps: CapturedStep[];
    }
  | {
      type: 'commitDelete';
      stepId: string;
      deletedStep: CapturedStep;
      deletedIndex: number;
    }
  | {
      type: 'insertStep';
      step: CapturedStep;
      index: number;
    }
  | {
      type: 'applyStepPatch';
      stepId: string;
      patch: StepCardStepPatch;
      undoEntry?: HistoryEntry;
      clearRedo?: boolean;
    }
  | { type: 'clearFocusInstructionStepId' }
  | { type: 'undo' }
  | { type: 'redo' };

const EMPTY_BOUNDING_RECT: BoundingRect = {
  top: 0,
  left: 0,
  width: 0,
  height: 0,
  right: 0,
  bottom: 0,
};

const INITIAL_EDITOR_STATE: EditorState = {
  steps: [],
  expandedStepId: null,
  selectedStepId: null,
  insertionMode: false,
  deletingStepId: null,
  activeDragId: null,
  dropIndicatorIndex: null,
  undoStack: [],
  redoStack: [],
  pendingDeleteConfirmStepId: null,
  focusInstructionStepId: null,
  showShortcutsHelp: false,
  showKeyboardHint: true,
  editRequestToken: 0,
};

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

function trimOrNull(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

function reindexSteps(steps: CapturedStep[]): CapturedStep[] {
  return steps.map((step, index) => ({
    ...step,
    index,
  }));
}

function pushHistory(stack: HistoryEntry[], entry: HistoryEntry): HistoryEntry[] {
  return [...stack, entry].slice(-MAX_UNDO_ENTRIES);
}

function getSelectionAfterRemoval(
  steps: CapturedStep[],
  removedIndex: number,
): string | null {
  if (steps.length === 0) {
    return null;
  }

  return steps[removedIndex]?.id ?? steps[removedIndex - 1]?.id ?? null;
}

function applyStepPatch(step: CapturedStep, patch: StepCardStepPatch): CapturedStep {
  const nextCaption = trimOrNull(patch.userEditedCaption);
  const nextStepType = trimOrNull(patch.userEditedStepType ?? null);
  const nextTargetElement = trimOrNull(patch.userEditedTargetElement);
  const nextNotes = trimOrNull(patch.userNotes);

  return {
    ...step,
    userEditedCaption:
      patch.userEditedCaption === undefined
        ? step.userEditedCaption
        : nextCaption && nextCaption !== trimOrNull(step.caption)
          ? nextCaption
          : null,
    userEditedStepType:
      patch.userEditedStepType === undefined
        ? step.userEditedStepType
        : nextStepType && nextStepType !== step.stepType
          ? patch.userEditedStepType ?? null
          : null,
    userEditedTargetElement:
      patch.userEditedTargetElement === undefined
        ? step.userEditedTargetElement
        : nextTargetElement && nextTargetElement !== getDefaultTargetElement(step)
          ? nextTargetElement
          : null,
    userNotes:
      patch.userNotes === undefined
        ? step.userNotes
        : nextNotes,
    screenshotDataUrl:
      patch.screenshotDataUrl === undefined
        ? step.screenshotDataUrl
        : patch.screenshotDataUrl,
    croppedScreenshotDataUrl:
      patch.croppedScreenshotDataUrl === undefined
        ? step.croppedScreenshotDataUrl
        : patch.croppedScreenshotDataUrl,
    annotationApplied:
      patch.annotationApplied === undefined
        ? step.annotationApplied
        : patch.annotationApplied,
  };
}

function hasManualEdits(step: CapturedStep): boolean {
  return Boolean(
    trimOrNull(step.userEditedCaption) ??
      trimOrNull(step.userEditedStepType) ??
      trimOrNull(step.userEditedTargetElement) ??
      trimOrNull(step.userNotes),
  );
}

function buildBlankStep(
  steps: CapturedStep[],
  projectName: string,
  index: number,
): CapturedStep {
  const fallbackStep = steps[index - 1] ?? steps[index] ?? null;

  return {
    id: crypto.randomUUID(),
    index,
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

function editorReducer(state: EditorState, action: EditorAction): EditorState {
  switch (action.type) {
    case 'load':
      return {
        ...INITIAL_EDITOR_STATE,
        steps: action.steps,
        selectedStepId: action.steps[0]?.id ?? null,
      };

    case 'setExpandedStepId':
      return {
        ...state,
        expandedStepId: action.stepId,
        selectedStepId: action.stepId ?? state.selectedStepId,
      };

    case 'setSelectedStepId':
      return {
        ...state,
        selectedStepId: action.stepId,
      };

    case 'toggleInsertionMode':
      return {
        ...state,
        insertionMode: !state.insertionMode,
        dropIndicatorIndex: null,
      };

    case 'setInsertionMode':
      return {
        ...state,
        insertionMode: action.value,
      };

    case 'markDeleting':
      return {
        ...state,
        deletingStepId: action.stepId,
        expandedStepId:
          state.expandedStepId === action.stepId ? null : state.expandedStepId,
      };

    case 'setPendingDeleteConfirmStepId':
      return {
        ...state,
        pendingDeleteConfirmStepId: action.stepId,
      };

    case 'setDragState':
      return {
        ...state,
        activeDragId: action.activeDragId,
        dropIndicatorIndex: action.dropIndicatorIndex,
      };

    case 'setShowShortcutsHelp':
      return {
        ...state,
        showShortcutsHelp: action.value,
      };

    case 'setShowKeyboardHint':
      return {
        ...state,
        showKeyboardHint: action.value,
      };

    case 'requestCaptionEdit':
      return {
        ...state,
        editRequestToken: state.editRequestToken + 1,
      };

    case 'commitReorder':
      return {
        ...state,
        steps: reindexSteps(action.nextSteps),
        activeDragId: null,
        dropIndicatorIndex: null,
        insertionMode: false,
        undoStack: pushHistory(state.undoStack, {
          type: 'reorder',
          previousSteps: action.previousSteps,
          nextSteps: action.nextSteps,
        }),
        redoStack: [],
      };

    case 'commitDelete': {
      const nextSteps = reindexSteps(
        state.steps.filter((step) => step.id !== action.stepId),
      );

      return {
        ...state,
        steps: nextSteps,
        deletingStepId: null,
        pendingDeleteConfirmStepId: null,
        selectedStepId:
          state.selectedStepId === action.stepId
            ? getSelectionAfterRemoval(nextSteps, action.deletedIndex)
            : state.selectedStepId,
        undoStack: pushHistory(state.undoStack, {
          type: 'delete',
          step: action.deletedStep,
          index: action.deletedIndex,
        }),
        redoStack: [],
      };
    }

    case 'insertStep': {
      const insertedSteps = [...state.steps];
      insertedSteps.splice(action.index, 0, action.step);

      return {
        ...state,
        steps: reindexSteps(insertedSteps),
        expandedStepId: action.step.id,
        selectedStepId: action.step.id,
        insertionMode: false,
        focusInstructionStepId: action.step.id,
        redoStack: [],
      };
    }

    case 'applyStepPatch': {
      const nextSteps = state.steps.map((step) =>
        step.id === action.stepId ? applyStepPatch(step, action.patch) : step,
      );

      return {
        ...state,
        steps: nextSteps,
        undoStack: action.undoEntry
          ? pushHistory(state.undoStack, action.undoEntry)
          : state.undoStack,
        redoStack: action.clearRedo ? [] : state.redoStack,
      };
    }

    case 'clearFocusInstructionStepId':
      return {
        ...state,
        focusInstructionStepId: null,
      };

    case 'undo': {
      const entry = state.undoStack[state.undoStack.length - 1];

      if (!entry) {
        return state;
      }

      const nextUndoStack = state.undoStack.slice(0, -1);
      const nextRedoStack = pushHistory(state.redoStack, entry);

      if (entry.type === 'reorder') {
        return {
          ...state,
          steps: reindexSteps(entry.previousSteps),
          activeDragId: null,
          dropIndicatorIndex: null,
          undoStack: nextUndoStack,
          redoStack: nextRedoStack,
        };
      }

      if (entry.type === 'delete') {
        const restoredSteps = [...state.steps];
        restoredSteps.splice(entry.index, 0, entry.step);

        return {
          ...state,
          steps: reindexSteps(restoredSteps),
          selectedStepId: entry.step.id,
          undoStack: nextUndoStack,
          redoStack: nextRedoStack,
        };
      }

      return {
        ...state,
        steps: state.steps.map((step) =>
          step.id === entry.stepId
            ? {
                ...step,
                userEditedCaption: entry.previousUserEditedCaption,
              }
            : step,
        ),
        selectedStepId: entry.stepId,
        undoStack: nextUndoStack,
        redoStack: nextRedoStack,
      };
    }

    case 'redo': {
      const entry = state.redoStack[state.redoStack.length - 1];

      if (!entry) {
        return state;
      }

      const nextRedoStack = state.redoStack.slice(0, -1);
      const nextUndoStack = pushHistory(state.undoStack, entry);

      if (entry.type === 'reorder') {
        return {
          ...state,
          steps: reindexSteps(entry.nextSteps),
          undoStack: nextUndoStack,
          redoStack: nextRedoStack,
        };
      }

      if (entry.type === 'delete') {
        const remainingSteps = reindexSteps(
          state.steps.filter((step) => step.id !== entry.step.id),
        );

        return {
          ...state,
          steps: remainingSteps,
          selectedStepId: getSelectionAfterRemoval(remainingSteps, entry.index),
          undoStack: nextUndoStack,
          redoStack: nextRedoStack,
        };
      }

      return {
        ...state,
        steps: state.steps.map((step) =>
          step.id === entry.stepId
            ? {
                ...step,
                userEditedCaption: entry.nextUserEditedCaption,
              }
            : step,
        ),
        selectedStepId: entry.stepId,
        undoStack: nextUndoStack,
        redoStack: nextRedoStack,
      };
    }

    default:
      return state;
  }
}

interface DiffReviewSnapshot {
  items: DiffReviewItem[];
  selectedReviewStepId: string | null;
}

interface DiffReviewState extends DiffReviewSnapshot {
  undoStack: DiffReviewSnapshot[];
}

interface DiffCaptureProgressState {
  phase: DiffCaptureProgressPhase;
  completedSteps: number;
  totalSteps: number;
  currentUrl: string | null;
  error: string | null;
}

type DiffReviewAction =
  | { type: 'load'; items: DiffReviewItem[] }
  | { type: 'setItems'; items: DiffReviewItem[] }
  | { type: 'restoreSnapshot'; snapshot: DiffReviewSnapshot }
  | { type: 'setSelectedReviewStepId'; stepId: string | null }
  | {
      type: 'applyDecision';
      stepId: string;
      decision: DiffReviewDecision;
      snapshot: DiffReviewSnapshot;
    }
  | { type: 'undo' }
  | { type: 'reset' };

const INITIAL_DIFF_REVIEW_STATE: DiffReviewState = {
  items: [],
  selectedReviewStepId: null,
  undoStack: [],
};

const INITIAL_DIFF_CAPTURE_PROGRESS: DiffCaptureProgressState = {
  phase: 'comparing',
  completedSteps: 0,
  totalSteps: 0,
  currentUrl: null,
  error: null,
};

function createDiffReviewSnapshot(state: DiffReviewState): DiffReviewSnapshot {
  return {
    items: state.items,
    selectedReviewStepId: state.selectedReviewStepId,
  };
}

function diffReviewReducer(
  state: DiffReviewState,
  action: DiffReviewAction,
): DiffReviewState {
  switch (action.type) {
    case 'load':
      return {
        items: action.items,
        selectedReviewStepId: getNextReviewableStepId(action.items, null, 'next'),
        undoStack: [],
      };

    case 'setItems': {
      const selectedItem = action.items.find(
        (item) => item.stepId === state.selectedReviewStepId,
      );

      return {
        ...state,
        items: action.items,
        selectedReviewStepId: selectedItem && isReviewableItem(selectedItem)
          ? state.selectedReviewStepId
          : getNextReviewableStepId(action.items, state.selectedReviewStepId, 'next'),
      };
    }

    case 'restoreSnapshot':
      return {
        items: action.snapshot.items,
        selectedReviewStepId: action.snapshot.selectedReviewStepId,
        undoStack: [],
      };

    case 'setSelectedReviewStepId':
      return {
        ...state,
        selectedReviewStepId: action.stepId,
      };

    case 'applyDecision':
      return {
        items: state.items.map((item) =>
          item.stepId === action.stepId
            ? applyReviewDecision(item, action.decision)
            : item,
        ),
        selectedReviewStepId: getNextReviewableStepId(
          state.items,
          action.stepId,
          'next',
        ),
        undoStack: [...state.undoStack, action.snapshot].slice(-10),
      };

    case 'undo': {
      const snapshot = state.undoStack[state.undoStack.length - 1];
      if (!snapshot) {
        return state;
      }

      return {
        ...snapshot,
        undoStack: state.undoStack.slice(0, -1),
      };
    }

    case 'reset':
      return INITIAL_DIFF_REVIEW_STATE;

    default:
      return state;
  }
}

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

function isTypingTarget(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target instanceof HTMLInputElement ||
      target instanceof HTMLTextAreaElement ||
      target instanceof HTMLSelectElement ||
      target.isContentEditable)
  );
}

export function EditorPage({
  initialMode = 'steps',
}: {
  initialMode?: 'steps' | 'diff-review';
}) {
  const { params, navigateTo } = useNavigation();
  const { updateProject, renameProject } = useProjects();
  const toast = useToast();
  const [project, setProject] = useState<SnapdocProject | null>(null);
  const [editorState, dispatch] = useReducer(editorReducer, INITIAL_EDITOR_STATE);
  const [diffReviewState, dispatchDiffReview] = useReducer(
    diffReviewReducer,
    INITIAL_DIFF_REVIEW_STATE,
  );
  const [loading, setLoading] = useState(true);
  const [captionStatus, setCaptionStatus] = useState<
    'idle' | 'generating' | 'complete' | 'error'
  >('idle');
  const [captionError, setCaptionError] = useState<string | null>(null);
  const [titleDraft, setTitleDraft] = useState('');
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [showRegenerateConfirm, setShowRegenerateConfirm] = useState(false);
  const [isExportMenuOpen, setIsExportMenuOpen] = useState(false);
  const [isLightboxOpen, setIsLightboxOpen] = useState(false);
  const [isRecapturing, setIsRecapturing] = useState(false);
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
  const [previewRetryStepIds, setPreviewRetryStepIds] = useState<string[]>([]);
  const projectRef = useRef<SnapdocProject | null>(null);
  const editorStateRef = useRef(editorState);
  const diffReviewStateRef = useRef(diffReviewState);
  const skipNextPersistRef = useRef(false);
  const deleteTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const titleInputRef = useRef<HTMLInputElement | null>(null);
  const initialDiffModeAttemptedRef = useRef(false);
  const diffCheckStartedAtRef = useRef<number | null>(null);
  const diffCheckRunIdRef = useRef(0);

  const projectId = params.projectId ?? null;
  const steps = editorState.steps;

  useEffect(() => {
    editorStateRef.current = editorState;
  }, [editorState]);

  useEffect(() => {
    diffReviewStateRef.current = diffReviewState;
  }, [diffReviewState]);

  useEffect(() => {
    if (!isEditingTitle || !titleInputRef.current) {
      return;
    }

    const input = titleInputRef.current;
    input.focus();
    input.select();
  }, [isEditingTitle]);

  const loadProject = useCallback(async () => {
    if (!projectId) {
      setProject(null);
      skipNextPersistRef.current = true;
      dispatch({ type: 'load', steps: [] });
      setLoading(false);
      return;
    }

    setLoading(true);
    const loadedProject = await getProject(projectId);
    setProject(loadedProject);
    projectRef.current = loadedProject;
    setTitleDraft(loadedProject?.name ?? '');
    skipNextPersistRef.current = true;
    dispatch({ type: 'load', steps: loadedProject?.steps ?? [] });
    setLoading(false);

    // If any steps still have no AI caption, show skeletons immediately
    // so there is no flash from fallback text → AI caption.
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

  useEffect(() => {
    if (skipNextPersistRef.current) {
      skipNextPersistRef.current = false;
      return;
    }

    if (!projectRef.current) {
      return;
    }

    const nextProject = {
      ...projectRef.current,
      steps,
      status: 'editing' as const,
      updatedAt: Date.now(),
    };

    void updateProject(nextProject).then(() => {
      projectRef.current = nextProject;
      setProject(nextProject);
    });
  }, [steps, updateProject]);

  useEffect(() => {
    if (!editorState.showKeyboardHint) {
      return;
    }

    const timeoutId = window.setTimeout(() => {
      dispatch({ type: 'setShowKeyboardHint', value: false });
    }, HINT_TIMEOUT_MS);

    return () => {
      window.clearTimeout(timeoutId);
    };
  }, [editorState.showKeyboardHint]);

  useEffect(() => {
    return () => {
      if (deleteTimerRef.current) {
        clearTimeout(deleteTimerRef.current);
      }
    };
  }, []);

  const overlayOpen =
    showRegenerateConfirm ||
    editorState.pendingDeleteConfirmStepId !== null ||
    editorState.showShortcutsHelp ||
    isExportMenuOpen ||
    isLightboxOpen;

  const diffReviewSummary = useMemo(
    () => buildDiffReviewSummary(diffReviewState.items),
    [diffReviewState.items],
  );
  const unavailablePreviewStepIds = useMemo(
    () => getUnavailablePreviewStepIds(diffReviewState.items),
    [diffReviewState.items],
  );
  const isRetryingPreviewCapture = previewRetryStepIds.length > 0;
  const isAcceptAllBlocked = hasAcceptAllPreviewGap(diffReviewState.items);
  const isApplyBlocked = hasAcceptedPreviewGap(diffReviewState.items);
  const diffCapturePhaseLabel = getPreviewCapturePhaseLabel(diffCaptureProgress.phase);

  const runDiffReviewCheck = useCallback(async () => {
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
    setPermissionPromptCopy(null);

    try {
      const checked = await loadDiffReviewCheck(projectId, {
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

      setProject(checked.project);
      projectRef.current = checked.project;
      dispatchDiffReview({ type: 'load', items: checked.items });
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
    void runDiffReviewCheck();
  }, [initialMode, loading, projectId, runDiffReviewCheck]);

  function applyDiffDecision(stepId: string, decision: DiffReviewDecision): void {
    const snapshot = createDiffReviewSnapshot(diffReviewStateRef.current);
    dispatchDiffReview({
      type: 'applyDecision',
      stepId,
      decision,
      snapshot,
    });
  }

  function handleAcceptReviewStep(stepId: string): void {
    const item = diffReviewStateRef.current.items.find((candidate) => candidate.stepId === stepId);
    if (!item) {
      return;
    }

    applyDiffDecision(stepId, getAcceptDecision(item.status));
    toast.action('Change accepted', {
      undo: () => {
        dispatchDiffReview({ type: 'undo' });
      },
    });
  }

  function handleRejectReviewStep(stepId: string): void {
    const item = diffReviewStateRef.current.items.find((candidate) => candidate.stepId === stepId);
    if (!item) {
      return;
    }

    applyDiffDecision(stepId, getRejectDecision(item.status));
    toast.action('Change rejected', {
      undo: () => {
        dispatchDiffReview({ type: 'undo' });
      },
    });
  }

  async function retryDiffReviewPreviewCapture(stepIds?: string[]): Promise<void> {
    if (!projectId) {
      return;
    }

    const targetStepIds = stepIds ?? getUnavailablePreviewStepIds(diffReviewStateRef.current.items);
    if (targetStepIds.length === 0) {
      return;
    }

    const pendingItems = markDiffReviewItemsPendingPreviewCapture(
      diffReviewStateRef.current.items,
      targetStepIds,
    );

    dispatchDiffReview({ type: 'setItems', items: pendingItems });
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
      dispatchDiffReview({ type: 'setItems', items: updatedItems });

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

  function exitDiffReview(): void {
    dispatchDiffReview({ type: 'reset' });
    setPreviewRetryStepIds([]);
    setDiffCaptureProgress(INITIAL_DIFF_CAPTURE_PROGRESS);
    setEditorMode('steps');
    setIsCheckingForChanges(false);
  }

  function restoreDiffReviewSnapshot(snapshot: DiffReviewSnapshot): void {
    dispatchDiffReview({ type: 'restoreSnapshot', snapshot });
    setPreviewRetryStepIds([]);
    setDiffCaptureProgress(INITIAL_DIFF_CAPTURE_PROGRESS);
    setEditorMode('diff-review');
    setIsCheckingForChanges(false);
  }

  async function persistCommittedDiffProject(nextProject: SnapdocProject): Promise<void> {
    skipNextPersistRef.current = true;
    await updateProject(nextProject);
  }

  function finalizeCommittedDiffProject(nextProject: SnapdocProject): void {
    setProject(nextProject);
    projectRef.current = nextProject;
    dispatch({ type: 'load', steps: nextProject.steps });
    dispatchDiffReview({ type: 'reset' });
    setPreviewRetryStepIds([]);
    setDiffCaptureProgress(INITIAL_DIFF_CAPTURE_PROGRESS);
    setEditorMode('steps');
    setIsCheckingForChanges(false);
  }

  async function restoreCommittedDiffProject(
    originalProject: SnapdocProject,
    originalEditorSteps: CapturedStep[],
  ): Promise<void> {
    try {
      skipNextPersistRef.current = true;
      await updateProject(originalProject);
      setProject(originalProject);
      projectRef.current = originalProject;
      dispatch({ type: 'load', steps: originalEditorSteps });
      dispatchDiffReview({ type: 'reset' });
      setPreviewRetryStepIds([]);
      setDiffCaptureProgress(INITIAL_DIFF_CAPTURE_PROGRESS);
      setEditorMode('steps');
      setIsCheckingForChanges(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to restore guide changes');
    }
  }

  async function handleAcceptAllReviewChanges(): Promise<void> {
    if (!projectRef.current) {
      return;
    }

    const originalProject = projectRef.current;
    const originalEditorSteps = editorStateRef.current.steps;
    const acceptedItems = applyBulkDecision(diffReviewStateRef.current.items, 'accept');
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
        onUndo: async ({ originalProject: previousProject, originalEditorSteps: previousSteps }) => {
          await restoreCommittedDiffProject(previousProject, previousSteps);
        },
      });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to apply guide changes');
    }
  }

  function handleRejectAllReviewChanges(): void {
    const snapshot = createDiffReviewSnapshot(diffReviewStateRef.current);
    exitDiffReview();
    toast.action('All changes rejected', {
      undo: () => {
        restoreDiffReviewSnapshot(snapshot);
      },
    });
  }

  async function handleApplyReviewedChanges(): Promise<void> {
    if (!projectRef.current) {
      return;
    }

    const originalProject = projectRef.current;
    const originalEditorSteps = editorStateRef.current.steps;
    const reviewItems = diffReviewStateRef.current.items;
    if (hasAcceptedPreviewGap(reviewItems)) {
      toast.error('Accepted changes still need updated screenshots before they can be applied.');
      return;
    }
    const { nextProject, appliedCount } = buildAppliedDiffReviewProject(
      originalProject,
      originalEditorSteps,
      reviewItems,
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
        onUndo: async ({ originalProject: previousProject, originalEditorSteps: previousSteps }) => {
          await restoreCommittedDiffProject(previousProject, previousSteps);
        },
      });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to apply guide changes');
    }
  }

  function handleCancelDiffReview(): void {
    exitDiffReview();
  }

  function dismissKeyboardHint(): void {
    if (!editorStateRef.current.showKeyboardHint) {
      return;
    }

    dispatch({ type: 'setShowKeyboardHint', value: false });
  }

  function resolveSelectedIndex(): number {
    const selectedStepId = editorStateRef.current.selectedStepId;
    if (!selectedStepId) {
      return -1;
    }

    return editorStateRef.current.steps.findIndex((step) => step.id === selectedStepId);
  }

  function handleUndoToast(entry: HistoryEntry): void {
    dispatch({ type: 'undo' });
    const message =
      entry.type === 'reorder'
        ? 'Reorder undone'
        : entry.type === 'delete'
          ? `Step ${entry.index + 1} restored`
          : 'Caption edit undone';
    toast.success(message);
  }

  function handleRedoToast(entry: HistoryEntry): void {
    dispatch({ type: 'redo' });
    const message =
      entry.type === 'reorder'
        ? 'Reorder redone'
        : entry.type === 'delete'
          ? `Step ${entry.index + 1} removed again`
          : 'Caption edit redone';
    toast.success(message);
  }

  const handleShortcutUndo = useCallback(() => {
    const latestUndo =
      editorStateRef.current.undoStack[editorStateRef.current.undoStack.length - 1];

    if (!latestUndo) {
      return;
    }

    handleUndoToast(latestUndo);
  }, [toast]);

  const handleShortcutRedo = useCallback(() => {
    const latestRedo =
      editorStateRef.current.redoStack[editorStateRef.current.redoStack.length - 1];

    if (!latestRedo) {
      return;
    }

    handleRedoToast(latestRedo);
  }, [toast]);

  const handleSelectPrevious = useCallback(() => {
    const currentIndex = resolveSelectedIndex();

    if (currentIndex === -1) {
      const lastStep = editorStateRef.current.steps.at(-1);
      dispatch({ type: 'setSelectedStepId', stepId: lastStep?.id ?? null });
      return;
    }

    const nextStep = editorStateRef.current.steps[Math.max(0, currentIndex - 1)];
    dispatch({ type: 'setSelectedStepId', stepId: nextStep?.id ?? null });
  }, []);

  const handleSelectNext = useCallback(() => {
    const currentIndex = resolveSelectedIndex();

    if (currentIndex === -1) {
      dispatch({
        type: 'setSelectedStepId',
        stepId: editorStateRef.current.steps[0]?.id ?? null,
      });
      return;
    }

    const nextStep =
      editorStateRef.current.steps[
        Math.min(editorStateRef.current.steps.length - 1, currentIndex + 1)
      ];
    dispatch({ type: 'setSelectedStepId', stepId: nextStep?.id ?? null });
  }, []);

  const handleExpandSelected = useCallback(() => {
    const selectedStepId = editorStateRef.current.selectedStepId;
    if (!selectedStepId || editorStateRef.current.expandedStepId === selectedStepId) {
      return;
    }

    dispatch({ type: 'setExpandedStepId', stepId: selectedStepId });
  }, []);

  const handleCollapseOrDeselect = useCallback(() => {
    if (editorStateRef.current.expandedStepId) {
      dispatch({ type: 'setExpandedStepId', stepId: null });
      return;
    }

    dispatch({ type: 'setSelectedStepId', stepId: null });
  }, []);

  const handleEditSelected = useCallback(() => {
    const selectedStepId = editorStateRef.current.selectedStepId;
    if (!selectedStepId) {
      return;
    }

    dispatch({ type: 'requestCaptionEdit' });
  }, []);

  function handleStepUpdate(stepId: string, patch: StepCardStepPatch): void {
    const currentStep = editorStateRef.current.steps.find((step) => step.id === stepId);
    if (!currentStep) {
      return;
    }

    const nextStep = applyStepPatch(currentStep, patch);
    const previousCaption = trimOrNull(currentStep.userEditedCaption);
    const nextCaption = trimOrNull(nextStep.userEditedCaption);
    const captionChanged =
      patch.userEditedCaption !== undefined &&
      getResolvedCaption(currentStep) !== getResolvedCaption(nextStep);

    dispatch({
      type: 'applyStepPatch',
      stepId,
      patch,
      clearRedo: true,
      undoEntry: captionChanged
        ? {
            type: 'caption-edit',
            stepId,
            previousUserEditedCaption: previousCaption,
            nextUserEditedCaption: nextCaption,
          }
        : undefined,
    });
  }

  function handleReorder(previousSteps: CapturedStep[], nextSteps: CapturedStep[]): void {
    dispatch({
      type: 'commitReorder',
      previousSteps,
      nextSteps,
    });

    toast.action('Step reordered', {
      undo: () => {
        handleUndoToast({
          type: 'reorder',
          previousSteps,
          nextSteps,
        });
      },
    });
  }

  function startDelete(stepId: string): void {
    const currentState = editorStateRef.current;
    const deletedIndex = currentState.steps.findIndex((step) => step.id === stepId);
    const deletedStep = currentState.steps[deletedIndex];

    if (deletedIndex === -1 || !deletedStep) {
      return;
    }

    if (deleteTimerRef.current) {
      clearTimeout(deleteTimerRef.current);
      deleteTimerRef.current = null;
    }

    dispatch({ type: 'markDeleting', stepId });

    deleteTimerRef.current = setTimeout(() => {
      dispatch({
        type: 'commitDelete',
        stepId,
        deletedStep,
        deletedIndex,
      });

      toast.action(`Step ${deletedIndex + 1} deleted`, {
        undo: () => {
          handleUndoToast({
            type: 'delete',
            step: deletedStep,
            index: deletedIndex,
          });
        },
      });

      deleteTimerRef.current = null;
    }, DELETE_ANIMATION_MS);
  }

  function handleRequestDelete(stepId: string): void {
    const step = editorStateRef.current.steps.find((item) => item.id === stepId);
    if (!step) {
      return;
    }

    dispatch({ type: 'setSelectedStepId', stepId });

    if (hasManualEdits(step)) {
      dispatch({ type: 'setPendingDeleteConfirmStepId', stepId });
      return;
    }

    startDelete(stepId);
  }

  const handleDeleteSelected = useCallback(() => {
    const selectedStepId = editorStateRef.current.selectedStepId;
    if (!selectedStepId) {
      return;
    }

    handleRequestDelete(selectedStepId);
  }, []);

  function handleInsertStep(index: number): void {
    const nextStep = buildBlankStep(
      editorStateRef.current.steps,
      project?.name ?? 'Untitled Guide',
      index,
    );

    dispatch({
      type: 'insertStep',
      step: nextStep,
      index,
    });
  }

  const handleInsertAfterSelected = useCallback(() => {
    const currentIndex = resolveSelectedIndex();
    const insertIndex =
      currentIndex === -1 ? editorStateRef.current.steps.length : currentIndex + 1;
    handleInsertStep(insertIndex);
  }, [project?.name]);

  const handleMoveSelectedUp = useCallback(() => {
    const currentIndex = resolveSelectedIndex();
    if (currentIndex <= 0) {
      return;
    }

    const previousSteps = [...editorStateRef.current.steps];
    const nextSteps = reindexSteps(
      previousSteps.map((step) => ({ ...step })).sort((left, right) => left.index - right.index),
    );
    const reordered = [...nextSteps];
    const [moved] = reordered.splice(currentIndex, 1);
    reordered.splice(currentIndex - 1, 0, moved);
    handleReorder(previousSteps, reordered);
  }, []);

  const handleMoveSelectedDown = useCallback(() => {
    const currentIndex = resolveSelectedIndex();
    const currentSteps = editorStateRef.current.steps;
    if (currentIndex === -1 || currentIndex >= currentSteps.length - 1) {
      return;
    }

    const previousSteps = [...currentSteps];
    const reordered = [...currentSteps];
    const [moved] = reordered.splice(currentIndex, 1);
    reordered.splice(currentIndex + 1, 0, moved);
    handleReorder(previousSteps, reordered);
  }, []);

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

  async function persistTitle(): Promise<void> {
    if (!projectId) {
      return;
    }

    const trimmed = titleDraft.trim();
    setIsEditingTitle(false);

    if (!trimmed || !project || trimmed === project.name) {
      setTitleDraft(project?.name ?? '');
      return;
    }

    await renameProject(projectId, trimmed);
    await loadProject();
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

  const handleOpenHelp = useCallback(() => {
    dispatch({ type: 'setShowShortcutsHelp', value: true });
  }, []);

  const handleFocusTitle = useCallback(() => {
    setIsEditingTitle(true);
  }, []);

  useEditorShortcuts({
    enabled: editorMode === 'steps' && !overlayOpen && !isRecapturing,
    hasSelection: editorState.selectedStepId !== null,
    isTyping: isTypingTarget,
    onShortcutUsed: dismissKeyboardHint,
    onSelectPrevious: handleSelectPrevious,
    onSelectNext: handleSelectNext,
    onExpandSelected: handleExpandSelected,
    onCollapseOrDeselect: handleCollapseOrDeselect,
    onEditSelected: handleEditSelected,
    onDeleteSelected: handleDeleteSelected,
    onInsertAfterSelected: handleInsertAfterSelected,
    onMoveSelectedUp: handleMoveSelectedUp,
    onMoveSelectedDown: handleMoveSelectedDown,
    onUndo: handleShortcutUndo,
    onRedo: handleShortcutRedo,
    onOpenExport: () => {
      setIsExportMenuOpen(true);
    },
    onOpenRegenerate: () => {
      if (editorStateRef.current.steps.length > 0) {
        setShowRegenerateConfirm(true);
      }
    },
    onFocusTitle: handleFocusTitle,
    onOpenHelp: handleOpenHelp,
  });

  const sourceDomain = project ? getProjectSourceDomain(project) : null;
  const pendingDeleteStep = useMemo(
    () =>
      editorState.pendingDeleteConfirmStepId
        ? steps.find((step) => step.id === editorState.pendingDeleteConfirmStepId) ?? null
        : null,
    [editorState.pendingDeleteConfirmStepId, steps],
  );

  if (loading) {
    return (
      <div className="flex min-h-screen flex-col bg-gray-50">
        <NavHeader title="Editor" showBack />
        <div className="p-4 text-[13px] text-[var(--snapdoc-text-secondary)]">Loading project...</div>
      </div>
    );
  }

  if (!project) {
    return (
      <div className="flex min-h-screen flex-col bg-gray-50">
        <NavHeader title="Editor" showBack />
        <div className="p-4">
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

  return (
    <div className="flex min-h-screen flex-col bg-gray-50">
      <NavHeader
        title={
          <div className="min-w-0">
            {isEditingTitle ? (
              <input
                ref={titleInputRef}
                value={titleDraft}
                onChange={(event) => {
                  setTitleDraft(event.target.value);
                }}
                onBlur={() => {
                  void persistTitle();
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    void persistTitle();
                  }

                  if (event.key === 'Escape') {
                    event.preventDefault();
                    setIsEditingTitle(false);
                    setTitleDraft(project.name);
                  }
                }}
                className="snap-focus-ring w-full rounded-xl border border-[var(--snapdoc-border)] bg-white px-3 py-2 snap-type-guide-title transition-all duration-150 ease-out"
              />
            ) : (
              <button
                type="button"
                onClick={() => {
                  setIsEditingTitle(true);
                }}
                className="snap-focus-ring snap-ghost-button min-w-0 rounded-lg px-1 py-1 text-left"
              >
                <div className="truncate snap-type-guide-title">{project.name}</div>
                {sourceDomain ? (
                  <p className="truncate snap-type-url">
                    {sourceDomain}
                  </p>
                ) : null}
              </button>
            )}
          </div>
        }
        showBack
        rightAction={
          <ExportMenu
            project={{
              ...project,
              steps,
            }}
            isOpen={isExportMenuOpen}
            onOpenChange={setIsExportMenuOpen}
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

      <div className="flex-1 space-y-4 p-4">
        <div className="rounded-[24px] border border-[var(--snapdoc-border)] bg-white p-5 shadow-[var(--snapdoc-shadow-card)]">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="snap-type-guide-title">
                Review and refine
              </h2>
              <p className="mt-1 text-[13px] text-[var(--snapdoc-text-secondary)]">
                {steps.length} step{steps.length === 1 ? '' : 's'} · drag to reorder
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  dispatch({ type: 'toggleInsertionMode' });
                }}
                className={`snap-focus-ring snap-ghost-button rounded-xl border px-4 py-2 text-[13px] font-medium ${
                  editorState.insertionMode
                    ? 'border-blue-600 bg-blue-50 text-blue-700'
                    : 'border-[var(--snapdoc-border)] text-[#525252]'
                }`}
              >
                Add Step
              </button>

              <button
                type="button"
                onClick={() => {
                  setShowRegenerateConfirm(true);
                }}
                disabled={captionStatus === 'generating' || steps.length === 0}
                className="snap-focus-ring snap-ghost-button inline-flex items-center gap-2 rounded-xl border border-[var(--snapdoc-border)] px-4 py-2 text-[13px] font-medium text-[#525252] disabled:cursor-not-allowed disabled:text-[var(--snapdoc-text-muted)]"
              >
                {captionStatus === 'generating' ? <SpinnerIcon /> : null}
                {captionStatus === 'generating' ? 'Regenerating...' : 'Regenerate Captions'}
              </button>

              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => {
                    void runDiffReviewCheck();
                  }}
                  disabled={!projectId || steps.length === 0 || isCheckingForChanges}
                  className="snap-focus-ring snap-ghost-button inline-flex items-center gap-2 rounded-xl border border-[var(--snapdoc-border)] px-4 py-2 text-[13px] font-medium text-[#525252] disabled:cursor-not-allowed disabled:text-[var(--snapdoc-text-muted)]"
                >
                  {isCheckingForChanges ? <SpinnerIcon /> : null}
                  {isCheckingForChanges ? 'Checking...' : 'Check for Changes'}
                </button>
                <p className="snap-type-url">
                  Snapdoc compares your saved steps against the current UI.
                </p>
              </div>
            </div>
          </div>

          {captionError ? (
            <div className="mt-3 rounded-2xl bg-amber-50 px-4 py-3 text-[13px] text-amber-800">
              {captionError}
            </div>
          ) : null}
        </div>

        {editorMode === 'steps' && steps.length === 0 && !editorState.insertionMode ? (
          <EmptyState
            title="No steps captured yet"
            description="Start a new capture to turn your workflow into a step-by-step guide."
            action={{
              label: 'Start Capture',
              onClick: () => {
                navigateTo('capture');
              },
            }}
          />
        ) : (
          <>
            {editorMode === 'checking-diff' ? (
              <section className="space-y-4 rounded-[24px] border border-[var(--snapdoc-border)] bg-white p-5 shadow-[var(--snapdoc-shadow-card)]">
                <div>
                  <h2 className="snap-type-guide-title">Checking for changes</h2>
                  <p className="mt-2 text-[13px] text-[var(--snapdoc-text-secondary)]">
                    Snapdoc is comparing your saved guide against the current UI.
                  </p>
                  <p className="mt-1 snap-type-url">
                    {diffCaptureProgress.phase === 'comparing'
                      ? `Checking URL ${Math.max(diffCheckProgress.checked, 0)} of ${diffCheckProgress.total || steps.length}`
                      : `${diffCapturePhaseLabel} ${Math.min(diffCaptureProgress.completedSteps, diffCaptureProgress.totalSteps)} of ${diffCaptureProgress.totalSteps}`}
                  </p>
                  {diffCaptureProgress.phase !== 'comparing' && diffCaptureProgress.currentUrl ? (
                    <p className="mt-1 text-[13px] text-[var(--snapdoc-text-secondary)] break-all">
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
            ) : null}

            {editorMode === 'diff-review' ? (
              <DiffReviewView
                items={diffReviewState.items}
                summary={diffReviewSummary}
                selectedReviewStepId={diffReviewState.selectedReviewStepId}
                onSelectedReviewStepChange={(stepId) => {
                  dispatchDiffReview({ type: 'setSelectedReviewStepId', stepId });
                }}
                onAccept={handleAcceptReviewStep}
                onReject={handleRejectReviewStep}
                onAcceptAll={() => {
                  void handleAcceptAllReviewChanges();
                }}
                onRejectAll={handleRejectAllReviewChanges}
                onUndo={() => {
                  dispatchDiffReview({ type: 'undo' });
                }}
                onApplyChanges={() => {
                  void handleApplyReviewedChanges();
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
            ) : null}

            {editorMode === 'steps' ? (
              <StepList
                projectId={projectId ?? ''}
                steps={steps}
                expandedStepId={editorState.expandedStepId}
                selectedStepId={editorState.selectedStepId}
                insertionMode={editorState.insertionMode}
                deletingStepId={editorState.deletingStepId}
                activeDragId={editorState.activeDragId}
                dropIndicatorIndex={editorState.dropIndicatorIndex}
                focusInstructionStepId={editorState.focusInstructionStepId}
                editRequestToken={editorState.editRequestToken}
                showCaptionSkeleton={captionStatus === 'generating'}
                onStepUpdate={handleStepUpdate}
                onDelete={handleRequestDelete}
                onReorder={handleReorder}
                onRefreshProject={loadProject}
                onExpandedStepChange={(stepId) => {
                  dispatch({ type: 'setExpandedStepId', stepId });
                }}
                onSelectedStepChange={(stepId) => {
                  dispatch({ type: 'setSelectedStepId', stepId });
                }}
                onInsertionModeChange={(value) => {
                  dispatch({ type: 'setInsertionMode', value });
                }}
                onInsertStep={handleInsertStep}
                onDragStateChange={(activeDragId, dropIndicatorIndex) => {
                  dispatch({
                    type: 'setDragState',
                    activeDragId,
                    dropIndicatorIndex,
                  });
                }}
                onInstructionFocusHandled={() => {
                  dispatch({ type: 'clearFocusInstructionStepId' });
                }}
                onLightboxOpenChange={setIsLightboxOpen}
                onRecaptureStateChange={setIsRecapturing}
              />
            ) : null}
          </>
        )}
      </div>

      {editorState.showKeyboardHint ? (
        <div className="pointer-events-none snap-z-sticky fixed right-4 bottom-4 left-4 flex justify-center">
          <div className="rounded-full bg-gray-950/90 px-4 py-2 text-[13px] text-white shadow-lg">
            Press ? for keyboard shortcuts
          </div>
        </div>
      ) : null}

      <KeyboardShortcutsModal
        open={editorState.showShortcutsHelp}
        onClose={() => {
          dispatch({ type: 'setShowShortcutsHelp', value: false });
        }}
      />

      <ConfirmDialog
        open={pendingDeleteStep !== null}
        title="Delete this step?"
        description={
          pendingDeleteStep
            ? `Delete "${getResolvedCaption(pendingDeleteStep) || 'this step'}" from the guide. You can still undo immediately after deleting.`
            : ''
        }
        confirmLabel="Delete step"
        tone="danger"
        onCancel={() => {
          dispatch({ type: 'setPendingDeleteConfirmStepId', stepId: null });
        }}
        onConfirm={() => {
          if (!pendingDeleteStep) {
            return;
          }

          dispatch({ type: 'setPendingDeleteConfirmStepId', stepId: null });
          startDelete(pendingDeleteStep.id);
        }}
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
    </div>
  );
}
