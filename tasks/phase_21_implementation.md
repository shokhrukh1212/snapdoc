# Phase 21 Implementation Plan

## Summary

Polish the editor surfaces so the full-page editor, side-panel editor, StepCard flow, export dialog, toasts, and shared editor-adjacent modals feel visually consistent, keyboard-respectful, and responsive. This phase standardizes typography, spacing, hover/focus states, and loading feedback using a shared token layer.

## Execution Order

1. Add editor polish tokens and shared utility classes in `src/assets/tailwind.css`.
2. Update shared editor-adjacent components:
   - `Modal`
   - `ConfirmDialog`
   - `KeyboardShortcutsModal`
   - `ToastViewport`
   - `NavHeader`
   - `EmptyState`
   - `ScreenshotLightbox`
3. Update full-page editor shell:
   - `SnapdocEditor`
   - `src/entrypoints/editor/EditorPage.tsx`
4. Update side-panel editor shell:
   - `src/entrypoints/sidepanel/pages/EditorPage.tsx`
   - loading/check/regenerate states
5. Update step editing surfaces:
   - `StepList`
   - `StepCard`
   - drag/drop spacing and motion
6. Update export dialog polish:
   - `ExportDialog`
   - `ExportMenu` only if trigger styling needs alignment
7. Remove stray `console.log` calls from runtime entrypoints.
8. Verify with build and grep-based audits.

## Component Checklist

- Shared token layer exists for color, type, focus, motion, and z-index.
- Editor shells use exact requested heights and max-width.
- Step cards use 12px x 16px padding and 8px list gaps.
- Source metadata uses an AA-safe muted neutral instead of failing contrast.
- Ghost/primary/delete/thumbnail/drag/pencil hover states are present everywhere.
- `focus-visible` styling replaces mouse-visible focus where relevant.
- Zero-step editor state uses illustration + “Start Capture”.
- Check/regenerate/export loading states show spinners and updated labels.
- Caption regeneration shows skeleton placeholders.
- Toasts and modals respect the z-index ladder and motion timings.
- No `console.log` remains in `src`.

## Verification

- `npm run build`
- `rg -n "console\\.log" src`
- `rg -n "\\bfocus:" src/entrypoints/editor src/entrypoints/sidepanel/components src/entrypoints/sidepanel/pages`
- Manual editor QA at 400px, 800px, and 1200px widths
- Manual keyboard QA for focus-visible order and selection behavior
