export type ExportFormat =
  | 'notion'
  | 'confluence'
  | 'google-docs'
  | 'markdown'
  | 'pdf'
  | 'powerpoint';

export type ExportFormatAvailability = 'available' | 'coming-soon';

export const COMING_SOON_EXPORT_FORMATS = [
  'confluence',
  'google-docs',
  'powerpoint',
] as const satisfies readonly ExportFormat[];

export function isComingSoonExportFormat(format: ExportFormat): boolean {
  return (COMING_SOON_EXPORT_FORMATS as readonly ExportFormat[]).includes(format);
}

export function getExportFormatAvailability(
  format: ExportFormat,
): ExportFormatAvailability {
  return isComingSoonExportFormat(format) ? 'coming-soon' : 'available';
}

export type ExportStatus = 'idle' | 'exporting' | 'success' | 'error';

export interface ExportResult {
  success: boolean;
  message: string;
  url?: string;
  fileName?: string;
}

export interface NotionAuthState {
  accessToken: string;
  workspaceName: string;
  workspaceId: string;
  botId: string;
}

export interface NotionPageOption {
  id: string;
  title: string;
}
