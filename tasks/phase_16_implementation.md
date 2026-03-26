# Phase 16: StepCard Expanded State

## Context

This phase adds an expanded state to the live editor `StepCard` in the side-panel/editor review flow. The compact row remains the header, while the expanded body reveals the full screenshot detail, richer editable fields, and inline re-capture controls. To support this properly, new captures and re-captures must retain the full screenshot and viewport metadata.

## Implementation Steps

### Step 1: Extend persisted step data

- Update `CapturedStep` to store expanded-editor fields: `userEditedStepType`, `userEditedTargetElement`, `userNotes`, and `captureViewport`
- Expand the stored `stepType` union to include `scroll` and `select`
- Keep both `screenshotDataUrl` and `croppedScreenshotDataUrl` for new captures and re-captures

### Step 2: Update capture and recapture persistence

- Persist viewport dimensions from the content script when a step is created
- Preserve full screenshots in the background flow instead of discarding them after cropping
- Ensure re-captured steps also save both screenshot variants and viewport metadata

### Step 3: Refactor StepList ownership

- Move expanded/collapsed state into `StepList`
- Allow only one expanded card at a time
- Add recapture state inside `StepList` and embed the existing `RecaptureFlow` beneath the expanded card
- Extend `StepList` props with project ID, step update callback, and project refresh callback

### Step 4: Add expanded StepCard UI

- Keep the compact row as the header and add a smooth measured-height expanded body
- Add the full screenshot column, disabled annotation/screenshot actions, and the editable field column
- Reuse the existing lightbox for full screenshot preview
- Keep compact-row drag/delete/preview behavior intact when collapsed

### Step 5: Wire editor persistence

- Replace caption-only updates in the editor container with a step patch path that persists instruction, action, target element, and notes
- Refresh the loaded project after recapture completes

## Verification Criteria

- `npm run build` succeeds
- Only one step expands at a time and Escape collapses it
- Expanded fields persist after blur and reload
- Legacy steps without full screenshots show the fallback note and still expand cleanly
- New captures and recaptures retain both full and cropped screenshots
- Re-capture from the expanded card works and refreshes the step afterward
