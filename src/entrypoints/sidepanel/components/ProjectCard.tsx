import type { SnapdocProject } from '../../../types/step';
import { getProjectSourceDomain } from '../../../lib/project-metadata';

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
      return 'bg-green-100 text-green-700';
    case 'capturing':
    case 'processing':
      return 'bg-amber-100 text-amber-700';
    case 'editing':
    default:
      return 'bg-gray-100 text-gray-600';
  }
}

export function ProjectCard({ project, onClick, onDelete }: ProjectCardProps) {
  const sourceDomain = getProjectSourceDomain(project);

  return (
    <div className="rounded-[28px] bg-white p-4 shadow-sm ring-1 ring-gray-200 transition hover:-translate-y-0.5 hover:shadow-md">
      <div className="flex items-start gap-3">
        <button
          type="button"
          onClick={onClick}
          className="min-w-0 flex-1 text-left"
        >
          <div className="flex items-center gap-2">
            <h3 className="truncate text-base font-semibold text-gray-900">
              {project.name}
            </h3>
            <span
              className={`rounded-full px-2 py-0.5 text-[11px] font-medium uppercase tracking-wide ${getProjectStatusClasses(project.status)}`}
            >
              {getProjectStatusLabel(project.status)}
            </span>
          </div>

          {sourceDomain ? (
            <p className="mt-1 truncate text-sm text-gray-500">{sourceDomain}</p>
          ) : null}

          <p className="mt-2 text-sm text-gray-600">
            {project.steps.length} step{project.steps.length === 1 ? '' : 's'} ·{' '}
            {formatRelativeTime(project.updatedAt)}
          </p>
        </button>

        <button
          type="button"
          onClick={() => {
            onDelete();
          }}
          className="rounded-lg px-2 py-1 text-sm text-gray-500 transition hover:bg-red-50 hover:text-red-600"
          aria-label={`Delete ${project.name}`}
        >
          Delete
        </button>
      </div>
    </div>
  );
}
