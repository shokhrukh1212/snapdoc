# Phase 7: Diff Engine

## Context

Phases 1-6 are complete. The extension captures clicks, generates selectors, takes annotated screenshots, crops via offscreen Canvas, persists steps to storage, creates projects, generates AI captions (or fallback captions), and has a full production side panel UI with capture controls, step editor (drag-and-drop), project library, settings with API key and Notion OAuth, Markdown export, and Notion text export. Phase 7 adds the CSS selector-based diff engine that detects when UI changes make steps outdated, and a per-step re-capture flow for updating only the changed steps.

**Branch:** `feature/phase-7-diff-engine`
**Scope:** 5 new files, 7 modifications, 0 deletions. Add `scripting` permission explicitly to manifest. No new npm dependencies.

---

## Key Design Decisions

| Decision | Rationale |
|----------|-----------|
| `chrome.scripting.executeScript()` with inline `func` instead of separate `content-diff.ts` entrypoint | The spec envisions an on-demand content script. Using `executeScript({ func, args })` achieves the same goal without a separate WXT entrypoint — the function is serialized and injected directly. No inter-script messaging needed, return values come back automatically. Simpler than WXT content script registration. |
| Diff check runs from side panel context (library function) | `chrome.scripting.executeScript()` and `chrome.tabs.*` APIs are available in extension pages. Running the diff from the side panel is simpler — no background message passing needed for the check itself. Matches Phase 6 pattern where export runs from side panel. |
| Re-capture uses existing background capture pipeline | Re-capture needs the annotation → screenshot → crop flow, which already runs in the background service worker. Adding re-capture mode fields to `CaptureSession` is cleaner than building a parallel pipeline. |
| Background tab for diff check, active tab for re-capture | Diff check creates an inactive tab (`active: false`) to avoid disrupting user's browsing. Re-capture navigates the user's active tab since they need to interact with it (click elements). |
| 1-second delay after page load for async content | After `chrome.tabs.onUpdated` fires `status: 'complete'`, wait 1 second for SPAs and async-loaded content before checking selectors. Simple heuristic that works for most cases. |
| React state for diff results (not persisted) | Diff results are ephemeral — the user can re-run the check anytime. Persisting to storage adds complexity without clear MVP value. |
| Per-step re-capture for MVP (not batch) | User clicks "Re-capture" on individual steps. Batch re-capture (all changed steps in sequence) is a future enhancement. Simpler implementation, same core functionality. |
| Fallback caption for re-captured steps | After re-capture, the step gets a locally-generated fallback caption. User can regenerate all captions from the editor if they want AI quality. Avoids per-step AI API calls. |
| Position threshold: 50px | Matches the spec. If an element moved >50px in either direction (top or left), mark as 'changed'. Small CSS tweaks don't trigger false positives. |
| Login detection: >50% missing selectors per URL | Matches the spec's heuristic. When most selectors on a page return null, it's likely a login wall, not actual UI changes. Show a warning instead of marking all steps as 'missing'. |
| Re-capture state stored in `CaptureSession` (chrome.storage.session) | Background service worker can be suspended at any time. Module-level variables are lost on suspension. Storing `recaptureMode`, `recaptureProjectId`, `recaptureStepId` in the session ensures resilience. |

---

## New Technology Concepts

### 1. `chrome.scripting.executeScript()` — Injecting Code into Pages On Demand

When the diff engine needs to check if CSS selectors still match on a page, it can't query the DOM directly — the side panel runs in the extension's own context, separate from web page content. Chrome provides `chrome.scripting.executeScript()` to bridge this gap.

**How it works:**

1. You call `chrome.scripting.executeScript({ target: { tabId }, func: myFunction, args: [data] })`.
2. Chrome **serializes** `myFunction` and `data` (converts them to strings/JSON).
3. Chrome creates an isolated JavaScript context in the target tab's page.
4. Chrome **deserializes** and executes the function with the provided arguments.
5. The function's return value is serialized and sent back to the caller.
6. The caller receives `Promise<Array<InjectionResult<T>>>` — an array because the script can run in multiple frames.

**Critical constraints:**
- The injected function **cannot access closures, imports, or outer scope variables**. It must be completely self-contained. Everything it needs must be passed via `args`.
- Arguments and return values must be **JSON-serializable** (no functions, DOM elements, Maps, Sets, etc.).
- By default, the script runs in an **ISOLATED world** (same as content scripts) — it can access the page's DOM but not its JavaScript variables. Use `world: 'MAIN'` if you need access to page JS globals.
- The function's return value is **automatically awaited** if it returns a Promise.

**Return type:**
```typescript
interface InjectionResult<T> {
  documentId: string;  // Which document (frame) the result came from
  frameId: number;     // Frame ID (0 = main frame)
  result?: T;          // The function's return value
}
```

Since we only inject into the main frame (`target: { tabId }` without `allFrames`), we get a single-element array and access `results[0].result`.

**Example from our diff engine:**
```typescript
const results = await chrome.scripting.executeScript({
  target: { tabId },
  func: (steps) => {
    // This code is serialized — CANNOT reference anything outside this function
    return steps.map(step => {
      const el = document.querySelector(step.selector);
      if (!el) return { stepId: step.stepId, status: 'missing' };
      // ... compare text, position
      return { stepId: step.stepId, status: 'unchanged' };
    });
  },
  args: [stepsData] // Must be JSON-serializable
});
const diffOutputs = results[0].result; // Array of per-step results
```

**Requires:** `scripting` permission in the manifest.

### 2. Programmatic Tab Navigation — `chrome.tabs.create()` + `chrome.tabs.update()` + Load Detection

The diff engine needs to visit each URL where steps were captured, without disrupting the user's browsing.

**Creating a background tab:**
```typescript
const tab = await chrome.tabs.create({ url: 'about:blank', active: false });
const tabId = tab.id!;
```
- `active: false` keeps the tab in the background — it doesn't steal focus
- The tab still loads and renders content normally (cookies and auth state are shared)

**Navigating to a URL:**
```typescript
await chrome.tabs.update(tabId, { url: 'https://example.com/settings' });
```
This is equivalent to typing a URL in the address bar. The tab navigates and triggers all normal page load events.

**Waiting for page load completion:**
```typescript
function waitForTabLoad(tabId: number, timeoutMs = 15000): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      chrome.tabs.onUpdated.removeListener(listener);
      reject(new Error('Page load timed out'));
    }, timeoutMs);

    const listener = (id: number, changeInfo: chrome.tabs.TabChangeInfo) => {
      if (id === tabId && changeInfo.status === 'complete') {
        clearTimeout(timer);
        chrome.tabs.onUpdated.removeListener(listener);
        resolve();
      }
    };
    chrome.tabs.onUpdated.addListener(listener);
  });
}
```
- `chrome.tabs.onUpdated` fires when tab properties change
- `changeInfo.status === 'complete'` means the page finished loading (equivalent to `window.onload`)
- Always include a timeout to avoid hanging on slow/broken pages

**Cleanup:**
```typescript
await chrome.tabs.remove(tabId); // Close the tab when done
```

### 3. URL Grouping Strategy — Efficiency Optimization

A project might have 15 steps across 3 different URLs. Naively checking each step individually would mean 15 navigations. URL grouping reduces this to 3:

1. Group all steps by their `url` field
2. Navigate to each unique URL once
3. Check ALL selectors for that URL in a single `executeScript` call
4. Move to the next URL

```
Steps: [S1(url=A), S2(url=A), S3(url=B), S4(url=A), S5(url=B)]
↓ Group by URL
A: [S1, S2, S4]  → Navigate once, check 3 selectors
B: [S3, S5]      → Navigate once, check 2 selectors
Total navigations: 2 (instead of 5)
```

This reduces diff check time from `N * pageLoadTime` to `uniqueUrls * pageLoadTime`.

### 4. Login Detection Heuristic

When the diff engine navigates to a URL, the page might show a login screen instead of the expected content. Without detection, every selector would return null — marking all steps as 'missing' even though the UI hasn't changed.

**Heuristic:** If >50% of selectors on a single URL return null, add a login warning for that URL. The warning tells the user: "This page may require login. Log in and try again."

This prevents false positives from authentication walls, VPN requirements, or expired sessions. Steps for that URL still show their individual status, but the warning provides context.

---

## APIs Used (Verified)

| API | Source | Notes |
|-----|--------|-------|
| `chrome.scripting.executeScript()` | Chrome Scripting API | Injects function into page, returns DOM query results |
| `chrome.tabs.create()` | Chrome Tabs API | Creates background tab for diff checking |
| `chrome.tabs.update()` | Chrome Tabs API | Navigates tab to URL |
| `chrome.tabs.remove()` | Chrome Tabs API | Closes diff tab when done |
| `chrome.tabs.onUpdated` | Chrome Tabs API | Detects page load completion (`status: 'complete'`) |
| `document.querySelector()` | DOM API (in injected func) | Checks if selector still matches an element |
| `Element.getBoundingClientRect()` | DOM API (in injected func) | Gets element position for comparison |
| `HTMLElement.innerText` | DOM API (in injected func) | Gets element text for comparison |

---

## Implementation Steps

### Step 1: `wxt.config.ts` (MODIFY — add `scripting` permission)

The `scripting` permission is currently auto-added by WXT to the generated manifest (because of the content script), but Phase 7 uses `chrome.scripting.executeScript()` directly. Add it explicitly for clarity and safety.

```typescript
permissions: [
  'activeTab',
  'storage',
  'unlimitedStorage',
  'tabs',
  'sidePanel',
  'offscreen',
  'identity',
  'scripting', // NEW: required for chrome.scripting.executeScript()
],
```

---

### Step 2: `src/types/diff.ts` (NEW, ~40 lines)

Diff-specific types used by the diff engine and the UI.

```typescript
import type { BoundingRect } from './step';

export type DiffStepStatus = 'unchanged' | 'changed' | 'missing';

/** Minimal step data sent to the injected page script via executeScript args */
export interface DiffCheckInput {
  stepId: string;
  selector: string;
  originalText: string | null;
  originalBoundingRect: {
    top: number;
    left: number;
    width: number;
    height: number;
  };
}

/** Result returned from the injected page script */
export interface DiffCheckOutput {
  stepId: string;
  status: 'unchanged' | 'changed' | 'missing';
  details?: string;
}

/** Full diff result for a single step (used by the UI) */
export interface DiffStepResult {
  stepId: string;
  status: DiffStepStatus;
  details?: string;
}

/** Complete diff check result for a project */
export interface DiffCheckResult {
  projectId: string;
  checkedAt: number;
  results: DiffStepResult[];
  loginWarnings: string[]; // URLs where >50% selectors returned null
}
```

---

### Step 3: `src/types/messages.ts` (MODIFY — add recapture messages)

Add 3 new message types for the re-capture flow. The diff check itself runs from the side panel via library functions (no messages needed), but re-capture needs the background's capture pipeline.

```typescript
// Add these interfaces:

export interface StartRecaptureMessage {
  type: 'START_RECAPTURE';
  payload: {
    projectId: string;
    stepId: string;
    tabId: number;
  };
}

export interface StopRecaptureMessage {
  type: 'STOP_RECAPTURE';
}

export interface RecaptureCompleteMessage {
  type: 'RECAPTURE_COMPLETE';
  payload: {
    projectId: string;
    stepId: string;
    success: boolean;
    error?: string;
  };
}

// Update SnapdocMessage union to include:
//   | StartRecaptureMessage
//   | StopRecaptureMessage
//   | RecaptureCompleteMessage
```

---

### Step 4: `src/lib/storage.ts` (MODIFY — add recapture fields to CaptureSession)

Add optional recapture state to `CaptureSession` so it survives service worker suspension. These fields let the background know whether a CLICK_CAPTURED event should replace an existing step (recapture) vs append a new one (normal capture).

```typescript
export interface CaptureSession {
  status: 'idle' | 'capturing' | 'processing' | 'editing' | 'error';
  activeTabId: number | null;
  steps: CapturedStep[];
  startedAt: number | null;
  // Phase 7: re-capture mode
  recaptureMode: boolean;
  recaptureProjectId: string | null;
  recaptureStepId: string | null;
}

// Update DEFAULT_CAPTURE_SESSION:
export const DEFAULT_CAPTURE_SESSION: CaptureSession = {
  status: 'idle',
  activeTabId: null,
  steps: [],
  startedAt: null,
  recaptureMode: false,
  recaptureProjectId: null,
  recaptureStepId: null,
};
```

---

### Step 5: `src/lib/diff-engine.ts` (NEW, ~180 lines)

Core diff orchestration. Creates a background tab, navigates to each unique URL, injects selector checks via `chrome.scripting.executeScript()`, collects results. Called directly from `DiffResultsPage` in the side panel.

```typescript
import type { CapturedStep, SnapdocProject } from '../types/step';
import type {
  DiffCheckInput,
  DiffCheckOutput,
  DiffCheckResult,
  DiffStepResult,
} from '../types/diff';

const PAGE_LOAD_TIMEOUT_MS = 15_000;
const POST_LOAD_DELAY_MS = 1_000;
const POSITION_THRESHOLD_PX = 50;
const LOGIN_WALL_THRESHOLD = 0.5;

/** Groups steps by URL for efficient navigation */
function groupStepsByUrl(
  steps: CapturedStep[],
): Map<string, CapturedStep[]> {
  const groups = new Map<string, CapturedStep[]>();

  for (const step of steps) {
    const existing = groups.get(step.url) ?? [];
    existing.push(step);
    groups.set(step.url, existing);
  }

  return groups;
}

/** Waits for a tab to finish loading */
function waitForTabLoad(
  tabId: number,
  timeoutMs = PAGE_LOAD_TIMEOUT_MS,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      chrome.tabs.onUpdated.removeListener(listener);
      reject(new Error(`Page load timed out after ${timeoutMs}ms`));
    }, timeoutMs);

    const listener = (
      id: number,
      changeInfo: chrome.tabs.TabChangeInfo,
    ) => {
      if (id === tabId && changeInfo.status === 'complete') {
        clearTimeout(timer);
        chrome.tabs.onUpdated.removeListener(listener);
        resolve();
      }
    };

    chrome.tabs.onUpdated.addListener(listener);
  });
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Function injected into the page via chrome.scripting.executeScript().
 * MUST be self-contained — no closures, imports, or outer scope references.
 * Receives step data as args, returns diff check outputs.
 */
function injectedDiffCheck(
  steps: Array<{
    stepId: string;
    selector: string;
    originalText: string | null;
    originalBoundingRect: {
      top: number;
      left: number;
      width: number;
      height: number;
    };
  }>,
  positionThreshold: number,
): Array<{ stepId: string; status: string; details?: string }> {
  return steps.map((step) => {
    const el = document.querySelector(step.selector);

    if (!el) {
      return {
        stepId: step.stepId,
        status: 'missing',
        details: 'Element not found',
      };
    }

    const changes: string[] = [];

    // Check text change
    const currentText =
      (el as HTMLElement).innerText?.trim().slice(0, 200) ?? '';
    const originalText = step.originalText?.trim() ?? '';
    if (currentText !== originalText) {
      changes.push('Text changed');
    }

    // Check position change
    const rect = el.getBoundingClientRect();
    const dx = Math.abs(rect.top - step.originalBoundingRect.top);
    const dy = Math.abs(rect.left - step.originalBoundingRect.left);
    if (dx > positionThreshold || dy > positionThreshold) {
      changes.push('Position changed');
    }

    if (changes.length > 0) {
      return {
        stepId: step.stepId,
        status: 'changed',
        details: changes.join(', '),
      };
    }

    return { stepId: step.stepId, status: 'unchanged' };
  });
}

/** Checks all steps on a single URL by injecting a script into the tab */
async function checkStepsOnUrl(
  tabId: number,
  url: string,
  steps: CapturedStep[],
): Promise<{ results: DiffStepResult[]; possibleLoginWall: boolean }> {
  // Navigate to URL
  await chrome.tabs.update(tabId, { url });
  await waitForTabLoad(tabId);
  await delay(POST_LOAD_DELAY_MS);

  // Prepare inputs
  const inputs: DiffCheckInput[] = steps.map((step) => ({
    stepId: step.id,
    selector: step.selector,
    originalText: step.elementMetadata.innerText,
    originalBoundingRect: {
      top: step.elementMetadata.boundingRect.top,
      left: step.elementMetadata.boundingRect.left,
      width: step.elementMetadata.boundingRect.width,
      height: step.elementMetadata.boundingRect.height,
    },
  }));

  // Inject and execute diff check
  const injectionResults = await chrome.scripting.executeScript({
    target: { tabId },
    func: injectedDiffCheck,
    args: [inputs, POSITION_THRESHOLD_PX],
  });

  const outputs = (injectionResults[0]?.result ?? []) as DiffCheckOutput[];

  // Login detection: >50% missing = possible login wall
  const missingCount = outputs.filter((o) => o.status === 'missing').length;
  const possibleLoginWall =
    steps.length > 1 && missingCount / steps.length > LOGIN_WALL_THRESHOLD;

  return {
    results: outputs.map((o) => ({
      stepId: o.stepId,
      status: o.status as DiffStepResult['status'],
      details: possibleLoginWall
        ? 'Page may require login'
        : o.details,
    })),
    possibleLoginWall,
  };
}

/** Main entry point: checks all steps in a project for changes */
export async function checkForChanges(
  project: SnapdocProject,
  onProgress?: (checkedUrls: number, totalUrls: number) => void,
): Promise<DiffCheckResult> {
  const urlGroups = groupStepsByUrl(project.steps);
  const totalUrls = urlGroups.size;
  let checkedUrls = 0;

  const allResults: DiffStepResult[] = [];
  const loginWarnings: string[] = [];

  // Create background tab
  const tab = await chrome.tabs.create({
    url: 'about:blank',
    active: false,
  });
  const tabId = tab.id!;

  try {
    for (const [url, steps] of urlGroups) {
      const { results, possibleLoginWall } = await checkStepsOnUrl(
        tabId,
        url,
        steps,
      );

      allResults.push(...results);

      if (possibleLoginWall) {
        loginWarnings.push(url);
      }

      checkedUrls++;
      onProgress?.(checkedUrls, totalUrls);
    }
  } finally {
    // Always close the tab, even on error
    await chrome.tabs.remove(tabId);
  }

  return {
    projectId: project.id,
    checkedAt: Date.now(),
    results: allResults,
    loginWarnings,
  };
}
```

---

### Step 6: `src/entrypoints/background.ts` (MODIFY — add recapture handling, ~60 lines)

Add `START_RECAPTURE` and `STOP_RECAPTURE` message handlers. Modify the `CLICK_CAPTURED` handler to detect recapture mode and replace the target step in the project instead of leaving it in the session.

**New imports:**
```typescript
import { generateFallbackCaptions } from '../lib/ai-caption';
```

**New function `handleStartRecapture(projectId, stepId, tabId)`:**
```typescript
async function handleStartRecapture(
  projectId: string,
  stepId: string,
  tabId: number,
): Promise<void> {
  try {
    await saveActiveSession({
      ...DEFAULT_CAPTURE_SESSION,
      status: 'capturing',
      activeTabId: tabId,
      startedAt: Date.now(),
      recaptureMode: true,
      recaptureProjectId: projectId,
      recaptureStepId: stepId,
    });

    const started = await sendToTab(tabId, { type: 'START_CAPTURE' });
    if (!started) {
      throw new Error('Failed to start re-capture in the active tab');
    }

    await notifyCaptureStatus('capturing');
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Failed to start re-capture';
    console.error('[Snapdoc] Failed to start re-capture', error);
    await clearActiveSession();
    await notifyRuntime({
      type: 'RECAPTURE_COMPLETE',
      payload: { projectId, stepId, success: false, error: message },
    });
  }
}
```

**New function `handleRecaptureComplete(session)`:**
```typescript
async function handleRecaptureComplete(
  session: CaptureSession,
): Promise<void> {
  const { recaptureProjectId, recaptureStepId, activeTabId } = session;
  if (!recaptureProjectId || !recaptureStepId) return;

  try {
    // Get the newly captured step from the session
    const newStep = session.steps[session.steps.length - 1];
    if (!newStep) throw new Error('No captured step found in session');

    // Load the target project
    const project = await getProject(recaptureProjectId);
    if (!project) throw new Error('Project not found');

    // Find the target step index
    const targetIndex = project.steps.findIndex(
      (s) => s.id === recaptureStepId,
    );
    if (targetIndex === -1) throw new Error('Target step not found in project');

    // Generate a fallback caption for the new step
    const [fallbackCaption] = generateFallbackCaptions([newStep]);

    // Replace the step, preserving the original ID and index
    const replacedStep: CapturedStep = {
      ...newStep,
      id: recaptureStepId,
      index: targetIndex,
      caption: fallbackCaption,
      userEditedCaption: null,
    };

    const updatedSteps = [...project.steps];
    updatedSteps[targetIndex] = replacedStep;

    await saveProject({
      ...project,
      steps: updatedSteps,
      updatedAt: Date.now(),
    });

    // Stop capture
    if (activeTabId !== null) {
      await sendToTab(activeTabId, { type: 'STOP_CAPTURE' });
    }

    await clearActiveSession();
    await notifyCaptureStatus('idle');
    await notifyRuntime({
      type: 'RECAPTURE_COMPLETE',
      payload: {
        projectId: recaptureProjectId,
        stepId: recaptureStepId,
        success: true,
      },
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Re-capture failed';
    console.error('[Snapdoc] Re-capture completion failed', error);
    await clearActiveSession();
    await notifyRuntime({
      type: 'RECAPTURE_COMPLETE',
      payload: {
        projectId: recaptureProjectId,
        stepId: recaptureStepId,
        success: false,
        error: message,
      },
    });
  }
}
```

**New function `handleStopRecapture()`:**
```typescript
async function handleStopRecapture(): Promise<void> {
  const session = await getActiveSession();

  if (session.activeTabId !== null) {
    await sendToTab(session.activeTabId, { type: 'STOP_CAPTURE' });
  }

  await clearActiveSession();
  await notifyCaptureStatus('idle');
}
```

**Modify the `CLICK_CAPTURED` switch case:**
```typescript
case 'CLICK_CAPTURED': {
  const tabId = sender.tab?.id ?? message.payload.tabId;
  if (typeof tabId !== 'number') {
    console.warn('[Snapdoc] Received click event without a valid tab ID');
    return false;
  }

  void (async () => {
    await processStep(
      tabId,
      message.payload.step,
      message.payload.devicePixelRatio,
    );

    // Check if this was a re-capture click
    const session = await getActiveSession();
    if (session.recaptureMode) {
      await handleRecaptureComplete(session);
    }
  })();
  return false;
}
```

**Add new cases to the switch statement:**
```typescript
case 'START_RECAPTURE':
  void handleStartRecapture(
    message.payload.projectId,
    message.payload.stepId,
    message.payload.tabId,
  );
  return false;

case 'STOP_RECAPTURE':
  void handleStopRecapture();
  return false;
```

**Note on `generateFallbackCaptions`:** This function currently exists in `ai-caption.ts` but is not exported. It needs to be exported so background.ts can use it for single-step caption generation during re-capture. Add `export` to the function declaration:
```typescript
// In ai-caption.ts, change:
//   function generateFallbackCaptions(steps: CapturedStep[]): string[]
// to:
//   export function generateFallbackCaptions(steps: CapturedStep[]): string[]
```

---

### Step 7: `src/entrypoints/sidepanel/context/NavigationContext.tsx` (MODIFY)

Add `'diff-results'` to the View type union:

```typescript
export type View = 'library' | 'capture' | 'editor' | 'settings' | 'diff-results';
```

---

### Step 8: `src/entrypoints/sidepanel/App.tsx` (MODIFY)

Add the DiffResultsPage route case:

```typescript
import { DiffResultsPage } from './pages/DiffResultsPage';

// In renderCurrentView() switch, add before default:
case 'diff-results':
  return <DiffResultsPage />;
```

---

### Step 9: `src/entrypoints/sidepanel/components/DiffStepCard.tsx` (NEW, ~80 lines)

Step card that shows diff status with color-coded badges. Follows the existing `StepCard.tsx` pattern for layout.

Props:
```typescript
import type { CapturedStep } from '../../../types/step';
import type { DiffStepStatus } from '../../../types/diff';

interface DiffStepCardProps {
  step: CapturedStep;
  stepNumber: number;
  status: DiffStepStatus;
  details?: string;
  onRecapture: (stepId: string) => void;
}
```

Displays:
- Step number and caption (using `userEditedCaption ?? caption ?? 'No caption'`)
- Cropped screenshot thumbnail (if available)
- **Status badge** with color:
  - `unchanged`: green (`bg-green-100 text-green-700`) — "Unchanged"
  - `changed`: yellow (`bg-yellow-100 text-yellow-700`) — "Changed"
  - `missing`: red (`bg-red-100 text-red-700`) — "Missing"
- Details text below badge (e.g., "Text changed", "Position changed", "Element not found")
- **"Re-capture" button** visible only for `changed` and `missing` steps — styled as a small secondary action button

Layout: narrow panel width (320-400px), full-width screenshots, vertical stack.

---

### Step 10: `src/entrypoints/sidepanel/components/RecaptureFlow.tsx` (NEW, ~100 lines)

Component shown during re-capture of a single step. Renders inside DiffResultsPage when recapture is active, replacing the step cards list.

Props:
```typescript
import type { CapturedStep } from '../../../types/step';

interface RecaptureFlowProps {
  step: CapturedStep;
  onCancel: () => void;
  onComplete: (stepId: string) => void;
}
```

Behavior:
- **On mount:** Opens the step's URL in the active tab via `chrome.tabs.update()`, then sends `START_RECAPTURE` message to background with `{ projectId, stepId, tabId }`. Gets the active tab ID via `chrome.tabs.query({ active: true, currentWindow: true })`.
- **Listens for `RECAPTURE_COMPLETE` message** via `browser.runtime.onMessage.addListener()`. On success, calls `onComplete(stepId)`. On failure, shows error.
- **On cancel:** Sends `STOP_RECAPTURE` message, calls `onCancel()`.
- **Cleanup:** Removes message listener on unmount.

UI:
- Card showing the step info (original caption, step URL)
- Status text: "Navigate to the page and click the replacement element"
- Pulsing dot animation indicating "Waiting for your click..."
- "Cancel" button to abort re-capture

---

### Step 11: `src/entrypoints/sidepanel/pages/DiffResultsPage.tsx` (NEW, ~220 lines)

Main diff results page. Shows diff check progress, results, and manages the re-capture flow.

State:
```typescript
const [checkStatus, setCheckStatus] = useState<'checking' | 'done' | 'error'>('checking');
const [diffResult, setDiffResult] = useState<DiffCheckResult | null>(null);
const [error, setError] = useState<string | null>(null);
const [recaptureStepId, setRecaptureStepId] = useState<string | null>(null);
const [progress, setProgress] = useState({ checked: 0, total: 0 });
```

Behavior:
1. **On mount:** Loads the project from storage via `getProject(projectId)`, then starts the diff check via `checkForChanges(project, onProgress)`.
2. **During check:** Shows progress indicator: "Checking URL 2 of 5..." with a simple progress bar.
3. **On complete:** Shows DiffStepCard for each step with its status. Shows summary stats at top (e.g., "8 unchanged, 1 changed, 1 missing").
4. **Login warnings:** Yellow banner per affected URL: "Pages on [url] may require login."
5. **Re-capture:** Clicking "Re-capture" on a step sets `recaptureStepId`, which renders `RecaptureFlow` instead of the step list. After re-capture completes, updates the step's status to `'unchanged'` in local state and re-renders.
6. **Navigation:** "Back to Editor" button via `navigateTo('editor', { projectId })`.

Layout sections:
1. `NavHeader` with "Check Results" title and "Back" button
2. Summary stats bar (unchanged/changed/missing counts with colored dots)
3. Login warning banners (if any)
4. Step cards list with diff status (or RecaptureFlow if recapturing)

Error handling: If `checkForChanges` throws, show error state with "Retry" button.

---

### Step 12: `src/entrypoints/sidepanel/pages/EditorPage.tsx` (MODIFY)

Add a "Check for Changes" button in the editor. Placed below the "Review and refine" section header, as a secondary action alongside "Regenerate Captions."

```typescript
// Add below the existing "Regenerate Captions" button, inside the flex container:
<button
  type="button"
  onClick={() => {
    navigateTo('diff-results', { projectId: projectId ?? undefined });
  }}
  disabled={!projectId || project.steps.length === 0}
  className="rounded-2xl border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 transition hover:bg-gray-50 disabled:cursor-not-allowed disabled:text-gray-400"
>
  Check for Changes
</button>
```

Also need to add `navigateTo` usage — it's already available from `const { params, navigateTo } = useNavigation();` on line 40.

---

### Step 13: `src/lib/ai-caption.ts` (MODIFY — export `generateFallbackCaptions`)

The `generateFallbackCaptions` function is currently not exported. Background.ts needs it for generating a caption for re-captured steps.

```typescript
// Change from:
function generateFallbackCaptions(steps: CapturedStep[]): string[]
// To:
export function generateFallbackCaptions(steps: CapturedStep[]): string[]
```

No other changes to this file.

---

## Execution Order

```
LAYER 1 — Foundation (all parallel)
  1. wxt.config.ts                          (MODIFY — add 'scripting')
  2. src/types/diff.ts                      (NEW)
  3. src/types/messages.ts                  (MODIFY — add recapture messages)
  4. src/lib/storage.ts                     (MODIFY — add recapture fields)
  5. src/lib/ai-caption.ts                  (MODIFY — export generateFallbackCaptions)

LAYER 2 — Core logic (depends on Layer 1)
  6. src/lib/diff-engine.ts                 (NEW)

LAYER 3 — Background (depends on Layer 1)
  7. src/entrypoints/background.ts          (MODIFY — recapture handling)

LAYER 4 — Routing (parallel with Layer 2-3)
  8. NavigationContext.tsx                   (MODIFY — add 'diff-results' view)
  9. App.tsx                                (MODIFY — add route)

LAYER 5 — UI components (depends on all above)
  10. components/DiffStepCard.tsx            (NEW)
  11. components/RecaptureFlow.tsx           (NEW)
  12. pages/DiffResultsPage.tsx             (NEW, depends on 6 + 10 + 11)
  13. pages/EditorPage.tsx                  (MODIFY — add button)
```

---

## File Summary

| File | Action | Lines (est.) |
|------|--------|-------------|
| `wxt.config.ts` | MODIFY | +1 line |
| `src/types/diff.ts` | NEW | ~40 |
| `src/types/messages.ts` | MODIFY | +20 lines |
| `src/lib/storage.ts` | MODIFY | +5 lines |
| `src/lib/ai-caption.ts` | MODIFY | +1 word (`export`) |
| `src/lib/diff-engine.ts` | NEW | ~180 |
| `src/entrypoints/background.ts` | MODIFY | +80 lines |
| `NavigationContext.tsx` | MODIFY | +1 line |
| `App.tsx` | MODIFY | +3 lines |
| `components/DiffStepCard.tsx` | NEW | ~80 |
| `components/RecaptureFlow.tsx` | NEW | ~100 |
| `pages/DiffResultsPage.tsx` | NEW | ~220 |
| `pages/EditorPage.tsx` | MODIFY | +10 lines |

**Total: 5 new files, 8 modifications, 0 deletions, 0 new npm dependencies**

---

## Verification

- [ ] `npx tsc --noEmit` — zero TypeScript errors
- [ ] `npm run dev` — WXT builds, extension loads without errors
- [ ] **Diff check works:**
  - Open a project with captured steps in the editor
  - Click "Check for Changes" → navigates to DiffResultsPage
  - Progress shows "Checking URL N of M..."
  - Background tab opens and closes automatically
  - Unchanged steps show green badge
  - Completes within 30 seconds for 10 steps
- [ ] **Changed detection:**
  - Capture steps → use DevTools to edit an element's text → run diff check → step shows yellow "Changed" badge with "Text changed"
- [ ] **Missing detection:**
  - Capture steps → use DevTools to remove an element → run diff check → step shows red "Missing" badge with "Element not found"
- [ ] **Login detection:**
  - If >50% of selectors on a page return null → yellow login warning banner appears
- [ ] **Re-capture works:**
  - Click "Re-capture" on a changed/missing step → RecaptureFlow appears
  - Active tab navigates to step URL → "Waiting for your click..." shows
  - Click an element → step is replaced with new screenshot and metadata
  - Returns to diff results → step shows as unchanged (or user can re-run check)
- [ ] **Re-capture cancel:**
  - Click "Cancel" during re-capture → returns to diff results, no step changed
- [ ] **Re-captured step has fallback caption:**
  - After re-capture, the step has a new caption like "Step N: Click the..."
  - Original AI caption is cleared (user can regenerate from editor)
- [ ] **Markdown export still works after re-capture:**
  - Re-capture a step → go to editor → export Markdown → verify new screenshot is included
- [ ] **Layout:** No horizontal scrolling at 320-400px width

---

## What Phase 7 does NOT include

- No batch re-capture (re-capture all changed steps in one automated flow — future enhancement)
- No automatic AI caption regeneration after re-capture (user can manually trigger from editor)
- No scheduled/automatic diff checks (user-initiated only)
- No visual screenshot comparison (uses CSS selector + text + position comparison, not pixel diffing)
- No iframe support for diff checks (main frame only — Phase 8 enhancement)
- No diff history (results are ephemeral in React state, not persisted)
- No partial page checks (always checks all steps in the project)
- No block appending for 100+ blocks in Notion re-export (existing limitation from Phase 6)
