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
    <section className="rounded-[24px] border border-[var(--snapdoc-border)] bg-[var(--snapdoc-card-bg)] p-5 shadow-[var(--snapdoc-shadow-card)]">
      <div className="space-y-1.5">
        <h2 className="snap-type-guide-title">Claude API Key</h2>
        <p className="text-[13px] text-[var(--snapdoc-text-secondary)]">{helperText}</p>
      </div>

      <div className="mt-4 space-y-3">
        <label className="block">
          <span className="mb-2 block snap-type-toolbar text-[var(--snapdoc-text-primary)]">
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
              className="snap-focus-ring min-w-0 flex-1 rounded-lg border border-[var(--snapdoc-border)] bg-[var(--snapdoc-card-bg)] px-3 py-2.5 text-[13px] text-[var(--snapdoc-text-primary)] outline-none transition focus:border-[var(--snapdoc-border-hover)]"
            />
            <button
              type="button"
              onClick={() => {
                setIsVisible((current) => !current);
              }}
              className="snap-focus-ring snap-ghost-button rounded-lg border border-[var(--snapdoc-border)] px-3.5 py-2.5 text-[13px] font-medium text-[var(--snapdoc-text-secondary)]"
            >
              {isVisible ? 'Hide' : 'Show'}
            </button>
          </div>
        </label>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => {
              void handleSave();
            }}
            disabled={isSaving}
            className="snap-focus-ring snap-primary-button rounded-lg bg-[var(--snapdoc-accent)] px-4 py-2.5 text-[13px] font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isSaving ? 'Validating...' : 'Validate & Save'}
          </button>

          <button
            type="button"
            onClick={() => {
              void handleClear();
            }}
            className="snap-focus-ring snap-ghost-button rounded-lg border border-[var(--snapdoc-border)] px-3.5 py-2.5 text-[13px] font-medium text-[var(--snapdoc-text-secondary)]"
          >
            Clear Key
          </button>
        </div>

        {successMessage ? (
          <div className="rounded-[12px] bg-emerald-50 px-4 py-3 text-[13px] text-emerald-700">
            {successMessage}
          </div>
        ) : null}

        {errorMessage ? (
          <div className="rounded-[12px] bg-red-50 px-4 py-3 text-[13px] text-red-700">
            {errorMessage}
          </div>
        ) : null}
      </div>
    </section>
  );
}
