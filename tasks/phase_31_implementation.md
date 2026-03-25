## Phase 31: Zero-Change Diff Review State and Markdown Full-Screenshot Verification

### Summary

Fix the shared diff-review UI so a clean diff result renders a dedicated success state instead of the normal review workflow. Markdown export already appears to use full screenshots in the current branch, so this phase treats Markdown as verification-only unless a regression is found.

### Implementation Steps

1. Update `src/entrypoints/sidepanel/components/DiffReviewView.tsx`
   - Branch on `summary.changedCount === 0`.
   - Show a success header such as `No Changes Detected`.
   - Show copy referencing all steps matching the live page.
   - Hide review counters, progress bar, and bulk Accept/Reject controls.
   - Show a single close action wired to `onCancel`.
   - Keep the unchanged step list visible as a read-only list with a subtle `✓ No change` indicator.

2. Verify Markdown export behavior
   - Confirm `src/lib/export/markdown-exporter.ts` uses `getExportFullScreenshot(step)`.
   - Confirm `src/lib/export/screenshot-source.ts` returns only `step.screenshotDataUrl`.
   - Make no Markdown code changes unless verification uncovers a cropped-thumbnail path.

### Execution Order

1. Create this task file.
2. Patch `DiffReviewView.tsx`.
3. Verify Markdown screenshot helper usage.
4. Run `npm run build`.

### Verification Criteria

- Zero-change diff review shows `No Changes Detected` copy.
- No bulk review buttons, counter, or progress bar appear when `changedCount === 0`.
- A single close/back action is shown.
- Unchanged steps render as a read-only list with `✓ No change`.
- Changed-review flows still show the existing action-heavy UI.
- Markdown export remains on the full-screenshot path.
