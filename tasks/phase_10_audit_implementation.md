# Snapdoc Phase 10 Audit & Repair Plan

## Context

Snapdoc is a Chrome MV3 extension nearing soft launch. Phases 1-9 built the core product (capture, screenshot, captions, editor, export, diff engine). A Phase 9 QA pass identified 12 issues; a Phase 10 repair pass addressed several but left **3 critical bugs unresolved**. This plan fixes those 3 remaining bugs with targeted, production-quality changes.

**Branch:** `fix/phase-10-audit-claude`

---

## Mismatch Table

| ID | Issue | Expected | Actual | Severity | Root Cause | Status |
|----|-------|----------|--------|----------|------------|--------|
| B1 | REC badge not visible during capture | "REC" badge on extension icon in all tabs | Badge only shows on capture tab; other tabs show empty badge | Critical | `syncCaptureBadge()` sets per-tab badge to `""` for non-capture tabs, overriding the global "REC" badge. Also, `icon-rec-*.png` recording icons exist but are never applied via `chrome.action.setIcon()` | Still broken |
| B2 | Export status doesn't refresh live in side panel | After export, side panel shows "Exported" immediately | Side panel shows "Draft" until extension is reopened | High | `useProjects` watches `projectIndexItem` (only fires on index change, not status updates). The `browser.storage.onChanged` fallback listener checks for `local:project:` prefix but WXT's `storage.setItem` may store with a different key format. Even if keys match, the listener only fires in the side panel context — **the real issue is the editor and side panel are separate React apps, and the storage change watcher in `useProjects` has a stale key-matching check** | Still broken |
| B3 | Capture panel shows "Preparing 0 captured steps" after stop | Smooth transition: either show correct count or skip finalization UI | Shows "Saving your guide" with "Preparing 0 captured steps" | High | `handleStopCapture()` calls `clearActiveSession()` which resets session to default (idle, empty steps). But `isFinalizingCapture` remains `true`. `liveStepCount` is `isCaptureActive ? session.steps.length : 0` — since session is now idle, count is 0. The "preparing N steps" copy uses this 0 value. | Still broken |

### Verified Prior Fixes (from Phase 9/10 repair passes)

| Issue | Evidence | Status |
|-------|----------|--------|
| Export button now opens modal (not instant download) | new/14.png, new/15.png — Export/Share modal visible | Fixed |
| Delete confirmation dialog | new/12.png — "Delete this guide?" dialog visible | Fixed |
| Duplicate guide title disambiguation | new/10.png — shows "Humanize AI (2)" and "Humanize AI" | Fixed |
| Status labels user-friendly (Draft/Exported vs EDITING) | new/10.png — "DRAFT" label visible | Fixed |
| Onboarding numbers layout | new/6.png — numbered circles (1, 2, 3) render correctly | Fixed (was broken in old/8.png) |
| Regenerate captions confirmation | new/13.png — "Replace existing captions?" dialog | Fixed |
| Unsupported page error prominence | Code shows error card with red styling at top of CapturePage | Fixed |
| Capture state leakage between sessions | Code shows `clearActiveSession()` on stop + fresh session on start | Fixed |

---

## Fix Plan

### Fix B1: REC Badge Not Visible

**Root cause:** `syncCaptureBadge()` in `background.ts:157-199` iterates ALL tabs and sets per-tab badge text to `""` for non-capture tabs. Chrome's per-tab badge **overrides** the global badge for that tab. So the user only sees "REC" when viewing the capture tab itself. Additionally, `icon-rec-16.png` and `icon-rec-32.png` exist in `public/icons/` but `chrome.action.setIcon()` is never called.

**File:** `src/entrypoints/background.ts`

**Changes:**
1. **Remove per-tab badge loop entirely.** Use only global badge text — "REC" shows on the extension icon regardless of active tab.
2. **Add `chrome.action.setIcon()` call** to swap to recording icons when capturing and back to default icons when idle.
3. Keep per-tab badge color setting for the capture tab only (cosmetic, not required).

**Concrete diff (syncCaptureBadge):**
```ts
async function syncCaptureBadge(): Promise<void> {
  const session = await getActiveSession();
  const isActive =
    session.status === 'capturing' || session.status === 'processing';

  // Global badge — visible on ALL tabs
  await chrome.action.setBadgeBackgroundColor({
    color: CAPTURE_BADGE_COLOR,
  });
  await chrome.action.setBadgeText({
    text: isActive ? CAPTURE_BADGE_TEXT : '',
  });
  await chrome.action.setTitle({
    title: isActive ? ACTIVE_CAPTURE_ACTION_TITLE : DEFAULT_ACTION_TITLE,
  });

  // Swap icon to recording variant for visual distinction
  await chrome.action.setIcon({
    path: isActive
      ? { '16': 'icons/icon-rec-16.png', '32': 'icons/icon-rec-32.png' }
      : { '16': 'icons/icon-16.png', '32': 'icons/icon-32.png' },
  });
}
```

**What changes:**
- Remove the `allTabs` query loop (lines 161, 173-198) — no more per-tab badge overrides
- Add `chrome.action.setIcon()` to swap icons
- Keep global badge text/color/title

---

### Fix B2: Export Status Not Refreshing Live in Side Panel

**Root cause analysis:** When the editor (full-page tab) calls `markProjectAsExported()` → `updateProject()` → `saveProject()`, it writes to `chrome.storage.local`. The side panel's `useProjects` hook has a `browser.storage.onChanged` listener that should detect this — but it may not be matching keys correctly.

The `useProjects` hook (sidepanel/hooks/useProjects.ts:27-41) checks:
```ts
key === 'local:projectIndex' || key.startsWith('local:project:')
```

WXT's storage module stores keys using the area prefix (e.g., `local:project:xxx` in `chrome.storage.local`). However, the **raw** `browser.storage.onChanged` event may report keys **with or without** the prefix depending on the WXT version. This ambiguity causes the listener to miss individual project updates.

**Fix approach:** Replace the fragile raw `browser.storage.onChanged` listener with WXT's `storage.watch()` API, which handles key mapping correctly regardless of WXT internals.

**File:** `src/entrypoints/sidepanel/hooks/useProjects.ts`

**Changes:**
1. Import `storage` from `wxt/storage` (or use the WXT auto-imported `storage`)
2. Replace `browser.storage.onChanged.addListener` with `storage.watch('local:project:', callback)` — WXT's `watch` API accepts key prefixes and handles key normalization internally
3. Alternatively (simpler): use `storage.watch` on a broad pattern, or use the existing `storage.onChanged` from WXT's polyfill with correct key format

**Concrete approach:**
```ts
useEffect(() => {
  void refreshProjects();

  // Watch project index for additions/removals
  const unwatchIndex = projectIndexItem.watch(() => {
    void refreshProjects();
  });

  // Watch ALL local storage changes for individual project updates
  // (status changes, caption updates, etc.)
  const unwatchStorage = storage.watch<Record<string, unknown>>(
    'local:',
    () => {
      void refreshProjects();
    },
  );

  return () => {
    unwatchIndex();
    unwatchStorage();
  };
}, [refreshProjects]);
```

**If WXT `storage.watch` with prefix pattern is not supported**, fall back to fixing the raw listener by checking BOTH key formats:
```ts
const handleStorageChange = (
  changes: Record<string, chrome.storage.StorageChange>,
  areaName: string,
): void => {
  if (areaName !== 'local') return;
  if (
    Object.keys(changes).some((key) =>
      key === 'local:projectIndex' ||
      key === 'projectIndex' ||
      key.startsWith('local:project:') ||
      key.startsWith('project:'),
    )
  ) {
    void refreshProjects();
  }
};
```

**Verification note:** During implementation, I will log `Object.keys(changes)` from a `browser.storage.onChanged` handler to determine the actual key format WXT uses, then apply the correct fix.

---

### Fix B3: "Preparing 0 Captured Steps" Transient UI

**Root cause:** When stop is pressed:
1. `useCaptureState.stopCapture()` sets `isFinalizingCapture = true` (line 109)
2. Background `handleStopCapture()` calls `clearActiveSession()` → session becomes idle with 0 steps
3. Side panel receives session change via `useChromeStorage` → `session.status = 'idle'`, `session.steps = []`
4. `CapturePage` calculates `liveStepCount = isCaptureActive ? session.steps.length : 0` → 0
5. But `isFinalizingCapture` is still `true`, so CaptureControls shows "Preparing 0 captured steps"

**Fix approach:** Cache the step count at stop time and use it during the finalization display.

**Files:**
- `src/entrypoints/sidepanel/hooks/useCaptureState.ts`
- `src/entrypoints/sidepanel/pages/CapturePage.tsx`
- `src/entrypoints/sidepanel/components/CaptureControls.tsx`

**Changes:**

1. **In `useCaptureState.ts`:** Add `finalizedStepCount` state. When `stopCapture()` is called, snapshot the current step count. When `CAPTURE_STATUS` with `status: 'idle'` and `projectId` arrives, keep the snapshot. When `isFinalizingCapture` is cleared, reset the snapshot.

```ts
const [finalizedStepCount, setFinalizedStepCount] = useState(0);

const stopCapture = useCallback(async () => {
  setFinalizedStepCount(session.steps.length); // snapshot before clear
  setIsFinalizingCapture(session.steps.length > 0);
  await browser.runtime.sendMessage({ type: 'STOP_CAPTURE' });
}, [session.steps.length]);
```

2. **In `CapturePage.tsx`:** Use `finalizedStepCount` from `useCaptureState` for the processing display instead of `liveStepCount`.

```ts
const { session, finalizedStepCount, isFinalizingCapture, ... } = useCaptureState();
const isCaptureActive = session.status === 'capturing' || session.status === 'processing';
const liveStepCount = isCaptureActive ? session.steps.length : finalizedStepCount;
```

3. **Also fix the "Preparing 0 captured steps" edge case in `CaptureControls.tsx`:** When `isProcessing` is true and `stepCount > 0`, show "Saving N captured steps". When `stepCount === 0` and `isProcessing`, show generic "Saving your guide" without the "0 steps" text.

```ts
const liveStatusTitle = isProcessing
  ? stepCount > 0
    ? `Preparing ${stepCount} captured step${stepCount === 1 ? '' : 's'}`
    : 'Finalizing your guide'
  : isCapturing
    ? `Captured ${stepCount} step${stepCount === 1 ? '' : 's'}`
    : 'No active capture';
```

---

## Implementation Order

1. **B1 (REC Badge)** — Simplest fix, isolated to `syncCaptureBadge()` in background.ts
2. **B3 (Preparing 0 Steps)** — Requires coordinated changes across 3 files but logic is straightforward
3. **B2 (Export Status Refresh)** — Requires WXT key format verification first, then targeted fix

---

## Verification

### B1 Verification
1. `npm run dev` and load extension
2. Start capture on any page
3. Switch to a different tab — extension icon should still show "REC" badge
4. Return to capture tab — still shows "REC"
5. Stop capture — badge clears, icon reverts to default
6. Check service worker console for errors

### B2 Verification
1. Start capture → complete → editor opens
2. Export via Markdown or Notion from editor tab
3. Open side panel while editor is still open
4. Verify the guide shows "Exported" status (not "Draft")
5. If side panel was already open during export, verify it updates immediately

### B3 Verification
1. Start capture, click 3 elements
2. Press Stop
3. Side panel should show "Saving your guide" with "Preparing 3 captured steps" (not 0)
4. Editor tab opens automatically
5. Side panel should transition cleanly to idle state once captions complete

### Regression Checks
- Start/stop capture cycle works normally
- Badge clears after stop
- Export modal still opens on "Export / Share" click
- Delete confirmation still works
- Diff engine still works
- Re-capture still works
- `npx tsc --noEmit` passes

---

## Critical Files

| File | Changes |
|------|---------|
| `src/entrypoints/background.ts` | B1: Simplify `syncCaptureBadge()` — remove per-tab loop, add `setIcon()` |
| `src/entrypoints/sidepanel/hooks/useProjects.ts` | B2: Fix storage change key matching |
| `src/entrypoints/sidepanel/hooks/useCaptureState.ts` | B3: Add `finalizedStepCount` state |
| `src/entrypoints/sidepanel/pages/CapturePage.tsx` | B3: Use `finalizedStepCount` for processing display |
| `src/entrypoints/sidepanel/components/CaptureControls.tsx` | B3: Guard against 0-step processing copy |

## Anti-Pattern Guards

- Do NOT change the state machine in `capture-orchestrator.ts`
- Do NOT add new message types
- Do NOT change the export pipeline
- Do NOT modify the diff engine
- Do NOT restructure the storage schema
- Do NOT add new UI views or navigation routes
- Use existing Chrome Extension APIs only (`chrome.action.setIcon`, `chrome.action.setBadgeText`)
- Use existing WXT storage patterns (same `storage.watch` API used in `useChromeStorage.ts`)
