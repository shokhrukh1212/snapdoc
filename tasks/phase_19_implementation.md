# Phase 19: Export Dialog

## Context

This phase replaces the current export menu internals with a shared export dialog used by both editor surfaces. The dialog should feel like the final satisfying step in the Snapdoc workflow while preserving real Markdown and Notion exports and mocking the remaining formats.

## Implementation Steps

### Step 1: Update export types and preferences

- Expand the shared export format union to include all six dialog formats
- Update last-export preference storage to match the new format union

### Step 2: Build a dedicated export dialog

- Create a focused export modal with animated entrance/exit, format-grid selection, contextual options, footer actions, and success state
- Add keyboard navigation, focus trap, close behavior, and accessible format-card selection

### Step 3: Preserve real exporters and mock unsupported formats

- Keep the existing Notion and Markdown exporters behind the new dialog
- Add Markdown support for plain `.md` export without image files
- Mock Confluence, Google Docs, PDF, and PowerPoint with a 1.5s delay and success transition

### Step 4: Refactor ExportMenu to use the dialog

- Keep `ExportMenu` as the public integration surface
- Reuse existing controlled-open support so the side-panel keyboard shortcut path and full-page editor button both open the same dialog

## Verification Criteria

- `npm run build` succeeds
- The new dialog opens from both existing export entry points
- Real Notion and Markdown exports still work
- Mocked formats show loading and success states
- Keyboard navigation works across the format grid and dialog controls
- Success state auto-closes after 4 seconds unless the user interacts
