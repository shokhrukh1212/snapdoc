export const captureOnboardingDismissedItem = storage.defineItem<boolean>(
  'local:captureOnboardingDismissed',
  { fallback: false },
);

export const lastExportFormatItem = storage.defineItem<'markdown' | 'notion'>(
  'local:lastExportFormat',
  { fallback: 'markdown' },
);
