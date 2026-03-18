import { useEffect, useState } from 'react';
import { getStorageUsageSummary, type StorageUsageSummary } from '../../../lib/storage-cleanup';
import { saveProject } from '../../../lib/storage';
import type { SnapdocProject } from '../../../types/step';
import { EmptyState } from '../components/EmptyState';
import { NavHeader } from '../components/NavHeader';
import { ProjectCard } from '../components/ProjectCard';
import { Toast } from '../components/Toast';
import { useNavigation } from '../context/NavigationContext';
import { useProjects } from '../hooks/useProjects';
import { useToast } from '../hooks/useToast';

export function ProjectLibraryPage() {
  const { navigateTo } = useNavigation();
  const { projects, loading, deleteProject } = useProjects();
  const { toast, showToast, dismissToast } = useToast();
  const [storageUsage, setStorageUsage] = useState<StorageUsageSummary | null>(null);

  useEffect(() => {
    void getStorageUsageSummary().then(setStorageUsage);
  }, [projects.length]);

  async function handleDelete(project: SnapdocProject): Promise<void> {
    await deleteProject(project.id);
    showToast({
      message: `Deleted "${project.name}"`,
      action: {
        label: 'Undo',
        onAction: () => {
          void saveProject(project);
          dismissToast();
        },
      },
    });
  }

  return (
    <div className="flex min-h-screen flex-col bg-gray-50">
      <NavHeader
        title="Snapdoc"
        rightAction={
          <button
            type="button"
            onClick={() => {
              navigateTo('settings');
            }}
            className="rounded-xl border border-gray-300 px-3 py-2 text-sm font-medium text-gray-700 transition hover:bg-gray-50"
          >
            Settings
          </button>
        }
      />

      <div className="flex-1 space-y-4 p-4">
        {storageUsage && storageUsage.level !== 'normal' ? (
          <div
            className={`rounded-2xl border px-4 py-3 text-sm ${
              storageUsage.level === 'critical'
                ? 'border-red-200 bg-red-50 text-red-700'
                : 'border-amber-200 bg-amber-50 text-amber-800'
            }`}
          >
            Snapdoc is using {storageUsage.usedMegabytes} MB of local storage.
            Export older guides and delete unused projects to keep the library responsive.
          </div>
        ) : null}

        <button
          type="button"
          onClick={() => {
            navigateTo('capture');
          }}
          className="w-full rounded-3xl bg-gray-950 px-5 py-4 text-sm font-semibold text-white transition hover:bg-gray-800"
        >
          New Capture
        </button>

        {loading ? (
          <div className="rounded-2xl bg-white px-4 py-6 text-sm text-gray-500 shadow-sm ring-1 ring-gray-200">
            Loading projects...
          </div>
        ) : projects.length === 0 ? (
          <EmptyState
            title="No projects yet"
            description="Run your first capture and Snapdoc will build the guide library here."
            action={{
              label: 'Start Capture',
              onClick: () => {
                navigateTo('capture');
              },
            }}
          />
        ) : (
          <div className="space-y-3">
            {projects.map((project) => (
              <ProjectCard
                key={project.id}
                project={project}
                onClick={() => {
                  navigateTo('editor', { projectId: project.id });
                }}
                onDelete={() => {
                  void handleDelete(project);
                }}
              />
            ))}
          </div>
        )}
      </div>

      {toast ? <Toast {...toast} onDismiss={dismissToast} /> : null}
    </div>
  );
}
