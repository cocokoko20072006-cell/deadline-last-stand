import { Coins, Lock, Plane, Skull, X } from 'lucide-react';
import { STAGES, t, THEME_LABELS, UI_TEXT } from '../game/data';
import type { Lang, ThemeId } from '../game/types';

interface StageSelectModalProps {
  unlockedStage: number;
  currentStage: number;
  lang: Lang;
  onSelect: (stage: number) => void;
  onClose: () => void;
}

const THEME_ORDER: ThemeId[] = ['highway', 'hospital', 'deadcity', 'harbor', 'bunker'];

export function StageSelectModal({
  unlockedStage,
  currentStage,
  lang,
  onSelect,
  onClose,
}: StageSelectModalProps) {
  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/82 p-3 backdrop-blur-sm"
      dir={lang === 'ar' ? 'rtl' : 'ltr'}
    >
      <div className="comic-panel flex max-h-[90dvh] w-full max-w-4xl flex-col overflow-hidden rounded-lg">
        <div className="flex items-center justify-between border-b border-white/12 bg-black/40 px-4 py-2.5">
          <div>
            <h2 className="font-display text-2xl font-extrabold tracking-wide text-amber-400 leading-none">
              {t(lang, UI_TEXT.stages.en, UI_TEXT.stages.ar)} · 1–50
            </h2>
            <div className="mt-1 text-[11px] text-zinc-400">
              {t(lang, UI_TEXT.farmHint.en, UI_TEXT.farmHint.ar)}
            </div>
          </div>
          <button
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded bg-white/10 text-white hover:bg-white/20"
            aria-label="Close"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="scroll-panel flex-1 space-y-4 overflow-y-auto p-4">
          {THEME_ORDER.map((theme) => {
            const list = STAGES.filter((s) => s.theme === theme);
            const label = THEME_LABELS[theme];
            const accent =
              theme === 'highway'
                ? 'text-amber-400'
                : theme === 'hospital'
                  ? 'text-sky-400'
                  : theme === 'harbor'
                    ? 'text-cyan-400'
                    : theme === 'bunker'
                      ? 'text-yellow-400'
                      : 'text-red-400';

            return (
              <div key={theme}>
                <div className={`mb-2 font-display text-base font-bold tracking-wider uppercase ${accent}`}>
                  {t(lang, label.en, label.ar)}
                </div>
                <div className="grid grid-cols-5 gap-2 sm:grid-cols-10">
                  {list.map((st) => {
                    const locked = st.stage > unlockedStage;
                    const active = st.stage === currentStage;
                    const isEvac = st.stage % 10 === 0;
                    return (
                      <button
                        key={st.stage}
                        disabled={locked}
                        onClick={() => onSelect(st.stage)}
                        className={`comic-btn relative flex h-14 flex-col items-center justify-center rounded font-mono-num text-sm font-bold ${
                          locked
                            ? 'border-zinc-800 bg-zinc-900/70 text-zinc-600'
                            : active
                              ? 'bg-amber-500 text-zinc-950'
                              : st.isBossStage
                                ? 'bg-red-700/90 text-white hover:bg-red-600'
                                : 'bg-zinc-800 text-white hover:bg-zinc-700'
                        }`}
                        title={t(lang, st.name, st.nameAr)}
                      >
                        {locked ? (
                          <Lock className="h-3.5 w-3.5 opacity-60" />
                        ) : (
                          <>
                            <span className="leading-none">{st.stage}</span>
                            <span
                              className={`mt-0.5 flex items-center gap-0.5 text-[9px] font-bold ${
                                active ? 'text-zinc-900' : 'text-amber-300'
                              }`}
                            >
                              <Coins className="h-2.5 w-2.5" />
                              {st.cashBonus}
                            </span>
                            {isEvac ? (
                              <Plane className="absolute -top-1 -right-1 h-4 w-4 rounded-full bg-amber-400 p-0.5 text-zinc-950" />
                            ) : st.isBossStage ? (
                              <Skull className="absolute -top-1 -right-1 h-3.5 w-3.5 rounded-full bg-zinc-950 p-0.5 text-red-400" />
                            ) : null}
                          </>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
