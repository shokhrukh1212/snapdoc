# Snapdoc

Snapdoc is an in-development product for turning browser workflows into polished step-by-step documentation.

Status: coming soon as a Google Chrome extension.

## What Snapdoc Is

Snapdoc is being built as a Chrome MV3 extension for teams that document web apps repeatedly:

- Technical writers
- Product managers
- IT and support teams
- Training and onboarding owners

The goal is simple: remove the manual work between "I clicked through a workflow" and "I now have a clean guide I can share."

Instead of recording a workflow, replaying it, taking screenshots by hand, cropping everything, and rewriting outdated steps after every UI change, Snapdoc aims to:

- capture meaningful browser interactions
- identify the relevant DOM element behind each step
- take screenshots with `chrome.tabs.captureVisibleTab()`
- generate structured step descriptions
- keep screenshot sizing and framing consistent
- detect outdated documentation later with a CSS selector-based diff engine

## Product Promise

**Screenshots to polished docs in seconds.**

The core value is not only faster initial documentation. Snapdoc is designed to make updates cheaper too, so teams can re-capture only the steps that actually changed instead of rebuilding an entire guide.

## Planned Workflow

1. Open Snapdoc in the Chrome side panel.
2. Start capture and perform a workflow in a web app normally.
3. Let the extension detect meaningful clicks and page changes.
4. Review generated steps, screenshots, and captions in the editor.
5. Export the guide.
6. Re-run change detection later when the product UI changes.

## Current Repo

This repository contains the extension codebase and product documentation for Snapdoc.

Key areas:

- [`snapdoc_product_documentation.md`](/Users/Apple/Shokhrukh Karimov/startups/snapdoc copy/snapdoc_product_documentation.md) - product framing, problem analysis, personas, and feature direction
- [`snapdoc_user_story_chrome_extension.md`](/Users/Apple/Shokhrukh Karimov/startups/snapdoc copy/snapdoc_user_story_chrome_extension.md) - Chrome extension user journey
- [`snapdoc_technical_implementation.md`](/Users/Apple/Shokhrukh Karimov/startups/snapdoc copy/snapdoc_technical_implementation.md) - extension architecture and implementation plan
- [`src/entrypoints/sidepanel/App.tsx`](/Users/Apple/Shokhrukh Karimov/startups/snapdoc copy/src/entrypoints/sidepanel/App.tsx) - side panel application shell
- [`src/entrypoints/background.ts`](/Users/Apple/Shokhrukh Karimov/startups/snapdoc copy/src/entrypoints/background.ts) - background/service worker entrypoint
- [`src/lib/capture-orchestrator.ts`](/Users/Apple/Shokhrukh Karimov/startups/snapdoc copy/src/lib/capture-orchestrator.ts) - capture flow orchestration
- [`src/lib/diff-engine.ts`](/Users/Apple/Shokhrukh Karimov/startups/snapdoc copy/src/lib/diff-engine.ts) - selector-based change detection
- [`src/lib/export/markdown-exporter.ts`](/Users/Apple/Shokhrukh Karimov/startups/snapdoc copy/src/lib/export/markdown-exporter.ts) - Markdown export
- [`src/lib/export/pdf-exporter.ts`](/Users/Apple/Shokhrukh Karimov/startups/snapdoc copy/src/lib/export/pdf-exporter.ts) - PDF export
- [`src/lib/export/notion-exporter.ts`](/Users/Apple/Shokhrukh Karimov/startups/snapdoc copy/src/lib/export/notion-exporter.ts) - Notion export

## Tech Stack

- WXT
- React
- TypeScript
- Tailwind CSS
- Chrome Extension Manifest V3
- Vitest

## Local Development

Install dependencies and start the extension in development mode:

```bash
npm install
npm run dev
```

Useful commands:

```bash
npm run build
npm run zip
npm run test
```

## Website

The separate marketing/demo site lives at:

- [https://snapdoc-website.vercel.app/](https://snapdoc-website.vercel.app/)

That site explains the product and hosts the interactive browser demo. This repository is the product repo for the Chrome extension itself.
