## Phase 28: Disable Coming-Soon Export Actions

### Summary

Fix the shared export dialog so Confluence, Google Docs, and PowerPoint remain selectable but cannot execute an export. The footer action must be disabled for those formats, never enter loading or success UI, and never trigger export success toasts or project-exported state updates. Markdown, Notion, and PDF continue to use their current behavior.

### Implementation Steps

1. Update `src/entrypoints/sidepanel/components/ExportDialog.tsx`
   - Replace the current mock/real metadata with explicit capability metadata.
   - Add a shared coming-soon check derived from the selected format.
   - Disable the primary footer button for coming-soon formats.
   - Change the disabled button label to `Coming Soon`.
   - Guard the footer click path so `onExport` is never invoked for coming-soon formats.
   - Keep the format cards selectable and preserve the current coming-soon message block.

2. Update `src/entrypoints/sidepanel/components/ExportMenu.tsx`
   - Remove the mock export path for Confluence, Google Docs, and PowerPoint.
   - Add an early capability guard before any exporting state or success callbacks are set.
   - Preserve existing Markdown and Notion export behavior.
   - Leave the current PDF branch untouched.

### Execution Order

1. Create this task file.
2. Patch `ExportDialog.tsx`.
3. Patch `ExportMenu.tsx`.
4. Run `npm run build`.

### Verification Criteria

- Selecting Confluence disables the footer action and shows `Coming Soon`.
- Selecting Google Docs disables the footer action and shows `Coming Soon`.
- Selecting PowerPoint disables the footer action and shows `Coming Soon`.
- Clicking the disabled footer action does nothing: no spinner, no toast, no `Done!`, no success panel.
- Markdown export still works.
- Notion export still respects the parent-page requirement and works when configured.
- PDF behavior is unchanged.
- Closing and reopening the dialog clears prior success state and still allows a later real export.
