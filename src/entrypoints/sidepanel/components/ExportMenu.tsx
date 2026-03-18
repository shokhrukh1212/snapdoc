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
import type { SnapdocProject } from '../../../types/step';
import { useNavigation } from '../context/NavigationContext';
import { useChromeStorage } from '../hooks/useChromeStorage';

interface ExportMenuProps {
  project: SnapdocProject;
  onExportMessage?: (message: string, isError?: boolean) => void;
}

export function ExportMenu({ project, onExportMessage }: ExportMenuProps) {
  const { navigateTo } = useNavigation();
  const [notionAuth] = useChromeStorage(notionAuthItem, null);
  const [isOpen, setIsOpen] = useState(false);
  const [showNotionPicker, setShowNotionPicker] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [pages, setPages] = useState<NotionPageOption[]>([]);
  const [pagesLoading, setPagesLoading] = useState(false);
  const [pagesError, setPagesError] = useState<string | null>(null);
  const [exportStatus, setExportStatus] = useState<ExportStatus>('idle');
  const menuRef = useRef<HTMLDivElement | null>(null);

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

    try {
      const result = await downloadMarkdown(project);
      setExportStatus('success');
      setIsOpen(false);
      setShowNotionPicker(false);
      onExportMessage?.(result.message);
    } catch (error) {
      setExportStatus('error');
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
    onExportMessage?.('Exporting to Notion...');

    const result = await exportToNotion(project, pageId);

    setExportStatus(result.success ? 'success' : 'error');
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
          setIsOpen((current) => !current);
          setShowNotionPicker(false);
          setPagesError(null);
          setSearchQuery('');
          setExportStatus('idle');
        }}
        className="rounded-xl border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-700 transition hover:bg-gray-50"
      >
        {exportStatus === 'exporting' ? 'Exporting...' : 'Export'}
      </button>

      {isOpen ? (
        <div className="absolute top-11 right-0 z-10 w-72 max-w-[calc(100vw-2rem)] rounded-2xl border border-gray-200 bg-white p-2 shadow-lg">
          {showNotionPicker ? (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2 px-2 py-1">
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
                <span className="text-xs font-medium text-gray-500">
                  Choose parent page
                </span>
              </div>

              <label className="block px-2">
                <span className="sr-only">Search Notion pages</span>
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(event) => {
                    setSearchQuery(event.target.value);
                  }}
                  placeholder="Search pages..."
                  className="w-full rounded-xl border border-gray-300 px-3 py-2 text-sm text-gray-900 outline-none transition focus:border-gray-900"
                />
              </label>

              <div className="max-h-64 space-y-1 overflow-y-auto px-1 pb-1">
                {pagesLoading ? (
                  <div className="rounded-xl px-3 py-4 text-sm text-gray-500">
                    Loading pages...
                  </div>
                ) : null}

                {!pagesLoading && pagesError ? (
                  <div className="rounded-xl bg-red-50 px-3 py-3 text-sm text-red-700">
                    {pagesError}
                  </div>
                ) : null}

                {!pagesLoading && !pagesError && pages.length === 0 ? (
                  <div className="rounded-xl bg-gray-50 px-3 py-3 text-sm text-gray-600">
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
                        className="w-full rounded-xl px-3 py-2 text-left text-sm text-gray-800 transition hover:bg-gray-100 disabled:cursor-not-allowed disabled:text-gray-400"
                      >
                        <span className="block truncate">{page.title}</span>
                      </button>
                    ))
                  : null}
              </div>
            </div>
          ) : (
            <div className="space-y-1">
              <button
                type="button"
                onClick={() => {
                  void handleMarkdownExport();
                }}
                disabled={exportStatus === 'exporting'}
                className="w-full rounded-xl px-3 py-2 text-left text-sm text-gray-800 transition hover:bg-gray-100"
              >
                Markdown package (.zip)
              </button>
              <button
                type="button"
                onClick={() => {
                  void handleNotionClick();
                }}
                className="w-full rounded-xl px-3 py-2 text-left text-sm text-gray-800 transition hover:bg-gray-100"
              >
                {notionAuth ? 'Notion' : 'Notion (Connect first)'}
              </button>
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}
