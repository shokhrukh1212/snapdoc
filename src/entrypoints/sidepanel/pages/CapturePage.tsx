import { useEffect } from 'react';
import { CaptureControls } from '../components/CaptureControls';
import { NavHeader } from '../components/NavHeader';
import { useNavigation } from '../context/NavigationContext';
import { useCaptureState } from '../hooks/useCaptureState';

export function CapturePage() {
  const { navigateTo } = useNavigation();
  const {
    session,
    lastProjectId,
    captionStatus,
    captionSource,
    captionError,
    captureError,
    startCapture,
    stopCapture,
  } = useCaptureState();

  useEffect(() => {
    if (session.status === 'idle' && lastProjectId) {
      navigateTo('editor', { projectId: lastProjectId });
    }
  }, [lastProjectId, navigateTo, session.status]);

  return (
    <div className="flex min-h-screen flex-col bg-gray-50">
      <NavHeader title="Capture" showBack />

      <div className="flex-1 space-y-4 p-4">
        <CaptureControls
          status={session.status}
          stepCount={session.steps.length}
          onStart={() => {
            void startCapture();
          }}
          onStop={() => {
            void stopCapture();
          }}
        />

        <div className="rounded-3xl bg-white p-5 shadow-sm ring-1 ring-gray-200">
          <h2 className="text-base font-semibold text-gray-900">How it works</h2>
          <div className="mt-3 space-y-2 text-sm leading-6 text-gray-600">
            <p>1. Start capture from this panel.</p>
            <p>2. Switch back to the active tab and perform the workflow once.</p>
            <p>3. Return here, stop capture, and review the generated steps.</p>
          </div>
        </div>

        <div className="rounded-3xl bg-white p-5 shadow-sm ring-1 ring-gray-200">
          <h2 className="text-base font-semibold text-gray-900">Processing</h2>
          <p className="mt-2 text-sm leading-6 text-gray-600">
            Capture status: <span className="font-medium text-gray-900">{session.status}</span>
          </p>
          <p className="mt-1 text-sm leading-6 text-gray-600">
            Caption status:{' '}
            <span className="font-medium text-gray-900">
              {captionStatus}
              {captionSource ? ` (${captionSource})` : ''}
            </span>
          </p>

          {captionError ? (
            <div className="mt-3 rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-800">
              {captionError}
            </div>
          ) : null}

          {captureError ? (
            <div className="mt-3 rounded-2xl bg-red-50 px-4 py-3 text-sm text-red-700">
              {captureError}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
