import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import {
  getExportFormatAvailability,
  type ExportFormat,
  type ExportFormatAvailability,
  type ExportResult,
} from '../../../lib/export/types';

export interface ExportDialogGuideSummary {
  title: string;
  stepCount: number;
}

export interface ExportDialogState {
  selectedFormat: ExportFormat;
  includeImageFiles: boolean;
  notionParentPageId: string;
  pdfIncludeFullSize: boolean;
  pdfPageSize: 'A4' | 'Letter';
}

export interface ExportDialogWorkspaceOption {
  id: string;
  label: string;
}

export interface ExportDialogPageOption {
  id: string;
  label: string;
}

interface ExportDialogProps {
  open: boolean;
  guide: ExportDialogGuideSummary;
  value: ExportDialogState;
  exporting: boolean;
  exportStatusLabel?: string | null;
  workspaceLabel?: string | null;
  notionPages: ExportDialogPageOption[];
  notionPagesLoading?: boolean;
  notionPagesError?: string | null;
  onClose: () => void;
  onChange: (nextValue: ExportDialogState) => void;
  onExport: () => void;
  onSearchNotionPages: (query: string) => void;
  successResult?: ExportResult | null;
  successOpenLabel?: string | null;
}

type ExportFormatConfig = {
  format: ExportFormat;
  label: string;
  subtitle: string;
  availability: ExportFormatAvailability;
};

const FORMAT_CONFIGS: ExportFormatConfig[] = [
  { format: 'notion', label: 'Notion', subtitle: 'Formatted page' },
  { format: 'confluence', label: 'Confluence', subtitle: 'Wiki page' },
  {
    format: 'google-docs',
    label: 'Google Docs',
    subtitle: 'Document',
  },
  { format: 'markdown', label: 'Markdown', subtitle: '.md file' },
  { format: 'pdf', label: 'PDF', subtitle: 'Download' },
  {
    format: 'powerpoint',
    label: 'PowerPoint',
    subtitle: '.pptx file',
  },
].map((config) => ({
  ...config,
  availability: getExportFormatAvailability(config.format),
}));

function CloseIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className="h-4 w-4">
      <path
        d="M5 5L15 15M15 5L5 15"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    </svg>
  );
}

function SpinnerIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" className="h-4 w-4 animate-spin">
      <circle
        cx="10"
        cy="10"
        r="7"
        fill="none"
        stroke="currentColor"
        strokeOpacity="0.25"
        strokeWidth="2"
      />
      <path
        d="M10 3a7 7 0 0 1 7 7"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}

function CheckIcon({ className = 'h-5 w-5' }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className={className}>
      <path
        d="M4.5 10.5L8.25 14.25L15.5 7"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function ExportFormatIcon({ format }: { format: ExportFormat }) {
  if (format === 'markdown') {
    return (
      <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gray-100 text-xs font-semibold text-gray-700">
        MD
      </div>
    );
  }

  if (format === 'pdf') {
    return (
      <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-red-50 text-xs font-semibold text-red-600">
        PDF
      </div>
    );
  }

  if (format === 'powerpoint') {
    return (
      <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-orange-50 text-xs font-semibold text-orange-600">
        PPT
      </div>
    );
  }

  if (format === 'google-docs') {
    return (
      <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-50 text-xs font-semibold text-blue-600">
        GD
      </div>
    );
  }

  if (format === 'confluence') {
    return (
      <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-sky-50 text-xs font-semibold text-sky-600">
        C
      </div>
    );
  }

  return (
    <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-neutral-900 text-xs font-semibold text-white">
      N
    </div>
  );
}

function formatSuccessLabel(format: ExportFormat): string {
  return FORMAT_CONFIGS.find((item) => item.format === format)?.label ?? 'Export';
}

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(
    container.querySelectorAll<HTMLElement>(
      'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
    ),
  );
}

export function ExportDialog({
  open,
  guide,
  value,
  exporting,
  exportStatusLabel,
  workspaceLabel,
  notionPages,
  notionPagesLoading = false,
  notionPagesError = null,
  onClose,
  onChange,
  onExport,
  onSearchNotionPages,
  successResult,
  successOpenLabel,
}: ExportDialogProps) {
  const titleId = useId();
  const subtitleId = useId();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const formatButtonRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const [mounted, setMounted] = useState(open);
  const [visible, setVisible] = useState(open);
  const [focusedIndex, setFocusedIndex] = useState(() =>
    Math.max(
      0,
      FORMAT_CONFIGS.findIndex((item) => item.format === value.selectedFormat),
    ),
  );
  const [showSuccessContent, setShowSuccessContent] = useState(false);
  const [showDoneButtonState, setShowDoneButtonState] = useState(false);
  const [notionSearchDraft, setNotionSearchDraft] = useState('');
  const autoCloseTimeoutRef = useRef<number | null>(null);
  const doneStateTimeoutRef = useRef<number | null>(null);

  useEffect(() => {
    if (open) {
      setMounted(true);
      requestAnimationFrame(() => {
        setVisible(true);
      });
    } else if (mounted) {
      setVisible(false);
      const timeoutId = window.setTimeout(() => {
        setMounted(false);
        setShowSuccessContent(false);
      }, 150);

      return () => {
        window.clearTimeout(timeoutId);
      };
    }

    return undefined;
  }, [mounted, open]);

  useEffect(() => {
    if (!mounted) {
      return;
    }

    const timeoutId = window.setTimeout(() => {
      closeButtonRef.current?.focus();
    }, 0);

    return () => {
      window.clearTimeout(timeoutId);
    };
  }, [mounted]);

  useEffect(() => {
    if (!open || !dialogRef.current) {
      return;
    }

    function handleKeyDown(event: KeyboardEvent): void {
      if (event.key !== 'Tab' || !dialogRef.current) {
        return;
      }

      const focusable = getFocusableElements(dialogRef.current);
      if (focusable.length === 0) {
        return;
      }

      const currentIndex = focusable.indexOf(document.activeElement as HTMLElement);
      const first = focusable[0];
      const last = focusable[focusable.length - 1];

      if (event.shiftKey && (document.activeElement === first || currentIndex === -1)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  useEffect(() => {
    if (!successResult) {
      setShowSuccessContent(false);
      setShowDoneButtonState(false);
      return;
    }

    setShowDoneButtonState(true);
    const doneTimeoutId = window.setTimeout(() => {
      setShowDoneButtonState(false);
      setShowSuccessContent(true);
    }, 2000);

    doneStateTimeoutRef.current = doneTimeoutId;

    const closeTimeoutId = window.setTimeout(() => {
      onClose();
    }, 4000);

    autoCloseTimeoutRef.current = closeTimeoutId;

    return () => {
      if (doneStateTimeoutRef.current) {
        window.clearTimeout(doneStateTimeoutRef.current);
        doneStateTimeoutRef.current = null;
      }
      if (autoCloseTimeoutRef.current) {
        window.clearTimeout(autoCloseTimeoutRef.current);
        autoCloseTimeoutRef.current = null;
      }
    };
  }, [onClose, successResult]);

  useEffect(() => {
    const nextIndex = FORMAT_CONFIGS.findIndex(
      (item) => item.format === value.selectedFormat,
    );

    if (nextIndex >= 0) {
      setFocusedIndex(nextIndex);
    }
  }, [value.selectedFormat]);

  const selectedFormatConfig = useMemo(
    () =>
      FORMAT_CONFIGS.find((item) => item.format === value.selectedFormat) ??
      FORMAT_CONFIGS[0],
    [value.selectedFormat],
  );

  if (!mounted) {
    return null;
  }

  function update(partial: Partial<ExportDialogState>): void {
    onChange({
      ...value,
      ...partial,
    });
  }

  function handleFormatGridKeyDown(event: ReactKeyboardEvent<HTMLDivElement>): void {
    const columns = 2;

    if (
      event.key !== 'ArrowRight' &&
      event.key !== 'ArrowLeft' &&
      event.key !== 'ArrowDown' &&
      event.key !== 'ArrowUp' &&
      event.key !== 'Enter'
    ) {
      return;
    }

    event.preventDefault();

    if (event.key === 'Enter') {
      const format = FORMAT_CONFIGS[focusedIndex]?.format;
      if (format) {
        update({ selectedFormat: format });
      }
      return;
    }

    const rowLength = Math.ceil(FORMAT_CONFIGS.length / columns);
    let nextIndex = focusedIndex;

    if (event.key === 'ArrowRight') {
      nextIndex = Math.min(FORMAT_CONFIGS.length - 1, focusedIndex + 1);
    } else if (event.key === 'ArrowLeft') {
      nextIndex = Math.max(0, focusedIndex - 1);
    } else if (event.key === 'ArrowDown') {
      nextIndex = Math.min(FORMAT_CONFIGS.length - 1, focusedIndex + columns);
    } else if (event.key === 'ArrowUp') {
      nextIndex = Math.max(0, focusedIndex - columns);
    }

    if (nextIndex >= 0 && nextIndex < rowLength * columns) {
      setFocusedIndex(nextIndex);
      formatButtonRefs.current[nextIndex]?.focus();
    }
  }

  const successLabel = successResult
    ? `Exported to ${formatSuccessLabel(value.selectedFormat)}`
    : null;

  const isComingSoonFormat = selectedFormatConfig.availability === 'coming-soon';
  const isExportDisabled =
    exporting ||
    isComingSoonFormat ||
    (value.selectedFormat === 'notion' && !value.notionParentPageId);
  const actionLabel = isComingSoonFormat
    ? 'Coming Soon'
    : `Export to ${selectedFormatConfig.label}`;
  const handlePrimaryActionClick = isExportDisabled
    ? undefined
    : () => {
        onExport();
      };

  return (
    <div
      className={`snap-z-modal fixed inset-0 flex items-center justify-center p-4 transition-opacity duration-150 ease-in ${
        visible ? 'opacity-100' : 'opacity-0'
      }`}
    >
      <button
        type="button"
        aria-label="Close export dialog"
        className="absolute inset-0 bg-black/40 backdrop-blur-[4px]"
        onClick={onClose}
      />

      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={subtitleId}
        className={`relative z-10 w-full max-w-[520px] overflow-hidden rounded-[24px] bg-white p-6 shadow-[0_24px_64px_rgba(0,0,0,0.18)] ring-1 ring-black/5 transition-all duration-200 ease-out ${
          visible ? 'scale-100 opacity-100' : 'scale-[0.95] opacity-0'
        }`}
      >
        <div
          className={`transition-opacity duration-200 ${
            showSuccessContent ? 'opacity-0 pointer-events-none absolute inset-0' : 'opacity-100'
          }`}
        >
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 id={titleId} className="text-[20px] font-semibold text-[var(--snapdoc-text-primary)]">
                Export Guide
              </h2>
              <p id={subtitleId} className="mt-1 snap-type-url">
                {guide.title} · {guide.stepCount} step{guide.stepCount === 1 ? '' : 's'}
              </p>
            </div>

            <button
              ref={closeButtonRef}
              type="button"
              onClick={onClose}
              className="snap-focus-ring snap-ghost-button inline-flex h-9 w-9 items-center justify-center rounded-full text-[var(--snapdoc-text-secondary)] hover:text-[var(--snapdoc-text-primary)]"
            >
              <CloseIcon />
            </button>
          </div>

          <div
            role="grid"
            aria-label="Export formats"
            tabIndex={-1}
            onKeyDown={handleFormatGridKeyDown}
            className="mt-6 grid grid-cols-2 gap-3"
          >
            {FORMAT_CONFIGS.map((formatConfig, index) => {
              const isSelected = value.selectedFormat === formatConfig.format;

              return (
                <button
                  key={formatConfig.format}
                  ref={(element) => {
                    formatButtonRefs.current[index] = element;
                  }}
                  type="button"
                  role="gridcell"
                  tabIndex={focusedIndex === index ? 0 : -1}
                  onFocus={() => {
                    setFocusedIndex(index);
                  }}
                  onClick={() => {
                    update({ selectedFormat: formatConfig.format });
                  }}
                  className={`snap-focus-ring flex min-h-[104px] flex-col items-center justify-center rounded-[10px] border px-4 py-4 text-center transition-all duration-150 ease-out ${
                    isSelected
                      ? 'border-2 border-[#2563EB] bg-[#EFF6FF] shadow-[0_2px_8px_rgba(0,0,0,0.06)]'
                      : 'border-[#E5E5E5] bg-white hover:border-[#D4D4D4] hover:shadow-[0_2px_8px_rgba(0,0,0,0.06)]'
                  }`}
                >
                  <ExportFormatIcon format={formatConfig.format} />
                  <span className="mt-3 text-[13px] font-semibold text-[var(--snapdoc-text-primary)]">
                    {formatConfig.label}
                  </span>
                  <span className="mt-1 snap-type-url">
                    {formatConfig.subtitle}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="mt-5 min-h-[118px] rounded-[16px] border border-gray-200 bg-gray-50 px-4 py-4">
            {value.selectedFormat === 'notion' ? (
              <div className="space-y-4">
                <div>
                  <p className="snap-type-badge tracking-[0.12em]">
                    Workspace
                  </p>
                  <div className="mt-1 rounded-xl border border-gray-200 bg-white px-3 py-2 text-[13px] text-[#525252]">
                    {workspaceLabel ?? 'Not connected'}
                  </div>
                </div>

                <div className="space-y-2">
                  <label className="block">
                    <span className="snap-type-badge tracking-[0.12em]">
                      Create new page under
                    </span>
                    <input
                      type="search"
                      value={notionSearchDraft}
                      onChange={(event) => {
                        const nextValue = event.target.value;
                        setNotionSearchDraft(nextValue);
                        onSearchNotionPages(nextValue);
                      }}
                      placeholder="Search Notion pages..."
                      className="snap-focus-ring mt-1 w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-[13px] text-[var(--snapdoc-text-primary)] transition-all duration-150 ease-out"
                    />
                  </label>

                  <select
                    value={value.notionParentPageId}
                    onChange={(event) => {
                      update({ notionParentPageId: event.target.value });
                    }}
                    className="snap-focus-ring w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-[13px] text-[var(--snapdoc-text-primary)] transition-all duration-150 ease-out"
                  >
                    <option value="">
                      {notionPagesLoading ? 'Loading pages...' : 'Select parent page'}
                    </option>
                    {notionPages.map((page) => (
                      <option key={page.id} value={page.id}>
                        {page.label}
                      </option>
                    ))}
                  </select>

                  {notionPagesError ? (
                    <p className="text-[12px] text-red-600">{notionPagesError}</p>
                  ) : null}
                </div>
              </div>
            ) : null}

            {value.selectedFormat === 'markdown' ? (
              <label className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-[13px] font-medium text-[var(--snapdoc-text-primary)]">Include image files</p>
                  <p className="mt-1 snap-type-url">
                    Export screenshots as local files alongside the guide.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={value.includeImageFiles}
                  onChange={(event) => {
                    update({ includeImageFiles: event.target.checked });
                  }}
                  className="h-4 w-4 rounded border-gray-300 text-[#2563EB] focus:ring-[#2563EB]"
                />
              </label>
            ) : null}

            {value.selectedFormat === 'pdf' ? (
              <div className="space-y-4">
                <label className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-[13px] font-medium text-[var(--snapdoc-text-primary)]">
                      Include screenshots at full size
                    </p>
                    <p className="mt-1 snap-type-url">
                      Keep larger images when laying out the PDF.
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={value.pdfIncludeFullSize}
                    onChange={(event) => {
                      update({ pdfIncludeFullSize: event.target.checked });
                    }}
                    className="h-4 w-4 rounded border-gray-300 text-[#2563EB] focus:ring-[#2563EB]"
                  />
                </label>

                <label className="block">
                  <span className="snap-type-badge tracking-[0.12em]">
                    Page size
                  </span>
                  <select
                    value={value.pdfPageSize}
                    onChange={(event) => {
                      update({ pdfPageSize: event.target.value as 'A4' | 'Letter' });
                    }}
                    className="snap-focus-ring mt-1 w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-[13px] text-[var(--snapdoc-text-primary)] transition-all duration-150 ease-out"
                  >
                    <option value="A4">A4</option>
                    <option value="Letter">Letter</option>
                  </select>
                </label>
              </div>
            ) : null}

            {value.selectedFormat === 'confluence' ||
            value.selectedFormat === 'google-docs' ||
            value.selectedFormat === 'powerpoint' ? (
              <div className="space-y-1">
                <p className="text-[13px] font-medium text-[var(--snapdoc-text-primary)]">
                  {selectedFormatConfig.label} export is coming soon
                </p>
                <p className="snap-type-url">
                  The export action stays disabled until this format ships.
                </p>
              </div>
            ) : null}
          </div>

          <div className="mt-6 flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={onClose}
              className="snap-focus-ring text-[13px] font-medium text-[var(--snapdoc-text-secondary)] transition hover:text-[var(--snapdoc-text-primary)]"
            >
              Cancel
            </button>

            <button
              type="button"
              onClick={handlePrimaryActionClick}
              disabled={isExportDisabled}
              className="snap-focus-ring snap-primary-button inline-flex min-w-[152px] items-center justify-center gap-2 rounded-xl bg-[#2563EB] px-4 py-2.5 text-[13px] font-semibold text-white disabled:cursor-not-allowed disabled:bg-blue-300"
            >
              {exporting ? (
                <>
                  <SpinnerIcon />
                  <span>{exportStatusLabel ?? 'Exporting...'}</span>
                </>
              ) : showDoneButtonState ? (
                <>
                  <CheckIcon className="h-4 w-4 text-emerald-100" />
                  <span>Done!</span>
                </>
              ) : (
                <span>{actionLabel}</span>
              )}
            </button>
          </div>
        </div>

        <div
          className={`transition-opacity duration-200 ${
            showSuccessContent ? 'opacity-100' : 'pointer-events-none absolute inset-0 opacity-0'
          }`}
        >
          <div className="flex min-h-[420px] flex-col items-center justify-center px-6 text-center">
            <div className="flex h-16 w-16 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
              <CheckIcon className="h-8 w-8" />
            </div>
            <h3 className="mt-6 text-[18px] font-semibold text-[var(--snapdoc-text-primary)]">
              {successLabel}
            </h3>
            <p className="mt-2 snap-type-url">
              {guide.stepCount} step{guide.stepCount === 1 ? '' : 's'} · {guide.title}
            </p>

            <div className="mt-8 flex items-center gap-3">
              {successResult?.url ? (
                <a
                  href={successResult.url}
                  target="_blank"
                  rel="noreferrer"
                  className="snap-focus-ring snap-ghost-button inline-flex items-center justify-center rounded-xl border border-[var(--snapdoc-border)] px-4 py-2.5 text-[13px] font-medium text-[#525252]"
                >
                  {successOpenLabel ?? `Open in ${formatSuccessLabel(value.selectedFormat)}`}
                </a>
              ) : null}

              <button
                type="button"
                onClick={onClose}
                className="snap-focus-ring snap-primary-button inline-flex items-center justify-center rounded-xl bg-[#2563EB] px-4 py-2.5 text-[13px] font-semibold text-white"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
