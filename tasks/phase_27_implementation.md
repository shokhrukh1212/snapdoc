## Phase 27: Full-Page Editor Cleanup

### Summary

Clean up the remaining full-page editor issues by removing the redundant reorder toggle, wiring delete with toast undo, enabling screenshot upload for no-image manual steps, and fixing full-page image interactions so compact thumbnails expand while expanded screenshots open the lightbox.

### Implementation Steps

1. Update `src/entrypoints/editor/components/SnapdocEditor.tsx`
   - Remove the `Reorder` toolbar button.
   - Remove full-page reorder-mode props/state.
   - Pass full-page delete callbacks into shared step cards.
   - Keep drag-and-drop active through the handle-only sortable setup.

2. Update `src/entrypoints/sidepanel/components/StepCard.tsx`
   - Add full-page compact hover trash button.
   - Add full-page expanded `Delete Step` ghost action below notes.
   - Make full-page no-screenshot placeholders clickable and drag/drop upload-capable.
   - Preserve compact thumbnail expand behavior.
   - Ensure expanded screenshot opens the lightbox with an explicit hover affordance.

3. Update `src/entrypoints/editor/EditorPage.tsx`
   - Add full-page delete handler with immediate removal.
   - Reindex steps after delete.
   - Persist delete and undo restore through `updateProject`.
   - Show `toast.action("Step N deleted", { undo })`.

### Execution Order

1. Create this task file.
2. Patch `SnapdocEditor.tsx`.
3. Patch `StepCard.tsx`.
4. Patch `EditorPage.tsx`.
5. Run `npm run build`.

### Verification Criteria

- Full-page toolbar no longer shows `Reorder`.
- Drag handles still appear on hover and reordering still works.
- Compact full-page cards show a hover-only trash icon.
- Expanded full-page cards show `Delete Step` below `Notes`.
- Deleting a step updates the list, top-bar count, and supports toast undo.
- Clicking a compact `No screenshot` placeholder opens file picker and supports drag/drop.
- Expanded no-screenshot area supports drag/drop upload and replaces the placeholder after upload.
- Compact thumbnail expands the step.
- Expanded screenshot opens the lightbox and does not collapse the card.
