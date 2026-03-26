import type { CapturedStep } from '../../types/step';

export function getExportFullScreenshot(step: CapturedStep): string | null {
  return step.screenshotDataUrl;
}
