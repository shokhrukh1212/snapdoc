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

  const diffResult = await checkForChanges(
    project,
    options?.onProgress,
    { allowedOrigins },
  );

  return {
    project,
    diffResult,
    items: synthesizeDiffReviewItems(project, diffResult),
  };
}
