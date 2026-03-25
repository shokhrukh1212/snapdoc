const DIFF_CHECK_BASELINE_PERCENT = 12;
const DIFF_CHECK_IN_PROGRESS_MAX_PERCENT = 92;
const DIFF_CHECK_MIN_VISIBLE_MS = 900;
const DIFF_CHECK_FINAL_SETTLE_MS = 320;

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

export function getDiffCheckInProgressPercent(
  checked: number,
  total: number,
): number {
  if (total <= 0) {
    return DIFF_CHECK_BASELINE_PERCENT;
  }

  const clampedRatio = Math.min(Math.max(checked / total, 0), 1);
  return (
    DIFF_CHECK_BASELINE_PERCENT +
    (DIFF_CHECK_IN_PROGRESS_MAX_PERCENT - DIFF_CHECK_BASELINE_PERCENT) * clampedRatio
  );
}

export async function settleDiffCheckProgress(
  startedAt: number,
  setProgressPercent: (value: number) => void,
): Promise<void> {
  const elapsed = Date.now() - startedAt;
  const remainingVisibleMs = Math.max(0, DIFF_CHECK_MIN_VISIBLE_MS - elapsed);

  if (remainingVisibleMs > 0) {
    await delay(remainingVisibleMs);
  }

  setProgressPercent(100);
  await delay(DIFF_CHECK_FINAL_SETTLE_MS);
}
