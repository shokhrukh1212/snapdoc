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
    <div className="sticky top-0 z-10 flex items-center gap-3 border-b border-gray-200 bg-white px-4 py-3">
      {showBack && canGoBack ? (
        <button
          type="button"
          onClick={() => {
            goBack();
          }}
          className="rounded-lg px-2 py-1 text-sm font-medium text-gray-600 transition hover:bg-gray-100 hover:text-gray-900"
        >
          Back
        </button>
      ) : null}

      <div className="min-w-0 flex-1">
        <div className="min-w-0 truncate text-lg font-semibold text-gray-900">{title}</div>
      </div>

      {rightAction ? <div className="shrink-0">{rightAction}</div> : null}
    </div>
  );
}
