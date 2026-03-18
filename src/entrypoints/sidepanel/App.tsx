import { useCallback, useState } from 'react';
import {
  NavigationProvider,
  type NavigationParams,
  type View,
} from './context/NavigationContext';
import { CapturePage } from './pages/CapturePage';
import { DiffResultsPage } from './pages/DiffResultsPage';
import { EditorPage } from './pages/EditorPage';
import { ProjectLibraryPage } from './pages/ProjectLibraryPage';
import { SettingsPage } from './pages/SettingsPage';
import { ErrorBoundary } from './components/ErrorBoundary';

export function App() {
  const [currentView, setCurrentView] = useState<View>('library');
  const [params, setParams] = useState<NavigationParams>({});

  const navigateTo = useCallback((view: View, nextParams?: NavigationParams) => {
    setCurrentView(view);
    setParams(nextParams ?? {});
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
        return <DiffResultsPage />;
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
      <NavigationProvider value={{ currentView, params, navigateTo }}>
        <div className="flex min-h-screen flex-col bg-gray-50 text-gray-900">
          {renderCurrentView()}
        </div>
      </NavigationProvider>
    </ErrorBoundary>
  );
}
