import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react';
import {
  closestCenter,
  DndContext,
  DragOverlay,
  PointerSensor,
  useSensor,
  useSensors,
  type DragCancelEvent,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
  type DraggableAttributes,
  type SyntheticListenerMap,
} from '@dnd-kit/core';
import {
  arrayMove,
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import type { CapturedStep } from '../../../types/step';
import { EmptyState } from '../../sidepanel/components/EmptyState';
import { ScreenshotLightbox } from '../../sidepanel/components/ScreenshotLightbox';
import {
  StepCard,
  capturedStepToStepCardStep,
  type StepCardStepPatch,
} from '../../sidepanel/components/StepCard';

export type Step = CapturedStep;
export interface SnapdocEditorGuide {
  title: string;
  steps: Step[];
  capturedAt: Date;
}

export interface SnapdocEditorProps {
  guide: SnapdocEditorGuide;
  onTitleSave?: (title: string) => void | Promise<void>;
  onStepUpdate?: (stepId: string, patch: StepCardStepPatch) => void;
  onStepsReorder?: (nextSteps: Step[]) => void | Promise<void>;
  onDeleteStep?: (stepId: string) => void | Promise<void>;
  onCheckForChanges?: () => void;
  onRegenerateCaptions?: () => void;
  onAddStep?: () => void;
  content?: ReactNode;
  exportAction?: ReactNode;
  notice?: ReactNode;
  checkForChangesDisabled?: boolean;
  isCheckingForChanges?: boolean;
  regenerateDisabled?: boolean;
  addStepDisabled?: boolean;
  isRegeneratingCaptions?: boolean;
  emptyStateAction?: {
    label: string;
    onClick: () => void;
  };
}

const shellVariables: CSSProperties & Record<string, string> = {
  '--snapdoc-page-bg': '#FAFAFA',
  '--snapdoc-card-bg': '#FFFFFF',
  '--snapdoc-border': '#E5E5E5',
  '--snapdoc-border-hover': '#D4D4D4',
  '--snapdoc-text-primary': '#171717',
  '--snapdoc-text-secondary': '#737373',
  '--snapdoc-text-muted': '#6B7280',
  '--snapdoc-accent': '#2563EB',
  '--snapdoc-accent-hover': '#1D4ED8',
  '--snapdoc-danger': '#EF4444',
  '--snapdoc-annotation': '#FBBF24',
  fontFamily: 'system-ui, -apple-system, sans-serif',
};

function SpinnerIcon({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" className={`${className} animate-spin`}>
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

function SparkleIcon({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      fill="none"
      className={className}
    >
      <path
        d="M10 2.5L11.8 7.2L16.5 9L11.8 10.8L10 15.5L8.2 10.8L3.5 9L8.2 7.2L10 2.5Z"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function DiffIcon({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      fill="none"
      className={className}
    >
      <path
        d="M5 5H8.5M5 10H10M5 15H8.5M12 4V9M9.5 6.5H14.5M12 11V16M9.5 13.5H14.5"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function PlusIcon({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      fill="none"
      className={className}
    >
      <path
        d="M10 4V16M4 10H16"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

function formatRelativeCapturedAt(capturedAt: Date, now: number): string {
  const capturedTime = capturedAt.getTime();
  const deltaMs = Math.max(0, now - capturedTime);
  const deltaSeconds = Math.round(deltaMs / 1000);

  if (deltaSeconds < 45) {
    return 'Captured just now';
  }

  const formatter = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });

  if (deltaSeconds < 3600) {
    const minutes = Math.max(1, Math.round(deltaSeconds / 60));
    return `Captured ${formatter.format(-minutes, 'minute')}`;
  }

  if (deltaSeconds < 86400) {
    const hours = Math.max(1, Math.round(deltaSeconds / 3600));
    return `Captured ${formatter.format(-hours, 'hour')}`;
  }

  const days = Math.max(1, Math.round(deltaSeconds / 86400));
  return `Captured ${formatter.format(-days, 'day')}`;
}

function ToolbarButton({
  label,
  icon,
  disabled = false,
  pressed = false,
  isToggle = false,
  onClick,
}: {
  label: string;
  icon: ReactNode;
  disabled?: boolean;
  pressed?: boolean;
  isToggle?: boolean;
  onClick?: () => void;
}) {
  return (
    <button
      type="button"
      {...(isToggle ? { 'aria-pressed': pressed } : {})}
      disabled={disabled}
      onClick={onClick}
      className={`snap-focus-ring snap-ghost-button inline-flex min-h-9 items-center gap-2 rounded-lg border px-3 text-[13px] font-medium ${
        pressed
          ? 'border-[var(--snapdoc-border-hover)] bg-white text-[var(--snapdoc-text-primary)] shadow-[0_1px_3px_rgba(0,0,0,0.04)]'
          : 'border-transparent bg-transparent text-[var(--snapdoc-text-secondary)]'
      } hover:border-[var(--snapdoc-border-hover)] hover:bg-[var(--snapdoc-hover-bg)] hover:text-[var(--snapdoc-text-primary)] hover:shadow-[0_1px_3px_rgba(0,0,0,0.04)] disabled:cursor-not-allowed disabled:border-transparent disabled:bg-transparent disabled:text-[var(--snapdoc-text-muted)] disabled:shadow-none`}
    >
      <span className="shrink-0">{icon}</span>
      <span>{label}</span>
    </button>
  );
}

function isEditableTarget(target: EventTarget | null): target is HTMLElement {
  return (
    target instanceof HTMLElement &&
    (target instanceof HTMLInputElement ||
      target instanceof HTMLTextAreaElement ||
      target instanceof HTMLSelectElement ||
      target.isContentEditable)
  );
}

function getPointerClientY(event: DragOverEvent): number | null {
  const activatorEvent = event.activatorEvent;

  if (activatorEvent instanceof MouseEvent) {
    return activatorEvent.clientY;
  }

  if (activatorEvent instanceof TouchEvent) {
    return activatorEvent.touches[0]?.clientY ?? activatorEvent.changedTouches[0]?.clientY ?? null;
  }

  return null;
}

interface SortableFullPageStepCardProps {
  step: Step;
  stepNumber: number;
  isExpanded: boolean;
  isDragging: boolean;
  autoFocusInstruction: boolean;
  showDropIndicatorBefore: boolean;
  showDropIndicatorAfter: boolean;
  showCaptionSkeleton: boolean;
  onStepUpdate?: (stepId: string, patch: StepCardStepPatch) => void;
  onDelete: (stepId: string) => void;
  onToggleExpand: (stepId: string) => void;
  onCollapse: (stepId: string) => void;
  onOpenLightbox: (stepId: string) => void;
  onAutoFocusInstructionHandled: () => void;
}

function SortableFullPageStepCard({
  step,
  stepNumber,
  isExpanded,
  isDragging,
  autoFocusInstruction,
  showDropIndicatorBefore,
  showDropIndicatorAfter,
  showCaptionSkeleton,
  onStepUpdate,
  onDelete,
  onToggleExpand,
  onCollapse,
  onOpenLightbox,
  onAutoFocusInstructionHandled,
}: SortableFullPageStepCardProps) {
  const {
    attributes,
    listeners,
    setActivatorNodeRef,
    setNodeRef,
    transform,
    transition,
    isDragging: isSortableDragging,
  } = useSortable({
    id: step.id,
  });

  return (
    <li
      ref={setNodeRef}
      style={{
        transform: CSS.Transform.toString(transform),
        transition:
          transition ?? 'transform 200ms cubic-bezier(0.16, 1, 0.3, 1)',
      }}
    >
      <StepCard
        variant="full-page"
        step={capturedStepToStepCardStep(step, stepNumber)}
        isExpanded={isExpanded}
        isDragging={isDragging || isSortableDragging}
        dragHandleAttributes={attributes as DraggableAttributes}
        dragHandleListeners={listeners as SyntheticListenerMap}
        setDragHandleRef={setActivatorNodeRef}
        onDelete={onDelete}
        onDeleteFromExpanded={onDelete}
        onStepUpdate={(stepId, patch) => {
          onStepUpdate?.(stepId, patch);
        }}
        onToggleExpand={onToggleExpand}
        onCollapse={onCollapse}
        onOpenLightbox={onOpenLightbox}
        onStartRecapture={() => undefined}
        onReorder={() => undefined}
        autoFocusInstruction={autoFocusInstruction}
        onAutoFocusInstructionHandled={onAutoFocusInstructionHandled}
        showDropIndicatorBefore={showDropIndicatorBefore}
        showDropIndicatorAfter={showDropIndicatorAfter}
        showCaptionSkeleton={showCaptionSkeleton}
      />
    </li>
  );
}

export function SnapdocEditor({
  guide,
  onTitleSave,
  onStepUpdate,
  onStepsReorder,
  onDeleteStep,
  onCheckForChanges,
  onRegenerateCaptions,
  onAddStep,
  content,
  exportAction,
  notice,
  checkForChangesDisabled = false,
  isCheckingForChanges = false,
  regenerateDisabled = false,
  addStepDisabled = true,
  isRegeneratingCaptions = false,
  emptyStateAction,
}: SnapdocEditorProps) {
  const [now, setNow] = useState(() => Date.now());
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(guide.title);
  const [lightboxStepId, setLightboxStepId] = useState<string | null>(null);
  const [expandedStepId, setExpandedStepId] = useState<string | null>(null);
  const [activeDragId, setActiveDragId] = useState<string | null>(null);
  const [dropIndicatorIndex, setDropIndicatorIndex] = useState<number | null>(null);
  const [focusInstructionStepId, setFocusInstructionStepId] = useState<string | null>(null);
  const pendingAppendMetaRef = useRef<{ previousCount: number } | null>(null);
  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        distance: 8,
      },
    }),
  );

  useEffect(() => {
    setTitleDraft(guide.title);
  }, [guide.title]);

  useEffect(() => {
    if (
      expandedStepId !== null &&
      !guide.steps.some((step) => step.id === expandedStepId)
    ) {
      setExpandedStepId(null);
    }
  }, [expandedStepId, guide.steps]);

  useEffect(() => {
    const intervalId = window.setInterval(() => {
      setNow(Date.now());
    }, 60_000);

    return () => {
      window.clearInterval(intervalId);
    };
  }, []);

  const capturedLabel = useMemo(
    () => formatRelativeCapturedAt(guide.capturedAt, now),
    [guide.capturedAt, now],
  );

  const stepCountLabel = `${guide.steps.length} step${guide.steps.length === 1 ? '' : 's'}`;
  const lightboxIndex = useMemo(
    () => guide.steps.findIndex((step) => step.id === lightboxStepId),
    [guide.steps, lightboxStepId],
  );
  const activeDragStep = activeDragId
    ? guide.steps.find((step) => step.id === activeDragId) ?? null
    : null;

  async function handleTitleSave() {
    setIsEditingTitle(false);
    if (!onTitleSave) {
      return;
    }

    const nextTitle = titleDraft.trim();
    if (nextTitle === guide.title.trim()) {
      return;
    }

    await onTitleSave(nextTitle);
  }

  function handleStepToggle(stepId: string) {
    setExpandedStepId((current) => (current === stepId ? null : stepId));
  }

  async function handleAddStepClick(): Promise<void> {
    if (!onAddStep) {
      return;
    }

    pendingAppendMetaRef.current = {
      previousCount: guide.steps.length,
    };
    await onAddStep();
  }

  useEffect(() => {
    const pendingMeta = pendingAppendMetaRef.current;

    if (!pendingMeta) {
      return;
    }

    const nextLastStep = guide.steps.at(-1);
    if (!nextLastStep || guide.steps.length <= pendingMeta.previousCount) {
      return;
    }

    setExpandedStepId(nextLastStep.id);
    setFocusInstructionStepId(nextLastStep.id);
    pendingAppendMetaRef.current = null;
  }, [guide.steps]);

  function commitReorder(oldIndex: number, newIndex: number) {
    if (
      oldIndex < 0 ||
      newIndex < 0 ||
      oldIndex >= guide.steps.length ||
      newIndex >= guide.steps.length ||
      oldIndex === newIndex
    ) {
      setActiveDragId(null);
      setDropIndicatorIndex(null);
      return;
    }

    const nextSteps = arrayMove(guide.steps, oldIndex, newIndex).map((step, index) => ({
      ...step,
      index,
    }));

    void onStepsReorder?.(nextSteps);
  }

  function handleDragStart(event: DragStartEvent) {
    setExpandedStepId(null);
    setActiveDragId(String(event.active.id));
    setDropIndicatorIndex(null);
  }

  function handleDragOver(event: DragOverEvent) {
    const { active, over } = event;

    if (!over) {
      setActiveDragId(String(active.id));
      setDropIndicatorIndex(null);
      return;
    }

    const overIndex = guide.steps.findIndex((step) => step.id === over.id);
    if (overIndex === -1) {
      setActiveDragId(String(active.id));
      setDropIndicatorIndex(null);
      return;
    }

    const pointerY = getPointerClientY(event);
    const midpoint = over.rect.top + over.rect.height / 2;
    const nextDropIndex =
      pointerY !== null && pointerY > midpoint ? overIndex + 1 : overIndex;

    setActiveDragId(String(active.id));
    setDropIndicatorIndex(nextDropIndex);
  }

  function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;

    if (!over || active.id === over.id) {
      setActiveDragId(null);
      setDropIndicatorIndex(null);
      return;
    }

    const activeId = String(active.id);
    const overId = String(over.id);
    const oldIndex = guide.steps.findIndex((step) => step.id === activeId);
    const newIndex = guide.steps.findIndex((step) => step.id === overId);

    commitReorder(oldIndex, newIndex);
    setActiveDragId(null);
    setDropIndicatorIndex(null);
  }

  function handleDragCancel(_event: DragCancelEvent) {
    setActiveDragId(null);
    setDropIndicatorIndex(null);
  }

  useEffect(() => {
    if (!expandedStepId || lightboxIndex >= 0) {
      return;
    }

    function handleKeyDown(event: KeyboardEvent): void {
      if (event.key !== 'Escape') {
        return;
      }

      if (isEditableTarget(event.target)) {
        return;
      }

      setExpandedStepId(null);
    }

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [expandedStepId, lightboxIndex]);

  function handleMainKeyDownCapture(event: ReactKeyboardEvent<HTMLElement>): void {
    if (event.key !== 'Escape' || lightboxIndex >= 0) {
      return;
    }

    if (isEditableTarget(event.target)) {
      return;
    }

    setExpandedStepId(null);
  }

  return (
    <div
      style={shellVariables}
      className="min-h-screen bg-[var(--snapdoc-page-bg)] text-[var(--snapdoc-text-primary)]"
    >
      <header className="snap-z-sticky sticky top-0 border-b border-[var(--snapdoc-border)] bg-[var(--snapdoc-page-bg)]">
        <div className="mx-auto max-w-[960px] px-4 sm:px-6">
          <div className="flex min-h-[56px] flex-wrap items-center justify-between gap-3 py-2">
            <div className="min-w-0 flex-1">
              <div className="flex min-w-0 flex-wrap items-center gap-2 sm:gap-3">
                {isEditingTitle ? (
                  <input
                    aria-label="Guide title"
                    autoFocus
                    type="text"
                    value={titleDraft}
                    placeholder="Untitled Guide"
                    onChange={(event) => {
                      setTitleDraft(event.target.value);
                    }}
                    onBlur={() => {
                      void handleTitleSave();
                    }}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') {
                        event.preventDefault();
                        void handleTitleSave();
                      }

                      if (event.key === 'Escape') {
                        event.preventDefault();
                        setTitleDraft(guide.title);
                        setIsEditingTitle(false);
                      }
                    }}
                    className="snap-focus-ring min-w-0 flex-1 rounded-lg border border-[var(--snapdoc-border)] bg-white px-3 py-2 snap-type-guide-title transition-all duration-150 ease-out placeholder:text-[var(--snapdoc-text-muted)]"
                  />
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setIsEditingTitle(true);
                    }}
                    className="snap-focus-ring snap-ghost-button min-w-0 rounded-lg px-1 py-1 text-left snap-type-guide-title hover:text-[var(--snapdoc-accent)]"
                  >
                    <span className="block truncate">
                      {guide.title.trim() || 'Untitled Guide'}
                    </span>
                  </button>
                )}

                <span className="inline-flex h-7 items-center rounded-full bg-[var(--snapdoc-hover-bg)] px-3 text-[12px] font-medium text-[var(--snapdoc-text-secondary)]">
                  {stepCountLabel}
                </span>
                <span className="snap-type-url truncate">
                  {capturedLabel}
                </span>
              </div>
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onCheckForChanges}
                disabled={checkForChangesDisabled || isCheckingForChanges}
                className="snap-focus-ring snap-ghost-button inline-flex min-h-9 items-center gap-2 rounded-lg border border-[var(--snapdoc-border)] bg-white px-3.5 text-[13px] font-medium text-[var(--snapdoc-text-primary)] shadow-[var(--snapdoc-shadow-card)] hover:border-[var(--snapdoc-border-hover)] hover:shadow-[var(--snapdoc-shadow-card-hover)] disabled:cursor-not-allowed disabled:text-[var(--snapdoc-text-muted)] disabled:shadow-none"
              >
                {isCheckingForChanges ? <SpinnerIcon /> : <DiffIcon />}
                <span>{isCheckingForChanges ? 'Checking...' : 'Check for Changes'}</span>
              </button>
              {exportAction}
            </div>
          </div>

          <div
            role="toolbar"
            aria-label="Guide tools"
            className="flex min-h-[44px] flex-wrap items-center gap-3 border-t border-[var(--snapdoc-border)] py-2"
          >
            <div className="flex flex-wrap items-center gap-1">
              <ToolbarButton
                label={isRegeneratingCaptions ? 'Regenerating...' : 'Regenerate Captions'}
                icon={isRegeneratingCaptions ? <SpinnerIcon /> : <SparkleIcon />}
                disabled={regenerateDisabled || isRegeneratingCaptions}
                onClick={onRegenerateCaptions}
              />
              <ToolbarButton
                label="Add Step"
                icon={<PlusIcon />}
                disabled={addStepDisabled}
                onClick={() => {
                  void handleAddStepClick();
                }}
              />
            </div>
          </div>
        </div>
      </header>

      <main
        className="mx-auto w-full max-w-[960px] px-4 py-4 sm:px-6"
        onKeyDownCapture={handleMainKeyDownCapture}
      >
        {notice ? <div className="mb-4">{notice}</div> : null}

        {content ? (
          content
        ) : guide.steps.length === 0 ? (
          <EmptyState
            title="No steps captured yet"
            description="Start a new capture to turn your workflow into a step-by-step guide."
            action={emptyStateAction}
          />
        ) : (
          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragStart={handleDragStart}
            onDragOver={handleDragOver}
            onDragEnd={handleDragEnd}
            onDragCancel={handleDragCancel}
          >
            <SortableContext
              items={guide.steps.map((step) => step.id)}
              strategy={verticalListSortingStrategy}
            >
              <ol className="space-y-2" aria-label="Captured steps">
                {guide.steps.map((step, index) => (
                  <SortableFullPageStepCard
                    key={step.id}
                    step={step}
                    stepNumber={index + 1}
                    isExpanded={expandedStepId === step.id}
                    isDragging={activeDragId === step.id}
                    autoFocusInstruction={focusInstructionStepId === step.id}
                    showDropIndicatorBefore={dropIndicatorIndex === index}
                    showDropIndicatorAfter={
                      index === guide.steps.length - 1 &&
                      dropIndicatorIndex === guide.steps.length
                    }
                    showCaptionSkeleton={isRegeneratingCaptions}
                    onStepUpdate={onStepUpdate}
                    onDelete={(stepId) => {
                      void onDeleteStep?.(stepId);
                    }}
                    onToggleExpand={(stepId) => {
                      handleStepToggle(stepId);
                    }}
                    onCollapse={() => {
                      setExpandedStepId(null);
                    }}
                    onOpenLightbox={(stepId) => {
                      setLightboxStepId(stepId);
                    }}
                    onAutoFocusInstructionHandled={() => {
                      setFocusInstructionStepId(null);
                    }}
                  />
                ))}
              </ol>
            </SortableContext>

            <DragOverlay adjustScale={false}>
              {activeDragStep ? (
                <div className="w-full max-w-[960px]">
                  <StepCard
                    variant="full-page"
                    step={capturedStepToStepCardStep(
                      activeDragStep,
                      guide.steps.findIndex((step) => step.id === activeDragStep.id) + 1,
                    )}
                    isExpanded={false}
                    isDragging
                    onDelete={() => undefined}
                    onDeleteFromExpanded={() => undefined}
                    onStepUpdate={() => undefined}
                    onToggleExpand={() => undefined}
                    onCollapse={() => undefined}
                    onOpenLightbox={() => undefined}
                    onStartRecapture={() => undefined}
                    onReorder={() => undefined}
                    showCaptionSkeleton={isRegeneratingCaptions}
                  />
                </div>
              ) : null}
            </DragOverlay>
          </DndContext>
        )}
      </main>

      <ScreenshotLightbox
        open={lightboxIndex >= 0}
        steps={guide.steps}
        currentIndex={Math.max(lightboxIndex, 0)}
        onClose={() => {
          setLightboxStepId(null);
        }}
        onNavigate={(nextIndex) => {
          setLightboxStepId(guide.steps[nextIndex]?.id ?? null);
        }}
      />
    </div>
  );
}
