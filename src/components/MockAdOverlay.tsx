import { Tv, X } from 'lucide-react';
import type { ActiveAdState } from '../game/adManager';
import { t } from '../game/data';
import type { Lang } from '../game/types';

interface MockAdOverlayProps {
  adState: ActiveAdState;
  lang: Lang;
  onCloseEarly: () => void;
}

export function MockAdOverlay({ adState, lang, onCloseEarly }: MockAdOverlayProps) {
  if (!adState.active) return null;

  const isRewarded = adState.type === 'rewarded';
  const progress = Math.max(
    0,
    Math.min(100, ((adState.totalSeconds - adState.secondsLeft) / adState.totalSeconds) * 100)
  );

  return (
    <div
      className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-[#09090b]/96 px-6 text-center backdrop-blur-md"
      dir={lang === 'ar' ? 'rtl' : 'ltr'}
    >
      {/* Top right skip/cancel */}
      <button
        onClick={onCloseEarly}
        className="comic-btn absolute right-4 top-4 flex items-center gap-1.5 rounded bg-zinc-800 px-3 py-1.5 text-xs font-bold text-zinc-200 hover:bg-zinc-700"
        style={{
          top: 'max(1rem, env(safe-area-inset-top))',
          right: 'max(1rem, env(safe-area-inset-right))',
        }}
      >
        <X className="h-4 w-4" />
        <span>
          {isRewarded
            ? t(lang, 'Cancel', 'إلغاء')
            : t(lang, 'Skip', 'تخطي')}
        </span>
      </button>

      <div className="comic-panel flex w-full max-w-md flex-col items-center rounded-xl border-amber-400/50 p-6">
        <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-full border-2 border-amber-400/60 bg-amber-500/15">
          <Tv className="h-7 w-7 text-amber-400" />
        </div>

        <div className="text-[11px] font-bold tracking-[0.2em] text-amber-400 uppercase">
          {t(lang, 'TEST AD · ADMOB SIMULATION', 'إعلان تجريبي · محاكاة AdMob')}
        </div>

        <h3 className="mt-2 font-display text-3xl font-extrabold tracking-wide text-white">
          {isRewarded
            ? t(
                lang,
                `Reward in ${adState.secondsLeft}s...`,
                `المكافأة خلال ${adState.secondsLeft}ث...`
              )
            : t(
                lang,
                `Ad Loading · ${adState.secondsLeft}s...`,
                `جارٍ عرض الإعلان · ${adState.secondsLeft}ث...`
              )}
        </h3>

        <p className="mt-1.5 text-xs text-zinc-400">
          {isRewarded
            ? t(
                lang,
                'Audio muted & game paused while ad plays. Finish watching to claim your reward.',
                'تم كتم الصوت وإيقاف اللعبة مؤقتاً. أكمل المشاهدة لاستلام المكافأة.'
              )
            : t(
                lang,
                'Quick break between stages. Returning to battle automatically.',
                'فاصل سريع بين المراحل. ستعود للمعركة تلقائياً.'
              )}
        </p>

        {/* Progress Bar */}
        <div className="mt-5 h-3 w-full overflow-hidden rounded-full border border-white/15 bg-black/70">
          <div
            className="h-full bg-gradient-to-r from-amber-500 via-yellow-400 to-emerald-400 transition-all duration-700"
            style={{ width: `${progress}%` }}
          />
        </div>

        <div className="mt-2 flex w-full items-center justify-between font-mono-num text-[11px] text-zinc-400">
          <span>{isRewarded ? t(lang, 'REWARDED VIDEO', 'فيديو بمكافأة') : t(lang, 'INTERSTITIAL', 'إعلان فاصل')}</span>
          <span className="font-bold text-amber-300">{adState.secondsLeft}s</span>
        </div>
      </div>
    </div>
  );
}
