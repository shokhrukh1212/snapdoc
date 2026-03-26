import { useCallback, useEffect, useState } from 'react';
import { EditorPage } from './EditorPage';
import { ErrorBoundary } from '../sidepanel/components/ErrorBoundary';
import {
  NavigationProvider,
  type NavigationParams,
  type View,
} from '../sidepanel/context/NavigationContext';
import { ToastProvider } from '../sidepanel/context/ToastContext';
import {
  buildEditorUrl,
  parseEditorLocation,
  type EditorSurfaceView,
} from '../../lib/editor-url';

function toEditorView(view: EditorSurfaceView): View {
  return view === 'diff-results' ? 'diff-results' : 'editor';
}

export function App() {
  const [params, setParams] = useState<NavigationParams>(() => ({
    projectId: parseEditorLocation(window.location).projectId ?? undefined,
  }));
  const [currentView, setCurrentView] = useState<View>(() =>
    toEditorView(parseEditorLocation(window.location).view),
  );

  useEffect(() => {
    function handlePopState(): void {
      const nextRoute = parseEditorLocation(window.location);
      setParams({ projectId: nextRoute.projectId ?? undefined });
      setCurrentView(toEditorView(nextRoute.view));
    }

    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
    };
  }, []);

  const navigateTo = useCallback(
    (view: View, nextParams?: NavigationParams) => {
      if (view === 'library') {
        void (async () => {
          await chrome.sidePanel.open({
            windowId: chrome.windows.WINDOW_ID_CURRENT,
          });

          for (const delayMs of [0, 150, 400]) {
            if (delayMs > 0) {
              await new Promise((resolve) => {
                setTimeout(resolve, delayMs);
              });
            }

            try {
              await chrome.runtime.sendMessage({
                type: 'OPEN_LIBRARY_IN_SIDE_PANEL',
              });
            } catch {
              // Side panel may still be mounting; retry on the next delay.
            }
          }
        })();
        return;
      }

      const mergedParams = {
        ...params,
        ...nextParams,
      };

      if (!mergedParams.projectId) {
        return;
      }

      const nextView = view === 'diff-results' ? 'diff-results' : 'editor';
      const nextUrl = buildEditorUrl(mergedParams.projectId, nextView);
      window.history.pushState({}, '', nextUrl);
      setParams(mergedParams);
      setCurrentView(view);
    },
    [params],
  );
  const goBack = useCallback(() => {
    navigateTo('library');
  }, [navigateTo]);

  return (
    <ErrorBoundary>
      <ToastProvider>
        <NavigationProvider
          value={{
            canGoBack: false,
            currentView,
            goBack,
            params,
            navigateTo,
          }}
        >
          <div className="min-h-screen bg-gray-50 text-gray-900">
            {currentView === 'diff-results' ? (
              <EditorPage initialMode="diff-review" />
            ) : (
              <EditorPage />
            )}
          </div>
        </NavigationProvider>
      </ToastProvider>
    </ErrorBoundary>
  );
}
