import { useMemo, useState } from 'react';
import { openEditorTab } from '../../../lib/editor-url';
import { getProjectSourceDomain } from '../../../lib/project-metadata';
import { saveProject } from '../../../lib/storage';
import type { SnapdocProject } from '../../../types/step';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { EmptyState } from '../components/EmptyState';
import {
  ArchiveIcon,
  FilterIcon,
  FolderIcon,
  HistoryIcon,
  PencilIcon,
  PlusCircleIcon,
  SearchIcon,
  SettingsCogIcon,
  StorageIcon,
} from '../components/LibraryIcons';
import { ProjectCard } from '../components/ProjectCard';
import { useNavigation } from '../context/NavigationContext';
import { useProjects } from '../hooks/useProjects';
import { useToast } from '../hooks/useToast';

const LIBRARY_NAV_ITEMS = [
  {
    key: 'library',
    label: 'Library',
    icon: FolderIcon,
    active: true,
  },
  {
    key: 'recents',
    label: 'Recents',
    icon: HistoryIcon,
    active: false,
  },
  {
    key: 'drafts',
    label: 'Drafts',
    icon: PencilIcon,
    active: false,
  },
  {
    key: 'archive',
    label: 'Archive',
    icon: ArchiveIcon,
    active: false,
  },
] as const;

export function ProjectLibraryPage() {
  const { navigateTo } = useNavigation();
  const { projects, loading, deleteProject } = useProjects();
  const toast = useToast();
  const [searchQuery, setSearchQuery] = useState('');
  const [pendingDelete, setPendingDelete] = useState<SnapdocProject | null>(null);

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

  const brandIconUrl = browser.runtime.getURL('snapdoc-icon.svg');

  return (
    <div className="snap-font-ui flex min-h-screen flex-col bg-[var(--snapdoc-page-bg)]">
      <div className="snap-z-sticky border-b border-[var(--snapdoc-border)] bg-white">
        <div className="flex items-center justify-between gap-4 px-5 py-4">
          <div className="flex min-w-0 items-center gap-3">
            <img src={brandIconUrl} alt="" className="h-8 w-8 shrink-0 rounded-[8px]" />
            <div className="min-w-0">
              <div className="text-[17px] font-semibold tracking-[-0.03em] text-[var(--snapdoc-text-primary)]">
                Snapdoc
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => {
                navigateTo('capture');
              }}
              className="snap-focus-ring inline-flex items-center gap-1.5 rounded-[20px] bg-[#171413] px-4 py-3 text-[13px] font-semibold text-white shadow-[0_10px_20px_rgba(23,20,19,0.12)] transition hover:bg-black"
            >
              <PlusCircleIcon className="h-[18px] w-[18px]" />
              <span>Capture</span>
            </button>

            <button
              type="button"
              onClick={() => {
                navigateTo('settings');
              }}
              className="snap-focus-ring inline-flex h-10 w-10 items-center justify-center rounded-full text-[#86837C] transition hover:bg-[var(--snapdoc-hover-bg)] hover:text-[var(--snapdoc-text-primary)]"
              aria-label="Open settings"
            >
              <SettingsCogIcon className="h-5 w-5" />
            </button>
          </div>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto">
        <div className="space-y-5 px-5 py-5">
          <div className="flex flex-wrap gap-3">
            {LIBRARY_NAV_ITEMS.map((item) => {
              const Icon = item.icon;

              return (
                <button
                  key={item.key}
                  type="button"
                  aria-current={item.active ? 'page' : undefined}
                  aria-disabled={item.active ? undefined : 'true'}
                  className={
                    item.active
                      ? 'snap-focus-ring inline-flex items-center gap-2 rounded-full bg-[#171413] px-6 py-3 text-[13px] font-semibold text-white shadow-[0_8px_18px_rgba(23,20,19,0.08)]'
                      : 'snap-focus-ring inline-flex items-center gap-2 rounded-full border border-[var(--snapdoc-border)] bg-white px-6 py-3 text-[13px] font-semibold text-[#87847D]'
                  }
                >
                  <Icon className="h-[18px] w-[18px]" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>

          <label className="block">
            <span className="sr-only">Search guides</span>
            <div className="flex items-center gap-3 rounded-[28px] border border-[var(--snapdoc-border)] bg-white px-4 py-3 shadow-[var(--snapdoc-shadow-card)]">
              <SearchIcon className="h-5 w-5 shrink-0 text-[#2A2623]" />
              <input
                type="search"
                value={searchQuery}
                onChange={(event) => {
                  setSearchQuery(event.target.value);
                }}
                placeholder="Search guides, URLs, or tags..."
                className="w-full border-none bg-transparent text-[15px] text-[var(--snapdoc-text-primary)] outline-none ring-0 placeholder:text-[#8A8883] focus:border-none focus:outline-none focus:ring-0 focus-visible:outline-none"
              />
            </div>
          </label>

          <div className="flex items-end justify-between gap-4">
            <div>
              <h1 className="text-[24px] font-black tracking-[-0.04em] text-[var(--snapdoc-text-primary)]">
                Library
              </h1>
            </div>

            <div className="flex items-center gap-4 text-[#7E7A73]">
              <span className="snap-font-mono text-[11px] uppercase tracking-[0.24em]">
                Showing {filteredProjects.length} {filteredProjects.length === 1 ? 'item' : 'items'}
              </span>
              <span className="h-5 w-px bg-[var(--snapdoc-border)]" />
              <button
                type="button"
                className="snap-focus-ring inline-flex items-center gap-2 text-[13px] font-semibold"
                aria-disabled="true"
              >
                <FilterIcon className="h-4 w-4" />
                <span>Filter</span>
              </button>
            </div>
          </div>

          {loading ? (
            <div className="rounded-[28px] border border-[var(--snapdoc-border)] bg-white px-5 py-8 text-[14px] text-[var(--snapdoc-text-secondary)] shadow-[var(--snapdoc-shadow-card)]">
              Loading guides...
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

          <div className="rounded-[28px] border border-[var(--snapdoc-border)] bg-white p-5 shadow-[var(--snapdoc-shadow-card)]">
            <div className="flex items-center gap-2 text-[var(--snapdoc-text-secondary)]">
              <StorageIcon className="h-4 w-4" />
              <span className="text-[13px] font-semibold">Storage Usage</span>
            </div>

            <div className="mt-4 h-2 overflow-hidden rounded-full bg-[#F1F0EC]">
              <div className="h-full w-3/5 rounded-full bg-[#171413]" />
            </div>

            <p className="snap-font-mono mt-4 text-[11px] uppercase tracking-[0.18em] text-[var(--snapdoc-text-secondary)]">
              1.2GB of 2.0GB
            </p>
          </div>
        </div>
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
