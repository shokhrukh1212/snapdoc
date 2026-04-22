# Phase 17: Sidepanel Capture Page Redesign

## Objective

Port the `snapdoc-capture` redesign into the MV3 sidepanel capture page while preserving Snapdoc's real capture flow.

This phase replaces the existing capture-page onboarding and control cards with the new shell, real full-session logging, redesigned runtime states, and footer actions adapted to the extension.

## Implementation Order

1. Add this phase task document before product code changes.
2. Add a pure presenter/helper layer for capture-log labels, descriptions, timestamps, and action-icon mapping.
3. Add focused tests for the pure capture-log and derived display-state helpers.
4. Add a capture-page icon set local to the sidepanel.
5. Extend `useCaptureState` with:
   - live recording duration,
   - full display steps,
   - retained snapshot of the just-finished session for processing/error rendering,
   - derived redesign-friendly UI state.
6. Replace the current capture page layout with the redesigned shell.
7. Remove the current capture-page onboarding, trust, and legacy summary UI from this route.
8. Add the external Privacy tab action and inert Security footer action.
9. Add `motion` and wire the redesign animations.
10. Run build verification and document blocked test limitations if they remain.

## Target Files

- `tasks/phase_17_implementation.md`
- `package.json`
- `package-lock.json`
- `src/lib/capture-log.ts`
- `src/lib/capture-page-state.ts`
- `src/lib/__tests__/capture-log.test.ts`
- `src/lib/__tests__/capture-page-state.test.ts`
- `src/entrypoints/sidepanel/components/CaptureIcons.tsx`
- `src/entrypoints/sidepanel/hooks/useCaptureState.ts`
- `src/entrypoints/sidepanel/pages/CapturePage.tsx`

## Detailed Changes

### 1. Capture runtime adaptation

- Keep the existing start/stop messages and background behavior unchanged.
- Do not add a new persistent paused mode.
- Extend sidepanel-local state to retain a snapshot of the last captured session after stop so the redesigned page can keep rendering the full log while processing/editor-open is happening.
- Derive a redesign-facing page state:
  - `idle`
  - `capturing`
  - `processing`
  - `error`
- Keep the snapshot visible only while processing or error rendering still needs it.

### 2. Capture log presenters

- Add a pure helper that converts `CapturedStep` values into capture-log rows:
  - uppercase step-type label from current Snapdoc step types,
  - human-readable action description from current metadata,
  - formatted timestamp,
  - icon key for the current step type.
- Support all current step types:
  - `click`
  - `input`
  - `navigate`
  - `scroll`
  - `select`
  - `checkbox`
- Keep product terminology aligned with the real step model; do not adopt the prototype’s fake `keypress` or `screenshot` types.

### 3. Capture page redesign

- Replace the current `CapturePage` content with the redesign shell:
  - top centered title bar `Snapdoc Capture`,
  - inner header row with back arrow and `Capture`,
  - status pill,
  - large step counter,
  - primary action button,
  - session log header and list,
  - empty-state placeholder,
  - footer with encrypted label, Privacy, and Security.
- Remove:
  - settings icon,
  - overflow/two-dots icon,
  - onboarding cards,
  - privacy/trust card,
  - quick reminder card,
  - separate processing card,
  - `Simulate User Action`.
- Back arrow should navigate to the library page, not generic history back.
- Privacy should open `https://snapdoc-website.vercel.app/privacy` in a new tab.
- Security should remain inert.

### 4. Motion, icons, and typography

- Add `motion` as a runtime dependency and use it only for the capture page.
- Add local inline SVG capture icons for:
  - back,
  - play,
  - stop,
  - lock,
  - empty history state,
  - click,
  - input,
  - navigate,
  - scroll,
  - select,
  - checkbox.
- Preserve the redesign-style motion:
  - pulsing recording dot,
  - count transition when step count changes,
  - empty-state fade,
  - session-log card enter animation,
  - interactive button transitions.
- Use the existing redesign-aligned sans/mono font utilities already introduced in the sidepanel styling.

## Required Behaviors

- Clicking `Capture` on the home page opens this redesigned capture page.
- `Start Capture` starts the real capture session.
- `Stop Capture` stops the real capture session and still auto-opens the editor.
- The session log shows all available captured steps, newest first.
- Each step shows:
  - current Snapdoc type label,
  - current Snapdoc icon,
  - human-readable description,
  - formatted time.
- Idle state matches the redesign when there are no steps.
- Processing and error states stay inside the redesigned shell.
- Privacy opens the public privacy page in a new tab.
- Security does nothing for now.

## Verification Criteria

### Manual verification

- Open the capture page from the library and confirm the redesigned shell matches the provided UI direction.
- Confirm the back arrow returns to the library page.
- Confirm there are no settings or overflow icons.
- Confirm the page shows ready-to-record idle state with zero steps and empty session log.
- Start a real capture and confirm:
  - recording pill updates,
  - timer runs,
  - counter updates,
  - stop button is red,
  - real captured steps appear in the log.
- Confirm every current step type renders a label and icon.
- Confirm the log is full-session, not recent-actions-only.
- Stop capture and confirm current product behavior still opens the editor automatically.
- Confirm the sidepanel can still render a short processing/error state while the live session is already cleared.
- Confirm Privacy opens the public privacy page in a new tab.
- Confirm Security does nothing.

### Code-level verification

- Run `npm run build`.
- Run focused tests if feasible in the environment.
- If Vitest remains blocked by the known WXT localhost port issue, document that in the final handoff.

## Assumptions

- This is the next implementation phase and is recorded as `phase_17_implementation.md`.
- The redesign applies only to the capture page in the MV3 sidepanel.
- The prototype’s paused mode is not added as a new product behavior.
- The redesign is adapted to real Snapdoc runtime data rather than copied literally with fake local steps.
