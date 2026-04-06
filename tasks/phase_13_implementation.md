# Phase 13: Diff Engine Improvement — Semantic Target Matching & Classification

## Objective

Fix a core product reliability bug where the diff engine misclassified all types of page changes as "updated element" caption rewrites. Implement semantic, confidence-based target matching and separate change-type classification so the engine correctly identifies text changes, moves, removals, and replacements.

---

## Root Cause (Pre-fix)

Four compounding bugs existed in the pre-phase-13 code:

1. **No match validation** — `findElementWithFallback` accepted any CSS selector match blindly. When an element was removed and the `nth-child` selector pointed to a different element, the engine classified it as "changed" instead of "removed."

2. **No structured change type** — All changes were flattened into a raw `string[]` array. Downstream code had to string-match (`result.details?.includes('Moved from')`) to detect types, which was fragile.

3. **Caption synthesis rewrote user actions** — `synthesizeAfterCaption` generated a new click instruction ("Click the updated h2 element") instead of describing what changed ("Content changed from X to Y").

4. **`buildAfterStep` cleared userEditedCaption** — User's manually edited captions were erased even for positional-only changes.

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

| Signal | Weight |
|---|---|
| Text similarity (Jaccard) | 0.35 |
| data-testid / id match | 0.20 |
| aria-label similarity | 0.15 |
| Parent context | 0.10 |
| Tag name | 0.10 |
| Class overlap | 0.05 |
| Position proximity | 0.05 |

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

**`diff-engine.test.ts`** (47 total): Tests for `jaccardSimilarity`, `normalizeTextForScoring`, `computeConfidenceScore`, and `derivePrimaryChangeLabel`. Covers all 10 regression scenarios:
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

**`diff-review.test.ts`**: Tests for `buildWordDiff`, `synthesizeDiffReviewItems`, `buildDiffReviewSummary`, `isReviewableItem`, `isReviewedItem`. Covers all three demo cases plus style-only, replaced, and review decision flows.

**`vitest.config.ts`** + Vitest install: Added vitest + jsdom; uses `node` environment to avoid jsdom's `lru-cache@11` TLA incompatibility with Node.js 22 fork pool workers. Added `test` and `test:watch` scripts to `package.json`.

---

## Verification Criteria

For the three demo cases, the engine now produces:

| Scenario | Expected output |
|---|---|
| Step 1: title text changed | `changeTypes: ['text_changed']`, `changeSummary: "Content changed from 'Q2 Marketing Campaign' to 'Q2 Launch Plan'"`, never "updated h2 element" |
| Step 2: card moved | `changeTypes: ['moved']`, `changeSummary: "Element moved to a new position"`, `userEditedCaption` preserved |
| Step 3: member removed | `status: 'missing'`, `changeTypes: ['removed']`, `changeSummary: "The element 'Sam Rivera' was removed..."`, never "updated div element" |

Test suite: **47/47 passing** (`npm test`).

---

## Files Modified

| File | Change |
|---|---|
| `src/types/diff.ts` | Full redesign: ChangeType, ChangeDetail, structured fields |
| `src/lib/diff-engine.ts` | Rewritten: scored matching, confidence thresholds, change classification |
| `src/lib/diff-scoring.ts` | New: pure utility functions for testing |
| `src/lib/diff-review.ts` | Rewritten caption synthesis, userEditedCaption preservation |
| `src/entrypoints/sidepanel/components/DiffReviewView.tsx` | Change type badges, confidence warning, changeSummary display |
| `src/entrypoints/sidepanel/components/DiffStepCard.tsx` | Structured status labels, changeSummary as primary detail |
| `src/lib/__tests__/diff-engine.test.ts` | New: 47 regression tests |
| `src/lib/__tests__/diff-review.test.ts` | New: caption synthesis and review item tests |
| `vitest.config.ts` | New: Vitest configuration |
| `package.json` | Added test scripts and vitest/jsdom devDependencies |

---

## Key Tradeoffs & Notes

- **Text similarity uses Jaccard** (token overlap) not edit distance — faster, handles word reordering, but not substring/typo changes. Adequate for real UI text (titles, button labels, member names).
- **Confidence thresholds (0.40 / 0.60)** are starting points. Real-world tuning may need adjustment based on production data. Too low → false matches; too high → false removals.
- **Position is a weak signal (0.05 weight)** — Responsive layouts and viewport differences make position unreliable as a primary identity signal.
- **Injected function is self-contained** — The injected browser function duplicates the scoring logic inline because `chrome.scripting.executeScript` does not support imports. The `diff-scoring.ts` module exports the same logic for testing only.
- **Caption description, not new action** — `changeSummary` describes what changed on the page, not a new user instruction. When applying accepted changes, the step's original action (click/select/etc.) is preserved in the stored `caption`.
