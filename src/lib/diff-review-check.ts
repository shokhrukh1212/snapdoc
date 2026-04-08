import { checkForChanges } from './diff-engine';
import {
  getHttpOrigins,
  hasOriginPermission,
  requestOriginPermission,
} from './site-permissions';
import { getProject } from './storage';
import { synthesizeDiffReviewItems } from './diff-review';

export function getDiffReviewErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : 'Failed to check for changes';

  if (/showing error page/i.test(message)) {
    return 'Could not load one of the guide pages for diff check. Make sure it is reachable and try again.';
  }

  return message;
}

/**
 * Query the user's active tab so we can inject the diff check directly into it
 * without navigating (preserves client-side state).
 */
async function queryActiveTab(): Promise<{ id: number; url: string } | null> {
  try {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    const tab = tabs[0];
    if (typeof tab?.id === 'number' && typeof tab?.url === 'string') {
      console.debug('[Snapdoc] queryActiveTab found:', { id: tab.id, url: tab.url });
      return { id: tab.id, url: tab.url };
    }
    console.debug('[Snapdoc] queryActiveTab: no tab with id+url', { tab });
  } catch (error) {
    console.debug('[Snapdoc] queryActiveTab failed:', error);
  }
  return null;
}

export async function runDiffReviewCheck(
  projectId: string,
  options?: {
    onProgress?: (checked: number, total: number) => void;
    onPermissionPrompt?: (copy: string | null) => void;
  },
) {
  const project = await getProject(projectId);

  if (!project) {
    throw new Error('Project not found');
  }

  const origins = getHttpOrigins(project.steps.map((step) => step.url));
  const allowedOrigins = new Set<string>();

  for (const origin of origins) {
    if (await hasOriginPermission(origin)) {
      allowedOrigins.add(origin);
      continue;
    }

    const hostname = new URL(origin).hostname;
    options?.onPermissionPrompt?.(
      `To check for changes on this site, Snapdoc needs temporary access to ${hostname}.`,
    );

    const granted = await requestOriginPermission(origin);

    if (granted) {
      allowedOrigins.add(origin);
    }
  }

  options?.onPermissionPrompt?.(null);

  const activeTab = await queryActiveTab();

  const diffResult = await checkForChanges(
    project,
    options?.onProgress,
    { allowedOrigins, activeTab: activeTab ?? undefined },
  );

  return {
    project,
    diffResult,
    items: synthesizeDiffReviewItems(project, diffResult),
  };
}
