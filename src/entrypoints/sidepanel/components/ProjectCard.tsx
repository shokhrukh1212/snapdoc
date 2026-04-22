import type { SnapdocProject } from '../../../types/step';
import { getProjectSourceDomain } from '../../../lib/project-metadata';
import { getProjectPreviewImage } from '../../../lib/project-preview';
import { FolderIcon, TrashIcon } from './LibraryIcons';

function formatRelativeTime(timestamp: number): string {
  const diffMs = Date.now() - timestamp;
  const diffMinutes = Math.max(1, Math.floor(diffMs / 60000));

  if (diffMinutes < 60) {
    return `${diffMinutes}m ago`;
  }

  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) {
    return `${diffHours}h ago`;
  }

  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 7) {
    return `${diffDays}d ago`;
  }

  return new Date(timestamp).toLocaleDateString();
}

interface ProjectCardProps {
  project: SnapdocProject;
  onClick: () => void;
  onDelete: () => void;
}

function getProjectStatusLabel(status: SnapdocProject['status']): string {
  switch (status) {
    case 'exported':
      return 'Exported';
    case 'capturing':
      return 'Capturing';
    case 'processing':
      return 'Processing';
    case 'editing':
    default:
      return 'Draft';
  }
}

function getProjectStatusClasses(status: SnapdocProject['status']): string {
  switch (status) {
    case 'exported':
      return 'border border-[#B9D9C5] bg-[#EEF8F2] text-[#2E7A4A]';
    case 'capturing':
    case 'processing':
      return 'border border-[#F2D394] bg-[#FFF7E3] text-[#9B6A06]';
    case 'editing':
    default:
      return 'border border-[#F3C78E] bg-[#FFF8EF] text-[#D97D22]';
  }
}

export function ProjectCard({ project, onClick, onDelete }: ProjectCardProps) {
  const sourceDomain = getProjectSourceDomain(project);
  const previewImage = getProjectPreviewImage(project);
  const statusLabel = getProjectStatusLabel(project.status);
  const showSourceRow = Boolean(sourceDomain) || project.steps.length > 0;

  return (
    <div className="group rounded-[28px] border border-[var(--snapdoc-border)] bg-[var(--snapdoc-card-bg)] px-4 py-4 shadow-[var(--snapdoc-shadow-card)] transition-[background-color,border-color,box-shadow] duration-150 ease-out hover:border-[#DDD8CF] hover:bg-[#FCFBF8] hover:shadow-[0_10px_30px_rgba(32,28,24,0.07)]">
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={onClick}
          className="snap-focus-ring min-w-0 flex flex-1 items-center gap-4 text-left"
        >
          <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-[18px] border border-black/5 bg-[#F3F2EF] shadow-[inset_0_1px_0_rgba(255,255,255,0.72)]">
            {previewImage ? (
              <img
                src={previewImage}
                alt=""
                className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.03]"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center bg-[radial-gradient(circle_at_top,#FFFFFF_0%,#EEEAE2_100%)] text-[#8A8478]">
                <FolderIcon className="h-7 w-7" />
              </div>
            )}
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex min-w-0 items-center gap-2.5">
              <h3 className="snap-font-ui min-w-0 max-w-full shrink truncate text-[16px] font-semibold leading-[1.2] tracking-[-0.03em] text-[var(--snapdoc-text-primary)]">
                {project.name}
              </h3>
              <span
                className={`snap-type-badge shrink-0 rounded-full px-3 py-[7px] ${getProjectStatusClasses(project.status)}`}
              >
                {statusLabel}
              </span>
            </div>

            {showSourceRow ? (
              <div className="mt-2 flex min-w-0 items-center gap-3 whitespace-nowrap text-[12px] text-[var(--snapdoc-text-secondary)]">
                {sourceDomain ? (
                  <span className="snap-font-ui min-w-0 shrink truncate text-[13px] font-semibold tracking-[-0.01em] text-[#6E6A64]">
                    {sourceDomain}
                  </span>
                ) : null}

                {sourceDomain ? (
                  <span className="h-1 w-1 shrink-0 rounded-full bg-[rgba(23,23,23,0.18)]" />
                ) : null}

                <span className="snap-font-mono shrink-0 uppercase tracking-[0.18em] text-[#7F7A73]">
                  {project.steps.length} step{project.steps.length === 1 ? '' : 's'}
                </span>

                <span className="snap-font-mono shrink-0 uppercase tracking-[0.18em] text-[#7F7A73]">
                  {formatRelativeTime(project.updatedAt).toUpperCase()}
                </span>
              </div>
            ) : null}
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            onDelete();
          }}
          className="snap-focus-ring inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[#D94E33] opacity-0 transition duration-150 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100"
          aria-label={`Delete ${project.name}`}
        >
          <TrashIcon className="h-[18px] w-[18px]" />
        </button>
      </div>
    </div>
  );
}
