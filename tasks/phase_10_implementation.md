# Phase 10: Audit Fixes Implementation

## Context

Phase 10 is a targeted repair pass for the three unresolved issues documented in `tasks/phase_10_audit_implementation.md`.

This phase keeps the current Chrome MV3 architecture intact:
- service worker in `src/entrypoints/background.ts`
- side panel React app in `src/entrypoints/sidepanel/*`
- full-page editor React app in `src/entrypoints/editor/*`
- storage-backed synchronization via WXT storage helpers and `chrome.storage`

This is not a redesign. The goal is to ship production-safe fixes for:
- B1: capture badge visibility during active recording
- B2: stale export status in the side panel project library
- B3: incorrect `Preparing 0 captured steps` finalization UI
- B4: capture panel flash caused by per-click processing state
- B5: onboarding explanation card hydration flash

## Scope

### B1: REC Badge And Recording Icon Sync

**Goal**

Make the capture indicator visible across tabs for the full duration of an active capture.

**Files**

- `src/entrypoints/background.ts`

**Implementation steps**

1. Simplify `syncCaptureBadge()` so it uses the global action badge state instead of iterating all tabs.
2. Remove per-tab badge and title overrides that clear the badge on non-capture tabs.
3. Add `chrome.action.setIcon()` calls so the toolbar icon swaps to the recording variant while capture is active and returns to the default icon when capture stops.
4. Keep the existing action title updates aligned with the active/idle capture states.
5. Explicitly overwrite any stale per-tab action state on all open tabs so older empty badge overrides cannot suppress `REC`.

**File contents to change**

- `syncCaptureBadge()` should:
  - compute `isActive` from session status
  - set the global badge background color
  - set the global badge text to `REC` or empty
  - set the global action title
  - set the global action icon to `icon-rec-*` when active and `icon-*` when idle
  - apply the same badge/title/icon state to all currently open tabs to clear stale per-tab overrides

### B2: Live Export Status Refresh In The Side Panel

**Goal**

Ensure the project library reflects `exported` status changes as soon as the editor writes them to storage.

**Files**

- `src/entrypoints/sidepanel/hooks/useProjects.ts`

**Implementation steps**

1. Keep the existing `projectIndexItem.watch()` listener for add/remove events.
2. Replace the fragile storage change key check with a helper that accepts both prefixed and unprefixed project keys.
3. Refresh projects when either `projectIndex` or any `project:<id>` item changes in local storage.
4. Keep the hook API unchanged so the editor and side panel continue using the same hook.

**File contents to change**

- Add a local helper that treats all of the following as relevant:
  - `local:projectIndex`
  - `projectIndex`
  - `local:project:<id>`
  - `project:<id>`
- Use that helper inside the `browser.storage.onChanged` listener.

### B3: Stable Finalization Step Count And Processing UI

**Goal**

Preserve the captured step count across the stop-capture transition so the UI never reports `0 captured steps` after a successful capture.

**Files**

- `src/entrypoints/sidepanel/hooks/useCaptureState.ts`
- `src/entrypoints/sidepanel/pages/CapturePage.tsx`
- `src/entrypoints/sidepanel/components/CaptureControls.tsx`

**Implementation steps**

1. Add a finalization step-count snapshot in `useCaptureState`.
2. Capture the current session step count before sending `STOP_CAPTURE`.
3. Clear the snapshot when a new capture starts, when capture fully settles back to idle without a project, or when caption generation finishes/errors.
4. Use the snapshot in `CapturePage` when the live capture session has already been cleared.
5. Update `CaptureControls` copy so processing with zero steps falls back to a generic finalization message instead of rendering `Preparing 0 captured steps`.
6. Keep the rest of the capture flow unchanged.

**File contents to change**

- `useCaptureState.ts`
  - add `finalizedStepCount` state
  - snapshot `session.steps.length` in `stopCapture()`
  - reset the snapshot alongside finalization state cleanup paths
- `CapturePage.tsx`
  - read `finalizedStepCount` from the hook
  - compute the displayed step count from the live session or the snapshot
  - keep the processing card visible while finalization is active
- `CaptureControls.tsx`
  - show `Preparing N captured steps` only when `N > 0`
  - otherwise show `Finalizing your guide`

### B4: Remove Per-Click Processing Flash From The Capture Panel

**Goal**

Keep the side panel on the normal live-capture UI while individual clicks are being processed. Only show the finalization/loading UI after the user stops capture.

**Files**

- `src/entrypoints/sidepanel/pages/CapturePage.tsx`
- `src/entrypoints/sidepanel/components/CaptureControls.tsx`

**Implementation steps**

1. Stop treating `session.status === 'processing'` as a finalization/loading state during live capture.
2. Continue treating both `capturing` and in-flight per-step `processing` as an active capture session for the main card.
3. Restrict the "Saving your guide" UI to explicit finalization signals:
   - local `isFinalizingCapture`
   - caption generation lifecycle
4. Keep the existing post-stop processing UI, because that state is useful while the editor and captions are being prepared.

**File contents to change**

- `CapturePage.tsx`
  - compute a stable live-capture state that includes per-step `processing`
  - remove raw `session.status === 'processing'` from the secondary processing card trigger
- `CaptureControls.tsx`
  - derive `isCapturing` from the stable live-capture state, not only raw `capturing`
  - derive `isProcessing` from finalization-only signals
  - keep the Stop button and live step summary visible during per-click processing

### B5: Remove Onboarding Explanation Card Flash

**Goal**

Prevent the capture onboarding/explanation card from rendering with the fallback value and then disappearing a split second later when the stored dismissal preference hydrates.

**Files**

- `src/entrypoints/sidepanel/hooks/useChromeStorage.ts`
- `src/entrypoints/sidepanel/pages/CapturePage.tsx`

**Implementation steps**

1. Add a lightweight in-memory cache to `useChromeStorage` so remounts reuse the last known value instead of always starting from the fallback.
2. Expose a hydration flag from `useChromeStorage` so screens can avoid rendering preference-sensitive UI before storage is ready.
3. Use the hydration flag in `CapturePage` to defer the onboarding section until the preference has loaded.
4. Keep the existing dismiss flow unchanged.

**File contents to change**

- `useChromeStorage.ts`
  - cache values by storage item instance
  - return `[value, setValue, isHydrated]`
- `CapturePage.tsx`
  - read the hydration flag for `captureOnboardingDismissedItem`
  - only render the onboarding/reminder card after hydration

## Execution Order

1. Update `tasks/phase_10_implementation.md`.
2. Patch `src/entrypoints/background.ts` for badge/icon synchronization.
3. Patch `src/entrypoints/sidepanel/hooks/useProjects.ts` for reliable storage refresh.
4. Patch `src/entrypoints/sidepanel/hooks/useCaptureState.ts` for finalization snapshots.
5. Patch `src/entrypoints/sidepanel/pages/CapturePage.tsx` and `src/entrypoints/sidepanel/components/CaptureControls.tsx` to render the stable processing state.
6. Patch `src/entrypoints/sidepanel/pages/CapturePage.tsx` and `src/entrypoints/sidepanel/components/CaptureControls.tsx` to keep per-click processing inside the normal capture UI.
7. Patch `src/entrypoints/sidepanel/hooks/useChromeStorage.ts` and `src/entrypoints/sidepanel/pages/CapturePage.tsx` to remove the onboarding hydration flash.
8. Run `npm run build` and fix any regressions before stopping.

## Verification Criteria

### B1

- Start capture on one tab and switch to a different tab.
- The Snapdoc action still shows the `REC` badge.
- Stop capture and confirm the badge clears and the default icon returns.

### B2

- Export a project from the editor.
- With the side panel already open, confirm the project status updates from `Draft` to `Exported` without reopening the extension.
- Reopen the library and confirm the status remains correct.

### B3

- Capture multiple steps and stop capture.
- Confirm the side panel shows the captured count during finalization instead of `0`.
- Confirm the editor still opens automatically.
- Confirm the processing state clears after caption generation completes or errors.

### B4

- Start capture and click multiple elements.
- Confirm the side panel stays on the normal live capture UI while the step count updates.
- Confirm there is no brief "Saving your guide" or "Preparing editor..." flash on each click.
- Stop capture and confirm the finalization UI still appears after capture ends.

### B5

- Click `Don't show again` on the onboarding card.
- Navigate away and return to the capture page.
- Confirm the onboarding card does not appear for a frame and then disappear.
- Confirm surrounding cards no longer jump because of the brief wrong render.

### Regression checks

- Start/stop capture still works.
- Re-capture flow still clears the active session.
- Export actions still succeed.
- The project library still loads and sorts projects normally.
