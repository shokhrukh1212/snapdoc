## Important

I'm building Snapdoc as a Chrome MV3 extension, not a macOS desktop app. The product documentation and user stories describe the product correctly — the features, user journey, and value proposition are identical. The technical feasibility document describes the Chrome extension architecture specifically. When you see references to ScreenCaptureKit, replace with chrome.tabs.captureVisibleTab(). When you see AXUIElement/accessibility API, replace with DOM access via content script. When you see Electron, replace with Chrome extension (MV3 manifest + service worker + content script + side panel). The diff engine uses CSS selectors, not pixel comparison. Start planning the implementation from the Chrome extension architecture in the technical feasibility document.

## Task Management Convention

For each implementation phase, create `tasks/phase_{N}_implementation.md` with the detailed implementation plan before coding. This file should include implementation steps, file contents, execution order, and verification criteria.

## Known Friction Points

### Notion OAuth Setup

- Snapdoc Phase 6 uses a **public Notion integration with OAuth**, not an internal integration token. The internal integration secret is not compatible with the current `chrome.identity.launchWebAuthFlow()` implementation.
- The user must configure an exact redirect URI from `chrome.identity.getRedirectURL('notion-callback')`. If the URI in Notion does not match exactly, OAuth fails.
- After editing `.env`, the WXT dev server must be restarted or the new `WXT_NOTION_CLIENT_ID` / `WXT_NOTION_CLIENT_SECRET` values will not load.
- If a Notion client secret is ever exposed in chat, logs, or screenshots, it should be rotated.

### Notion Export Limitations

- Phase 6 Notion export is intentionally **text-only**. Screenshots are not included because the current extension stores them as local/base64 data URLs, and Notion image blocks require externally hosted image URLs.
- The current Notion export should show a clear note that screenshots are available in Markdown export and that Notion image support requires future hosting infrastructure.

### Markdown Export Limitations

- The current Markdown export embeds screenshots as inline `data:image/...;base64,...` URLs to keep the export self-contained.
- Large inline base64 images make the `.md` file extremely heavy, which can freeze or severely slow down Markdown editors and preview apps on macOS.
- Some Markdown apps do not render inline `data:` image URLs at all, so users may see raw base64 text instead of screenshots.
- A future export format should prefer `guide.md` plus a sibling `images/` folder with normal local image references such as `![Step 1](./images/step-1.jpg)`.

### Parent Page Requirement

- Notion page creation requires a `parent.page_id`. Snapdoc cannot create a page at the workspace root without an existing parent container.
- Users must have at least one accessible Notion page shared with the integration before export works.
- If the user has no suitable page, the recommended workaround is to create a simple page such as `Snapdoc Exports` and share it with the integration.
- The current picker UX is functional but incomplete. Future UX should explain why a parent page is required and what to do when no pages are available.

### Notion Integration Access

- The integration only sees pages explicitly shared with it. A user may connect successfully and still see an empty page picker if no pages were granted access.
- The export picker should eventually provide a stronger empty state, for example: create a page, share it with Snapdoc, then return and retry.

### Public Integration Metadata

- Notion public integrations require listing metadata such as website, privacy policy URL, and terms URL, which creates setup friction for early local development.
- A lightweight workaround is to create simple public Notion pages for homepage, privacy policy, and terms until a real site exists.

### Diff Engine Caveats

- Phase 7 diff checks use `chrome.scripting.executeScript()` in a background tab. This cannot run on restricted Chrome pages such as `chrome://*`, the Chrome Web Store, or other protected extension pages.
- Diff results are only as good as the saved selector. If a target app rotates unstable IDs/classes faster than the selector generator can avoid them, some steps may still show as changed or missing.
- The current login-wall heuristic is URL-level and threshold-based (`>50%` missing selectors). It reduces false alarms, but it can still misclassify very large page redesigns as a possible auth issue.

### Re-capture Constraints

- Phase 7 re-capture is intentionally single-step. The user must re-capture changed steps one at a time from the diff results screen.
- Re-capture uses the active browser tab because the user has to click the replacement element themselves. If the active tab is not the intended workflow tab, Snapdoc will navigate that tab to the saved step URL.

### Phase 7 Diff Test Bug (UNRESOLVED — deferred to future phase)

- **Status:** Bug is confirmed, two fix attempts failed, all code changes reverted to original Phase 7 state. Deferred to a future phase.
- **Fixture:** "Extension Diff Test Fixture" at `http://127.0.0.1:5500/custom-html.html` with buttons, inputs, selects, textarea, and checkbox controls.
- **Repro steps:**
  1. Capture three steps on the fixture page: (1) Save Draft button, (2) textarea, (3) Enable change alerts checkbox.
  2. Change only the `Save Draft` button text to `Save Draft Now` in the fixture HTML.
  3. Run `Check for Changes` from the editor.
- **Expected result:** 1 changed (Save Draft button), 2 unchanged (textarea, checkbox).
- **Actual result:** 1 unchanged, 2 changed, 0 missing — the exact opposite of expected.
- **Per-step wrong behavior (from screenshots):**
  - Step 1 — "Click the ‘Save Draft’ button in the navigation bar": status `Unchanged` — **WRONG**, button text was changed from "Save Draft" to "Save Draft Now"
  - Step 2 — "Enter text in the notes textarea in the Settings panel": status `Changed` with detail "Text changed, Position changed" — **WRONG**, textarea was not modified
  - Step 3 — "Check the ‘Enable change alerts’ checkbox": status `Changed` with detail "Position changed" — **WRONG**, checkbox was not modified
- **Fix attempts and results:**
  - **Attempt 1 (capture-side):** Added `resolveCaptureElement()` to canonicalize click target to nearest interactive ancestor before generating selector. Added horizontal position threshold requiring both >50px shift AND >50% of control width. Result: did not fix the issue.
  - **Attempt 2 (diff-side):** Added text whitespace normalization in `injectedDiffCheck` to match capture’s `toTextSnippet` behavior. Added `originalTagName` to `DiffCheckInput` for tag verification. Changed position comparison to vertical-only. Result: did not fix the issue.
  - Both attempts were **reverted** — code is back to the original Phase 7 state.
- **Identified root causes (confirmed but unfixed):**
  1. **Text normalization mismatch between capture and diff:** Capture uses `toTextSnippet()` which does `replace(/\s+/g, ‘ ‘).trim()` collapsing newlines to spaces, but `injectedDiffCheck` only does `.trim()`. Multi-line text (e.g. select option lists or textarea content read via `innerText`) gets different string representations at capture time vs diff time, causing false "Text changed" reports.
  2. **Horizontal position noise from sibling reflow:** When the Save Draft button text grows wider ("Save Draft" → "Save Draft Now"), neighboring controls in the same row shift slightly. The diff engine flags this as "Position changed" on controls that the user did not touch.
  3. **Possible selector drift:** `nth-child` fallback selectors are positional and fragile. In a background tab with `active: false`, the DOM may render differently or selectors may resolve to a different element than the one captured in the active tab.
  4. **Possible background tab rendering differences:** `innerText` depends on CSS layout and rendering. A background tab (`active: false`) may compute different `innerText` or `getBoundingClientRect` values than the original active tab where the step was captured.
  5. **`innerText` reads descendants:** For a button like `<button>Save Draft</button>`, `innerText` should be "Save Draft". But if the selector resolves to a parent/wrapper element instead of the button itself, `innerText` may include text from multiple child controls, masking the actual text change.
- **Why the fix attempts failed:**
  - The interactive-ancestor normalization did improve capture (clicking inside a button now captures the button, not a span child), but this doesn’t help if the diff-side selector still resolves to the wrong element in the background tab.
  - Text normalization in the diff function was correct in principle but insufficient — the fundamental issue is that the diff may be comparing the wrong DOM node, not just comparing text differently.
  - Vertical-only position comparison reduced false positives but didn’t address the core selector-drift problem.
- **Recommended fix direction for next phase:**
  - Add diagnostic logging in `injectedDiffCheck` to surface: saved selector string, matched element’s `tagName`, `outerHTML` (truncated), `innerText`, and `boundingRect` for each step — this is essential for debugging selector drift
  - Surface the matched selector and element details in the diff results UI or dev console so wrong-element matches are visible immediately during testing
  - Investigate whether `nth-child` selectors behave differently in background tabs vs active tabs
  - Add text normalization parity: the diff function must normalize text identically to `toTextSnippet` (`replace(/\s+/g, ‘ ‘).trim()`)
  - Add tag verification: if the saved step’s `tagName` is `button` but the selector resolves to a `div`, flag as `missing` rather than comparing wrong elements
  - Consider relaxing position comparison entirely for MVP — text and element presence may be sufficient without position-based change detection
  - Test with elements that have stable `id` or `data-testid` attributes to isolate whether the problem is selector quality vs diff logic
