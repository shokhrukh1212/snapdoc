# Phase 2: Content Script — Click Capture + Selector Generation

## Context

Phase 1 is complete — Snapdoc loads in Chrome, side panel shows "Hello Snapdoc", content script logs to console. Type contracts (`step.ts`, `messages.ts`) are defined.

Phase 2 adds the click capture pipeline to the content script: every user click extracts DOM metadata, generates a stable CSS selector, and sends it to the background. Navigation detection, shadow DOM traversal, and annotation injection/removal are also implemented.

**Branch:** `feature/phase-2-content-script`
**Scope:** Content script + `src/lib/` modules only. Background message handling is Phase 3.

---

## Key Design Decisions

| Decision | Rationale |
|----------|-----------|
| Use WXT's `wxt:locationchange` + native `popstate`/`hashchange` (no manual `pushState` monkey-patching) | WXT already polls for URL changes. Native events give instant detection. Dedup with 500ms window. |
| `captureActive` flag gates click handler body (not add/remove listener) | Simpler — `ctx.addEventListener` handles cleanup on invalidation. No-op click listener has negligible cost. |
| `tabId: 0` placeholder in `CLICK_CAPTURED` | Content scripts can't access their own tab ID. Background fills from `sender.tab.id` in Phase 3. |
| `crypto.randomUUID()` for step IDs | Available in content scripts, no dependencies. |
| Truncate `innerText` to 200 chars, `textSnippet` to 100 chars | Prevents storage bloat while keeping enough context for AI captioning. |
| `outline` not `border` for annotations | No layout shift — outline doesn't participate in box model. |
| Dev-only `window.__snapdocStartCapture/StopCapture` debug helpers | Manual testing before side panel UI exists. Gated by `import.meta.env.COMMAND === 'serve'`. |
| Wrap `browser.runtime.sendMessage()` in try-catch | Background has no message listener yet — avoids "Could not establish connection" errors in Phase 2. |

---

## WXT APIs Used (Verified in Source)

| API | Location | Signature |
|-----|----------|-----------|
| `ContentScriptContext` | `wxt/dist/client/content-scripts/content-script-context.d.ts` | `main(ctx: ContentScriptContext)` |
| `ctx.addEventListener` | Same file, line 107 | `addEventListener(target, type, handler, options?: AddEventListenerOptions)` |
| `wxt:locationchange` | Same file, line 122 | `WxtWindowEventMap['wxt:locationchange'] = WxtLocationChangeEvent` |
| `WxtLocationChangeEvent` | `wxt/dist/client/content-scripts/custom-events.d.ts` | `{ newUrl: URL, oldUrl: URL }` |
| `import.meta.env.COMMAND` | `.wxt/types/globals.d.ts` line 10 | `"build" \| "serve"` |
| `browser.runtime.sendMessage` | Auto-imported via `wxt/browser` | WebExtension polyfill standard |
| `browser.runtime.onMessage.addListener` | Auto-imported via `wxt/browser` | WebExtension polyfill standard |

---

## Implementation Steps

### Step 1: `src/lib/shadow-dom.ts` (NEW, ~50 lines)

**Purpose:** Traverse shadow DOM boundaries. Needed for selector generation on web component pages.

```typescript
// Resolve deepest target from a click event, piercing shadow DOM
export function resolveDeepTarget(event: MouseEvent): Element;
// event.composedPath()[0] — works for open AND closed shadow roots
// Fallback: event.target as Element

// Build a cross-boundary selector using '>>>' notation
// Returns null if element is not inside any shadow root
export function buildShadowSelector(element: Element): string | null;
// Walk parentNode chain. When parentNode is ShadowRoot, record host.
// Build: "hostSelector >>> innerSelector"

// Query using '>>>' shadow-piercing notation
export function deepQuerySelector(selector: string): Element | null;
// Split on ' >>> ', query first segment on document,
// then .shadowRoot.querySelector for each subsequent segment

// Same but returns all matches (for uniqueness validation)
export function deepQuerySelectorAll(selector: string): Element[];
```

**No external dependencies.** `buildShadowSelector` will call into `generateSelector` from `selector-generator.ts` for the inner segment — but to avoid circular deps, it accepts the inner selector as a param or generates a basic selector inline.

**Circular dep solution:** `shadow-dom.ts` does NOT import `selector-generator.ts`. Instead, `content.ts` orchestrates: calls `resolveDeepTarget` → if element is in shadow DOM, builds the host selector and inner selector separately via `generateSelector`, then combines with `>>>`. This keeps both modules pure.

---

### Step 2: `src/lib/selector-generator.ts` (NEW, ~100 lines)

**Purpose:** Generate a stable, unique CSS selector for any DOM element.

```typescript
// Main entry point — returns most stable unique selector
export function generateSelector(element: Element): string;

// Check if an ID is dynamically generated (unstable)
export function isDynamicId(id: string): boolean;
// Reject: /[0-9a-f]{8}-/, /\d{10,}/, /react/i, /:r/, /ember/i, /^:[\w]+:$/
```

**Selector priority chain** (each validates uniqueness before returning):
1. `[data-testid="value"]` — most stable, set by developers for testing
2. `#id` — only if `isDynamicId(id)` returns `false`
3. `[aria-label="value"]` — try `tagName[aria-label="value"]` for better specificity
4. Tag + unique class combo — try single classes first (`tagName.className`), then pairs
5. `nth-child` path from `<body>` — always unique, last resort

**Internal helpers (not exported):**
- `isUniqueSelector(selector: string): boolean` — `document.querySelectorAll(selector).length === 1`
- `buildNthChildPath(element: Element): string` — walk up to `<body>`, build `body > tag:nth-child(N) > ...`
- `tryClassComboSelector(element: Element): string | null` — filter out dynamic-looking classes, try singles then pairs

**CSS selector escaping:** Use `CSS.escape()` for ID values and class names that contain special characters.

---

### Step 3: `src/lib/element-extractor.ts` (NEW, ~60 lines)

**Purpose:** Extract all DOM metadata from a clicked element into `StepElementMetadata`.

```typescript
import type { StepElementMetadata, ParentContext } from '../types/step';

// Extract full metadata from an element
export function extractElementMetadata(element: Element): StepElementMetadata;

// Extract parent context (first meaningful ancestor)
export function extractParentContext(element: Element): ParentContext | null;
// Skip BODY/HTML parents. Return null if none.
```

**Field mapping for `extractElementMetadata`:**
```
tagName:      element.tagName.toLowerCase()
id:           element.id || null
classList:    Array.from(element.classList)
ariaLabel:    element.getAttribute('aria-label')
innerText:    (element as HTMLElement).innerText?.slice(0, 200) ?? null
placeholder:  element.getAttribute('placeholder')
dataTestId:   element.getAttribute('data-testid')
boundingRect: { top, left, width, height, right, bottom } from element.getBoundingClientRect()
              (destructure into plain object — DOMRect is not serializable)
parentContext: extractParentContext(element)
```

**`extractParentContext`:** `element.parentElement` → if null or BODY/HTML, return null. Otherwise: `{ tagName: toLowerCase(), role: getAttribute('role'), ariaLabel: getAttribute('aria-label'), textSnippet: textContent?.slice(0, 100) ?? null }`.

---

### Step 4: `src/lib/annotation.ts` (NEW, ~60 lines)

**Purpose:** Apply/remove gold outline highlight on elements for screenshot annotation.

```typescript
// Apply gold outline, save original styles, return success
export function applyAnnotation(stepId: string, selector: string): boolean;
// 1. querySelector (or deepQuerySelector if '>>>' present)
// 2. Save current outline + outlineOffset
// 3. Set outline: '3px solid #FFD700', outlineOffset: '2px'
// 4. Set data-snapdoc-annotation="stepId" attribute
// 5. Store in module-level Map<string, { element, savedStyles }>

// Remove annotation, restore original styles
export function removeAnnotation(stepId: string): boolean;
// Lookup in map, restore styles, remove attribute, delete from map

// Check if an element or its ancestor has the annotation attribute
export function isAnnotationElement(element: Element): boolean;
// element.closest('[data-snapdoc-annotation]') !== null
```

**Module state:** `Map<string, { element: HTMLElement; savedStyles: { outline: string; outlineOffset: string } }>`

---

### Step 5: `src/lib/navigation-detector.ts` (NEW, ~90 lines)

**Purpose:** Detect SPA navigation via three mechanisms with deduplication.

```typescript
import type { ContentScriptContext } from 'wxt/client';

type NavigationCallback = (url: string, title: string) => void;

// Set up all detection mechanisms, return cleanup function
export function setupNavigationDetection(
  ctx: ContentScriptContext,
  onNavigate: NavigationCallback,
): () => void;
```

**Three detection mechanisms:**

1. **`wxt:locationchange`** (covers pushState/replaceState via WXT polling):
   ```
   ctx.addEventListener(window, 'wxt:locationchange', (event) => {
     reportNavigation(event.newUrl.href, document.title);
   });
   ```

2. **`popstate` + `hashchange`** (instant for back/forward and hash changes):
   ```
   ctx.addEventListener(window, 'popstate', () => { reportNavigation(...) });
   ctx.addEventListener(window, 'hashchange', () => { reportNavigation(...) });
   ```

3. **`MutationObserver`** (same-URL virtual navigations):
   - Observe `findMainContentElement()` with `{ childList: true }`
   - Debounce 300ms, compare current children to snapshot
   - If >50% of original children gone → fire navigation
   - Update snapshot

**`findMainContentElement()`:** Try in order: `<main>`, `[role="main"]`, `#app`, `#root`, `document.body`

**Deduplication:** Track `lastReportedUrl` and `lastReportedTimestamp`. Skip if same URL reported within 500ms.

**Cleanup:** The MutationObserver needs manual `disconnect()`. `ctx.addEventListener` handles its own cleanup. The returned cleanup function disconnects the observer.

---

### Step 6: `src/entrypoints/content.ts` (MODIFY existing)

**Purpose:** Orchestrate all lib modules. Handle click capture lifecycle and message passing.

```typescript
import { generateSelector } from '../lib/selector-generator';
import { extractElementMetadata } from '../lib/element-extractor';
import { setupNavigationDetection } from '../lib/navigation-detector';
import { resolveDeepTarget, buildShadowSelector } from '../lib/shadow-dom';
import { applyAnnotation, removeAnnotation, isAnnotationElement } from '../lib/annotation';
import type { CapturedStep } from '../types/step';
import type { SnapdocMessage } from '../types/messages';

export default defineContentScript({
  matches: ['<all_urls>'],
  main(ctx) {
    let captureActive = false;
    let stepIndex = 0;
    let navigationCleanup: (() => void) | null = null;

    // --- Click Handler ---
    function handleClick(event: MouseEvent): void {
      if (!captureActive) return;
      const target = resolveDeepTarget(event);
      if (!(target instanceof Element)) return;
      if (isAnnotationElement(target)) return;

      const metadata = extractElementMetadata(target);
      const shadowSelector = buildShadowSelector(target);
      const selector = shadowSelector ?? generateSelector(target);

      const step: CapturedStep = {
        id: crypto.randomUUID(),
        index: stepIndex++,
        url: window.location.href,
        pageTitle: document.title,
        timestamp: Date.now(),
        selector,
        elementMetadata: metadata,
        screenshotDataUrl: null,
        croppedScreenshotDataUrl: null,
        caption: null,
        userEditedCaption: null,
        annotationApplied: false,
      };

      sendMessage({ type: 'CLICK_CAPTURED', payload: { tabId: 0, step } });
    }

    // --- Message Listener (Background → Content) ---
    function handleMessage(message: SnapdocMessage): void {
      switch (message.type) {
        case 'START_CAPTURE': startCapture(); break;
        case 'STOP_CAPTURE': stopCapture(); break;
        case 'INJECT_ANNOTATION': {
          const ok = applyAnnotation(message.payload.stepId, message.payload.selector);
          if (ok) sendMessage({ type: 'ANNOTATION_APPLIED', payload: { stepId: message.payload.stepId } });
          break;
        }
        case 'REMOVE_ANNOTATION': {
          const ok = removeAnnotation(message.payload.stepId);
          if (ok) sendMessage({ type: 'ANNOTATION_REMOVED', payload: { stepId: message.payload.stepId } });
          break;
        }
      }
    }

    // --- Capture Mode ---
    function startCapture(): void {
      captureActive = true;
      stepIndex = 0;
      navigationCleanup = setupNavigationDetection(ctx, (url, title) => {
        sendMessage({ type: 'NAVIGATION_DETECTED', payload: { url, title, timestamp: Date.now() } });
      });
    }

    function stopCapture(): void {
      captureActive = false;
      navigationCleanup?.();
      navigationCleanup = null;
    }

    // --- Send message with error handling ---
    async function sendMessage(message: SnapdocMessage): Promise<void> {
      try {
        await browser.runtime.sendMessage(message);
      } catch (error) {
        console.warn('[Snapdoc] Message send failed (background may not be listening yet):', error);
      }
    }

    // --- Setup ---
    ctx.addEventListener(document, 'click', handleClick, { capture: true });
    browser.runtime.onMessage.addListener(handleMessage);
    ctx.onInvalidated(() => {
      browser.runtime.onMessage.removeListener(handleMessage);
    });

    // Dev-only debug helpers
    if (import.meta.env.COMMAND === 'serve') {
      (window as Record<string, unknown>).__snapdocStartCapture = startCapture;
      (window as Record<string, unknown>).__snapdocStopCapture = stopCapture;
    }

    console.log('Snapdoc content script loaded on:', window.location.href);
  },
});
```

---

## Execution Order

```
1. Create src/lib/shadow-dom.ts       (no deps)
2. Create src/lib/selector-generator.ts (no deps — shadow-dom handled by content.ts)
3. Create src/lib/element-extractor.ts  (imports types/step.ts)
4. Create src/lib/annotation.ts         (uses shadow-dom for deep selectors)
5. Create src/lib/navigation-detector.ts (imports wxt/client for ctx type)
6. Modify src/entrypoints/content.ts    (imports all above)
```

No new dependencies needed — all DOM APIs + WXT built-ins.

---

## Verification

After all files are created:

- [ ] `npx tsc --noEmit` — zero TypeScript errors
- [ ] `npm run dev` — WXT builds successfully
- [ ] Load extension in Chrome → no errors on extension card
- [ ] Open any webpage → console shows "Snapdoc content script loaded on: ..."
- [ ] In DevTools console: `window.__snapdocStartCapture()` → capture mode active
- [ ] Click any element → console shows warning about message send failure (expected — background not listening yet), but the click handler runs
- [ ] Add `console.log` temporarily to `handleClick` to verify:
  - `selector` is generated and `document.querySelector(selector)` returns the clicked element
  - `metadata` contains all fields (tagName, classList, boundingRect, etc.)
- [ ] `window.__snapdocStopCapture()` → clicks stop being captured
- [ ] Navigate within an SPA → navigation detection fires (check console)
- [ ] Browser back/forward → popstate detection fires

---

## What Phase 2 does NOT include

- No background message handler (Phase 3)
- No screenshot capture (Phase 3)
- No storage persistence (Phase 3)
- No offscreen document for cropping (Phase 3)
- No side panel UI updates (Phase 5)

The content script sends messages, but nobody listens yet. The try-catch wrapper prevents errors.
