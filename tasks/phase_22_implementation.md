# Phase 22 Implementation Plan

## Summary

Replace the route-based diff screen with a shared in-place diff review mode inside both editor surfaces. The review flow synthesizes rich before/after items from the existing diff engine, supports staged accept/reject decisions, and applies the final changes back into the project in a single persistence step.

## Execution Order

1. Add review-layer diff types and synthesis helpers.
2. Build the shared `DiffReviewView` component and caption word-diff rendering.
3. Add diff review reducer/state helpers in both editor containers.
4. Replace `Check for Changes` navigation with in-place check + review mode.
5. Make `diff-results` route render the editor in initial diff-review mode for compatibility.
6. Verify keyboard review flow, apply/cancel behavior, and build output.

## Checklist

- Review-layer diff types exist separately from engine result types.
- Current diff results synthesize `changed`, `deleted`, and optional mock `new` review items.
- Full-page editor and side-panel editor both support `steps` / `checking-diff` / `diff-review`.
- Diff review header supports `Accept All`, `Reject All`, `Cancel`, and `Apply Changes`.
- Per-item review actions are staged and undoable.
- Applying changes reindexes and persists steps once.
- Old `diff-results` route renders the new diff-review experience rather than the old page.

## Verification

- `npm run build`
- Manual check: check-for-changes crossfades into review mode in both editors
- Manual check: accept/reject/include/remove decisions update progress and can be undone
- Manual check: `Apply Changes` returns to normal editor and persists the synthesized result
- Manual check: arrow navigation skips unchanged rows, `A`/`R` review items, `Enter` applies when ready
