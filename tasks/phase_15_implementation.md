# Phase 15: Diff review polish (post–Phase 14)

## Note on numbering

`phase_14_implementation.md` also describes a **future** internal epic labeled “Phase 15: Transactional After-Screenshot Capture” (transactional after-screenshots, apply gating, etc.). **This file** records a **separate, shipped** iteration: small UX and clarity fixes on top of the Phase 14 identity-first diff and review UI.

---

## Objective

Reduce noise in the diff review experience and keep documentation aligned with what shipped in this branch.

---

## Issues addressed

### 1. Redundant “match confidence” line in diff review

**Problem:** Each changed (and some deleted) steps showed an extra line:

> Match confidence: 55% — manual review recommended

**Why it was a problem:**

- The semantic diff already surfaces a **primary** badge (e.g. “Status changed”, “Assignee removed”) plus **Accept / Reject** actions.
- The percentage duplicated information the reviewer already acts on manually, added vertical clutter, and repeated on every card.

**Fix:** Remove the dedicated confidence banner from the review UI. Engine-side scoring and `matchConfidence` on review items are unchanged for future use (logging, tests, or a different surface).

---

## Fixes implemented

| Area | Change |
|------|--------|
| Diff review UI | Removed the `ConfidenceWarning` component and all usages from `DiffReviewView.tsx`. |

---

## Files changed

- `src/entrypoints/sidepanel/components/DiffReviewView.tsx`
  - Deleted `ConfidenceWarning` (icon + “Match confidence: … — manual review recommended”).
  - Removed `<ConfidenceWarning confidence={item.matchConfidence} />` from the **changed** step card header and the **deleted** step card block.

---

## Verification

- Open **Check for Changes** / diff review for a guide with low-confidence matches.
- Confirm step cards show primary badge, optional container notes, failure reasons when applicable, and **before / what changed** panes — **without** the amber “Match confidence: …” line.
- Accept / Reject flows unchanged.

---

## Related work (other tree; include in MR only if those commits are in the same branch)

On the canonical **`snapdoc`** repo (without the Phase 13/14 semantic stack), a separate MVP addressed **multi-page “Check for Changes”** issues:

- Added `skipped` diff status and URL matching so only steps whose stored URL matches the **active tab** (origin + pathname, no query/hash) are compared; other steps are skipped and hidden from the results review list.
- Files touched there typically include: `src/types/diff.ts`, `src/lib/diff-engine.ts`, `src/entrypoints/sidepanel/pages/DiffResultsPage.tsx`, and small type/style updates in summary/step cards.

If your merge request **only** contains the `snapdoc copy` branch, omit that subsection from the MR body or move it to a linked MR.

---

## Ready-to-paste MR description

Use the block below as the MR description (trim the “Related” section if it does not apply).

```markdown
## Summary

Phase 15 polish after Phase 14: remove redundant match-confidence copy from semantic diff review. Optional note: multi-page Check-for-Changes scoping may live on the canonical `snapdoc` branch—see task doc.

## Problem

- Diff review cards showed an extra line: **“Match confidence: X% — manual review recommended”** under every changed/deleted step.
- That duplicated what reviewers already infer from primary badges (e.g. status / assignee) and explicit **Accept / Reject**, and added unnecessary noise.

## Solution

- Removed the `ConfidenceWarning` UI from `DiffReviewView` only.
- Left `matchConfidence` and diff-engine scoring intact for diagnostics and future UX.

## Changes

- `src/entrypoints/sidepanel/components/DiffReviewView.tsx`: delete `ConfidenceWarning` and its two call sites.

## How to test

1. Run diff review on a project with changed steps (ideally including a low-confidence match).
2. Confirm the amber “Match confidence … manual review recommended” line no longer appears.
3. Confirm badges, summaries, screenshot panes, Accept/Reject, and retry behavior unchanged.

## Docs

- Added `tasks/phase_15_implementation.md` (this phase write-up; distinct from the future “transactional after-screenshot” Phase 15 epic described inside `phase_14_implementation.md`).
```
