import type { SnapdocProject } from '../types/step';

function hasPreviewImage(value: string | null | undefined): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

export function getProjectPreviewImage(project: Pick<SnapdocProject, 'steps'>): string | null {
  let fallbackFullScreenshot: string | null = null;

  for (const step of project.steps) {
    if (hasPreviewImage(step.croppedScreenshotDataUrl)) {
      return step.croppedScreenshotDataUrl;
    }

    if (fallbackFullScreenshot === null && hasPreviewImage(step.screenshotDataUrl)) {
      fallbackFullScreenshot = step.screenshotDataUrl;
    }
  }

  return fallbackFullScreenshot;
}
