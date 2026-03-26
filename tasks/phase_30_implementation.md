## Phase 30: Use Full Screenshots in PDF and Markdown Exports

### Summary

Fix export screenshot source selection so PDF and Markdown use the full viewport screenshot (`screenshotDataUrl`) instead of the cropped thumbnail (`croppedScreenshotDataUrl`). PDF sizing controls should only affect render width, not image source selection.

### Implementation Steps

1. Add a shared export screenshot helper
   - Create a helper in `src/lib/export/` that returns only `step.screenshotDataUrl`.
   - Do not fall back to `croppedScreenshotDataUrl`.
   - Return `null` when the full screenshot is missing.

2. Update `src/lib/export/pdf-exporter.ts`
   - Replace cropped-first image selection with the shared full-screenshot helper.
   - Keep image rendering optional per step.
   - Make `includeFullSizeScreenshots` affect width only.
   - Preserve pagination and scaling logic.

3. Update `src/lib/export/markdown-exporter.ts`
   - Replace cropped-first image selection with the shared full-screenshot helper.
   - Only write images into the zip when a full screenshot exists.
   - Skip image references for steps without a full screenshot.

### Execution Order

1. Create this task file.
2. Add the shared export screenshot helper.
3. Patch `pdf-exporter.ts`.
4. Patch `markdown-exporter.ts`.
5. Run `npm run build`.

### Verification Criteria

- PDF exports use the same full screenshot shown in expanded editor view.
- PDF screenshot sizing toggle changes width only.
- Markdown zip exports contain full screenshots, not cropped thumbnails.
- Steps without `screenshotDataUrl` export without image blocks/files.
- Compact editor cards still use cropped thumbnails.
- Expanded editor screenshots remain unchanged.
