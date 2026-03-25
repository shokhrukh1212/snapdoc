# Phase 14: Full-Page Editor Shell

## Context

This phase introduces a dedicated full-page editor shell for Snapdoc's post-capture review surface. The side panel editor remains unchanged. The new shell replaces the full-page editor's rich step cards with placeholder rows while preserving the live title, export, diff, and caption-regeneration flows.

## Implementation Steps

### Step 1: Add a shared full-page editor shell component

- Create `SnapdocEditor` as a typed React component that accepts a required `guide` prop with `{ title, steps, capturedAt }`
- Add optional props for title save, export action, diff action, caption regeneration, add-step state, reorder state, and view mode
- Implement the sticky top bar, sticky toolbar strip, and centered placeholder step list with CSS variable tokens

### Step 2: Add a full-page editor container

- Create a full-page editor container under the editor entrypoint
- Reuse the existing storage, rename, navigation, toast, and caption-generation flows from the current editor page
- Map `SnapdocProject` into the new shell's `guide` prop and keep `ExportMenu` live through a custom trigger style

### Step 3: Keep side panel behavior unchanged

- Update `src/entrypoints/editor/App.tsx` to render the new full-page editor container instead of the side-panel `EditorPage`
- Continue using the existing diff-results route and navigation context

### Step 4: Update export trigger flexibility

- Extend `ExportMenu` so the full-page shell can render a blue primary `Export` button without changing current side panel behavior

## Execution Order

1. Add the `SnapdocEditor` component and supporting types/helpers
2. Add the full-page editor container and map project state into the shell
3. Extend `ExportMenu` trigger props for the full-page shell
4. Update the editor entrypoint to use the new container
5. Build and verify the full-page editor flow

## Verification Criteria

- `npm run build` succeeds
- Opening `editor.html?projectId=...` shows the new shell instead of the old card-based editor
- Guide title edits persist on blur and reload
- `Check for Changes` still navigates into the diff flow
- `Export` still opens the live export flow
- `Regenerate Captions` still triggers confirmation and live progress/error updates
- Compact mode uses `88px` placeholder rows and expanded mode uses taller rows
- Sticky chrome stays fixed without overlapping content at narrow and wide widths
- Side panel editor still renders its existing UI unchanged
