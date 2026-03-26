## Phase 29: Replace Mock PDF Export With Real Download

### Summary

Replace the current mock PDF export path with a real client-side PDF exporter. Exporting to PDF should generate a browser-downloadable `.pdf` file from the guide data already stored in the extension and only show success once Chrome reports the download completed.

### Implementation Steps

1. Update dependency and manifest configuration
   - Add `jspdf` to project dependencies.
   - Add `"downloads"` to the extension permissions in `wxt.config.ts`.

2. Add `src/lib/export/pdf-exporter.ts`
   - Define `PdfExportOptions` with `includeFullSizeScreenshots` and `pageSize`.
   - Generate a PDF with guide metadata, step captions, source URLs, and screenshots.
   - Use screenshot priority: `croppedScreenshotDataUrl`, then `screenshotDataUrl`.
   - Handle pagination, image scaling, and text-only steps.
   - Trigger download through `chrome.downloads.download()` and resolve only after the download reaches `complete`.
   - Revoke object URLs and remove listeners on success, interruption, or timeout.

3. Update `src/entrypoints/sidepanel/components/ExportMenu.tsx`
   - Remove the mock PDF success result and placeholder URL flow.
   - Route the PDF branch to `downloadPdf(project, options)`.
   - Keep Markdown and Notion behavior unchanged.
   - Preserve the existing PDF options and use them as exporter input.

4. Keep `src/entrypoints/sidepanel/components/ExportDialog.tsx` aligned
   - Keep PDF interactive.
   - Preserve existing page size and full-size screenshot controls.
   - Ensure success UI does not show a fake open-link CTA for PDF.

### Execution Order

1. Create this task file.
2. Add `jspdf`.
3. Patch `wxt.config.ts`.
4. Add `pdf-exporter.ts`.
5. Patch `ExportMenu.tsx`.
6. Run `npm run build`.

### Verification Criteria

- Exporting to PDF downloads a real `.pdf` file.
- Success toast and `Done!` only appear after the download completes.
- The success panel shows no fake `View PDF` link.
- The PDF contains guide title, metadata, captions, URLs, and screenshots when present.
- `A4` and `Letter` both work.
- The screenshot size toggle affects image render width.
- Large guides paginate without overlapping content.
- Markdown and Notion exports still work.
- Confluence, Google Docs, and PowerPoint remain coming soon.
