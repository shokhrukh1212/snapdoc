# Phase 11: Premium Recording Indicator Implementation

## Context

Snapdoc already moved its recording state into the Chrome toolbar, but the current service worker implementation only swaps the action title and icon. This phase upgrades that indicator to a premium Loom/OBS-style recording signal using a blinking badge, with optional icon swapping kept lightweight and reliable for MV3.

The implementation stays inside the existing Chrome extension architecture:
- service worker in `src/entrypoints/background.ts`
- capture state persisted in `chrome.storage.session` via `src/lib/storage.ts`
- no UI injected into webpages

## Scope

### Premium Toolbar Recording Indicator

**Goal**

Make recording feel active and polished from the toolbar alone:
- blinking red recording dot in the badge
- recording icon variant while active
- clean teardown when capture ends
- safe rehydration if the service worker reloads mid-session

**Files**

- `src/entrypoints/background.ts`

**Implementation steps**

1. Replace the static capture badge sync logic with a dedicated recording indicator controller in the service worker.
2. Add a single timer-backed blink loop that alternates badge text between `●` and empty on a ~700ms interval.
3. Set the badge background color to a red recording color while capture is active.
4. Keep the action title aligned with idle vs active capture states.
5. Swap the action icon to the red recording icon while capture is active and restore the normal icon when capture stops.
6. Prevent duplicate timers by tracking the active interval in module scope and no-oping repeated starts.
7. Rehydrate the indicator from stored capture session state when the service worker initializes, so extension reloads restore the toolbar state.
8. Clear the timer, badge, and recording icon when capture transitions back to idle or error cleanup runs.

**File contents to change**

- `background.ts`
  - add constants for badge blink interval, active badge text, badge color, and recording icon path
  - add helper(s) to:
    - determine whether the current session should show the recording indicator
    - apply toolbar visuals for active vs idle states
    - start and stop the blink loop safely
    - rehydrate the indicator on startup
  - update existing capture start/stop/error paths to call the new indicator sync entrypoint

## Execution Order

1. Create `tasks/phase_11_implementation.md`.
2. Patch `src/entrypoints/background.ts` with the recording indicator controller and badge blink loop.
3. Run `npm run build`.
4. Verify toolbar behavior manually in Chrome.

## Verification Criteria

- Start capture and confirm the toolbar badge blinks between `●` and empty roughly every 700ms.
- Confirm the badge background stays red while capture is active.
- Confirm the action icon switches to the recording icon while capture is active.
- Stop capture and confirm the timer stops, the badge disappears, and the default icon returns.
- Trigger an error path during capture startup and confirm the badge/icon do not remain stuck in recording mode.
- Reload the extension during an active capture session and confirm the service worker restores the active recording indicator from stored session state.
- Switch tabs and windows during capture and confirm the toolbar indicator remains globally consistent.
