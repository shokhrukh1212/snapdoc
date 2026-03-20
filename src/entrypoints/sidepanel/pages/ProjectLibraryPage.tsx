import { useEffect, useMemo, useState } from 'react';
import { openEditorTab } from '../../../lib/editor-url';
import { getProjectSourceDomain } from '../../../lib/project-metadata';
import { getStorageUsageSummary, type StorageUsageSummary } from '../../../lib/storage-cleanup';
import { saveProject } from '../../../lib/storage';
import type { SnapdocProject } from '../../../types/step';
import { ConfirmDialog } from '../components/ConfirmDialog';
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
  const [searchQuery, setSearchQuery] = useState('');
  const [pendingDelete, setPendingDelete] = useState<SnapdocProject | null>(null);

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

  const filteredProjects = useMemo(() => {
    const normalizedQuery = searchQuery.trim().toLowerCase();

    if (!normalizedQuery) {
      return projects;
    }

    return projects.filter((project) => {
      const sourceDomain = getProjectSourceDomain(project) ?? '';
      return (
        project.name.toLowerCase().includes(normalizedQuery) ||
        sourceDomain.toLowerCase().includes(normalizedQuery)
      );
    });
  }, [projects, searchQuery]);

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
        <div className="rounded-[28px] bg-white p-5 shadow-sm ring-1 ring-gray-200">
          <h2 className="text-base font-semibold text-gray-900">Guide library</h2>
          <p className="mt-2 text-sm leading-6 text-gray-600">
            Reopen any saved guide to edit or export it, or start a fresh capture
            for a new workflow.
          </p>
        </div>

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

        <p className="px-1 text-sm text-gray-500">
          Start a new guide. Snapdoc will open the capture flow and save the
          finished steps here.
        </p>

        <label className="block">
          <span className="sr-only">Search guides</span>
          <input
            type="search"
            value={searchQuery}
            onChange={(event) => {
              setSearchQuery(event.target.value);
            }}
            placeholder="Search guides by title or domain"
            className="w-full rounded-2xl border border-gray-300 bg-white px-4 py-3 text-sm text-gray-900 outline-none transition focus:border-gray-900"
          />
        </label>

        {!loading && filteredProjects.length > 0 ? (
          <div className="px-1">
            <h3 className="text-sm font-semibold text-gray-900">Saved guides</h3>
            <p className="mt-1 text-xs text-gray-500">
              Click a guide to reopen it in the full-page editor.
            </p>
          </div>
        ) : null}

        {loading ? (
          <div className="rounded-2xl bg-white px-4 py-6 text-sm text-gray-500 shadow-sm ring-1 ring-gray-200">
            Loading projects...
          </div>
        ) : filteredProjects.length === 0 ? (
          <EmptyState
            title={projects.length === 0 ? 'No guides yet' : 'No matching guides'}
            description={
              projects.length === 0
                ? 'Run your first capture and Snapdoc will build the guide library here.'
                : 'Try a different title or domain search.'
            }
            action={{
              label: projects.length === 0 ? 'Start Capture' : 'Clear Search',
              onClick: () => {
                if (projects.length === 0) {
                  navigateTo('capture');
                  return;
                }

                setSearchQuery('');
              },
            }}
          />
        ) : (
          <div className="space-y-3">
            {filteredProjects.map((project) => (
              <ProjectCard
                key={project.id}
                project={project}
                onClick={() => {
                  void openEditorTab(project.id);
                }}
                onDelete={() => {
                  setPendingDelete(project);
                }}
              />
            ))}
          </div>
        )}
      </div>

      {toast ? <Toast {...toast} onDismiss={dismissToast} /> : null}
      <ConfirmDialog
        open={pendingDelete !== null}
        title="Delete this guide?"
        description={
          pendingDelete
            ? `Delete "${pendingDelete.name}" from your local guide library.`
            : ''
        }
        confirmLabel="Delete guide"
        tone="danger"
        onCancel={() => {
          setPendingDelete(null);
        }}
        onConfirm={() => {
          if (!pendingDelete) {
            return;
          }

          void handleDelete(pendingDelete);
          setPendingDelete(null);
        }}
      />
    </div>
  );
}
