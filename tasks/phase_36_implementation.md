# Phase 36 Implementation

## Summary
- Smooth the `Check for Changes` progress experience so the loading bar visibly fills before the UI transitions.
- Keep the numeric `Checking URL X of Y` text honest while delaying the next screen until the bar reaches 100%.

## Implementation Order
1. Add a shared diff-check progress helper for in-progress and final-settle timing.
2. Wire the helper into both editor surfaces so the displayed progress is smoothed and the result UI is deferred until completion.
3. Update the checking-state progress bar styles to use the smoothed percent and a width transition.
4. Run `npm run build`.

## Files
- `src/lib/diff-check-progress.ts`
  - Add shared constants and helpers for:
    - initial in-progress baseline
    - capped in-progress fill before completion
    - minimum visible loading duration
    - final 100% settle delay before screen transition
- `src/entrypoints/sidepanel/pages/EditorPage.tsx`
  - Add displayed progress state and defer switching away from `checking-diff` until the final fill completes.
- `src/entrypoints/editor/EditorPage.tsx`
  - Mirror the same smoothing and deferred transition behavior.

## Verification
- The bar animates smoothly instead of flashing briefly at one coarse checkpoint.
- The result view appears only after the bar visibly reaches 100%.
- Error cases still exit promptly without faking success.
- `npm run build` passes.
