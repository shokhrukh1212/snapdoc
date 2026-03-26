import { Modal } from './Modal';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel?: string;
  tone?: 'default' | 'danger';
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  cancelLabel = 'Cancel',
  tone = 'default',
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  return (
    <Modal
      open={open}
      onClose={onCancel}
      title={title}
      description={description}
    >
      <div className="flex items-center justify-end gap-3">
        <button
          type="button"
          onClick={onCancel}
          className="snap-focus-ring snap-ghost-button snap-type-toolbar rounded-xl border border-[var(--snapdoc-border)] px-4 py-2"
        >
          {cancelLabel}
        </button>
        <button
          type="button"
          onClick={onConfirm}
          className={`snap-focus-ring snap-primary-button rounded-xl px-4 py-2 text-[13px] font-semibold text-white ${
            tone === 'danger'
              ? 'bg-[var(--snapdoc-danger)] hover:bg-red-600'
              : 'bg-[var(--snapdoc-accent)] hover:bg-[var(--snapdoc-accent-hover)]'
          }`}
        >
          {confirmLabel}
        </button>
      </div>
    </Modal>
  );
}
