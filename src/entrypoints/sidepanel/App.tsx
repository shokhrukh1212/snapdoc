import { useCallback, useEffect, useState } from 'react';
import {
  NavigationProvider,
  type NavigationParams,
  type View,
} from './context/NavigationContext';
import { ToastProvider } from './context/ToastContext';
import { CapturePage } from './pages/CapturePage';
import { EditorPage } from './pages/EditorPage';
import { ProjectLibraryPage } from './pages/ProjectLibraryPage';
import { SettingsPage } from './pages/SettingsPage';
import { ErrorBoundary } from './components/ErrorBoundary';
import type { SnapdocMessage } from '../../types/messages';

function isSnapdocMessage(value: unknown): value is SnapdocMessage {
  return (
    typeof value === 'object' &&
    value !== null &&
    'type' in value &&
    typeof value.type === 'string'
  );
}

export function App() {
  const [currentView, setCurrentView] = useState<View>('library');
  const [params, setParams] = useState<NavigationParams>({});

  const navigateTo = useCallback((view: View, nextParams?: NavigationParams) => {
    setCurrentView(view);
    setParams(nextParams ?? {});
  }, []);
  const goBack = useCallback(() => {
    setCurrentView('library');
    setParams({});
  }, []);

  useEffect(() => {
    const handleMessage = (message: unknown): void => {
      if (!isSnapdocMessage(message)) {
        return;
      }

      if (message.type === 'OPEN_LIBRARY_IN_SIDE_PANEL') {
        setCurrentView('library');
        setParams({});
      }
    };

    browser.runtime.onMessage.addListener(handleMessage);
    return () => {
      browser.runtime.onMessage.removeListener(handleMessage);
    };
  }, []);

  function renderCurrentView() {
    switch (currentView) {
      case 'library':
        return <ProjectLibraryPage />;
      case 'capture':
        return <CapturePage />;
      case 'editor':
        return <EditorPage />;
      case 'diff-results':
        return <EditorPage initialMode="diff-review" />;
      case 'settings':
        return <SettingsPage />;
      default: {
        const exhaustiveCheck: never = currentView;
        return exhaustiveCheck;
      }
    }
  }

  return (
    <ErrorBoundary>
      <ToastProvider>
        <NavigationProvider
          value={{
            canGoBack: true,
            currentView,
            goBack,
            params,
            navigateTo,
          }}
        >
          <div className="flex min-h-screen flex-col bg-gray-50 text-gray-900">
            {renderCurrentView()}
          </div>
        </NavigationProvider>
      </ToastProvider>
    </ErrorBoundary>
  );
}
