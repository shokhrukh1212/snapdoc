# Phase 14: Identity-First Semantic Diff Engine

## Objective

Replace the current match-first generic diff engine with an identity-first, container-aware semantic diff flow for the Chrome MV3 extension while preserving backward compatibility for already captured projects.

## Execution Order

1. Extend shared types and add read/write normalization for new step and diff fields.
2. Capture semantic/container/fingerprint metadata for all newly recorded steps.
3. Rebuild diff matching around container resolution and identity scoring.
4. Rebuild change classification around a single authoritative semantic primary result.
5. Update review synthesis and UI to consume semantic results and explicit after-preview status.
6. Refresh changed-step screenshots during diff review without reusing stale before screenshots as after previews.
7. Add regression tests and rerun the full suite.

## Implementation Steps

### 1. Shared Types and Compatibility

- Update `src/types/step.ts`:
  - add `metadataVersion`
  - add semantic metadata fields:
    - `semanticTargetType`
    - `semanticRole`
    - `containerIdentity`
    - `groupContext`
    - `structuralFingerprint`
    - `fieldState`
    - `knownValues`
    - `nullSentinels`
    - `isUserIdentity`
- Update `src/types/diff.ts`:
  - add authoritative primary diff types
  - add `beforeValue`, `afterValue`, `semanticTargetType`, `matchMethod`, `requiresManualReview`, `reviewHints`, `containerContext`, `evidence`, `afterPreviewStatus`
  - keep `changeTypes` and `changeDetails` as compatibility fields derived from the new model
- Update any related message and UI prop types that surface diff review state.

### 2. Storage Normalization

- Update project normalization in `src/lib/project-metadata.ts` to normalize legacy steps on read:
  - default `metadataVersion`
  - fill missing semantic fields with `null` / empty-array defaults
  - never mutate user-authored fields like captions or notes
- Keep normalization additive only. No project-wide migration job.

### 3. Capture-Time Metadata

- Update `src/lib/element-extractor.ts` to capture:
  - semantic target type and role
  - nearest stable item container identity
  - nearest group/section context
  - structural fingerprint
  - field state (`value`, `selectedOption`, `checked`, `placeholder`, `associatedLabel`)
  - candidate known values for select/status-like controls
  - null sentinels by semantic target type
  - user-identity signal
- Ensure `src/lib/content-runtime.ts` uses the enriched metadata for click/select capture paths.

### 4. Diff Engine Rebuild

- Update `src/lib/diff-engine.ts`:
  - build richer `DiffCheckInput` from captured metadata
  - resolve containers before per-step matching
  - prefer selector-in-container, then stable attrs, then structural/fingerprint matches, then semantic peer search, then guarded global fallback
  - compute identity confidence with the Phase 14 weights
  - emit `missing` when only conflicting global matches remain
- Replace generic change accumulation with semantic primary classification:
  - `title_changed`
  - `status_changed`
  - `assignee_removed`
  - `assignee_changed`
  - `button_changed`
  - `field_changed`
  - `removed`
  - `replaced`
  - `context_changed`
  - `text_changed`
  - `invalid`
- Derive legacy `changeTypes` and `changeDetails` from the primary result and supporting evidence.
- Keep manual steps with no selector on the unchanged path.

### 5. Review Synthesis and UI

- Update `src/lib/diff-review.ts` so review items are driven by:
  - authoritative `primary`
  - semantic summary
  - optional neutral container movement note
  - explicit `afterPreviewStatus`
- Do not let `changeTypes` drive the review wording.
- Update side panel review components to:
  - show one primary label
  - optionally show one neutral note for container movement
  - show “after screenshot unavailable” when refresh fails
  - never display the old screenshot as the after preview

### 6. Screenshot Refresh

- Update the diff review refresh flow in `src/entrypoints/background.ts` and related editor/sidepanel consumers:
  - capture fresh screenshots for changed steps during diff review when possible
  - preserve existing accept-time refresh behavior as fallback
  - store and surface explicit availability state for after previews

### 7. Tests

- Add unit coverage for:
  - semantic inference
  - container extraction
  - structural fingerprint generation
  - null sentinel defaults
  - project normalization for legacy steps
- Add diff engine and review regression coverage for:
  - title edit
  - status change
  - assignee removed to `Unassigned`
  - assignee swap
  - card moved only
  - card moved plus title edit
  - duplicate text elsewhere on page
  - selector drift with valid structural match
  - full container deletion
  - legacy step fallback
  - after screenshot unavailable state

## Sub-Phases

### Phase 15: Transactional After-Screenshot Capture

#### Goal

Replace the current split screenshot flow with one authoritative visible capture session that:

- captures changed-step after screenshots before diff review opens
- persists those exact screenshots when changes are applied
- never relies on an inactive/background tab for `captureVisibleTab`
- blocks apply until accepted changed steps have usable after screenshots

#### Execution Order

1. Extend diff types and diff-engine outputs with transient screenshot capture targets.
2. Implement a single current-tab preview capture session in the background service worker.
3. Replace `CAPTURE_DIFF_AFTER_PREVIEWS` and `REFRESH_DIFF_SCREENSHOTS` with `CAPTURE_DIFF_REVIEW_PREVIEWS` + `DIFF_CAPTURE_PROGRESS`.
4. Update side panel diff check flow to:
   - run diff classification
   - capture after screenshots
   - only then enter diff review
5. Update diff review UI to show capture progress, explicit unavailable state, and retry actions.
6. Make apply atomic by persisting the already-captured `after` steps and removing post-commit screenshot refresh.
7. Add regression coverage for capture target plumbing, review preview rendering, apply gating, and screenshot persistence.

#### Implementation Steps

##### 1. Diff result + message contracts

- Extend `src/types/diff.ts` with:
  - `DiffCaptureTarget`
  - `DiffCapturePreview`
  - `DiffCaptureProgressPhase`
  - `afterPreviewStatus: 'pending' | 'available' | 'unavailable' | 'not-needed'`
- Add `captureTarget?: DiffCaptureTarget | null` to `DiffCheckOutput`, `DiffStepResult`, and `DiffReviewItem`.
- Keep `captureTarget` transient only. Do not store it on `CapturedStep`.
- Update `src/types/messages.ts` with:
  - `CAPTURE_DIFF_REVIEW_PREVIEWS`
  - `DIFF_CAPTURE_PROGRESS`
  - payloads for preview results and progress state
- Remove message types dedicated to the old split screenshot refresh flow once all call sites are migrated.

##### 2. Diff engine output

- In `src/lib/diff-engine.ts`, attach a screenshot-ready `captureTarget` for changed steps:
  - `url`
  - `matchedSelector`
  - `containerSelector`
  - `semanticTargetType`
  - `semanticRole`
  - `expectedCurrentValue`
  - `expectedTagName`
  - `matchedBoundingRect`
- Forward all semantic diff fields when mapping injected outputs into `DiffStepResult`; do not drop `primary`, `semanticTargetType`, `containerContext`, `evidence`, `afterPreviewStatus`, or `captureTarget`.
- Default changed outputs to `afterPreviewStatus: 'pending'` before preview capture runs.

##### 3. Background preview capture session

- In `src/entrypoints/background.ts`, replace both screenshot paths with one capture session:
  - reuse the user’s current active tab only
  - snapshot the original URL and scroll position
  - process changed steps grouped by normalized URL in project order
  - capture current-page steps first before any navigation
  - restore the original URL and scroll position at the end
- Element resolution order per step:
  1. `captureTarget.matchedSelector`
  2. semantic/container re-resolution using container + semantic hints
  3. original selector only if the resolved node still matches expected value/tag
- Capture flow per step:
  - resolve live element
  - scroll into centered view
  - wait for layout settle
  - capture visible tab
  - crop using live rect from the same resolution pass
- Return per-step preview results to the requester and emit `DIFF_CAPTURE_PROGRESS` while the session runs.
- Delete inactive background-tab screenshot capture logic.

##### 4. Side panel diff flow + atomic apply

- In `src/lib/diff-review-check.ts`, run:
  1. diff classification
  2. blocking preview capture request
  3. merge results into review items
- In `src/lib/diff-review.ts`, preserve preview metadata on review items and ensure accepted changed items carry the fresh `after` screenshots into `applyReviewedDiffItems`.
- In `src/entrypoints/sidepanel/pages/EditorPage.tsx`:
  - replace the old screenshot refresh listener with the new preview capture progress listener
  - extend the checking screen to show phase, count, and current URL
  - remove post-commit `REFRESH_DIFF_SCREENSHOTS`
  - disable `Accept All` / `Apply Changes` when any accepted changed step lacks `afterPreviewStatus === 'available'`
  - add retry actions for per-step and bulk screenshot capture failures

##### 5. Review UI

- In `src/entrypoints/sidepanel/components/DiffReviewView.tsx`:
  - keep explicit unavailable placeholders
  - add per-step retry and bulk retry controls
  - surface capture blocking state in the action buttons
  - never show stale original screenshots in the after pane

#### Verification Criteria

- Same-page changed steps show fresh after screenshots in diff review before review opens.
- Multi-step same-page guides show unique correct crops per step.
- Multi-page guides reuse the current tab, capture all changed pages, and restore the original page afterward.
- Applying accepted changes immediately updates the step list with the same fresh screenshots seen in review.
- No code path uses an inactive/background tab for screenshot capture.
- Accepted changed steps without `afterPreviewStatus === 'available'` cannot be applied.

#### Test Coverage

- Unit tests for capture target plumbing and review item merge behavior.
- Background capture tests for URL grouping, preview result mapping, and fallback resolution order where feasible.
- UI tests for:
  - unavailable after screenshots
  - retry affordances
  - apply disabled until previews are available
- Regression tests ensuring accepted changed items persist their fresh after screenshots directly.

### Phase 16: Semantic Slot After-Screenshot Fix

#### Goal

- Fix transactional after-screenshot capture for semantic removal states like `assignee_removed`.
- Keep apply gating strict: accepted changed steps still require a valid after screenshot.
- Make preview capture strategy explicit so semantic slot changes can capture the current slot or enclosing card when the original leaf element no longer exists.

#### Execution Order

1. Extend transient diff/preview types with capture strategy, explicit preview outcome, and failure reason fields.
2. Update diff-engine capture target generation to emit strategy-aware preview targets for semantic changes, especially `assignee_removed`.
3. Refactor the background preview resolver into strategy-specific resolution with semantic-slot and container fallback behavior.
4. Update preview-result merging so review items retain explicit failure reasons and statuses.
5. Update review UI gating and messaging to explain blockers and surface failure reasons.
6. Add regression tests for capture-target generation, preview merge behavior, and review UI blocker states.
7. Verify with `npm run build` and `npm test`.

#### Implementation Steps

##### 1. Transient Preview Contract

- Extend `DiffCaptureTarget` and `DiffCaptureRequestStep` to carry:
  - `primary`
  - `captureStrategy`
  - `slotSelector`
  - `expectedValues`
  - `nullSentinels`
  - `allowContainerFallback`
- Extend preview result / review item metadata with:
  - `afterPreviewFailureReason`
- Keep all of this diff-session-only. Do not persist it onto stored project steps.

##### 2. Diff Engine Capture Target

- Update `buildCaptureTarget` so capture intent is derived from `primary`, not just the matched DOM node.
- Strategy mapping:
  - `title_changed`, `status_changed`, `button_changed`, `field_changed`, `text_changed`, `assignee_changed` -> `exact-element`
  - `assignee_removed` -> `semantic-slot`
  - deleted / missing -> no preview target
- For `assignee_removed`:
  - emit `expectedValues` as matched current semantic value plus null sentinels
  - emit `nullSentinels`
  - emit a semantic slot selector when possible
  - set `allowContainerFallback = true`
  - always carry container selector and matched rect

##### 3. Preview Resolver

- Extract strategy-based resolver helpers in the background worker:
  - `resolveExactElementPreviewTarget`
  - `resolveSemanticSlotPreviewTarget`
  - `resolveContainerFallbackPreviewTarget`
- `semantic-slot` resolution must:
  - resolve the nearest stable container first
  - search the slot using selector, semantic hints, stable attrs, and value/null-sentinel compatibility
  - use dedicated suitability scoring
  - fall back to the enclosing container when slot capture fails and fallback is allowed
- Return explicit preview outcomes:
  - `available`
  - `unavailable`
  - failure reason values:
    - `container_not_found`
    - `slot_not_found`
    - `selector_miss`
    - `capture_failed`
    - `navigation_failed`

##### 4. Review Merge and Gating

- Update preview merge logic to keep explicit failure reasons on each review item.
- Keep `Apply Changes` and `Accept All` disabled while any accepted changed step lacks `afterPreviewStatus === 'available'`.
- Add a review-header blocker note describing how many accepted steps are still missing after screenshots.
- Show per-step failure reason beside the retry control for unavailable previews.

##### 5. Tests

- Add capture-target tests:
  - `assignee_removed` emits `semantic-slot`, null sentinels, and container fallback
  - other semantic changes emit `exact-element`
- Add preview merge / gating tests:
  - unavailable accepted step blocks apply
  - successful retry on last blocked step enables apply
  - failure reason is preserved and rendered
- Add regression coverage for the 3-step same-card scenario where step 3 is `assignee_removed`.

#### Verification Criteria

- `assignee_removed` no longer leaves review stuck on an unavailable after screenshot when the current slot or container is capturable.
- Retry captures update the affected step in place and unblock apply immediately when the last blocker succeeds.
- Build succeeds.
- Test suite passes.

### Phase 17: Automatic Preview Retry and Lightbox Annotation

#### Goal

- Reduce initial after-screenshot failures so users rarely need `Retry Screenshot`.
- Keep transactional apply gating intact while improving first-pass capture reliability.
- Preserve the yellow highlight/annotation in the full-image viewer for accepted updated steps, not only in thumbnails/cropped screenshots.

#### Execution Order

1. Add automatic retry behavior to transactional preview capture in the background worker.
2. Retry only for transient preview failures and keep the same visible-tab capture model.
3. Update the screenshot lightbox/full-image viewer to render the same annotation bounds used by the step cards.
4. Add regression tests for the lightbox overlay and any retry-policy helper added for capture.
5. Verify with `npm run build` and `npm test`.

#### Implementation Steps

##### 1. Automatic Preview Retries

- Add a small retry policy for preview capture attempts in `src/entrypoints/background.ts`.
- Retry initial preview capture automatically when the result is likely transient:
  - `capture_failed`
  - `selector_miss`
  - `slot_not_found`
- Use short backoff delays between attempts so the page can settle before re-resolving.
- Re-run both target resolution and screenshot capture on each attempt.
- Keep the user-visible `Retry Screenshot` button for the residual failures only.

##### 2. Preserve Current Capture Model

- Do not change away from `chrome.tabs.captureVisibleTab()`.
- Continue capturing on the visible current tab and restoring it afterwards.
- Prefer reliability over speed for same-page changed steps: it is acceptable if initial capture takes slightly longer.

##### 3. Full-Image Highlight Overlay

- Update `ScreenshotLightbox` to compute and render annotation bounds for the currently viewed step.
- Reuse the same bounds logic already used by `StepCard` so the highlight box matches the cropped-thumbnail/editor view.
- Ensure accepted updated steps keep the visible callout in the large screenshot view after diff acceptance.

##### 4. Tests

- Add a screenshot lightbox rendering test that confirms the annotation overlay is present for a step with screenshot metadata.
- If a retry helper is introduced outside the background worker, add a small unit test for retry eligibility/failure filtering.

#### Verification Criteria

- First-pass `Check for Changes` captures all three updated steps in the common same-card demo flow without requiring a manual retry in normal conditions.
- Full-image screenshot views show the yellow highlight box for accepted updated steps.
- `npm run build` succeeds.
- `npm test` succeeds.

### Phase 18: Persisted After-Step Accuracy

#### Goal

Persist accepted changed steps from live after-capture data so captions, selectors, values, and highlight geometry reflect the accepted UI rather than the original pre-change recording.

#### Scope

- Carry resolved after-capture target data through preview capture, review, and apply.
- Rebuild accepted steps from the live after target.
- Use live accepted geometry for step-card and lightbox annotation overlays.
- Improve same-page multi-step first-pass capture ordering and context reuse so retry is rare.

#### Files

- `src/types/diff.ts`
- `src/lib/diff-preview-resolver.ts`
- `src/entrypoints/background.ts`
- `src/lib/diff-review-check.ts`
- `src/lib/diff-review.ts`
- `src/entrypoints/sidepanel/components/StepCard.tsx`
- `src/entrypoints/sidepanel/components/ScreenshotLightbox.tsx`
- tests under `src/lib/__tests__` and `src/entrypoints/sidepanel/components/__tests__`

#### Steps

1. Extend diff preview result types with resolved live capture payload.
2. Return live rect/selector/value/text/crop basis from preview resolution and capture.
3. Merge resolved payload into review items during preview capture.
4. Rebuild accepted steps from live after payload in apply/review logic.
5. Regenerate unedited captions from accepted target text/value.
6. Upgrade annotation math to derive from live accepted geometry only.
7. Improve first-pass same-page capture ordering/context reuse.
8. Add regression tests for accepted caption persistence, assignee removal, and lightbox/detail overlay correctness.
9. Run build and tests.

#### Verification

- Accepted changed steps show updated action text after apply.
- Accepted step thumbnails, detail views, and lightbox use one crisp correct highlight box.
- Same-page 3-step taskflow captures all changed steps before review in common flow.
- `npm run build` passes.
- `npm test` passes.

### Phase 19: Accepted Diff Caption Rewrite

#### Goal

Rewrite accepted diff step captions so accepted steps describe the change outcome instead of the original clicked target.

#### Scope

- Add an acceptance-layer detected-change shape and a pure caption formatter.
- Apply the rewritten caption through the shared accept transform used by single Accept and Accept All.
- Keep reject, capture, detection, and screenshot logic unchanged.

#### Files

- `src/types/diff.ts`
- `src/lib/diff-review.ts`
- `src/lib/diff-review-commit.ts`
- `src/entrypoints/editor/EditorPage.tsx`
- `src/entrypoints/sidepanel/pages/EditorPage.tsx`
- `src/lib/__tests__/diff-review.test.ts`

#### Steps

1. Add `DetectedChange` acceptance-layer type in diff types.
2. Implement `buildCaptionFromDiff(change)` in diff review logic.
3. Add adapter from `DiffReviewItem` to `DetectedChange`.
4. Add one shared accept transform that rewrites only `after.caption` and clears `after.userEditedCaption`.
5. Use that shared transform in single Accept and Accept All paths.
6. Leave reject path unchanged.
7. Verify persisted steps keep the rewritten caption via existing apply path.
8. Add regression tests for formatter, accept transform, accept all, and persistence behavior.

#### Verification

- Accepted captions show diff outcomes, not old click labels.
- Single Accept and Accept All both rewrite captions consistently.
- Rejected items keep original captions.
- `npm run build` passes.
- `npm test` passes.

### Phase 20: Accepted Caption Old-to-New Wording

#### Goal

- Fix accepted diff captions so change captions that currently read as only `... to '[new value]'` instead include both values as `... from '[old value]' to '[new value]'` when both values exist.

#### Scope

- Keep the change limited to accepted diff caption formatting.
- Do not touch reject behavior, capture, screenshot logic, or diff detection.

#### Files

- `src/lib/diff-review.ts`
- `src/lib/__tests__/diff-review.test.ts`

#### Steps

1. Update `buildCaptionFromDiff(change)` so templates that currently only mention the new value prefer `from oldValue to newValue` wording when both values are available.
2. Keep existing fallback behavior when old/new data is incomplete.
3. Update tests to match the new wording.
4. Run targeted tests, then full tests if the targeted run passes.

#### Verification

- Accepted title-change captions read `Renamed from '[old]' to '[new]'`.
- Existing `Changed ... from '[old]' to '[new]'` captions remain unchanged.
- Fallback behavior still works when old/new values are missing.

### Phase 21: Clean Recorded Capture Screenshots

#### Goal

- Remove the duplicate baked-in recording annotation from captured screenshots so the results page shows one clean highlight box only.

#### Scope

- Fix the initial capture flow only.
- Do not change diff review logic.
- Do not add a UI workaround that hides the real issue.

#### Files

- `src/entrypoints/background.ts`

#### Steps

1. Remove the live-page annotation injection from the initial `processStep` capture path.
2. Capture the visible tab without drawing the highlight into the screenshot.
3. Keep the existing persisted metadata and UI highlight overlay so the results page still shows the target area cleanly.
4. Leave `annotationApplied` false for newly captured steps in this flow.

#### Verification

- Newly captured steps on the results page show one clean highlight box.
- No extra horizontal yellow line appears under the target.
- Extension build succeeds.

### Phase 22: Recorded Result Overlay Cleanup

#### Goal

- Remove the extra wrong yellow overlay lines on the recorded-results page while preserving the existing correct baked-in highlight rectangle in the screenshot itself.

#### Scope

- Fix only initial recorded step rendering.
- Do not change diff review, accepted-step rendering, or capture timing.

#### Files

- `src/entrypoints/sidepanel/components/StepCard.tsx`

#### Steps

1. Detect initial recorded steps whose screenshots already contain the capture-time annotation.
2. Suppress the synthetic UI annotation overlay for those steps.
3. Keep synthetic overlay rendering enabled for newer resolved-capture/diff-review screenshots that rely on live bounds.
4. Build to verify the extension still compiles.

#### Verification

- Initial recorded steps on the result page show only the clean baked-in rectangle.
- The thin wrong yellow line under the target disappears.
- Diff-review/accepted-step overlays continue to work.

## Verification Criteria

- Semantic primaries are emitted exactly once per changed step.
- Container movement is surfaced as supporting context, not stacked step-level noise.
- A removed assignee is not matched to the same name elsewhere on the page.
- Review UI never shows the before screenshot as the after screenshot.
- Legacy projects still load and diff without migration.
- `npm test` passes.
