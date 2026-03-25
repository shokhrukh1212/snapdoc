import type { ExportFormat } from './export/types';

export const captureOnboardingDismissedItem = storage.defineItem<boolean>(
  'local:captureOnboardingDismissed',
  { fallback: false },
);

export const lastExportFormatItem = storage.defineItem<ExportFormat>(
  'local:lastExportFormat',
  { fallback: 'markdown' },
);
