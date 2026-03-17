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

    return 'Connect your Notion workspace to export guides as text-only Notion pages.';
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
    <section className="rounded-3xl bg-white p-5 shadow-sm ring-1 ring-gray-200">
      <div className="space-y-2">
        <h2 className="text-lg font-semibold text-gray-900">Notion Export</h2>
        <p className="text-sm leading-6 text-gray-600">{helperText}</p>
      </div>

      <div className="mt-4 flex flex-wrap gap-3">
        {authState ? (
          <button
            type="button"
            onClick={() => {
              void handleDisconnect();
            }}
            disabled={isLoading}
            className="rounded-2xl border border-gray-300 px-4 py-3 text-sm font-medium text-gray-700 transition hover:bg-gray-50 disabled:cursor-not-allowed disabled:text-gray-400"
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
            className="rounded-2xl bg-gray-950 px-4 py-3 text-sm font-medium text-white transition hover:bg-gray-800 disabled:cursor-not-allowed disabled:bg-gray-400"
          >
            {isLoading ? 'Connecting...' : 'Connect to Notion'}
          </button>
        )}
      </div>

      {successMessage ? (
        <div className="mt-4 rounded-2xl bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
          {successMessage}
        </div>
      ) : null}

      {errorMessage ? (
        <div className="mt-4 rounded-2xl bg-red-50 px-4 py-3 text-sm text-red-700">
          {errorMessage}
        </div>
      ) : null}
    </section>
  );
}
