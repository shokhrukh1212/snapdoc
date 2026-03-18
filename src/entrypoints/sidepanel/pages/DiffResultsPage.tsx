import { useCallback, useEffect, useMemo, useState } from 'react';
import { checkForChanges } from '../../../lib/diff-engine';
import { getProject } from '../../../lib/storage';
import type { DiffCheckResult, DiffStepResult } from '../../../types/diff';
import type { CapturedStep, SnapdocProject } from '../../../types/step';
import { DiffStepCard } from '../components/DiffStepCard';
import { EmptyState } from '../components/EmptyState';
import { NavHeader } from '../components/NavHeader';
import { RecaptureFlow } from '../components/RecaptureFlow';
import { Toast } from '../components/Toast';
import { useNavigation } from '../context/NavigationContext';
import { useToast } from '../hooks/useToast';

function buildResultMap(diffResult: DiffCheckResult | null): Map<string, DiffStepResult> {
  return new Map(
    (diffResult?.results ?? []).map((result) => [result.stepId, result]),
  );
}

function getDisplayedStatus(
  stepId: string,
  resultMap: Map<string, DiffStepResult>,
): DiffStepResult['status'] {
  return resultMap.get(stepId)?.status ?? 'missing';
}

export function DiffResultsPage() {
  const { params, navigateTo } = useNavigation();
  const { toast, showToast, dismissToast } = useToast();
  const [project, setProject] = useState<SnapdocProject | null>(null);
  const [checkStatus, setCheckStatus] = useState<'checking' | 'done' | 'error'>(
    'checking',
  );
  const [diffResult, setDiffResult] = useState<DiffCheckResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [recaptureStepId, setRecaptureStepId] = useState<string | null>(null);
  const [progress, setProgress] = useState({ checked: 0, total: 0 });

  const projectId = params.projectId ?? null;

  const loadAndCheckProject = useCallback(async () => {
    if (!projectId) {
      setProject(null);
      setCheckStatus('error');
      setError('No project selected for diff checking');
      return;
    }

    setCheckStatus('checking');
    setError(null);
    setDiffResult(null);
    setRecaptureStepId(null);
    setProgress({ checked: 0, total: 0 });

    try {
      const loadedProject = await getProject(projectId);

      if (!loadedProject) {
        throw new Error('Project not found');
      }

      setProject(loadedProject);

      const result = await checkForChanges(loadedProject, (checked, total) => {
        setProgress({ checked, total });
      });

      setDiffResult(result);
      setCheckStatus('done');
    } catch (checkError) {
      setCheckStatus('error');
      setError(
        checkError instanceof Error
          ? checkError.message
          : 'Failed to check the project for changes',
      );
    }
  }, [projectId]);

  useEffect(() => {
    void loadAndCheckProject();
  }, [loadAndCheckProject]);

  const resultMap = useMemo(() => buildResultMap(diffResult), [diffResult]);
  const statusCounts = useMemo(() => {
    if (!project) {
      return { unchanged: 0, changed: 0, missing: 0 };
    }

    return project.steps.reduce(
      (counts, step) => {
        const status = getDisplayedStatus(step.id, resultMap);
        counts[status] += 1;
        return counts;
      },
      { unchanged: 0, changed: 0, missing: 0 } as Record<
        DiffStepResult['status'],
        number
      >,
    );
  }, [project, resultMap]);

  const recaptureStep = useMemo(() => {
    if (!project || !recaptureStepId) {
      return null;
    }

    return project.steps.find((step) => step.id === recaptureStepId) ?? null;
  }, [project, recaptureStepId]);

  const handleRecaptureComplete = useCallback(
    async (stepId: string) => {
      const nextProject = projectId ? await getProject(projectId) : null;

      if (nextProject) {
        setProject(nextProject);
      }

      setDiffResult((current) => {
        if (!current) {
          return current;
        }

        return {
          ...current,
          results: current.results.map((result) =>
            result.stepId === stepId
              ? { stepId, status: 'unchanged' }
              : result,
          ),
        };
      });

      setRecaptureStepId(null);
      showToast({ message: 'Step re-captured successfully' });
    },
    [projectId, showToast],
  );

  function renderBody() {
    if (checkStatus === 'checking') {
      const progressValue = progress.total > 0 ? (progress.checked / progress.total) * 100 : 0;

      return (
        <section className="space-y-4 rounded-3xl bg-white p-5 shadow-sm ring-1 ring-gray-200">
          <div>
            <h2 className="text-lg font-semibold text-gray-900">Checking project</h2>
            <p className="mt-2 text-sm text-gray-600">
              Checking URL {Math.max(progress.checked, 0)} of {progress.total || project?.steps.length || 0}
            </p>
          </div>

          <div className="h-2 overflow-hidden rounded-full bg-gray-200">
            <div
              className="h-full rounded-full bg-gray-900 transition-all"
              style={{ width: `${progressValue}%` }}
            />
          </div>
        </section>
      );
    }

    if (checkStatus === 'error') {
      return (
        <EmptyState
          title="Check failed"
          description={error ?? 'Something went wrong while checking this guide.'}
          action={{
            label: 'Retry',
            onClick: () => {
              void loadAndCheckProject();
            },
          }}
        />
      );
    }

    if (!project || !diffResult) {
      return (
        <EmptyState
          title="No diff results"
          description="Run the check again from the editor."
        />
      );
    }

    if (recaptureStep && projectId) {
      return (
        <RecaptureFlow
          projectId={projectId}
          step={recaptureStep}
          onCancel={() => {
            setRecaptureStepId(null);
          }}
          onComplete={(stepId) => {
            void handleRecaptureComplete(stepId);
          }}
        />
      );
    }

    return (
      <>
        <section className="rounded-3xl bg-white p-5 shadow-sm ring-1 ring-gray-200">
          <div className="flex flex-wrap gap-3 text-sm">
            <span className="rounded-full bg-green-100 px-3 py-2 font-medium text-green-700">
              {statusCounts.unchanged} unchanged
            </span>
            <span className="rounded-full bg-yellow-100 px-3 py-2 font-medium text-yellow-700">
              {statusCounts.changed} changed
            </span>
            <span className="rounded-full bg-red-100 px-3 py-2 font-medium text-red-700">
              {statusCounts.missing} missing
            </span>
          </div>
        </section>

        {diffResult.loginWarnings.map((url) => (
          <div
            key={url}
            className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800"
          >
            Pages on {url} may require login.
          </div>
        ))}

        <div className="space-y-4">
          {project.steps.map((step, index) => {
            const result = resultMap.get(step.id);

            return (
              <DiffStepCard
                key={step.id}
                step={step}
                stepNumber={index + 1}
                status={getDisplayedStatus(step.id, resultMap)}
                details={result?.details}
                onRecapture={setRecaptureStepId}
              />
            );
          })}
        </div>
      </>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-gray-50">
      <NavHeader
        title="Check Results"
        rightAction={
          <button
            type="button"
            onClick={() => {
              navigateTo('editor', { projectId: projectId ?? undefined });
            }}
            className="rounded-xl border border-gray-300 px-3 py-2 text-sm font-medium text-gray-700 transition hover:bg-gray-50"
          >
            Back to Editor
          </button>
        }
      />

      <div className="flex-1 space-y-4 p-4">{renderBody()}</div>

      {toast ? <Toast {...toast} onDismiss={dismissToast} /> : null}
    </div>
  );
}
