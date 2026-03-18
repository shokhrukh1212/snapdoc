# Phase 8: Polish, Stability, and Chrome Web Store Readiness

## Context

Phases 1-7 are complete. Snapdoc is a Chrome MV3 extension with capture, screenshot cropping, AI captions, side panel editing, Markdown and Notion export, a CSS selector-based diff engine, and per-step re-capture. Phase 8 focuses on production hardening: packaged Markdown export, stabilization of the documented Phase 7 diff bug, runtime error handling, storage resilience, and Chrome Web Store submission readiness.

**Branch:** `codex/phase-8-polish`
**Scope:** Finish the missing Phase 8 platform work without changing the core product flow. Preserve the Chrome MV3 architecture described in `snapdoc_technical_implementation.md` and `claude.md`.

## Key Decisions

| Decision | Rationale |
|----------|-----------|
| Packaged Markdown export ships as a single downloadable archive | The current inline-base64 `.md` export is too heavy and is incompatible with some Markdown viewers. A package containing `guide.md` plus an `images/` folder matches the documented future direction and keeps the export portable. |
| Diff bug resolution is required scope, but the task plan stays outcome-focused | `claude.md` documents the known regression and asks that it be included in Phase 8 without prescribing the fix mechanics in the plan. |
| Phase 8 hardening stays inside the current architecture | No desktop app pivot, no new export targets, and no major workflow redesign. This phase improves reliability and submission readiness of the existing Chrome extension. |
| Chrome Web Store work means repo-local readiness assets and validation | The implementation should prepare icons, screenshots, metadata, and submission-ready build state. The actual store submission remains a manual release step. |

## Implementation Steps

### Step 1: Shared Runtime Hardening

Update the extension runtime to handle failures and unsupported contexts explicitly.

**Files:**
- `src/entrypoints/sidepanel/App.tsx`
- `src/entrypoints/sidepanel/components/ErrorBoundary.tsx` (new)
- `src/entrypoints/background.ts`
- `src/entrypoints/content.ts`
- `src/types/messages.ts`

**Changes:**
- Add an app-level React error boundary around the side panel routes.
- Centralize unsupported-page detection for capture/diff flows and surface clear user-facing error messages instead of silent failures.
- Ensure restricted page types such as `chrome://*`, `chrome-extension://*`, Chrome Web Store pages, and `file://*` are rejected cleanly before capture or diff starts.
- Align background/content-side status messaging so failures are visible in the side panel and do not leave capture sessions stuck.

### Step 2: Packaged Markdown Export

Replace the current raw `.md` download with a packaged Markdown archive.

**Files:**
- `src/lib/export/markdown-exporter.ts`
- `src/lib/export/types.ts`
- `src/entrypoints/sidepanel/components/ExportMenu.tsx`

**Changes:**
- Generate `guide.md` with relative image references instead of inline `data:` URLs.
- Package the Markdown file plus a sibling `images/` folder into one downloadable archive.
- Keep step order, edited captions, and re-captured screenshots reflected correctly in the export output.
- Update export messages and labels to describe the packaged Markdown result accurately.

### Step 3: Diff Engine Stabilization

Fix the confirmed Phase 7 regression and improve debugging visibility for selector checks.

**Files:**
- `src/lib/diff-engine.ts`
- `src/types/diff.ts`
- `src/entrypoints/sidepanel/pages/DiffResultsPage.tsx`
- `src/entrypoints/sidepanel/components/DiffStepCard.tsx`

**Changes:**
- Make the known fixture repro from `claude.md` pass reliably: only the changed Save Draft button is flagged as changed after the fixture edit.
- Reduce false positives from selector drift and layout noise.
- Add enough per-step diagnostics to validate which element was actually matched during a diff check.
- Keep re-capture intact and ensure a successful re-capture can return the step to a clean diff state.

### Step 4: Storage Resilience and Cleanup UX

Add visibility and recovery paths for large local project libraries.

**Files:**
- `src/lib/storage.ts`
- `src/lib/storage-cleanup.ts` (new)
- `src/entrypoints/sidepanel/pages/ProjectLibraryPage.tsx`
- `src/entrypoints/sidepanel/components/Toast.tsx`

**Changes:**
- Estimate storage usage and expose warning thresholds for large screenshot-heavy libraries.
- Provide a cleanup/export guidance path instead of allowing silent quota issues.
- Surface storage pressure in the library/settings experience without interrupting normal editing.

### Step 5: Chrome Web Store Readiness

Prepare the extension for production packaging and submission.

**Files:**
- `wxt.config.ts`
- `store/` assets and listing copy (new directory if missing)
- production icon assets

**Changes:**
- Ensure manifest metadata, permissions, and icons are production-ready.
- Add Chrome Web Store submission assets and listing copy to the repo.
- Validate build output size and final install behavior.

## Execution Order

1. Land shared runtime hardening first so export and diff changes can reuse the same error/state behavior.
2. Replace the Markdown export pipeline and update the export UI.
3. Stabilize the diff engine and diff results UX.
4. Add storage usage warnings and cleanup guidance.
5. Finish with Chrome Web Store readiness assets and a production validation pass.

## Verification Criteria

- [ ] Side panel is wrapped in an error boundary and runtime failures produce clear UI feedback instead of blank/crashed views.
- [ ] Attempting capture or diff on unsupported Chrome pages fails gracefully with explicit messaging.
- [ ] Markdown export downloads a packaged artifact containing `guide.md` and an `images/` folder with local image references.
- [ ] Exported Markdown renders correctly in a Markdown viewer and does not include inline `data:` image URLs.
- [ ] The exact diff fixture repro from `claude.md` reports 1 changed step and 2 unchanged steps after only changing `Save Draft` to `Save Draft Now`.
- [ ] Re-capturing a changed step followed by re-running the diff returns the step to `unchanged`.
- [ ] Large local libraries surface storage pressure guidance instead of failing silently.
- [ ] Production build completes cleanly and the packaged extension is ready for Chrome Web Store submission.

## Manual Verification Scenarios

1. Capture a 10-15 step workflow, edit captions, export packaged Markdown, and open `guide.md` in a Markdown viewer.
2. Reproduce the documented Phase 7 diff bug on the local fixture and confirm the stabilized result.
3. Re-capture one changed step, re-run diff, and export again to confirm end-to-end consistency.
4. Attempt to use Snapdoc on restricted page types and confirm clear unsupported-page handling.
5. Build the production extension and verify the final package, icons, and store assets are present.
