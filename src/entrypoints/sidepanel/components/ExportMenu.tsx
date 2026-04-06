import { useEffect, useMemo, useState } from 'react';
import { downloadMarkdown } from '../../../lib/export/markdown-exporter';
import { notionAuthItem } from '../../../lib/export/notion-auth';
import {
  exportToNotion,
  searchNotionPages,
} from '../../../lib/export/notion-exporter';
import {
  isComingSoonExportFormat,
  type ExportFormat,
  type ExportResult,
} from '../../../lib/export/types';
import { lastExportFormatItem } from '../../../lib/preferences';
import type { SnapdocProject } from '../../../types/step';
import { useNavigation } from '../context/NavigationContext';
import { useChromeStorage } from '../hooks/useChromeStorage';
import {
  ExportDialog,
  type ExportDialogPageOption,
  type ExportDialogState,
} from './ExportDialog';

interface ExportMenuProps {
  project: SnapdocProject;
  onExportMessage?: (message: string, isError?: boolean) => void;
  onExportSuccess?: () => void;
  triggerLabel?: string;
  exportingLabel?: string;
  triggerClassName?: string;
  disabled?: boolean;
  isOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
}

function getFormatSuccessOpenLabel(format: ExportFormat): string | null {
  switch (format) {
    case 'notion':
      return 'Open in Notion';
    case 'confluence':
      return 'Open in Confluence';
    case 'google-docs':
      return 'Open in Google Docs';
    case 'powerpoint':
      return 'Open in PowerPoint';
    case 'markdown':
    default:
      return null;
  }
}

function createInitialDialogState(format: ExportFormat): ExportDialogState {
  return {
    selectedFormat: format,
    includeImageFiles: true,
    notionParentPageId: '',
    pdfIncludeFullSize: true,
    pdfPageSize: 'A4',
  };
}

export function ExportMenu({
  project,
  onExportMessage,
  onExportSuccess,
  triggerLabel = 'Export / Share',
  exportingLabel,
  triggerClassName,
  disabled = false,
  isOpen: controlledIsOpen,
  onOpenChange,
}: ExportMenuProps) {
  const { navigateTo } = useNavigation();
  const [notionAuth] = useChromeStorage(notionAuthItem, null);
  const [lastExportFormat, setLastExportFormat] = useChromeStorage(
    lastExportFormatItem,
    'markdown',
  );
  const [internalIsOpen, setInternalIsOpen] = useState(false);
  const [dialogState, setDialogState] = useState<ExportDialogState>(() =>
    createInitialDialogState('markdown'),
  );
  const [notionPages, setNotionPages] = useState<ExportDialogPageOption[]>([]);
  const [notionPagesLoading, setNotionPagesLoading] = useState(false);
  const [notionPagesError, setNotionPagesError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportStatusLabel, setExportStatusLabel] = useState<string | null>(null);
  const [successResult, setSuccessResult] = useState<ExportResult | null>(null);
  const isOpen = controlledIsOpen ?? internalIsOpen;

  const workspaceLabel = useMemo(() => {
    if (!notionAuth) {
      return null;
    }

    return notionAuth.workspaceName || 'Connected workspace';
  }, [notionAuth]);

  function setOpen(nextOpen: boolean): void {
    if (controlledIsOpen === undefined) {
      setInternalIsOpen(nextOpen);
    }

    onOpenChange?.(nextOpen);
  }

  function openExportMenu(): void {
    setDialogState((current) => ({
      ...createInitialDialogState(lastExportFormat),
      includeImageFiles: current.includeImageFiles,
      pdfIncludeFullSize: current.pdfIncludeFullSize,
      pdfPageSize: current.pdfPageSize,
    }));
    setNotionPages([]);
    setNotionPagesError(null);
    setNotionPagesLoading(false);
    setExporting(false);
    setExportStatusLabel(null);
    setSuccessResult(null);
    setOpen(true);
  }

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    if (dialogState.selectedFormat !== 'notion') {
      setNotionPages([]);
      setNotionPagesError(null);
      setNotionPagesLoading(false);
      return;
    }

    if (!notionAuth) {
      setNotionPages([]);
      setNotionPagesLoading(false);
      setNotionPagesError('Connect Notion in Settings before exporting.');
      return;
    }

    let cancelled = false;
    setNotionPagesLoading(true);
    setNotionPagesError(null);

    void searchNotionPages('')
      .then((results) => {
        if (cancelled) {
          return;
        }

        setNotionPages(
          results.map((page) => ({
            id: page.id,
            label: page.title,
          })),
        );
      })
      .catch((error) => {
        if (cancelled) {
          return;
        }

        setNotionPages([]);
        setNotionPagesError(
          error instanceof Error ? error.message : 'Failed to load Notion pages.',
        );
      })
      .finally(() => {
        if (!cancelled) {
          setNotionPagesLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [dialogState.selectedFormat, isOpen, notionAuth]);

  async function handleSearchNotionPages(query: string): Promise<void> {
    if (!notionAuth) {
      setNotionPages([]);
      setNotionPagesError('Connect Notion in Settings before exporting.');
      return;
    }

    setNotionPagesLoading(true);
    setNotionPagesError(null);

    try {
      const results = await searchNotionPages(query);
      setNotionPages(
        results.map((page) => ({
          id: page.id,
          label: page.title,
        })),
      );
    } catch (error) {
      setNotionPages([]);
      setNotionPagesError(
        error instanceof Error ? error.message : 'Failed to load Notion pages.',
      );
    } finally {
      setNotionPagesLoading(false);
    }
  }

  async function handleExport(): Promise<void> {
    if (isComingSoonExportFormat(dialogState.selectedFormat)) {
      return;
    }

    setExporting(true);

    try {
      let result: ExportResult;

      if (dialogState.selectedFormat === 'markdown') {
        setExportStatusLabel('Preparing Markdown...');
        result = await downloadMarkdown(project, {
          includeImageFiles: dialogState.includeImageFiles,
        });
      } else if (dialogState.selectedFormat === 'pdf') {
        setExportStatusLabel('Generating PDF...');
        const { downloadPdf } = await import('../../../lib/export/pdf-exporter');
        result = await downloadPdf(project, {
          includeFullSizeScreenshots: dialogState.pdfIncludeFullSize,
          pageSize: dialogState.pdfPageSize,
        });
      } else if (dialogState.selectedFormat === 'notion') {
        if (!notionAuth) {
          setOpen(false);
          navigateTo('settings');
          onExportMessage?.('Connect Notion in Settings before exporting.', true);
          return;
        }

        setExportStatusLabel('Uploading to Notion...');
        result = await exportToNotion(project, dialogState.notionParentPageId);
      } else {
        throw new Error(`Unsupported export format: ${dialogState.selectedFormat}`);
      }

      if (!result.success) {
        onExportMessage?.(result.message, true);
        return;
      }

      await setLastExportFormat(dialogState.selectedFormat);
      onExportMessage?.(result.message);
      onExportSuccess?.();
      setSuccessResult(result);
    } catch (error) {
      onExportMessage?.(
        error instanceof Error ? error.message : 'Export failed.',
        true,
      );
    } finally {
      setExporting(false);
      setExportStatusLabel(null);
    }
  }

  return (
    <>
      <button
        type="button"
        disabled={disabled || exporting}
        onClick={() => {
          openExportMenu();
        }}
        className={
          triggerClassName ??
          'snap-focus-ring snap-primary-button rounded-xl bg-[#2563EB] px-4 py-2 text-[13px] font-semibold text-white'
        }
      >
        {exporting ? exportingLabel ?? exportStatusLabel ?? 'Exporting...' : triggerLabel}
      </button>

      <ExportDialog
        open={isOpen}
        guide={{
          title: project.name,
          stepCount: project.steps.length,
        }}
        value={dialogState}
        exporting={exporting}
        exportStatusLabel={exportStatusLabel}
        workspaceLabel={workspaceLabel}
        notionPages={notionPages}
        notionPagesLoading={notionPagesLoading}
        notionPagesError={notionPagesError}
        onClose={() => {
          setOpen(false);
          setSuccessResult(null);
          setExporting(false);
          setExportStatusLabel(null);
        }}
        onChange={setDialogState}
        onExport={() => {
          void handleExport();
        }}
        onSearchNotionPages={(query) => {
          void handleSearchNotionPages(query);
        }}
        successResult={successResult}
        successOpenLabel={getFormatSuccessOpenLabel(dialogState.selectedFormat)}
      />
    </>
  );
}
