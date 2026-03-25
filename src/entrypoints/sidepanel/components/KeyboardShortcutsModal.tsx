import { Modal } from './Modal';

interface KeyboardShortcutsModalProps {
  open: boolean;
  onClose: () => void;
}

const SECTIONS = [
  {
    title: 'Navigation',
    shortcuts: [
      ['↑ / ↓', 'Select previous or next step'],
      ['Enter', 'Expand selected step'],
      ['Escape', 'Collapse expanded step or clear selection'],
      ['/', 'Edit guide title'],
      ['?', 'Open keyboard shortcuts help'],
    ],
  },
  {
    title: 'Step Actions',
    shortcuts: [
      ['E', 'Edit caption or instruction'],
      ['D', 'Delete selected step'],
      ['N', 'Insert a new step after selection'],
      ['Shift + ↑ / ↓', 'Move selected step up or down'],
    ],
  },
  {
    title: 'Global',
    shortcuts: [
      ['Cmd/Ctrl + Z', 'Undo last action'],
      ['Cmd/Ctrl + Shift + Z', 'Redo last action'],
      ['Cmd/Ctrl + E', 'Open export dialog'],
      ['Cmd/Ctrl + R', 'Regenerate captions'],
    ],
  },
];

export function KeyboardShortcutsModal({
  open,
  onClose,
}: KeyboardShortcutsModalProps) {
  return (
    <Modal open={open} onClose={onClose} size="lg">
      <div className="space-y-6">
        <div>
          <p className="snap-type-badge tracking-[0.18em]">
            Keyboard shortcuts
          </p>
          <h2 className="mt-2 snap-type-guide-title">
            Review guides at keyboard speed
          </h2>
        </div>

        <div className="grid gap-6 md:grid-cols-2">
          {SECTIONS.map((section) => (
            <section key={section.title} className="rounded-[16px] border border-[var(--snapdoc-border)] bg-[var(--snapdoc-page-bg)] p-4">
              <h3 className="snap-type-badge tracking-[0.14em]">
                {section.title}
              </h3>
              <div className="mt-4 space-y-3">
                {section.shortcuts.map(([shortcut, description]) => (
                  <div
                    key={shortcut}
                    className="grid grid-cols-[minmax(0,140px)_1fr] items-center gap-3"
                  >
                    <kbd className="inline-flex items-center justify-center rounded-xl border border-[var(--snapdoc-border)] bg-white px-3 py-2 text-[12px] font-semibold text-[#525252] shadow-[var(--snapdoc-shadow-card)]">
                      {shortcut}
                    </kbd>
                    <span className="text-[13px] text-[var(--snapdoc-text-secondary)]">{description}</span>
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
      </div>
    </Modal>
  );
}
