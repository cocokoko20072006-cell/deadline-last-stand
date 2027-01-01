import { RefreshCw, WifiOff } from 'lucide-react';
import type { Lang } from '../game/types';

interface OfflineGateOverlayProps {
  lang: Lang;
  checking: boolean;
  midGame?: boolean;
  onRetry: () => void;
}

export function OfflineGateOverlay({
  lang,
  checking,
  midGame = false,
  onRetry,
}: OfflineGateOverlayProps) {
  const isRtl = lang === 'ar';

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center bg-[#090a0e]/95 px-4 py-3 backdrop-blur-md"
      dir={isRtl ? 'rtl' : 'ltr'}
      role="alertdialog"
      aria-modal="true"
    >
      <div className="comic-panel flex w-full max-w-md flex-col items-center rounded-xl border-red-500/70 bg-[#14151b]/95 px-5 py-4 text-center sm:px-7 sm:py-6">
        <div className="mb-2.5 flex h-14 w-14 items-center justify-center rounded-full border-2 border-red-500/60 bg-red-500/15 text-red-400">
          <WifiOff className="h-7 w-7" />
        </div>

        <h2 className="font-display text-2xl font-extrabold tracking-wide text-red-400 sm:text-3xl">
          {lang === 'ar'
            ? 'لا يوجد اتصال بالإنترنت'
            : 'NO INTERNET CONNECTION'}
        </h2>

        <p className="mt-1.5 text-sm font-bold text-white sm:text-base">
          {lang === 'ar'
            ? 'لا يوجد اتصال بالإنترنت - يجب الاتصال لتشغيل اللعبة'
            : 'An active internet connection is required to play Deadline: Last Stand.'}
        </p>

        {midGame && (
          <p className="mt-1 text-xs text-amber-300">
            {lang === 'ar'
              ? 'تم إيقاف اللعبة مؤقتاً وسيتم الاستكمال فور عودة الاتصال.'
              : 'The game is paused and will resume once you reconnect.'}
          </p>
        )}

        <button
          onClick={onRetry}
          disabled={checking}
          className="comic-btn mt-4 flex h-11 min-w-[190px] items-center justify-center gap-2 rounded-md bg-amber-500 px-6 font-display text-lg font-extrabold tracking-wider text-zinc-950 hover:bg-amber-400 disabled:opacity-60"
        >
          <RefreshCw className={`h-5 w-5 ${checking ? 'animate-spin' : ''}`} />
          <span>
            {checking
              ? lang === 'ar'
                ? 'جاري الفحص...'
                : 'CHECKING...'
              : lang === 'ar'
                ? 'إعادة المحاولة'
                : 'RETRY'}
          </span>
        </button>
      </div>
    </div>
  );
}
