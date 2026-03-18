function parseUrl(value: string | undefined): URL | null {
  if (!value) {
    return null;
  }

  try {
    return new URL(value);
  } catch {
    return null;
  }
}

export function getUnsupportedPageReason(url: string | undefined): string | null {
  const parsedUrl = parseUrl(url);

  if (!parsedUrl) {
    return 'Open a webpage to start capture.';
  }

  if (parsedUrl.protocol === 'file:') {
    return 'Snapdoc cannot capture local file pages.';
  }

  if (parsedUrl.protocol === 'chrome:' || parsedUrl.protocol === 'edge:') {
    return 'Snapdoc cannot capture browser internal pages.';
  }

  if (parsedUrl.protocol === 'chrome-extension:' || parsedUrl.protocol === 'moz-extension:') {
    return 'Snapdoc cannot capture extension pages.';
  }

  if (!['http:', 'https:'].includes(parsedUrl.protocol)) {
    return 'Snapdoc can only capture normal website pages.';
  }

  if (
    parsedUrl.hostname === 'chromewebstore.google.com' ||
    parsedUrl.hostname.endsWith('.chromewebstore.google.com')
  ) {
    return 'Snapdoc cannot capture the Chrome Web Store.';
  }

  return null;
}

export function isCapturableUrl(url: string | undefined): boolean {
  return getUnsupportedPageReason(url) === null;
}
