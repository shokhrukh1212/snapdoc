function toOriginPattern(origin: string): string {
  return `${origin}/*`;
}

const ALL_URLS_PATTERN = '<all_urls>';

export function getHttpOrigins(urls: string[]): string[] {
  const origins = new Set<string>();

  for (const value of urls) {
    try {
      const parsed = new URL(value);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        origins.add(parsed.origin);
      }
    } catch {
      continue;
    }
  }

  return [...origins];
}

export async function hasOriginPermission(origin: string): Promise<boolean> {
  return chrome.permissions.contains({
    origins: [toOriginPattern(origin)],
  });
}

export async function requestOriginPermission(origin: string): Promise<boolean> {
  return chrome.permissions.request({
    origins: [toOriginPattern(origin)],
  });
}

export async function hasAllUrlsPermission(): Promise<boolean> {
  return chrome.permissions.contains({
    origins: [ALL_URLS_PATTERN],
  });
}

export async function requestAllUrlsPermission(): Promise<boolean> {
  return chrome.permissions.request({
    origins: [ALL_URLS_PATTERN],
  });
}

export async function ensureOriginPermissionFromUserGesture(
  url: string | undefined,
  failureMessage: string,
): Promise<void> {
  if (!url) {
    throw new Error(failureMessage);
  }

  const origin = new URL(url).origin;

  if (await hasOriginPermission(origin)) {
    return;
  }

  const granted = await requestOriginPermission(origin);

  if (!granted) {
    throw new Error(
      `Snapdoc needs access to ${new URL(origin).hostname} before it can continue.`,
    );
  }
}

export async function ensureCapturePermissionFromUserGesture(): Promise<void> {
  if (await hasAllUrlsPermission()) {
    return;
  }

  const granted = await requestAllUrlsPermission();

  if (!granted) {
    throw new Error(
      'Snapdoc needs screenshot access before it can capture this workflow.',
    );
  }
}
