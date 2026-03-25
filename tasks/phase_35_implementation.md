# Phase 35 Implementation

## Summary
- Polish the diff review header layout so the review counter and progress bar feel intentional and complete.
- Keep all existing diff logic and button behavior unchanged.

## Implementation Order
1. Update the shared `DiffReviewView` header layout for the populated diff state.
2. Keep the zero-change state intact aside from any minimal spacing alignment needed by the shared wrapper.
3. Run `npm run build`.

## File Notes
- `src/entrypoints/sidepanel/components/DiffReviewView.tsx`
  - Restructure the changed-state header into three rows:
    - title + badge + actions
    - muted review counter
    - full-width progress bar
  - Use a full-width gray track, 4px height, rounded ends, and a 300ms ease width transition.
  - Preserve the current badge styling and button behavior.

## Verification
- The changed-state header shows:
  - row 1: title/badge left, actions right
  - row 2: muted review counter
  - row 3: full-width progress bar
- The progress bar spans the header width and animates smoothly as review progress changes.
- Zero-change state still renders correctly.
- `npm run build` passes.
