# Phase 14: Diff Engine Improvement — Human-Friendly Change Summaries

## Objective

Refine the diff engine's human-facing language so change results read like clear product copy instead of internal engine output. The engine should still use the existing selector-plus-scoring match pipeline, but the summaries shown in diff cards and review must describe removals, moves, text edits, and replacements in plain language.

---

## Scope

- Improve summary phrasing in `src/lib/diff-engine.ts`
- Keep `changeTypes` and match classification intact unless needed to support clearer summaries
- Reuse the engine-generated `changeSummary` in `src/lib/diff-review.ts`
- Add regression tests for the exact scenarios the product depends on:
  - removed user/member
  - moved item/card between sections
  - title/text changed
  - replacement phrasing without raw “updated element” copy

---

## Implementation Steps

### 1. Add summary helpers in `src/lib/diff-engine.ts`

Build small injected-function helpers that:

- derive a human label for the target from aria-label, associated text, or original text
- infer a target kind from metadata/tag/context:
  - headings => `title`
  - buttons => `button`
  - links => `link`
  - inputs/textareas/selects => `field`
  - member/user/team/person contexts => `user`
  - fallback => `item`
- format readable phrases for:
  - text changes: `The title changed from 'Old' to 'New'`
  - removals: `The user 'Sam Rivera' is no longer listed in 'Team members'`
  - moves: `'Design review' moved from 'In Progress' to 'Done'`
  - replacements: `The submit button is now a link`

### 2. Keep fallback summaries consistent in `src/lib/diff-review.ts`

- Update fallback phrasing so older results without `changeSummary` still render human-friendly copy.
- Ensure review descriptions never regress to raw tag-name strings like `updated div element`.

### 3. Expand unit coverage in `src/lib/__tests__/diff-review.test.ts`

Add explicit assertions for:

- title change summary wording
- user removal wording
- moved item wording with section names
- replacement wording that avoids generic engine jargon

### 4. Verify with Vitest

Run:

- `npm test -- src/lib/__tests__/diff-review.test.ts`
- `npm test -- src/lib/__tests__/diff-engine.test.ts`
- `npm test`

If full-suite runtime is unnecessary after targeted checks, keep the targeted runs as the main gate and report any limitations clearly.

---

## File Contents / Expected Changes

### `src/lib/diff-engine.ts`

- Add summary-formatting helpers inside `injectedDiffCheck`
- Replace generic summary strings with inferred human text
- Preserve existing `changeTypes`, `changeDetails`, and status behavior

### `src/lib/diff-review.ts`

- Align fallback `synthesizeChangeDescription()` text with the new engine wording

### `src/lib/__tests__/diff-review.test.ts`

- Add or update assertions for final user-visible summaries

---

## Execution Order

1. Patch `src/lib/diff-engine.ts`
2. Patch `src/lib/diff-review.ts`
3. Patch `src/lib/__tests__/diff-review.test.ts`
4. Run targeted tests
5. Run full test suite if targeted tests pass cleanly

---

## Verification Criteria

- A removed teammate/user is described as removed or no longer listed, not as a generic missing element
- A moved card/item says it moved, ideally with origin/destination sections when available
- A heading/title change says the title changed from old text to new text
- Replacement summaries avoid raw `updated div/button element` wording
- Existing diff review behavior still keeps `changeSummary` separate from stored step captions
