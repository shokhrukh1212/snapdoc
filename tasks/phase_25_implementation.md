# Phase 25 Implementation

## Summary

Enable full-page drag-to-reorder using the existing `@dnd-kit` stack, keep drag available from the grip handle at all times, make the toolbar `Reorder` button a visual mode toggle, and wire `+ Add Step` to append a blank manual step that auto-expands for editing.

## Execution Order

1. Update the shared `StepCard` so the full-page variant can show a drag handle and reorder-mode styling without affecting the side-panel path.
2. Add full-page DnD state and sortable rendering to `SnapdocEditor`, including drag overlay and drop indicators.
3. Add reorder persistence and blank-step append logic to the full-page `EditorPage`.
4. Verify with `npm run build`.

## Verification

- Full-page drag works from the left grip handle even with reorder mode off.
- Reorder mode makes drag affordances more explicit without being required.
- Dragging collapses any expanded card and persists the new order.
- `+ Add Step` appends a blank step, persists it, and auto-expands it with focus in the instruction field.
