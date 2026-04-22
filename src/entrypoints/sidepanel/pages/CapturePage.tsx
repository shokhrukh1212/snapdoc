import { useMemo } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { buildCaptureLogItem } from '../../../lib/capture-log';
import {
  BackArrowIcon,
  CaptureActionIcon,
  HistoryEmptyIcon,
  LockIcon,
  PlayIcon,
  StopIcon,
} from '../components/CaptureIcons';
import { useNavigation } from '../context/NavigationContext';
import { useCaptureState } from '../hooks/useCaptureState';

const PRIVACY_URL = 'https://snapdoc-website.vercel.app/privacy';

function formatDuration(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds % 60;
  return `${minutes.toString().padStart(2, '0')}:${remainingSeconds
    .toString()
    .padStart(2, '0')}`;
}

function getStatusPillCopy(
  mode: 'idle' | 'capturing' | 'processing' | 'error',
  liveDurationSeconds: number,
): string {
  switch (mode) {
    case 'capturing':
      return `Recording • ${formatDuration(liveDurationSeconds)}`;
    case 'processing':
      return 'Preparing editor';
    case 'error':
      return 'Capture unavailable';
    case 'idle':
    default:
      return 'Ready to record';
  }
}

function getPrimaryButtonCopy(mode: 'idle' | 'capturing' | 'processing' | 'error'): string {
  switch (mode) {
    case 'capturing':
      return 'Stop Capture';
    case 'processing':
      return 'Preparing Editor...';
    case 'error':
    case 'idle':
    default:
      return 'Start Capture';
  }
}

function getProcessingCopy(captionSource: 'ai' | 'fallback' | null): string {
  return captionSource
    ? `Snapdoc is saving this capture and generating captions with ${captionSource}. The editor opens automatically when it is ready.`
    : 'Snapdoc is saving this capture and preparing the editor. It opens automatically when it is ready.';
}

export function CapturePage() {
  const { navigateTo } = useNavigation();
  const {
    captionSource,
    displayErrorMessage,
    displayMode,
    displayStepCount,
    displaySteps,
    liveDurationSeconds,
    sessionLogStatusLabel,
    startCapture,
    stopCapture,
  } = useCaptureState();

  const logItems = useMemo(
    () => displaySteps.slice().reverse().map((step) => buildCaptureLogItem(step, 'en-US')),
    [displaySteps],
  );

  const isProcessing = displayMode === 'processing';
  const isCapturing = displayMode === 'capturing';
  const isBusy = isProcessing;

  const statusPillCopy = getStatusPillCopy(displayMode, liveDurationSeconds);
  const primaryButtonCopy = getPrimaryButtonCopy(displayMode);

  return (
    <div className="snap-font-ui flex min-h-screen flex-col bg-[#F8F9FA] text-[#191C1D]">
      <div className="border-b border-[rgba(196,197,218,0.35)] bg-white px-6 py-5 text-center">
        <h1 className="text-[18px] font-medium tracking-[-0.03em] text-[#26282B]">
          Snapdoc Capture
        </h1>
      </div>

      <div className="flex min-h-0 flex-1 flex-col">
        <header className="flex items-center gap-3 border-b border-[rgba(196,197,218,0.3)] bg-white px-6 py-5">
          <button
            type="button"
            onClick={() => {
              navigateTo('library');
            }}
            className="snap-focus-ring inline-flex h-9 w-9 items-center justify-center rounded-full text-[#666A73] transition hover:bg-[#F3F4F5] hover:text-[#191C1D]"
            aria-label="Back to library"
          >
            <BackArrowIcon className="h-5 w-5" />
          </button>

          <h2 className="text-[20px] font-bold tracking-[-0.04em] text-[#191C1D]">
            Capture
          </h2>
        </header>

        <main className="flex min-h-0 flex-1 flex-col">
          <section className="border-b border-[rgba(196,197,218,0.18)] bg-white px-6 pt-8 pb-6">
            <div className="flex flex-col items-center gap-7">
              <div className="flex items-center gap-3 rounded-full bg-[#EDEEEF] px-6 py-3">
                {displayMode === 'capturing' ? (
                  <motion.div
                    animate={{ scale: [1, 1.2, 1] }}
                    transition={{ repeat: Infinity, duration: 1.4, ease: 'easeInOut' }}
                    className="h-3 w-3 rounded-full bg-[#DC2626]"
                  />
                ) : displayMode === 'processing' ? (
                  <motion.div
                    animate={{ opacity: [0.35, 1, 0.35] }}
                    transition={{ repeat: Infinity, duration: 1.4, ease: 'easeInOut' }}
                    className="h-3 w-3 rounded-full bg-[#4F46E5]"
                  />
                ) : displayMode === 'error' ? (
                  <div className="h-3 w-3 rounded-full bg-[#DC2626]" />
                ) : (
                  <div className="h-3 w-3 rounded-full bg-[#73778A]" />
                )}

                <span className="snap-font-mono text-[12px] font-bold uppercase tracking-[0.24em] text-[#666A73]">
                  {statusPillCopy}
                </span>
              </div>

              <div className="text-center">
                <AnimatePresence mode="wait" initial={false}>
                  <motion.div
                    key={displayStepCount}
                    initial={{ scale: 0.86, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    exit={{ scale: 1.04, opacity: 0 }}
                    transition={{ duration: 0.16, ease: 'easeOut' }}
                    className="snap-font-ui text-[96px] font-bold leading-none tracking-[-0.08em] text-[#191C1D]"
                  >
                    {displayStepCount}
                  </motion.div>
                </AnimatePresence>

                <div className="snap-font-mono mt-4 text-[11px] font-medium uppercase tracking-[0.28em] text-[#666A73]">
                  Steps captured
                </div>
              </div>

              <div className="w-full">
                <button
                  type="button"
                  onClick={() => {
                    if (displayMode === 'capturing') {
                      void stopCapture();
                      return;
                    }

                    if (displayMode === 'idle' || displayMode === 'error') {
                      void startCapture();
                    }
                  }}
                  disabled={isBusy}
                  className={`snap-focus-ring inline-flex w-full items-center justify-center gap-3 rounded-[22px] px-6 py-5 text-[16px] font-bold tracking-[-0.03em] text-white shadow-[0_16px_30px_rgba(0,53,197,0.16)] transition active:scale-[0.985] ${
                    isProcessing
                      ? 'cursor-wait bg-[#5268CF] shadow-[0_16px_30px_rgba(82,104,207,0.18)]'
                      : isCapturing
                        ? 'bg-[#DC2626] shadow-[0_16px_30px_rgba(220,38,38,0.18)] hover:bg-[#C81E1E]'
                        : 'bg-[#0035C5] hover:bg-[#002DA8]'
                  }`}
                >
                  {isCapturing ? (
                    <StopIcon className="h-5 w-5" />
                  ) : (
                    <PlayIcon className="h-5 w-5" />
                  )}
                  <span>{primaryButtonCopy}</span>
                </button>
              </div>

              {displayMode === 'processing' ? (
                <motion.div
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="w-full rounded-[20px] border border-[rgba(79,70,229,0.16)] bg-[#F5F7FF] px-4 py-3 text-center"
                >
                  <p className="text-[13px] leading-6 text-[#475569]">
                    {getProcessingCopy(captionSource)}
                  </p>
                </motion.div>
              ) : null}

              {displayErrorMessage ? (
                <motion.div
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="w-full rounded-[20px] border border-[rgba(220,38,38,0.15)] bg-[#FFF4F1] px-4 py-3 text-center"
                >
                  <p className="text-[13px] leading-6 text-[#B42318]">
                    {displayErrorMessage}
                  </p>
                </motion.div>
              ) : null}
            </div>
          </section>

          <div className="flex items-center justify-between border-b border-[rgba(196,197,218,0.2)] bg-[#EDEEEF] px-6 py-4">
            <span className="snap-font-mono text-[11px] font-bold uppercase tracking-[0.28em] text-[#666A73]">
              Session Log
            </span>
            <span className="snap-font-mono text-[11px] font-bold uppercase tracking-[0.16em] text-[#73778A]">
              {sessionLogStatusLabel}
            </span>
          </div>

          <section className="min-h-0 flex-1 overflow-y-auto bg-[#F8F9FA] px-6 py-6">
            <AnimatePresence initial={false} mode="popLayout">
              {logItems.length === 0 ? (
                <motion.div
                  key="empty-state"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  className="flex h-full min-h-[280px] flex-col items-center justify-center text-center opacity-60"
                >
                  <HistoryEmptyIcon className="h-14 w-14 text-[#747688]" strokeWidth="1.6" />
                  <p className="snap-font-mono mt-5 text-[11px] uppercase tracking-[0.28em] text-[#191C1D]">
                    Awaiting first action...
                  </p>
                </motion.div>
              ) : (
                <div className="space-y-4">
                  {logItems.map((item) => (
                    <motion.div
                      key={item.id}
                      layout
                      initial={{ opacity: 0, x: -12 }}
                      animate={{ opacity: 1, x: 0 }}
                      exit={{ opacity: 0, x: 12 }}
                      transition={{ duration: 0.18, ease: 'easeOut' }}
                      className="flex gap-4 rounded-[24px] border border-[rgba(196,197,218,0.28)] bg-white px-5 py-5 shadow-[0_4px_12px_rgba(25,28,29,0.06)]"
                    >
                      <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-[18px] bg-[#EDEEEF] text-[#1D40D0]">
                        <CaptureActionIcon iconKey={item.iconKey} className="h-7 w-7" />
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-4">
                          <span className="snap-font-mono text-[11px] font-bold uppercase tracking-[0.2em] text-[#1D40D0]">
                            {item.typeLabel}
                          </span>
                          <span className="snap-font-mono shrink-0 text-[11px] font-medium uppercase tracking-[0.12em] text-[#747688]">
                            {item.timestampLabel}
                          </span>
                        </div>

                        <p className="mt-2 text-[16px] font-medium leading-[1.45] tracking-[-0.02em] text-[#191C1D]">
                          {item.description}
                        </p>
                      </div>
                    </motion.div>
                  ))}
                </div>
              )}
            </AnimatePresence>
          </section>
        </main>
      </div>

      <footer className="flex items-center justify-between gap-4 border-t border-[rgba(196,197,218,0.26)] bg-white px-6 py-4">
        <div className="flex min-w-0 items-center gap-2 text-[#747688]">
          <LockIcon className="h-4 w-4 shrink-0" />
          <span className="snap-font-mono truncate text-[11px] font-medium uppercase tracking-[0.16em]">
            End-to-end encrypted
          </span>
        </div>

        <div className="flex items-center gap-5">
          <button
            type="button"
            onClick={() => {
              void chrome.tabs.create({ url: PRIVACY_URL });
            }}
            className="snap-focus-ring snap-font-mono text-[11px] font-medium uppercase tracking-[0.16em] text-[#747688] transition hover:text-[#0035C5]"
          >
            Privacy
          </button>

          <button
            type="button"
            aria-disabled="true"
            className="snap-focus-ring snap-font-mono text-[11px] font-medium uppercase tracking-[0.16em] text-[#747688]"
          >
            Security
          </button>
        </div>
      </footer>
    </div>
  );
}
