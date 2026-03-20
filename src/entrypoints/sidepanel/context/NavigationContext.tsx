import { createContext, useContext, type ReactNode } from 'react';

export type View =
  | 'library'
  | 'capture'
  | 'editor'
  | 'settings'
  | 'diff-results';

export interface NavigationParams {
  projectId?: string;
}

export interface NavigationContextValue {
  canGoBack: boolean;
  currentView: View;
  goBack: () => void;
  params: NavigationParams;
  navigateTo: (view: View, params?: NavigationParams) => void;
}

const NavigationContext = createContext<NavigationContextValue | null>(null);

export function NavigationProvider({
  children,
  value,
}: {
  children: ReactNode;
  value: NavigationContextValue;
}) {
  return (
    <NavigationContext.Provider value={value}>
      {children}
    </NavigationContext.Provider>
  );
}

export function useNavigation(): NavigationContextValue {
  const context = useContext(NavigationContext);

  if (!context) {
    throw new Error('useNavigation must be used within NavigationProvider');
  }

  return context;
}
