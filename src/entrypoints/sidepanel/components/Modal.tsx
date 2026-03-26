import { useEffect, type ReactNode } from 'react';

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  description?: string;
  children: ReactNode;
  size?: 'md' | 'lg' | 'xl';
}

const SIZE_CLASSES: Record<NonNullable<ModalProps['size']>, string> = {
  md: 'max-w-md',
  lg: 'max-w-2xl',
  xl: 'max-w-5xl',
};

export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  size = 'md',
}: ModalProps) {
  useEffect(() => {
    if (!open) {
      return;
    }

    function handleKeyDown(event: KeyboardEvent): void {
      if (event.key === 'Escape') {
        onClose();
      }
    }

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose, open]);

  if (!open) {
    return null;
  }

  return (
    <div className="snap-z-modal fixed inset-0 flex items-center justify-center bg-black/40 p-4 backdrop-blur-[4px] transition-opacity duration-150 ease-in">
      <button
        type="button"
        aria-label="Close dialog"
        className="absolute inset-0 cursor-default"
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        className={`relative z-10 w-full rounded-[24px] bg-white p-6 shadow-[0_24px_64px_rgba(0,0,0,0.18)] ring-1 ring-black/5 transition-all duration-200 ease-out ${SIZE_CLASSES[size]}`}
      >
        {(title || description) ? (
          <div className="mb-4">
            {title ? (
              <h2 className="snap-type-guide-title">{title}</h2>
            ) : null}
            {description ? (
              <p className="mt-2 text-[13px] leading-5 text-[var(--snapdoc-text-secondary)]">{description}</p>
            ) : null}
          </div>
        ) : null}

        {children}
      </div>
    </div>
  );
}
