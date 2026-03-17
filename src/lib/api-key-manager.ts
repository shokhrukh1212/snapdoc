const CLAUDE_API_BASE_URL = 'https://api.anthropic.com/v1';
const CLAUDE_VALIDATION_MODELS = [
  'claude-3-5-haiku-20241022',
  'claude-3-5-haiku-latest',
  'claude-3-haiku-20240307',
] as const;
const ENV_API_KEY = (import.meta.env as Record<string, string | undefined>)
  .WXT_CLAUDE_API_KEY?.trim() ?? '';

export const apiKeyItem = storage.defineItem<string>('local:apiKey', {
  fallback: '',
});

export async function getApiKey(): Promise<string> {
  if (ENV_API_KEY) {
    return ENV_API_KEY;
  }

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
    let lastStatus: number | null = null;

    for (const model of CLAUDE_VALIDATION_MODELS) {
      const response = await fetch(`${CLAUDE_API_BASE_URL}/messages`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': key,
          'anthropic-version': '2023-06-01',
          'anthropic-dangerous-direct-browser-access': 'true',
        },
        body: JSON.stringify({
          model,
          max_tokens: 1,
          messages: [{ role: 'user', content: 'Hi' }],
        }),
      });

      if (response.ok) {
        return null;
      }

      lastStatus = response.status;

      if (response.status === 404) {
        continue;
      }

      if (response.status === 401) {
        return 'Invalid API key. Please check your key and try again.';
      }

      if (response.status === 403) {
        return 'API key does not have permission to access this resource.';
      }

      return `API validation failed with status ${response.status}.`;
    }

    return `API validation failed with status ${lastStatus ?? 'unknown'}: no supported Claude model was available for this key.`;
  } catch (error) {
    if (error instanceof TypeError && error.message.includes('fetch')) {
      return 'Network error. Please check your internet connection.';
    }

    return error instanceof Error ? error.message : 'Unknown validation error.';
  }
}
