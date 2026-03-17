import { useEffect, useMemo, useState } from 'react';
import {
  clearApiKey,
  getApiKey,
  setApiKey,
  validateApiKey,
} from '../../../lib/api-key-manager';

function maskKey(value: string): string {
  if (value.length <= 8) {
    return 'Stored API key';
  }

  return `${value.slice(0, 4)}••••${value.slice(-4)}`;
}

export function ApiKeySetup() {
  const [draftKey, setDraftKey] = useState('');
  const [savedPreview, setSavedPreview] = useState<string | null>(null);
  const [isVisible, setIsVisible] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    void getApiKey().then((storedKey) => {
      if (!storedKey) {
        return;
      }

      setDraftKey(storedKey);
      setSavedPreview(maskKey(storedKey));
    });
  }, []);

  const helperText = useMemo(() => {
    if (savedPreview) {
      return `Saved key: ${savedPreview}`;
    }

    return 'Your Claude API key stays in chrome.storage.local.';
  }, [savedPreview]);

  async function handleSave(): Promise<void> {
    const trimmedKey = draftKey.trim();

    setSuccessMessage(null);
    setErrorMessage(null);

    if (!trimmedKey) {
      setErrorMessage('Enter an API key before validating.');
      return;
    }

    setIsSaving(true);

    try {
      const validationError = await validateApiKey(trimmedKey);

      if (validationError) {
        setErrorMessage(validationError);
        return;
      }

      await setApiKey(trimmedKey);
      setSavedPreview(maskKey(trimmedKey));
      setSuccessMessage('API key saved successfully.');
    } finally {
      setIsSaving(false);
    }
  }

  async function handleClear(): Promise<void> {
    await clearApiKey();
    setDraftKey('');
    setSavedPreview(null);
    setSuccessMessage('Stored API key cleared.');
    setErrorMessage(null);
  }

  return (
    <section className="rounded-3xl bg-white p-5 shadow-sm ring-1 ring-gray-200">
      <div className="space-y-2">
        <h2 className="text-lg font-semibold text-gray-900">Claude API Key</h2>
        <p className="text-sm leading-6 text-gray-600">{helperText}</p>
      </div>

      <div className="mt-4 space-y-3">
        <label className="block">
          <span className="mb-2 block text-sm font-medium text-gray-700">
            API key
          </span>
          <div className="flex gap-2">
            <input
              type={isVisible ? 'text' : 'password'}
              value={draftKey}
              onChange={(event) => {
                setDraftKey(event.target.value);
              }}
              placeholder="sk-ant-..."
              className="min-w-0 flex-1 rounded-2xl border border-gray-300 px-4 py-3 text-sm text-gray-900 outline-none transition focus:border-gray-950"
            />
            <button
              type="button"
              onClick={() => {
                setIsVisible((current) => !current);
              }}
              className="rounded-2xl border border-gray-300 px-4 py-3 text-sm font-medium text-gray-700 transition hover:bg-gray-50"
            >
              {isVisible ? 'Hide' : 'Show'}
            </button>
          </div>
        </label>

        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={() => {
              void handleSave();
            }}
            disabled={isSaving}
            className="rounded-2xl bg-gray-950 px-4 py-3 text-sm font-medium text-white transition hover:bg-gray-800 disabled:cursor-not-allowed disabled:bg-gray-400"
          >
            {isSaving ? 'Validating...' : 'Validate & Save'}
          </button>

          <button
            type="button"
            onClick={() => {
              void handleClear();
            }}
            className="rounded-2xl border border-gray-300 px-4 py-3 text-sm font-medium text-gray-700 transition hover:bg-gray-50"
          >
            Clear Key
          </button>
        </div>

        {successMessage ? (
          <div className="rounded-2xl bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
            {successMessage}
          </div>
        ) : null}

        {errorMessage ? (
          <div className="rounded-2xl bg-red-50 px-4 py-3 text-sm text-red-700">
            {errorMessage}
          </div>
        ) : null}
      </div>
    </section>
  );
}
