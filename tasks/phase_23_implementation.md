# Phase 23 Implementation

## Summary

Replace the full-page editor placeholder rows with real `StepCard` components backed by live `CapturedStep` data, while keeping the existing shell, diff mode, and toolbar behavior intact.

## Execution Order

1. Export the `CapturedStep -> StepCardStep` adapter from the shared `StepCard` module and make full-page-safe StepCard controls optional.
2. Update side-panel `StepList` to consume the shared adapter export so there is only one mapping path.
3. Replace the placeholder rows in the full-page `SnapdocEditor` with real `StepCard` rendering and add lightbox support.
4. Add step patch persistence to the full-page `EditorPage` so inline and expanded edits save to the project.
5. Verify with `npm run build`.

## Verification

- The full-page editor no longer shows `Compact preview row` or `Expanded preview row`.
- Compact mode renders real thumbnails or a `No screenshot` placeholder.
- Expanded mode renders full screenshot detail and editable fields for each step.
- Full-page step edits persist after blur/reload.
- The side-panel step list still builds and behaves normally.
