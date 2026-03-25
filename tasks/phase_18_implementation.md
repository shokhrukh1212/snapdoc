# Phase 18: Editor Keyboard Shortcuts

## Context

This phase adds a full keyboard layer to the side-panel editor so power users can review and refine guides without relying on the mouse. It introduces selection, navigation, step actions, redo, a shortcuts overlay, and controlled export/regenerate entry points while preserving the current reducer-driven step workflow.

## Implementation Steps

### Step 1: Extend editor reducer state

- Add selection, redo, shortcuts overlay, keyboard hint, and export-modal state to the side-panel editor reducer
- Keep selection independent from browser focus while ensuring expand/collapse follows the selected step
- Clear redo whenever a new mutating action commits

### Step 2: Add keyboard shortcut infrastructure

- Create a dedicated `useEditorShortcuts` hook
- Handle navigation, step actions, undo/redo, export, regenerate, title focus, and shortcuts help
- Disable shortcuts while typing and while overlays are open

### Step 3: Refactor list and card focus behavior

- Pass `selectedStepId` into `StepList` and `StepCard`
- Give cards a visible selected state and a stable DOM ref for auto-scroll
- Add a parent-driven trigger for compact caption edit or expanded instruction focus

### Step 4: Add help overlay and hint UI

- Create a dedicated keyboard shortcuts modal with grouped shortcut sections
- Show a short-lived `Press ? for keyboard shortcuts` hint on editor load and dismiss it after timeout or first shortcut usage

### Step 5: Control export dialog from the editor

- Refactor `ExportMenu` so it can be opened from the editor reducer via `Cmd+E` / `Ctrl+E`
- Keep existing button-triggered behavior intact

## Verification Criteria

- `npm run build` succeeds
- Arrow navigation selects steps and keeps them visible
- Enter expands the selected step and Escape collapses/deselects correctly
- `E`, `D`, `N`, `Shift+Arrow`, undo, redo, export, regenerate, and `/` all work from the keyboard
- Shortcuts stay disabled while typing or while dialogs/lightboxes are open
- The shortcuts overlay opens with `?` and the bottom hint dismisses after first shortcut use or 5 seconds
