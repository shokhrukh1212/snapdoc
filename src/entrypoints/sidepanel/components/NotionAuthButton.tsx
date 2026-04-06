import { useMemo, useState } from 'react';
import {
  clearNotionAuth,
  connectNotion,
  notionAuthItem,
} from '../../../lib/export/notion-auth';
import { useChromeStorage } from '../hooks/useChromeStorage';

export function NotionAuthButton() {
  const [authState] = useChromeStorage(notionAuthItem, null);
  const [isLoading, setIsLoading] = useState(false);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const helperText = useMemo(() => {
    if (authState) {
      return `Connected to: ${authState.workspaceName}`;
    }

    return 'Connect your Notion workspace to export screenshot-rich guides.';
  }, [authState]);

  async function handleConnect(): Promise<void> {
    setIsLoading(true);
    setSuccessMessage(null);
    setErrorMessage(null);

    try {
      const auth = await connectNotion();
      setSuccessMessage(`Connected to ${auth.workspaceName}.`);
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : 'Failed to connect to Notion.',
      );
    } finally {
      setIsLoading(false);
    }
  }

  async function handleDisconnect(): Promise<void> {
    setIsLoading(true);
    setSuccessMessage(null);
    setErrorMessage(null);

    try {
      await clearNotionAuth();
      setSuccessMessage('Notion workspace disconnected.');
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : 'Failed to disconnect Notion workspace.',
      );
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <section className="rounded-[24px] border border-[var(--snapdoc-border)] bg-[var(--snapdoc-card-bg)] p-5 shadow-[var(--snapdoc-shadow-card)]">
      <div className="space-y-1.5">
        <h2 className="snap-type-guide-title">Notion Export</h2>
        <p className="text-[13px] text-[var(--snapdoc-text-secondary)]">{helperText}</p>
      </div>

      <div className="mt-4 flex flex-wrap gap-2">
        {authState ? (
          <button
            type="button"
            onClick={() => {
              void handleDisconnect();
            }}
            disabled={isLoading}
            className="snap-focus-ring snap-ghost-button rounded-lg border border-[var(--snapdoc-border)] px-3.5 py-2.5 text-[13px] font-medium text-[var(--snapdoc-text-secondary)] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isLoading ? 'Disconnecting...' : 'Disconnect'}
          </button>
        ) : (
          <button
            type="button"
            onClick={() => {
              void handleConnect();
            }}
            disabled={isLoading}
            className="snap-focus-ring snap-primary-button rounded-lg bg-[var(--snapdoc-accent)] px-4 py-2.5 text-[13px] font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isLoading ? 'Connecting...' : 'Connect to Notion'}
          </button>
        )}
      </div>

      {successMessage ? (
        <div className="mt-3 rounded-[12px] bg-emerald-50 px-4 py-3 text-[13px] text-emerald-700">
          {successMessage}
        </div>
      ) : null}

      {errorMessage ? (
        <div className="mt-3 rounded-[12px] bg-red-50 px-4 py-3 text-[13px] text-red-700">
          {errorMessage}
        </div>
      ) : null}
    </section>
  );
}
