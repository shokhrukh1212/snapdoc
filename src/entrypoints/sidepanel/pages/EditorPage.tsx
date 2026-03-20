import { useCallback, useEffect, useRef, useState } from 'react';
import { getProjectSourceDomain } from '../../../lib/project-metadata';
import { getProject } from '../../../lib/storage';
import type { CapturedStep, SnapdocProject } from '../../../types/step';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { EmptyState } from '../components/EmptyState';
import { ExportMenu } from '../components/ExportMenu';
import { NavHeader } from '../components/NavHeader';
import { StepList } from '../components/StepList';
import { Toast } from '../components/Toast';
import { useNavigation } from '../context/NavigationContext';
import { useProjects } from '../hooks/useProjects';
import { useToast } from '../hooks/useToast';

interface PendingDeletion {
  step: CapturedStep;
  index: number;
  timerId: ReturnType<typeof setTimeout>;
}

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

export function EditorPage() {
  const { params, navigateTo } = useNavigation();
  const { updateProject, renameProject } = useProjects();
  const { toast, showToast, dismissToast } = useToast();
  const [project, setProject] = useState<SnapdocProject | null>(null);
  const [loading, setLoading] = useState(true);
  const [captionStatus, setCaptionStatus] = useState<
    'idle' | 'generating' | 'complete' | 'error'
  >('idle');
  const [captionError, setCaptionError] = useState<string | null>(null);
  const [titleDraft, setTitleDraft] = useState('');
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [showRegenerateConfirm, setShowRegenerateConfirm] = useState(false);
  const [pendingStepDelete, setPendingStepDelete] = useState<CapturedStep | null>(null);
  const projectRef = useRef<SnapdocProject | null>(null);
  const pendingDeletionRef = useRef<PendingDeletion | null>(null);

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
    setTitleDraft(loadedProject?.name ?? '');
    setLoading(false);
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
        void loadProject();
      }
    };

    browser.runtime.onMessage.addListener(handleMessage);
    return () => {
      browser.runtime.onMessage.removeListener(handleMessage);
    };
  }, [loadProject, projectId]);

  useEffect(() => {
    return () => {
      if (pendingDeletionRef.current) {
        clearTimeout(pendingDeletionRef.current.timerId);

        if (projectRef.current) {
          void updateProject(projectRef.current);
        }
      }
    };
  }, [updateProject]);

  async function persistProject(nextProject: SnapdocProject): Promise<void> {
    const editingProject = {
      ...nextProject,
      status: 'editing' as const,
    };

    setProject(editingProject);
    projectRef.current = editingProject;
    setTitleDraft(editingProject.name);
    await updateProject(editingProject);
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

  async function handleCaptionEdit(
    stepId: string,
    newCaption: string,
  ): Promise<void> {
    if (!projectRef.current) {
      return;
    }

    const nextProject = {
      ...projectRef.current,
      steps: projectRef.current.steps.map((step) =>
        step.id === stepId
          ? {
              ...step,
              userEditedCaption: newCaption,
            }
          : step,
      ),
    };

    await persistProject(nextProject);
  }

  async function handleReorder(steps: CapturedStep[]): Promise<void> {
    if (!projectRef.current) {
      return;
    }

    await persistProject({
      ...projectRef.current,
      steps,
    });
  }

  function handleRequestDelete(stepId: string): void {
    const currentProject = projectRef.current;
    if (!currentProject) {
      return;
    }

    const step = currentProject.steps.find((item) => item.id === stepId);
    if (!step) {
      return;
    }

    setPendingStepDelete(step);
  }

  function handleDelete(stepId: string): void {
    const currentProject = projectRef.current;
    if (!currentProject) {
      return;
    }

    if (pendingDeletionRef.current) {
      clearTimeout(pendingDeletionRef.current.timerId);
      void updateProject(currentProject);
      pendingDeletionRef.current = null;
    }

    const index = currentProject.steps.findIndex((step) => step.id === stepId);
    if (index === -1) {
      return;
    }

    const deletedStep = currentProject.steps[index];
    const remainingSteps = currentProject.steps
      .filter((step) => step.id !== stepId)
      .map((step, nextIndex) => ({
        ...step,
        index: nextIndex,
      }));
    const nextProject = {
      ...currentProject,
      steps: remainingSteps,
    };

    setProject(nextProject);
    projectRef.current = nextProject;

    const timerId = setTimeout(() => {
      if (!projectRef.current) {
        return;
      }

      void updateProject(projectRef.current);
      pendingDeletionRef.current = null;
    }, 5000);

    pendingDeletionRef.current = {
      step: deletedStep,
      index,
      timerId,
    };

    showToast({
      message: 'Step deleted',
      action: {
        label: 'Undo',
        onAction: () => {
          const pendingDeletion = pendingDeletionRef.current;
          if (!pendingDeletion || !projectRef.current) {
            return;
          }

          clearTimeout(pendingDeletion.timerId);

          const restoredSteps = [...projectRef.current.steps];
          restoredSteps.splice(pendingDeletion.index, 0, pendingDeletion.step);

          const restoredProject = {
            ...projectRef.current,
            steps: restoredSteps.map((step, nextIndex) => ({
              ...step,
              index: nextIndex,
            })),
          };

          pendingDeletionRef.current = null;
          dismissToast();
          void persistProject(restoredProject);
        },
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

  const sourceDomain = project ? getProjectSourceDomain(project) : null;

  if (loading) {
    return (
      <div className="flex min-h-screen flex-col bg-gray-50">
        <NavHeader title="Editor" showBack />
        <div className="p-4 text-sm text-gray-500">Loading project...</div>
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
                autoFocus
                className="w-full rounded-xl border border-gray-300 px-3 py-2 text-base font-semibold text-gray-900 outline-none transition focus:border-gray-900"
              />
            ) : (
              <button
                type="button"
                onClick={() => {
                  setIsEditingTitle(true);
                }}
                className="min-w-0 text-left"
              >
                <div className="truncate">{project.name}</div>
                {sourceDomain ? (
                  <p className="truncate text-sm font-medium text-gray-500">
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
            project={project}
            onExportMessage={(message, isError) => {
              showToast({
                message: isError ? `Export failed: ${message}` : message,
              });
            }}
            onExportSuccess={() => {
              void markProjectAsExported();
            }}
          />
        }
      />

      <div className="flex-1 space-y-4 p-4">
        <div className="rounded-[32px] bg-white p-5 shadow-sm ring-1 ring-gray-200">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-gray-900">
                Review and refine
              </h2>
              <p className="mt-1 text-sm text-gray-600">
                {project.steps.length} step{project.steps.length === 1 ? '' : 's'} · drag to reorder
              </p>
            </div>

            <button
              type="button"
              onClick={() => {
                setShowRegenerateConfirm(true);
              }}
              disabled={captionStatus === 'generating' || project.steps.length === 0}
              className="rounded-2xl border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 transition hover:bg-gray-50 disabled:cursor-not-allowed disabled:text-gray-400"
            >
              {captionStatus === 'generating' ? 'Generating...' : 'Regenerate Captions'}
            </button>

            <div className="space-y-2">
              <button
                type="button"
                onClick={() => {
                  navigateTo('diff-results', { projectId: projectId ?? undefined });
                }}
                disabled={!projectId || project.steps.length === 0}
                className="rounded-2xl border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 transition hover:bg-gray-50 disabled:cursor-not-allowed disabled:text-gray-400"
              >
                Check for Changes
              </button>
              <p className="text-xs text-gray-500">
                Snapdoc compares your saved steps against the current UI.
              </p>
            </div>
          </div>

          {captionError ? (
            <div className="mt-3 rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-800">
              {captionError}
            </div>
          ) : null}
        </div>

        {project.steps.length === 0 ? (
          <EmptyState
            title="No steps captured"
            description="This project has no saved steps yet. Run a new capture to populate the editor."
          />
        ) : (
          <StepList
            steps={project.steps}
            onCaptionEdit={(stepId, newCaption) => {
              void handleCaptionEdit(stepId, newCaption);
            }}
            onDelete={handleRequestDelete}
            onReorder={(steps) => {
              void handleReorder(steps);
            }}
          />
        )}
      </div>

      {toast ? <Toast {...toast} onDismiss={dismissToast} /> : null}
      <ConfirmDialog
        open={pendingStepDelete !== null}
        title="Delete this step?"
        description={
          pendingStepDelete
            ? `Delete "${pendingStepDelete.userEditedCaption ?? pendingStepDelete.caption ?? 'this step'}" from the guide. You can still undo immediately after deleting.`
            : ''
        }
        confirmLabel="Delete step"
        tone="danger"
        onCancel={() => {
          setPendingStepDelete(null);
        }}
        onConfirm={() => {
          if (!pendingStepDelete) {
            return;
          }

          handleDelete(pendingStepDelete.id);
          setPendingStepDelete(null);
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
