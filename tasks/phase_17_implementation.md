# Phase 17: Step List Management and Reorder

## Context

This phase upgrades the side-panel editor step list into a full step-management surface. It adds reducer-driven reorder, delete, undo, and manual step insertion while keeping the existing expanded StepCard, recapture flow, lightbox, and export behavior intact.

## Implementation Steps

### Step 1: Add reducer-driven editor state

- Move step-management state into a local reducer in the side-panel `EditorPage`
- Track steps, insertion mode, expanded step, drag/drop UI state, pending delete confirmation, animated deletion, and a bounded undo stack
- Persist committed step mutations through the existing project update flow

### Step 2: Extend step mutation support

- Support reorder undo, delete undo, and caption-edit undo
- Add blank manual-step creation at any insertion index
- Allow manual blank steps to upload a screenshot into both screenshot fields

### Step 3: Refactor StepList drag and insertion UX

- Keep `@dnd-kit` with handle-only dragging
- Add a drag overlay, drop indicator lines, controlled expansion, and insertion mode lines
- Add keyboard reorder with `Shift+ArrowUp` / `Shift+ArrowDown`

### Step 4: Extend StepCard interactions

- Add deleting-state animations, expanded delete action, upload dropzone, and controlled drop/insertion indicators
- Keep inline caption editing in compact mode and record undo only when the committed caption changes

### Step 5: Protect diff behavior for manual steps

- Treat steps with empty selectors as manual/non-diffable and skip them during diff checks instead of marking them missing

## Verification Criteria

- `npm run build` succeeds
- Drag reorder shows an overlay, drop indicator, and undo toast
- Delete confirms only for manually edited steps and supports animated undo restore
- Insertion mode inserts blank steps between any two cards or at the end
- Blank manual steps can upload screenshots and open expanded edit mode immediately
- `Cmd+Z` / `Ctrl+Z` undoes the latest supported step action outside text fields
- Manual steps with empty selectors are skipped during diff checks
