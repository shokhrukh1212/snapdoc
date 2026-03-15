# Snapdoc Chrome Extension — Implementation Plan

## Context

Snapdoc is a Chrome MV3 extension that captures browser workflows and generates step-by-step documentation. The user clicks through a web app normally; the extension captures each click, extracts DOM metadata, generates annotated screenshots, and produces a polished guide with AI captions. A CSS selector-based diff engine detects when UI changes make steps outdated.

This is a greenfield project — only documentation files exist. The user is a mid-level React/TypeScript engineer building this solo.

**Key correction:** CRXJS (originally specified) was archived June 2025. This plan uses **WXT** (wxt.dev) instead — actively maintained, Vite-based, file-based entrypoints, native MV3 side panel support. Same DX, better foundation.

---

## Folder Structure

```
snapdoc/
  package.json
  tsconfig.json
  wxt.config.ts
  tailwind.config.ts
  public/
    icon-16.png
    icon-32.png
    icon-48.png
    icon-128.png
  src/
    assets/
      tailwind.css
    types/
      step.ts                # CapturedStep, StepElementMetadata, SnapdocProject
      messages.ts            # MessageType discriminated union
      ai.ts                  # AI request/response types
    lib/
      selector-generator.ts  # CSS selector generation (~100 lines)
      element-extractor.ts   # DOM metadata extraction
      navigation-detector.ts # SPA navigation detection
      shadow-dom.ts          # Shadow DOM traversal
      annotation.ts          # Inject/remove CSS highlight
      storage.ts             # chrome.storage typed wrappers
      capture-orchestrator.ts # Capture state machine
      screenshot-cropper.ts  # Crop region computation
      ai-caption.ts          # AI API integration
      api-key-manager.ts     # API key storage
      diff-engine.ts         # Selector-based diff logic
      error-handler.ts       # Centralized error handling
      storage-cleanup.ts     # Storage quota management
      export/
        markdown-exporter.ts
        notion-exporter.ts
        notion-auth.ts
        types.ts
    entrypoints/
      background.ts          # Service worker
      content.ts             # Content script (capture mode)
      content-diff.ts        # Content script (diff mode, injected on demand)
      offscreen/
        index.html           # Offscreen document for image cropping
        main.ts
      sidepanel/
        index.html
        main.tsx
        App.tsx
        pages/
          CapturePage.tsx
          EditorPage.tsx
          ProjectLibraryPage.tsx
          SettingsPage.tsx
          DiffResultsPage.tsx
        components/
          StepCard.tsx
          StepList.tsx
          CaptureControls.tsx
          ProjectCard.tsx
          ExportMenu.tsx
          NotionAuthButton.tsx
          ApiKeySetup.tsx
          DiffStepCard.tsx
          RecaptureFlow.tsx
          ErrorBoundary.tsx
          EmptyState.tsx
          Toast.tsx
        hooks/
          useCaptureState.ts
          useProjects.ts
          useChromeStorage.ts
  store/                     # Chrome Web Store assets
    description.md
    screenshots/
```

---

## Shared Types (Defined in Phase 1, Used Everywhere)

These are the contracts between all three execution contexts.

**`src/types/step.ts`** — Core data models:

- `StepElementMetadata`: tag, id, classList, ariaLabel, innerText, placeholder, dataTestId, boundingRect, parentContext
- `CapturedStep`: id, index, url, pageTitle, timestamp, selector, elementMetadata, screenshotDataUrl, croppedScreenshotDataUrl, caption, userEditedCaption, annotationApplied
- `SnapdocProject`: id, name, createdAt, updatedAt, steps[], status ('capturing' | 'processing' | 'editing' | 'exported')

**`src/types/messages.ts`** — Discriminated union (`type` field) for type-safe message passing:

- `CLICK_CAPTURED`, `NAVIGATION_DETECTED`, `START_CAPTURE`, `STOP_CAPTURE`
- `CAPTURE_STATUS`, `SCREENSHOT_READY`
- `INJECT_ANNOTATION`, `REMOVE_ANNOTATION`, `ANNOTATION_APPLIED`, `ANNOTATION_REMOVED`
- `DIFF_CHECK_STEP`, `DIFF_CHECK_RESULT`

---

## Phase 1: Project Setup

**Goal:** Extension loads in Chrome, side panel shows "Hello Snapdoc", content script logs to console.

**Time estimate:** 3–4 hours

### Files

| File                                   | What it does                                                                                 |
| -------------------------------------- | -------------------------------------------------------------------------------------------- |
| `package.json`                         | Dependencies: react 18, wxt, tailwindcss, typescript                                         |
| `tsconfig.json`                        | `strict: true`, `noImplicitAny: true`                                                        |
| `wxt.config.ts`                        | Permissions: activeTab, storage, unlimitedStorage, tabs, sidePanel, offscreen. React plugin. |
| `tailwind.config.ts`                   | TailwindCSS config scoped to side panel                                                      |
| `src/assets/tailwind.css`              | Tailwind imports                                                                             |
| `src/entrypoints/background.ts`        | Service worker. Calls `browser.sidePanel.setPanelBehavior({ openPanelOnActionClick: true })` |
| `src/entrypoints/sidepanel/index.html` | HTML shell                                                                                   |
| `src/entrypoints/sidepanel/main.tsx`   | React mount                                                                                  |
| `src/entrypoints/sidepanel/App.tsx`    | Renders "Hello Snapdoc"                                                                      |
| `src/entrypoints/content.ts`           | `defineContentScript({ matches: ['<all_urls>'] })`, logs "Snapdoc loaded"                    |
| `src/types/step.ts`                    | Shared interfaces (above)                                                                    |
| `src/types/messages.ts`                | Message union (above)                                                                        |
| `public/icon-{16,32,48,128}.png`       | Placeholder icons                                                                            |

### Acceptance Criteria

- [ ] `npm run dev` produces a loadable extension
- [ ] Clicking the icon opens the side panel with "Hello Snapdoc"
- [ ] Any webpage shows "Snapdoc content script loaded" in console
- [ ] `chrome://extensions` shows no errors
- [ ] TypeScript compiles with zero errors

---

## Phase 2: Content Script — Click Capture + Selector Generation

**Goal:** Every click extracts DOM metadata, generates a stable CSS selector, and sends it to the service worker.

**Time estimate:** 6–8 hours

### Files

| File                             | What it does                                                                                                                                                                            |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/entrypoints/content.ts`     | Click listener (capture phase: `true`), navigation detection, annotation injection                                                                                                      |
| `src/lib/selector-generator.ts`  | Priority: data-testid > id (reject dynamic) > aria-label > unique class combo > nth-child path. ~100 lines. Validates uniqueness via `querySelectorAll`.                                |
| `src/lib/element-extractor.ts`   | Reads event.target: tag, id, classes, ariaLabel, innerText, placeholder, getBoundingClientRect(), parent context                                                                        |
| `src/lib/navigation-detector.ts` | popstate, hashchange, monkey-patch pushState/replaceState, MutationObserver (debounced 300ms, threshold: 50% of main children replaced)                                                 |
| `src/lib/shadow-dom.ts`          | Recursive `shadowRoot` traversal. Custom `>>>` notation for cross-boundary selectors. `deepQuerySelector()` function. ~50 lines.                                                        |
| `src/lib/annotation.ts`          | Inject `outline: 3px solid #FFD700` + `outlineOffset: 2px` (not `border` — no layout shift). Save/restore original styles. `data-snapdoc-annotation` attribute to prevent self-capture. |

### Key Details

- Click listener uses capture phase (`true` 3rd arg) to fire before `stopPropagation()` in target app
- Ignore clicks on `[data-snapdoc-annotation]` elements
- Dynamic ID detection: reject IDs matching `/[0-9a-f]{8}-/`, `/\d{10,}/`, or containing `react`, `:r`
- **Message flow per click:** content sends `CLICK_CAPTURED` → service worker sends `INJECT_ANNOTATION` → content applies outline, sends `ANNOTATION_APPLIED` → service worker captures screenshot → sends `REMOVE_ANNOTATION` → content restores styles

### Acceptance Criteria

- [ ] Click any element → console logs full metadata (tag, text, rect, selector)
- [ ] `document.querySelector(generatedSelector)` returns exactly the clicked element
- [ ] Shadow DOM elements are detected (test on GitHub or a site with web components)
- [ ] SPA navigation triggers `NAVIGATION_DETECTED` (test on any React SPA)
- [ ] Self-annotation clicks are ignored

---

## Phase 3: Service Worker + Screenshot Capture

**Goal:** Service worker orchestrates annotation → screenshot → crop → persist for each click. State survives worker suspension.

**Time estimate:** 8–10 hours

### Files

| File                                   | What it does                                                                                                                                                 |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `src/entrypoints/background.ts`        | Message handler, capture orchestration, `captureVisibleTab()`                                                                                                |
| `src/entrypoints/offscreen/index.html` | Offscreen document shell                                                                                                                                     |
| `src/entrypoints/offscreen/main.ts`    | Receives base64 image + crop rect + devicePixelRatio, returns cropped JPEG via Canvas                                                                        |
| `src/lib/storage.ts`                   | Typed wrappers: `getActiveSession()`, `saveActiveSession()`, `saveProject()`, `getProject()`, `listProjects()`. Key prefix: `project:{id}`, `session:active` |
| `src/lib/capture-orchestrator.ts`      | State machine: idle → capturing → processing → editing                                                                                                       |
| `src/lib/screenshot-cropper.ts`        | Compute crop rect from boundingRect + contextPadding (40px default), clamped to image bounds                                                                 |

### Key Details

- **Service worker suspension defense:** Never store state in global variables. Persist to `chrome.storage.session` after every single step. Event listeners registered synchronously at top level of `defineBackground()`.
- **`chrome.storage.session`** for active capture (survives suspension, clears on browser close). **`chrome.storage.local`** for saved projects (persists to disk).
- **Offscreen document** for cropping: service workers cannot use Canvas/Image. `chrome.offscreen.createDocument({ reasons: ['CANVAS'] })`. Only one can exist at a time — check `hasDocument()` first.
- **Screenshot format:** JPEG at 85% quality (~60-70% smaller than PNG). Device pixel ratio scaling is critical: multiply boundingRect coordinates by DPR before cropping.
- **Capture flow:** CLICK_CAPTURED received → send INJECT_ANNOTATION → wait for ANNOTATION_APPLIED → `captureVisibleTab(null, { format: 'jpeg', quality: 85 })` → send REMOVE_ANNOTATION → send to offscreen for cropping → build CapturedStep → append to session → persist → notify side panel

### Acceptance Criteria

- [ ] Click 5 elements → 5 steps in `chrome.storage.session` with full + cropped screenshots
- [ ] Cropped screenshots are centered on the clicked element with context padding
- [ ] Stop service worker via `chrome://serviceworker-internals/` mid-capture → resume clicking → no steps lost
- [ ] Saved projects persist across browser restarts
- [ ] Screenshots are ~100-300KB each (JPEG), not multi-MB PNGs

---

## Phase 4: AI Caption Generation

**Goal:** Batch all step metadata into a single Claude API call, receive structured captions.

**Time estimate:** 4–5 hours

### Files

| File                                                   | What it does                                                                             |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------- |
| `src/lib/ai-caption.ts`                                | Builds batched prompt with all steps' metadata, fetches Claude API, parses JSON response |
| `src/lib/api-key-manager.ts`                           | Store/retrieve API key from `chrome.storage.local`                                       |
| `src/types/ai.ts`                                      | Request/response types                                                                   |
| `src/entrypoints/sidepanel/components/ApiKeySetup.tsx` | API key input UI with validation                                                         |

### Key Details

- **Prompt structure:** System message defines format ("Step N: [Verb] the [element description] in [location context]"). User message contains all steps with URL, element tag, text, selector, aria-label, position, parent context.
- **Response format:** JSON `{ "captions": ["Step 1: ...", "Step 2: ..."] }`
- **Fallback without API key:** Generate basic local captions: `"Step N: Click the ${tagName} '${innerText.slice(0, 30)}'"` — lets users try the extension before entering a key.
- **Error handling:** Retry 2x with exponential backoff (1s, 3s). Respect 429 `retry-after`. Surface errors to side panel UI.

### Acceptance Criteria

- [ ] 10 steps → captions generated within 5–15 seconds
- [ ] Captions reference actual element text/labels, not generic "click here"
- [ ] No API key → basic fallback captions generated locally
- [ ] Network error → user-friendly error in side panel
- [ ] API key persists across browser restarts

---

## Phase 5: Side Panel Editor UI

**Goal:** Full React UI for capture controls, step review/editing, project management.

**Time estimate:** 12–16 hours

### Files

| File                             | What it does                                                                                              |
| -------------------------------- | --------------------------------------------------------------------------------------------------------- | -------- | --------- | ----------- |
| `App.tsx`                        | State-based router: `'capture'                                                                            | 'editor' | 'library' | 'settings'` |
| `pages/CapturePage.tsx`          | Start/Stop button, live step counter                                                                      |
| `pages/EditorPage.tsx`           | Step list with screenshots, captions, export controls                                                     |
| `pages/ProjectLibraryPage.tsx`   | Saved projects list                                                                                       |
| `pages/SettingsPage.tsx`         | API key, preferences                                                                                      |
| `components/StepCard.tsx`        | Screenshot thumbnail + caption + edit/delete. Click toggles caption between `<p>` and `<textarea>`.       |
| `components/StepList.tsx`        | Ordered StepCards with drag-and-drop (`@dnd-kit/core` + `@dnd-kit/sortable`)                              |
| `components/CaptureControls.tsx` | Start/Stop toggle, step counter badge                                                                     |
| `components/ProjectCard.tsx`     | Project preview for library                                                                               |
| `components/ExportMenu.tsx`      | Format selector (Markdown, Notion)                                                                        |
| `hooks/useChromeStorage.ts`      | Reactive hook: reads initial value, subscribes to `chrome.storage.onChanged`, returns `[value, setValue]` |
| `hooks/useCaptureState.ts`       | Wraps `useChromeStorage` for capture session state                                                        |
| `hooks/useProjects.ts`           | CRUD for projects via storage                                                                             |

### Key Details

- **Side panel width:** 320–400px. All UI designed for narrow layout. Screenshots render full-width. Captions below, not beside.
- **Reactive storage:** Side panel subscribes to `chrome.storage.onChanged`. Service worker writes state → side panel reacts. No direct message passing needed for state sync.
- **Caption editing:** Edit saves to `userEditedCaption`, preserving original AI `caption` for revert.
- **Step deletion:** Remove, re-index, persist. Toast with "Undo" for 5 seconds.
- **No React Router needed.** Simple `useState<View>` for navigation.

### Acceptance Criteria

- [ ] Side panel shows project library (empty state prompt for new users)
- [ ] "New Capture" → capture page with Start/Stop
- [ ] Step counter increments in real-time during capture
- [ ] Editor shows steps with screenshots and captions
- [ ] Caption editing persists after closing/reopening side panel
- [ ] Drag-and-drop reorder works
- [ ] Delete with undo works
- [ ] Save project → appears in library
- [ ] No horizontal scrolling in 320–400px width

---

## Phase 6: Export Pipeline

**Goal:** Export to Markdown (file download) and Notion (API).

**Time estimate:** 8–10 hours

### Files

| File                                  | What it does                                                                       |
| ------------------------------------- | ---------------------------------------------------------------------------------- |
| `src/lib/export/markdown-exporter.ts` | Generates `.md` with `# Project Name`, `## Step N: caption`, `![Step N](data:...)` |
| `src/lib/export/notion-exporter.ts`   | Creates Notion page via API with numbered_list_item blocks + image blocks          |
| `src/lib/export/notion-auth.ts`       | OAuth 2.0 via `chrome.identity.launchWebAuthFlow()`                                |
| `src/lib/export/types.ts`             | Export types                                                                       |
| `components/ExportMenu.tsx`           | Export UI with progress indicator                                                  |
| `components/NotionAuthButton.tsx`     | OAuth connect/disconnect                                                           |

### Key Details

- **Markdown download:** Convert to Blob → `URL.createObjectURL()` → dynamic `<a>` with `download` attribute. Alternative: JSZip with `.md` + `images/` folder.
- **Notion OAuth:** Redirect URI: `https://<extension-id>.chromiumapp.org/notion-callback`. Exchange code for token, store in `chrome.storage.local`.
- **Notion images:** Notion API accepts external URLs, not base64. Options: (a) upload to temporary host (R2/S3), (b) skip images in MVP and add later. Recommend option (a) with a simple endpoint.

### Acceptance Criteria

- [ ] "Export to Markdown" downloads a `.md` file with all steps and inline images
- [ ] Markdown renders correctly in a viewer
- [ ] Notion OAuth connects successfully
- [ ] "Export to Notion" creates a formatted page with numbered steps
- [ ] Export progress indicator shows during operation
- [ ] Errors show user-friendly messages

---

## Phase 7: Diff Engine

**Goal:** Check saved projects for outdated steps via CSS selector comparison. Re-capture only changed steps.

**Time estimate:** 8–10 hours

### Files

| File                              | What it does                                                                                     |
| --------------------------------- | ------------------------------------------------------------------------------------------------ |
| `src/lib/diff-engine.ts`          | Groups steps by URL, navigates, queries selectors, compares text/position/existence              |
| `src/entrypoints/content-diff.ts` | Injected on demand via `chrome.scripting.executeScript`. Runs querySelector, returns DiffResult. |
| `pages/DiffResultsPage.tsx`       | Shows steps with status badges: green (unchanged), yellow (changed), red (removed)               |
| `components/DiffStepCard.tsx`     | Step card with diff status                                                                       |
| `components/RecaptureFlow.tsx`    | Selective re-capture for changed steps only                                                      |

### Key Details

- **Diff check per step:** `querySelector(selector)` → null = removed, text differs = label changed, position differs (>50px threshold) = layout changed, all match = unchanged
- **URL grouping:** Navigate to each unique URL once, check all steps on that page in one pass
- **Login detection:** If >50% of selectors on a page return null, warn "This page may require login"
- **Re-capture:** Enter selective capture mode → navigate to each changed step's URL → user clicks replacement element → new screenshot + metadata replaces old step → regenerate AI captions for changed steps only

### Acceptance Criteria

- [ ] "Check for Changes" on 10 steps completes within 30 seconds
- [ ] Unchanged steps show green
- [ ] Modified elements (edit DOM to simulate) show yellow
- [ ] Removed elements show red
- [ ] Re-capture targets only changed steps
- [ ] After re-capture + re-check, all steps show green

---

## Phase 8: Polish + Chrome Web Store Submission

**Goal:** Edge cases, error handling, performance, store submission.

**Time estimate:** 10–14 hours

### Edge Cases to Handle

- **iframes:** Set `all_frames: true` in content script config. Include frame ID in messages.
- **Chrome internal pages:** Detect `chrome://`, `chrome-extension://`, `file://` → show "Cannot capture on this page"
- **Rapid clicks:** Debounce 300ms. Two clicks within 300ms → take the second.
- **Off-screen elements:** If element is off-viewport, `scrollIntoView({ block: 'center' })` before annotating
- **Disappearing elements (modals/dropdowns):** Capture via `requestAnimationFrame` before DOM updates from the click

### Files

| File                           | What it does                                 |
| ------------------------------ | -------------------------------------------- |
| `components/ErrorBoundary.tsx` | React error boundary                         |
| `components/EmptyState.tsx`    | Empty state messaging                        |
| `components/Toast.tsx`         | Success/error feedback                       |
| `src/lib/error-handler.ts`     | Centralized error handling                   |
| `src/lib/storage-cleanup.ts`   | Warn at 100MB, offer export + delete         |
| `store/` assets                | Icons, screenshots, description, promo tiles |

### Acceptance Criteria

- [ ] No uncaught errors in any console across edge cases
- [ ] Production build (`npm run build`) loads cleanly
- [ ] Extension size < 5MB
- [ ] End-to-end: capture 15-step workflow → edit captions → export Markdown → verify quality

---

## Timeline Summary

| Phase                           | Hours      | Days (4h/day)  |
| ------------------------------- | ---------- | -------------- |
| 1. Project Setup                | 3–4h       | 1 day          |
| 2. Content Script               | 6–8h       | 2 days         |
| 3. Service Worker + Screenshots | 8–10h      | 2–3 days       |
| 4. AI Captions                  | 4–5h       | 1–2 days       |
| 5. Side Panel Editor            | 12–16h     | 3–4 days       |
| 6. Export Pipeline              | 8–10h      | 2–3 days       |
| 7. Diff Engine                  | 8–10h      | 2–3 days       |
| 8. Polish + Store               | 10–14h     | 3–4 days       |
| **Total**                       | **59–77h** | **16–22 days** |

---

## Key Architectural Decisions

1. **WXT over CRXJS** — CRXJS archived June 2025. WXT is actively maintained, same Vite DX.
2. **`chrome.storage.session`** for active capture (survives worker suspension), **`.local`** for saved projects (persists to disk).
3. **Offscreen document** for image cropping — service workers can't use Canvas/Image.
4. **JPEG 85%** instead of PNG — 60-70% smaller, imperceptible quality loss for UI screenshots.
5. **CSS `outline`** for annotations — no layout shift (unlike `border`).
6. **Discriminated union messages** — exhaustive switch statements, compile-time safety across 3 contexts.
7. **Capture-phase click listener** (`true` 3rd arg) — fires before any `stopPropagation()` in the target app.

## Verification Plan

After each phase, load the extension in Chrome and verify acceptance criteria. The ultimate end-to-end test:

1. Install extension from production build
2. Open a real web app (e.g., GitHub Settings, Notion, any SaaS tool)
3. Start capture → click through 10-15 steps → stop capture
4. Verify screenshots have yellow highlights on correct elements
5. Verify AI captions reference actual element labels
6. Edit 2 captions, delete 1 step, reorder 2 steps
7. Export to Markdown → open in viewer → verify formatting
8. Save project → close browser → reopen → project is in library
9. Manually change a UI element → "Check for Changes" → verify correct diff
10. Re-capture changed step → re-export → verify update
