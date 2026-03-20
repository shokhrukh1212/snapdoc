# Phase 10: QA Repair Pass

## Context

Phase 10 is a controlled repair pass driven by:
- `snapdoc_audit.md`
- `snapdoc_steps_test.md`
- `snapdoc_steps_test_formatted.md`

This phase is not a redesign. The goal is to repair confirmed launch-readiness defects in the Chrome MV3 extension while preserving the existing architecture:
- side panel as launcher
- full-page editor as the main product surface
- Markdown and Notion as the only export targets in scope

Implementation proceeds one issue at a time. After each fix, stop for manual QA before continuing.

## Fix 1: Capture-session lifecycle reset

### Goal

Remove stale capture state that leaks across sessions and pages:
- `New Capture` should always open a fresh capture state
- `Captured N steps` should not persist after stopping capture
- recent captured actions should not appear on unrelated pages after capture ends
- the post-stop capture surface should look like a fresh launcher, not a partially active session

### Files

- `src/entrypoints/background.ts`
- `src/entrypoints/sidepanel/pages/CapturePage.tsx`
- `src/entrypoints/sidepanel/components/CaptureControls.tsx`

### Implementation steps

1. Update capture stop handling in the background worker.
   - Persist the finished project if steps exist.
   - Fully clear the active capture session after stop instead of leaving an idle session with old steps attached.
   - Keep badge clearing and editor opening behavior unchanged.

2. Gate side-panel capture UI by active session state.
   - Treat only `capturing` and `processing` as live capture states.
   - When not actively capturing, do not render stale recent actions.
   - When not actively capturing, render the status card as a ready state starting from zero.

3. Keep the change limited to capture-session lifecycle only.
   - Do not change export, navigation, unsupported-page handling, or deletion flows in this fix.

### Execution order

1. Patch `background.ts` to clear the stored capture session on stop.
2. Patch `CapturePage.tsx` to compute live actions only for active sessions.
3. Patch `CaptureControls.tsx` to present a fresh idle state when no capture is active.
4. Run a build verification to catch MV3/TypeScript regressions.

### Verification criteria

- After stopping a capture, reopening the capture page shows a fresh ready state.
- `Captured 3 steps` does not persist after stop.
- Opening `New Capture` from the editor does not show prior session progress.
- Navigating to unrelated pages does not show stale recent actions or stale step counts.
- Existing capture flow still starts, counts steps, and opens the editor after stop.

## Deferred Bugs

### REC indicator not visible during active capture

- Expected: the Chrome toolbar action should show a clear recording indicator during active capture, matching the Phase 9 audit and manual QA expectation.
- Actual: the toolbar icon is present, but the `REC` badge is still not visibly rendered during capture on the tester's Chrome setup.
- Investigation completed so far:
  - explicit badge text sync was added in `src/entrypoints/background.ts`
  - per-tab badge sync was added for the active capture tab
  - manifest/action icons were added via `wxt.config.ts` and `public/icons/*`
  - an alternate recording-state icon variant was also added
- Current state: unresolved; likely requires Chrome-toolbar-specific investigation rather than more generic badge API changes.

### Exported status does not refresh live in the side panel

- Expected: after a successful Markdown export, the guide badge should switch from `Draft` to `Exported` immediately.
- Actual: the guide remains `Draft` until the extension UI is closed and reopened, at which point the badge shows `Exported`.
- Likely cause: the library is not consistently refreshing from `local:project:<id>` updates after export, even though the exported status is eventually persisted.
- Current state: deferred by request; keep this in the unresolved list and revisit after the remaining scheduled fixes.

### Capture panel flashes and shows transient finalization UI

- Expected: the capture panel should transition smoothly during capture interactions and stop-processing, without visual flashing or brief contradictory states.
- Actual:
  - the side-panel UI visibly flashes when the user clicks or performs actions during capture
  - after capture is stopped, the panel can briefly show a transient `Saving your guide` / `Preparing editor...` state and then remove it
  - in the reported test, the panel showed `Preparing 0 captured steps` while the editor was already open, which reads as stale or incorrect state
- Why this matters:
  - the flashing makes the product feel unstable
  - the transient processing card is easy to miss and does not build user trust
  - the `0 captured steps` message during guide finalization is misleading when the user has clearly captured multiple steps
- Likely cause:
  - state transitions between background session storage, local side-panel finalization state, and caption-progress events are not synchronized tightly enough
  - the side panel is re-rendering on intermediate state changes that should either be hidden or collapsed into one stable processing state
- Current state: deferred by request; revisit as a dedicated UX/state-coordination bug rather than continuing piecemeal copy changes.
