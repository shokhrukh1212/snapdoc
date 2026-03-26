# Phase 26 Implementation

## Summary

Fix the full-page drag-and-drop reorder bug by simplifying the `@dnd-kit` drop target calculation to the canonical `arrayMove(oldIndex, newIndex)` pattern and removing the custom off-by-one adjustment in the full-page editor.

## Execution Order

1. Update the full-page `SnapdocEditor` drag-end handler to compute `newIndex` directly from `over.id`.
2. Keep `dropIndicatorIndex` for visuals only, without using it to determine the final array order.
3. Verify the full-page sortable IDs still match `SortableContext.items`.
4. Run `npm run build`.

## Verification

- Dragging step 1 onto step 3 lands exactly at step 3’s position.
- Dragging step 3 upward onto step 2 no longer snaps back.
- Full-page reorder still persists and reindexes.
- Side-panel reorder behavior is unchanged.
