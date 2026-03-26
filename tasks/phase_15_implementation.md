# Phase 15: Compact StepCard Refactor

## Context

This phase replaces the live editor `StepCard` with a dense horizontal compact row optimized for the side-panel/editor review flow. Storage remains based on `CapturedStep`; the visual component receives an adapted view model from `StepList`.

## Implementation Steps

### Step 1: Refactor the card API

- Replace the current stacked screenshot card with a compact row component
- Define a view-model prop shape with screenshot, action type, caption, target element, URL, optional annotation bounds, and optional status
- Keep callbacks for delete, edit, expand, and keyboard reorder

### Step 2: Adapt live editor data in `StepList`

- Map `CapturedStep` into the new StepCard view model
- Move `dnd-kit` drag activation onto the drag handle only
- Keep pointer reordering and add keyboard reorder support from the handle

### Step 3: Render thumbnail overlays and inline editing

- Derive annotation overlay coordinates from the existing bounding rect plus the known crop padding
- Keep click-to-preview and inline caption editing with save-on-blur / Enter and cancel-on-Escape
- Show hostname-only source URL and requested hover/focus affordances

### Step 4: Add demo/example data

- Export a non-production example set with 5-6 realistic steps across the requested action types and statuses
- Do not mount the examples into the production UI

## Verification Criteria

- `npm run build` succeeds
- Existing editor step list renders compact horizontal rows
- Dragging starts only from the handle
- Arrow-key reorder from the handle updates the list
- Caption inline edit still persists on blur / Enter and cancels on Escape
- Thumbnail click still opens the preview/lightbox
- Delete still uses the existing editor delete flow
- Overlay box is visible on thumbnails when bounding data exists
