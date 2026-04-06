import { captureOnboardingDismissedItem } from '../../../lib/preferences';
import { describeRecentAction } from '../../../lib/step-presenters';
import { TRUST_COPY_LINES } from '../../../lib/trust-copy';
import { CaptureControls } from '../components/CaptureControls';
import { NavHeader } from '../components/NavHeader';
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
    <div className="flex min-h-screen flex-col bg-[var(--snapdoc-page-bg)]">
      <NavHeader title="Capture" showBack />

      <div className="flex-1 space-y-3 p-4">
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
          <div className="rounded-[24px] border border-red-200 bg-red-50 p-5">
            <p className="snap-type-badge text-red-700">
              Capture unavailable
            </p>
            <p className="mt-2 text-[13px] text-red-800">
              {captureError}
            </p>
          </div>
        ) : null}

        {onboardingHydrated && !onboardingDismissed ? (
          <div className="rounded-[24px] border border-[var(--snapdoc-border)] bg-[var(--snapdoc-card-bg)] p-5 shadow-[var(--snapdoc-shadow-card)]">
            <div>
              <h2 className="snap-type-guide-title">
                First capture
              </h2>
              <p className="mt-2 text-[13px] text-[var(--snapdoc-text-secondary)]">
                Start once, perform the workflow normally, then review the finished guide in the editor tab.
              </p>
            </div>

            <div className="mt-4 grid gap-2.5">
              {ONBOARDING_STEPS.map((step, index) => (
                <div
                  key={step.title}
                  className="flex items-start gap-3 rounded-[16px] bg-[var(--snapdoc-hover-bg)] px-4 py-3"
                >
                  <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-amber-100 text-[12px] font-semibold text-amber-900">
                    {index + 1}
                  </div>
                  <div>
                    <p className="text-[13px] font-semibold text-[var(--snapdoc-text-primary)]">{step.title}</p>
                    <p className="mt-0.5 text-[13px] text-[var(--snapdoc-text-secondary)]">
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
              className="snap-focus-ring snap-ghost-button mt-4 rounded-lg border border-[var(--snapdoc-border)] px-3.5 py-2 text-[13px] font-medium text-[var(--snapdoc-text-secondary)]"
            >
              Don't show again
            </button>
          </div>
        ) : onboardingHydrated ? (
          <div className="rounded-[24px] border border-[var(--snapdoc-border)] bg-[var(--snapdoc-card-bg)] p-5 shadow-[var(--snapdoc-shadow-card)]">
            <h2 className="snap-type-guide-title">Quick reminder</h2>
            <p className="mt-2 text-[13px] text-[var(--snapdoc-text-secondary)]">
              Start capture, perform the flow once, then review the generated guide in the full editor.
            </p>
          </div>
        ) : null}

        <div className="rounded-[24px] border border-[var(--snapdoc-border)] bg-[var(--snapdoc-card-bg)] p-5 shadow-[var(--snapdoc-shadow-card)]">
          <h2 className="snap-type-guide-title">
            Privacy and trust
          </h2>
          <div className="mt-3 space-y-2 text-[13px] text-[var(--snapdoc-text-secondary)]">
            {TRUST_COPY_LINES.map((line) => (
              <p key={line}>{line}</p>
            ))}
          </div>
        </div>

        {showProcessingCard ? (
          <div className="rounded-[24px] border border-[var(--snapdoc-border)] bg-[var(--snapdoc-card-bg)] p-5 shadow-[var(--snapdoc-shadow-card)]">
            <h2 className="snap-type-guide-title">Processing</h2>

            {session.status === 'processing' ? (
              <p className="mt-2 text-[13px] text-[var(--snapdoc-text-secondary)]">
                Snapdoc is finishing this capture and preparing the editor.
              </p>
            ) : null}

            {captionStatus === 'generating' ? (
              <p className="mt-2 text-[13px] text-[var(--snapdoc-text-secondary)]">
                Captions are being generated
                {captionSource ? ` with ${captionSource}` : ''}.
              </p>
            ) : null}

            {captionStatus === 'complete' && session.status !== 'idle' ? (
              <p className="mt-2 text-[13px] text-[var(--snapdoc-text-secondary)]">
                Captions are ready{captionSource ? ` (${captionSource})` : ''}.
              </p>
            ) : null}

            {captionError ? (
              <div className="mt-3 rounded-[12px] bg-amber-50 px-4 py-3 text-[13px] text-amber-800">
                {captionError}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}
