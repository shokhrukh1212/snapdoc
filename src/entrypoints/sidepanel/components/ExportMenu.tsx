import { useEffect, useRef, useState } from 'react';
import { downloadMarkdown } from '../../../lib/export/markdown-exporter';
import { getNotionAuth, notionAuthItem } from '../../../lib/export/notion-auth';
import {
  exportToNotion,
  searchNotionPages,
} from '../../../lib/export/notion-exporter';
import type {
  ExportStatus,
  NotionPageOption,
} from '../../../lib/export/types';
import { lastExportFormatItem } from '../../../lib/preferences';
import type { SnapdocProject } from '../../../types/step';
import { Modal } from './Modal';
import { useNavigation } from '../context/NavigationContext';
import { useChromeStorage } from '../hooks/useChromeStorage';

interface ExportMenuProps {
  project: SnapdocProject;
  onExportMessage?: (message: string, isError?: boolean) => void;
  onExportSuccess?: () => void;
}

export function ExportMenu({
  project,
  onExportMessage,
  onExportSuccess,
}: ExportMenuProps) {
  const { navigateTo } = useNavigation();
  const [notionAuth] = useChromeStorage(notionAuthItem, null);
  const [, setLastExportFormat] = useChromeStorage(
    lastExportFormatItem,
    'markdown',
  );
  const [isOpen, setIsOpen] = useState(false);
  const [showNotionPicker, setShowNotionPicker] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [pages, setPages] = useState<NotionPageOption[]>([]);
  const [pagesLoading, setPagesLoading] = useState(false);
  const [pagesError, setPagesError] = useState<string | null>(null);
  const [exportStatus, setExportStatus] = useState<ExportStatus>('idle');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  function openExportMenu(): void {
    setIsOpen(true);
    setShowNotionPicker(false);
    setPagesError(null);
    setSearchQuery('');
    setExportStatus('idle');
    setStatusMessage(null);
  }

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    function handlePointerDown(event: MouseEvent): void {
      if (!menuRef.current?.contains(event.target as Node)) {
        setIsOpen(false);
        setShowNotionPicker(false);
      }
    }

    document.addEventListener('mousedown', handlePointerDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || !showNotionPicker || !notionAuth) {
      return;
    }

    let cancelled = false;
    setPagesLoading(true);
    setPagesError(null);

    const timerId = setTimeout(() => {
      void searchNotionPages(searchQuery)
        .then((results) => {
          if (!cancelled) {
            setPages(results);
          }
        })
        .catch((error) => {
          if (!cancelled) {
            setPages([]);
            setPagesError(
              error instanceof Error
                ? error.message
                : 'Failed to load Notion pages.',
            );
          }
        })
        .finally(() => {
          if (!cancelled) {
            setPagesLoading(false);
          }
        });
    }, 250);

    return () => {
      cancelled = true;
      clearTimeout(timerId);
    };
  }, [isOpen, notionAuth, searchQuery, showNotionPicker]);

  async function handleMarkdownExport(): Promise<void> {
    setExportStatus('exporting');
    setStatusMessage('Preparing export...');

    try {
      const result = await downloadMarkdown(project);
      setExportStatus('success');
      setStatusMessage('Export complete');
      await setLastExportFormat('markdown');
      setIsOpen(false);
      setShowNotionPicker(false);
      onExportMessage?.(result.message);
      onExportSuccess?.();
    } catch (error) {
      setExportStatus('error');
      setStatusMessage(null);
      onExportMessage?.(
        error instanceof Error
          ? error.message
          : 'Failed to export Markdown package.',
        true,
      );
    }
  }

  async function handleNotionClick(): Promise<void> {
    const auth = await getNotionAuth();

    if (!auth) {
      setIsOpen(false);
      setShowNotionPicker(false);
      onExportMessage?.('Connect Notion in Settings before exporting.', true);
      navigateTo('settings');
      return;
    }

    setShowNotionPicker(true);
  }

  async function handleNotionExport(pageId: string): Promise<void> {
    setExportStatus('exporting');
    setStatusMessage('Uploading images to Notion...');
    onExportMessage?.('Preparing Notion export...');

    const result = await exportToNotion(project, pageId);

    setExportStatus(result.success ? 'success' : 'error');
    setStatusMessage(result.success ? 'Export complete' : null);
    if (result.success) {
      await setLastExportFormat('notion');
      onExportSuccess?.();
    }
    onExportMessage?.(result.message, !result.success);

    if (result.success && result.url) {
      window.open(result.url, '_blank', 'noopener,noreferrer');
      setIsOpen(false);
      setShowNotionPicker(false);
    }
  }

  return (
    <div className="relative" ref={menuRef}>
      <button
        type="button"
        onClick={() => {
          openExportMenu();
        }}
        className="rounded-xl bg-gray-950 px-3 py-2 text-sm font-semibold text-white transition hover:bg-gray-800"
      >
        {exportStatus === 'exporting'
          ? statusMessage ?? 'Exporting...'
          : 'Export / Share'}
      </button>

      <Modal
        open={isOpen}
        onClose={() => {
          setIsOpen(false);
          setShowNotionPicker(false);
        }}
        size="lg"
        title={showNotionPicker ? 'Choose a Notion page' : 'Export / Share'}
        description={
          showNotionPicker
            ? 'Pick the Notion page that should receive this guide.'
            : 'Quick export is ready now. More integrations will follow after launch.'
        }
      >
        {showNotionPicker ? (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  setShowNotionPicker(false);
                  setPagesError(null);
                }}
                className="rounded-lg px-2 py-1 text-xs font-medium text-gray-500 transition hover:bg-gray-100 hover:text-gray-800"
              >
                Back
              </button>
              {statusMessage ? (
                <span className="text-xs font-medium text-gray-500">{statusMessage}</span>
              ) : null}
            </div>

            <label className="block">
              <span className="sr-only">Search Notion pages</span>
              <input
                type="search"
                value={searchQuery}
                onChange={(event) => {
                  setSearchQuery(event.target.value);
                }}
                placeholder="Search pages..."
                className="w-full rounded-2xl border border-gray-300 px-3 py-2 text-sm text-gray-900 outline-none transition focus:border-gray-900"
              />
            </label>

            <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
              {pagesLoading ? (
                <div className="rounded-2xl bg-gray-50 px-4 py-4 text-sm text-gray-500">
                  Loading pages...
                </div>
              ) : null}

              {!pagesLoading && pagesError ? (
                <div className="rounded-2xl bg-red-50 px-4 py-3 text-sm text-red-700">
                  {pagesError}
                </div>
              ) : null}

              {!pagesLoading && !pagesError && pages.length === 0 ? (
                <div className="rounded-2xl bg-gray-50 px-4 py-3 text-sm text-gray-600">
                  No pages found. Share a page with your Notion integration, then try again.
                </div>
              ) : null}

              {!pagesLoading && !pagesError
                ? pages.map((page) => (
                    <button
                      key={page.id}
                      type="button"
                      onClick={() => {
                        void handleNotionExport(page.id);
                      }}
                      disabled={exportStatus === 'exporting'}
                      className="w-full rounded-2xl border border-gray-200 px-4 py-3 text-left text-sm text-gray-800 transition hover:bg-gray-50 disabled:cursor-not-allowed disabled:text-gray-400"
                    >
                      <span className="block truncate">{page.title}</span>
                    </button>
                  ))
                : null}
            </div>
          </div>
        ) : (
          <div className="space-y-6">
            <div className="space-y-3">
              <h3 className="text-sm font-semibold uppercase tracking-[0.14em] text-gray-500">
                Quick export
              </h3>
              <button
                type="button"
                onClick={() => {
                  void handleMarkdownExport();
                }}
                disabled={exportStatus === 'exporting'}
                className="w-full rounded-[24px] border border-gray-200 px-4 py-4 text-left transition hover:bg-gray-50"
              >
                <span className="block text-sm font-semibold text-gray-900">
                  Markdown package
                </span>
                <span className="mt-1 block text-sm text-gray-600">
                  Downloads a zip with a polished guide and local screenshots.
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  void handleNotionClick();
                }}
                disabled={exportStatus === 'exporting'}
                className="w-full rounded-[24px] border border-gray-200 px-4 py-4 text-left transition hover:bg-gray-50 disabled:cursor-not-allowed disabled:text-gray-400"
              >
                <span className="block text-sm font-semibold text-gray-900">
                  {notionAuth ? 'Notion' : 'Notion'}
                </span>
                <span className="mt-1 block text-sm text-gray-600">
                  Creates a screenshot-rich guide inside a Notion page.
                </span>
              </button>
            </div>

            <div className="space-y-3">
              <h3 className="text-sm font-semibold uppercase tracking-[0.14em] text-gray-500">
                More integrations coming soon
              </h3>
              <div className="rounded-[24px] bg-gray-50 px-4 py-4 text-sm text-gray-600">
                Confluence and additional team exports will land after the launch pass.
              </div>
            </div>

            {statusMessage ? (
              <div className="rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-900">
                {statusMessage}
              </div>
            ) : null}
          </div>
        )}
      </Modal>
    </div>
  );
}
