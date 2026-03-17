# Phase 5: Side Panel Editor UI

## Context

Phases 1-4 are complete. The extension captures clicks, generates selectors, takes annotated screenshots, crops via offscreen Canvas, persists steps to storage, creates projects on capture stop, and generates AI captions (or fallback captions without an API key). The side panel currently has a test panel (`App.tsx`, 186 lines) with Start/Stop buttons and debug info. Phase 5 replaces it with the full production React UI: capture controls, step editor with drag-and-drop, project library, settings with API key input, and basic Markdown export.

**Branch:** `feature/phase-5-side-panel-ui`
**Scope:** 17 new files + 2 modifications. One new npm dependency (`@dnd-kit`). Basic Markdown export included (string concatenation + Blob download). Notion export deferred to Phase 6.

---

## Key Design Decisions

| Decision | Rationale |
|----------|-----------|
| Extend `CaptureStatusMessage` with optional `projectId` | When capture stops, SW creates a project but side panel doesn't know the ID. Need it for auto-navigation to editor. 1-field addition to messages.ts, 2-line change in background.ts. |
| WXT `storage.defineItem().watch()` for reactive hooks | WXT wraps `chrome.storage.onChanged` internally. Callback receives `(newValue, oldValue)` with fallbacks applied. Returns unwatch function. Correct reactive primitive. |
| `useState<View>` router, no React Router | Only 4 views. URL routing meaningless in side panel. Simple, zero dependencies. |
| Navigation via React Context | Pages need to navigate between views. Context provides `navigateTo(view, params?)` without prop drilling through every component. |
| `@dnd-kit/core` + `@dnd-kit/sortable` + `@dnd-kit/utilities` for drag-and-drop | Spec requirement. Mature, accessible, React-native. Handles keyboard reorder for a11y. |
| Basic Markdown export in Phase 5 | String concatenation + Blob download — under 30 lines. Gives users immediate value. Notion export deferred to Phase 6. |
| `userEditedCaption` preserves original AI `caption` | Edit saves to `userEditedCaption`. Display: `userEditedCaption ?? caption ?? 'No caption'`. Revert clears `userEditedCaption`. |
| Step deletion: optimistic + 5s undo timer | Delete removes from UI immediately, stores deleted step in local state. After 5s, persists to storage. "Undo" within 5s restores at original index. |
| `captureSessionItem.watch()` for real-time step counter | Background SW updates session in `chrome.storage.session` after each step. Side panel watches reactively — no message passing needed for step count. |
| Include `EmptyState` and `Toast` in Phase 5 | Empty library state and delete undo are Phase 5 acceptance criteria. Simple versions now, polished in Phase 8. |

---

## APIs Used (Verified)

| API | Source | Notes |
|-----|--------|-------|
| `storage.defineItem().watch()` | WXT storage (`@wxt-dev/storage`) | Returns `() => void` unwatch function. Callback: `(newValue: T, oldValue: T) => void` |
| `captureSessionItem` | `src/lib/storage.ts` | `storage.defineItem<CaptureSession>('session:captureSession', { fallback: DEFAULT_CAPTURE_SESSION })` |
| `projectIndexItem` | `src/lib/storage.ts` | `storage.defineItem<string[]>('local:projectIndex', { fallback: [] })` |
| `listProjects`, `getProject`, `saveProject`, `deleteProject` | `src/lib/storage.ts` | Existing CRUD functions for projects |
| `getApiKey`, `setApiKey`, `clearApiKey`, `validateApiKey` | `src/lib/api-key-manager.ts` | Existing API key management |
| `browser.runtime.sendMessage` / `onMessage.addListener` | WXT auto-import | Side panel ↔ SW communication |
| `@dnd-kit/core`, `@dnd-kit/sortable`, `@dnd-kit/utilities` | npm packages (to install) | `DndContext`, `SortableContext`, `useSortable`, `arrayMove`, `CSS.Transform` |

---

## Implementation Steps

### Step 1: `src/types/messages.ts` (MODIFY — add `projectId` to `CaptureStatusMessage`)

Add optional `projectId` field. When capture stops and a project was created, the SW includes the project ID so the side panel can auto-navigate to the editor.

```typescript
export interface CaptureStatusMessage {
  type: 'CAPTURE_STATUS';
  payload: {
    status: 'idle' | 'capturing' | 'processing' | 'editing' | 'error';
    stepCount: number;
    errorMessage?: string;
    projectId?: string;  // NEW: set when capture stops and project was created
  };
}
```

---

### Step 2: `src/entrypoints/sidepanel/hooks/useChromeStorage.ts` (NEW, ~40 lines)

The core reactive primitive. Wraps WXT `storage.defineItem().watch()` into a React hook.

```typescript
import { useState, useEffect } from 'react';

interface WxtStorageItem<T> {
  getValue(): Promise<T>;
  setValue(value: T): Promise<void>;
  watch(cb: (newValue: T, oldValue: T) => void): () => void;
}

export function useChromeStorage<T>(
  storageItem: WxtStorageItem<T>,
  fallback: T,
): [T, (value: T) => Promise<void>] {
  const [value, setValue] = useState<T>(fallback);

  useEffect(() => {
    let cancelled = false;

    void storageItem.getValue().then((stored) => {
      if (!cancelled) setValue(stored);
    });

    const unwatch = storageItem.watch((newValue) => {
      if (!cancelled) setValue(newValue);
    });

    return () => {
      cancelled = true;
      unwatch();
    };
  }, [storageItem]);

  const setStorageValue = async (newValue: T): Promise<void> => {
    await storageItem.setValue(newValue);
    setValue(newValue); // optimistic update
  };

  return [value, setStorageValue];
}
```

**Key concept — `WxtStorageItem<T>` interface:** Matches the shape returned by `storage.defineItem<T>()`. We define it locally instead of importing WXT internals. The `watch()` method subscribes to `chrome.storage.onChanged` internally and calls the callback with deserialized, fallback-applied values. The returned function unsubscribes.

---

### Step 3: `src/entrypoints/sidepanel/hooks/useToast.ts` (NEW, ~30 lines)

```typescript
import { useState, useCallback, useRef } from 'react';

export interface ToastState {
  message: string;
  action?: { label: string; onAction: () => void };
}

export function useToast(durationMs: number = 5000) {
  const [toast, setToast] = useState<ToastState | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((state: ToastState) => {
    if (timerRef.current) clearTimeout(timerRef.current);
    setToast(state);
    timerRef.current = setTimeout(() => {
      setToast(null);
      timerRef.current = null;
    }, durationMs);
  }, [durationMs]);

  const dismissToast = useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    setToast(null);
    timerRef.current = null;
  }, []);

  return { toast, showToast, dismissToast };
}
```

---

### Step 4: `src/entrypoints/sidepanel/context/NavigationContext.tsx` (NEW, ~35 lines)

```typescript
import { createContext, useContext } from 'react';

export type View = 'library' | 'capture' | 'editor' | 'settings';

export interface NavigationParams {
  projectId?: string;
}

export interface NavigationContextValue {
  currentView: View;
  params: NavigationParams;
  navigateTo: (view: View, params?: NavigationParams) => void;
}

const NavigationContext = createContext<NavigationContextValue | null>(null);

export function NavigationProvider({
  children,
  value,
}: {
  children: React.ReactNode;
  value: NavigationContextValue;
}) {
  return (
    <NavigationContext.Provider value={value}>
      {children}
    </NavigationContext.Provider>
  );
}

export function useNavigation(): NavigationContextValue {
  const context = useContext(NavigationContext);
  if (!context) throw new Error('useNavigation must be used within NavigationProvider');
  return context;
}
```

---

### Step 5: `src/entrypoints/sidepanel/hooks/useCaptureState.ts` (NEW, ~55 lines)

Wraps `useChromeStorage` for capture session + listens for `CAPTURE_STATUS` and `CAPTION_PROGRESS` messages.

```typescript
import { useState, useEffect, useCallback } from 'react';
import type { SnapdocMessage } from '../../../types/messages';
import { captureSessionItem, DEFAULT_CAPTURE_SESSION, type CaptureSession } from '../../../lib/storage';
import { useChromeStorage } from './useChromeStorage';

function isSnapdocMessage(value: unknown): value is SnapdocMessage {
  return typeof value === 'object' && value !== null && 'type' in value && typeof value.type === 'string';
}

export function useCaptureState() {
  const [session] = useChromeStorage(captureSessionItem, DEFAULT_CAPTURE_SESSION);
  const [lastProjectId, setLastProjectId] = useState<string | null>(null);
  const [captionStatus, setCaptionStatus] = useState<'idle' | 'generating' | 'complete' | 'error'>('idle');
  const [captionSource, setCaptionSource] = useState<'ai' | 'fallback' | null>(null);
  const [captionError, setCaptionError] = useState<string | null>(null);

  useEffect(() => {
    const handleMessage = (message: unknown): void => {
      if (!isSnapdocMessage(message)) return;
      if (message.type === 'CAPTURE_STATUS' && message.payload.projectId) {
        setLastProjectId(message.payload.projectId);
      }
      if (message.type === 'CAPTION_PROGRESS') {
        setCaptionStatus(message.payload.status);
        if (message.payload.source) setCaptionSource(message.payload.source);
        setCaptionError(message.payload.error ?? null);
      }
    };
    browser.runtime.onMessage.addListener(handleMessage);
    return () => browser.runtime.onMessage.removeListener(handleMessage);
  }, []);

  const startCapture = useCallback(async () => {
    setCaptionStatus('idle');
    setCaptionSource(null);
    setCaptionError(null);
    setLastProjectId(null);
    await browser.runtime.sendMessage({ type: 'START_CAPTURE' });
  }, []);

  const stopCapture = useCallback(async () => {
    await browser.runtime.sendMessage({ type: 'STOP_CAPTURE' });
  }, []);

  return { session, lastProjectId, captionStatus, captionSource, captionError, startCapture, stopCapture };
}
```

**Key design:** `session` updates reactively via `captureSessionItem.watch()` — step counter increments automatically as background SW persists each captured step. `lastProjectId` comes from the `CAPTURE_STATUS` message (the new `projectId` field) — enables auto-navigation from capture → editor.

---

### Step 6: `src/entrypoints/sidepanel/hooks/useProjects.ts` (NEW, ~60 lines)

CRUD wrapper for projects, reactive via `projectIndexItem.watch()`.

```typescript
import { useState, useEffect, useCallback } from 'react';
import type { SnapdocProject } from '../../../types/step';
import {
  listProjects, getProject, saveProject,
  deleteProject as deleteProjectFromStorage, projectIndexItem,
} from '../../../lib/storage';

export function useProjects() {
  const [projects, setProjects] = useState<SnapdocProject[]>([]);
  const [loading, setLoading] = useState(true);

  const refreshProjects = useCallback(async () => {
    const fetched = await listProjects();
    setProjects(fetched);
    setLoading(false);
  }, []);

  useEffect(() => {
    void refreshProjects();
    const unwatch = projectIndexItem.watch(() => { void refreshProjects(); });
    return unwatch;
  }, [refreshProjects]);

  const openProject = useCallback(async (id: string): Promise<SnapdocProject | null> => {
    return getProject(id);
  }, []);

  const updateProject = useCallback(async (project: SnapdocProject): Promise<void> => {
    await saveProject({ ...project, updatedAt: Date.now() });
    await refreshProjects();
  }, [refreshProjects]);

  const deleteProject = useCallback(async (id: string): Promise<void> => {
    await deleteProjectFromStorage(id);
  }, []);

  const renameProject = useCallback(async (id: string, name: string): Promise<void> => {
    const project = await getProject(id);
    if (!project) return;
    await saveProject({ ...project, name, updatedAt: Date.now() });
    await refreshProjects();
  }, [refreshProjects]);

  return { projects, loading, openProject, updateProject, deleteProject, renameProject, refreshProjects };
}
```

**Key design:** Watches `projectIndexItem` — when a project is added/deleted (by any context, including background SW), the list auto-refreshes.

---

### Step 7-9: Simple Components — `NavHeader.tsx`, `EmptyState.tsx`, `Toast.tsx`

**`NavHeader.tsx`** (~35 lines):
- Props: `{ title: string; showBack?: boolean; rightAction?: React.ReactNode }`
- Back button calls `navigateTo('library')` via `useNavigation()`
- Right action slot for settings gear icon, export menu, etc.
- `<div className="flex items-center gap-2 border-b border-gray-200 px-4 py-3">`

**`EmptyState.tsx`** (~20 lines):
- Props: `{ title: string; description: string; action?: { label: string; onClick: () => void } }`
- Centered flex column with muted text and optional CTA button

**`Toast.tsx`** (~25 lines):
- Props: `{ message: string; action?: { label: string; onAction: () => void }; onDismiss: () => void }`
- Fixed bottom position (`fixed bottom-4 left-4 right-4`), dark bg, white text
- Action button styled as underlined link

---

### Step 10-13: Core Components — `CaptureControls.tsx`, `ProjectCard.tsx`, `StepCard.tsx`, `ApiKeySetup.tsx`

**`CaptureControls.tsx`** (~50 lines):
- Props: `{ status: CaptureSession['status']; stepCount: number; onStart: () => void; onStop: () => void }`
- Large centered toggle button: "Start Capture" (dark bg) / "Stop Capture" (red bg with animated pulse ring)
- Step counter badge appears when > 0
- Disabled during `processing` state

**`ProjectCard.tsx`** (~40 lines):
- Props: `{ project: SnapdocProject; onClick: () => void; onDelete: () => void }`
- Card: project name (truncated), step count, relative timestamp, status badge
- Delete button (trash icon) with `e.stopPropagation()`

**`StepCard.tsx`** (~80 lines):
- Props: `{ step: CapturedStep; stepNumber: number; onCaptionEdit: (stepId: string, newCaption: string) => void; onDelete: (stepId: string) => void; isDragging?: boolean }`
- Screenshot: `croppedScreenshotDataUrl ?? screenshotDataUrl` as `<img>` full-width, max-height 200px
- Caption display: `userEditedCaption ?? caption ?? 'No caption generated yet'`
- Click caption → toggle to `<textarea>` (autoFocus). Blur/Enter saves via `onCaptionEdit`. Escape discards.
- Delete button top-right. Step number badge top-left.
- `isDragging`: reduced opacity, elevated shadow

**`ApiKeySetup.tsx`** (~70 lines):
- Uses `getApiKey`, `setApiKey`, `clearApiKey`, `validateApiKey` from `api-key-manager.ts`
- Input: `<input type="password">` with show/hide toggle
- "Validate & Save" button: calls `validateApiKey(key)`, shows success or error
- "Clear Key" button: calls `clearApiKey()`
- Loads existing key on mount (masked preview if exists)
- Note: `validateApiKey` runs in side panel context — `fetch()` is available there

---

### Step 14-17: Complex Components + Export

**Install dependencies:**
```bash
npm install @dnd-kit/core @dnd-kit/sortable @dnd-kit/utilities
```

**`StepList.tsx`** (~100 lines) — the most complex component:

```typescript
import { DndContext, closestCenter, KeyboardSensor, PointerSensor, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { SortableContext, sortableKeyboardCoordinates, verticalListSortingStrategy, useSortable, arrayMove } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
```

- `DndContext` wraps entire sortable area, manages drag state
- `SortableContext` takes item IDs array + `verticalListSortingStrategy`
- Each step wrapped in `SortableStepCard` that uses `useSortable({ id: step.id })`
- `useSortable` returns: `setNodeRef`, `attributes` (ARIA a11y), `listeners` (pointer/keyboard events), `transform`, `transition`, `isDragging`
- `PointerSensor` with `activationConstraint: { distance: 8 }` — prevents accidental drags
- `KeyboardSensor` with `sortableKeyboardCoordinates` — arrow key reorder for a11y
- On `DragEnd`: `arrayMove(steps, oldIndex, newIndex)` then re-index: `.map((s, i) => ({ ...s, index: i }))`
- `CSS.Transform.toString(transform)` from `@dnd-kit/utilities` converts transform to CSS string

**`ExportMenu.tsx`** (~50 lines):
- Props: `{ project: SnapdocProject }`
- Dropdown: "Markdown (.md)" (enabled), "Notion" (disabled, "Coming soon")
- Markdown click: calls `downloadMarkdown(project)` from `src/lib/markdown-exporter.ts`

**`src/lib/markdown-exporter.ts`** (NEW, ~30 lines):

```typescript
import type { SnapdocProject, CapturedStep } from '../types/step';

function getStepCaption(step: CapturedStep, index: number): string {
  return step.userEditedCaption ?? step.caption ?? `Step ${index + 1}`;
}

export function generateMarkdown(project: SnapdocProject): string {
  const lines: string[] = [
    `# ${project.name}`, '',
    `*Generated by Snapdoc on ${new Date(project.createdAt).toLocaleDateString()}*`, '',
  ];
  project.steps.forEach((step, index) => {
    const caption = getStepCaption(step, index);
    lines.push(`## ${caption}`, '');
    const imageUrl = step.croppedScreenshotDataUrl ?? step.screenshotDataUrl;
    if (imageUrl) lines.push(`![${caption}](${imageUrl})`, '');
  });
  return lines.join('\n');
}

export function downloadMarkdown(project: SnapdocProject): void {
  const markdown = generateMarkdown(project);
  const blob = new Blob([markdown], { type: 'text/markdown' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `${project.name.replace(/[^a-zA-Z0-9-_ ]/g, '')}.md`;
  anchor.click();
  URL.revokeObjectURL(url);
}
```

Note: Markdown embeds base64 data URLs for images — self-contained but large. Phase 6 adds zip with separate images.

---

### Step 18-21: Pages

**`ProjectLibraryPage.tsx`** (~60 lines):
- Uses `useProjects()`, `useNavigation()`, `useToast()`
- NavHeader: title "Snapdoc", settings gear icon
- "New Capture" button (prominent, full-width) → `navigateTo('capture')`
- Empty state when no projects. ProjectCard list when projects exist.
- Project click → `navigateTo('editor', { projectId })`
- Project delete → delete from storage, show toast with undo (store deleted project in ref before deletion)

**`CapturePage.tsx`** (~70 lines):
- Uses `useCaptureState()`, `useNavigation()`
- NavHeader: title "Capture", back button
- CaptureControls with session status and step count
- During capture: "Interact with the page normally. Each click is captured."
- Caption status indicator after stop
- **Auto-navigation:** `useEffect` watches `session.status === 'idle' && lastProjectId !== null` → `navigateTo('editor', { projectId: lastProjectId })`

**`EditorPage.tsx`** (~120 lines) — most complex page:
- Gets `projectId` from `useNavigation().params`
- Loads project via `getProject(projectId)` on mount
- StepList with all editing operations:
  - **Caption edit:** Sets `userEditedCaption` on the step, persists via `updateProject()`
  - **Delete with undo:** Optimistic removal from UI, 5s timer, toast with undo, persist after timer or on unmount
  - **Reorder:** `onReorder(reorderedSteps)` → optimistic update + persist
- ExportMenu in NavHeader right slot
- "Regenerate Captions" button → sends `GENERATE_CAPTIONS` to SW, re-fetches project on `CAPTION_PROGRESS` complete
- Re-fetches project when `CAPTION_PROGRESS` completes (captions stored on project steps in storage)

**`SettingsPage.tsx`** (~40 lines):
- NavHeader: title "Settings", back button
- ApiKeySetup component
- App info section: version, description

---

### Step 22: `src/entrypoints/sidepanel/App.tsx` (REWRITE, ~70 lines)

```typescript
import { useState, useCallback } from 'react';
import { NavigationProvider, type View, type NavigationParams } from './context/NavigationContext';
import { ProjectLibraryPage } from './pages/ProjectLibraryPage';
import { CapturePage } from './pages/CapturePage';
import { EditorPage } from './pages/EditorPage';
import { SettingsPage } from './pages/SettingsPage';

export function App() {
  const [currentView, setCurrentView] = useState<View>('library');
  const [params, setParams] = useState<NavigationParams>({});

  const navigateTo = useCallback((view: View, navParams?: NavigationParams) => {
    setCurrentView(view);
    setParams(navParams ?? {});
  }, []);

  function renderCurrentView() {
    switch (currentView) {
      case 'library': return <ProjectLibraryPage />;
      case 'capture': return <CapturePage />;
      case 'editor': return <EditorPage />;
      case 'settings': return <SettingsPage />;
      default: { const _exhaustive: never = currentView; return _exhaustive; }
    }
  }

  return (
    <NavigationProvider value={{ currentView, params, navigateTo }}>
      <div className="flex min-h-screen flex-col bg-gray-50 text-gray-900">
        {renderCurrentView()}
      </div>
    </NavigationProvider>
  );
}
```

---

### Step 23: `src/entrypoints/background.ts` (MODIFY — send `projectId` on stop)

In `handleStopCapture`, replace `await notifyCaptureStatus('idle')` with direct `notifyRuntime` that includes `projectId`:

```typescript
await notifyRuntime({
  type: 'CAPTURE_STATUS',
  payload: {
    status: 'idle',
    stepCount: session.steps.length,
    ...(projectId ? { projectId } : {}),
  },
});
```

---

## Execution Order

```
LAYER 1 — Foundation (all parallel)
  1. src/types/messages.ts                              (MODIFY)
  2. src/entrypoints/sidepanel/hooks/useChromeStorage.ts (NEW)
  3. src/entrypoints/sidepanel/hooks/useToast.ts         (NEW)
  4. src/entrypoints/sidepanel/context/NavigationContext.tsx (NEW)

LAYER 1b — Foundation (depends on Layer 1)
  5. src/entrypoints/sidepanel/hooks/useCaptureState.ts  (NEW)
  6. src/entrypoints/sidepanel/hooks/useProjects.ts      (NEW)

LAYER 2 — Simple Components (depends on Layer 1)
  7.  components/NavHeader.tsx
  8.  components/EmptyState.tsx
  9.  components/Toast.tsx
  10. components/CaptureControls.tsx
  11. components/ProjectCard.tsx
  12. components/StepCard.tsx
  13. components/ApiKeySetup.tsx

LAYER 3 — Complex Components (depends on Layer 2)
  14. npm install @dnd-kit/core @dnd-kit/sortable @dnd-kit/utilities
  15. components/StepList.tsx
  16. components/ExportMenu.tsx
  17. src/lib/markdown-exporter.ts

LAYER 4 — Pages (depends on all layers)
  18. pages/ProjectLibraryPage.tsx
  19. pages/CapturePage.tsx
  20. pages/EditorPage.tsx
  21. pages/SettingsPage.tsx

LAYER 5 — App Router + SW Fix
  22. src/entrypoints/sidepanel/App.tsx (REWRITE)
  23. src/entrypoints/background.ts     (MODIFY)
```

---

## Verification

- [ ] `npx tsc --noEmit` — zero TypeScript errors
- [ ] `npm run dev` — WXT builds, extension loads in Chrome without errors
- [ ] **Library page (default view):**
  - Shows "No projects yet" empty state on fresh install
  - Settings gear icon navigates to settings
  - "New Capture" button navigates to capture page
- [ ] **Capture page:**
  - Start Capture → step counter starts at 0
  - Click elements on a webpage → counter increments in real-time
  - Stop Capture → auto-navigates to editor with new project
- [ ] **Editor page:**
  - Shows all steps with cropped screenshots and captions
  - Click caption → inline textarea editing
  - Edited caption saves to `userEditedCaption` (verify in storage)
  - Close/reopen side panel → edited caption persists
  - Drag-and-drop reorder works (step numbers update)
  - Delete step → toast with Undo. Undo within 5s restores. After 5s persists.
  - "Regenerate Captions" triggers AI caption generation
- [ ] **Export:**
  - Dropdown shows "Markdown" and disabled "Notion"
  - Markdown downloads `.md` file with steps and inline images
- [ ] **Settings page:**
  - API key input with show/hide toggle
  - Validate & Save → tests against Claude API
  - Clear Key removes stored key
  - Key persists across browser restarts
- [ ] **Project library with data:**
  - Projects sorted by most recent
  - Click project opens editor
  - Delete project → toast with undo
  - New project from capture appears automatically
- [ ] **Layout:** No horizontal scrolling at 320px or 400px width

---

## What Phase 5 does NOT include

- No Notion export (Phase 6)
- No zip export with separate image files (Phase 6)
- No diff engine UI (Phase 7)
- No storage cleanup/quota management (Phase 8)
- No ErrorBoundary component (Phase 8 — simple error displays inline for now)
- No custom icons (Phase 8)
