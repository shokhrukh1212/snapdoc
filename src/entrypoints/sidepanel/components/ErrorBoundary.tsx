import { Component, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

export class ErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = {
    hasError: false,
  };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    console.error('[Snapdoc] Side panel render failed', { error, errorInfo });
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-gray-50 p-4">
          <div className="max-w-sm rounded-3xl border border-red-200 bg-white p-6 shadow-sm ring-1 ring-red-100">
            <h1 className="text-lg font-semibold text-gray-900">
              The side panel hit an unexpected error
            </h1>
            <p className="mt-3 text-sm leading-6 text-gray-600">
              Reload the extension side panel and try again. Your saved projects
              are still stored locally.
            </p>
            <button
              type="button"
              onClick={() => {
                window.location.reload();
              }}
              className="mt-5 rounded-2xl bg-gray-950 px-4 py-2 text-sm font-medium text-white transition hover:bg-gray-800"
            >
              Reload panel
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
