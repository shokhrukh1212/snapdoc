# Phase 12: Pre-Publish Fixes

## Confirmed Actual Issues (from audit)

| ID | Issue | Category | Status |
|----|-------|----------|--------|
| D1 | `Toast.tsx` imports non-existent `ToastState`, never imported anywhere | Dead Code | Done |
| D2 | `DiffResultsPage.tsx` fully implemented but never mounted (orphaned) | Dead Code | Done |
| D3 | `CapturePage.tsx` destructures `navigateTo` but never uses it | Lint Noise | Done |
| F1 | Full-page editor recapture is a no-op (`onStartRecapture={() => undefined}`) | Functional Gap | Done |
| A1 | Two diverging `EditorPage` implementations (1773 vs 837 lines) | Architecture | Deferred |
| A2 | Storage-bound architecture, no in-memory cache beyond WXT items | Architecture | Deferred |
| I1 | Zero tests — no test framework, no test files, no CI | Infrastructure | Excluded |
| I2 | No error monitoring (Sentry / telemetry) | Infrastructure | Deferred |

## Scope

This phase addresses **D1, D2, D3, and F1**. Architecture items (A1, A2) and infrastructure items (I1, I2) are deferred.

---

## D1: Delete `Toast.tsx`

**Problem:** `src/entrypoints/sidepanel/components/Toast.tsx` imports `ToastState` from `../hooks/useToast`, but that type does not exist — `useToast.ts` only re-exports `useToast` from `ToastContext`. The file is never imported by any app code. The active toast system is `ToastViewport.tsx` + `ToastContext.tsx`.

**Fix:** Delete the file.

**Files:**
- DELETE `src/entrypoints/sidepanel/components/Toast.tsx`

**Verification:** `npm run build` succeeds; no remaining imports of `Toast.tsx`.

---

## D2: Delete `DiffResultsPage.tsx`

**Problem:** `src/entrypoints/sidepanel/pages/DiffResultsPage.tsx` is a 367-line standalone diff-results page that is never mounted. `sidepanel/App.tsx` routes `'diff-results'` to `<EditorPage initialMode="diff-review" />` instead.

**Fix:** Delete the file.

**Files:**
- DELETE `src/entrypoints/sidepanel/pages/DiffResultsPage.tsx`

**Verification:** `npm run build` succeeds; no remaining imports of `DiffResultsPage`.

---

## D3: Clean up unused `navigateTo` in `CapturePage.tsx`

**Problem:** `src/entrypoints/sidepanel/pages/CapturePage.tsx` destructures `navigateTo` from `useNavigation()` but never calls it. The `useNavigation` import is also only used for that destructure.

**Fix:** Remove both the unused destructure line and the corresponding import.

**Files:**
- EDIT `src/entrypoints/sidepanel/pages/CapturePage.tsx`
  - Remove `import { useNavigation } from '../context/NavigationContext';`
  - Remove `const { navigateTo } = useNavigation();`

---

## F1: Hide recapture button in full-page editor

**Problem:** `src/entrypoints/editor/components/SnapdocEditor.tsx` passes `onStartRecapture={() => undefined}` to `StepCard` in two places (regular step card and drag overlay). The full-page editor has no recapture infrastructure (no permission flow, no `RecaptureFlow` component, no message wiring). Wiring full recapture is out of scope for this phase.

**Fix:** Make `onStartRecapture` optional in `StepCard`. When it is `undefined`, suppress the recapture button/menu item. Remove the no-op prop from `SnapdocEditor` so the button is hidden in the full-page editor.

**Files:**
- EDIT `src/entrypoints/sidepanel/components/StepCard.tsx`
  - Mark `onStartRecapture` as optional (`onStartRecapture?: () => void`)
  - Conditionally render the recapture button/menu item only when the callback is provided
- EDIT `src/entrypoints/editor/components/SnapdocEditor.tsx`
  - Remove `onStartRecapture={() => undefined}` from both `StepCard` usages (lines 316 and 737)

---

## Build Validation

After all changes:

1. Run `npm run build`
2. Confirm zero TypeScript / Vite errors
3. Confirm `.output/chrome-mv3/` contains all expected files
4. Confirm no references to deleted files remain in source
