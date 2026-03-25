# Phase 33 Implementation

## Summary
- Prevent raw Chrome error-page failures from surfacing as `Check for Changes` toast errors.
- Treat error-page loads in the diff engine as a structured diff-check failure for that URL instead of throwing Chrome's internal message into the UI.

## Implementation Order
1. Update `src/lib/diff-engine.ts` to detect hidden-tab error pages and return diff results with a user-facing failure detail instead of throwing the raw Chrome error.
2. Add a shared diff-check error message helper in `src/lib/diff-review-check.ts` so both editor surfaces show a clean toast if the diff check still fails for another reason.
3. Update the full-page and sidepanel editor pages to use the shared error-message helper in their `Check for Changes` catch blocks.
4. Run `npm run build`.

## Verification
- Clicking `Check for Changes` no longer shows `Frame with ID 0 is showing error page`.
- If a diff-check tab hits a Chrome error page, the UI either proceeds into review with structured missing-step results or shows a human-readable failure toast.
- The existing zero-change review state still renders when the live page is reachable and unchanged.
- `npm run build` passes.
