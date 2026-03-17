# Phase 6: Export Pipeline

## Context

Phases 1-5 are complete. The extension captures clicks, generates selectors, takes annotated screenshots, crops via offscreen Canvas, persists steps to storage, creates projects, generates AI captions (or fallback captions), and has a full production side panel UI with capture controls, step editor (drag-and-drop), project library, settings with API key input, and basic Markdown export. Phase 6 enhances the export pipeline: organizes export code into `src/lib/export/`, adds Notion OAuth 2.0 authentication via `chrome.identity.launchWebAuthFlow()`, and builds a Notion page exporter with parent page picker.

**Branch:** `feature/phase-6-export-pipeline`
**Scope:** 4 new files, 5 modifications, 1 deletion. No new npm dependencies (raw `fetch()` for Notion API). Add `identity` permission to manifest.

---

## Key Design Decisions

| Decision | Rationale |
|----------|-----------|
| Text-only Notion export for MVP (no images) | Notion API requires externally-hosted URLs for image blocks — not base64 data URLs. Hosting images needs R2/S3/cloud infrastructure, premature for a solo dev MVP. Text-only export with numbered steps, captions, URLs provides real value. A callout in the Notion page tells users to use Markdown export for images. |
| Raw `fetch()` instead of `@notionhq/client` SDK | The official Notion SDK is Node.js-only (requires Node 18+, has Node-specific code paths). Won't work in Chrome extension browser context. Raw `fetch()` with typed interfaces is simpler, more reliable, and adds no dependency. |
| `chrome.identity.launchWebAuthFlow()` for OAuth | Chrome's built-in OAuth flow for extensions. Opens popup, handles redirect interception, returns auth code. No backend redirect server needed. Redirect URI: `https://<extension-id>.chromiumapp.org/notion-callback`. |
| Move markdown-exporter to `src/lib/export/` | Spec places all export code in `src/lib/export/`. Current `markdown-exporter.ts` sits at `src/lib/`. Moving keeps the codebase organized before adding 3 more export files. One import path update in `ExportMenu.tsx`. |
| Client secret embedded in extension code | Standard practice for Chrome extensions doing OAuth. The secret is not truly secret in a client-side extension, but Notion OAuth scoping limits the token to only pages the user explicitly shares. A backend proxy can be added later for production. |
| Store Notion auth in `chrome.storage.local` | Same pattern as `apiKeyItem` in `api-key-manager.ts`. Uses WXT `storage.defineItem('local:notionAuth')`. Persists across browser restarts. Notion tokens don't expire — no refresh flow needed. |
| Parent page picker via Notion search API | When exporting, user needs to choose where to create the page. `POST /v1/search` returns pages the integration can access. Show a scrollable list with search. More usable than asking users to paste URLs. |
| Export progress as local React state | Notion API calls happen via `fetch()` in side panel context. No background SW involvement. Export state is managed in `ExportMenu` component. Feedback via toast (existing `onExportMessage` callback). |
| No new message types needed | Export runs entirely in the side panel context (React components calling library functions). No SW communication required. |
| Keep inline base64 for Markdown | Phase 5's markdown-exporter works well with inline base64. Self-contained files render anywhere. JSZip (Markdown + separate image folder) is a future enhancement, not MVP. |

---

## New Technology Concepts

### 1. `chrome.identity.launchWebAuthFlow()` — OAuth in Chrome Extensions

When a Chrome extension needs to authenticate with a third-party service (like Notion), it can't use a normal browser redirect flow because extensions don't have regular web pages with URLs. Chrome provides `chrome.identity.launchWebAuthFlow()` to solve this.

**How it works:**

1. You call `chrome.identity.launchWebAuthFlow({ url: authorizationUrl, interactive: true })`.
2. Chrome opens a **popup window** showing the authorization URL (Notion's consent page).
3. The user approves the connection and selects which pages to share.
4. Notion redirects to `https://<your-extension-id>.chromiumapp.org/notion-callback?code=abc123`.
5. Chrome **intercepts** this redirect — `chromiumapp.org` is reserved for extensions, so it never actually navigates to that URL. Instead, Chrome returns the full redirect URL to your code as a string.
6. You parse the `code` query parameter from the returned URL.
7. You exchange the code for an access token by POSTing to Notion's token endpoint.

**Key details:**
- `interactive: true` shows the popup. `false` silently checks for an existing session.
- The `<extension-id>` is the 32-character ID from `chrome://extensions`. During development with `wxt dev`, the ID stays stable per Chrome profile.
- Requires the `identity` permission in the manifest.
- `chrome.identity.getRedirectURL('notion-callback')` returns the full redirect URL programmatically — use this instead of hardcoding.

### 2. Notion OAuth 2.0 Flow (Authorization Code Grant)

Notion uses standard OAuth 2.0 Authorization Code flow with one unusual detail: the token exchange uses **Basic Authentication** (Base64-encoded `client_id:client_secret`) in the Authorization header, rather than sending them in the request body.

**Step-by-step:**

1. **Authorization request:** Open `https://api.notion.com/v1/oauth/authorize?client_id=XXX&response_type=code&redirect_uri=YYY&owner=user` in the OAuth popup.
2. **User approves:** They see "Allow Snapdoc to access your workspace?" and select which pages to share with the integration.
3. **Code received:** Notion redirects to the redirect URI with `?code=abc123`.
4. **Token exchange:** POST to `https://api.notion.com/v1/oauth/token` with:
   - Header: `Authorization: Basic base64(client_id:client_secret)` — `btoa()` does the Base64 encoding.
   - Body (JSON): `{ "grant_type": "authorization_code", "code": "abc123", "redirect_uri": "YYY" }`
5. **Response:** `{ "access_token": "ntn_xxx", "workspace_name": "My Workspace", "workspace_id": "xxx", "bot_id": "xxx" }`
6. **Use the token:** Include `Authorization: Bearer ntn_xxx` and `Notion-Version: 2022-06-28` in all subsequent API calls.

**Important:** Notion tokens **do not expire**. Once issued, they remain valid until the user revokes the integration in Notion settings. No refresh token flow needed.

### 3. Notion API Block Structure

The Notion API represents page content as an array of **block** objects. Each block has a `type` and type-specific content. Text is represented as **rich text arrays** with formatting options.

**Example — numbered list item with nested URL:**
```json
{
  "object": "block",
  "type": "numbered_list_item",
  "numbered_list_item": {
    "rich_text": [
      { "type": "text", "text": { "content": "Click the Settings button" } }
    ],
    "children": [
      {
        "object": "block",
        "type": "paragraph",
        "paragraph": {
          "rich_text": [
            {
              "type": "text",
              "text": { "content": "https://example.com/settings", "link": { "url": "https://example.com/settings" } },
              "annotations": { "color": "gray" }
            }
          ]
        }
      }
    ]
  }
}
```

**Block types we use:**
- `callout` — info box at top (screenshots note)
- `paragraph` — generation date
- `divider` — visual separator
- `numbered_list_item` — each step (Notion auto-numbers these)

**Page creation:** `POST /v1/pages` with `parent: { page_id }`, `properties: { title: [...] }`, `children: [blocks...]`.

**100-block limit:** Notion accepts max 100 blocks per `pages.create` request. Each step = 1 numbered_list_item with 1 nested paragraph = ~2 blocks. With 3 header blocks (callout + paragraph + divider), that's ~48 steps before hitting the limit. For projects exceeding this, `POST /v1/blocks/{block_id}/children` appends more blocks in batches. This is a future enhancement — most guides have <30 steps.

### 4. Notion API Search

`POST /v1/search` returns pages and databases the integration has access to. We use it for the parent page picker.

```json
// Request
{ "query": "Team Docs", "filter": { "property": "object", "value": "page" }, "page_size": 20 }

// Response
{ "results": [{ "object": "page", "id": "xxx", "properties": { "title": { "title": [{ "plain_text": "Team Docs" }] } } }] }
```

The integration only sees pages the user explicitly shared during the OAuth consent step.

---

## APIs Used (Verified)

| API | Source | Notes |
|-----|--------|-------|
| `chrome.identity.launchWebAuthFlow()` | Chrome Identity API | Opens OAuth popup, returns redirect URL with auth code |
| `chrome.identity.getRedirectURL()` | Chrome Identity API | Returns `https://<ext-id>.chromiumapp.org/` — base redirect URL |
| `storage.defineItem()` | WXT auto-import | For Notion auth storage (`local:notionAuth`) |
| `fetch()` | Global (side panel context) | All Notion API calls + token exchange. Works in extension pages with `host_permissions: <all_urls>` |
| Notion `/v1/oauth/authorize` | Notion OAuth | Authorization consent page |
| Notion `/v1/oauth/token` | Notion OAuth | Token exchange endpoint |
| Notion `/v1/pages` | Notion API | Create pages with block children |
| Notion `/v1/search` | Notion API | Search accessible pages for parent picker |

---

## Prerequisite: Notion Integration Setup

Before the OAuth flow works, a Notion integration must be created:

1. Go to `https://www.notion.so/my-integrations`
2. Click "New integration"
3. Name: "Snapdoc"
4. Type: **Public** (required for OAuth — internal integrations don't support OAuth)
5. Redirect URI: Run `chrome.identity.getRedirectURL('notion-callback')` in the side panel console to get the exact URL, then paste it in the Notion integration settings
6. Copy the **Client ID** and **Client Secret**
7. Set them as environment variables in `.env`:
   ```
   WXT_NOTION_CLIENT_ID=your-client-id
   WXT_NOTION_CLIENT_SECRET=your-client-secret
   ```

During `wxt dev`, the extension ID stays stable per Chrome profile. For production (Chrome Web Store), the ID is permanently assigned.

---

## Implementation Steps

### Step 1: `wxt.config.ts` (MODIFY — add `identity` permission)

Add `identity` to the permissions array. Required for `chrome.identity.launchWebAuthFlow()`.

```typescript
permissions: [
  'activeTab',
  'storage',
  'unlimitedStorage',
  'tabs',
  'sidePanel',
  'offscreen',
  'identity', // NEW: required for chrome.identity.launchWebAuthFlow()
],
```

---

### Step 2: `src/lib/export/types.ts` (NEW, ~30 lines)

Export-related types shared across all exporters and the UI.

```typescript
export type ExportFormat = 'markdown' | 'notion';

export type ExportStatus = 'idle' | 'exporting' | 'success' | 'error';

export interface ExportResult {
  success: boolean;
  message: string;
  url?: string;
}

export interface NotionAuthState {
  accessToken: string;
  workspaceName: string;
  workspaceId: string;
  botId: string;
}

export interface NotionPageOption {
  id: string;
  title: string;
}
```

---

### Step 3: Move `src/lib/markdown-exporter.ts` → `src/lib/export/markdown-exporter.ts`

Move the file with no content changes. Create the `src/lib/export/` directory. Update the one import in `ExportMenu.tsx` (handled in Step 8).

---

### Step 4: `src/lib/export/notion-auth.ts` (NEW, ~110 lines)

Full Notion OAuth 2.0 flow: authorization, token exchange, storage, disconnection. Reads client credentials from environment variables via `import.meta.env`.

```typescript
import type { NotionAuthState } from './types';

const NOTION_CLIENT_ID = (import.meta.env as Record<string, string | undefined>)
  .WXT_NOTION_CLIENT_ID?.trim() ?? '';
const NOTION_CLIENT_SECRET = (import.meta.env as Record<string, string | undefined>)
  .WXT_NOTION_CLIENT_SECRET?.trim() ?? '';

const NOTION_AUTH_URL = 'https://api.notion.com/v1/oauth/authorize';
const NOTION_TOKEN_URL = 'https://api.notion.com/v1/oauth/token';
const NOTION_API_VERSION = '2022-06-28';

export const notionAuthItem = storage.defineItem<NotionAuthState | null>(
  'local:notionAuth',
  { fallback: null },
);

export async function getNotionAuth(): Promise<NotionAuthState | null> {
  return notionAuthItem.getValue();
}

export async function clearNotionAuth(): Promise<void> {
  await notionAuthItem.setValue(null);
}

function buildAuthorizationUrl(): string {
  const redirectUri = chrome.identity.getRedirectURL('notion-callback');
  const params = new URLSearchParams({
    client_id: NOTION_CLIENT_ID,
    response_type: 'code',
    owner: 'user',
    redirect_uri: redirectUri,
  });
  return `${NOTION_AUTH_URL}?${params.toString()}`;
}

async function exchangeCodeForToken(code: string): Promise<NotionAuthState> {
  const redirectUri = chrome.identity.getRedirectURL('notion-callback');
  const credentials = btoa(`${NOTION_CLIENT_ID}:${NOTION_CLIENT_SECRET}`);

  const response = await fetch(NOTION_TOKEN_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Basic ${credentials}`,
    },
    body: JSON.stringify({
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectUri,
    }),
  });

  if (!response.ok) {
    const errorBody = await response.text();
    throw new Error(`Notion token exchange failed (${response.status}): ${errorBody}`);
  }

  const data: Record<string, string> = await response.json();

  return {
    accessToken: data.access_token,
    workspaceName: data.workspace_name,
    workspaceId: data.workspace_id,
    botId: data.bot_id,
  };
}

export async function connectNotion(): Promise<NotionAuthState> {
  if (!NOTION_CLIENT_ID) {
    throw new Error('Notion client ID not configured. Set WXT_NOTION_CLIENT_ID in .env.');
  }

  const authUrl = buildAuthorizationUrl();

  const redirectUrl = await chrome.identity.launchWebAuthFlow({
    url: authUrl,
    interactive: true,
  });

  if (!redirectUrl) {
    throw new Error('Notion authorization was cancelled.');
  }

  const url = new URL(redirectUrl);
  const code = url.searchParams.get('code');
  const error = url.searchParams.get('error');

  if (error) {
    throw new Error(`Notion authorization error: ${error}`);
  }
  if (!code) {
    throw new Error('No authorization code received from Notion.');
  }

  const authState = await exchangeCodeForToken(code);
  await notionAuthItem.setValue(authState);
  return authState;
}
```

---

### Step 5: `src/lib/export/notion-exporter.ts` (NEW, ~140 lines)

Creates a Notion page with the project's steps as numbered list items. Uses raw `fetch()`. Includes parent page search.

```typescript
import type { CapturedStep, SnapdocProject } from '../../types/step';
import type { ExportResult, NotionPageOption } from './types';
import { getNotionAuth } from './notion-auth';

const NOTION_API_BASE = 'https://api.notion.com/v1';
const NOTION_API_VERSION = '2022-06-28';

function getStepCaption(step: CapturedStep, index: number): string {
  return step.userEditedCaption ?? step.caption ?? `Step ${index + 1}`;
}

async function notionFetch(
  path: string,
  accessToken: string,
  options: RequestInit = {},
): Promise<Response> {
  return fetch(`${NOTION_API_BASE}${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Notion-Version': NOTION_API_VERSION,
      'Content-Type': 'application/json',
      ...options.headers,
    },
  });
}

export async function searchNotionPages(query: string = ''): Promise<NotionPageOption[]> {
  const auth = await getNotionAuth();
  if (!auth) throw new Error('Notion is not connected.');

  const response = await notionFetch('/search', auth.accessToken, {
    method: 'POST',
    body: JSON.stringify({
      query,
      filter: { property: 'object', value: 'page' },
      page_size: 20,
    }),
  });

  if (!response.ok) {
    throw new Error(`Notion search failed (${response.status})`);
  }

  const data = await response.json();

  return (data.results as Array<Record<string, unknown>>)
    .filter((r) => r.object === 'page')
    .map((page) => {
      let title = 'Untitled';
      const props = page.properties as Record<string, Record<string, unknown>> | undefined;

      if (props) {
        const titleProp = Object.values(props).find((p) => 'title' in p);
        if (titleProp) {
          const titleArr = titleProp.title as Array<{ plain_text: string }>;
          if (titleArr.length > 0) {
            title = titleArr.map((t) => t.plain_text).join('');
          }
        }
      }

      return { id: page.id as string, title };
    });
}

function buildNotionBlocks(project: SnapdocProject): Array<Record<string, unknown>> {
  const blocks: Array<Record<string, unknown>> = [];

  // Info callout
  blocks.push({
    object: 'block', type: 'callout',
    callout: {
      rich_text: [{ type: 'text', text: { content: 'Screenshots are available in the Markdown export. Notion image support coming soon.' } }],
      icon: { type: 'emoji', emoji: '📸' },
    },
  });

  // Generation date
  blocks.push({
    object: 'block', type: 'paragraph',
    paragraph: {
      rich_text: [{
        type: 'text',
        text: { content: `Generated by Snapdoc on ${new Date(project.createdAt).toLocaleDateString()}` },
        annotations: { italic: true, color: 'gray' },
      }],
    },
  });

  // Divider
  blocks.push({ object: 'block', type: 'divider', divider: {} });

  // Steps as numbered list items with nested URL
  project.steps.forEach((step, index) => {
    const caption = getStepCaption(step, index);

    blocks.push({
      object: 'block', type: 'numbered_list_item',
      numbered_list_item: {
        rich_text: [{ type: 'text', text: { content: caption } }],
        children: [{
          object: 'block', type: 'paragraph',
          paragraph: {
            rich_text: [{
              type: 'text',
              text: { content: step.url, link: { url: step.url } },
              annotations: { color: 'gray' },
            }],
          },
        }],
      },
    });
  });

  return blocks;
}

export async function exportToNotion(
  project: SnapdocProject,
  parentPageId: string,
): Promise<ExportResult> {
  try {
    const auth = await getNotionAuth();
    if (!auth) throw new Error('Notion is not connected. Please connect in Settings.');

    const blocks = buildNotionBlocks(project);

    const response = await notionFetch('/pages', auth.accessToken, {
      method: 'POST',
      body: JSON.stringify({
        parent: { page_id: parentPageId },
        properties: {
          title: [{ type: 'text', text: { content: project.name } }],
        },
        children: blocks,
      }),
    });

    if (!response.ok) {
      const errorBody = await response.text();
      throw new Error(`Notion page creation failed (${response.status}): ${errorBody}`);
    }

    const page: { id: string } = await response.json();
    const pageUrl = `https://notion.so/${page.id.replace(/-/g, '')}`;

    return { success: true, message: `Page created: "${project.name}"`, url: pageUrl };
  } catch (error) {
    return {
      success: false,
      message: error instanceof Error ? error.message : 'Failed to export to Notion',
    };
  }
}
```

---

### Step 6: `src/entrypoints/sidepanel/components/NotionAuthButton.tsx` (NEW, ~90 lines)

Notion connect/disconnect UI for the Settings page. Follows `ApiKeySetup.tsx` pattern.

- Uses `notionAuthItem.watch()` for reactive state
- "Connect to Notion" button triggers `connectNotion()` OAuth popup
- "Disconnect" button calls `clearNotionAuth()`
- Shows workspace name when connected
- Error/success feedback inline

---

### Step 7: `src/entrypoints/sidepanel/pages/SettingsPage.tsx` (MODIFY)

Add `NotionAuthButton` below `ApiKeySetup`:

```typescript
import { NotionAuthButton } from '../components/NotionAuthButton';
// ... existing code ...
<ApiKeySetup />
<NotionAuthButton />  {/* NEW */}
```

---

### Step 8: `src/entrypoints/sidepanel/components/ExportMenu.tsx` (MODIFY — rewrite, ~150 lines)

Major enhancement. Replace `<details>` dropdown with controlled state. Add:
- Notion export option (active when connected, shows "Connect first" otherwise)
- Page picker sub-menu (search input + scrollable page list)
- Export progress state ("Exporting..." on button)
- `onExportMessage` callback prop for toast feedback
- Click-outside handler to close dropdown

Key changes:
- Updated import path: `../../../lib/export/markdown-exporter`
- Import `exportToNotion`, `searchNotionPages` from `../../../lib/export/notion-exporter`
- Import `getNotionAuth` from `../../../lib/export/notion-auth`
- If Notion not connected, clicking "Notion" navigates to Settings
- Page picker: inline search, scrollable list, "No pages found" empty state

---

### Step 9: `src/entrypoints/sidepanel/pages/EditorPage.tsx` (MODIFY)

Pass `onExportMessage` to `ExportMenu` to use the existing toast system:

```typescript
// Line 275, before:
rightAction={<ExportMenu project={project} />}

// After:
rightAction={
  <ExportMenu
    project={project}
    onExportMessage={(message, isError) => {
      showToast({ message: isError ? `Export failed: ${message}` : message });
    }}
  />
}
```

---

### Step 10: Delete old `src/lib/markdown-exporter.ts`

After moving to `src/lib/export/markdown-exporter.ts` (Step 3) and updating the import in `ExportMenu.tsx` (Step 8), delete the old file.

---

## Execution Order

```
LAYER 1 — Foundation (all parallel)
  1. wxt.config.ts                            (MODIFY — add 'identity')
  2. src/lib/export/types.ts                  (NEW)
  3. Move markdown-exporter → src/lib/export/ (MOVE)

LAYER 2 — Core export logic (depends on Layer 1)
  4. src/lib/export/notion-auth.ts            (NEW)
  5. src/lib/export/notion-exporter.ts        (NEW, depends on 2 + 4)

LAYER 3 — UI components (depends on Layer 2)
  6. components/NotionAuthButton.tsx           (NEW, depends on 4)
  7. pages/SettingsPage.tsx                    (MODIFY, depends on 6)

LAYER 4 — Integration (depends on all)
  8. components/ExportMenu.tsx                 (MODIFY/REWRITE, depends on 3 + 5)
  9. pages/EditorPage.tsx                      (MODIFY, depends on 8)
  10. Delete old src/lib/markdown-exporter.ts  (depends on 3 + 8)
```

---

## File Summary

| File | Action | Lines (est.) |
|------|--------|-------------|
| `wxt.config.ts` | MODIFY | +1 line |
| `src/lib/export/types.ts` | NEW | ~30 |
| `src/lib/export/markdown-exporter.ts` | MOVE | 43 (unchanged) |
| `src/lib/export/notion-auth.ts` | NEW | ~110 |
| `src/lib/export/notion-exporter.ts` | NEW | ~140 |
| `components/NotionAuthButton.tsx` | NEW | ~90 |
| `pages/SettingsPage.tsx` | MODIFY | +2 lines |
| `components/ExportMenu.tsx` | REWRITE | ~150 |
| `pages/EditorPage.tsx` | MODIFY | +5 lines |
| `src/lib/markdown-exporter.ts` | DELETE | -43 |

**Total: 4 new files, 5 modifications, 1 deletion, 0 new npm dependencies**

---

## Verification

- [ ] `npx tsc --noEmit` — zero TypeScript errors
- [ ] `npm run dev` — WXT builds, extension loads without errors
- [ ] **Markdown export still works:** Export > Markdown downloads `.md` with steps and inline images
- [ ] **Notion OAuth connection:**
  - Settings > "Connect to Notion" → Notion consent popup opens
  - User approves → Settings shows "Connected to: [workspace name]"
  - "Disconnect" clears auth → status shows "Connect your Notion workspace..."
  - Re-connecting works after disconnect
- [ ] **Notion export:**
  - Export > Notion → page picker appears with accessible pages
  - Search filters page list
  - Select page → toast "Exporting to Notion..." → toast "Page created: [name]"
  - Open Notion → new page exists with title, callout, numbered steps, URLs
- [ ] **Error handling:**
  - Export > Notion when not connected → navigates to Settings
  - OAuth popup closed without approving → error message "cancelled"
  - Invalid/revoked token → error message in toast
  - No pages shared with integration → "No pages found" with guidance text
- [ ] **Layout:** No horizontal scrolling at 320-400px width

---

## What Phase 6 does NOT include

- No images in Notion export (requires external hosting — future enhancement)
- No JSZip Markdown export (future enhancement for Markdown + separate images folder)
- No Confluence export (Phase 8 or beyond)
- No batch block appending for 50+ step projects (future enhancement)
- No token refresh flow (Notion tokens don't expire)
