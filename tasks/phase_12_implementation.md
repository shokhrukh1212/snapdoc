# Phase 12: Toolbar-Only Recording Indicator Cleanup

## Context

The current capture indicator behavior is split across two places:
- the service worker sets the Chrome action badge/icon
- the content script still injects recording UI into the webpage DOM

That architecture is wrong for the required UX. Recording state must be owned by the background/service worker, and the webpage must remain untouched.

## Scope

### Toolbar-Only Recording Indicator

**Goal**

When capture is active:
- the Snapdoc Chrome action shows a red recording badge on the action icon
- no DOM UI is injected into the page

When capture is inactive:
- the badge is completely cleared
- the default icon/title are restored

**Files**

- `src/entrypoints/background.ts`
- `src/lib/content-runtime.ts`
- `src/lib/annotation.ts`

## Implementation Steps

1. Remove the content-script REC pill and capture notice from `content-runtime.ts`.
2. Remove content-script annotation/overlay behavior so content scripts no longer mutate page DOM or styles during capture.
3. Keep the background/content message protocol intact by acknowledging `INJECT_ANNOTATION` and `REMOVE_ANNOTATION` without rendering UI.
4. Replace the timer-based badge controller in `background.ts` with a single global recording state owned by the service worker.
5. Persist `isRecording` in `chrome.storage.local` so service worker restarts can restore the toolbar badge.
6. Add explicit debug logs when the badge is set and cleared.
7. Rehydrate badge state on service worker startup and reapply the action state from storage.
8. Keep the global action badge free of any `tabId` usage so it targets the Chrome action icon, not a popup-only view.

## Execution Order

1. Create `tasks/phase_12_implementation.md`.
2. Remove page DOM recording UI from `src/lib/content-runtime.ts`.
3. Delete `src/lib/annotation.ts`.
4. Patch `src/entrypoints/background.ts` to centralize recording state and badge control.
5. Run `npm run build`.
6. Verify the badge behavior in a pinned toolbar icon and confirm no page DOM UI exists.

## Verification Criteria

- Start capture and confirm no REC pill, toast, overlay, or injected DOM appears in the page.
- Confirm the content script does not call `document.body.appendChild` or inject equivalent recording UI.
- Start capture and confirm the Chrome action badge shows `●` with a red background.
- Stop capture and confirm the badge is fully cleared.
- Reload the service worker during an active capture and confirm the badge restores from storage.
- Check the service worker console and confirm it logs:
  - `Setting badge: recording ON`
  - `Clearing badge: recording OFF`
- Switch tabs/windows and confirm the global action badge remains consistent.
