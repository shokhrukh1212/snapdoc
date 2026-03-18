import { useCallback, useEffect, useRef, useState } from 'react';
import { getProject } from '../../../lib/storage';
import type { CapturedStep, SnapdocProject } from '../../../types/step';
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
  const { updateProject } = useProjects();
  const { toast, showToast, dismissToast } = useToast();
  const [project, setProject] = useState<SnapdocProject | null>(null);
  const [loading, setLoading] = useState(true);
  const [captionStatus, setCaptionStatus] = useState<
    'idle' | 'generating' | 'complete' | 'error'
  >('idle');
  const [captionError, setCaptionError] = useState<string | null>(null);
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
    setProject(nextProject);
    projectRef.current = nextProject;
    await updateProject(nextProject);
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

    setCaptionStatus('generating');
    setCaptionError(null);
    await browser.runtime.sendMessage({
      type: 'GENERATE_CAPTIONS',
      payload: { projectId },
    });
  }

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
        title={project.name}
        showBack
        rightAction={
          <ExportMenu
            project={project}
            onExportMessage={(message, isError) => {
              showToast({
                message: isError ? `Export failed: ${message}` : message,
              });
            }}
          />
        }
      />

      <div className="flex-1 space-y-4 p-4">
        <div className="rounded-3xl bg-white p-5 shadow-sm ring-1 ring-gray-200">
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
                void handleRegenerateCaptions();
              }}
              disabled={captionStatus === 'generating' || project.steps.length === 0}
              className="rounded-2xl border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 transition hover:bg-gray-50 disabled:cursor-not-allowed disabled:text-gray-400"
            >
              {captionStatus === 'generating' ? 'Generating...' : 'Regenerate Captions'}
            </button>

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
            onDelete={handleDelete}
            onReorder={(steps) => {
              void handleReorder(steps);
            }}
          />
        )}
      </div>

      {toast ? <Toast {...toast} onDismiss={dismissToast} /> : null}
    </div>
  );
}
