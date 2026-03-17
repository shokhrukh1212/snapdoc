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
