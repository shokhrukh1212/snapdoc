import { captureOnboardingDismissedItem } from '../../../lib/preferences';
import { describeRecentAction } from '../../../lib/step-presenters';
import { TRUST_COPY_LINES } from '../../../lib/trust-copy';
import { CaptureControls } from '../components/CaptureControls';
import { NavHeader } from '../components/NavHeader';
import { useNavigation } from '../context/NavigationContext';
import { useChromeStorage } from '../hooks/useChromeStorage';
import { useCaptureState } from '../hooks/useCaptureState';

const ONBOARDING_STEPS = [
  {
    title: 'Start',
    description: 'Begin capture from this panel.',
  },
  {
    title: 'Perform',
    description:
      'Work through the flow in the current tab without pausing for screenshots.',
  },
  {
    title: 'Review',
    description:
      'Snapdoc opens the dedicated editor so you can refine and export.',
  },
] as const;

export function CapturePage() {
  const { navigateTo } = useNavigation();
  const [onboardingDismissed, setOnboardingDismissed, onboardingHydrated] = useChromeStorage(
    captureOnboardingDismissedItem,
    false,
  );
  const {
    session,
    finalizedStepCount,
    captionStatus,
    captionSource,
    captionError,
    captureError,
    isFinalizingCapture,
    startCapture,
    stopCapture,
  } = useCaptureState();

  const isCaptureFinalizing =
    isFinalizingCapture || captionStatus === 'generating';
  const isCaptureActive =
    session.status === 'capturing' ||
    (session.status === 'processing' && !isCaptureFinalizing);
  const recentActions = isCaptureActive
    ? session.steps
        .slice(-3)
        .reverse()
        .map((step) => describeRecentAction(step))
    : [];
  const displayStepCount = isCaptureActive
    ? session.steps.length
    : finalizedStepCount;
  const showProcessingCard =
    isFinalizingCapture ||
    captionStatus === 'generating' ||
    captionStatus === 'error' ||
    (captionStatus === 'complete' && session.status !== 'idle');

  return (
    <div className="flex min-h-screen flex-col bg-gray-50">
      <NavHeader title="Capture" showBack />

      <div className="flex-1 space-y-4 p-4">
        <CaptureControls
          status={session.status}
          stepCount={displayStepCount}
          isFinalizingCapture={isFinalizingCapture}
          captionStatus={captionStatus}
          captionSource={captionSource}
          recentActionLabels={recentActions}
          onStart={() => {
            void startCapture();
          }}
          onStop={() => {
            void stopCapture();
          }}
        />

        {captureError ? (
          <div className="rounded-[28px] border border-red-200 bg-red-50 px-5 py-4 shadow-sm">
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-red-700">
              Capture unavailable
            </p>
            <p className="mt-2 text-sm leading-6 text-red-800">
              {captureError}
            </p>
          </div>
        ) : null}

        {onboardingHydrated && !onboardingDismissed ? (
          <div className="rounded-[28px] bg-white p-5 shadow-sm ring-1 ring-gray-200">
            <div>
              <h2 className="text-base font-semibold text-gray-900">
                First capture
              </h2>
              <p className="mt-2 text-sm leading-6 text-gray-600">
                Start once, perform the workflow normally, then review the finished guide in the editor tab.
              </p>
            </div>

            <div className="mt-4 grid gap-3">
              {ONBOARDING_STEPS.map((step, index) => (
                <div
                  key={step.title}
                  className="flex items-start gap-3 rounded-2xl bg-gray-50 px-4 py-3"
                >
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-amber-100 text-sm font-semibold text-amber-900">
                    {index + 1}
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-gray-900">{step.title}</p>
                    <p className="mt-1 text-sm leading-6 text-gray-600">
                      {step.description}
                    </p>
                  </div>
                </div>
              ))}
            </div>

            <button
              type="button"
              onClick={() => {
                void setOnboardingDismissed(true);
              }}
              className="mt-4 rounded-2xl border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 transition hover:bg-gray-50"
            >
              Don't show again
            </button>
          </div>
        ) : onboardingHydrated ? (
          <div className="rounded-[28px] bg-white p-5 shadow-sm ring-1 ring-gray-200">
            <h2 className="text-base font-semibold text-gray-900">Quick reminder</h2>
            <p className="mt-2 text-sm leading-6 text-gray-600">
              Start capture, perform the flow once, then review the generated guide in the full editor.
            </p>
          </div>
        ) : null}

        <div className="rounded-[28px] bg-white p-5 shadow-sm ring-1 ring-gray-200">
          <h2 className="text-base font-semibold text-gray-900">
            Privacy and trust
          </h2>
          <div className="mt-3 space-y-2 text-sm leading-6 text-gray-600">
            {TRUST_COPY_LINES.map((line) => (
              <p key={line}>{line}</p>
            ))}
          </div>
        </div>

        {showProcessingCard ? (
          <div className="rounded-[28px] bg-white p-5 shadow-sm ring-1 ring-gray-200">
            <h2 className="text-base font-semibold text-gray-900">Processing</h2>

            {session.status === 'processing' ? (
              <p className="mt-2 text-sm leading-6 text-gray-600">
                Snapdoc is finishing this capture and preparing the editor.
              </p>
            ) : null}

            {captionStatus === 'generating' ? (
              <p className="mt-2 text-sm leading-6 text-gray-600">
                Captions are being generated
                {captionSource ? ` with ${captionSource}` : ''}.
              </p>
            ) : null}

            {captionStatus === 'complete' && session.status !== 'idle' ? (
              <p className="mt-2 text-sm leading-6 text-gray-600">
                Captions are ready{captionSource ? ` (${captionSource})` : ''}.
              </p>
            ) : null}

            {captionError ? (
              <div className="mt-3 rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-800">
                {captionError}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}
