# Snapdoc

Capture browser workflows and turn them into polished step-by-step guides.

## What Snapdoc does

Snapdoc records meaningful clicks as you move through a web workflow, captures focused screenshots, generates step captions, and lets you review everything in a side panel before export.

## Core features

- Capture browser workflows from normal website tabs
- Auto-crop screenshots around the clicked UI element
- Generate editable step captions
- Export guides as a packaged Markdown download
- Export guides to Notion
- Detect outdated steps with selector-based change checks
- Re-capture only the steps that changed

## Ideal users

Snapdoc is built for PMs, support teams, onboarding owners, and anyone who has to keep screenshot-heavy browser documentation up to date without redoing the full guide every time the UI changes.

## Permissions summary

- `activeTab`, `tabs`, `sidePanel`, and `scripting` are used to capture the current workflow and run change checks
- `storage` and `unlimitedStorage` are used to save projects, screenshots, and settings locally
- `offscreen` is used to crop screenshots
- `identity` is used for Notion authentication
