# Snapdoc Manual Test Report — Phase 9 Validation

## Overview

This document contains a step-by-step manual QA test of Snapdoc after Phase 9 implementation.

Each issue is based on real interaction and must be treated as a confirmed product behavior mismatch, not speculation.

Images are referenced from:
./test/steps-images/{number}.png

---

# ✅ Passed Flow (High-Level)

The following flows generally work:

- Initial load
- Settings access
- Capture flow start
- Step capturing (basic)
- Editor opens after capture
- Screenshots render
- Caption regeneration modal appears
- Delete guide confirmation modal exists

---

# ❌ Issues & Misbehaviors

---

## ISSUE 1 — REC badge not shown during capture

**Step:** 5  
**Images:** 8.png, 9.png

### Expected

- Chrome extension badge shows `REC` during capture

### Actual

- No badge is shown

### Severity

🔴 Critical

### Notes

Breaks core capture feedback requirement from Phase 9

---

## ISSUE 2 — Export / Share triggers immediate download

**Step:** 10.1

### Expected

- Clicking `Export / Share` opens export UI (chooser)
- User selects format manually

### Actual

- Markdown zip downloads instantly without UI

### Severity

🔴 Critical

---

## ISSUE 3 — Caption edit cursor starts at beginning

**Step:** 12  
**Image:** 20.png

### Expected

- Cursor should be placed at the end of text

### Actual

- Cursor starts at beginning

### Severity

🟡 Medium

---

## ISSUE 4 — “Back to editor” closes tab incorrectly

**Step:** 14

### Expected

- Return to previous Snapdoc editor state

### Actual

- Current tab closes
- User is sent to random tab

### Severity

🔴 Critical

---

## ISSUE 5 — Unsupported page error is invisible

**Step:** 19  
**Image:** 25.png

### Expected

- Clear, visible error when capturing restricted pages

### Actual

- Error appears at bottom
- User doesn’t notice

### Severity

🔴 Critical

---

## ISSUE 6 — New Capture from editor shows broken UI

**Step:** 20  
**Images:** 26.png, 27.png

### Expected

- Starts fresh capture flow

### Actual

- Shows stale UI
- Previous capture state leaks

### Severity

🔴 Critical

---

## ISSUE 7 — “Captured N steps” state leaks across pages

**Step:** 20  
**Image:** 28.png

### Expected

- New capture starts from 0

### Actual

- Old count persists

### Severity

🔴 Critical

---

## ISSUE 8 — Step deletion has no confirmation

**Step:** 21  
**Image:** 29.png

### Expected

- Confirmation before deleting step

### Actual

- Step deletes immediately

### Severity

🟠 High

---

## ISSUE 9 — Duplicate guide titles

**Step:** 22  
**Image:** 30.png

### Expected

- Unique or distinguishable names

### Actual

- Same titles for multiple captures

### Severity

🟠 High

---

## ISSUE 10 — “EDITING” label unclear and static

**Step:** 18

### Expected

- Clear status meaning (e.g., Draft, Final)

### Actual

- All guides show “EDITING”
- No visible state change

### Severity

🟡 Medium

---

## ISSUE 11 — Capture UI mismatch after stopping capture

**Step:** 15  
**Image:** 22.png

### Expected

- Clean post-capture state

### Actual

- UI unclear / inconsistent

### Severity

🟡 Medium

---

## ISSUE 12 — Snapdoc homepage unclear state

**Step:** 16  
**Image:** 23.png

### Expected

- Clear library/home state

### Actual

- Confusing structure or labeling

### Severity

🟡 Medium

---

# 🧠 Observations (Cross-Issue Patterns)

### 1. State Management Problems

- Capture state leaks between sessions
- Editor and capture are not isolated
- Likely storage vs memory inconsistency

### 2. Navigation Issues

- Tabs closing incorrectly
- Broken transitions between surfaces

### 3. Missing Safety UX

- No confirmation on destructive actions (steps)

### 4. Export Flow Not Matching Spec

- UI bypassed entirely

### 5. Feedback Visibility Problems

- Badge missing
- Errors hidden
- State unclear

---

# 🔥 Priority Summary

## Critical (must fix first)

- REC badge missing
- Export UI bypass
- Tab closing / navigation bug
- Capture state leakage
- New capture flow broken
- Unsupported page error visibility

## High

- Step deletion confirmation
- Duplicate guide naming

## Medium

- Cursor placement
- EDITING label clarity
- Minor UI inconsistencies

---

# 📌 Notes for Implementation

- Treat this file as **ground truth QA feedback**
- Do not assume expected behavior incorrectly
- Cross-check every issue against `snapdoc_audit.md`
- Fix one issue at a time
- Validate manually after each fix
