# Phase 24 Implementation

## Summary

Fix the full-page editor expansion behavior so only one step expands at a time, remove the global Compact/Expanded toolbar toggle, and keep the shared StepCard expanded content intact without the redundant expanded header copy.

## Execution Order

1. Update the full-page `SnapdocEditor` to remove global view mode state and replace it with a local `expandedStepId`.
2. Update the full-page `StepCard` wiring so row and thumbnail clicks toggle expansion while the expanded screenshot still opens the lightbox.
3. Remove the redundant expanded header copy from the shared `StepCard`.
4. Run `npm run build` and verify the full-page editor still renders diff/checking content correctly.

## Verification

- No Compact/Expanded segmented control appears in the full-page toolbar.
- All steps load compact by default.
- Only one full-page step can be expanded at once.
- Clicking the same step again or pressing Escape collapses it.
- Expanded screenshot still opens the lightbox.
- Expanded header copy is gone.
