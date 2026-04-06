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
import { useNavigation } from '../context/NavigationContext';
import { useProjects } from '../hooks/useProjects';
import { useToast } from '../hooks/useToast';

export function ProjectLibraryPage() {
  const { navigateTo } = useNavigation();
  const { projects, loading, deleteProject } = useProjects();
  const toast = useToast();
  const [storageUsage, setStorageUsage] = useState<StorageUsageSummary | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [pendingDelete, setPendingDelete] = useState<SnapdocProject | null>(null);

  useEffect(() => {
    void getStorageUsageSummary().then(setStorageUsage);
  }, [projects.length]);

  async function handleDelete(project: SnapdocProject): Promise<void> {
    await deleteProject(project.id);
    toast.action(`Deleted "${project.name}"`, {
      undo: () => {
        void saveProject(project);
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
    <div className="flex min-h-screen flex-col bg-[var(--snapdoc-page-bg)]">
      <NavHeader
        title="Snapdoc"
        rightAction={
          <button
            type="button"
            onClick={() => {
              navigateTo('settings');
            }}
            className="snap-focus-ring snap-ghost-button rounded-lg border border-[var(--snapdoc-border)] px-3 py-1.5 text-[13px] font-medium text-[var(--snapdoc-text-secondary)]"
          >
            Settings
          </button>
        }
      />

      <div className="flex-1 space-y-3 p-4">
        <div className="rounded-[24px] border border-[var(--snapdoc-border)] bg-[var(--snapdoc-card-bg)] p-5 shadow-[var(--snapdoc-shadow-card)]">
          <h2 className="snap-type-guide-title">Guide library</h2>
          <p className="mt-2 text-[13px] text-[var(--snapdoc-text-secondary)]">
            Reopen any saved guide to edit or export it, or start a fresh capture
            for a new workflow.
          </p>
        </div>

        {storageUsage && storageUsage.level !== 'normal' ? (
          <div
            className={`rounded-[16px] border px-4 py-3 text-[13px] ${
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
          className="snap-focus-ring snap-primary-button w-full rounded-lg bg-[var(--snapdoc-accent)] px-4 py-3 text-[13px] font-semibold text-white"
        >
          New Capture
        </button>

        <p className="snap-type-url px-1">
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
            className="snap-focus-ring w-full rounded-lg border border-[var(--snapdoc-border)] bg-[var(--snapdoc-card-bg)] px-3.5 py-2.5 text-[13px] text-[var(--snapdoc-text-primary)] outline-none transition focus:border-[var(--snapdoc-border-hover)]"
          />
        </label>

        {!loading && filteredProjects.length > 0 ? (
          <div className="px-1">
            <h3 className="snap-type-toolbar text-[var(--snapdoc-text-primary)]">Saved guides</h3>
            <p className="mt-1 snap-type-url">
              Click a guide to reopen it in the full-page editor.
            </p>
          </div>
        ) : null}

        {loading ? (
          <div className="rounded-[24px] border border-[var(--snapdoc-border)] bg-[var(--snapdoc-card-bg)] px-4 py-6 text-[13px] text-[var(--snapdoc-text-secondary)] shadow-[var(--snapdoc-shadow-card)]">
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
            action={
              projects.length === 0
                ? {
                    label: 'Start Capture',
                    onClick: () => {
                      navigateTo('capture');
                    },
                  }
                : undefined
            }
          />
        ) : (
          <div className="space-y-2.5">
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
