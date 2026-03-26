import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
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
} from '@dnd-kit/core';
import {
  arrayMove,
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  ensureCapturePermissionFromUserGesture,
  ensureOriginPermissionFromUserGesture,
} from '../../../lib/site-permissions';
import type { CapturedStep } from '../../../types/step';
import { RecaptureFlow } from './RecaptureFlow';
import { ScreenshotLightbox } from './ScreenshotLightbox';
import {
  StepCard,
  type StepCardStepPatch,
  capturedStepToStepCardStep,
} from './StepCard';

interface StepListProps {
  projectId: string;
  steps: CapturedStep[];
  expandedStepId: string | null;
  selectedStepId: string | null;
  insertionMode: boolean;
  deletingStepId: string | null;
  activeDragId: string | null;
  dropIndicatorIndex: number | null;
  focusInstructionStepId: string | null;
  editRequestToken?: number;
  showCaptionSkeleton?: boolean;
  onDelete: (stepId: string) => void;
  onReorder: (previousSteps: CapturedStep[], nextSteps: CapturedStep[]) => void;
  onStepUpdate: (stepId: string, patch: StepCardStepPatch) => void;
  onRefreshProject: () => Promise<void>;
  onExpandedStepChange: (stepId: string | null) => void;
  onSelectedStepChange: (stepId: string | null) => void;
  onInsertionModeChange: (value: boolean) => void;
  onInsertStep: (index: number) => void;
  onDragStateChange: (
    activeDragId: string | null,
    dropIndicatorIndex: number | null,
  ) => void;
  onInstructionFocusHandled: () => void;
  onLightboxOpenChange?: (open: boolean) => void;
  onRecaptureStateChange?: (active: boolean) => void;
}

interface SortableStepCardProps {
  step: CapturedStep;
  stepNumber: number;
  isExpanded: boolean;
  isSelected: boolean;
  isRecapturing: boolean;
  isDeleting: boolean;
  isDragging: boolean;
  showDropIndicatorBefore: boolean;
  showDropIndicatorAfter: boolean;
  showInsertBefore: boolean;
  showInsertAfter: boolean;
  autoFocusInstruction: boolean;
  editRequestToken?: number;
  showCaptionSkeleton: boolean;
  expandedNotice?: string | null;
  onDelete: (stepId: string) => void;
  onStepUpdate: (stepId: string, patch: StepCardStepPatch) => void;
  onOpenLightbox: (stepId: string) => void;
  onToggleExpand: (stepId: string) => void;
  onCollapse: (stepId: string) => void;
  onSelect: (stepId: string) => void;
  onStartRecapture: (step: CapturedStep) => void;
  onMove: (stepId: string, direction: 'up' | 'down') => void;
  onRequestInsertBefore?: () => void;
  onRequestInsertAfter?: () => void;
  onAutoFocusHandled: () => void;
  setCardRef: (element: HTMLElement | null) => void;
  expandedFooter?: ReactNode;
}

function InsertionLine({
  onClick,
  isDropIndicator = false,
  label,
}: {
  onClick?: () => void;
  isDropIndicator?: boolean;
  label: string;
}) {
  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className="group flex w-full items-center py-1 text-left"
        aria-label={label}
      >
        <span className="block h-[2px] flex-1 rounded-full bg-blue-300/80 group-hover:bg-blue-500 group-focus-visible:bg-blue-500 motion-safe:animate-pulse" />
      </button>
    );
  }

  if (!isDropIndicator) {
    return null;
  }

  return (
    <div className="flex w-full items-center py-1" aria-hidden="true">
      <span className="block h-[2px] flex-1 rounded-full bg-blue-600" />
    </div>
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

function SortableStepCard({
  step,
  stepNumber,
  isExpanded,
  isSelected,
  isRecapturing,
  isDeleting,
  isDragging,
  showDropIndicatorBefore,
  showDropIndicatorAfter,
  showInsertBefore,
  showInsertAfter,
  autoFocusInstruction,
  editRequestToken,
  showCaptionSkeleton,
  expandedNotice,
  onDelete,
  onStepUpdate,
  onOpenLightbox,
  onToggleExpand,
  onCollapse,
  onSelect,
  onStartRecapture,
  onMove,
  onRequestInsertBefore,
  onRequestInsertAfter,
  onAutoFocusHandled,
  setCardRef,
  expandedFooter,
}: SortableStepCardProps) {
  const {
    attributes,
    listeners,
    setActivatorNodeRef,
    setNodeRef,
    transform,
    transition,
    isDragging: isSortableDragging,
  } = useSortable({ id: step.id, disabled: isExpanded || isDeleting });

  const cardStep = useMemo(
    () => capturedStepToStepCardStep(step, stepNumber),
    [step, stepNumber],
  );

  return (
    <div
      ref={setNodeRef}
        style={{
          transform: CSS.Transform.toString(transform),
          transition:
          transition ?? 'transform 200ms cubic-bezier(0.16, 1, 0.3, 1)',
      }}
      className="touch-none select-text"
    >
      <StepCard
        step={cardStep}
        isExpanded={isExpanded}
        isSelected={isSelected}
        isRecapturing={isRecapturing}
        isDeleting={isDeleting}
        onDelete={onDelete}
        onDeleteFromExpanded={onDelete}
        onStepUpdate={onStepUpdate}
        onToggleExpand={onToggleExpand}
        onCollapse={onCollapse}
        onSelect={onSelect}
        onOpenLightbox={onOpenLightbox}
        onStartRecapture={() => {
          onStartRecapture(step);
        }}
        onReorder={(direction) => {
          onMove(step.id, direction);
        }}
        isDragging={isDragging || isSortableDragging}
        dragHandleAttributes={attributes}
        dragHandleListeners={listeners}
        setDragHandleRef={setActivatorNodeRef}
        expandedNotice={
          expandedNotice ? (
            <div className="rounded-[8px] border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
              {expandedNotice}
            </div>
          ) : undefined
        }
        expandedFooter={expandedFooter}
        showDropIndicatorBefore={showDropIndicatorBefore}
        showDropIndicatorAfter={showDropIndicatorAfter}
        onRequestInsertBefore={showInsertBefore ? onRequestInsertBefore : undefined}
        onRequestInsertAfter={showInsertAfter ? onRequestInsertAfter : undefined}
        autoFocusInstruction={autoFocusInstruction}
        onAutoFocusInstructionHandled={onAutoFocusHandled}
        editRequestToken={editRequestToken}
        showCaptionSkeleton={showCaptionSkeleton}
        setCardRef={setCardRef}
      />
    </div>
  );
}

export function StepList({
  projectId,
  steps,
  expandedStepId,
  selectedStepId,
  insertionMode,
  deletingStepId,
  activeDragId,
  dropIndicatorIndex,
  focusInstructionStepId,
  editRequestToken,
  showCaptionSkeleton = false,
  onDelete,
  onReorder,
  onStepUpdate,
  onRefreshProject,
  onExpandedStepChange,
  onSelectedStepChange,
  onInsertionModeChange,
  onInsertStep,
  onDragStateChange,
  onInstructionFocusHandled,
  onLightboxOpenChange,
  onRecaptureStateChange,
}: StepListProps) {
  const [lightboxStepId, setLightboxStepId] = useState<string | null>(null);
  const [recaptureStepId, setRecaptureStepId] = useState<string | null>(null);
  const [recaptureError, setRecaptureError] = useState<string | null>(null);
  const cardRefs = useRef(new Map<string, HTMLElement | null>());
  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        distance: 8,
      },
    }),
  );
  const lightboxIndex = useMemo(
    () => steps.findIndex((step) => step.id === lightboxStepId),
    [lightboxStepId, steps],
  );
  const activeDragStep = activeDragId
    ? steps.find((step) => step.id === activeDragId) ?? null
    : null;

  useEffect(() => {
    if (!selectedStepId) {
      return;
    }

    const element = cardRefs.current.get(selectedStepId);
    element?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [selectedStepId]);

  useEffect(() => {
    onLightboxOpenChange?.(lightboxIndex >= 0);
  }, [lightboxIndex, onLightboxOpenChange]);

  useEffect(() => {
    onRecaptureStateChange?.(recaptureStepId !== null);
  }, [onRecaptureStateChange, recaptureStepId]);

  useEffect(() => {
    return () => {
      onLightboxOpenChange?.(false);
      onRecaptureStateChange?.(false);
    };
  }, [onLightboxOpenChange, onRecaptureStateChange]);

  function commitReorder(oldIndex: number, newIndex: number) {
    if (
      oldIndex < 0 ||
      newIndex < 0 ||
      oldIndex >= steps.length ||
      newIndex >= steps.length ||
      oldIndex === newIndex
    ) {
      onDragStateChange(null, null);
      return;
    }

    const previousSteps = [...steps];
    const reordered = arrayMove(steps, oldIndex, newIndex).map((step, index) => ({
      ...step,
      index,
    }));

    onReorder(previousSteps, reordered);
  }

  function handleDragStart(event: DragStartEvent) {
    onInsertionModeChange(false);
    onDragStateChange(String(event.active.id), null);
  }

  function handleDragOver(event: DragOverEvent) {
    const { active, over } = event;

    if (!over) {
      onDragStateChange(String(active.id), null);
      return;
    }

    const overIndex = steps.findIndex((step) => step.id === over.id);
    if (overIndex === -1) {
      onDragStateChange(String(active.id), null);
      return;
    }

    const pointerY = getPointerClientY(event);
    const midpoint = over.rect.top + over.rect.height / 2;
    const nextDropIndex =
      pointerY !== null && pointerY > midpoint ? overIndex + 1 : overIndex;

    onDragStateChange(String(active.id), nextDropIndex);
  }

  function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;

    if (!over || active.id === over.id) {
      onDragStateChange(null, null);
      return;
    }

    const oldIndex = steps.findIndex((step) => step.id === active.id);
    const overIndex = steps.findIndex((step) => step.id === over.id);
    const targetIndex =
      dropIndicatorIndex === null
        ? overIndex
        : dropIndicatorIndex > oldIndex
          ? dropIndicatorIndex - 1
          : dropIndicatorIndex;

    commitReorder(oldIndex, targetIndex);
    onDragStateChange(null, null);
  }

  function handleDragCancel(_event: DragCancelEvent) {
    onDragStateChange(null, null);
  }

  function handleMove(stepId: string, direction: 'up' | 'down') {
    const currentIndex = steps.findIndex((step) => step.id === stepId);

    if (currentIndex === -1) {
      return;
    }

    const nextIndex = direction === 'up' ? currentIndex - 1 : currentIndex + 1;
    commitReorder(currentIndex, nextIndex);
  }

  function handleToggleExpand(stepId: string) {
    if (recaptureStepId && recaptureStepId !== stepId) {
      return;
    }

    setRecaptureError(null);
    onSelectedStepChange(stepId);
    onExpandedStepChange(expandedStepId === stepId ? null : stepId);
  }

  async function handleStartRecapture(step: CapturedStep): Promise<void> {
    try {
      setRecaptureError(null);
      await ensureCapturePermissionFromUserGesture();
      await ensureOriginPermissionFromUserGesture(
        step.url,
        'Open the target website before starting re-capture.',
      );
      onExpandedStepChange(step.id);
      setRecaptureStepId(step.id);
    } catch (error) {
      onExpandedStepChange(step.id);
      setRecaptureError(
        error instanceof Error ? error.message : 'Failed to start re-capture.',
      );
    }
  }

  const recaptureStep = recaptureStepId
    ? steps.find((step) => step.id === recaptureStepId) ?? null
    : null;

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragStart={handleDragStart}
      onDragOver={handleDragOver}
      onDragEnd={handleDragEnd}
      onDragCancel={handleDragCancel}
    >
      <SortableContext
        items={steps.map((step) => step.id)}
        strategy={verticalListSortingStrategy}
      >
        <div className="space-y-2">
          {steps.length === 0 && insertionMode ? (
            <InsertionLine
              onClick={() => {
                onInsertStep(0);
              }}
              label="Insert first step"
            />
          ) : null}

          {steps.map((step, index) => (
            <div
              key={step.id}
              className={
                steps.length > 10 && expandedStepId !== step.id
                  ? '[content-visibility:auto] [contain-intrinsic-size:96px]'
                  : undefined
              }
            >
              <SortableStepCard
                step={step}
                stepNumber={index + 1}
                isExpanded={expandedStepId === step.id}
                isSelected={selectedStepId === step.id}
                isRecapturing={recaptureStepId === step.id}
                isDeleting={deletingStepId === step.id}
                isDragging={activeDragId === step.id}
                showDropIndicatorBefore={dropIndicatorIndex === index}
                showDropIndicatorAfter={
                  index === steps.length - 1 && dropIndicatorIndex === steps.length
                }
                showInsertBefore={insertionMode}
                showInsertAfter={insertionMode && index === steps.length - 1}
                autoFocusInstruction={focusInstructionStepId === step.id}
                editRequestToken={
                  selectedStepId === step.id ? editRequestToken : undefined
                }
                showCaptionSkeleton={showCaptionSkeleton}
                expandedNotice={expandedStepId === step.id ? recaptureError : null}
                onDelete={onDelete}
                onStepUpdate={onStepUpdate}
                onOpenLightbox={setLightboxStepId}
                onToggleExpand={handleToggleExpand}
                onSelect={onSelectedStepChange}
                onCollapse={(stepId) => {
                  if (recaptureStepId === stepId) {
                    return;
                  }

                  onExpandedStepChange(null);
                  setRecaptureError(null);
                }}
                onStartRecapture={(currentStep) => {
                  void handleStartRecapture(currentStep);
                }}
                onMove={handleMove}
                onRequestInsertBefore={() => {
                  onInsertStep(index);
                }}
                onRequestInsertAfter={() => {
                  onInsertStep(index + 1);
                }}
                onAutoFocusHandled={onInstructionFocusHandled}
                setCardRef={(element) => {
                  cardRefs.current.set(step.id, element);
                }}
                expandedFooter={
                  recaptureStep?.id === step.id ? (
                    <RecaptureFlow
                      projectId={projectId}
                      step={recaptureStep}
                      onCancel={() => {
                        setRecaptureStepId(null);
                        setRecaptureError(null);
                      }}
                      onComplete={() => {
                        setRecaptureStepId(null);
                        setRecaptureError(null);
                        void onRefreshProject();
                      }}
                    />
                  ) : undefined
                }
              />
            </div>
          ))}
        </div>
      </SortableContext>

      <DragOverlay adjustScale={false}>
        {activeDragStep ? (
          <div className="w-full max-w-[960px]">
            <StepCard
              step={capturedStepToStepCardStep(
                activeDragStep,
                steps.findIndex((step) => step.id === activeDragStep.id) + 1,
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
              showCaptionSkeleton={showCaptionSkeleton}
            />
          </div>
        ) : null}
      </DragOverlay>

      <ScreenshotLightbox
        open={lightboxIndex >= 0}
        steps={steps}
        currentIndex={Math.max(lightboxIndex, 0)}
        onClose={() => {
          setLightboxStepId(null);
        }}
        onNavigate={(nextIndex) => {
          setLightboxStepId(steps[nextIndex]?.id ?? null);
        }}
      />
    </DndContext>
  );
}
