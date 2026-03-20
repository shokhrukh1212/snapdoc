type NavigationCallback = (url: string, title: string) => void;
type EventRegistrar = (
  target: EventTarget,
  type: string,
  listener: EventListenerOrEventListenerObject,
  options?: AddEventListenerOptions | boolean,
) => void;

interface LocationChangeEventDetail {
  newUrl: URL;
  oldUrl: URL;
}

function findMainContentElement(): HTMLElement {
  const candidates = [
    document.querySelector('main'),
    document.querySelector('[role="main"]'),
    document.querySelector('#app'),
    document.querySelector('#root'),
    document.body,
  ];

  return (candidates.find((candidate): candidate is HTMLElement => candidate instanceof HTMLElement) ?? document.body);
}

function snapshotChildren(element: HTMLElement): Element[] {
  return Array.from(element.children);
}

export function setupNavigationDetection(
  addEventListener: EventRegistrar,
  onNavigate: NavigationCallback,
): () => void {
  let lastReportedUrl = window.location.href;
  let lastReportedAt = 0;

  const reportNavigation = (url: string, title: string) => {
    const now = Date.now();
    if (url === lastReportedUrl && now - lastReportedAt < 500) {
      return;
    }

    lastReportedUrl = url;
    lastReportedAt = now;
    onNavigate(url, title);
  };

  const handleLocationChange = (event: Event) => {
    const customEvent = event as CustomEvent<LocationChangeEventDetail>;
    reportNavigation(customEvent.detail.newUrl.href, document.title);
  };

  const handleNativeNavigation = () => {
    reportNavigation(window.location.href, document.title);
  };

  window.addEventListener('wxt:locationchange', handleLocationChange as EventListener);
  addEventListener(window, 'popstate', handleNativeNavigation);
  addEventListener(window, 'hashchange', handleNativeNavigation);

  const mainContent = findMainContentElement();
  let previousChildren = snapshotChildren(mainContent);
  let mutationTimeout: number | null = null;

  const observer = new MutationObserver(() => {
    if (mutationTimeout !== null) {
      window.clearTimeout(mutationTimeout);
    }

    mutationTimeout = window.setTimeout(() => {
      const currentChildren = snapshotChildren(mainContent);
      const retainedChildren = previousChildren.filter((child) =>
        currentChildren.includes(child),
      ).length;

      const replacedRatio =
        previousChildren.length === 0
          ? 0
          : 1 - retainedChildren / previousChildren.length;

      if (replacedRatio >= 0.5 && currentChildren.length > 0) {
        reportNavigation(window.location.href, document.title);
      }

      previousChildren = currentChildren;
      mutationTimeout = null;
    }, 300);
  });

  observer.observe(mainContent, {
    childList: true,
    subtree: false,
  });

  return () => {
    if (mutationTimeout !== null) {
      window.clearTimeout(mutationTimeout);
    }

    observer.disconnect();
    window.removeEventListener(
      'wxt:locationchange',
      handleLocationChange as EventListener,
    );
  };
}
