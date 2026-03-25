# Phase 13: Badge Legibility And Toolbar Pin-State Handling

## Context

The page DOM recording UI is already removed. The remaining issue is action presentation:
- the badge glyph is not visually strong enough
- Chrome shows the action inside the Extensions menu when the action is not pinned

This phase improves badge legibility and makes the pin-state behavior explicit in the service worker.

## Scope

### Recording Badge Legibility

**Goal**

Make the active recording indicator unmistakable on the action icon:
- use a readable recording badge label instead of a single glyph
- force a white badge text color on a red badge background
- keep the recording icon swap

### Toolbar Pin-State Detection

**Goal**

Handle the Chrome action pin state explicitly:
- detect whether Snapdoc is pinned to the toolbar
- log a warning when it is not pinned, since Chrome then renders the action in the Extensions menu instead of the top-level toolbar
- re-check state when the user pins or unpins the action

## Files

- `src/entrypoints/background.ts`

## Implementation Steps

1. Change the badge text from `●` to `REC` for stronger contrast and recognition.
2. Use `chrome.action.setBadgeTextColor({ color: '#FFFFFF' })` when supported.
3. Add a helper that queries `chrome.action.getUserSettings()` and logs whether the action is pinned to the toolbar.
4. Warn when recording is active but the action is not pinned, so the developer/user understands why the badge is visible only in the Extensions menu.
5. Listen for `chrome.action.onUserSettingsChanged` and re-log/reapply the badge state after pin changes.
6. Rebuild and verify the service worker still compiles cleanly.

## Verification Criteria

- Start capture and confirm the badge text shows `REC` on a red background.
- Confirm the badge text is white, not black.
- With Snapdoc unpinned, confirm the service worker logs that Chrome will show the action in the Extensions menu until the user pins it.
- Pin Snapdoc and confirm the same active badge now appears on the top-level toolbar icon.
- Unpin Snapdoc and confirm the warning logs again.
