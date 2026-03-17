import type { NotionAuthState } from './types';

const NOTION_CLIENT_ID = (import.meta.env as Record<string, string | undefined>)
  .WXT_NOTION_CLIENT_ID?.trim() ?? '';
const NOTION_CLIENT_SECRET = (import.meta.env as Record<string, string | undefined>)
  .WXT_NOTION_CLIENT_SECRET?.trim() ?? '';
const NOTION_AUTH_URL = 'https://api.notion.com/v1/oauth/authorize';
const NOTION_TOKEN_URL = 'https://api.notion.com/v1/oauth/token';

export const notionAuthItem = storage.defineItem<NotionAuthState | null>(
  'local:notionAuth',
  { fallback: null },
);

function assertNotionConfig(): void {
  if (!NOTION_CLIENT_ID) {
    throw new Error(
      'Notion client ID not configured. Set WXT_NOTION_CLIENT_ID in .env.',
    );
  }

  if (!NOTION_CLIENT_SECRET) {
    throw new Error(
      'Notion client secret not configured. Set WXT_NOTION_CLIENT_SECRET in .env.',
    );
  }
}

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
  assertNotionConfig();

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
    throw new Error(
      `Notion token exchange failed (${response.status}): ${errorBody}`,
    );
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
  assertNotionConfig();

  const redirectUrl = await chrome.identity.launchWebAuthFlow({
    url: buildAuthorizationUrl(),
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
