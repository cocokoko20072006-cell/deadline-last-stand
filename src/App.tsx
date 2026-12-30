import { useEffect, useRef, useState } from 'react';
import {
  Bomb,
  Bot,
  Coins,
  Cpu,
  Globe,
  HeartPulse,
  Pause,
  Play,
  RotateCw,
  Shield,
  ShoppingBag,
  Skull,
  Smartphone,
  Volume2,
  VolumeX,
  Wind,
  Map,
  Zap,
  Snowflake,
  Video,
} from 'lucide-react';
import { MockAdOverlay } from './components/MockAdOverlay';
import { PWAInstallButton } from './components/PWAInstallButton';
import { ShopModal } from './components/ShopModal';
import { StageSelectModal } from './components/StageSelectModal';
import { FixedFireStick, FloatingMoveZone } from './components/FloatingTouchZones';
import { WeaponIcon } from './components/WeaponIcon';
import { adController, type ActiveAdState } from './game/adManager';
import { sound } from './game/audio';
import { t, UI_TEXT, WEAPONS } from './game/data';
import { GameEngine } from './game/engine';
import { createDefaultSave } from './game/storage';
import type { HudSnapshot, SaveData } from './game/types';

const MAX_SHOP_ADS_PER_STAGE = 3;
const SHOP_AD_COOLDOWN_SEC = 60;

function initialHud(): HudSnapshot {
  return {
    mode: 'MENU',
    stage: 1,
    stageName: 'Mile 01 · Overpass',
    stageNameAr: 'الميل 01 · الجسر',
    theme: 'highway',
    wave: 1,
    totalWaves: 2,
    zombiesRemaining: 0,
    hp: 100,
    maxHp: 100,
    shield: 15,
    maxShield: 15,
    cash: 100,
    score: 0,
    stageKills: 0,
    stageHeadshots: 0,
    stageCashEarned: 0,
    bestCombo: 0,
    combo: 0,
    comboTimerRatio: 0,
    multiplier: 1,
    weapon: 'pistol',
    ammo: 15,
    magSize: 15,
    reloading: false,
    reloadRatio: 1,
    dashReadyRatio: 1,
    grenades: 3,
    maxGrenades: 3,
    medkits: 1,
    turrets: 1,
    maxTurrets: 4,
    droneLevel: 0,
    boss: null,
    banner: null,
    callout: null,
    ownedWeapons: ['pistol'],
    weaponAmmoMap: {
      pistol: 15,
      shotgun: 8,
      smg: 42,
      ak47: 36,
      plasma: 90,
      rpg: 4,
    },
    isTouchActive: false,
    waveWarning: false,
    canRevive: true,
    buffs: {
      overdrive: 0,
      cryo: 0,
      doublecash: 0,
    },
  };
}

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<GameEngine | null>(null);

  const [hud, setHud] = useState<HudSnapshot>(initialHud);
  const [save, setSave] = useState<SaveData>(createDefaultSave);
  const [showShop, setShowShop] = useState(false);
  const [showStages, setShowStages] = useState(false);
  const [isPortrait, setIsPortrait] = useState(false);
  const [showTouchPads, setShowTouchPads] = useState(false);
  const [adState, setAdState] = useState<ActiveAdState>(() => adController.getState());
  const [shopAdCooldown, setShopAdCooldown] = useState(0);
  const [shopAdUses, setShopAdUses] = useState<Record<number, number>>({});
  const [controlResetKey, setControlResetKey] = useState(0);

  const resetTouchControls = () => setControlResetKey((k) => k + 1);

  useEffect(() => {
    const checkOrient = () => {
      setIsPortrait(window.innerHeight > window.innerWidth && window.innerWidth < 820);
    };
    const coarse =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(pointer: coarse)').matches;
    if (coarse || 'ontouchstart' in window || navigator.maxTouchPoints > 0) {
      setShowTouchPads(true);
    }
    const onFirstTouch = () => setShowTouchPads(true);
    window.addEventListener('touchstart', onFirstTouch, { passive: true, once: true });
    checkOrient();
    window.addEventListener('resize', checkOrient);
    return () => {
      window.removeEventListener('resize', checkOrient);
      window.removeEventListener('touchstart', onFirstTouch);
    };
  }, []);

  useEffect(() => {
    if (shopAdCooldown <= 0) return;
    const id = window.setInterval(() => {
      setShopAdCooldown((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [shopAdCooldown > 0]);

  useEffect(() => {
    const unsub = adController.subscribe(setAdState);
    if (!canvasRef.current) return unsub;
    const engine = new GameEngine(
      canvasRef.current,
      setHud,
      setSave,
      (clearedStage) => {
        // Show interstitial ONLY after completing every 5th stage (5, 10, 15, 20, 25, 30)
        if (clearedStage % 5 === 0) {
          adController.showInterstitialAd();
        }
      }
    );
    engineRef.current = engine;
    adController.setPauseHandler((paused) => engine.setAdPaused(paused));
    setSave({ ...engine.save });
    return () => {
      unsub();
      adController.setPauseHandler(() => {});
      engine.destroy();
      engineRef.current = null;
    };
  }, []);

  const lang = save.lang;
  const isRtl = lang === 'ar';
  const showSticks = showTouchPads || hud.isTouchActive;

  const hpPct = Math.max(0, Math.min(100, (hud.hp / Math.max(1, hud.maxHp)) * 100));
  const shieldPct = Math.max(0, Math.min(100, (hud.shield / Math.max(1, hud.maxShield)) * 100));

  const startCurrentStage = () => {
    setShowShop(false);
    setShowStages(false);
    resetTouchControls();
    engineRef.current?.startStage(save.currentStage || save.unlockedStage || 1);
  };

  const nextStageNum = Math.min(30, hud.stage + 1);
  const currentAdStageKey = hud.mode === 'MENU' ? save.currentStage || 1 : hud.stage;
  const shopAdUsesLeft = Math.max(0, MAX_SHOP_ADS_PER_STAGE - (shopAdUses[currentAdStageKey] || 0));

  const handleWatchCashAd = () => {
    if (shopAdUsesLeft <= 0 || shopAdCooldown > 0) return;
    adController.showRewardedAd(
      () => {
        engineRef.current?.grantAdCash(500);
        setShopAdUses((prev) => ({
          ...prev,
          [currentAdStageKey]: (prev[currentAdStageKey] || 0) + 1,
        }));
        setShopAdCooldown(SHOP_AD_COOLDOWN_SEC);
      },
      undefined,
      'shop_cash_500'
    );
  };

  const handleWatchReviveAd = () => {
    if (!hud.canRevive) return;
    adController.showRewardedAd(
      () => {
        resetTouchControls();
        engineRef.current?.revivePlayer();
      },
      undefined,
      'game_over_revive'
    );
  };

  return (
    <div
      className={`fixed inset-0 h-[100dvh] w-screen max-w-none overflow-hidden bg-[#0d0e12] text-[#f4f1ea] ${
        isRtl ? 'font-arabic' : ''
      }`}
    >
      {/* Full-viewport procedural game canvas */}
      <canvas ref={canvasRef} className="block h-full w-full touch-none" />

      {/* Rotate to Landscape Overlay (portrait mobile only) */}
      {isPortrait && (
        <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#0d0e12]/96 px-6 text-center">
          <Smartphone className="mb-4 h-16 w-16 animate-pulse text-amber-400" />
          <h2 className="font-display text-3xl font-extrabold tracking-wide text-white">
            {t(lang, UI_TEXT.rotateTitle.en, UI_TEXT.rotateTitle.ar)}
          </h2>
          <p className="mt-2 max-w-xs text-sm text-zinc-400">
            {t(lang, UI_TEXT.rotateSub.en, UI_TEXT.rotateSub.ar)}
          </p>
        </div>
      )}

      {/* ================= MAIN MENU ================= */}
      {hud.mode === 'MENU' && !showShop && !showStages && (
        <div
          className="fixed inset-0 z-20 flex flex-col justify-between menu-screen-safe"
          dir={isRtl ? 'rtl' : 'ltr'}
        >
          {/* Top utility bar */}
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-4 text-sm font-mono-num">
              <span className="flex items-center gap-1.5 font-bold text-amber-300">
                <Coins className="h-4 w-4 text-amber-400" />
                ${save.cash.toLocaleString()}
              </span>
              <span className="text-zinc-500">·</span>
              <span className="text-zinc-300">
                {t(lang, UI_TEXT.best.en, UI_TEXT.best.ar)}: {save.highScore.toLocaleString()}
              </span>
              <span className="hidden text-zinc-500 sm:inline">·</span>
              <span className="hidden text-zinc-300 sm:inline">
                {t(lang, UI_TEXT.stage.en, UI_TEXT.stage.ar)} {save.unlockedStage}/30
              </span>
            </div>

            <div className="flex items-center gap-2">
              <PWAInstallButton lang={lang} />
              <button
                onClick={() => engineRef.current?.setLang(lang === 'en' ? 'ar' : 'en')}
                className="comic-btn flex h-10 items-center gap-1.5 rounded bg-zinc-900/90 px-3 text-xs font-bold text-white hover:bg-zinc-800"
                aria-label="Toggle Language"
              >
                <Globe className="h-4 w-4 text-amber-400" />
                <span>{lang === 'en' ? 'العربية' : 'EN'}</span>
              </button>
              <button
                onClick={() => engineRef.current?.toggleMute()}
                className="comic-btn flex h-10 w-10 items-center justify-center rounded bg-zinc-900/90 text-white hover:bg-zinc-800"
                aria-label="Toggle Sound"
              >
                {save.muted ? <VolumeX className="h-4 w-4 text-red-400" /> : <Volume2 className="h-4 w-4 text-amber-400" />}
              </button>
            </div>
          </div>

          {/* Center Title & Actions */}
          <div className="menu-title-wrap mx-auto flex w-full max-w-2xl flex-col items-center text-center">
            <h1 className="menu-title font-display font-extrabold tracking-tight text-white drop-shadow-[0_6px_0_#09090b]">
              DEADLINE<span className="text-amber-400">:</span>
              <span className="block text-red-500 sm:inline sm:ml-2">LAST STAND</span>
            </h1>
            <div className="mt-2 text-xs font-semibold tracking-widest text-zinc-300 uppercase sm:text-sm">
              {t(
                lang,
                '30 Stages · 8 Infected Classes · Power-Ups',
                '30 مرحلة · 8 أنواع زومبي · قدرات ومكافآت'
              )}
            </div>

            <div className="menu-actions flex flex-wrap items-center justify-center gap-3">
              <button
                onClick={startCurrentStage}
                className="comic-btn flex h-14 min-w-[190px] items-center justify-center gap-2 rounded-md bg-amber-500 px-8 font-display text-2xl font-extrabold tracking-wider text-zinc-950 hover:bg-amber-400"
              >
                <Play className="h-6 w-6 fill-current" />
                <span>
                  {save.unlockedStage > 1
                    ? `${t(lang, UI_TEXT.continue.en, UI_TEXT.continue.ar)} · ${save.currentStage}`
                    : t(lang, UI_TEXT.play.en, UI_TEXT.play.ar)}
                </span>
              </button>

              <button
                onClick={() => setShowStages(true)}
                className="comic-btn flex h-14 items-center justify-center gap-2 rounded-md bg-zinc-900/95 px-5 font-display text-xl font-bold tracking-wide text-white hover:bg-zinc-800"
              >
                <Map className="h-5 w-5 text-sky-400" />
                <span>{t(lang, UI_TEXT.stages.en, UI_TEXT.stages.ar)}</span>
              </button>

              <button
                onClick={() => setShowShop(true)}
                className="comic-btn flex h-14 items-center justify-center gap-2 rounded-md bg-zinc-900/95 px-5 font-display text-xl font-bold tracking-wide text-white hover:bg-zinc-800"
              >
                <ShoppingBag className="h-5 w-5 text-amber-400" />
                <span>{t(lang, UI_TEXT.shop.en, UI_TEXT.shop.ar)}</span>
              </button>
            </div>
          </div>

          {/* Quiet bottom controls hint (hidden on touch devices via CSS) */}
          <div className="keyboard-hint text-center text-[11px] font-medium text-zinc-400">
            {t(lang, UI_TEXT.controlsHint.en, UI_TEXT.controlsHint.ar)}
          </div>
        </div>
      )}

      {/* ================= ACTIVE HUD ================= */}
      {hud.mode === 'PLAYING' && (
        <div className="pointer-events-none fixed inset-0 z-10 flex flex-col justify-between safe-hud-pad">
          {/* TOP ROW */}
          <div className="flex items-start justify-between gap-2">
            {/* Top-Left: HP, Shield & Stage/Wave */}
            <div className="comic-panel rounded-md px-3 py-2 min-w-[180px] sm:min-w-[235px]">
              <div className="flex items-center justify-between gap-2 text-[11px] font-bold tracking-wide text-zinc-300">
                <span className="truncate font-display text-sm text-amber-400">
                  {t(lang, UI_TEXT.stage.en, UI_TEXT.stage.ar)} {hud.stage} · {t(lang, UI_TEXT.wave.en, UI_TEXT.wave.ar)} {hud.wave}/{hud.totalWaves}
                </span>
                <span className="font-mono-num text-zinc-400 flex items-center gap-1 shrink-0">
                  <Skull className="h-3 w-3 text-red-400" />
                  {hud.zombiesRemaining}
                </span>
              </div>

              {/* HP bar */}
              <div className="mt-1.5 relative h-3.5 w-full overflow-hidden rounded-sm bg-black/70 border border-white/15">
                <div
                  className={`h-full transition-all duration-100 ${
                    hpPct < 30 ? 'bg-red-500' : 'bg-gradient-to-r from-red-600 to-rose-400'
                  }`}
                  style={{ width: `${hpPct}%` }}
                />
                <span className="absolute inset-0 flex items-center justify-center font-mono-num text-[10px] font-bold text-white drop-shadow">
                  HP {hud.hp}/{hud.maxHp}
                </span>
              </div>

              {/* Shield bar */}
              <div className="mt-1 relative h-2.5 w-full overflow-hidden rounded-sm bg-black/70 border border-white/12">
                <div
                  className="h-full bg-gradient-to-r from-sky-600 to-sky-300 transition-all duration-100"
                  style={{ width: `${shieldPct}%` }}
                />
                <span className="absolute inset-0 flex items-center justify-center font-mono-num text-[9px] font-bold text-white/95 drop-shadow">
                  <Shield className="mr-0.5 h-2.5 w-2.5" /> {hud.shield}/{hud.maxShield}
                </span>
              </div>
            </div>

            {/* Center-Top: Boss Bar */}
            {hud.boss && (
              <div className="comic-panel hidden sm:flex flex-col rounded-md px-3.5 py-2 w-full max-w-sm border-red-500/60">
                <div className="flex items-center justify-between text-xs font-extrabold tracking-wider">
                  <span className="font-display text-base text-red-400">{hud.boss.name}</span>
                  <span className="font-mono-num text-zinc-200">
                    {hud.boss.hp}/{hud.boss.maxHp}
                  </span>
                </div>
                <div className="mt-1 h-3 w-full overflow-hidden rounded-sm bg-black/80 border border-red-500/40">
                  <div
                    className="h-full bg-gradient-to-r from-red-700 via-red-500 to-orange-400 transition-all duration-100"
                    style={{ width: `${Math.max(0, (hud.boss.hp / hud.boss.maxHp) * 100)}%` }}
                  />
                </div>
              </div>
            )}

            {/* Top-Right: Cash, Combo & Utility buttons */}
            <div className="flex items-start gap-1.5">
              <div className="comic-panel rounded-md px-3 py-1.5 text-right">
                <div className="flex items-center justify-end gap-1.5 font-mono-num text-base sm:text-lg font-bold text-amber-300">
                  <Coins className="h-4 w-4 text-amber-400" />
                  <span>${hud.cash.toLocaleString()}</span>
                </div>
                {hud.combo > 1 ? (
                  <div className="flex flex-col items-end">
                    <span className="font-display text-xs font-extrabold tracking-wider text-orange-400">
                      {hud.combo} HIT · x{hud.multiplier}
                    </span>
                    <div className="h-1 w-20 overflow-hidden rounded-full bg-black/70">
                      <div
                        className="h-full bg-orange-400"
                        style={{ width: `${hud.comboTimerRatio * 100}%` }}
                      />
                    </div>
                  </div>
                ) : (
                  <div className="font-mono-num text-[10px] text-zinc-400">
                    {hud.score.toLocaleString()} PTS
                  </div>
                )}
              </div>

              <button
                onPointerDown={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  engineRef.current?.toggleMute();
                }}
                className="pointer-events-auto comic-btn flex h-10 w-10 items-center justify-center rounded bg-zinc-900/90 text-white hover:bg-zinc-800"
                aria-label="Mute"
              >
                {save.muted ? <VolumeX className="h-4 w-4 text-red-400" /> : <Volume2 className="h-4 w-4 text-amber-400" />}
              </button>
              <button
                onPointerDown={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  engineRef.current?.setPaused(true);
                }}
                className="pointer-events-auto comic-btn flex h-10 w-10 items-center justify-center rounded bg-zinc-900/90 text-white hover:bg-zinc-800"
                aria-label="Pause"
              >
                <Pause className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Mobile Boss bar below top row */}
          {hud.boss && (
            <div className="comic-panel mx-auto mt-1 flex sm:hidden flex-col rounded-md px-3 py-1.5 w-full max-w-xs border-red-500/60">
              <div className="flex items-center justify-between text-[11px] font-extrabold">
                <span className="font-display text-red-400">{hud.boss.name}</span>
                <span className="font-mono-num">{hud.boss.hp}</span>
              </div>
              <div className="mt-0.5 h-2 w-full overflow-hidden rounded-sm bg-black/80">
                <div
                  className="h-full bg-red-500"
                  style={{ width: `${Math.max(0, (hud.boss.hp / hud.boss.maxHp) * 100)}%` }}
                />
              </div>
            </div>
          )}

          {/* Active Power-Up Buff Badges (only shown when active) */}
          {(hud.buffs.overdrive > 0 || hud.buffs.cryo > 0 || hud.buffs.doublecash > 0) && (
            <div className="mx-auto mt-1 flex items-center justify-center gap-2">
              {hud.buffs.overdrive > 0 && (
                <div className="comic-panel flex items-center gap-1.5 rounded px-2.5 py-1 border-amber-400/70">
                  <Zap className="h-3.5 w-3.5 text-amber-400" />
                  <div className="h-1.5 w-12 overflow-hidden rounded-full bg-black/70">
                    <div
                      className="h-full bg-amber-400"
                      style={{ width: `${Math.min(100, (hud.buffs.overdrive / 7) * 100)}%` }}
                    />
                  </div>
                  <span className="font-mono-num text-[10px] font-bold text-amber-300">
                    {Math.ceil(hud.buffs.overdrive)}s
                  </span>
                </div>
              )}
              {hud.buffs.cryo > 0 && (
                <div className="comic-panel flex items-center gap-1.5 rounded px-2.5 py-1 border-sky-400/70">
                  <Snowflake className="h-3.5 w-3.5 text-sky-400" />
                  <div className="h-1.5 w-12 overflow-hidden rounded-full bg-black/70">
                    <div
                      className="h-full bg-sky-400"
                      style={{ width: `${Math.min(100, (hud.buffs.cryo / 4.5) * 100)}%` }}
                    />
                  </div>
                  <span className="font-mono-num text-[10px] font-bold text-sky-300">
                    {Math.ceil(hud.buffs.cryo)}s
                  </span>
                </div>
              )}
              {hud.buffs.doublecash > 0 && (
                <div className="comic-panel flex items-center gap-1.5 rounded px-2.5 py-1 border-emerald-400/70">
                  <Coins className="h-3.5 w-3.5 text-emerald-400" />
                  <span className="font-mono-num text-[10px] font-bold text-emerald-300">
                    x2 · {Math.ceil(hud.buffs.doublecash)}s
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Dynamic Wave / Horde Banner & Combo Callouts */}
          <div className="flex flex-1 flex-col items-center justify-start pt-4">
            {hud.banner && (
              <div
                key={hud.banner.id}
                className="text-center drop-shadow-[0_4px_0_#09090b]"
              >
                <div
                  className="font-display text-3xl font-extrabold tracking-widest sm:text-5xl"
                  style={{ color: hud.banner.color }}
                >
                  {hud.banner.text}
                </div>
                {hud.banner.sub && (
                  <div className="font-display text-lg font-bold tracking-wider text-white">
                    {hud.banner.sub}
                  </div>
                )}
              </div>
            )}
            {hud.callout && (
              <div
                key={hud.callout.id}
                className="mt-2 font-display text-2xl font-extrabold tracking-wider drop-shadow-[0_3px_0_#09090b] sm:text-3xl"
                style={{ color: hud.callout.color }}
              >
                {hud.callout.text}
              </div>
            )}
          </div>

          {/* Left-half Floating Dynamic Movement Zone */}
          <FloatingMoveZone
            enabled={showSticks}
            resetKey={controlResetKey}
            moveLabel={lang === 'ar' ? 'حركة' : 'MOVE'}
            onInteract={() => {
              sound.unlock();
              engineRef.current?.markTouchActive();
            }}
            onMoveChange={(active, dx, dy) => {
              if (!engineRef.current) return;
              engineRef.current.moveStick = { active, dx, dy };
            }}
          />

          {/* BOTTOM ROW: Weapon Switcher + Tactical Action Buttons + Fixed Fire Stick */}
          <div className="relative z-20 flex items-end justify-between gap-2 pb-3 sm:pb-4">
            {/* Desktop toggle for touch preview */}
            <div className="flex items-end min-w-[44px]">
              {!showSticks && (
                <button
                  onClick={() => {
                    sound.unlock();
                    sound.uiClick();
                    setShowTouchPads(true);
                  }}
                  className="pointer-events-auto hidden md:flex items-center gap-1.5 rounded bg-black/50 px-2.5 py-1.5 text-[11px] font-bold text-zinc-400 hover:bg-black/75 hover:text-white border border-white/10"
                >
                  <Smartphone className="h-3.5 w-3.5" />
                  <span>{lang === 'ar' ? 'أزرار لمس' : 'Touch Pad'}</span>
                </button>
              )}
            </div>

            {/* Bottom-Center: Owned Weapon Quick Switcher (instant multi-touch!) */}
            <div className="pointer-events-auto flex items-center gap-1.5 overflow-x-auto max-w-[44vw] sm:max-w-none pb-0.5">
              {hud.ownedWeapons.map((wid, idx) => {
                const active = hud.weapon === wid;
                const w = WEAPONS[wid];
                const ammo = hud.weaponAmmoMap[wid] ?? 0;
                return (
                  <button
                    key={wid}
                    onPointerDown={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      sound.unlock();
                      engineRef.current?.switchWeapon(wid);
                    }}
                    className={`comic-btn relative flex min-w-[58px] sm:min-w-[78px] flex-col items-center rounded px-2 py-1 touch-none ${
                      active
                        ? 'border-amber-400 bg-amber-500/25 text-white'
                        : 'bg-zinc-900/85 text-zinc-300 hover:bg-zinc-800'
                    }`}
                  >
                    <span className="absolute top-0.5 left-1 font-mono-num text-[9px] text-zinc-400">
                      {idx + 1}
                    </span>
                    <WeaponIcon id={wid} className="h-5 w-11 sm:h-6 sm:w-12" />
                    <div className="flex w-full items-center justify-between text-[10px] font-mono-num font-bold leading-none mt-0.5">
                      <span className="truncate max-w-[36px] text-zinc-400 hidden sm:inline">
                        {w.id.toUpperCase()}
                      </span>
                      <span className={active && ammo === 0 ? 'text-red-400' : active ? 'text-amber-300' : 'text-zinc-300'}>
                        {active && hud.reloading ? '...' : ammo}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Right: Instant Multi-Touch Action Buttons + Fixed Fire/Aim Joystick */}
            <div className="flex items-end gap-2 sm:gap-3">
              <div className="pointer-events-auto flex flex-col gap-1.5 mb-1">
                {/* Top mini row: Reload, Dash, Turret */}
                <div className="flex gap-1.5 justify-end">
                  <button
                    onPointerDown={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      sound.unlock();
                      engineRef.current?.triggerTurret();
                    }}
                    disabled={hud.turrets <= 0}
                    className="comic-btn flex h-11 w-11 sm:h-12 sm:w-12 flex-col items-center justify-center rounded bg-amber-600/90 text-zinc-950 hover:bg-amber-500 touch-none"
                    title="Auto-Turret (T)"
                  >
                    <Cpu className="h-4 w-4" />
                    <span className="font-mono-num text-[9px] font-extrabold">×{hud.turrets}</span>
                  </button>

                  <button
                    onPointerDown={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      sound.unlock();
                      engineRef.current?.triggerReload();
                    }}
                    className="comic-btn flex h-11 w-11 sm:h-12 sm:w-12 flex-col items-center justify-center rounded bg-zinc-900/90 text-amber-300 hover:bg-zinc-800 touch-none"
                    title="Reload (R)"
                  >
                    <RotateCw className={`h-4 w-4 ${hud.reloading ? 'animate-spin' : ''}`} />
                    <span className="text-[9px] font-bold">
                      {hud.ammo}/{hud.magSize}
                    </span>
                  </button>
                </div>

                {/* Bottom row: Dash, Grenade, Medkit */}
                <div className="flex gap-1.5 justify-end">
                  <button
                    onPointerDown={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      sound.unlock();
                      engineRef.current?.triggerDash();
                    }}
                    disabled={hud.dashReadyRatio < 1}
                    className="comic-btn relative flex h-11 w-11 sm:h-12 sm:w-12 flex-col items-center justify-center overflow-hidden rounded bg-sky-700/90 text-white hover:bg-sky-600 touch-none"
                    title="Dash (Space)"
                  >
                    <Wind className="h-4 w-4" />
                    <span className="text-[9px] font-bold">
                      {t(lang, UI_TEXT.dash.en, UI_TEXT.dash.ar)}
                    </span>
                  </button>

                  <button
                    onPointerDown={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      sound.unlock();
                      engineRef.current?.triggerGrenade();
                    }}
                    disabled={hud.grenades <= 0}
                    className="comic-btn flex h-11 w-11 sm:h-12 sm:w-12 flex-col items-center justify-center rounded bg-orange-600/90 text-white hover:bg-orange-500 touch-none"
                    title="Grenade (E)"
                  >
                    <Bomb className="h-4 w-4" />
                    <span className="font-mono-num text-[9px] font-bold">×{hud.grenades}</span>
                  </button>

                  <button
                    onPointerDown={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      sound.unlock();
                      engineRef.current?.triggerMedkit();
                    }}
                    disabled={hud.medkits <= 0 || hud.hp >= hud.maxHp}
                    className="comic-btn flex h-11 w-11 sm:h-12 sm:w-12 flex-col items-center justify-center rounded bg-emerald-600/90 text-white hover:bg-emerald-500 touch-none"
                    title="Medkit (Q)"
                  >
                    <HeartPulse className="h-4 w-4" />
                    <span className="font-mono-num text-[9px] font-bold">×{hud.medkits}</span>
                  </button>
                </div>
              </div>

              {showSticks && (
                <div className="mb-3 sm:mb-4 mr-1">
                  <FixedFireStick
                    label={lang === 'ar' ? 'إطلاق' : 'FIRE'}
                    resetKey={controlResetKey}
                    onInteract={() => {
                      sound.unlock();
                      engineRef.current?.markTouchActive();
                    }}
                    onAimChange={(active, dx, dy) => {
                      if (!engineRef.current) return;
                      engineRef.current.aimStick = { active, dx, dy };
                    }}
                  />
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ================= PAUSED ================= */}
      {hud.mode === 'PAUSED' && !showShop && !showStages && (
        <div
          className="fixed inset-0 z-30 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
          dir={isRtl ? 'rtl' : 'ltr'}
        >
          <div className="comic-panel flex w-full max-w-xs flex-col items-center gap-2.5 rounded-lg p-5 text-center">
            <h2 className="font-display text-3xl font-extrabold tracking-wider text-amber-400">
              {t(lang, UI_TEXT.pause.en, UI_TEXT.pause.ar)}
            </h2>
            <div className="text-xs text-zinc-400">
              {t(lang, hud.stageName, hud.stageNameAr)} · {t(lang, UI_TEXT.wave.en, UI_TEXT.wave.ar)} {hud.wave}/{hud.totalWaves}
            </div>
            <button
              onClick={() => engineRef.current?.setPaused(false)}
              className="comic-btn mt-1 h-11 w-full rounded bg-amber-500 font-display text-xl font-extrabold text-zinc-950 hover:bg-amber-400"
            >
              {t(lang, UI_TEXT.resume.en, UI_TEXT.resume.ar)}
            </button>
            <button
              onClick={() => setShowStages(true)}
              className="comic-btn flex h-10 w-full items-center justify-center gap-1.5 rounded bg-zinc-800 font-display text-base font-bold text-sky-300 hover:bg-zinc-700"
            >
              <Map className="h-4 w-4" />
              <span>{t(lang, UI_TEXT.stages.en, UI_TEXT.stages.ar)}</span>
            </button>
            <button
              onClick={() => {
                resetTouchControls();
                engineRef.current?.startStage(hud.stage);
              }}
              className="comic-btn h-10 w-full rounded bg-zinc-800 font-display text-base font-bold text-white hover:bg-zinc-700"
            >
              {t(lang, UI_TEXT.retry.en, UI_TEXT.retry.ar)}
            </button>
            <button
              onClick={() => {
                resetTouchControls();
                engineRef.current?.goToMenu();
              }}
              className="comic-btn h-10 w-full rounded bg-zinc-900 font-display text-base font-bold text-zinc-300 hover:bg-zinc-800"
            >
              {t(lang, UI_TEXT.menu.en, UI_TEXT.menu.ar)}
            </button>
          </div>
        </div>
      )}

      {/* ================= STAGE CLEAR / VICTORY / GAME OVER ================= */}
      {(hud.mode === 'STAGE_CLEAR' || hud.mode === 'GAME_OVER' || hud.mode === 'VICTORY') && !showShop && !showStages && (
        <div
          className="fixed inset-0 z-30 flex items-center justify-center bg-black/78 p-4 backdrop-blur-sm"
          dir={isRtl ? 'rtl' : 'ltr'}
        >
          <div className="comic-panel flex w-full max-w-md flex-col items-center rounded-lg p-5 text-center">
            <h2
              className={`font-display text-4xl font-extrabold tracking-wider ${
                hud.mode === 'GAME_OVER'
                  ? 'text-red-500'
                  : hud.mode === 'VICTORY'
                    ? 'text-amber-300'
                    : 'text-emerald-400'
              }`}
            >
              {hud.mode === 'GAME_OVER'
                ? t(lang, UI_TEXT.gameOver.en, UI_TEXT.gameOver.ar)
                : hud.mode === 'VICTORY'
                  ? t(lang, UI_TEXT.victory.en, UI_TEXT.victory.ar)
                  : t(lang, UI_TEXT.stageClear.en, UI_TEXT.stageClear.ar)}
            </h2>
            <div className="mt-1 flex items-center gap-2 text-xs font-semibold text-zinc-400">
              <span>{t(lang, hud.stageName, hud.stageNameAr)}</span>
              {hud.droneLevel > 0 && (
                <>
                  <span>·</span>
                  <span className="flex items-center gap-1 text-sky-300">
                    <Bot className="h-3.5 w-3.5" /> Lv.{hud.droneLevel}
                  </span>
                </>
              )}
            </div>

            <div className="mt-4 grid w-full grid-cols-2 gap-2.5 rounded bg-black/45 p-3 font-mono-num text-sm">
              <div className="flex flex-col">
                <span className="text-[10px] text-zinc-500">{t(lang, UI_TEXT.kills.en, UI_TEXT.kills.ar)}</span>
                <span className="text-lg font-bold text-white">{hud.stageKills}</span>
              </div>
              <div className="flex flex-col">
                <span className="text-[10px] text-zinc-500">{t(lang, UI_TEXT.headshots.en, UI_TEXT.headshots.ar)}</span>
                <span className="text-lg font-bold text-amber-300">{hud.stageHeadshots}</span>
              </div>
              <div className="flex flex-col">
                <span className="text-[10px] text-zinc-500">{t(lang, UI_TEXT.combo.en, UI_TEXT.combo.ar)}</span>
                <span className="text-lg font-bold text-orange-400">{hud.bestCombo}</span>
              </div>
              <div className="flex flex-col">
                <span className="text-[10px] text-zinc-500">{t(lang, UI_TEXT.earned.en, UI_TEXT.earned.ar)}</span>
                <span className="text-lg font-bold text-emerald-400">+${hud.stageCashEarned}</span>
              </div>
            </div>

            {hud.mode === 'GAME_OVER' && hud.canRevive && (
              <button
                onClick={handleWatchReviveAd}
                className="comic-btn mt-4 flex h-12 w-full items-center justify-center gap-2 rounded bg-emerald-600 px-4 font-display text-lg font-extrabold tracking-wide text-white hover:bg-emerald-500"
              >
                <Video className="h-5 w-5 shrink-0" />
                <span>
                  {t(lang, 'Watch Ad to Revive (100% HP)', 'شاهد إعلان للإنعاش (صحة كاملة)')}
                </span>
              </button>
            )}

            <div className="mt-3 grid w-full grid-cols-2 gap-2 sm:flex">
              <button
                onClick={() => setShowShop(true)}
                className="comic-btn flex h-11 flex-1 items-center justify-center gap-1.5 rounded bg-zinc-800 font-display text-base font-extrabold text-amber-300 hover:bg-zinc-700"
              >
                <ShoppingBag className="h-4 w-4" />
                <span>{t(lang, UI_TEXT.shop.en, UI_TEXT.shop.ar)}</span>
              </button>

              <button
                onClick={() => setShowStages(true)}
                className="comic-btn flex h-11 flex-1 items-center justify-center gap-1.5 rounded bg-zinc-800 font-display text-base font-extrabold text-sky-300 hover:bg-zinc-700"
              >
                <Map className="h-4 w-4" />
                <span>{t(lang, UI_TEXT.stages.en, UI_TEXT.stages.ar)}</span>
              </button>

              {hud.mode === 'STAGE_CLEAR' ? (
                <button
                  onClick={() => {
                    resetTouchControls();
                    engineRef.current?.startStage(nextStageNum);
                  }}
                  className="comic-btn col-span-2 h-11 flex-1 rounded bg-amber-500 font-display text-lg font-extrabold text-zinc-950 hover:bg-amber-400 whitespace-nowrap px-3"
                >
                  {t(lang, UI_TEXT.nextStage.en, UI_TEXT.nextStage.ar)} {nextStageNum}
                </button>
              ) : (
                <button
                  onClick={() => {
                    resetTouchControls();
                    engineRef.current?.startStage(hud.stage);
                  }}
                  className="comic-btn col-span-2 h-11 flex-1 rounded bg-amber-500 font-display text-lg font-extrabold text-zinc-950 hover:bg-amber-400"
                >
                  {t(lang, UI_TEXT.retry.en, UI_TEXT.retry.ar)}
                </button>
              )}
            </div>

            <button
              onClick={() => {
                resetTouchControls();
                engineRef.current?.goToMenu();
              }}
              className="mt-2.5 text-xs font-bold tracking-wider text-zinc-400 hover:text-white"
            >
              {t(lang, UI_TEXT.menu.en, UI_TEXT.menu.ar)}
            </button>
          </div>
        </div>
      )}

      {/* ================= SHOP / ARMORY MODAL ================= */}
      {showShop && (
        <ShopModal
          save={save}
          lang={lang}
          onClose={() => setShowShop(false)}
          onBuyOrEquip={(id) => {
            const boughtNew = engineRef.current?.buyOrEquipWeapon(id);
            if (boughtNew) {
              adController.showInterstitialAd();
            }
          }}
          onUpgradeWeapon={(id) => engineRef.current?.upgradeWeapon(id)}
          onBuyUpgrade={(id) => engineRef.current?.buyUpgrade(id)}
          onBuyGrenade={() => engineRef.current?.buyGrenade()}
          onBuyMedkit={() => engineRef.current?.buyMedkit()}
          onBuyOrUpgradeDrone={() => engineRef.current?.buyOrUpgradeDrone()}
          onBuyTurret={() => engineRef.current?.buyTurret()}
          onWatchCashAd={handleWatchCashAd}
          adCooldownLeft={shopAdCooldown}
          adUsesLeft={shopAdUsesLeft}
          adMaxUses={MAX_SHOP_ADS_PER_STAGE}
          ctaLabel={
            hud.mode === 'STAGE_CLEAR'
              ? `${t(lang, UI_TEXT.nextStage.en, UI_TEXT.nextStage.ar)} ${nextStageNum}`
              : hud.mode === 'GAME_OVER'
                ? t(lang, UI_TEXT.retry.en, UI_TEXT.retry.ar)
                : undefined
          }
          onCta={
            hud.mode === 'STAGE_CLEAR'
              ? () => {
                  setShowShop(false);
                  engineRef.current?.startStage(nextStageNum);
                }
              : hud.mode === 'GAME_OVER'
                ? () => {
                    setShowShop(false);
                    engineRef.current?.startStage(hud.stage);
                  }
                : undefined
          }
        />
      )}

      {/* ================= STAGE SELECT MODAL ================= */}
      {showStages && (
        <StageSelectModal
          unlockedStage={save.unlockedStage}
          currentStage={save.currentStage}
          lang={lang}
          onClose={() => setShowStages(false)}
          onSelect={(s) => {
            setShowStages(false);
            engineRef.current?.startStage(s);
          }}
        />
      )}

      {/* ================= MOCK / TEST AD OVERLAY ================= */}
      <MockAdOverlay
        adState={adState}
        lang={lang}
        onCloseEarly={() => adController.closeEarly()}
      />
    </div>
  );
}
