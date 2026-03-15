## Important

I'm building Snapdoc as a Chrome MV3 extension, not a macOS desktop app. The product documentation and user stories describe the product correctly — the features, user journey, and value proposition are identical. The technical feasibility document describes the Chrome extension architecture specifically. When you see references to ScreenCaptureKit, replace with chrome.tabs.captureVisibleTab(). When you see AXUIElement/accessibility API, replace with DOM access via content script. When you see Electron, replace with Chrome extension (MV3 manifest + service worker + content script + side panel). The diff engine uses CSS selectors, not pixel comparison. Start planning the implementation from the Chrome extension architecture in the technical feasibility document.

## Task Management Convention

For each implementation phase, create `tasks/phase_{N}_implementation.md` with the detailed implementation plan before coding. This file should include implementation steps, file contents, execution order, and verification criteria.
