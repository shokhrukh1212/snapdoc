import type { ReactNode } from 'react';
import { useNavigation } from '../context/NavigationContext';

interface NavHeaderProps {
  title: ReactNode;
  showBack?: boolean;
  rightAction?: ReactNode;
}

export function NavHeader({
  title,
  showBack = false,
  rightAction,
}: NavHeaderProps) {
  const { canGoBack, goBack } = useNavigation();

  return (
    <div className="snap-z-sticky flex min-h-14 items-center gap-3 border-b border-[var(--snapdoc-border)] bg-white px-4">
      {showBack && canGoBack ? (
        <button
          type="button"
          onClick={() => {
            goBack();
          }}
          className="snap-focus-ring snap-ghost-button rounded-lg px-2 py-1.5 text-[13px] font-medium text-[var(--snapdoc-text-secondary)] hover:text-[var(--snapdoc-text-primary)]"
        >
          Back
        </button>
      ) : null}

      <div className="min-w-0 flex-1">
        <div className="snap-type-guide-title min-w-0 truncate">{title}</div>
      </div>

      {rightAction ? <div className="shrink-0">{rightAction}</div> : null}
    </div>
  );
}
