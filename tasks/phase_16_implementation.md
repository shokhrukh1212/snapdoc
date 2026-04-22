# Phase 16: Sidepanel Library Redesign

## Objective

Rebuild the sidepanel library homepage to match the approved redesign direction from the design repo while keeping the current Chrome extension behavior intact.

This phase is limited to the library page in the MV3 sidepanel. Capture, settings, editor, storage schema, and extension messaging remain unchanged.

## Implementation Order

1. Add this phase task document before any product code changes.
2. Introduce a small pure helper to resolve project preview images from saved step screenshots.
3. Add focused unit coverage for the preview-image helper.
4. Add local library-only icon components used by the redesigned shell and cards.
5. Replace the current `ProjectLibraryPage` layout with the redesigned sidepanel shell.
6. Redesign `ProjectCard` to support thumbnails, one-line title plus badge layout, and icon-only hover delete.
7. Run build verification and note any blocked test commands.

## Target Files

- `tasks/phase_16_implementation.md`
- `src/lib/project-preview.ts`
- `src/lib/__tests__/project-preview.test.ts`
- `src/entrypoints/sidepanel/components/LibraryIcons.tsx`
- `src/entrypoints/sidepanel/components/ProjectCard.tsx`
- `src/entrypoints/sidepanel/pages/ProjectLibraryPage.tsx`

## Detailed Changes

### 1. Preview image helper

- Create a helper that inspects `SnapdocProject.steps` in order.
- Return the first non-empty `croppedScreenshotDataUrl`.
- If none exists, return the first non-empty `screenshotDataUrl`.
- Return `null` when the project has no usable preview image.
- Keep the helper pure and internal-only.

### 2. Library icon set

- Add inline SVG icon components for:
  - search,
  - filter,
  - folder/library,
  - recents/history,
  - drafts/edit,
  - archive,
  - storage,
  - plus-circle capture glyph,
  - settings cog,
  - trash.
- Use local components instead of adding `lucide-react` or importing the redesign repo stack.

### 3. `ProjectLibraryPage` redesign

- Replace the current library page shell with a sidepanel-specific layout matching the approved redesign:
  - top branded header,
  - capture/settings actions on the right,
  - horizontal navigation pills,
  - search bar,
  - library title row with count and inert filter control,
  - project list,
  - static storage usage card.
- Use the Snapdoc brand icon from the extension public assets in the header.
- Keep `Capture` wired to `navigateTo('capture')`.
- Keep settings wired to `navigateTo('settings')`.
- Keep project clicking wired to `openEditorTab(project.id)`.
- Keep current search behavior:
  - filter by project name,
  - filter by project source domain.
- Render `Library`, `Recents`, `Drafts`, and `Archive` as pills:
  - `Library` active,
  - the other pills visually present but inert.
- Render filter as inert visual UI only.
- Replace live storage pressure messaging with static storage UI:
  - static label,
  - static bar,
  - static text value.
- Keep loading and empty states functional inside the new layout.
- Remove the command shortcut chip entirely.
- Ensure the search input shows no extra focus outline/ring/border emphasis.

### 4. `ProjectCard` redesign

- Replace the current card layout with a thumbnail-first design.
- Use the new preview helper to populate the card thumbnail.
- Add a neutral placeholder tile when no preview image is available.
- Keep the title and status badge on a single row:
  - title container `min-w-0`,
  - title `truncate`,
  - badge `shrink-0`,
  - no wrap behavior.
- Preserve current status logic and labels.
- Restyle the draft badge to match the redesign.
- Convert delete from text button to icon-only button.
- Keep delete keyboard accessible.
- Reveal delete affordance on hover and focus.
- Preserve the existing delete confirm dialog and undo toast flow.

## Required UI Behaviors

- `Capture` starts the existing capture flow page.
- Search behaves exactly like the current library search.
- `Recents`, `Drafts`, `Archive` do nothing for now.
- `Filter` does nothing for now.
- `Storage Usage` is static for now.
- Draft status behaves using the current project status mapping.
- Long titles truncate before the draft badge so both remain on one line.
- The settings icon must use a cog-style icon, not the incorrect previous glyph.
- The plus glyph inside `Capture` should be slightly larger and visually closer to the label than the previous implementation.

## Verification Criteria

### Manual verification

- Open the sidepanel library and confirm the header matches the redesigned structure.
- Confirm `Capture` opens the current capture page.
- Confirm the settings icon opens the current settings page.
- Confirm the search field filters by title and domain exactly as before.
- Confirm `Recents`, `Drafts`, `Archive`, and `Filter` are inert.
- Confirm the command shortcut chip is absent.
- Confirm the search field does not show a visible focus outline/ring/border emphasis when clicked.
- Confirm long project titles truncate and keep the `Draft` badge on the same row.
- Confirm cards with screenshots show previews.
- Confirm cards without screenshots show the placeholder tile.
- Confirm the delete icon appears on hover/focus and still opens the existing confirm flow.
- Confirm deleting a project still triggers undo toast behavior.
- Confirm static storage UI renders at the bottom of the page.
- Confirm loading and empty states still render cleanly in the redesigned shell.

### Code-level verification

- Run `npm run build`.
- Run unit tests if feasible in the current environment.
- If Vitest remains blocked by the known WXT localhost port issue, document that limitation in the final handoff.

## Assumptions

- This phase is the next task phase and is recorded as `phase_16_implementation.md`.
- The implementation target is the Chrome MV3 sidepanel only.
- The library uses Snapdoc-specific copy rather than the design prototype’s generic workspace wording.
- Real guide thumbnails should come from saved project screenshots when available.
- The library count label reflects the currently displayed project list length after search filtering.
