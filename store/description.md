# Snapdoc

Capture browser workflows and turn them into polished step-by-step guides.

## What Snapdoc does

Snapdoc captures meaningful browser actions, crops focused screenshots, writes concise captions, and opens a dedicated editor tab where you can review, refine, and export the finished guide.

## Core features

- Capture browser workflows from normal website tabs
- Auto-crop screenshots around the clicked UI element
- Generate editable step captions
- Open every finished guide in a full-page editor
- Export guides as a packaged Markdown download
- Export screenshot-rich guides to Notion
- Detect outdated steps with selector-based change checks
- Re-capture only the steps that changed

## Privacy summary

- Only captures when you click Start.
- No background recording.
- Your guide data stays local unless you export it or use AI captions.

## Ideal users

Snapdoc is built for PMs, support teams, onboarding owners, and anyone who has to keep screenshot-heavy browser documentation up to date without redoing the full guide every time the UI changes.

## Permissions summary

- `activeTab`, `tabs`, `sidePanel`, and `scripting` are used to capture the current workflow and run change checks
- `storage` and `unlimitedStorage` are used to save projects, screenshots, and settings locally
- `offscreen` is used to crop screenshots
- `identity` is used for Notion authentication
- AI caption requests send step metadata to the configured AI provider only when the user generates captions
