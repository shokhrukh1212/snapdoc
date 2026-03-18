export type ExportFormat = 'markdown' | 'notion';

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
