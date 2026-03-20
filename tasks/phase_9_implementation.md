# Phase 9: Launch Readiness Audit

## Context

Phases 1-8 established the working Chrome MV3 extension: capture, cropping, AI captions, side panel editing, Markdown export, Notion export, selector-based diffing, and re-capture. Phase 9 is the launch-readiness pass driven directly by `snapdoc_audit.md`.

This phase is not another general polish sweep. It is the pre-launch product hardening pass that closes the gap between “working prototype” and “Chrome Web Store-ready product.” Every change in this plan maps back to a specific audit issue or recommendation.

**Scope anchor:** Follow `snapdoc_audit.md` line by line.

**Launch decisions locked for this phase:**
- Snapdoc is the full-page editor product. The side panel is the launcher only.
- After capture, Snapdoc always redirects into the full-page editor.
- Clicking a guide in the library always opens the full-page editor.
- Ship Notion export only if it includes screenshots and has a recovery path when image export fails.
- Keep the Chrome extension architecture. Do not introduce a desktop app path.
- Do not add new real export targets beyond Markdown and Notion.
- Keep “coming soon” messaging minimal so the UI does not feel fake or over-promised.

## Key Decisions

| Decision | Rationale |
|----------|-----------|
| Full-page editor is the product, not an auxiliary workspace | The side panel is good for capture control and launch entry, but it is the wrong surface for serious editing, screenshot review, diff review, and export. |
| The side panel is a launcher, not a workspace | Keeping editing split across two equal surfaces would make the product feel fragmented. |
| Caption quality is treated as a deterministic subsystem with rejection rules | Caption quality is a core product promise and cannot remain “best effort” AI output. |
| Notion export must include screenshots and a recovery path | Text-only Notion is a launch blocker, but failed image export must not dead-end the user. |
| `<all_urls>` host permissions are removed from the launch manifest | Broad host permissions are a trust and review risk. |
| Diff permissions are requested at the moment of use per guide domain | Reducing permissions without a domain request flow would silently break diffing and destroy trust. |
| Performance guardrails are launch scope | The full-page editor, screenshot-heavy guides, diff review, and lightbox add real rendering pressure. |
| Trust copy uses the same exact wording everywhere | Inconsistent trust language creates confusion and weakens credibility. |
| The editor must stay visually calm | Phase 9 adds capability, but the product cannot turn into a bloated interface. |

## Implementation Steps

### Step 1: Make the full-page editor the primary product surface

Create a dedicated extension page for the primary editing experience and route all meaningful guide work there.

**Files:**
- `src/entrypoints/editor/index.html` (new)
- `src/entrypoints/editor/main.tsx` (new)
- `src/entrypoints/editor/App.tsx` (new or thin wrapper)
- shared editor/diff workspace components extracted from the current side panel pages
- `src/entrypoints/sidepanel/pages/CapturePage.tsx`
- `src/entrypoints/sidepanel/pages/ProjectLibraryPage.tsx`
- `src/entrypoints/background.ts`
- navigation helpers as needed

**Changes:**
- Add a standalone extension editor entrypoint.
- Open the full-page editor automatically when a project is created after capture stop.
- Open existing guides from the library in the full-page editor instead of the side panel.
- Remove the mental model of “side panel workspace plus extra editor.”
- Treat the side panel as:
  - launcher
  - capture controller
  - status surface
  - settings entry point
- Treat the full-page editor as:
  - the main review surface
  - the main editing surface
  - the main diff surface
  - the main export surface
- Use the persisted storage layer as the single source of truth across:
  - side panel
  - full-page editor
  - background service worker
- Ensure the full-page editor always rehydrates from storage instead of assuming in-memory state continuity.
- Prevent state drift between surfaces by treating storage writes as authoritative and UI state as derived.
- Add quick `Back to Library` navigation from the full-page editor.
- Preserve the side panel library scroll position when opening a guide and returning to the library.
- Reuse shared editor logic/components so behavior stays consistent without duplicating stateful workflows.

**Acceptance target:**
- Stop capture on a real workflow and Snapdoc opens a dedicated editor tab for the new guide every time.
- Clicking a guide in the side panel library always opens the full-page editor.

### Step 2: Fix guide naming, library findability, and delete safety

Replace machine-generated guide names with human-readable names and make the library usable beyond a handful of projects.

**Files:**
- `src/lib/capture-orchestrator.ts`
- `src/lib/storage.ts`
- `src/types/step.ts` only if new display metadata is needed
- `src/entrypoints/sidepanel/hooks/useProjects.ts`
- `src/entrypoints/sidepanel/pages/ProjectLibraryPage.tsx`
- `src/entrypoints/sidepanel/components/ProjectCard.tsx`
- full-page editor header/title component
- modal/dialog component(s) if introduced

**Changes:**
- Generate project names from the first captured page title when meaningful.
- Fall back to hostname-based naming when page title is empty, generic, or low quality.
- Show source domain as a subtitle in the library and editor.
- Add inline rename from the editor title area.
- Add library search by guide title and domain.
- Preserve sort by `updatedAt`.
- Add delete confirmation before removing a guide.
- Keep the existing undo toast as a secondary recovery mechanism, not the only protection.
- Auto-migrate old legacy names that still match the `Guide <ISO timestamp>` pattern.

**Acceptance target:**
- New guides never show raw ISO timestamps by default.
- Existing legacy guides are renamed safely without affecting already custom-renamed guides.

### Step 3: Replace wasted capture instructions with onboarding and trust UX

Turn the capture screen into a launch-ready first-run experience with trust signals and consistent wording.

**Files:**
- `src/entrypoints/sidepanel/pages/CapturePage.tsx`
- `src/entrypoints/sidepanel/components/CaptureControls.tsx`
- onboarding/trust components as needed
- local storage/preferences item for first-run dismissal
- `src/entrypoints/sidepanel/pages/SettingsPage.tsx`

**Changes:**
- Replace the always-visible “How it works” block with one-time onboarding.
- First-run onboarding content:
  - Start
  - Perform
  - Review
- Add one simple visual cue to onboarding, such as a small illustration or lightweight animation, to improve comprehension without turning onboarding into a tutorial.
- Add “Don’t show again” persistence.
- During normal use, show only compact inline helper text under the main controls.
- Add trust copy directly under the capture CTA.
- Use the exact same trust sentences everywhere Snapdoc explains capture behavior:
  - “Only captures when you click Start.”
  - “No background recording.”
  - “Your guide data stays local unless you export it or use AI captions.”
- Add a `Privacy & Permissions` section in Settings with plain-language explanations for:
  - tabs / active tab access
  - storage
  - screenshot capture
  - Notion auth
  - AI caption data handling
- When capture starts, show a temporary on-page overlay tooltip such as `Snapdoc is capturing your actions` so the user gets immediate feedback in the actual page context.

**Acceptance target:**
- First-time users see the 3-step onboarding once.
- Returning users see a compact capture experience instead of a large instructional card.
- Product, settings, store, and privacy copy all use the same trust wording.

### Step 4: Add live capture feedback and extension badge state

Make capture state visible even when the user leaves the side panel.

**Files:**
- `src/entrypoints/background.ts`
- `src/entrypoints/sidepanel/hooks/useCaptureState.ts`
- `src/entrypoints/sidepanel/components/CaptureControls.tsx`
- capture status UI components as needed
- content script overlay UI if separated

**Changes:**
- Set `chrome.action.setBadgeText({ text: 'REC' })` with a red badge while capture is active.
- Clear the badge on stop, error, cancel, and re-capture completion.
- Rehydrate badge state correctly if the service worker wakes during an active session.
- Add live step counter prominence in the capture status card using copy like `Captured 5 steps`.
- Update the counter live and add a subtle increment animation so capture feedback feels active instead of static.
- Add a rolling feed of the last 2-3 captured actions based on saved step metadata.
- Only show meaningful actions in that feed:
  - clicks
  - inputs
  - navigations
- Do not show noise such as scrolls, hovers, or minor DOM churn.
- Improve capture/loading/success messaging for:
  - starting capture
  - stopping capture
  - processing screenshots
  - generating captions

**Acceptance target:**
- Users can tell capture is active from the browser toolbar alone.
- Users also get immediate confirmation in the page they are interacting with.

### Step 5: Tighten caption quality with measurable guardrails

Fix the awkward caption quality that weakens the core value proposition and treat caption generation as a deterministic system.

**Files:**
- `src/lib/ai-caption.ts`
- `src/types/ai.ts` if needed
- full-page editor action bar / controls
- caption-related confirmation modal if introduced
- `src/types/step.ts` if step-type metadata is persisted

**Changes:**
- Strengthen the AI system prompt so every caption starts with an imperative verb.
- Enforce the output shape as:
  - verb + target + context when needed
  - example: `Click Save Draft Now`
- Explicitly forbid weak/passive verbs like:
  - Observe
  - Explore
  - Notice
- Add caption normalization and validation after model output:
  - allow at most 2 regeneration attempts for rejected AI captions
  - strip duplicated `Step N:` prefixes
  - strip selector-like artifacts
  - strip malformed numbering
  - reject captions longer than 12 words
  - reject captions containing UI noise such as IDs, selector fragments, fixture text, test text, or implementation labels
  - reject captions that start with weak verbs
  - reject obviously low-quality phrasing
- When a caption fails validation, regenerate within the capped retry count or replace it with deterministic fallback output.
- Improve fallback caption generation so it uses better verbs from element type/context instead of always “Click”.
- Add step-type classification for perceived intelligence and better caption behavior:
  - Click
  - Input
  - Navigate
- Surface the step type in the editor UI in a low-noise way.
- Add confirmation before `Regenerate Captions` because it overwrites manual edits.

**Acceptance target:**
- Captions consistently read like instructions, not commentary or debug output.
- Invalid captions are rejected and replaced before they reach the user.

### Step 6: Upgrade screenshot review with lightbox, performance guardrails, and calmer UI

Make the product feel intentionally visual instead of compressed and placeholder-like without turning the editor into a heavy or noisy interface.

**Files:**
- shared step card component(s)
- full-page editor step list
- diff result card(s)
- screenshot lightbox/modal component (new)
- `src/entrypoints/sidepanel/components/EmptyState.tsx`

**Changes:**
- Add click-to-zoom screenshot lightbox in editor and diff review.
- Ensure screenshots open large enough for actual review.
- Add keyboard support to the lightbox:
  - `Escape` closes
  - left/right arrow keys move to previous/next step image
- Lazy load screenshots in lists so larger guides do not block rendering.
- Virtualize or window the step list once a guide crosses the large-guide threshold, starting at more than 10 steps.
- Add small interaction polish:
  - hover states
  - open/close feedback
  - lightweight transitions
- Redesign empty states with:
  - icon or illustration
  - clearer value-oriented copy
  - direct CTA to start capture
- Remove the current placeholder-like dashed-box feel.
- Keep the editor visually calm:
  - one primary action per major screen state
  - avoid stacking competing controls at the top level
  - keep metadata and secondary actions quieter than the main task flow

**Acceptance target:**
- A user can inspect any captured screenshot without squinting.
- Large guides remain responsive instead of degrading into a heavy scrolling page.

### Step 6A: Harden screenshot storage strategy

Make screenshot-heavy guides viable without creating quota, memory, or scrolling problems.

**Files:**
- screenshot capture/cropping pipeline
- storage helpers
- export pipeline code that reads stored images
- storage diagnostics UI if thresholds need updates

**Changes:**
- Compress stored screenshots more aggressively, preferring WebP when the extension pipeline/browser support path is reliable.
- Cap stored screenshot resolution to a launch-safe ceiling so captures do not grow indefinitely with viewport size.
- Verify that stored images still preserve enough fidelity for:
  - editor review
  - diff support
  - Markdown export
  - Notion export
- Keep the current storage-pressure visibility and use this phase to prevent obvious bloat regressions.
- Leave richer retention/cleanup policy as future work, but structure storage decisions so a cleanup policy can be added later without a schema rewrite.

**Acceptance target:**
- Screenshot-heavy guides remain usable without obvious storage bloat or export degradation.

### Step 7: Make “Check for Changes” explicit, actionable, and permission-safe

Clarify what the diff engine does, request missing access at the moment of use, and show exactly what changed.

**Files:**
- `src/lib/diff-engine.ts`
- `src/types/diff.ts`
- `src/entrypoints/sidepanel/components/DiffStepCard.tsx`
- full-page diff review page/components
- editor action area

**Changes:**
- Add helper text next to the trigger explaining that Snapdoc compares saved steps against the current UI.
- Improve loading text during diff checks.
- Before running a diff, request permission for each required guide origin that is not already granted.
- Show inline pre-copy before the browser permission prompt, for example:
  - `To check for changes on this site, Snapdoc needs temporary access to example.com`
- If the user declines permission for a required domain, stop that part of the diff explicitly and show why.
- Extend diff result diagnostics to support user-facing change summaries:
  - text changed from X to Y
  - moved from A to B
  - element no longer found
- Render this as concise `was -> now` context in the UI.
- Add visual diff highlighting where feasible:
  - red box for the previous target region
  - green box for the current target region
- Use this screenshot-level highlighting to make diffs feel visually intelligible, not just textually described.
- Only show screenshot-level highlight overlays when alignment confidence is high.
- If highlight confidence is low or coordinate mapping is ambiguous, fall back to text-only diff presentation rather than drawing misleading boxes.
- Improve summary counts language so users understand the review outcome.
- Preserve selective re-capture flow and ensure improved diagnostics still map cleanly to each step.

**Acceptance target:**
- A changed step tells the user what changed, not only that something changed.
- Diff checks do not silently fail because of missing site permission.

### Step 8: Rebuild export UX for launch quality

Make export feel intentional and professional instead of narrow and incomplete.

**Files:**
- `src/entrypoints/.../components/ExportMenu.tsx` or replacement export chooser
- full-page editor export controls
- shared export option components
- `src/lib/export/types.ts`

**Changes:**
- Add a one-click primary export action for the fastest path:
  - default to `Export to Markdown` initially or the last-used export after the first successful export
- Keep the chooser/dropdown as the secondary path for other export options.
- Rename the action to `Export / Share`.
- Replace the current tiny dropdown with a richer chooser suitable for launch.
- Group export options into:
  - Quick export
  - More integrations coming soon
- Add helper text under each option.
- Keep only the actually working exports interactive.
- Keep “coming soon” exposure minimal:
  - either show at most 2-3 explicit future integrations
  - or collapse them into one calm “More integrations coming soon” section if the explicit list feels too promotional
- Improve success/error toasts for export outcomes.
- Add explicit progress states during async export operations, such as:
  - `Preparing export...`
  - `Uploading images to Notion...`
  - `Finalizing export...`
- Add explicit completion confirmation such as `Export complete`.

**Acceptance target:**
- Export UI communicates exactly what works now and what is planned next without feeling fake.

### Step 9: Improve Markdown export structure and formatting

Bring exported Markdown up to the level expected from a polished documentation product.

**Files:**
- `src/lib/export/markdown-exporter.ts`

**Changes:**
- Keep the packaged zip export format introduced in Phase 8.
- Improve `guide.md` formatting with:
  - title
  - metadata header
  - generated date
  - source domain summary
  - step count
  - short intro
  - separators between steps
- Remove the raw, awkward `URL:` line dump style.
- Present source links more cleanly inside each step section.
- Add lightweight step grouping when the workflow context changes significantly, such as page/title transitions.
- Preserve edited captions and re-captured images.

**Acceptance target:**
- Exported Markdown looks like a polished guide, not an internal debug artifact.

### Step 10: Make Notion export launch-ready with screenshots and recovery paths

Replace the current text-only Notion export with real image-capable output and prevent export failure from becoming a dead end.

**Files:**
- `src/lib/export/notion-exporter.ts`
- `src/lib/export/notion-auth.ts` only if auth scopes/flow need adjustment
- export UI copy
- settings/help copy if needed

**Changes:**
- Remove the current “image support coming soon” behavior.
- Implement screenshot upload and image block creation for Notion pages.
- Export each step with:
  - caption
  - screenshot
  - source URL/context
- Keep export messaging explicit and user-friendly.
- If an image upload sub-step fails:
  - show a clear export error
  - allow retry
  - offer Markdown package download as the recovery path
- Do not silently degrade to a misleading text-only Notion export.

**Acceptance target:**
- A Notion export is a useful step-by-step guide with screenshots, not a bulleted text list.
- A failed Notion image upload does not trap the user in a dead end.

### Step 11: Reduce permission risk and sensitive-page failure modes

Align the extension with launch-safe permissions and explicit user trust while keeping diff reliable.

**Files:**
- `wxt.config.ts`
- capture/diff startup logic in background/content flow
- settings/privacy copy
- store listing docs

**Changes:**
- Remove broad `<all_urls>` host permissions from the production manifest.
- Shift capture access toward `activeTab` and explicit contextual permission requests where needed.
- Make the diff permission request part of the visible user flow instead of a hidden technical prerequisite.
- Keep unsupported page handling explicit for:
  - `chrome://`
  - `chrome-extension://`
  - Chrome Web Store pages
  - `file://`
  - other blocked/sensitive contexts
- Ensure failures surface as readable product messages, not console-only issues.

**Acceptance target:**
- The launch manifest does not over-request access relative to the feature set.
- The diff engine remains reliable after permission scope is reduced.

### Step 12: Launch trust assets and store-readiness updates

Finish the non-code launch materials that the audit treats as real product requirements.

**Files:**
- `store/description.md`
- `store/submission_checklist.md`
- privacy policy source file(s) in repo if added
- screenshot shot-list doc if added
- settings copy and in-product trust copy

**Changes:**
- Update store description to match the launch product accurately.
- Add or update privacy disclosure copy covering:
  - what is captured
  - when capture happens
  - what stays local
  - what goes to AI services
  - what goes to Notion during export
- Add a concrete Chrome Web Store screenshot/content checklist using real SaaS examples rather than test fixtures.
- Ensure launch copy is consistent across:
  - in-product trust text
  - settings/privacy
  - store listing
  - privacy policy
- Use the same exact trust sentences in all of those surfaces.

**Acceptance target:**
- Repo-local launch assets are ready for Chrome Web Store submission and match actual product behavior.

## Execution Order

1. Make the full-page editor the primary product surface.
2. Fix guide naming, rename flow, library search, and delete confirmation.
3. Replace capture instructions with onboarding and trust UX.
4. Add live capture feedback and `REC` badge state management.
5. Tighten caption quality with deterministic guardrails.
6. Add screenshot lightbox, lazy loading, list virtualization, and calmer editor hierarchy.
7. Improve diff explanation, permission flow, and actionable result summaries.
8. Rebuild export UX around `Export / Share`.
9. Upgrade Markdown export formatting.
10. Rebuild Notion export with screenshots plus retry/fallback behavior.
11. Reduce manifest permission scope and harden sensitive-page flows without breaking diff.
12. Finish privacy/store assets and run launch verification.

## Verification Criteria

- [ ] Stopping a capture opens a full-page editor for the created guide every time.
- [ ] The full-page editor is the primary product surface; the side panel never becomes the main editing workspace.
- [ ] Storage is the single source of truth across side panel, full-page editor, and background service worker.
- [ ] The full-page editor always rehydrates from storage instead of relying on transient in-memory state.
- [ ] Newly created guides are auto-named with a human-readable title instead of an ISO timestamp.
- [ ] Existing legacy timestamp-named guides are migrated safely without overwriting custom names.
- [ ] Library search filters guides by title and domain while preserving last-modified ordering.
- [ ] Deleting a guide requires explicit confirmation.
- [ ] First-run onboarding appears once and can be dismissed permanently.
- [ ] Capture screen shows trust copy explaining active-only capture and no background recording.
- [ ] Extension badge shows `REC` during capture and clears reliably on stop/error/cancel.
- [ ] Capture UI shows live step count and recent meaningful captured actions.
- [ ] Step counter copy reads like a live status signal, such as `Captured N steps`, and animates subtly on increment.
- [ ] Starting capture shows a temporary in-page tooltip so users can connect the extension state to the page they are using.
- [ ] Caption generation no longer produces weak verbs like “Observe” or “Explore.”
- [ ] Captions longer than 12 words are rejected or normalized before they reach the user.
- [ ] Captions containing IDs, selector fragments, fixture text, or similar UI noise are rejected.
- [ ] Rejected captions do not trigger unbounded regeneration; after 2 failed regeneration attempts, Snapdoc falls back deterministically.
- [ ] Step types are identified as Click, Input, or Navigate and surfaced consistently.
- [ ] Regenerating captions requires confirmation before overwriting manual edits.
- [ ] Clicking a step screenshot opens a large lightbox in editor and diff review.
- [ ] The lightbox supports `Escape` to close and arrow keys for previous/next step review.
- [ ] Larger guides use lazy image loading and remain responsive during scrolling.
- [ ] Stored screenshots are compressed and resolution-capped enough to avoid obvious storage/performance degradation.
- [ ] “Check for Changes” includes helper text and produces actionable `was -> now` detail.
- [ ] Diff review uses visual highlight overlays when possible, not only textual change descriptions.
- [ ] Diff review only shows visual overlays when highlight confidence is high; otherwise it falls back to text-only diff output.
- [ ] “Check for Changes” requests per-domain permission when required and explains refusals clearly.
- [ ] Snapdoc shows inline permission pre-copy before the browser permission prompt.
- [ ] Export UI supports a one-click primary export action plus a secondary chooser.
- [ ] Export UI is renamed `Export / Share` and clearly distinguishes working formats from restrained future messaging.
- [ ] Async export states show progress messaging and an explicit completion confirmation.
- [ ] Markdown export produces a polished `guide.md` inside the zip package.
- [ ] Notion export creates a page with screenshots, not a text-only approximation.
- [ ] Notion export failure paths offer retry and Markdown fallback instead of a dead end.
- [ ] Production manifest no longer requests broad `<all_urls>` host permissions.
- [ ] Unsupported pages fail with explicit user-facing messages.
- [ ] Settings and store assets include launch-accurate privacy and permission explanations.
- [ ] Trust messaging uses the same exact wording across product, settings, store, and privacy surfaces.

## Manual Verification Scenarios

1. Capture a 10-step workflow on a real SaaS app and verify the project opens in the full-page editor immediately after stop.
2. Refresh or reopen the full-page editor during and after editing and confirm it rehydrates correctly from storage without stale state.
3. Confirm the generated guide name uses the page/app context and can be renamed inline.
4. Load an older timestamp-named guide and confirm the legacy name is migrated.
5. Use the library search to find guides by title and by domain, then return to the library and confirm scroll position is preserved.
6. Start capture and switch away from the side panel; verify the `REC` badge remains visible.
7. Confirm capture start also shows the temporary in-page tooltip.
8. Review recent-action feedback while capturing 3-5 steps and confirm only meaningful actions appear.
9. Verify the step counter updates live as `Captured N steps` and animates subtly on increment.
10. Open screenshots in the editor and diff review lightbox and confirm they are large enough for actual inspection.
11. Use `Escape` and arrow keys in the lightbox to confirm keyboard support works.
12. Load a guide with more than 10 steps and confirm scrolling remains responsive with lazy image loading and list virtualization/windowing.
13. Verify stored screenshots remain visually usable while reflecting compression and resolution caps.
14. Edit several captions manually, trigger `Regenerate Captions`, cancel once, then confirm once.
15. Force caption rejection conditions and confirm Snapdoc stops after 2 regeneration attempts and falls back deterministically.
16. Run `Check for Changes` on a changed workflow, verify Snapdoc shows inline pre-copy before any permission prompt, then grant required domain permissions and confirm the UI explains exactly what changed.
17. Confirm diff review uses visual highlight overlays only when alignment confidence is high.
18. Repeat the diff flow while declining a required permission and confirm Snapdoc explains the incomplete result instead of failing silently.
19. Use the primary export action for the default or last-used format and confirm the secondary chooser still exposes other export paths.
20. Export a guide as Markdown and inspect the zip contents plus the rendered `guide.md`.
21. Export the same guide to Notion and confirm progress states, screenshots, and completion confirmation appear.
22. Force a Notion image export failure and confirm the UI offers retry plus Markdown fallback.
23. Attempt capture on restricted pages and confirm Snapdoc shows clear failure messaging.
24. Build the production extension and review the final manifest, permissions, and store-readiness docs.

## What Phase 9 does NOT include

- Real Confluence, Google Docs, PDF, or PowerPoint export implementations
- Desktop/native app capture support
- Team collaboration features, folders, or tags
- A broad redesign of the capture/diff engine fundamentals beyond the targeted audit fixes
