import { useEffect, useRef, useState } from 'react';
import {
  Bomb,
  Bot,
  Coins,
  Cpu,
  Globe,
  HeartPulse,
  Pause,
  Plane,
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
  Users,
  Video,
  CheckCircle2,
  Flame,
  WifiOff,
} from 'lucide-react';
import { CoopLobbyModal } from './components/CoopLobbyModal';
import { MockAdOverlay } from './components/MockAdOverlay';
import { OfflineGateOverlay } from './components/OfflineGateOverlay';
import { PWAInstallButton } from './components/PWAInstallButton';
import { ShopModal } from './components/ShopModal';
import { StageSelectModal } from './components/StageSelectModal';
import { FixedFireStick, FloatingMoveZone } from './components/FloatingTouchZones';
import { WeaponIcon } from './components/WeaponIcon';
import { adController, type ActiveAdState } from './game/adManager';
import { sound } from './game/audio';
import { MAX_STAGE, t, UI_TEXT, WEAPONS } from './game/data';
import { GameEngine } from './game/engine';
import { checkOnlineStatus } from './game/net/connectivity';
import { coopClient, type CoopConnectionStatus } from './game/net/coopClient';
import type { CoopRoomState, CoopServerMessage } from './game/net/coopTypes';
import { NETWORK_CONFIG } from './game/net/networkConfig';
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
    heliEvac: null,
    occlusion: {
      leftPad: false,
      rightStick: false,
      actionButtons: false,
      weaponBar: false,
    },
    coop: null,
  };
}

function formatEvacTime(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<GameEngine | null>(null);

  const [hud, setHud] = useState<HudSnapshot>(initialHud);
  const [save, setSave] = useState<SaveData>(createDefaultSave);
  const [showShop, setShowShop] = useState(false);
  const [showStages, setShowStages] = useState(false);
  const [showCoop, setShowCoop] = useState(false);
  const [isPortrait, setIsPortrait] = useState(false);
  const [showTouchPads, setShowTouchPads] = useState(false);
  const [adState, setAdState] = useState<ActiveAdState>(() => adController.getState());
  const [shopAdCooldown, setShopAdCooldown] = useState(0);
  const [shopAdUses, setShopAdUses] = useState<Record<number, number>>({});
  const [controlResetKey, setControlResetKey] = useState(0);
  const [grenadeHeld, setGrenadeHeld] = useState(false);
  const [actionTouched, setActionTouched] = useState(false);
  const [weaponTouched, setWeaponTouched] = useState(false);
  const grenadePointerRef = useRef<{ id: number; startX: number; startY: number } | null>(null);

  // Mandatory Online Gate state
  const [onlineStatus, setOnlineStatus] = useState<'checking' | 'online' | 'offline'>('checking');
  const [isCheckingOnline, setIsCheckingOnline] = useState(false);
  const autoPausedByOfflineRef = useRef(false);
  const modeRef = useRef(hud.mode);
  modeRef.current = hud.mode;

  // Co-op Online state
  const [coopRoom, setCoopRoom] = useState<CoopRoomState | null>(null);
  const [coopStatus, setCoopStatus] = useState<CoopConnectionStatus>(() => coopClient.getStatus());
  const [coopError, setCoopError] = useState<string | null>(null);
  const [coopBusy, setCoopBusy] = useState(false);
  const [coopNotice, setCoopNotice] = useState<string | null>(null);
  const [coopProvider, setCoopProvider] = useState(() => coopClient.getActiveProvider());
  const langRef = useRef(save.lang);
  langRef.current = save.lang;

  const resetTouchControls = () => {
    setControlResetKey((k) => k + 1);
    setGrenadeHeld(false);
    setActionTouched(false);
    setWeaponTouched(false);
    grenadePointerRef.current = null;
    engineRef.current?.setGrenadeAiming(false);
  };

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
    if (hud.mode !== 'PLAYING') {
      setGrenadeHeld(false);
      setActionTouched(false);
      setWeaponTouched(false);
      grenadePointerRef.current = null;
      engineRef.current?.setGrenadeAiming(false);
    }
  }, [hud.mode]);

  useEffect(() => {
    if (shopAdCooldown <= 0) return;
    const id = window.setInterval(() => {
      setShopAdCooldown((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [shopAdCooldown > 0]);

  // Mandatory Online Gate verification (initial + periodic real HTTP ping + offline/online events)
  const runOnlineCheck = async (manual = false) => {
    setIsCheckingOnline(true);
    const ok = await checkOnlineStatus();
    setIsCheckingOnline(false);

    if (ok) {
      setOnlineStatus('online');
      setCoopProvider(coopClient.getActiveProvider());
      if (autoPausedByOfflineRef.current) {
        autoPausedByOfflineRef.current = false;
        if (engineRef.current && modeRef.current === 'PAUSED') {
          engineRef.current.setPaused(false);
        }
      }
    } else {
      setOnlineStatus('offline');
      if (modeRef.current === 'PLAYING' && engineRef.current) {
        autoPausedByOfflineRef.current = true;
        engineRef.current.setPaused(true);
      } else if (manual) {
        setCoopError(
          langRef.current === 'ar'
            ? 'لا يوجد اتصال بالإنترنت - يجب الاتصال لتشغيل اللعبة'
            : 'No internet connection.'
        );
      }
    }
    return ok;
  };

  useEffect(() => {
    let active = true;
    const performCheck = async () => {
      if (!active) return;
      await runOnlineCheck(false);
    };
    performCheck();
    const pollId = window.setInterval(performCheck, NETWORK_CONFIG.pollIntervalMs);
    const onOffline = () => {
      setOnlineStatus('offline');
      if (modeRef.current === 'PLAYING' && engineRef.current) {
        autoPausedByOfflineRef.current = true;
        engineRef.current.setPaused(true);
      }
    };
    const onOnline = () => {
      performCheck();
    };
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    return () => {
      active = false;
      window.clearInterval(pollId);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
    };
  }, []);

  // Subscribe to Co-op WebSocket adapter
  useEffect(() => {
    const unsubStatus = coopClient.onStatus(setCoopStatus);
    const unsubMsg = coopClient.subscribe((msg: CoopServerMessage) => {
      if (msg.type === 'room:joined') {
        setCoopBusy(false);
        setCoopError(null);
        setCoopRoom(msg.room);
      } else if (msg.type === 'room:update') {
        setCoopRoom(msg.room);
      } else if (msg.type === 'room:peer_left') {
        setCoopRoom(msg.room);
        setCoopNotice(
          langRef.current === 'ar'
            ? `غادر ${msg.leftName} الغرفة`
            : `${msg.leftName} left the room`
        );
        window.setTimeout(() => setCoopNotice(null), 3500);
      } else if (msg.type === 'room:left') {
        setCoopRoom(null);
        setCoopBusy(false);
        engineRef.current?.clearCoopSession();
      } else if (msg.type === 'room:error') {
        setCoopBusy(false);
        setCoopError(msg.message);
      } else if (msg.type === 'game:start') {
        setCoopRoom(msg.room);
        setCoopBusy(false);
        setCoopError(null);
        setShowCoop(false);
        setShowShop(false);
        setShowStages(false);
        resetTouchControls();
        const role = coopClient.role === 'guest' ? 'guest' : 'host';
        engineRef.current?.setCoopSession(role, msg.room.code);
        engineRef.current?.startStage(msg.stage);
      }
    });
    return () => {
      unsubStatus();
      unsubMsg();
    };
  }, []);

  useEffect(() => {
    const unsub = adController.subscribe(setAdState);
    if (!canvasRef.current) return unsub;
    const engine = new GameEngine(
      canvasRef.current,
      setHud,
      setSave,
      (clearedStage) => {
        // Show interstitial ONLY after completing every 5th stage (5, 10, 15, ... 50)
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
  const isCoopActive = Boolean(coopRoom && hud.coop?.active);
  const myCoopMember = coopRoom?.players.find((p) => p.id === coopClient.playerId) || null;

  const startCurrentStage = () => {
    if (onlineStatus !== 'online') {
      runOnlineCheck(true);
      return;
    }
    coopClient.leaveRoom();
    engineRef.current?.clearCoopSession();
    setCoopRoom(null);
    setShowShop(false);
    setShowStages(false);
    setShowCoop(false);
    resetTouchControls();
    engineRef.current?.startStage(save.currentStage || save.unlockedStage || 1);
  };

  const handleOpenCoop = () => {
    if (onlineStatus !== 'online') {
      runOnlineCheck(true);
      return;
    }
    sound.unlock();
    sound.uiClick();
    setCoopError(null);
    setCoopProvider(coopClient.getActiveProvider());
    setShowCoop(true);
  };

  const handleCoopFailure = (err: unknown) => {
    setCoopBusy(false);
    const code = err instanceof Error ? err.message : '';
    if (code === 'NO_CLOUD_PROVIDER') {
      setCoopError(
        lang === 'ar'
          ? 'للعب التعاوني عبر الإنترنت، افتح زر الإعدادات (⚙) بالأعلى وأضف مفاتيح Supabase Realtime أو رابط Firebase Realtime Database (أو ضعها في متغيرات البيئة). لا تحتاج Render!'
          : 'To play Co-op online on a static host, open Settings (⚙) above and enter Supabase Realtime keys or a Firebase Realtime Database URL (or set them as env vars). No Render server needed!'
      );
      return;
    }
    setCoopError(
      lang === 'ar'
        ? 'تعذر الاتصال بخدمة الغرف. تأكد من الإنترنت ومفاتيح Supabase/Firebase وحاول مجدداً.'
        : 'Could not connect to the room service. Check your connection and Supabase/Firebase keys.'
    );
  };

  const handleCreateCoopRoom = async (playerName: string, stage: number) => {
    setCoopError(null);
    setCoopBusy(true);
    try {
      await coopClient.createRoom(playerName, stage, save.unlockedStage || 1);
      setCoopProvider(coopClient.getActiveProvider());
    } catch (err) {
      handleCoopFailure(err);
    }
  };

  const handleJoinCoopRoom = async (code: string, playerName: string) => {
    setCoopError(null);
    setCoopBusy(true);
    try {
      await coopClient.joinRoom(code, playerName, save.unlockedStage || 1);
      setCoopProvider(coopClient.getActiveProvider());
    } catch (err) {
      handleCoopFailure(err);
    }
  };

  const handleLeaveCoopRoom = () => {
    coopClient.leaveRoom();
    setCoopRoom(null);
    setCoopError(null);
    engineRef.current?.clearCoopSession();
  };

  const nextStageNum = Math.min(MAX_STAGE, hud.stage + 1);
  const resultTargetStage = hud.mode === 'STAGE_CLEAR' ? nextStageNum : hud.stage;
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
      {onlineStatus === 'online' && hud.mode === 'MENU' && !showShop && !showStages && !showCoop && (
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
                {t(lang, UI_TEXT.stage.en, UI_TEXT.stage.ar)} {save.unlockedStage}/{MAX_STAGE}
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
                '50 Stages · 5 Cities · 10 Bosses · Solo & Co-op',
                '50 مرحلة · 5 مدن · 10 زعماء · فردي وأونلاين'
              )}
            </div>

            <div className="menu-actions flex flex-wrap items-center justify-center gap-2.5 sm:gap-3">
              <button
                onClick={startCurrentStage}
                className="comic-btn flex h-13 sm:h-14 min-w-[165px] sm:min-w-[185px] items-center justify-center gap-2 rounded-md bg-amber-500 px-5 sm:px-6 font-display text-xl sm:text-2xl font-extrabold tracking-wider text-zinc-950 hover:bg-amber-400"
              >
                <Play className="h-5 w-5 sm:h-6 sm:w-6 fill-current" />
                <span>
                  {t(lang, 'SOLO', 'لعب فردي')}
                  {save.unlockedStage > 1 ? ` · ${save.currentStage}` : ''}
                </span>
              </button>

              <button
                onClick={handleOpenCoop}
                className="comic-btn flex h-13 sm:h-14 min-w-[165px] sm:min-w-[185px] items-center justify-center gap-2 rounded-md bg-sky-500 px-5 sm:px-6 font-display text-xl sm:text-2xl font-extrabold tracking-wider text-zinc-950 hover:bg-sky-400"
              >
                <Users className="h-5 w-5 sm:h-6 sm:w-6" />
                <span>{t(lang, 'CO-OP', 'لعب مع صديق')}</span>
              </button>

              <button
                onClick={() => setShowStages(true)}
                className="comic-btn flex h-12 sm:h-14 items-center justify-center gap-1.5 rounded-md bg-zinc-900/95 px-4 sm:px-5 font-display text-lg sm:text-xl font-bold tracking-wide text-white hover:bg-zinc-800"
              >
                <Map className="h-4 w-4 sm:h-5 sm:w-5 text-sky-400" />
                <span>{t(lang, UI_TEXT.stages.en, UI_TEXT.stages.ar)}</span>
              </button>

              <button
                onClick={() => setShowShop(true)}
                className="comic-btn flex h-12 sm:h-14 items-center justify-center gap-1.5 rounded-md bg-zinc-900/95 px-4 sm:px-5 font-display text-lg sm:text-xl font-bold tracking-wide text-white hover:bg-zinc-800"
              >
                <ShoppingBag className="h-4 w-4 sm:h-5 sm:w-5 text-amber-400" />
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

      {/* ================= ACTIVE HUD (Transparent & Minimalist for Mobile) ================= */}
      {hud.mode === 'PLAYING' && (
        <div className="pointer-events-none fixed inset-0 z-10 flex flex-col justify-between safe-hud-pad">
          {/* TOP ROW — box-free transparent layout */}
          <div className="flex items-start justify-between gap-2">
            {/* Top-Left: Stage/Wave + Compact Floating HP & Shield Bars */}
            <div className="min-w-[136px] sm:min-w-[205px]">
              <div className="flex items-center justify-between gap-2 text-[11px] font-bold tracking-wide text-zinc-100 hud-text-shadow">
                {hud.heliEvac?.active ? (
                  <span className="truncate font-display text-sm text-amber-300 flex items-center gap-1">
                    <Plane className="h-3.5 w-3.5 hud-icon-shadow" />
                    {t(lang, 'HELI EVAC', 'إخلاء جوي')}
                  </span>
                ) : (
                  <span className="truncate font-display text-sm text-amber-300">
                    {t(lang, UI_TEXT.stage.en, UI_TEXT.stage.ar)} {hud.stage} · {t(lang, UI_TEXT.wave.en, UI_TEXT.wave.ar)} {hud.wave}/{hud.totalWaves}
                  </span>
                )}
                <span className="font-mono-num text-zinc-100 flex items-center gap-1 shrink-0">
                  <Skull className="h-3 w-3 text-red-400 hud-icon-shadow" />
                  {hud.zombiesRemaining}
                </span>
              </div>

              {/* Slim translucent HP bar */}
              <div className="mt-1 relative h-2.5 w-full overflow-hidden rounded-full bg-black/40 border border-white/25">
                <div
                  className={`h-full transition-all duration-100 ${
                    hpPct < 30 ? 'bg-red-500' : 'bg-gradient-to-r from-red-600 to-rose-400'
                  }`}
                  style={{ width: `${hpPct}%` }}
                />
                <span className="absolute inset-0 flex items-center justify-center font-mono-num text-[8.5px] font-extrabold text-white hud-text-shadow">
                  {hud.hp}/{hud.maxHp}
                </span>
              </div>

              {/* Slim translucent Shield bar */}
              <div className="mt-0.5 relative h-2 w-full overflow-hidden rounded-full bg-black/35 border border-white/20">
                <div
                  className="h-full bg-gradient-to-r from-sky-500 to-cyan-300 transition-all duration-100"
                  style={{ width: `${shieldPct}%` }}
                />
                <span className="sr-only">
                  <Shield className="h-2.5 w-2.5" /> {hud.shield}/{hud.maxShield}
                </span>
              </div>

              {/* Tiny translucent Co-op teammate bar */}
              {hud.coop?.active && (
                <div className="mt-1 flex items-center gap-1.5 hud-text-shadow">
                  <span
                    className={`font-mono-num text-[9px] font-extrabold uppercase truncate max-w-[68px] ${
                      hud.coop.mateDowned ? 'text-red-400 animate-pulse' : 'text-sky-300'
                    }`}
                  >
                    {hud.coop.mateDowned
                      ? lang === 'ar'
                        ? 'ساقط!'
                        : 'DOWN!'
                      : hud.coop.mateName}
                  </span>
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-black/40 border border-sky-400/35">
                    <div
                      className={`h-full transition-all duration-150 ${
                        hud.coop.mateDowned ? 'bg-red-500 animate-pulse' : 'bg-sky-400'
                      }`}
                      style={{
                        width: `${Math.max(0, Math.min(100, (hud.coop.mateHp / Math.max(1, hud.coop.mateMaxHp)) * 100))}%`,
                      }}
                    />
                  </div>
                  <span className="font-mono-num text-[8.5px] font-bold text-amber-300/90" dir="ltr">
                    {hud.coop.roomCode}
                  </span>
                </div>
              )}
            </div>

            {/* Center-Top: Helicopter Evacuation Timer OR Boss Bar (transparent) */}
            {hud.heliEvac?.active ? (
              <div className="flex flex-col items-center text-center mx-auto">
                <div className="flex items-center gap-1.5 font-mono-num text-xl sm:text-2xl font-extrabold tracking-wider text-amber-300 hud-text-shadow leading-none">
                  <Plane className="h-4 w-4 sm:h-5 sm:w-5 text-amber-400 hud-icon-shadow animate-pulse" />
                  <span>{formatEvacTime(hud.heliEvac.timeLeft)}</span>
                </div>
                <div className="mt-0.5 h-1.5 w-28 sm:w-44 overflow-hidden rounded-full bg-black/40 border border-amber-400/40">
                  <div
                    className="h-full bg-gradient-to-r from-amber-500 to-emerald-400 transition-all duration-150"
                    style={{
                      width: `${Math.max(0, Math.min(100, (1 - hud.heliEvac.timeLeft / Math.max(1, hud.heliEvac.totalTime)) * 100))}%`,
                    }}
                  />
                </div>
                <div className="text-[9px] sm:text-[10px] font-bold tracking-wider text-white/90 hud-text-shadow uppercase mt-0.5">
                  {t(lang, hud.heliEvac.nextCityEn, hud.heliEvac.nextCityAr)}
                </div>
              </div>
            ) : hud.boss ? (
              <div className="hidden sm:flex flex-col w-full max-w-xs mx-auto">
                <div className="flex items-center justify-between text-xs font-extrabold tracking-wider hud-text-shadow">
                  <span className="font-display text-base text-red-400">{hud.boss.name}</span>
                  <span className="font-mono-num text-zinc-100">
                    {hud.boss.hp}/{hud.boss.maxHp}
                  </span>
                </div>
                <div className="mt-0.5 h-2.5 w-full overflow-hidden rounded-full bg-black/45 border border-red-500/50">
                  <div
                    className="h-full bg-gradient-to-r from-red-700 via-red-500 to-orange-400 transition-all duration-100"
                    style={{ width: `${Math.max(0, (hud.boss.hp / hud.boss.maxHp) * 100)}%` }}
                  />
                </div>
              </div>
            ) : null}

            {/* Top-Right: Transparent Floating Cash, Combo & Icon-Only Mute/Pause */}
            <div className="flex items-start gap-2">
              <div className="text-right leading-tight">
                <div className="flex items-center justify-end gap-1 font-mono-num text-base sm:text-lg font-extrabold text-amber-300 hud-text-shadow">
                  <Coins className="h-4 w-4 text-amber-400 hud-icon-shadow" />
                  <span>${hud.cash.toLocaleString()}</span>
                </div>
                {hud.combo > 1 ? (
                  <div className="flex flex-col items-end">
                    <span className="font-display text-xs font-extrabold tracking-wider text-orange-300 hud-text-shadow">
                      {hud.combo} HIT · x{hud.multiplier}
                    </span>
                    <div className="h-1 w-16 overflow-hidden rounded-full bg-black/40">
                      <div
                        className="h-full bg-orange-400"
                        style={{ width: `${hud.comboTimerRatio * 100}%` }}
                      />
                    </div>
                  </div>
                ) : (
                  <div className="font-mono-num text-[10px] font-bold text-zinc-200 hud-text-shadow">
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
                className="pointer-events-auto flex h-9 w-9 items-center justify-center rounded-full bg-black/20 text-white active:scale-90 transition hover:bg-black/35"
                aria-label="Mute"
              >
                {save.muted ? (
                  <VolumeX className="h-5 w-5 text-red-400 hud-icon-shadow" />
                ) : (
                  <Volume2 className="h-5 w-5 text-amber-300 hud-icon-shadow" />
                )}
              </button>
              <button
                onPointerDown={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  engineRef.current?.setPaused(true);
                }}
                className="pointer-events-auto flex h-9 w-9 items-center justify-center rounded-full bg-black/20 text-white active:scale-90 transition hover:bg-black/35"
                aria-label="Pause"
              >
                <Pause className="h-5 w-5 text-white hud-icon-shadow" />
              </button>
            </div>
          </div>

          {/* Mobile Boss bar below top row (box-free transparent) */}
          {hud.boss && (
            <div className="mx-auto mt-1 flex sm:hidden flex-col w-full max-w-[240px]">
              <div className="flex items-center justify-between text-[11px] font-extrabold hud-text-shadow">
                <span className="font-display text-red-400">{hud.boss.name}</span>
                <span className="font-mono-num text-white">{hud.boss.hp}</span>
              </div>
              <div className="mt-0.5 h-1.5 w-full overflow-hidden rounded-full bg-black/45 border border-red-400/50">
                <div
                  className="h-full bg-red-500"
                  style={{ width: `${Math.max(0, (hud.boss.hp / hud.boss.maxHp) * 100)}%` }}
                />
              </div>
            </div>
          )}

          {/* Active Power-Up Buff Badges (transparent floating chips) */}
          {(hud.buffs.overdrive > 0 || hud.buffs.cryo > 0 || hud.buffs.doublecash > 0) && (
            <div className="mx-auto mt-1 flex items-center justify-center gap-3 hud-text-shadow">
              {hud.buffs.overdrive > 0 && (
                <div className="flex items-center gap-1">
                  <Zap className="h-3.5 w-3.5 text-amber-400 hud-icon-shadow" />
                  <span className="font-mono-num text-[11px] font-extrabold text-amber-300">
                    {Math.ceil(hud.buffs.overdrive)}s
                  </span>
                </div>
              )}
              {hud.buffs.cryo > 0 && (
                <div className="flex items-center gap-1">
                  <Snowflake className="h-3.5 w-3.5 text-sky-400 hud-icon-shadow" />
                  <span className="font-mono-num text-[11px] font-extrabold text-sky-300">
                    {Math.ceil(hud.buffs.cryo)}s
                  </span>
                </div>
              )}
              {hud.buffs.doublecash > 0 && (
                <div className="flex items-center gap-1">
                  <Coins className="h-3.5 w-3.5 text-emerald-400 hud-icon-shadow" />
                  <span className="font-mono-num text-[11px] font-extrabold text-emerald-300">
                    x2 · {Math.ceil(hud.buffs.doublecash)}s
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Dynamic Wave / Horde / Heli Banner & Combo Callouts */}
          <div className="flex flex-1 flex-col items-center justify-start pt-3">
            {hud.banner && (
              <div key={hud.banner.id} className="text-center hud-text-shadow">
                <div
                  className="font-display text-3xl font-extrabold tracking-widest sm:text-5xl"
                  style={{ color: hud.banner.color }}
                >
                  {hud.banner.text}
                </div>
                {hud.banner.sub && (
                  <div className="font-display text-sm sm:text-lg font-bold tracking-wider text-white">
                    {hud.banner.sub}
                  </div>
                )}
              </div>
            )}
            {hud.callout && (
              <div
                key={hud.callout.id}
                className="mt-1.5 font-display text-2xl font-extrabold tracking-wider hud-text-shadow sm:text-3xl"
                style={{ color: hud.callout.color }}
              >
                {hud.callout.text}
              </div>
            )}
          </div>

          {/* Left-half Floating Dynamic Movement Zone (auto-fades when player/zombies are behind it) */}
          <FloatingMoveZone
            enabled={showSticks}
            resetKey={controlResetKey}
            occluded={hud.occlusion.leftPad}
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

          {/* BOTTOM ROW: Transparent Weapon Switcher (Tap active weapon to Reload!) + Tactical Buttons + Fire Stick */}
          <div className="relative z-20 flex items-end justify-between gap-1.5 sm:gap-2 pb-1.5 sm:pb-3">
            {/* Desktop toggle for touch preview */}
            <div className={`flex items-end ${showSticks ? 'w-14 sm:w-10 shrink-0' : 'min-w-[24px] sm:min-w-[44px]'}`}>
              {!showSticks && (
                <button
                  onClick={() => {
                    sound.unlock();
                    sound.uiClick();
                    setShowTouchPads(true);
                  }}
                  className="pointer-events-auto hidden md:flex items-center gap-1.5 rounded bg-black/30 px-2.5 py-1.5 text-[11px] font-bold text-zinc-200 hover:bg-black/55 border border-white/15 hud-text-shadow"
                >
                  <Smartphone className="h-3.5 w-3.5" />
                  <span>{lang === 'ar' ? 'أزرار لمس' : 'Touch Pad'}</span>
                </button>
              )}
            </div>

            {/* Bottom-Center: Transparent Weapon Switcher (tap active weapon icon to Reload!) */}
            <div
              onPointerDown={() => setWeaponTouched(true)}
              onPointerUp={() => setWeaponTouched(false)}
              onPointerCancel={() => setWeaponTouched(false)}
              onPointerLeave={() => setWeaponTouched(false)}
              className={`pointer-events-auto flex items-center gap-1 sm:gap-1.5 overflow-x-auto max-w-[38vw] sm:max-w-[46vw] lg:max-w-none pb-0.5 hud-control-fade ${
                hud.occlusion.weaponBar && !weaponTouched ? 'opacity-25' : 'opacity-100'
              }`}
            >
              {hud.ownedWeapons.map((wid, idx) => {
                const active = hud.weapon === wid;
                const ammo = hud.weaponAmmoMap[wid] ?? 0;
                const mag = active ? hud.magSize : null;
                return (
                  <button
                    key={wid}
                    onPointerDown={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      sound.unlock();
                      setWeaponTouched(true);
                      engineRef.current?.switchWeapon(wid);
                    }}
                    onPointerUp={() => setWeaponTouched(false)}
                    onPointerCancel={() => setWeaponTouched(false)}
                    onPointerLeave={() => setWeaponTouched(false)}
                    className={`relative flex min-w-[46px] sm:min-w-[58px] md:min-w-[66px] shrink-0 flex-col items-center rounded-md px-1 sm:px-1.5 py-1 touch-none active:scale-95 transition-transform ${
                      active
                        ? 'border-b-2 border-amber-400 bg-black/25 text-white'
                        : 'border-b border-white/15 bg-transparent text-zinc-300 opacity-75 hover:opacity-100'
                    }`}
                    title={
                      active
                        ? t(lang, 'Tap to reload', 'اضغط لإعادة التعبئة')
                        : WEAPONS[wid].name
                    }
                  >
                    <span className="absolute top-0 left-1 font-mono-num text-[8px] font-bold text-white/60 hud-text-shadow">
                      {idx + 1}
                    </span>

                    <div className="relative flex items-center justify-center">
                      <WeaponIcon
                        id={wid}
                        className={`h-5 w-10 sm:h-6 sm:w-12 hud-icon-shadow ${
                          active && hud.reloading ? 'opacity-45' : ''
                        }`}
                      />
                      {active && hud.reloading && (
                        <RotateCw className="absolute h-4 w-4 animate-spin text-amber-300 hud-icon-shadow" />
                      )}
                    </div>

                    <div className="flex w-full items-center justify-center gap-0.5 text-[10px] font-mono-num font-extrabold leading-none mt-0.5 hud-text-shadow">
                      <span
                        className={
                          active && ammo === 0
                            ? 'text-red-400'
                            : active
                              ? 'text-amber-300'
                              : 'text-zinc-200'
                        }
                      >
                        {active && hud.reloading ? '...' : ammo}
                      </span>
                      {active && mag !== null && !hud.reloading && (
                        <span className="text-[8px] text-white/70">/{mag}</span>
                      )}
                    </div>

                    {/* Subtle reload progress line under active weapon */}
                    {active && hud.reloading && (
                      <div className="absolute bottom-0 left-0 right-0 h-0.5 overflow-hidden bg-white/20">
                        <div
                          className="h-full bg-amber-300"
                          style={{ width: `${Math.round(hud.reloadRatio * 100)}%` }}
                        />
                      </div>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Right: Transparent Tactical Action Buttons (NO separate Reload button!) + Fire Stick */}
            <div className="flex items-end gap-1.5 sm:gap-2.5">
              <div
                onPointerDown={() => setActionTouched(true)}
                onPointerUp={() => setActionTouched(false)}
                onPointerCancel={() => setActionTouched(false)}
                onPointerLeave={() => {
                  if (!grenadeHeld) setActionTouched(false);
                }}
                className={`pointer-events-auto flex flex-col gap-1.5 mb-0.5 hud-control-fade ${
                  hud.occlusion.actionButtons && !actionTouched && !grenadeHeld
                    ? 'opacity-25'
                    : 'opacity-100'
                }`}
              >
                {/* Top mini row: Auto-Turret & Grenade (Hold to aim arc, release to throw!) */}
                <div className="flex gap-1.5 justify-end">
                  <button
                    onPointerDown={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      sound.unlock();
                      setActionTouched(true);
                      engineRef.current?.triggerTurret();
                    }}
                    onPointerUp={() => setActionTouched(false)}
                    onPointerCancel={() => setActionTouched(false)}
                    onPointerLeave={() => setActionTouched(false)}
                    disabled={hud.turrets <= 0}
                    className="flex h-10 w-10 sm:h-11 sm:w-11 flex-col items-center justify-center rounded-full border border-amber-400/75 bg-amber-500/25 text-amber-200 active:scale-90 transition disabled:opacity-35 touch-none hud-icon-shadow"
                    title="Auto-Turret (T)"
                  >
                    <Cpu className="h-4 w-4" />
                    <span className="font-mono-num text-[8px] font-extrabold leading-none hud-text-shadow">
                      ×{hud.turrets}
                    </span>
                  </button>

                  <button
                    onPointerDown={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      sound.unlock();
                      if (hud.grenades <= 0) return;
                      setActionTouched(true);
                      setGrenadeHeld(true);
                      try {
                        e.currentTarget.setPointerCapture(e.pointerId);
                      } catch {
                        // Ignore capture failures
                      }
                      grenadePointerRef.current = {
                        id: e.pointerId,
                        startX: e.clientX,
                        startY: e.clientY,
                      };
                      engineRef.current?.setGrenadeAiming(true, 0, 0);
                    }}
                    onPointerMove={(e) => {
                      const info = grenadePointerRef.current;
                      if (!info || info.id !== e.pointerId) return;
                      const dx = Math.max(-1, Math.min(1, (e.clientX - info.startX) / 56));
                      const dy = Math.max(-1, Math.min(1, (e.clientY - info.startY) / 56));
                      engineRef.current?.setGrenadeAiming(true, dx, dy);
                    }}
                    onPointerUp={(e) => {
                      const info = grenadePointerRef.current;
                      if (!info || info.id !== e.pointerId) return;
                      grenadePointerRef.current = null;
                      setGrenadeHeld(false);
                      setActionTouched(false);
                      engineRef.current?.triggerGrenade();
                    }}
                    onPointerCancel={() => {
                      grenadePointerRef.current = null;
                      setGrenadeHeld(false);
                      setActionTouched(false);
                      engineRef.current?.setGrenadeAiming(false);
                    }}
                    disabled={hud.grenades <= 0}
                    className={`flex h-10 w-10 sm:h-11 sm:w-11 flex-col items-center justify-center rounded-full border active:scale-90 transition disabled:opacity-35 touch-none hud-icon-shadow ${
                      grenadeHeld
                        ? 'border-yellow-300 bg-orange-500/70 text-white scale-110'
                        : 'border-orange-400/75 bg-orange-600/25 text-orange-200'
                    }`}
                    title="Grenade — Hold to aim (E)"
                  >
                    <Bomb className="h-4 w-4" />
                    <span className="font-mono-num text-[8px] font-extrabold leading-none hud-text-shadow">
                      ×{hud.grenades}
                    </span>
                  </button>
                </div>

                {/* Bottom row: Dash & Medkit */}
                <div className="flex gap-1.5 justify-end">
                  <button
                    onPointerDown={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      sound.unlock();
                      setActionTouched(true);
                      engineRef.current?.triggerDash();
                    }}
                    onPointerUp={() => setActionTouched(false)}
                    onPointerCancel={() => setActionTouched(false)}
                    onPointerLeave={() => setActionTouched(false)}
                    disabled={hud.dashReadyRatio < 1}
                    className="relative flex h-10 w-10 sm:h-11 sm:w-11 flex-col items-center justify-center overflow-hidden rounded-full border border-sky-400/75 bg-sky-600/25 text-sky-200 active:scale-90 transition disabled:opacity-35 touch-none hud-icon-shadow"
                    title="Dash (Space)"
                  >
                    <Wind className="h-4 w-4" />
                    <span className="text-[8px] font-extrabold leading-none hud-text-shadow">
                      {t(lang, UI_TEXT.dash.en, UI_TEXT.dash.ar)}
                    </span>
                  </button>

                  <button
                    onPointerDown={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      sound.unlock();
                      setActionTouched(true);
                      engineRef.current?.triggerMedkit();
                    }}
                    onPointerUp={() => setActionTouched(false)}
                    onPointerCancel={() => setActionTouched(false)}
                    onPointerLeave={() => setActionTouched(false)}
                    disabled={hud.medkits <= 0 || hud.hp >= hud.maxHp}
                    className="flex h-10 w-10 sm:h-11 sm:w-11 flex-col items-center justify-center rounded-full border border-emerald-400/75 bg-emerald-600/25 text-emerald-200 active:scale-90 transition disabled:opacity-35 touch-none hud-icon-shadow"
                    title="Medkit (Q)"
                  >
                    <HeartPulse className="h-4 w-4" />
                    <span className="font-mono-num text-[8px] font-extrabold leading-none hud-text-shadow">
                      ×{hud.medkits}
                    </span>
                  </button>
                </div>
              </div>

              {showSticks && (
                <div className="mb-1 sm:mb-2 mr-0.5">
                  <FixedFireStick
                    label={lang === 'ar' ? 'إطلاق' : 'FIRE'}
                    resetKey={controlResetKey}
                    occluded={hud.occlusion.rightStick}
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
      {hud.mode === 'PAUSED' && !showShop && !showStages && onlineStatus === 'online' && (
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
                if (isCoopActive) {
                  handleLeaveCoopRoom();
                }
                engineRef.current?.goToMenu();
              }}
              className="comic-btn h-10 w-full rounded bg-zinc-900 font-display text-base font-bold text-zinc-300 hover:bg-zinc-800"
            >
              {isCoopActive
                ? t(lang, 'LEAVE CO-OP & MENU', 'مغادرة الغرفة والقائمة')
                : t(lang, UI_TEXT.menu.en, UI_TEXT.menu.ar)}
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

            {hud.mode === 'GAME_OVER' && hud.canRevive && !isCoopActive && (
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

            {/* Co-op Dual Ready Status Strip */}
            {isCoopActive && coopRoom && (
              <div className="mt-3 w-full rounded-md border border-sky-500/35 bg-sky-950/30 p-2.5">
                <div className="mb-1.5 flex items-center justify-center gap-1.5 text-[10px] font-bold text-amber-300">
                  <Flame className="h-3 w-3" />
                  <span>
                    {t(
                      lang,
                      'Both players must press Ready to continue',
                      'لازم اثنينكم تدوسون استعداد للمتابعة'
                    )}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {coopRoom.players.map((p) => (
                    <div
                      key={p.id}
                      className={`flex items-center justify-between rounded px-2 py-1 text-[11px] font-bold ${
                        p.ready
                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40'
                          : 'bg-zinc-900/80 text-zinc-400 border border-zinc-700'
                      }`}
                    >
                      <span className="truncate">{p.name}</span>
                      <span>{p.ready ? (lang === 'ar' ? 'مستعد ✓' : 'READY ✓') : (lang === 'ar' ? 'انتظار' : 'WAIT')}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="mt-3 grid w-full grid-cols-2 gap-2 sm:flex">
              <button
                onClick={() => setShowShop(true)}
                className="comic-btn flex h-11 flex-1 items-center justify-center gap-1.5 rounded bg-zinc-800 font-display text-base font-extrabold text-amber-300 hover:bg-zinc-700"
              >
                <ShoppingBag className="h-4 w-4" />
                <span>{t(lang, UI_TEXT.shop.en, UI_TEXT.shop.ar)}</span>
              </button>

              {!isCoopActive && (
                <button
                  onClick={() => setShowStages(true)}
                  className="comic-btn flex h-11 flex-1 items-center justify-center gap-1.5 rounded bg-zinc-800 font-display text-base font-extrabold text-sky-300 hover:bg-zinc-700"
                >
                  <Map className="h-4 w-4" />
                  <span>{t(lang, UI_TEXT.stages.en, UI_TEXT.stages.ar)}</span>
                </button>
              )}

              {isCoopActive ? (
                <button
                  onClick={() => coopClient.setReady(!myCoopMember?.ready, resultTargetStage)}
                  className={`comic-btn col-span-2 flex h-11 flex-1 items-center justify-center gap-1.5 rounded px-3 font-display text-base sm:text-lg font-extrabold whitespace-nowrap ${
                    myCoopMember?.ready
                      ? 'bg-emerald-600 text-white hover:bg-emerald-500'
                      : 'bg-amber-500 text-zinc-950 hover:bg-amber-400'
                  }`}
                >
                  <CheckCircle2 className="h-4 w-4" />
                  <span>
                    {myCoopMember?.ready
                      ? t(lang, 'READY (CANCEL)', 'مستعد ✓ (إلغاء)')
                      : hud.mode === 'STAGE_CLEAR'
                        ? t(lang, `READY · STAGE ${nextStageNum}`, `استعداد · مرحلة ${nextStageNum}`)
                        : t(lang, 'READY TO RETRY', 'استعداد للإعادة')}
                  </span>
                </button>
              ) : hud.mode === 'STAGE_CLEAR' ? (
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
                if (isCoopActive) {
                  handleLeaveCoopRoom();
                }
                engineRef.current?.goToMenu();
              }}
              className="mt-2.5 text-xs font-bold tracking-wider text-zinc-400 hover:text-white"
            >
              {isCoopActive
                ? t(lang, 'Leave Room & Menu', 'مغادرة الغرفة والعودة للقائمة')
                : t(lang, UI_TEXT.menu.en, UI_TEXT.menu.ar)}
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
            isCoopActive && (hud.mode === 'STAGE_CLEAR' || hud.mode === 'GAME_OVER')
              ? myCoopMember?.ready
                ? t(lang, 'READY ✓ (CANCEL)', 'مستعد ✓ (إلغاء)')
                : t(lang, 'PRESS READY', 'استعداد')
              : hud.mode === 'STAGE_CLEAR'
                ? `${t(lang, UI_TEXT.nextStage.en, UI_TEXT.nextStage.ar)} ${nextStageNum}`
                : hud.mode === 'GAME_OVER'
                  ? t(lang, UI_TEXT.retry.en, UI_TEXT.retry.ar)
                  : undefined
          }
          onCta={
            isCoopActive && (hud.mode === 'STAGE_CLEAR' || hud.mode === 'GAME_OVER')
              ? () => {
                  coopClient.setReady(!myCoopMember?.ready, resultTargetStage);
                  setShowShop(false);
                }
              : hud.mode === 'STAGE_CLEAR'
                ? () => {
                    setShowShop(false);
                    resetTouchControls();
                    engineRef.current?.startStage(nextStageNum);
                  }
                : hud.mode === 'GAME_OVER'
                  ? () => {
                      setShowShop(false);
                      resetTouchControls();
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
            resetTouchControls();
            engineRef.current?.startStage(s);
          }}
        />
      )}

      {/* ================= CO-OP LOBBY MODAL ================= */}
      {showCoop && onlineStatus === 'online' && (
        <CoopLobbyModal
          lang={lang}
          room={coopRoom}
          playerId={coopClient.playerId}
          connectionStatus={coopStatus}
          latencyMs={coopClient.latencyMs}
          unlockedStage={save.unlockedStage || 1}
          defaultStage={save.currentStage || save.unlockedStage || 1}
          error={coopError}
          busy={coopBusy}
          provider={coopProvider}
          onClose={() => setShowCoop(false)}
          onCreateRoom={handleCreateCoopRoom}
          onJoinRoom={handleJoinCoopRoom}
          onSelectStage={(s) => coopClient.selectStage(s)}
          onToggleReady={(ready) => coopClient.setReady(ready)}
          onLeaveRoom={handleLeaveCoopRoom}
          onClearError={() => setCoopError(null)}
          onCloudConfigSaved={() => {
            coopClient.refreshProvider();
            setCoopProvider(coopClient.getActiveProvider());
          }}
        />
      )}

      {/* ================= CO-OP PEER NOTICE TOAST ================= */}
      {coopNotice && (
        <div className="pointer-events-none fixed left-1/2 top-14 z-50 -translate-x-1/2 rounded-full border border-amber-400/50 bg-black/80 px-4 py-1 text-xs font-bold text-amber-200 backdrop-blur-sm">
          {coopNotice}
        </div>
      )}

      {/* ================= INITIAL ONLINE CHECKING GATE ================= */}
      {onlineStatus === 'checking' && (
        <div
          className="fixed inset-0 z-[115] flex flex-col items-center justify-center bg-[#090a0e]/95 px-6 text-center"
          dir={isRtl ? 'rtl' : 'ltr'}
        >
          <WifiOff className="mb-3 h-10 w-10 animate-pulse text-amber-400" />
          <div className="font-display text-xl font-extrabold tracking-wider text-white">
            {t(lang, 'CHECKING CONNECTION...', 'جاري التحقق من الاتصال بالإنترنت...')}
          </div>
        </div>
      )}

      {/* ================= MANDATORY OFFLINE GATE OVERLAY ================= */}
      {onlineStatus === 'offline' && (
        <OfflineGateOverlay
          lang={lang}
          checking={isCheckingOnline}
          midGame={hud.mode === 'PLAYING' || hud.mode === 'PAUSED' && autoPausedByOfflineRef.current}
          onRetry={() => {
            runOnlineCheck(true);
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
