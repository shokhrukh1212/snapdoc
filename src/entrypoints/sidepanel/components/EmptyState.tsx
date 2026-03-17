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
    <div className="flex min-h-[260px] flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-gray-300 bg-white px-6 py-10 text-center">
      <h2 className="text-lg font-semibold text-gray-900">{title}</h2>
      <p className="max-w-xs text-sm leading-6 text-gray-600">{description}</p>

      {action ? (
        <button
          type="button"
          onClick={action.onClick}
          className="rounded-xl bg-gray-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-gray-800"
        >
          {action.label}
        </button>
      ) : null}
    </div>
  );
}
