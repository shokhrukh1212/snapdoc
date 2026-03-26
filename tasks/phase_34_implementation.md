# Phase 34 Implementation

## Summary
- Remove the fake `New Step` placeholder from diff review synthesis so modified steps only appear once.
- Make bulk diff review actions exit the diff view immediately and wire Undo to either reopen the diff view or restore the prior editor state, depending on the action.

## Implementation Order
1. Remove mock-new-step synthesis and the related option plumbing from the diff review layer.
2. Add shared diff review commit helpers for bulk decision mapping, applied-change counting, and applying reviewed items into a persisted project snapshot.
3. Rework bulk action handlers in both editor surfaces:
   - `Reject All` closes diff review and can reopen it via toast Undo.
   - `Accept All` applies all reviewable changes, returns to editor, and Undo restores the original project/editor state.
   - `Apply Changes` applies only accepted decisions, returns to editor, and Undo restores the original project/editor state.
   - `Cancel` simply closes diff review.
4. Update removed-step copy if needed and run `npm run build`.

## Files
- `src/lib/diff-review.ts`
  - Delete `buildMockNewStep`.
  - Remove the `includeMockNewStep` option from `synthesizeDiffReviewItems`.
  - Ensure `buildDiffReviewSummary().totalSteps` excludes any future `new` items.
- `src/lib/diff-review-check.ts`
  - Remove the mock-new-step option from the diff-check API.
- `src/lib/diff-review-commit.ts`
  - Add shared helpers for bulk accept/reject decisions and applying reviewed items into a next project snapshot.
- `src/entrypoints/sidepanel/pages/EditorPage.tsx`
  - Rework bulk diff handlers and Undo wiring, preserving `skipNextPersistRef`.
- `src/entrypoints/editor/EditorPage.tsx`
  - Rework bulk diff handlers and Undo wiring to match sidepanel behavior.
- `src/entrypoints/sidepanel/components/DiffReviewView.tsx`
  - Adjust deleted-step wording to `Removed Step` if needed.

## Verification
- A guide with modified steps no longer shows duplicate `New Step` cards or inflated step counts.
- `Reject All` returns to the editor unchanged and Undo reopens the diff review snapshot.
- `Accept All` and `Apply Changes` return to the editor, show action toasts, and Undo restores the original editor state without reopening diff review.
- `Cancel` closes diff review with no toast.
- `npm run build` passes.
