# Phase 3: Service Worker + Screenshot Capture

## Context

Phase 1 scaffolded the extension, Phase 2 built the content script (click capture, selector generation, annotation injection). Phase 3 adds service worker orchestration: receiving click events, capturing screenshots via `captureVisibleTab`, cropping via offscreen Canvas, and persisting steps to storage. State must survive service worker suspension.

**Branch:** `feature/phase-3-service-worker`
**Scope:** Background service worker + offscreen document + storage layer. Minor content script modification (add `devicePixelRatio`).

---

## Key Design Decisions

| Decision | Rationale |
|----------|-----------|
| Add `devicePixelRatio` to `ClickCapturedMessage` payload | Background can't access content script's DPR. Needed for crop coordinate scaling. Minimal change to messages.ts + content.ts. |
| Separate `offscreen-messages.ts` for crop messages | Background↔offscreen is internal. Don't pollute the main `SnapdocMessage` union. |
| Crop computation in offscreen document (not background) | Service worker can't decode images to get dimensions. Offscreen has `Image` + `Canvas`. |
| WXT `storage.defineItem()` for typed storage | Auto-imported, type-safe, `.watch()` for reactive side panel (Phase 5). |
| `chrome.storage.session` for active capture | Survives worker suspension, clears on browser close. |
| `chrome.storage.local` for saved projects | Persists to disk across browser restarts. |
| `chrome.*` for offscreen/captureVisibleTab | Chrome-specific APIs not in webextension-polyfill. Pattern established in existing `background.ts`. |
| `sendResponse` pattern for offscreen communication | `chrome.runtime.sendMessage` → offscreen listener returns `true` (async) → calls `sendResponse`. Background gets response as resolved Promise. No extra listener needed. |

---

## APIs Used (Verified)

| API | Source | Notes |
|-----|--------|-------|
| `storage` (auto-imported) | `.wxt/types/imports.d.ts:20` | WXT global, `storage.defineItem('session:key')` |
| `chrome.offscreen.createDocument()` | `@types/chrome` | `reasons: ['BLOBS']`, `url: 'offscreen.html'` |
| `chrome.offscreen.hasDocument()` | `@types/chrome` | Check before creating (only one allowed) |
| `chrome.tabs.captureVisibleTab()` | `@types/chrome` | `{ format: 'jpeg', quality: 85 }` → data URL string |
| `chrome.tabs.sendMessage()` | `@types/chrome` | Background → content script (specific tab) |
| `chrome.runtime.sendMessage()` | `@types/chrome` | Background → offscreen (broadcasts to all contexts) |
| WXT output: `offscreen.html` | Build confirms `sidepanel.html` is root-level | Same pattern for offscreen |

---

## Implementation Steps

### Step 1: `src/types/offscreen-messages.ts` (NEW, ~30 lines)

Internal message types for background ↔ offscreen communication.

```typescript
import type { BoundingRect } from './step';

export interface CropRegion {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface CropImageMessage {
  type: 'CROP_IMAGE';
  payload: {
    stepId: string;
    screenshotDataUrl: string;
    boundingRect: BoundingRect;
    devicePixelRatio: number;
    padding: number;
  };
}

export interface CropCompleteMessage {
  type: 'CROP_COMPLETE';
  payload: {
    stepId: string;
    croppedDataUrl: string;
  };
}

export interface CropErrorMessage {
  type: 'CROP_ERROR';
  payload: {
    stepId: string;
    error: string;
  };
}

export type OffscreenMessage = CropImageMessage | CropCompleteMessage | CropErrorMessage;
```

---

### Step 2: `src/types/messages.ts` (MODIFY — add `devicePixelRatio`)

Only change: add `devicePixelRatio: number` to `ClickCapturedMessage` payload.

```typescript
export interface ClickCapturedMessage {
  type: 'CLICK_CAPTURED';
  payload: {
    tabId: number;
    frameId?: number;
    step: CapturedStep;
    devicePixelRatio: number;  // NEW — needed for crop coordinate scaling
  };
}
```

No other message types change. No union change.

---

### Step 3: `src/lib/screenshot-cropper.ts` (NEW, ~40 lines)

Pure function — computes crop region from bounding rect + DPR + image dimensions. Called by offscreen document (not background — SW can't decode images).

```typescript
import type { BoundingRect } from '../types/step';
import type { CropRegion } from '../types/offscreen-messages';

const DEFAULT_PADDING = 40;

export function computeCropRegion(
  boundingRect: BoundingRect,
  devicePixelRatio: number,
  imageWidth: number,
  imageHeight: number,
  padding: number = DEFAULT_PADDING,
): CropRegion {
  // Scale CSS pixels → device pixels
  const scaledPadding = padding * devicePixelRatio;
  const left = boundingRect.left * devicePixelRatio;
  const top = boundingRect.top * devicePixelRatio;
  const width = boundingRect.width * devicePixelRatio;
  const height = boundingRect.height * devicePixelRatio;

  // Padded region, clamped to image bounds
  const x = Math.max(0, Math.floor(left - scaledPadding));
  const y = Math.max(0, Math.floor(top - scaledPadding));
  const right = Math.min(imageWidth, Math.ceil(left + width + scaledPadding));
  const bottom = Math.min(imageHeight, Math.ceil(top + height + scaledPadding));

  return { x, y, width: right - x, height: bottom - y };
}
```

---

### Step 4: `src/lib/storage.ts` (NEW, ~70 lines)

Typed WXT storage wrappers for capture session + saved projects.

```typescript
import type { CapturedStep, SnapdocProject } from '../types/step';

// --- Session storage (survives suspension, clears on browser close) ---

export interface CaptureSession {
  status: 'idle' | 'capturing';
  activeTabId: number | null;
  steps: CapturedStep[];
  startedAt: number | null;
}

const DEFAULT_SESSION: CaptureSession = {
  status: 'idle',
  activeTabId: null,
  steps: [],
  startedAt: null,
};

// `storage` is auto-imported by WXT
export const captureSessionItem = storage.defineItem<CaptureSession>(
  'session:captureSession',
  { fallback: DEFAULT_SESSION },
);

// --- Local storage (persists to disk) ---

export const projectIndexItem = storage.defineItem<string[]>(
  'local:projectIndex',
  { fallback: [] },
);

// Dynamic keys for individual projects
export async function saveProject(project: SnapdocProject): Promise<void> {
  await storage.setItem(`local:project:${project.id}`, project);
  const index = await projectIndexItem.getValue();
  if (!index.includes(project.id)) {
    await projectIndexItem.setValue([...index, project.id]);
  }
}

export async function getProject(id: string): Promise<SnapdocProject | null> {
  return storage.getItem<SnapdocProject>(`local:project:${id}`);
}

export async function listProjects(): Promise<SnapdocProject[]> {
  const index = await projectIndexItem.getValue();
  const projects: SnapdocProject[] = [];
  for (const id of index) {
    const project = await getProject(id);
    if (project) projects.push(project);
  }
  return projects;
}

export async function deleteProject(id: string): Promise<void> {
  await storage.removeItem(`local:project:${id}`);
  const index = await projectIndexItem.getValue();
  await projectIndexItem.setValue(index.filter(pid => pid !== id));
}
```

---

### Step 5: `src/entrypoints/offscreen/index.html` (NEW)

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <title>Snapdoc Offscreen</title>
  </head>
  <body>
    <canvas id="crop-canvas" style="display: none;"></canvas>
    <script type="module" src="./main.ts"></script>
  </body>
</html>
```

WXT builds this as `offscreen.html` in the extension root (confirmed: `sidepanel/index.html` → `sidepanel.html`).

---

### Step 6: `src/entrypoints/offscreen/main.ts` (NEW, ~70 lines)

Listens for `CROP_IMAGE`, loads image, computes crop region using `computeCropRegion`, crops via Canvas, responds via `sendResponse`.

```typescript
import { computeCropRegion } from '../../lib/screenshot-cropper';
import type { BoundingRect } from '../../types/step';
import type { OffscreenMessage } from '../../types/offscreen-messages';

async function cropImage(
  screenshotDataUrl: string,
  boundingRect: BoundingRect,
  devicePixelRatio: number,
  padding: number,
): Promise<string> {
  // Load image to get actual dimensions
  const img = new Image();
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error('Failed to load screenshot'));
    img.src = screenshotDataUrl;
  });

  // Compute crop region with real image dimensions
  const region = computeCropRegion(
    boundingRect, devicePixelRatio,
    img.naturalWidth, img.naturalHeight, padding,
  );

  // Canvas crop
  const canvas = document.getElementById('crop-canvas') as HTMLCanvasElement;
  canvas.width = region.width;
  canvas.height = region.height;

  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Failed to get canvas 2d context');

  ctx.drawImage(img,
    region.x, region.y, region.width, region.height,
    0, 0, region.width, region.height,
  );

  return canvas.toDataURL('image/jpeg', 0.85);
}

// Listen for crop requests from background
chrome.runtime.onMessage.addListener(
  (message: unknown, _sender, sendResponse: (response: OffscreenMessage) => void) => {
    if (typeof message !== 'object' || message === null) return false;
    const msg = message as OffscreenMessage;
    if (msg.type !== 'CROP_IMAGE') return false;

    const { stepId, screenshotDataUrl, boundingRect, devicePixelRatio, padding } = msg.payload;

    cropImage(screenshotDataUrl, boundingRect, devicePixelRatio, padding)
      .then(croppedDataUrl => {
        sendResponse({ type: 'CROP_COMPLETE', payload: { stepId, croppedDataUrl } });
      })
      .catch((error: Error) => {
        sendResponse({ type: 'CROP_ERROR', payload: { stepId, error: error.message } });
      });

    return true; // keep message channel open for async sendResponse
  },
);

console.log('[Snapdoc] Offscreen document loaded');
```

**Key concepts:**
- Service workers cannot use `Image`, `Canvas`, or any DOM APIs — offscreen document provides a hidden DOM context
- `return true` keeps the message channel open for the async `sendResponse`
- JPEG at 85% quality reduces screenshot size by ~60-70% vs PNG

---

### Step 7: `src/entrypoints/content.ts` (MODIFY — add `devicePixelRatio`)

Single change at lines 96-102: add `devicePixelRatio: window.devicePixelRatio` to the `CLICK_CAPTURED` payload.

```typescript
// Lines 96-102 become:
void sendMessage({
  type: 'CLICK_CAPTURED',
  payload: {
    tabId: 0,
    step,
    devicePixelRatio: window.devicePixelRatio,
  },
});
```

---

### Step 8: `src/entrypoints/background.ts` (REWRITE, ~180 lines)

The core orchestration file. Handles message routing, the annotation→screenshot→crop→persist pipeline, storage, and offscreen document lifecycle.

**Structure:**

```typescript
import { captureSessionItem } from '../lib/storage';
import type { SnapdocMessage } from '../types/messages';
import type { CapturedStep } from '../types/step';
import type { BoundingRect } from '../types/step';
import type { OffscreenMessage } from '../types/offscreen-messages';

export default defineBackground(() => {
  // Side panel setup
  void chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });

  // --- Offscreen document lifecycle ---
  async function ensureOffscreenDocument(): Promise<void> { ... }

  // --- Tab messaging ---
  async function sendToTab(tabId: number, message: SnapdocMessage): Promise<void> { ... }

  // --- Wait for specific message from content script ---
  function waitForMessage<T extends SnapdocMessage['type']>(
    type: T, stepId: string, timeoutMs?: number,
  ): Promise<Extract<SnapdocMessage, { type: T }> | null> { ... }

  // --- Crop via offscreen document ---
  async function cropViaOffscreen(
    stepId: string, screenshotDataUrl: string,
    boundingRect: BoundingRect, dpr: number,
  ): Promise<string | null> { ... }

  // --- Core pipeline: annotate → screenshot → crop → persist ---
  async function processStep(
    tabId: number, step: CapturedStep, devicePixelRatio: number,
  ): Promise<void> { ... }

  // --- Persist step to session storage ---
  async function persistStep(step: CapturedStep): Promise<void> { ... }

  // --- Capture lifecycle ---
  async function handleStartCapture(): Promise<void> { ... }
  async function handleStopCapture(): Promise<void> { ... }

  // --- Message handler (registered synchronously) ---
  chrome.runtime.onMessage.addListener(
    (message, sender) => { ... }
  );

  console.log('Snapdoc service worker initialized');
});
```

**Key functions:**

**`processStep` — the core pipeline:**
1. Send `INJECT_ANNOTATION` → content script
2. Wait for `ANNOTATION_APPLIED` (3s timeout — if element not found, proceed anyway)
3. Small delay (50ms) for browser repaint
4. `chrome.tabs.captureVisibleTab({ format: 'jpeg', quality: 85 })` → screenshot data URL
5. Send `REMOVE_ANNOTATION` → content script, wait for `ANNOTATION_REMOVED`
6. Send screenshot + boundingRect + DPR to offscreen for cropping
7. Update step with `screenshotDataUrl` + `croppedScreenshotDataUrl`
8. `persistStep(step)` → append to session storage

**`cropViaOffscreen`:**
- `ensureOffscreenDocument()` first
- `chrome.runtime.sendMessage({ type: 'CROP_IMAGE', payload: { ... } })` → returns offscreen's `sendResponse`
- Parse response as `CropCompleteMessage` or `CropErrorMessage`

**`ensureOffscreenDocument`:**
- `await chrome.offscreen.hasDocument()` → if true, return
- `await chrome.offscreen.createDocument({ url: 'offscreen.html', reasons: ['BLOBS'], justification: 'Crop screenshot images using Canvas API' })`

**`handleStartCapture`:**
- Query active tab: `chrome.tabs.query({ active: true, currentWindow: true })`
- Set session: `captureSessionItem.setValue({ status: 'capturing', activeTabId, steps: [], startedAt: Date.now() })`
- Send `START_CAPTURE` to content script via `chrome.tabs.sendMessage(tabId, ...)`

**`handleStopCapture`:**
- Read session, send `STOP_CAPTURE` to active tab
- Set session status back to `idle`

**Message handler (synchronous registration):**
- `CLICK_CAPTURED` → fill `tabId` from `sender.tab.id`, call `processStep()` async
- `START_CAPTURE` → call `handleStartCapture()` async
- `STOP_CAPTURE` → call `handleStopCapture()` async
- `NAVIGATION_DETECTED` → log for now (used in Phase 7)
- Other types → ignore (content script may receive offscreen messages but has `default: break`)

**Service worker suspension defense:**
- No global state variables — always read/write via `captureSessionItem`
- Event listener registered synchronously at top level of `defineBackground()`
- Each step persisted to session storage immediately after processing
- `ensureOffscreenDocument()` re-creates if closed after suspension

---

## Execution Order

```
1. src/types/offscreen-messages.ts     (NEW — no deps)
2. src/types/messages.ts               (MODIFY — add devicePixelRatio)
3. src/lib/screenshot-cropper.ts       (NEW — imports types/step + types/offscreen-messages)
4. src/lib/storage.ts                  (NEW — imports types/step, uses WXT storage global)
5. src/entrypoints/offscreen/index.html (NEW — no deps)
6. src/entrypoints/offscreen/main.ts   (NEW — imports screenshot-cropper + offscreen-messages)
7. src/entrypoints/content.ts          (MODIFY — add devicePixelRatio to payload)
8. src/entrypoints/background.ts       (REWRITE — imports storage, offscreen-messages, messages)
```

Steps 1-4 can be done in parallel. Steps 5-6 depend on 1+3. Step 7 depends on 2. Step 8 depends on all.

No new npm dependencies needed — all Chrome APIs + WXT built-ins.

---

## Verification

After all files are created:

- [ ] `npx tsc --noEmit` — zero TypeScript errors
- [ ] `npm run dev` — WXT builds, `offscreen.html` appears in `.output/chrome-mv3/`
- [ ] Load extension in Chrome → no errors on extension card
- [ ] Open DevTools on extension's service worker (via `chrome://extensions` → "Service worker" link)
- [ ] Open any webpage, open DevTools console
- [ ] `window.__snapdocStartCapture()` → background logs "capturing" state
- [ ] Click 3 elements on the page:
  - Gold outline should briefly appear (annotation inject/remove)
  - Background console shows step processing logs
  - Each step persisted to session storage
- [ ] Check storage: in background DevTools, run `chrome.storage.session.get(null)` → should show steps with `screenshotDataUrl` and `croppedScreenshotDataUrl`
- [ ] `window.__snapdocStopCapture()` → session status returns to idle
- [ ] Screenshots are JPEG (~100-300KB), not multi-MB PNGs
- [ ] Cropped screenshots show the clicked element centered with ~40px padding
- [ ] Stop service worker via `chrome://serviceworker-internals/` → click another element → worker restarts, step is processed, all previous steps still in storage

---

## What Phase 3 does NOT include

- No side panel UI for capture controls (Phase 5)
- No AI caption generation (Phase 4)
- No project save/load from side panel (Phase 5)
- No diff engine (Phase 7)
- No error boundary UI (Phase 8)

The storage wrappers (`saveProject`, `getProject`, `listProjects`) are defined but won't be called until the side panel UI exists in Phase 5.
