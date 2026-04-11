import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react';
import type {
  DraggableAttributes,
  SyntheticListenerMap,
} from '@dnd-kit/core';
import {
  getResolvedCaption,
  getResolvedNotes,
  getResolvedStepType,
  getResolvedTargetElement,
} from '../../../lib/step-editor';
import type { CapturedStep } from '../../../types/step';

export type StepCardActionType =
  | 'click'
  | 'input'
  | 'navigate'
  | 'scroll'
  | 'select'
  | 'checkbox';

export type StepCardStatus = 'unchanged' | 'updated' | 'deleted';

export interface StepCardAnnotationBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface StepCardStepPatch {
  userEditedCaption?: string | null;
  userEditedStepType?: StepCardActionType | null;
  userEditedTargetElement?: string | null;
  userNotes?: string | null;
  screenshotDataUrl?: string | null;
  croppedScreenshotDataUrl?: string | null;
  annotationApplied?: boolean;
}

export interface StepCardStep {
  id: string;
  stepNumber: number;
  thumbnailScreenshot: string | null;
  detailScreenshot: string | null;
  actionType: StepCardActionType;
  targetElement: string;
  caption: string;
  notes: string;
  sourceUrl: string;
  thumbnailAnnotationBounds?: StepCardAnnotationBounds;
  detailAnnotationBounds?: StepCardAnnotationBounds;
  status?: StepCardStatus;
  hasFullScreenshot: boolean;
  hasScreenshot: boolean;
}

interface StepCardProps {
  step: StepCardStep;
  isExpanded: boolean;
  variant?: 'sidepanel' | 'full-page';
  isReorderMode?: boolean;
  isSelected?: boolean;
  isRecapturing?: boolean;
  isDeleting?: boolean;
  onDelete: (stepId: string) => void;
  onDeleteFromExpanded?: (stepId: string) => void;
  onStepUpdate: (stepId: string, patch: StepCardStepPatch) => void;
  onToggleExpand: (stepId: string) => void;
  onCollapse: (stepId: string) => void;
  onSelect?: (stepId: string) => void;
  onOpenLightbox: (stepId: string) => void;
  onStartRecapture?: (stepId: string) => void;
  onReorder: (direction: 'up' | 'down') => void;
  isDragging?: boolean;
  dragHandleAttributes?: DraggableAttributes;
  dragHandleListeners?: SyntheticListenerMap;
  setDragHandleRef?: (element: HTMLElement | null) => void;
  expandedNotice?: ReactNode;
  expandedFooter?: ReactNode;
  showDropIndicatorBefore?: boolean;
  showDropIndicatorAfter?: boolean;
  onRequestInsertBefore?: () => void;
  onRequestInsertAfter?: () => void;
  autoFocusInstruction?: boolean;
  onAutoFocusInstructionHandled?: () => void;
  editRequestToken?: number;
  showCaptionSkeleton?: boolean;
  setCardRef?: (element: HTMLElement | null) => void;
}

const CROP_PADDING = 40;

const ACTION_LABELS: Record<StepCardActionType, string> = {
  click: 'click',
  input: 'input',
  navigate: 'navigate',
  scroll: 'scroll',
  select: 'select',
  checkbox: 'checkbox',
};

const ACTION_OPTIONS: StepCardActionType[] = [
  'click',
  'checkbox',
  'input',
  'navigate',
  'scroll',
  'select',
];

const STATUS_DOT_STYLES: Record<
  Exclude<StepCardStatus, 'unchanged' | 'deleted'>,
  string
> = {
  updated: 'bg-amber-400',
};

function GripIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" className="h-4 w-4 fill-current">
      <circle cx="5" cy="4" r="1.1" />
      <circle cx="11" cy="4" r="1.1" />
      <circle cx="5" cy="8" r="1.1" />
      <circle cx="11" cy="8" r="1.1" />
      <circle cx="5" cy="12" r="1.1" />
      <circle cx="11" cy="12" r="1.1" />
    </svg>
  );
}

function ExpandIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 16 16"
      fill="none"
      className="h-3.5 w-3.5"
    >
      <path
        d="M6 2H2V6M10 2H14V6M6 14H2V10M10 14H14V10"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function PencilIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 16 16"
      fill="none"
      className="h-3.5 w-3.5"
    >
      <path
        d="M10.7 2.3a1 1 0 011.4 0l1.6 1.6a1 1 0 010 1.4l-7.2 7.2L4 13l.5-2.5 7.2-7.2zM3.5 12.5L3 15l2.5-.5"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function TrashIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 16 16"
      fill="none"
      className="h-4 w-4"
    >
      <path
        d="M2.5 4h11M6.5 1.75h3M5 4l.5 8.25a1 1 0 001 .94h2.98a1 1 0 001-.94L11 4"
        stroke="currentColor"
        strokeWidth="1.35"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function CameraIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" className="h-4 w-4">
      <path
        d="M3.5 5.25h9a1.25 1.25 0 011.25 1.25v4.75A1.25 1.25 0 0112.5 12.5h-9A1.25 1.25 0 012.25 11.25V6.5A1.25 1.25 0 013.5 5.25zM5.25 5.25l.7-1.4a.75.75 0 01.67-.41h2.76a.75.75 0 01.67.41l.7 1.4M8 10.75a2 2 0 100-4 2 2 0 000 4z"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function HighlightIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" className="h-4 w-4">
      <path
        d="M3 10.5L10.5 3a1.4 1.4 0 012 0l.5.5a1.4 1.4 0 010 2L5.5 13H3v-2.5zM2.5 13.5h11"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function SwapImageIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" className="h-4 w-4">
      <path
        d="M3 3.5h7.5A1.5 1.5 0 0112 5v6.5A1.5 1.5 0 0110.5 13H3.5A1.5 1.5 0 012 11.5V5A1.5 1.5 0 013.5 3.5h.75M12 6.5l2-2m0 0l-2-2m2 2H7M4.5 10.5l1.75-2 1.5 1.5 2-2.5 1.75 3"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function ChevronUpIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" className="h-4 w-4">
      <path
        d="M4 10l4-4 4 4"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function CopyIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" className="h-4 w-4">
      <path
        d="M5.25 5.25V3.75A1.25 1.25 0 016.5 2.5h5.75A1.25 1.25 0 0113.5 3.75V9.5a1.25 1.25 0 01-1.25 1.25H10.5M5.25 5.25H3.75A1.25 1.25 0 002.5 6.5v5.75a1.25 1.25 0 001.25 1.25H9.5a1.25 1.25 0 001.25-1.25V10.5M5.25 5.25H9.5A1.25 1.25 0 0110.75 6.5v4"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function BoundaryLine({
  onClick,
  isActive,
  label,
}: {
  onClick?: () => void;
  isActive?: boolean;
  label: string;
}) {
  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        aria-label={label}
        className="flex w-full items-center px-3 py-1 text-left"
      >
        <span className="block h-[2px] flex-1 rounded-full bg-blue-300/80 motion-safe:animate-pulse" />
      </button>
    );
  }

  if (!isActive) {
    return null;
  }

  return (
    <div className="flex w-full items-center px-3 py-1" aria-hidden="true">
      <span className="block h-[2px] flex-1 rounded-full bg-blue-600" />
    </div>
  );
}

function getHostname(value: string): string {
  try {
    return new URL(value).hostname.replace(/^www\./i, '');
  } catch {
    return value;
  }
}

function splitCaptionForHighlight(
  caption: string,
  targetElement: string,
): { before: string; match: string; after: string } | null {
  const target = targetElement.trim();

  if (!target) {
    return null;
  }

  const lowerCaption = caption.toLocaleLowerCase();
  const lowerTarget = target.toLocaleLowerCase();
  const matchIndex = lowerCaption.indexOf(lowerTarget);

  if (matchIndex === -1) {
    return null;
  }

  return {
    before: caption.slice(0, matchIndex),
    match: caption.slice(matchIndex, matchIndex + target.length),
    after: caption.slice(matchIndex + target.length),
  };
}

function renderCaption(caption: string, targetElement: string) {
  const parts = splitCaptionForHighlight(caption, targetElement);

  if (!parts) {
    return caption;
  }

  return (
    <>
      {parts.before}
      <strong className="font-semibold text-[#171717]">{parts.match}</strong>
      {parts.after}
    </>
  );
}

function clampPercent(value: number): number {
  return Math.max(0, Math.min(100, value));
}

function getAnnotationTargetRect(step: CapturedStep) {
  return step.resolvedCapture?.targetRect ?? step.elementMetadata.boundingRect;
}

function getAnnotationCropRect(step: CapturedStep) {
  return step.resolvedCapture?.cropRect ?? null;
}

function toThumbnailBounds(step: CapturedStep): StepCardAnnotationBounds {
  const boundingRect = getAnnotationTargetRect(step);
  const cropRect = getAnnotationCropRect(step);
  const hasCroppedImage = Boolean(step.croppedScreenshotDataUrl);

  if (hasCroppedImage && cropRect) {
    const cropWidth = Math.max(cropRect.width, 1);
    const cropHeight = Math.max(cropRect.height, 1);

    return {
      x: clampPercent(((boundingRect.left - cropRect.left) / cropWidth) * 100),
      y: clampPercent(((boundingRect.top - cropRect.top) / cropHeight) * 100),
      width: clampPercent((boundingRect.width / cropWidth) * 100),
      height: clampPercent((boundingRect.height / cropHeight) * 100),
    };
  }

  const captureWidth =
    step.captureViewport?.width ?? Math.max(boundingRect.right + CROP_PADDING, 1);
  const captureHeight =
    step.captureViewport?.height ?? Math.max(boundingRect.bottom + CROP_PADDING, 1);

  return {
    x: (boundingRect.left / captureWidth) * 100,
    y: (boundingRect.top / captureHeight) * 100,
    width: (boundingRect.width / captureWidth) * 100,
    height: (boundingRect.height / captureHeight) * 100,
  };
}

function toDetailBounds(
  step: CapturedStep,
  thumbnailBounds: StepCardAnnotationBounds,
): StepCardAnnotationBounds {
  const boundingRect = getAnnotationTargetRect(step);
  const captureViewport = step.captureViewport;

  if (!step.screenshotDataUrl || !captureViewport) {
    return thumbnailBounds;
  }

  return {
    x: clampPercent((boundingRect.left / Math.max(captureViewport.width, 1)) * 100),
    y: clampPercent((boundingRect.top / Math.max(captureViewport.height, 1)) * 100),
    width: clampPercent((boundingRect.width / Math.max(captureViewport.width, 1)) * 100),
    height: clampPercent((boundingRect.height / Math.max(captureViewport.height, 1)) * 100),
  };
}

export function getStepCardAnnotationBounds(step: CapturedStep): {
  thumbnail: StepCardAnnotationBounds;
  detail: StepCardAnnotationBounds;
} {
  const thumbnail = toThumbnailBounds(step);

  return {
    thumbnail,
    detail: toDetailBounds(step, thumbnail),
  };
}

function shouldRenderSyntheticAnnotation(step: CapturedStep): boolean {
  // Original recorded screenshots already include the capture-time highlight
  // burned into the image. Drawing the synthetic overlay on top of those
  // older captures produces the thin stray yellow line seen in the results
  // page. Newer resolved-capture screenshots rely on synthetic bounds and
  // should continue to render them.
  return !(step.annotationApplied && !step.resolvedCapture?.cropRect);
}

export function capturedStepToStepCardStep(
  step: CapturedStep,
  stepNumber: number,
): StepCardStep {
  const annotationBounds = shouldRenderSyntheticAnnotation(step)
    ? getStepCardAnnotationBounds(step)
    : null;
  const hasFullScreenshot = Boolean(step.screenshotDataUrl && step.captureViewport);

  return {
    id: step.id,
    stepNumber,
    thumbnailScreenshot: step.croppedScreenshotDataUrl ?? step.screenshotDataUrl ?? null,
    detailScreenshot:
      step.screenshotDataUrl ??
      step.croppedScreenshotDataUrl ??
      null,
    actionType: getResolvedStepType(step),
    targetElement: getResolvedTargetElement(step),
    caption: getResolvedCaption(step),
    notes: getResolvedNotes(step),
    sourceUrl: step.url,
    thumbnailAnnotationBounds: annotationBounds?.thumbnail,
    detailAnnotationBounds: annotationBounds?.detail,
    hasFullScreenshot,
    hasScreenshot: Boolean(step.screenshotDataUrl || step.croppedScreenshotDataUrl),
  };
}

function autosizeTextarea(element: HTMLTextAreaElement | null): void {
  if (!element) {
    return;
  }

  element.style.height = '0px';
  element.style.height = `${element.scrollHeight}px`;
}

function isEditableElement(target: EventTarget | null): target is HTMLElement {
  return (
    target instanceof HTMLElement &&
    (target instanceof HTMLInputElement ||
      target instanceof HTMLTextAreaElement ||
      target instanceof HTMLSelectElement ||
      target.isContentEditable)
  );
}

export function StepCard({
  step,
  isExpanded,
  variant = 'sidepanel',
  isReorderMode = false,
  isSelected = false,
  isRecapturing = false,
  isDeleting = false,
  onDelete,
  onDeleteFromExpanded,
  onStepUpdate,
  onToggleExpand,
  onCollapse,
  onSelect,
  onOpenLightbox,
  onStartRecapture,
  onReorder,
  isDragging = false,
  dragHandleAttributes,
  dragHandleListeners,
  setDragHandleRef,
  expandedNotice,
  expandedFooter,
  showDropIndicatorBefore = false,
  showDropIndicatorAfter = false,
  onRequestInsertBefore,
  onRequestInsertAfter,
  autoFocusInstruction = false,
  onAutoFocusInstructionHandled,
  editRequestToken,
  showCaptionSkeleton = false,
  setCardRef,
}: StepCardProps) {
  const isFullPageVariant = variant === 'full-page';
  const allowHeaderToggle = true;
  const showManagementActions = !isFullPageVariant;
  const showDragHandle = showManagementActions || isFullPageVariant;
  const allowScreenshotUpload = true;
  const [isCompactEditing, setIsCompactEditing] = useState(false);
  const [compactDraftCaption, setCompactDraftCaption] = useState(step.caption);
  const [instructionDraft, setInstructionDraft] = useState(step.caption);
  const [actionDraft, setActionDraft] = useState(step.actionType);
  const [targetDraft, setTargetDraft] = useState(step.targetElement);
  const [notesDraft, setNotesDraft] = useState(step.notes);
  const [copiedSource, setCopiedSource] = useState(false);
  const [expandedHeight, setExpandedHeight] = useState(0);
  const [isUploadDragOver, setIsUploadDragOver] = useState(false);
  const lastEditRequestTokenRef = useRef<number | undefined>(undefined);
  const compactInputRef = useRef<HTMLInputElement | null>(null);
  const instructionRef = useRef<HTMLTextAreaElement | null>(null);
  const notesRef = useRef<HTMLTextAreaElement | null>(null);
  const targetInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const expandedContentRef = useRef<HTMLDivElement | null>(null);
  const hostname = useMemo(() => getHostname(step.sourceUrl), [step.sourceUrl]);

  useEffect(() => {
    if (!isCompactEditing) {
      setCompactDraftCaption(step.caption);
    }
  }, [isCompactEditing, step.caption]);

  useEffect(() => {
    setInstructionDraft(step.caption);
    setActionDraft(step.actionType);
    setTargetDraft(step.targetElement);
    setNotesDraft(step.notes);
  }, [step.actionType, step.caption, step.notes, step.targetElement]);

  useEffect(() => {
    if (isExpanded) {
      setIsCompactEditing(false);
    }
  }, [isExpanded]);

  useEffect(() => {
    if (!isExpanded || !autoFocusInstruction || !instructionRef.current) {
      return;
    }

    const textarea = instructionRef.current;
    textarea.focus();
    const position = textarea.value.length;
    textarea.setSelectionRange(position, position);
    onAutoFocusInstructionHandled?.();
  }, [autoFocusInstruction, isExpanded, onAutoFocusInstructionHandled]);

  useEffect(() => {
    if (
      editRequestToken === undefined ||
      editRequestToken === lastEditRequestTokenRef.current
    ) {
      return;
    }

    lastEditRequestTokenRef.current = editRequestToken;
    onSelect?.(step.id);

    if (isExpanded) {
      const textarea = instructionRef.current;
      if (!textarea) {
        return;
      }

      textarea.focus();
      const position = textarea.value.length;
      textarea.setSelectionRange(position, position);
      return;
    }

    setCompactDraftCaption(step.caption);
    setIsCompactEditing(true);
  }, [editRequestToken, isExpanded, onSelect, step.caption, step.id]);

  useEffect(() => {
    if (!isCompactEditing || !compactInputRef.current) {
      return;
    }

    const input = compactInputRef.current;
    const caretPosition = input.value.length;
    input.focus();
    input.setSelectionRange(caretPosition, caretPosition);
  }, [isCompactEditing]);

  useEffect(() => {
    autosizeTextarea(instructionRef.current);
    autosizeTextarea(notesRef.current);
  }, [instructionDraft, notesDraft, isExpanded]);

  useEffect(() => {
    const element = expandedContentRef.current;
    if (!element) {
      setExpandedHeight(0);
      return;
    }

    const updateHeight = () => {
      setExpandedHeight(element.scrollHeight);
    };

    updateHeight();

    const observer =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            updateHeight();
          })
        : null;

    observer?.observe(element);

    return () => {
      observer?.disconnect();
    };
  }, [expandedFooter, expandedNotice, instructionDraft, isExpanded, notesDraft]);

  useEffect(() => {
    if (!copiedSource) {
      return;
    }

    const timeoutId = window.setTimeout(() => {
      setCopiedSource(false);
    }, 1500);

    return () => {
      window.clearTimeout(timeoutId);
    };
  }, [copiedSource]);

  function commitCaption(nextValue: string) {
    const trimmed = nextValue.trim();
    setCompactDraftCaption(trimmed);
    setInstructionDraft(trimmed);
    setIsCompactEditing(false);
    onStepUpdate(step.id, {
      userEditedCaption: trimmed || null,
    });
  }

  function commitTargetElement(nextValue: string) {
    const trimmed = nextValue.trim();
    setTargetDraft(trimmed);
    onStepUpdate(step.id, {
      userEditedTargetElement: trimmed || null,
    });
  }

  function commitNotes(nextValue: string) {
    const trimmed = nextValue.trim();
    setNotesDraft(nextValue);
    onStepUpdate(step.id, {
      userNotes: trimmed || null,
    });
  }

  async function handleCopySource() {
    try {
      await navigator.clipboard.writeText(step.sourceUrl);
      setCopiedSource(true);
    } catch {
      setCopiedSource(false);
    }
  }

  function stopEvent(event: { stopPropagation: () => void }) {
    event.stopPropagation();
  }

  function openScreenshotPicker() {
    fileInputRef.current?.click();
  }

  async function uploadScreenshot(file: File) {
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();

      reader.onload = () => {
        if (typeof reader.result === 'string') {
          resolve(reader.result);
          return;
        }

        reject(new Error('Invalid file result'));
      };

      reader.onerror = () => {
        reject(reader.error ?? new Error('Failed to read screenshot'));
      };

      reader.readAsDataURL(file);
    }).catch(() => null);

    if (!dataUrl) {
      return;
    }

    onStepUpdate(step.id, {
      screenshotDataUrl: dataUrl,
      croppedScreenshotDataUrl: dataUrl,
      annotationApplied: false,
    });
  }

  function handleHeaderKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.target !== event.currentTarget) {
      return;
    }

    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      if (!isRecapturing && !isDeleting) {
        onToggleExpand(step.id);
      }
    }
  }

  function handleEscapeCapture(event: ReactKeyboardEvent<HTMLElement>) {
    if (!isExpanded || event.key !== 'Escape') {
      return;
    }

    event.stopPropagation();

    if (isEditableElement(event.target)) {
      event.preventDefault();
      event.target.blur();
      return;
    }

    if (!isRecapturing) {
      event.preventDefault();
      onCollapse(step.id);
    }
  }

  const cardMaxHeight = isDeleting
    ? 0
    : isExpanded
      ? expandedHeight + 160
      : 128;

  const statusDotClass =
    step.status && step.status in STATUS_DOT_STYLES
      ? STATUS_DOT_STYLES[step.status as keyof typeof STATUS_DOT_STYLES]
      : null;

  const expandedBodyId = `snapdoc-step-expanded-${step.id}`;

  return (
    <article
      ref={setCardRef}
      onKeyDownCapture={handleEscapeCapture}
      onMouseDownCapture={() => {
        onSelect?.(step.id);
      }}
      style={{
        maxHeight: `${cardMaxHeight}px`,
      }}
      className={`group relative overflow-hidden rounded-[10px] border bg-white transition-[max-height,opacity,transform,box-shadow,border-color] duration-200 ease-out ${
        isDeleting
          ? 'pointer-events-none -translate-y-1 opacity-0'
          : ''
      } ${
        isSelected
          ? 'outline outline-2 outline-offset-2 outline-blue-600'
          : ''
      } ${
        isExpanded
          ? 'border-blue-200 shadow-[0_8px_24px_rgba(0,0,0,0.10)]'
          : isDragging
            ? 'scale-[1.02] border-[#D4D4D4] opacity-95 shadow-[0_12px_32px_rgba(0,0,0,0.16)]'
            : 'border-[#E5E5E5] shadow-[0_1px_3px_rgba(0,0,0,0.04)] hover:border-[#D4D4D4] hover:shadow-[0_2px_8px_rgba(0,0,0,0.08)]'
      } ${
        isReorderMode && !isExpanded && !isDragging
          ? 'border-dashed border-[#BFDBFE] bg-blue-50/30'
          : ''
      } focus-within:border-blue-600 focus-within:shadow-[0_0_0_2px_rgba(37,99,235,0.18)] select-text`}
    >
      <BoundaryLine
        onClick={onRequestInsertBefore}
        isActive={showDropIndicatorBefore}
        label={`Insert step before step ${step.stepNumber}`}
      />

      {isExpanded ? (
        <span
          aria-hidden="true"
          className="absolute inset-y-0 left-0 z-10 w-[3px] rounded-l-[10px] bg-blue-600"
        />
      ) : null}

      <div
        {...(allowHeaderToggle
          ? {
              role: 'button',
              tabIndex: 0,
              'aria-expanded': isExpanded,
              'aria-controls': expandedBodyId,
              onClick: () => {
                onSelect?.(step.id);
                if (!isRecapturing && !isDeleting) {
                  onToggleExpand(step.id);
                }
              },
              onKeyDown: handleHeaderKeyDown,
            }
          : {})}
        className="relative flex min-h-[92px] items-center gap-3 px-4 py-3"
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) {
              void uploadScreenshot(file);
            }
            event.target.value = '';
          }}
        />

        <div className="flex w-12 shrink-0 items-center justify-center gap-2 self-stretch">
          {showDragHandle ? (
            <button
              type="button"
              ref={setDragHandleRef}
              {...dragHandleAttributes}
              {...dragHandleListeners}
              aria-label={`Reorder step ${step.stepNumber}. Use drag or Shift plus arrow keys to move.`}
              onClick={stopEvent}
              onKeyDown={(event) => {
                event.stopPropagation();

                if (event.shiftKey && event.key === 'ArrowUp') {
                  event.preventDefault();
                  onReorder('up');
                }

                if (event.shiftKey && event.key === 'ArrowDown') {
                  event.preventDefault();
                  onReorder('down');
                }
              }}
              className={`snap-focus-ring inline-flex shrink-0 select-none items-center justify-center rounded-md text-[#737373] transition-all duration-150 ease-out group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100 ${
                isReorderMode
                  ? 'h-9 w-7 bg-blue-50 text-blue-700 opacity-100'
                  : 'h-8 w-5 opacity-0'
              }`}
            >
              <GripIcon />
            </button>
          ) : null}

          <div className="flex items-center gap-1">
            <span
              className={`snap-type-step-number ${
                isExpanded ? 'text-blue-600' : 'text-[#171717]'
              }`}
            >
              {step.stepNumber}.
            </span>
            {statusDotClass ? (
              <span
                aria-hidden="true"
                className={`mt-0.5 h-2 w-2 shrink-0 rounded-full ${statusDotClass}`}
              />
            ) : null}
          </div>
        </div>

        <button
          type="button"
          aria-label={
            step.hasScreenshot
              ? `${isExpanded ? 'Collapse' : 'Expand'} step ${step.stepNumber}`
              : `Upload screenshot for step ${step.stepNumber}`
          }
          onClick={(event) => {
            stopEvent(event);
            onSelect?.(step.id);

            if (!step.hasScreenshot && isFullPageVariant) {
              openScreenshotPicker();
              return;
            }

            if (!isRecapturing) {
              onToggleExpand(step.id);
            }
          }}
          onDragOver={
            !step.hasScreenshot && isFullPageVariant
              ? (event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  setIsUploadDragOver(true);
                }
              : undefined
          }
          onDragLeave={
            !step.hasScreenshot && isFullPageVariant
              ? (event) => {
                  event.stopPropagation();
                  setIsUploadDragOver(false);
                }
              : undefined
          }
          onDrop={
            !step.hasScreenshot && isFullPageVariant
              ? (event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  setIsUploadDragOver(false);
                  const file = event.dataTransfer.files?.[0];
                  if (file) {
                    void uploadScreenshot(file);
                  }
                }
              : undefined
          }
          className={`snap-focus-ring relative w-[40%] max-w-[360px] min-w-[116px] shrink-0 overflow-hidden rounded-[8px] border border-[#E5E5E5] bg-[#FAFAFA] text-left transition-transform duration-150 ease-out hover:scale-[1.01] ${
            !step.hasScreenshot && isFullPageVariant && isUploadDragOver
              ? 'border-blue-600 bg-blue-50'
              : ''
          }`}
        >
          {step.hasScreenshot && step.thumbnailScreenshot ? (
            <img
              src={step.thumbnailScreenshot}
              alt={`Screenshot for step ${step.stepNumber}`}
              loading="lazy"
              decoding="async"
              className="h-20 w-full object-cover"
            />
          ) : (
            <div className="flex h-20 w-full items-center justify-center bg-[#F5F5F5] px-3 text-center text-[12px] text-[#737373]">
              No screenshot
            </div>
          )}

          {step.hasScreenshot && step.thumbnailAnnotationBounds ? (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute rounded-[4px] border-2 border-amber-400 bg-amber-400/15 shadow-[0_0_0_1px_rgba(251,191,36,0.24)]"
              style={{
                left: `${step.thumbnailAnnotationBounds.x}%`,
                top: `${step.thumbnailAnnotationBounds.y}%`,
                width: `${step.thumbnailAnnotationBounds.width}%`,
                height: `${step.thumbnailAnnotationBounds.height}%`,
              }}
            />
          ) : null}

          {step.hasScreenshot ? (
            <span className="pointer-events-none absolute top-2 right-2 inline-flex h-6 w-6 items-center justify-center rounded-full bg-black/60 text-white opacity-0 transition-all duration-150 ease-out group-hover:opacity-100 group-focus-within:opacity-100">
              <ExpandIcon />
            </span>
          ) : null}
        </button>

        <div className="min-w-0 flex-1">
          <div className="mb-1 flex items-center gap-2">
            <span className="inline-flex items-center rounded-[4px] bg-[#F5F5F5] px-1.5 py-0.5 text-[11px] text-[#737373]">
              {ACTION_LABELS[step.actionType]}
            </span>
          </div>

          {!isExpanded && isCompactEditing ? (
            <input
              ref={compactInputRef}
              aria-label={`Edit caption for step ${step.stepNumber}`}
              value={compactDraftCaption}
              onClick={stopEvent}
              onChange={(event) => {
                setCompactDraftCaption(event.target.value);
              }}
              onBlur={() => {
                commitCaption(compactDraftCaption);
              }}
              onKeyDown={(event) => {
                event.stopPropagation();

                if (event.key === 'Enter') {
                  event.preventDefault();
                  commitCaption(compactDraftCaption);
                }

                if (event.key === 'Escape') {
                  event.preventDefault();
                  setCompactDraftCaption(step.caption);
                  setIsCompactEditing(false);
                }
              }}
              className="snap-focus-ring w-full rounded-md border border-[#D4D4D4] bg-white px-2 py-1 snap-type-caption transition-all duration-150 ease-out"
            />
          ) : (
            <div className="flex items-center gap-2">
              {isExpanded ? (
                showCaptionSkeleton ? (
                  <div className="min-w-0 flex-1 space-y-2 py-1">
                    <div className="snap-skeleton h-4 w-4/5 rounded-full" />
                    <div className="snap-skeleton h-4 w-2/3 rounded-full" />
                  </div>
                ) : (
                  <div
                    className="min-w-0 flex-1 snap-type-caption"
                    style={{
                      display: '-webkit-box',
                      WebkitBoxOrient: 'vertical',
                      WebkitLineClamp: 2,
                      overflow: 'hidden',
                    }}
                  >
                    {renderCaption(step.caption, step.targetElement)}
                  </div>
                )
              ) : (
                <button
                  type="button"
                  aria-label={`Edit caption for step ${step.stepNumber}`}
                  onClick={(event) => {
                    stopEvent(event);
                    setIsCompactEditing(true);
                  }}
                  className="snap-focus-ring flex min-w-0 flex-1 items-center gap-2 rounded-md text-left"
                >
                  {showCaptionSkeleton ? (
                    <span className="min-w-0 flex-1 space-y-2 py-1">
                      <span className="snap-skeleton block h-4 w-4/5 rounded-full" />
                      <span className="snap-skeleton block h-4 w-2/3 rounded-full" />
                    </span>
                  ) : (
                    <span
                      className="min-w-0 flex-1 snap-type-caption"
                      style={{
                        display: '-webkit-box',
                        WebkitBoxOrient: 'vertical',
                        WebkitLineClamp: 2,
                        overflow: 'hidden',
                      }}
                    >
                      {renderCaption(step.caption, step.targetElement)}
                    </span>
                  )}
                  <span className="shrink-0 text-[#6B7280] opacity-0 transition-all duration-150 ease-out group-hover:opacity-60 group-focus-within:opacity-60">
                    <PencilIcon />
                  </span>
                </button>
              )}
            </div>
          )}

          {hostname ? (
            <p className="mt-1 truncate snap-type-url">{hostname}</p>
          ) : null}
        </div>

        {showManagementActions || (isFullPageVariant && !isExpanded) ? (
          <div className="flex h-full w-8 shrink-0 items-center justify-center">
            <button
              type="button"
              aria-label={`Delete step ${step.stepNumber}`}
              onClick={(event) => {
                stopEvent(event);
                onDelete(step.id);
              }}
              className={`snap-focus-ring inline-flex h-8 w-8 items-center justify-center rounded-md transition-all duration-150 ease-out hover:text-[#EF4444] focus-visible:opacity-100 ${
                isFullPageVariant
                  ? 'text-[#A3A3A3] opacity-0 group-hover:opacity-100 group-focus-within:opacity-100'
                  : 'text-[#6B7280] opacity-0 group-hover:opacity-100 group-focus-within:opacity-100'
              }`}
            >
              <TrashIcon />
            </button>
          </div>
        ) : null}
      </div>

      <div
        id={expandedBodyId}
        aria-hidden={!isExpanded}
        className={`overflow-hidden transition-[max-height,opacity,transform] duration-200 ease-out ${
          isExpanded ? 'opacity-100 translate-y-0' : 'opacity-0 -translate-y-1'
        }`}
        style={{
          maxHeight: isExpanded ? `${expandedHeight}px` : '0px',
        }}
      >
        <div ref={expandedContentRef} className="border-t border-[#E5E5E5] px-4 py-4">
          <div className="mb-4 flex items-start justify-end gap-3">
            {allowHeaderToggle ? (
              <button
                type="button"
                aria-label={`Collapse step ${step.stepNumber}`}
                disabled={isRecapturing}
                onClick={() => {
                  onCollapse(step.id);
                }}
                className="snap-focus-ring snap-ghost-button inline-flex h-8 w-8 items-center justify-center rounded-md text-[#737373] disabled:cursor-not-allowed disabled:text-[#6B7280]"
              >
                <ChevronUpIcon />
              </button>
            ) : null}
          </div>

          <div className="grid gap-4 min-[860px]:grid-cols-2">
            <div className="space-y-3">
              {step.hasScreenshot && step.detailScreenshot ? (
                <button
                  type="button"
                  onClick={() => {
                    onOpenLightbox(step.id);
                  }}
                  className="snap-focus-ring group/screenshot relative block overflow-hidden rounded-[8px] bg-[#FAFAFA] text-left shadow-[0_1px_3px_rgba(0,0,0,0.04)] transition-transform duration-150 ease-out hover:scale-[1.01]"
                >
                  <img
                    src={step.detailScreenshot}
                    alt={`Expanded screenshot for step ${step.stepNumber}`}
                    className="max-h-[320px] w-full object-contain"
                  />

                  {step.detailAnnotationBounds ? (
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute rounded-[4px] border-2 border-amber-400 bg-amber-400/15 shadow-[0_0_0_1px_rgba(251,191,36,0.24)]"
                      style={{
                        left: `${step.detailAnnotationBounds.x}%`,
                        top: `${step.detailAnnotationBounds.y}%`,
                        width: `${step.detailAnnotationBounds.width}%`,
                        height: `${step.detailAnnotationBounds.height}%`,
                      }}
                    />
                  ) : null}

                  <span className="pointer-events-none absolute top-3 right-3 inline-flex h-8 w-8 items-center justify-center rounded-full bg-black/60 text-white opacity-0 transition-all duration-150 ease-out group-hover/screenshot:opacity-100 group-focus-within/screenshot:opacity-100">
                    <ExpandIcon />
                  </span>
                </button>
              ) : allowScreenshotUpload ? (
                <div
                  onDragOver={(event) => {
                    event.preventDefault();
                    setIsUploadDragOver(true);
                  }}
                  onDragLeave={() => {
                    setIsUploadDragOver(false);
                  }}
                  onDrop={(event) => {
                    event.preventDefault();
                    setIsUploadDragOver(false);
                    const file = event.dataTransfer.files[0];
                    if (file) {
                      void uploadScreenshot(file);
                    }
                  }}
                  onClick={() => {
                    openScreenshotPicker();
                  }}
                  className={`cursor-pointer rounded-[8px] border border-dashed px-4 py-10 text-center transition-all duration-150 ease-out ${
                    isUploadDragOver
                      ? 'border-blue-600 bg-blue-50'
                      : 'border-[#D4D4D4] bg-[#FAFAFA]'
                  }`}
                >
                  <p className="text-[15px] font-medium text-[#171717]">
                    {isFullPageVariant ? 'Click or drag an image to add a screenshot' : 'Upload Screenshot'}
                  </p>
                  <p className="mt-1 snap-type-url">
                    {isFullPageVariant
                      ? 'Choose an image or drop one here to attach it to this step.'
                      : 'Drag an image here or choose a file to attach to this step.'}
                  </p>
                  <button
                    type="button"
                    onClick={(event) => {
                      stopEvent(event);
                      openScreenshotPicker();
                    }}
                    className="snap-focus-ring mt-3 inline-flex items-center gap-1.5 rounded-md px-3 py-2 text-[13px] font-medium text-blue-600 transition hover:bg-blue-50"
                  >
                    <CameraIcon />
                    <span>{isFullPageVariant ? 'Choose image' : 'Choose file'}</span>
                  </button>
                </div>
              ) : (
                <div className="flex min-h-[220px] items-center justify-center rounded-[8px] border border-[#E5E5E5] bg-[#F5F5F5] px-4 text-center text-[13px] text-[#737373] shadow-[0_1px_3px_rgba(0,0,0,0.04)]">
                  No screenshot
                </div>
              )}

              {step.hasScreenshot && !step.hasFullScreenshot ? (
                <p className="snap-type-url">
                  Full screenshot detail is unavailable for this older capture. Snapdoc is
                  showing the cropped image instead.
                </p>
              ) : null}

              {showManagementActions ? (
                <div className="flex flex-wrap gap-3">
                  {onStartRecapture ? (
                    <button
                      type="button"
                      onClick={() => {
                        onStartRecapture(step.id);
                      }}
                      disabled={isRecapturing}
                      className="snap-focus-ring snap-ghost-button inline-flex items-center gap-1.5 rounded-md px-1 py-1 text-[13px] font-medium text-[#737373] disabled:cursor-not-allowed disabled:text-[#6B7280]"
                    >
                      <CameraIcon />
                      <span>{isRecapturing ? 'Re-capturing...' : 'Re-capture this step'}</span>
                    </button>
                  ) : null}
                  <button
                    type="button"
                    disabled
                    className="inline-flex items-center gap-1.5 rounded-md px-1 py-1 text-[13px] font-medium text-[#6B7280]"
                  >
                    <HighlightIcon />
                    <span>Edit annotation</span>
                    <span className="text-[11px]">Coming soon</span>
                  </button>
                  <button
                    type="button"
                    disabled
                    className="inline-flex items-center gap-1.5 rounded-md px-1 py-1 text-[13px] font-medium text-[#6B7280]"
                  >
                    <SwapImageIcon />
                    <span>Replace screenshot</span>
                    <span className="text-[11px]">Coming soon</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      (onDeleteFromExpanded ?? onDelete)(step.id);
                    }}
                    className="snap-focus-ring inline-flex items-center gap-1.5 rounded-md px-1 py-1 text-[13px] font-medium text-[#6B7280] transition-all duration-150 ease-out hover:bg-red-50 hover:text-[#EF4444]"
                  >
                    <TrashIcon />
                    <span>Delete Step</span>
                  </button>
                </div>
              ) : null}

              {expandedNotice}
            </div>

            <div className="space-y-4">
              <label className="block">
                <span className="text-[11px] font-medium uppercase tracking-[0.05em] text-[#737373]">
                  Instruction
                </span>
                {showCaptionSkeleton ? (
                  <div className="mt-1 space-y-2 rounded-[8px] border border-[#E5E5E5] bg-white px-3 py-3">
                    <div className="snap-skeleton h-4 w-5/6 rounded-full" />
                    <div className="snap-skeleton h-4 w-2/3 rounded-full" />
                    <div className="snap-skeleton h-4 w-3/4 rounded-full" />
                  </div>
                ) : (
                <textarea
                  ref={instructionRef}
                  value={instructionDraft}
                  rows={1}
                  onChange={(event) => {
                    setInstructionDraft(event.target.value);
                    autosizeTextarea(event.target);
                  }}
                  onBlur={() => {
                    commitCaption(instructionDraft);
                  }}
                  className="snap-focus-ring mt-1 block w-full resize-none overflow-hidden rounded-[8px] border border-[#E5E5E5] bg-white px-3 py-2 text-[15px] text-[#171717] transition-all duration-150 ease-out"
                />
                )}
              </label>

              <label className="block">
                <span className="text-[11px] font-medium uppercase tracking-[0.05em] text-[#737373]">
                  Action
                </span>
                <select
                  value={actionDraft}
                  onChange={(event) => {
                    const nextValue = event.target.value as StepCardActionType;
                    setActionDraft(nextValue);
                    onStepUpdate(step.id, {
                      userEditedStepType: nextValue,
                    });
                  }}
                  className="snap-focus-ring mt-1 block w-full rounded-[8px] border border-[#E5E5E5] bg-white px-3 py-2 text-[13px] text-[#171717] transition-all duration-150 ease-out"
                >
                  {ACTION_OPTIONS.map((actionType) => (
                    <option key={actionType} value={actionType}>
                      {ACTION_LABELS[actionType]}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block">
                <span className="text-[11px] font-medium uppercase tracking-[0.05em] text-[#737373]">
                  Target Element
                </span>
                <input
                  ref={targetInputRef}
                  type="text"
                  value={targetDraft}
                  onChange={(event) => {
                    setTargetDraft(event.target.value);
                  }}
                  onBlur={() => {
                    commitTargetElement(targetDraft);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault();
                      commitTargetElement(targetDraft);
                      targetInputRef.current?.blur();
                    }
                  }}
                  className="snap-focus-ring mt-1 block w-full rounded-[8px] border border-[#E5E5E5] bg-white px-3 py-2 text-[13px] text-[#171717] transition-all duration-150 ease-out"
                />
              </label>

              <div>
                <span className="text-[11px] font-medium uppercase tracking-[0.05em] text-[#737373]">
                  Source
                </span>
                <div className="mt-1 flex items-center gap-2 rounded-[8px] border border-[#E5E5E5] bg-white px-3 py-2">
                  {step.sourceUrl ? (
                    <a
                      href={step.sourceUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="snap-focus-ring min-w-0 flex-1 truncate text-[13px] text-blue-600 underline-offset-2 hover:underline"
                    >
                      {step.sourceUrl}
                    </a>
                  ) : (
                    <span className="min-w-0 flex-1 truncate snap-type-url">
                      No source URL yet
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      void handleCopySource();
                    }}
                    disabled={!step.sourceUrl}
                    className="snap-focus-ring snap-ghost-button inline-flex items-center gap-1 rounded-md px-2 py-1 text-[13px] font-medium text-[#737373]"
                  >
                    <CopyIcon />
                    <span>{copiedSource ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
              </div>

              <label className="block">
                <span className="text-[11px] font-medium uppercase tracking-[0.05em] text-[#737373]">
                  Notes
                </span>
                <textarea
                  ref={notesRef}
                  value={notesDraft}
                  rows={1}
                  placeholder="Add notes about this step..."
                  onChange={(event) => {
                    setNotesDraft(event.target.value);
                    autosizeTextarea(event.target);
                  }}
                  onBlur={() => {
                    commitNotes(notesDraft);
                  }}
                  className="snap-focus-ring mt-1 block w-full resize-none overflow-hidden rounded-[8px] border border-[#E5E5E5] bg-white px-3 py-2 text-[13px] text-[#171717] transition-all duration-150 ease-out placeholder:text-[#6B7280]"
                />
              </label>

              {isFullPageVariant ? (
                <div>
                  <button
                    type="button"
                    onClick={() => {
                      (onDeleteFromExpanded ?? onDelete)(step.id);
                    }}
                    className="snap-focus-ring inline-flex items-center gap-1.5 rounded-md px-1 py-1 text-[13px] font-medium text-[#A3A3A3] transition-all duration-150 ease-out hover:bg-red-50 hover:text-[#EF4444]"
                  >
                    <TrashIcon />
                    <span>Delete Step</span>
                  </button>
                </div>
              ) : null}
            </div>
          </div>

          {expandedFooter ? <div className="mt-4">{expandedFooter}</div> : null}
        </div>
      </div>

      <BoundaryLine
        onClick={onRequestInsertAfter}
        isActive={showDropIndicatorAfter}
        label={`Insert step after step ${step.stepNumber}`}
      />
    </article>
  );
}
