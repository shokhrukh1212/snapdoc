interface EmptyStateProps {
  title: string;
  description: string;
  action?: {
    label: string;
    onClick: () => void;
  };
}

export function EmptyState({
  title,
  description,
  action,
}: EmptyStateProps) {
  return (
    <div className="flex min-h-[260px] flex-col items-center justify-center gap-4 rounded-[24px] border border-[var(--snapdoc-border)] bg-white px-6 py-10 text-center shadow-[var(--snapdoc-shadow-card)]">
      <div className="flex h-16 w-16 items-center justify-center rounded-[18px] bg-[var(--snapdoc-page-bg)] text-[var(--snapdoc-text-secondary)]">
        <svg aria-hidden="true" viewBox="0 0 64 64" className="h-10 w-10">
          <rect x="12" y="16" width="40" height="30" rx="8" fill="currentColor" opacity="0.12" />
          <rect x="18" y="22" width="28" height="4" rx="2" fill="currentColor" opacity="0.25" />
          <rect x="18" y="30" width="18" height="4" rx="2" fill="currentColor" opacity="0.25" />
          <path d="M20 46h24" stroke="currentColor" strokeWidth="3" strokeLinecap="round" opacity="0.25" />
        </svg>
      </div>
      <h2 className="snap-type-guide-title">{title}</h2>
      <p className="max-w-sm text-[13px] leading-5 text-[var(--snapdoc-text-secondary)]">{description}</p>

      {action ? (
        <button
          type="button"
          onClick={action.onClick}
          className="snap-focus-ring snap-primary-button rounded-lg bg-[var(--snapdoc-accent)] px-4 py-2.5 text-[13px] font-semibold text-white"
        >
          {action.label}
        </button>
      ) : null}
    </div>
  );
}
