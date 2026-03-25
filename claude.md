## Important

I'm building Snapdoc as a Chrome MV3 extension, not a macOS desktop app. The product documentation and user stories describe the product correctly — the features, user journey, and value proposition are identical. The technical feasibility document describes the Chrome extension architecture specifically. When you see references to ScreenCaptureKit, replace with chrome.tabs.captureVisibleTab(). When you see AXUIElement/accessibility API, replace with DOM access via content script. When you see Electron, replace with Chrome extension (MV3 manifest + service worker + content script + side panel). The diff engine uses CSS selectors, not pixel comparison. Start planning the implementation from the Chrome extension architecture in the technical feasibility document.

## Task Management Convention

For each implementation phase, create `tasks/phase_{N}_implementation.md` with the detailed implementation plan before coding. This file should include implementation steps, file contents, execution order, and verification criteria.

## Known Friction Points

### Markdown Export Limitations

- **Phase 8 update:** Markdown export now downloads a packaged `.zip` containing `guide.md` plus an `images/` folder with relative local image references.
- This fixes the original inline-base64 export problem where large `.md` files could freeze editors or fail to render screenshots.
- **Remaining friction:** There is currently no user-facing choice between packaged Markdown and a legacy single-file export. If users explicitly want a raw `.md` file only, that would need a follow-up UX decision.
- **Remaining friction:** Packaged Markdown was implemented with `jszip`, which is now a direct dependency and should stay explicit in `package.json` rather than relying on WXT’s transitive dependency tree.
- **Remaining friction:** Local image rendering depends on how `guide.md` is opened. The packaged export expects the user to extract the `.zip` and open `guide.md` with the sibling `images/` folder still next to it. Some Markdown viewers or archive-preview flows do not resolve relative local image paths and will show only alt text.

### Parent Page Requirement

- Notion page creation requires a `parent.page_id`. Snapdoc cannot create a page at the workspace root without an existing parent container.
- Users must have at least one accessible Notion page shared with the integration before export works.
- If the user has no suitable page, the recommended workaround is to create a simple page such as `Snapdoc Exports` and share it with the integration.
- The current picker UX is functional but incomplete. Future UX should explain why a parent page is required and what to do when no pages are available.

### Diff Engine Caveats

- Phase 7 diff checks use `chrome.scripting.executeScript()` in a background tab. This cannot run on restricted Chrome pages such as `chrome://*`, the Chrome Web Store, or other protected extension pages.
- Diff results are only as good as the saved selector. If a target app rotates unstable IDs/classes faster than the selector generator can avoid them, some steps may still show as changed or missing.
- The current login-wall heuristic is URL-level and threshold-based (`>50%` missing selectors). It reduces false alarms, but it can still misclassify very large page redesigns as a possible auth issue.
- **Phase 8 update:** The diff engine now logs selector-match diagnostics, normalizes text consistently, verifies matched tag names, and ignores horizontal sibling reflow noise.
- **Remaining friction:** Those diagnostics currently live in the dev console only. If debugging selector drift becomes a recurring workflow, exposing the matched element details directly in the diff UI would make investigation much faster.
- **Important debugging note:** `checkForChanges()` runs in the side panel context, not the service worker. Diff diagnostics from `src/lib/diff-engine.ts` appear in the side panel DevTools console, so checking only the service worker console can make it look like no logging happened.

### Re-capture Constraints

- Phase 7 re-capture is intentionally single-step. The user must re-capture changed steps one at a time from the diff results screen.
- Re-capture uses the active browser tab because the user has to click the replacement element themselves. If the active tab is not the intended workflow tab, Snapdoc will navigate that tab to the saved step URL.

### Phase 8 Runtime / Submission Friction

- **Unsupported pages are now rejected explicitly** for capture start, but the current side panel UX only surfaces the message in the capture status panel. If needed later, we can make unsupported-page guidance more prominent before the user clicks Start.
- **Storage pressure is now surfaced in the project library**, but the cleanup flow is still guidance-only. There is no dedicated “export old guides then bulk delete” workflow yet.
- **Chrome Web Store submission materials are only partially complete:** `store/description.md` and `store/submission_checklist.md` now exist, but final production icons and listing screenshots still need to be created before submission.

### Phase 7 Diff Test Bug (RESOLVED IN PHASE 8)

- **Status:** Resolved and manually verified. The local fixture now behaves correctly in repeated tests.
- **Fixture:** "Extension Diff Test Fixture" at `http://127.0.0.1:5500/custom-html.html` with buttons, inputs, selects, textarea, and checkbox controls.
- **Original repro steps:**
  1. Capture three steps on the fixture page: (1) Save Draft button, (2) textarea, (3) Enable change alerts checkbox.
  2. Run `Check for Changes` without modifying the fixture.
  3. Change only the `Save Draft` button text to `Save Draft Now`.
  4. Run `Check for Changes` again.
- **Expected result:**
  - Before any fixture change: 3 unchanged.
  - After changing only the button text: 1 changed (Save Draft button), 2 unchanged (textarea, checkbox).
- **Original broken behavior:**
  - Even with no DOM changes, the textarea and checkbox were flagged as `Changed` with `Position changed`.
  - After changing the button text, the button still showed `Unchanged` while the textarea and checkbox still showed `Changed`.
- **What was actually wrong:**
  - The textarea and checkbox were not matching the wrong nodes. Diagnostics showed the selectors, tags, and HTML snippets were correct.
  - The false positives came from comparing `getBoundingClientRect().top`, which is **viewport-relative**.
  - Capture and diff were happening at different scroll positions, so unchanged elements appeared to move by the page scroll offset.
  - In the verified debug output, both false-positive steps had the same vertical offset delta, which confirmed this was scroll-position noise rather than selector drift.
- **Root cause:**
  1. **Scroll-sensitive position comparison:** The diff engine compared viewport-relative positions (`rect.top`) between capture time and diff time. If the page was scrolled differently, unchanged elements were marked as moved.
  2. **Text normalization mismatch:** Capture normalized text with `replace(/\s+/g, ' ').trim()`, while the diff path originally used a simpler trim-only comparison. This could also create false text diffs on multiline content.
  3. **Horizontal sibling reflow noise:** Small layout shifts caused by neighboring element width changes could trigger false position changes on untouched controls.
- **What fixed it:**
  - Added text normalization parity between capture and diff.
  - Added tag verification and selector-match diagnostics for debugging.
  - Removed horizontal position noise from the change heuristic.
  - **Final fix:** Stored and compared **document-relative coordinates** (`pageTop` / `pageLeft`) instead of relying only on viewport-relative `getBoundingClientRect()` values.
- **Verified latest behavior:**
  - Fresh capture with no fixture changes: all 3 steps show `Unchanged`.
  - After changing only `Save Draft` to `Save Draft Now`: the button shows `Changed`, textarea and checkbox stay `Unchanged`.
- **Important note for future debugging:**
  - `checkForChanges()` runs in the side panel context, not the service worker. Diff diagnostics appear in the side panel DevTools console.

## gstack

Use /browse from gstack for all web browsing.
Never use mcp**claude-in-chrome**\* tools.

Available skills:
/office-hours
/plan-ceo-review
/plan-eng-review
/plan-design-review
/design-consultation
/review
/ship
/land-and-deploy
/canary
/benchmark
/browse
/qa
/qa-only
/design-review
/setup-browser-cookies
/setup-deploy
/retro
/investigate
/document-release
/codex
/cso
/autoplan
/careful
/freeze
/guard
/unfreeze
/gstack-upgrade
