import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Copy,
  Crown,
  Flame,
  LogOut,
  Plus,
  Settings,
  Signpost,
  Users,
  Wifi,
  X,
} from 'lucide-react';
import { MAX_STAGE, STAGES, t } from '../game/data';
import type { CoopConnectionStatus } from '../game/net/coopClient';
import type { CoopRoomState } from '../game/net/coopTypes';
import {
  clearRuntimeCloudConfig,
  getEnvCloudConfig,
  getRuntimeCloudConfig,
  saveRuntimeCloudConfig,
  type CoopProviderKind,
} from '../game/net/networkConfig';
import type { Lang } from '../game/types';

interface CoopLobbyModalProps {
  lang: Lang;
  room: CoopRoomState | null;
  playerId: string | null;
  connectionStatus: CoopConnectionStatus;
  latencyMs: number | null;
  unlockedStage: number;
  defaultStage: number;
  error: string | null;
  busy: boolean;
  provider: CoopProviderKind;
  onClose: () => void;
  onCreateRoom: (name: string, stage: number) => void;
  onJoinRoom: (code: string, name: string) => void;
  onSelectStage: (stage: number) => void;
  onToggleReady: (ready: boolean) => void;
  onLeaveRoom: () => void;
  onClearError: () => void;
  onCloudConfigSaved: () => void;
}

const NAME_STORAGE_KEY = 'deadline_coop_name';

export function CoopLobbyModal({
  lang,
  room,
  playerId,
  connectionStatus,
  latencyMs,
  unlockedStage,
  defaultStage,
  error,
  busy,
  provider,
  onClose,
  onCreateRoom,
  onJoinRoom,
  onSelectStage,
  onToggleReady,
  onLeaveRoom,
  onClearError,
  onCloudConfigSaved,
}: CoopLobbyModalProps) {
  const isRtl = lang === 'ar';
  const [name, setName] = useState(() => {
    try {
      return localStorage.getItem(NAME_STORAGE_KEY) || '';
    } catch {
      return '';
    }
  });
  const [joinCode, setJoinCode] = useState('');
  const [copied, setCopied] = useState(false);
  const [showCloudSettings, setShowCloudSettings] = useState(false);

  const envCfg = getEnvCloudConfig();
  const [supaUrl, setSupaUrl] = useState(() => getRuntimeCloudConfig().supabaseUrl);
  const [supaKey, setSupaKey] = useState(() => getRuntimeCloudConfig().supabaseAnonKey);
  const [fbUrl, setFbUrl] = useState(() => getRuntimeCloudConfig().firebaseDatabaseUrl);
  const [savedToast, setSavedToast] = useState(false);

  useEffect(() => {
    if (!savedToast) return;
    const id = window.setTimeout(() => setSavedToast(false), 1800);
    return () => window.clearTimeout(id);
  }, [savedToast]);

  const providerLabel =
    provider === 'supabase'
      ? 'Supabase'
      : provider === 'firebase'
        ? 'Firebase'
        : provider === 'ws'
          ? t(lang, 'Built-in', 'سيرفر محلي')
          : t(lang, 'Setup Needed', 'يحتاج ربط');

  useEffect(() => {
    if (!copied) return;
    const id = window.setTimeout(() => setCopied(false), 1800);
    return () => window.clearTimeout(id);
  }, [copied]);

  const cleanName = () => {
    const trimmed = name.trim().slice(0, 16) || (lang === 'ar' ? 'ناجي' : 'Survivor');
    try {
      localStorage.setItem(NAME_STORAGE_KEY, trimmed);
    } catch {
      // ignore storage errors
    }
    return trimmed;
  };

  const handleCopyCode = async () => {
    if (!room) return;
    try {
      await navigator.clipboard.writeText(room.code);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  const me = room?.players.find((p) => p.id === playerId) || null;
  const isHost = me?.role === 'host';
  const stageCfg = room ? STAGES[Math.max(0, Math.min(MAX_STAGE - 1, room.stage - 1))] : null;
  const maxSelectableStage = Math.min(MAX_STAGE, Math.max(1, unlockedStage));

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/80 p-2 sm:p-4 backdrop-blur-sm"
      dir={isRtl ? 'rtl' : 'ltr'}
    >
      <div className="comic-panel flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border-amber-500/40 bg-[#14151b]">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-zinc-800 px-4 py-2.5 sm:px-5">
          <div className="flex items-center gap-2">
            <Users className="h-5 w-5 text-sky-400" />
            <h2 className="font-display text-xl font-extrabold tracking-wide text-white sm:text-2xl">
              {t(lang, 'CO-OP ONLINE', 'لعب تعاوني أونلاين')}
            </h2>
            <span className="inline-flex items-center gap-1 rounded bg-red-500/15 px-2 py-0.5 text-[10px] font-bold text-red-300 border border-red-500/30">
              <Flame className="h-3 w-3" />
              {t(lang, 'HARD +45% HP', 'أصعب +45%')}
            </span>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2">
            <span
              className={`hidden sm:inline-flex items-center gap-1 rounded px-2 py-0.5 font-mono-num text-[10px] font-bold border ${
                provider === 'none'
                  ? 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                  : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
              }`}
            >
              <Wifi className="h-3 w-3" />
              {connectionStatus === 'connected' && latencyMs ? `${providerLabel} · ${latencyMs}ms` : providerLabel}
            </span>
            {!room && (
              <button
                onClick={() => setShowCloudSettings((v) => !v)}
                className={`flex h-8 w-8 items-center justify-center rounded transition ${
                  showCloudSettings
                    ? 'bg-amber-500 text-zinc-950'
                    : 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700 hover:text-white'
                }`}
                aria-label="Cloud Settings"
                title={t(lang, 'Supabase / Firebase Settings', 'إعدادات Supabase / Firebase')}
              >
                <Settings className="h-4 w-4" />
              </button>
            )}
            <button
              onClick={onClose}
              className="flex h-8 w-8 items-center justify-center rounded bg-zinc-800 text-zinc-300 hover:bg-zinc-700 hover:text-white"
              aria-label="Close"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-4 py-3 sm:px-5 sm:py-4">
          {error && (
            <div className="mb-3 flex items-center justify-between gap-2 rounded-lg border border-red-500/50 bg-red-500/15 px-3 py-2 text-xs font-bold text-red-200">
              <span>{error}</span>
              <button onClick={onClearError} className="text-red-300 hover:text-white">
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {!room && showCloudSettings && (
            <div className="mb-3 rounded-lg border border-sky-500/35 bg-zinc-900/90 p-3 text-xs">
              <div className="mb-2 flex items-center justify-between">
                <span className="font-display text-sm font-extrabold text-sky-300">
                  {t(lang, 'CLOUD SYNC (NO RENDER NEEDED)', 'إعدادات السحابة (بدون سيرفر Render)')}
                </span>
                <span className="text-[10px] text-zinc-400">
                  {t(lang, 'Env vars take priority', 'متغيرات البيئة لها الأولوية')}
                </span>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div>
                  <label className="mb-0.5 block text-[10px] font-bold text-zinc-400">
                    Supabase URL {envCfg.supabaseUrl ? '(.env ✓)' : ''}
                  </label>
                  <input
                    type="text"
                    value={supaUrl}
                    onChange={(e) => setSupaUrl(e.target.value)}
                    placeholder="https://xxxx.supabase.co"
                    dir="ltr"
                    className="h-8 w-full rounded border border-zinc-700 bg-black/50 px-2 font-mono-num text-[11px] text-white outline-none focus:border-sky-400"
                  />
                </div>
                <div>
                  <label className="mb-0.5 block text-[10px] font-bold text-zinc-400">
                    Supabase Anon Key {envCfg.supabaseAnonKey ? '(.env ✓)' : ''}
                  </label>
                  <input
                    type="text"
                    value={supaKey}
                    onChange={(e) => setSupaKey(e.target.value)}
                    placeholder="eyJhbGciOiJIUzI1NiIs..."
                    dir="ltr"
                    className="h-8 w-full rounded border border-zinc-700 bg-black/50 px-2 font-mono-num text-[11px] text-white outline-none focus:border-sky-400"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-0.5 block text-[10px] font-bold text-zinc-400">
                    {t(lang, 'OR Firebase Realtime Database URL', 'أو رابط Firebase Realtime Database (بديل)')}{' '}
                    {envCfg.firebaseDatabaseUrl ? '(.env ✓)' : ''}
                  </label>
                  <input
                    type="text"
                    value={fbUrl}
                    onChange={(e) => setFbUrl(e.target.value)}
                    placeholder="https://your-project-default-rtdb.firebaseio.com"
                    dir="ltr"
                    className="h-8 w-full rounded border border-zinc-700 bg-black/50 px-2 font-mono-num text-[11px] text-white outline-none focus:border-amber-400"
                  />
                </div>
              </div>

              <div className="mt-2 flex flex-wrap items-center justify-end gap-2">
                <button
                  onClick={() => {
                    clearRuntimeCloudConfig();
                    setSupaUrl('');
                    setSupaKey('');
                    setFbUrl('');
                    onCloudConfigSaved();
                  }}
                  className="rounded bg-zinc-800 px-2.5 py-1 text-[11px] font-bold text-zinc-300 hover:bg-zinc-700"
                >
                  {t(lang, 'Clear', 'مسح')}
                </button>
                <button
                  onClick={() => {
                    saveRuntimeCloudConfig({
                      supabaseUrl: supaUrl,
                      supabaseAnonKey: supaKey,
                      firebaseDatabaseUrl: fbUrl,
                    });
                    onCloudConfigSaved();
                    onClearError();
                    setSavedToast(true);
                  }}
                  className="comic-btn rounded bg-sky-500 px-3 py-1 text-[11px] font-extrabold text-zinc-950 hover:bg-sky-400"
                >
                  {savedToast ? t(lang, 'SAVED ✓', 'تم الحفظ ✓') : t(lang, 'SAVE', 'حفظ')}
                </button>
              </div>
            </div>
          )}

          {!room ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {/* Player name input spans both */}
              <div className="sm:col-span-2">
                <label className="mb-1 block text-[11px] font-bold tracking-wider text-zinc-400 uppercase">
                  {t(lang, 'Your Callsign', 'اسمك داخل الغرفة')}
                </label>
                <input
                  type="text"
                  maxLength={16}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={lang === 'ar' ? 'اكتب اسمك (مثال: أحمد)' : 'Enter nickname'}
                  className="h-10 w-full rounded-md border border-zinc-700 bg-zinc-900 px-3 text-sm font-bold text-white outline-none focus:border-amber-400"
                />
              </div>

              {/* Create Room Card */}
              <div className="flex flex-col justify-between rounded-lg border border-amber-500/30 bg-zinc-900/75 p-3.5">
                <div>
                  <div className="flex items-center gap-2 font-display text-lg font-extrabold text-amber-300">
                    <Plus className="h-5 w-5" />
                    <span>{t(lang, 'CREATE ROOM', 'إنشاء غرفة جديدة')}</span>
                  </div>
                  <p className="mt-1 text-xs text-zinc-400">
                    {t(
                      lang,
                      'Generates a short 5-character room code to share with your friend.',
                      'توليد كود قصير من 5 أحرف/أرقام لمشاركته مع صديقك.'
                    )}
                  </p>
                </div>
                <button
                  disabled={busy}
                  onClick={() => onCreateRoom(cleanName(), defaultStage)}
                  className="comic-btn mt-3 h-11 w-full rounded-md bg-amber-500 font-display text-lg font-extrabold text-zinc-950 hover:bg-amber-400 disabled:opacity-50"
                >
                  {busy
                    ? t(lang, 'CONNECTING...', 'جاري الاتصال...')
                    : t(lang, 'CREATE ROOM', 'إنشاء غرفة')}
                </button>
              </div>

              {/* Join Room Card */}
              <div className="flex flex-col justify-between rounded-lg border border-sky-500/30 bg-zinc-900/75 p-3.5">
                <div>
                  <div className="flex items-center gap-2 font-display text-lg font-extrabold text-sky-300">
                    <Signpost className="h-5 w-5" />
                    <span>{t(lang, 'JOIN ROOM', 'انضمام لغرفة')}</span>
                  </div>
                  <input
                    type="text"
                    maxLength={6}
                    value={joinCode}
                    onChange={(e) => setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
                    placeholder={lang === 'ar' ? 'أدخل الكود (مثال: K7P4M)' : 'CODE (e.g. K7P4M)'}
                    className="mt-2 h-10 w-full rounded-md border border-zinc-700 bg-black/50 px-3 text-center font-mono-num text-lg font-extrabold tracking-[0.25em] text-sky-300 uppercase outline-none focus:border-sky-400"
                    dir="ltr"
                  />
                </div>
                <button
                  disabled={busy || joinCode.trim().length < 4}
                  onClick={() => onJoinRoom(joinCode.trim(), cleanName())}
                  className="comic-btn mt-3 h-11 w-full rounded-md bg-sky-500 font-display text-lg font-extrabold text-zinc-950 hover:bg-sky-400 disabled:opacity-45"
                >
                  {busy
                    ? t(lang, 'JOINING...', 'جاري الدخول...')
                    : t(lang, 'JOIN ROOM', 'دخول الغرفة')}
                </button>
              </div>

              <div className="sm:col-span-2 rounded-lg border border-zinc-800 bg-black/35 px-3 py-2 text-center text-[11px] text-zinc-400">
                {t(
                  lang,
                  'Online Co-op features tougher waves (+45% zombie HP, +60% boss HP, +35% horde size). Both players must press Ready to start.',
                  'الأونلاين أصعب (+45% دم الزومبي، +60% دم الزعماء، +35% حجم الموجات). لازم اللاعبان يدوسون استعداد لبدء اللعب.'
                )}
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              {/* Top Room Code Banner */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5">
                <div>
                  <div className="text-[10px] font-bold tracking-wider text-amber-300/80 uppercase">
                    {t(lang, 'ROOM CODE', 'كود الغرفة')}
                  </div>
                  <div
                    className="font-mono-num text-2xl sm:text-3xl font-extrabold tracking-[0.24em] text-amber-300"
                    dir="ltr"
                  >
                    {room.code}
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    onClick={handleCopyCode}
                    className="comic-btn flex h-9 items-center gap-1.5 rounded bg-zinc-900 px-3 text-xs font-bold text-white hover:bg-zinc-800"
                  >
                    <Copy className="h-3.5 w-3.5 text-amber-400" />
                    <span>
                      {copied
                        ? t(lang, 'COPIED!', 'تم النسخ!')
                        : t(lang, 'COPY CODE', 'نسخ الكود')}
                    </span>
                  </button>
                  <button
                    onClick={onLeaveRoom}
                    className="comic-btn flex h-9 items-center gap-1 rounded bg-red-950/70 px-3 text-xs font-bold text-red-300 hover:bg-red-900/80"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    <span>{t(lang, 'LEAVE', 'مغادرة')}</span>
                  </button>
                </div>
              </div>

              {/* Players List */}
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {['host', 'guest'].map((slot) => {
                  const member = room.players.find((p) => p.role === slot);
                  const isMe = member?.id === playerId;
                  return (
                    <div
                      key={slot}
                      className={`flex items-center justify-between rounded-lg border px-3 py-2.5 ${
                        member
                          ? member.ready
                            ? 'border-emerald-500/50 bg-emerald-500/10'
                            : 'border-zinc-700 bg-zinc-900/80'
                          : 'border-dashed border-zinc-700 bg-black/25'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full font-display text-sm font-extrabold ${
                            slot === 'host'
                              ? 'bg-amber-500/20 text-amber-300 border border-amber-400/50'
                              : 'bg-sky-500/20 text-sky-300 border border-sky-400/50'
                          }`}
                        >
                          {slot === 'host' ? <Crown className="h-4 w-4" /> : 'P2'}
                        </div>
                        <div className="min-w-0">
                          <div className="truncate text-sm font-extrabold text-white">
                            {member
                              ? `${member.name}${isMe ? (lang === 'ar' ? ' (أنت)' : ' (You)') : ''}`
                              : t(lang, 'Waiting for friend...', 'بانتظار دخول صديق...')}
                          </div>
                          <div className="text-[10px] font-bold text-zinc-400 uppercase">
                            {slot === 'host'
                              ? t(lang, 'HOST · P1', 'المضيف · P1')
                              : t(lang, 'GUEST · P2', 'الضيف · P2')}
                          </div>
                        </div>
                      </div>

                      {member ? (
                        <span
                          className={`inline-flex shrink-0 items-center gap-1 rounded px-2 py-1 text-[10px] font-extrabold ${
                            member.ready
                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40'
                              : 'bg-zinc-800 text-zinc-400 border border-zinc-700'
                          }`}
                        >
                          {member.ready ? (
                            <>
                              <CheckCircle2 className="h-3 w-3" />
                              {t(lang, 'READY', 'مستعد')}
                            </>
                          ) : (
                            <>
                              <Clock className="h-3 w-3" />
                              {t(lang, 'WAIT', 'انتظار')}
                            </>
                          )}
                        </span>
                      ) : null}
                    </div>
                  );
                })}
              </div>

              {/* Stage Selector (Host controls, Guest views) */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-800 bg-black/35 px-3 py-2">
                <div className="min-w-0">
                  <div className="text-[10px] font-bold text-zinc-400 uppercase">
                    {t(lang, 'Selected Stage', 'المرحلة المختارة')}
                  </div>
                  <div className="truncate font-display text-base font-extrabold text-white">
                    {room.stage} · {stageCfg ? t(lang, stageCfg.name, stageCfg.nameAr) : ''}
                  </div>
                </div>

                {isHost ? (
                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={() => onSelectStage(Math.max(1, room.stage - 1))}
                      disabled={room.stage <= 1}
                      className="comic-btn h-8 w-8 rounded bg-zinc-800 font-mono-num text-base font-extrabold text-white disabled:opacity-35"
                    >
                      -
                    </button>
                    <select
                      value={room.stage}
                      onChange={(e) => onSelectStage(Number(e.target.value))}
                      className="h-8 rounded border border-zinc-700 bg-zinc-900 px-2 font-mono-num text-xs font-bold text-amber-300 outline-none"
                    >
                      {Array.from({ length: maxSelectableStage }, (_, i) => i + 1).map((s) => (
                        <option key={s} value={s}>
                          {t(lang, `Stage ${s}`, `مرحلة ${s}`)}
                        </option>
                      ))}
                    </select>
                    <button
                      onClick={() => onSelectStage(Math.min(maxSelectableStage, room.stage + 1))}
                      disabled={room.stage >= maxSelectableStage}
                      className="comic-btn h-8 w-8 rounded bg-zinc-800 font-mono-num text-base font-extrabold text-white disabled:opacity-35"
                    >
                      +
                    </button>
                  </div>
                ) : (
                  <span className="text-[11px] font-semibold text-zinc-400">
                    {t(lang, 'Host chooses stage', 'المضيف يختار المرحلة')}
                  </span>
                )}
              </div>

              {/* Ready Button (Both players MUST press Ready!) */}
              <button
                onClick={() => onToggleReady(!me?.ready)}
                disabled={!me}
                className={`comic-btn flex h-12 w-full items-center justify-center gap-2 rounded-lg font-display text-xl font-extrabold tracking-wider transition ${
                  me?.ready
                    ? 'bg-emerald-600 text-white hover:bg-emerald-500'
                    : 'bg-amber-500 text-zinc-950 hover:bg-amber-400'
                }`}
              >
                <CheckCircle2 className="h-5 w-5" />
                <span>
                  {me?.ready
                    ? t(lang, 'READY! (TAP TO CANCEL)', 'أنت مستعد ✓ (اضغط للإلغاء)')
                    : t(lang, 'PRESS READY', 'استعداد')}
                </span>
              </button>

              <div className="text-center text-[11px] font-semibold text-zinc-400">
                {!room.bothPresent
                  ? t(
                      lang,
                      'Share the room code with your friend — game starts automatically when both press Ready.',
                      'شارك الكود مع صديقك — يبدأ اللعب تلقائياً عندما يدوس اللاعبان استعداد.'
                    )
                  : t(
                      lang,
                      'Both players must press Ready to deploy together!',
                      'لازم اثنينكم تدوسون استعداد حتى يبدأ القتال!'
                    )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
