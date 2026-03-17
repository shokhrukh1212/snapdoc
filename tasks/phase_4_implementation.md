# Phase 4: AI Caption Generation

## Context

Phases 1-3 are complete. The extension captures clicks, generates selectors, takes annotated screenshots, crops them via offscreen Canvas, and persists steps to `chrome.storage.session`. When capture stops, `handleStopCapture()` creates a `SnapdocProject` and saves it to `chrome.storage.local`. Phase 4 adds AI caption generation: when a project is saved, batch all step metadata into a single Claude API call and populate each step's `caption` field. A fallback generates basic local captions when no API key is configured.

**Branch:** `feature/phase-4-ai-captions`
**Scope:** AI caption module + API key manager + new types + background.ts modifications. No side panel UI changes — `ApiKeySetup.tsx` is deferred to Phase 5 when the settings page exists.

---

## Key Design Decisions

| Decision | Rationale |
|----------|-----------|
| Auto-generate captions in `handleStopCapture` + `GENERATE_CAPTIONS` message for on-demand re-generation | Spec says "batch all step metadata" → all steps must exist first. Auto-generation gives instant value. Message-based re-gen supports Phase 5 editor. |
| API call in background service worker, not side panel | SW already owns all business logic. `fetch()` available in SW. Consistent architecture. |
| Raw `fetch()` to Claude API, no `@anthropic-ai/sdk` npm package | SDK has Node.js dependencies that may not work in service workers. Project pattern: pure browser APIs, no new npm deps. API is a single POST endpoint. |
| Use `anthropic-dangerous-direct-browser-access: true` header | Claude API blocks browser-origin requests by default. This official Anthropic header enables direct browser-to-API calls — exactly our use case in a Chrome extension SW. |
| Store captions on existing `CapturedStep.caption` field | Field already exists (set to `null` in Phase 3). No schema changes needed. Side panel watches storage in Phase 5. |
| API key via WXT `storage.defineItem('local:apiKey')` | Consistent with existing storage pattern. `local:` persists across browser restarts. |
| `CAPTION_PROGRESS` message type for status updates | Dedicated message avoids conflating capture state with caption state. |
| Skip `ApiKeySetup.tsx` — defer to Phase 5 | No settings page or routing exists yet. For Phase 4 testing: set key via DevTools console. |
| Use `claude-haiku-4-5-20250514` model | Captions are short text from structured metadata. Haiku is fast (<2s for 10 steps), cheap, sufficient. Meets 5-15s acceptance criterion. |
| Retry 2x with exponential backoff (1s, 3s), respect 429 `retry-after` | Spec requirement. Non-retryable errors (401, 400) fail immediately. |

---

## APIs Used (Verified)

| API | Source | Notes |
|-----|--------|-------|
| `fetch()` | Global (service worker) | POST to `https://api.anthropic.com/v1/messages` |
| `storage` (auto-imported) | WXT global (`.wxt/types/imports.d.ts:20`) | `storage.defineItem('local:apiKey')` for API key |
| `getProject()` / `saveProject()` | `src/lib/storage.ts` | Read/write projects with updated captions |
| `notifyRuntime()` | `src/entrypoints/background.ts` (existing helper) | Broadcast `CAPTION_PROGRESS` to side panel |
| `host_permissions: ["<all_urls>"]` | `wxt.config.ts:12` | Already covers `api.anthropic.com` — no manifest changes |

---

## Implementation Steps

### Step 1: `src/types/ai.ts` (NEW, ~50 lines)

Request/response types for Claude API integration.

```typescript
import type { StepElementMetadata } from './step';

export interface StepPromptData {
  index: number;
  url: string;
  pageTitle: string;
  tagName: string;
  innerText: string | null;
  ariaLabel: string | null;
  placeholder: string | null;
  selector: string;
  parentContext: StepElementMetadata['parentContext'];
}

export interface CaptionResponse {
  captions: string[];
}

export interface ClaudeMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface ClaudeApiRequest {
  model: string;
  max_tokens: number;
  system: string;
  messages: ClaudeMessage[];
}

export interface ClaudeApiResponse {
  id: string;
  type: 'message';
  content: Array<{
    type: 'text';
    text: string;
  }>;
  stop_reason: string | null;
}

export interface CaptionGenerationResult {
  captions: string[];
  source: 'ai' | 'fallback';
  error?: string;
}
```

---

### Step 2: `src/types/messages.ts` (MODIFY — add 2 message types)

Add `GenerateCaptionsMessage` and `CaptionProgressMessage`. Insert into the `SnapdocMessage` union alphabetically.

```typescript
// Add after DiffCheckResultMessage:

export interface GenerateCaptionsMessage {
  type: 'GENERATE_CAPTIONS';
  payload: {
    projectId: string;
  };
}

export interface CaptionProgressMessage {
  type: 'CAPTION_PROGRESS';
  payload: {
    projectId: string;
    status: 'generating' | 'complete' | 'error';
    source?: 'ai' | 'fallback';
    error?: string;
  };
}

// Updated union:
export type SnapdocMessage =
  | AnnotationAppliedMessage
  | AnnotationRemovedMessage
  | CaptionProgressMessage        // NEW
  | CaptureStatusMessage
  | ClickCapturedMessage
  | DiffCheckResultMessage
  | DiffCheckStepMessage
  | GenerateCaptionsMessage       // NEW
  | InjectAnnotationMessage
  | NavigationDetectedMessage
  | RemoveAnnotationMessage
  | ScreenshotReadyMessage
  | StartCaptureMessage
  | StopCaptureMessage;
```

---

### Step 3: `src/lib/api-key-manager.ts` (NEW, ~40 lines)

API key persistence and validation using WXT storage.

```typescript
const CLAUDE_API_BASE_URL = 'https://api.anthropic.com/v1';

export const apiKeyItem = storage.defineItem<string>('local:apiKey', {
  fallback: '',
});

export async function getApiKey(): Promise<string> {
  return apiKeyItem.getValue();
}

export async function setApiKey(key: string): Promise<void> {
  await apiKeyItem.setValue(key);
}

export async function clearApiKey(): Promise<void> {
  await apiKeyItem.setValue('');
}

export async function validateApiKey(key: string): Promise<string | null> {
  try {
    const response = await fetch(`${CLAUDE_API_BASE_URL}/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': key,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify({
        model: 'claude-haiku-4-5-20250514',
        max_tokens: 1,
        messages: [{ role: 'user', content: 'Hi' }],
      }),
    });

    if (response.ok) return null;
    if (response.status === 401) return 'Invalid API key. Please check your key and try again.';
    if (response.status === 403) return 'API key does not have permission to access this resource.';
    return `API validation failed with status ${response.status}.`;
  } catch (error) {
    if (error instanceof TypeError && error.message.includes('fetch')) {
      return 'Network error. Please check your internet connection.';
    }
    return error instanceof Error ? error.message : 'Unknown validation error.';
  }
}
```

**New concept — `anthropic-dangerous-direct-browser-access` header:** The Claude API blocks requests from browser environments by default (checks `Origin`/`User-Agent` headers). Chrome extension service workers run in a browser context, so requests get rejected with 403 without this header. It's an official Anthropic header that explicitly opts into direct browser-to-API access. Required for all Claude API calls from the extension.

---

### Step 4: `src/lib/ai-caption.ts` (NEW, ~180 lines)

Core AI integration: prompt engineering, API call with retry, response parsing, fallback generation.

```typescript
import type {
  CaptionGenerationResult,
  CaptionResponse,
  ClaudeApiRequest,
  ClaudeApiResponse,
  StepPromptData,
} from '../types/ai';
import type { CapturedStep } from '../types/step';
import { getApiKey } from './api-key-manager';

const CLAUDE_API_URL = 'https://api.anthropic.com/v1/messages';
const CLAUDE_MODEL = 'claude-haiku-4-5-20250514';
const MAX_TOKENS = 1024;
const MAX_RETRIES = 2;
const INITIAL_RETRY_DELAY_MS = 1000;

function toStepPromptData(step: CapturedStep): StepPromptData {
  return {
    index: step.index,
    url: step.url,
    pageTitle: step.pageTitle,
    tagName: step.elementMetadata.tagName,
    innerText: step.elementMetadata.innerText,
    ariaLabel: step.elementMetadata.ariaLabel,
    placeholder: step.elementMetadata.placeholder,
    selector: step.selector,
    parentContext: step.elementMetadata.parentContext,
  };
}

function buildSystemMessage(): string {
  return `You are a technical writing assistant that generates concise, human-readable captions for UI interaction steps in a software tutorial.

Each caption must follow this format:
"Step N: [Verb] the [element description] [location context]"

Rules:
- Start each caption with "Step N:" where N is the step number (1-indexed).
- Use precise action verbs: "Click", "Select", "Open", "Navigate to", "Expand", "Toggle", "Enter text in", "Check", "Uncheck".
- Reference the element by its visible text, label, or aria-label — never by CSS selectors or tag names.
- Include brief location context when helpful (e.g., "in the navigation bar", "in the Settings panel").
- Keep each caption to one sentence, under 15 words after "Step N:".
- If an element has no visible text or label, describe it by its function based on context.
- Do not use generic phrases like "click here" or "the button".

Respond with ONLY valid JSON in this exact format:
{"captions": ["Step 1: ...", "Step 2: ...", ...]}

No markdown, no explanation, no code fences — just the JSON object.`;
}

function buildUserMessage(stepsData: StepPromptData[]): string {
  const stepDescriptions = stepsData.map((step) => {
    const parts: string[] = [
      `Step ${step.index + 1}:`,
      `  URL: ${step.url}`,
      `  Page title: ${step.pageTitle}`,
      `  Element: <${step.tagName}>`,
    ];

    if (step.innerText) parts.push(`  Text: "${step.innerText}"`);
    if (step.ariaLabel) parts.push(`  aria-label: "${step.ariaLabel}"`);
    if (step.placeholder) parts.push(`  placeholder: "${step.placeholder}"`);
    if (step.selector) parts.push(`  Selector: ${step.selector}`);

    if (step.parentContext) {
      const parent = step.parentContext;
      const parentParts: string[] = [`<${parent.tagName}>`];
      if (parent.role) parentParts.push(`role="${parent.role}"`);
      if (parent.ariaLabel) parentParts.push(`aria-label="${parent.ariaLabel}"`);
      if (parent.textSnippet) parentParts.push(`text="${parent.textSnippet}"`);
      parts.push(`  Parent: ${parentParts.join(' ')}`);
    }

    return parts.join('\n');
  });

  return `Generate captions for these ${stepsData.length} UI interaction steps:\n\n${stepDescriptions.join('\n\n')}`;
}

function parseCaptionResponse(responseText: string): CaptionResponse {
  let cleaned = responseText.trim();
  if (cleaned.startsWith('```')) {
    cleaned = cleaned.replace(/^```(?:json)?\s*/, '').replace(/\s*```$/, '');
  }

  const parsed: unknown = JSON.parse(cleaned);

  if (
    typeof parsed !== 'object' ||
    parsed === null ||
    !('captions' in parsed) ||
    !Array.isArray((parsed as CaptionResponse).captions)
  ) {
    throw new Error('Invalid caption response format: missing "captions" array');
  }

  const response = parsed as CaptionResponse;

  for (let i = 0; i < response.captions.length; i++) {
    if (typeof response.captions[i] !== 'string') {
      throw new Error(`Invalid caption at index ${i}: expected string`);
    }
  }

  return response;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function callClaudeApi(
  apiKey: string,
  steps: CapturedStep[],
): Promise<CaptionResponse> {
  const stepsData = steps.map(toStepPromptData);

  const requestBody: ClaudeApiRequest = {
    model: CLAUDE_MODEL,
    max_tokens: MAX_TOKENS,
    system: buildSystemMessage(),
    messages: [{ role: 'user', content: buildUserMessage(stepsData) }],
  };

  let lastError: Error | null = null;

  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    try {
      const response = await fetch(CLAUDE_API_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
          'anthropic-dangerous-direct-browser-access': 'true',
        },
        body: JSON.stringify(requestBody),
      });

      if (response.status === 429) {
        const retryAfterHeader = response.headers.get('retry-after');
        const retryAfterSeconds = retryAfterHeader ? parseInt(retryAfterHeader, 10) : NaN;
        const retryDelayMs = Number.isNaN(retryAfterSeconds)
          ? INITIAL_RETRY_DELAY_MS * Math.pow(3, attempt)
          : retryAfterSeconds * 1000;

        if (attempt < MAX_RETRIES) {
          console.warn(`[Snapdoc] Rate limited (429), retrying in ${retryDelayMs}ms`);
          await delay(retryDelayMs);
          continue;
        }
        throw new Error('Rate limited by the AI service. Please wait and try again.');
      }

      if (!response.ok) {
        const errorBody = await response.text().catch(() => 'Unknown error');
        if (response.status === 401) throw new Error('Invalid API key. Please check your API key in settings.');
        if (response.status === 400) throw new Error(`Bad request to AI service: ${errorBody}`);

        if (response.status >= 500 && attempt < MAX_RETRIES) {
          const retryDelayMs = INITIAL_RETRY_DELAY_MS * Math.pow(3, attempt);
          console.warn(`[Snapdoc] Server error (${response.status}), retrying in ${retryDelayMs}ms`);
          await delay(retryDelayMs);
          continue;
        }
        throw new Error(`AI service error (${response.status}): ${errorBody}`);
      }

      const responseData = (await response.json()) as ClaudeApiResponse;
      if (!responseData.content || responseData.content.length === 0 || responseData.content[0].type !== 'text') {
        throw new Error('Unexpected AI response format: no text content');
      }

      return parseCaptionResponse(responseData.content[0].text);
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));
      if (lastError.message.includes('Invalid API key') || lastError.message.includes('Bad request')) {
        throw lastError;
      }
      if (attempt < MAX_RETRIES) {
        const retryDelayMs = INITIAL_RETRY_DELAY_MS * Math.pow(3, attempt);
        console.warn(`[Snapdoc] Caption request failed, retrying in ${retryDelayMs}ms`, lastError.message);
        await delay(retryDelayMs);
        continue;
      }
    }
  }

  throw lastError ?? new Error('Caption generation failed after retries');
}

export function generateFallbackCaptions(steps: CapturedStep[]): string[] {
  return steps.map((step) => {
    const stepNumber = step.index + 1;
    const meta = step.elementMetadata;

    let elementDescription: string;

    if (meta.ariaLabel) {
      elementDescription = `"${meta.ariaLabel}"`;
    } else if (meta.innerText && meta.innerText.length > 0) {
      const truncated = meta.innerText.length > 30
        ? `${meta.innerText.slice(0, 30)}...`
        : meta.innerText;
      elementDescription = `"${truncated}"`;
    } else if (meta.placeholder) {
      elementDescription = `the "${meta.placeholder}" field`;
    } else {
      const tagDescriptions: Record<string, string> = {
        button: 'button',
        a: 'link',
        input: 'input field',
        select: 'dropdown',
        textarea: 'text area',
        img: 'image',
        svg: 'icon',
      };
      elementDescription = `the ${tagDescriptions[meta.tagName] ?? meta.tagName} element`;
    }

    return `Step ${stepNumber}: Click ${elementDescription}`;
  });
}

export async function generateCaptions(
  steps: CapturedStep[],
): Promise<CaptionGenerationResult> {
  if (steps.length === 0) {
    return { captions: [], source: 'fallback' };
  }

  const apiKey = await getApiKey();

  if (!apiKey) {
    return { captions: generateFallbackCaptions(steps), source: 'fallback' };
  }

  try {
    const response = await callClaudeApi(apiKey, steps);

    if (response.captions.length !== steps.length) {
      console.warn(`[Snapdoc] AI returned ${response.captions.length} captions for ${steps.length} steps`);
      const fallbacks = generateFallbackCaptions(steps);
      const captions = steps.map((_, i) => response.captions[i] ?? fallbacks[i]);
      return { captions, source: 'ai' };
    }

    return { captions: response.captions, source: 'ai' };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Caption generation failed';
    console.error('[Snapdoc] AI caption generation failed, using fallback', errorMessage);
    return { captions: generateFallbackCaptions(steps), source: 'fallback', error: errorMessage };
  }
}
```

**Key concepts explained:**

- **`anthropic-version: '2023-06-01'`**: The Claude Messages API requires a version header. This is the stable version that all requests must include.
- **System message vs user message**: The system message defines the output format and rules. The user message contains the actual step data. This separation gives Claude clear instructions without mixing them into the data.
- **Exponential backoff**: `INITIAL_RETRY_DELAY_MS * Math.pow(3, attempt)` → on attempt 0: 1s, attempt 1: 3s. We only retry twice (loop runs attempts 0, 1, 2 — first try + 2 retries).
- **Non-retryable errors**: 401 (bad key) and 400 (bad request) fail immediately — retrying won't help.
- **Graceful degradation**: If AI fails, fallback captions are returned with an `error` field explaining what went wrong. The user gets captions either way.
- **`parseCaptionResponse` defensive parsing**: Even though the prompt says "no code fences," we strip them defensively because LLMs occasionally wrap JSON in markdown.

---

### Step 5: `src/entrypoints/background.ts` (MODIFY — 4 targeted changes)

**Change 1: Add imports** (lines 1-18)

Add `getProject` to existing storage import, add new `ai-caption` import.

```typescript
// Add to the import from '../lib/storage' (line 8-12):
import {
  clearActiveSession,
  getActiveSession,
  getProject,          // NEW
  saveActiveSession,
  saveProject,
} from '../lib/storage';

// Add new import after storage imports:
import { generateCaptions } from '../lib/ai-caption';
```

**Change 2: Add `generateAndApplyCaptions` function** (after `persistStep`, before `processStep`)

```typescript
async function generateAndApplyCaptions(projectId: string): Promise<void> {
  const project = await getProject(projectId);
  if (!project || project.steps.length === 0) return;

  await notifyRuntime({
    type: 'CAPTION_PROGRESS',
    payload: { projectId, status: 'generating' },
  });

  try {
    const result = await generateCaptions(project.steps);

    const updatedSteps = project.steps.map((step, i) => ({
      ...step,
      caption: result.captions[i] ?? step.caption,
    }));

    await saveProject({
      ...project,
      steps: updatedSteps,
      updatedAt: Date.now(),
    });

    await notifyRuntime({
      type: 'CAPTION_PROGRESS',
      payload: {
        projectId,
        status: 'complete',
        source: result.source,
        ...(result.error ? { error: result.error } : {}),
      },
    });

    console.debug('[Snapdoc] Captions generated', {
      projectId,
      source: result.source,
      count: result.captions.length,
    });
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Caption generation failed';

    await notifyRuntime({
      type: 'CAPTION_PROGRESS',
      payload: { projectId, status: 'error', error: errorMessage },
    });

    console.error('[Snapdoc] Caption generation failed', { projectId, error });
  }
}
```

**Change 3: Modify `handleStopCapture`** to trigger caption generation after project save.

Add `let projectId` tracking before project creation, call `generateAndApplyCaptions` at the end:

```typescript
async function handleStopCapture(): Promise<void> {
  const session = await getActiveSession();

  if (session.activeTabId !== null) {
    await sendToTab(session.activeTabId, { type: 'STOP_CAPTURE' });
  }

  let projectId: string | null = null;

  if (session.steps.length > 0) {
    const project = createProjectFromSession(session);
    await saveProject(project);
    projectId = project.id;
  }

  await saveActiveSession({ ...session, status: 'idle', activeTabId: null });
  await notifyCaptureStatus('idle');

  if (projectId) {
    void generateAndApplyCaptions(projectId);
  }
}
```

**Change 4: Add `GENERATE_CAPTIONS` case** to the message handler switch (before `default:`):

```typescript
case 'GENERATE_CAPTIONS':
  void generateAndApplyCaptions(message.payload.projectId);
  return false;
```

---

## Execution Order

```
1. src/types/ai.ts                    (NEW — no deps)
2. src/lib/api-key-manager.ts         (NEW — uses WXT storage global, no src imports)
3. src/types/messages.ts              (MODIFY — add 2 interfaces + union members)
4. src/lib/ai-caption.ts              (NEW — imports types/ai, types/step, api-key-manager)
5. src/entrypoints/background.ts      (MODIFY — imports ai-caption + getProject, 4 changes)
```

Steps 1-3 can be done in parallel. Step 4 depends on 1+2. Step 5 depends on 3+4.

No new npm dependencies needed. No manifest changes needed.

---

## Verification

After all files are created/modified:

- [ ] `npx tsc --noEmit` — zero TypeScript errors
- [ ] `npm run dev` — WXT builds successfully
- [ ] Load extension in Chrome → no errors on extension card
- [ ] **Test fallback captions (no API key):**
  - Open any webpage, DevTools console
  - `window.__snapdocStartCapture()` → click 3-5 elements → `window.__snapdocStopCapture()`
  - In background SW DevTools: check for `[Snapdoc] Captions generated` log with `source: "fallback"`
  - `chrome.storage.local.get(null)` → find the project → each step has a non-null `caption` like `Step 1: Click "Sign in"`
- [ ] **Test AI captions (with API key):**
  - In background DevTools: `chrome.storage.local.set({ 'local:apiKey': 'your-real-key-here' })`
  - Capture another 3-5 step workflow, stop capture
  - Check log: `source: "ai"`
  - Verify captions reference actual element text, follow "Step N: [Verb] the [description]" format
- [ ] **Test on-demand re-generation:**
  - Get a projectId from storage
  - `chrome.runtime.sendMessage({ type: 'GENERATE_CAPTIONS', payload: { projectId: 'the-id' } })`
  - Verify project captions are updated in storage
- [ ] **Test error handling:**
  - Set invalid key: `chrome.storage.local.set({ 'local:apiKey': 'sk-ant-invalid' })`
  - Capture and stop → should fall back to local captions with `source: 'fallback'` and `error` field
- [ ] **Test 10 steps performance:**
  - Capture 10 clicks on a real web app → captions should appear in storage within 5-15s (AI) or instantly (fallback)
- [ ] **Test API key persistence:**
  - Set key, close Chrome completely, reopen → `chrome.storage.local.get('local:apiKey')` still has key

---

## What Phase 4 does NOT include

- No `ApiKeySetup.tsx` component (Phase 5 — settings page + routing don't exist yet)
- No side panel UI for viewing/editing captions (Phase 5)
- No caption generation progress UI (Phase 5)
- No "Generate Captions" button in side panel (Phase 5 — but `GENERATE_CAPTIONS` handler is ready)
- No export of captions to Markdown/Notion (Phase 6)
- No caption regeneration for diff-changed steps only (Phase 7)

The `api-key-manager.ts` includes `validateApiKey()` and `setApiKey()` that will be used by `ApiKeySetup.tsx` in Phase 5. They are fully functional and testable via DevTools now.
