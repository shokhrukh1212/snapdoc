# Phase 13: Diff Engine Improvement — Semantic Target Matching & Classification

## Objective

Fix a core product reliability bug where the diff engine misclassified all types of page changes as "updated element" caption rewrites. Implement semantic, confidence-based target matching and separate change-type classification so the engine correctly identifies text changes, moves, removals, and replacements.

---

## Root Cause (Pre-fix)

Four compounding bugs existed in the pre-phase-13 code:

1. **No match validation** — `findElementWithFallback` accepted any CSS selector match blindly. When an element was removed and the `nth-child` selector pointed to a different element, the engine classified it as "changed" instead of "removed."
2. **No structured change type** — All changes were flattened into a raw `string[]` array. Downstream code had to string-match (`result.details?.includes('Moved from')`) to detect types, which was fragile.
3. **Caption synthesis rewrote user actions** — `synthesizeAfterCaption` generated a new click instruction ("Click the updated h2 element") instead of describing what changed ("Content changed from X to Y").
4. `**buildAfterStep` cleared userEditedCaption** — User's manually edited captions were erased even for positional-only changes.

---

## Implementation Steps

### 1. `src/types/diff.ts` — Type redesign

Added:

- `ChangeType` union (`text_changed | moved | removed | replaced | attribute_changed | structure_changed | low_confidence_match`)
- Structured `ChangeDetail` subtypes (`TextChangeDetail`, `MoveDetail`, `AttributeChangeDetail`, etc.)
- `matchConfidence: number | null` on `DiffDiagnostics`
- `changeTypes`, `changeDetails`, `changeSummary` on `DiffCheckOutput` and `DiffStepResult`
- Extended `DiffCheckInput` with `originalId`, `originalClassList`, `originalParentContext`
- `changeTypes`, `changeSummary`, `matchConfidence` on `DiffReviewItem`

### 2. `src/lib/diff-engine.ts` — Rewritten injected check

Replaced `findElementWithFallback` (blind selector trust) with:

**Candidate gathering** — Collects candidates from multiple independent signals: CSS selector, `data-testid`, element id, `aria-label`, same-tag elements.

**Weighted confidence scoring** — Each candidate is scored (0–1) against the original step's identity:


| Signal                    | Weight |
| ------------------------- | ------ |
| Text similarity (Jaccard) | 0.35   |
| data-testid / id match    | 0.20   |
| aria-label similarity     | 0.15   |
| Parent context            | 0.10   |
| Tag name                  | 0.10   |
| Class overlap             | 0.05   |
| Position proximity        | 0.05   |


**Confidence thresholds:**

- `< 0.40` — classify as **removed** (no confident match)
- `0.40–0.60` — match accepted but flagged as **low confidence**
- `>= 0.60` — high-confidence match

**Independent change classification** — After matching, change types are classified separately:

- `text_changed` — text tokens differ (Jaccard < 0.95)
- `moved` — position delta exceeds threshold
- `replaced` — tag changed + text similarity < 0.3
- `attribute_changed` — aria-label, testid differ
- `structure_changed` — parent context changed significantly

A `changeSummary` string is generated at classification time with full old/new context (e.g., `"Content changed from 'Q2 Marketing Campaign' to 'Q2 Launch Plan'"`).

Additional identity signals passed to the injected function:

- `originalId` from `elementMetadata.id`
- `originalClassList` from `elementMetadata.classList`
- `originalParentContext` from `elementMetadata.parentContext`

### 3. `src/lib/diff-scoring.ts` — Pure utility module (new)

Extracted the scoring math (`jaccardSimilarity`, `tokenizeToSet`, `normalizeTextForScoring`, `computeConfidenceScore`, `derivePrimaryChangeLabel`) as pure exports for unit testing. The injected function duplicates this logic inline (required to be self-contained).

### 4. `src/lib/diff-review.ts` — Caption synthesis redesigned

`synthesizeChangeDescription` (replaced `synthesizeAfterCaption`):

- Uses `result.changeSummary` from the engine (generated with full context)
- Falls back to `result.changeTypes` if no summary available
- Never produces "click the updated X element" — generates "Content changed from X to Y", "Element removed", etc.

`buildAfterStep`:

- Preserves `userEditedCaption` when change is positional only (`moved` without `text_changed`)
- Only clears `userEditedCaption` when text actually changed

`synthesizeDiffReviewItems`:

- Forwards `changeTypes`, `changeSummary`, `matchConfidence` to each `DiffReviewItem`
- Uses the new `synthesizeChangeDescription` for the `captionDiff` word diff

### 5. `src/entrypoints/sidepanel/components/DiffReviewView.tsx` — Review UI

- `ChangeTypeBadges` component: renders color-coded badges per change type (Text changed, Moved, Removed, Replaced, etc.)
- `ConfidenceWarning` component: shows warning for matches below 60% confidence
- Changed pane renamed from "After" to "What changed"
- Changed pane displays `changeSummary` directly instead of a regenerated caption
- Removed step shows "Original step (no longer found)" label and the `changeSummary` removal message

### 6. `src/entrypoints/sidepanel/components/DiffStepCard.tsx` — Status card

- `getPrimaryStatusLabel` derives concise label from `changeTypes` (e.g., "Text & Moved", "Replaced", "Removed")
- "Missing" status → "Removed" label (more descriptive)
- Shows "Low confidence" badge when `matchConfidence < 0.60`
- Displays `changeSummary` as the primary detail text (with `details` as fallback)

### 7. Tests — `src/lib/__tests__/`

`**diff-engine.test.ts`** (47 total): Tests for `jaccardSimilarity`, `normalizeTextForScoring`, `computeConfidenceScore`, and `derivePrimaryChangeLabel`. Covers all 10 regression scenarios:

1. Text-only change (Case 1 demo)
2. Moved element (Case 2 demo)
3. Removed element (Case 3 demo — score below confident threshold)
4. data-testid exact match
5. aria-label contribution
6. Zero scores / max scores
7. Duplicate similar node disambiguation
8. Reordered list items
9. Text changed + moved simultaneously
10. Style-only change (all match except classes)
11. Parent container moved
12. Low confidence flagging

`**diff-review.test.ts**`: Tests for `buildWordDiff`, `synthesizeDiffReviewItems`, `buildDiffReviewSummary`, `isReviewableItem`, `isReviewedItem`. Covers all three demo cases plus style-only, replaced, and review decision flows.

`**vitest.config.ts**` + Vitest install: Added vitest + jsdom; uses `node` environment to avoid jsdom's `lru-cache@11` TLA incompatibility with Node.js 22 fork pool workers. Added `test` and `test:watch` scripts to `package.json`.

---

## Verification Criteria

For the three demo cases, the engine now produces:


| Scenario                   | Expected output                                                                                                                                  |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Step 1: title text changed | `changeTypes: ['text_changed']`, `changeSummary: "Content changed from 'Q2 Marketing Campaign' to 'Q2 Launch Plan'"`, never "updated h2 element" |
| Step 2: card moved         | `changeTypes: ['moved']`, `changeSummary: "Element moved to a new position"`, `userEditedCaption` preserved                                      |
| Step 3: member removed     | `status: 'missing'`, `changeTypes: ['removed']`, `changeSummary: "The element 'Sam Rivera' was removed..."`, never "updated div element"         |


Test suite: **47/47 passing** (`npm test`).

---

## Files Modified


| File                                                      | Change                                                                   |
| --------------------------------------------------------- | ------------------------------------------------------------------------ |
| `src/types/diff.ts`                                       | Full redesign: ChangeType, ChangeDetail, structured fields               |
| `src/lib/diff-engine.ts`                                  | Rewritten: scored matching, confidence thresholds, change classification |
| `src/lib/diff-scoring.ts`                                 | New: pure utility functions for testing                                  |
| `src/lib/diff-review.ts`                                  | Rewritten caption synthesis, userEditedCaption preservation              |
| `src/entrypoints/sidepanel/components/DiffReviewView.tsx` | Change type badges, confidence warning, changeSummary display            |
| `src/entrypoints/sidepanel/components/DiffStepCard.tsx`   | Structured status labels, changeSummary as primary detail                |
| `src/lib/__tests__/diff-engine.test.ts`                   | New: 47 regression tests                                                 |
| `src/lib/__tests__/diff-review.test.ts`                   | New: caption synthesis and review item tests                             |
| `vitest.config.ts`                                        | New: Vitest configuration                                                |
| `package.json`                                            | Added test scripts and vitest/jsdom devDependencies                      |


---

## Key Tradeoffs & Notes

- **Text similarity uses Jaccard** (token overlap) not edit distance — faster, handles word reordering, but not substring/typo changes. Adequate for real UI text (titles, button labels, member names).
- **Confidence thresholds (0.40 / 0.60)** are starting points. Real-world tuning may need adjustment based on production data. Too low → false matches; too high → false removals.
- **Position is a weak signal (0.05 weight)** — Responsive layouts and viewport differences make position unreliable as a primary identity signal.
- **Injected function is self-contained** — The injected browser function duplicates the scoring logic inline because `chrome.scripting.executeScript` does not support imports. The `diff-scoring.ts` module exports the same logic for testing only.
- **Caption description, not new action** — `changeSummary` describes what changed on the page, not a new user instruction. When applying accepted changes, the step's original action (click/select/etc.) is preserved in the stored `caption`.

---

## Known Bugs (Unresolved)

The following bugs were identified during testing with the embedded demo at `snapdoc-website.vercel.app` (Kanban board with focused task card). They have been partially addressed across two fix iterations (v2 and v3) but remain unresolved as of 2026-04-06. These must be fixed before the diff engine can be considered production-ready.

### Bug 1: Title text change not detected (Step 1 shows "unchanged")

**Reproduction:**
1. Capture 3 steps on the demo page: click the task title ("Publish Q2 release notes"), click the status ("In Progress"), click the assignee ("Sam Rivera").
2. Make 3 changes in the demo wizard: edit title to "Publish Q2 release notes new", drag card to a different column, remove the assignee.
3. Click "Check for Changes" in Snapdoc.

**Expected:** Step 1 detected as `text_changed` with summary like "Content changed from 'Publish Q2 release notes' to 'Publish Q2 release notes new'".

**Actual:** Step 1 shows as "unchanged". Only 2 of 3 steps are detected as changed.

**Root cause analysis:**
The diff engine creates a **fresh background tab** (`chrome.tabs.create`) and navigates to the captured URL. The demo app's Kanban board state lives in React component state (or possibly localStorage). A fresh page load resets the demo to its default state — the title reverts to "Publish Q2 release notes", matching the captured original exactly. The engine compares original state against default state and sees no difference.

An attempt was made to fix this by querying the active tab and injecting the diff script directly (preserving client-side state). Two approaches were tried:
- `chrome.tabs.query({ active: true, lastFocusedWindow: true })` inside `checkForChanges` — may return wrong window from the sidepanel context.
- `chrome.tabs.query({ active: true, currentWindow: true })` in `diff-review-check.ts`, passing the tab info to `checkForChanges` — this is architecturally correct but still did not resolve the issue during testing.

**What still needs investigation:**
- Verify in DevTools console (right-click sidepanel → Inspect) whether `[Snapdoc] queryActiveTab found:` logs appear and show the correct tab ID and URL.
- Verify whether `[Snapdoc] URLs handled by active tab:` shows the step URL, confirming URL matching works.
- Verify whether `[Snapdoc] Active-tab diff results:` shows the injection actually ran against the active tab.
- If active-tab injection works but text is still "unchanged": the CSS selector may be matching the correct element whose text genuinely hasn't changed in the active tab DOM (e.g., a parent container that includes more text than just the title).
- If the logs don't appear at all: the code changes may not be compiled into the loaded extension — confirm the extension was rebuilt after the code change (`wxt build` or `wxt dev` restart).

**This is a systemic issue** — any SPA where state lives in client-side memory (not the server) will have the same problem if the active-tab injection path doesn't work. Server-rendered apps (Jira, Notion, Salesforce) are unaffected because a fresh tab load fetches the current state from the server.

---

### Bug 2: Removed element detected as "Context changed" instead of "Removed" (Step 3)

**Reproduction:** Same as Bug 1. After removing the assignee "Sam Rivera" from the task card, Step 3 shows as "Context changed" with label "Element is now in a different section of the page".

**Expected:** Step 3 detected as `removed` / `status: 'missing'`, with summary like "'Sam Rivera' was removed from this section".

**Actual:** The engine finds "Sam Rivera" in the TEAM MEMBERS section at the bottom of the page (a different instance of the same text), matches it with moderate confidence, and classifies it as `context_changed`.

**Root cause:** The `gatherCandidates` function (strategy 5: all same-tag elements) finds "Sam Rivera" elsewhere on the page. The scoring gives it enough confidence to be accepted as a match (text similarity is 1.0 since the text is identical). But the element is semantically a completely different instance — the team member badge, not the assignee badge.

**Attempted fix:** Added a heuristic in `classifyChanges`: when `context_changed` is detected with `matchScore < 0.50` AND position displacement `(topDelta + leftDelta) > 300`, reclassify as `removed`. This did not fully resolve the issue because the match score from text similarity alone (0.35) plus tag match (0.10) can exceed 0.45, and the displacement might not exceed 300px on all viewport sizes.

**What still needs to be done:**
- Consider using the **original CSS selector** as a primary identity signal. If the original selector no longer matches the same element, AND the best candidate is in a completely different section, it's more likely "removed" than "moved".
- Consider a **parent context fingerprint**: if the original parent context (tag, role, aria-label, text snippet) has zero overlap with the matched element's parent, classify as removed regardless of text similarity.
- Consider making the displacement threshold viewport-relative rather than absolute pixels.

---

### Bug 3: Screenshots still stale after accepting changes

**Reproduction:** After detecting changes and clicking "Accept All", the step list shows the original screenshots from the capture session, not screenshots of the current (changed) UI.

**Expected:** After accepting changes, screenshots should be refreshed to show the current state of each element.

**Actual:** Screenshots remain from the original capture. The `handleRefreshDiffScreenshots` background handler runs but either fails silently or the UI doesn't pick up the updated project.

**Root cause analysis:**
The screenshot refresh handler (`handleRefreshDiffScreenshots` in `background.ts`) was originally creating a fresh background tab and navigating to the URL — same problem as Bug 1 (client-side state lost). An attempt was made to fix this by passing `activeTabId` and capturing screenshots from the active tab directly.

**What still needs investigation:**
- Check if `REFRESH_DIFF_SCREENSHOTS` message reaches the background script (check background console for logs).
- Check if `captureStepScreenshotFromTab` successfully finds the element via `document.querySelector(selector)` — the selector may not match after the DOM changed.
- Check if `DIFF_SCREENSHOTS_PROGRESS` message with `status: 'complete'` is received by the EditorPage listener.
- Check if `loadProject()` is called and actually picks up the new screenshots from storage.
- The `captureVisibleTab` API requires the tab to be in the **focused window** — capturing from a background/inactive tab may fail. Verify the active tab is actually visible when screenshots are captured.

---

### Bug 4: Caption unchanged after accepting changes ("click SR Sam Rivera" persists)

**Reproduction:** After accepting changes where the assignee was removed, Step 3 still says "click SR Sam Rivera" in the guide.

**Expected:** If the element was removed and the user accepted the removal, the step should be deleted from the guide entirely. If the step is kept, the caption should indicate the element is no longer present.

**Actual:** The step remains in the guide with the original caption because the engine classified it as `context_changed` (not `removed`). Accepting a `context_changed` step preserves the original caption by design.

**Root cause:** This is a downstream consequence of Bug 2. If the element were correctly classified as `removed` (status `'missing'`), the review UI would show it as a "deleted" step. Accepting the deletion via `applyReviewedDiffItems` removes the step from the guide. Fixing Bug 2 would automatically fix Bug 4.

---

### Bug 5: "Element is now in a different section of the page" — vague label

**Reproduction:** Steps 2 and 3 both show "Element is now in a different section of the page" as the change description, which tells the user nothing specific about what changed.

**Expected:** Specific labels like "Moved from 'In Progress' to 'To Do'" or "'Sam Rivera' was removed from the assignee field".

**Actual:** The `findNearestLandmarkLabel` function fails to extract meaningful labels because:
- Kanban column containers have `innerText` that includes ALL card titles (hundreds of characters), exceeding the length limits.
- The demo app elements may not have `aria-label` or `role` attributes on the column containers.
- The heading-based approach (`querySelector('h1, h2, ...')`) may not find headings if the columns use different markup.

**What still needs to be done:**
- Inspect the actual DOM structure of the demo app's Kanban board to understand what attributes/tags the column containers use.
- Consider using the column header text (e.g., "TO DO", "IN PROGRESS", "DONE") as landmark labels — these are likely short, distinct strings.
- Consider walking UP from the element to find the nearest element with a short, unique text (< 30 chars) as the landmark, ignoring containers with long text.

---

### Summary of dependencies between bugs

```
Bug 1 (text change not detected)
  └── Root cause: fresh tab loses client-side state
  └── Fix attempted: active-tab injection — needs debugging

Bug 2 (removed → context_changed)
  └── Root cause: text match finds wrong element elsewhere on page
  └── Causes: Bug 4 (caption not updated), Bug 5 (vague label)

Bug 3 (stale screenshots)
  └── Root cause: same fresh-tab issue + possible selector mismatch
  └── Fix attempted: active-tab screenshot capture — needs debugging

Bug 4 (caption unchanged) → blocked by Bug 2
Bug 5 (vague labels) → partially independent, needs DOM inspection
```