import { useMemo, useState } from 'react';
import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import type { CapturedStep } from '../../../types/step';
import { ScreenshotLightbox } from './ScreenshotLightbox';
import { StepCard } from './StepCard';

interface StepListProps {
  steps: CapturedStep[];
  onCaptionEdit: (stepId: string, newCaption: string) => void;
  onDelete: (stepId: string) => void;
  onReorder: (steps: CapturedStep[]) => void;
}

interface SortableStepCardProps {
  step: CapturedStep;
  stepNumber: number;
  onCaptionEdit: (stepId: string, newCaption: string) => void;
  onDelete: (stepId: string) => void;
  onPreview: (stepId: string) => void;
}

function SortableStepCard({
  step,
  stepNumber,
  onCaptionEdit,
  onDelete,
  onPreview,
}: SortableStepCardProps) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: step.id });

  return (
    <div
      ref={setNodeRef}
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
      }}
      {...attributes}
      {...listeners}
      className="touch-none"
    >
      <StepCard
        step={step}
        stepNumber={stepNumber}
        onCaptionEdit={onCaptionEdit}
        onDelete={onDelete}
        onPreview={onPreview}
        isDragging={isDragging}
      />
    </div>
  );
}

export function StepList({
  steps,
  onCaptionEdit,
  onDelete,
  onReorder,
}: StepListProps) {
  const [lightboxStepId, setLightboxStepId] = useState<string | null>(null);
  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        distance: 8,
      },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );
  const lightboxIndex = useMemo(
    () => steps.findIndex((step) => step.id === lightboxStepId),
    [lightboxStepId, steps],
  );

  function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;

    if (!over || active.id === over.id) {
      return;
    }

    const oldIndex = steps.findIndex((step) => step.id === active.id);
    const newIndex = steps.findIndex((step) => step.id === over.id);

    if (oldIndex === -1 || newIndex === -1) {
      return;
    }

    const reordered = arrayMove(steps, oldIndex, newIndex).map((step, index) => ({
      ...step,
      index,
    }));

    onReorder(reordered);
  }

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragEnd={handleDragEnd}
    >
      <SortableContext
        items={steps.map((step) => step.id)}
        strategy={verticalListSortingStrategy}
      >
        <div className="space-y-4">
          {steps.map((step, index) => (
            <div key={step.id} className={steps.length > 10 ? '[content-visibility:auto] [contain-intrinsic-size:420px]' : undefined}>
              <SortableStepCard
                step={step}
                stepNumber={index + 1}
                onCaptionEdit={onCaptionEdit}
                onDelete={onDelete}
                onPreview={setLightboxStepId}
              />
            </div>
          ))}
        </div>
      </SortableContext>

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
