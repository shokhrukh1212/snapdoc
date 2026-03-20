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
    <div className="flex min-h-[260px] flex-col items-center justify-center gap-4 rounded-[28px] bg-white px-6 py-10 text-center shadow-sm ring-1 ring-gray-200">
      <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-100 text-2xl">
        □
      </div>
      <h2 className="text-lg font-semibold text-gray-900">{title}</h2>
      <p className="max-w-sm text-sm leading-6 text-gray-600">{description}</p>

      {action ? (
        <button
          type="button"
          onClick={action.onClick}
          className="rounded-2xl bg-gray-900 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-gray-800"
        >
          {action.label}
        </button>
      ) : null}
    </div>
  );
}
