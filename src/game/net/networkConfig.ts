/**
 * ============================================================================
 * NETWORK & CLOUD CO-OP CONFIGURATION · إعدادات الشبكة واللعب التعاوني السحابي
 * ============================================================================
 *
 * NO RENDER OR EXTERNAL WEBSOCKET SERVER REQUIRED!
 * لا حاجة إلى Render أو سيرفر WebSocket خارجي (VITE_COOP_WS_URL اختياري تماماً).
 *
 * WHERE TO PUT YOUR KEYS (اختر واحدة من الطرق التالية):
 *
 * 1) OPTION A — SUPABASE REALTIME (Recommended · الخيار الموصى به):
 *    - أنشئ مشروعاً مجانياً في https://supabase.com
 *    - لا تحتاج إنشاء أي جداول SQL (اللعبة تستخدم Realtime Presence + Broadcast مباشرة)
 *    - ضع المفاتيح في `.env` أو متغيرات بيئة Vercel:
 *        VITE_SUPABASE_URL=https://YOUR_PROJECT_ID.supabase.co
 *        VITE_SUPABASE_ANON_KEY=YOUR_SUPABASE_ANON_KEY
 *    - أو أدخلها مباشرة من زر "إعدادات السحابة" داخل نافذة Co-op في اللعبة.
 *
 * 2) OPTION B — FIREBASE REALTIME DATABASE (Alternative · خيار بديل):
 *    - فعّل Realtime Database في https://console.firebase.google.com
 *    - ضع الرابط في `.env` أو متغيرات بيئة Vercel:
 *        VITE_FIREBASE_DATABASE_URL=https://YOUR_PROJECT-default-rtdb.firebaseio.com
 *    - مثال لقواعد الأمان (Realtime Database Rules):
 *        {
 *          "rules": {
 *            "coop_rooms": {
 *              "$code": {
 *                ".read": true,
 *                ".write": true
 *              }
 *            }
 *          }
 *        }
 *    - أو أدخل الرابط مباشرة من زر "إعدادات السحابة" داخل نافذة Co-op في اللعبة.
 *
 * 3) OPTION C — BUILT-IN LOCAL / CUSTOM WS (Optional · اختياري تلقائي):
 *    - عند تشغيل التطبيق محلياً مع `server.ts` يتم اكتشاف `/ws` تلقائياً.
 *    - وإذا أردت مستقبلاً ربط سيرفر WebSocket مخصص، ضع `VITE_COOP_WS_URL` (غير إجباري إطلاقاً).
 *
 * 4) ONLINE CONNECTIVITY CHECK (فحص الاتصال بالإنترنت):
 *    - إذا كان `VITE_ONLINE_PING_URL` فارغاً، تستخدم اللعبة فحص المتصفح الفعلي
 *      مع نقاط فحص احتياطية سريعة وموثوقة تلقائياً (Cloudflare / Google 204).
 */

export type CoopProviderKind = 'supabase' | 'firebase' | 'ws' | 'none';

export interface CloudCoopConfig {
  supabaseUrl: string;
  supabaseAnonKey: string;
  firebaseDatabaseUrl: string;
}

const RUNTIME_CLOUD_KEY = 'deadline_coop_cloud_config_v1';

export const NETWORK_CONFIG = {
  /** Optional custom connectivity ping URL (leave empty for automatic multi-endpoint check) */
  pingUrl: import.meta.env.VITE_ONLINE_PING_URL?.trim() || '',

  /** Reliable zero-config fallback ping endpoints used automatically when pingUrl is empty */
  fallbackPingUrls: [
    'https://www.gstatic.com/generate_204',
    'https://1.1.1.1/cdn-cgi/trace',
    'https://www.cloudflare.com/cdn-cgi/trace',
  ],

  /** Ping timeout in milliseconds before treating connection as offline */
  pingTimeoutMs: 4200,

  /** Background connectivity check interval while playing or in menus */
  pollIntervalMs: 8000,

  /** Strictly optional custom WebSocket URL (NOT required) */
  wsUrlOverride: import.meta.env.VITE_COOP_WS_URL?.trim() || '',

  /** How often the client sends local player state snapshots (Hz) */
  playerSyncHz: 18,

  /** How often the Host sends authoritative zombie/wave snapshots (Hz) */
  worldSyncHz: 13,

  /** Maximum reconnect attempts for an active Co-op connection */
  maxReconnectAttempts: 4,
};

export function getEnvCloudConfig(): CloudCoopConfig {
  return {
    supabaseUrl: import.meta.env.VITE_SUPABASE_URL?.trim() || '',
    supabaseAnonKey: import.meta.env.VITE_SUPABASE_ANON_KEY?.trim() || '',
    firebaseDatabaseUrl: normalizeFirebaseUrl(import.meta.env.VITE_FIREBASE_DATABASE_URL?.trim() || ''),
  };
}

export function getRuntimeCloudConfig(): CloudCoopConfig {
  if (typeof window === 'undefined') {
    return { supabaseUrl: '', supabaseAnonKey: '', firebaseDatabaseUrl: '' };
  }
  try {
    const raw = localStorage.getItem(RUNTIME_CLOUD_KEY);
    if (!raw) return { supabaseUrl: '', supabaseAnonKey: '', firebaseDatabaseUrl: '' };
    const parsed = JSON.parse(raw) as Partial<CloudCoopConfig>;
    return {
      supabaseUrl: typeof parsed.supabaseUrl === 'string' ? parsed.supabaseUrl.trim() : '',
      supabaseAnonKey: typeof parsed.supabaseAnonKey === 'string' ? parsed.supabaseAnonKey.trim() : '',
      firebaseDatabaseUrl:
        typeof parsed.firebaseDatabaseUrl === 'string'
          ? normalizeFirebaseUrl(parsed.firebaseDatabaseUrl.trim())
          : '',
    };
  } catch {
    return { supabaseUrl: '', supabaseAnonKey: '', firebaseDatabaseUrl: '' };
  }
}

export function saveRuntimeCloudConfig(next: Partial<CloudCoopConfig>): CloudCoopConfig {
  const current = getRuntimeCloudConfig();
  const merged: CloudCoopConfig = {
    supabaseUrl: (next.supabaseUrl ?? current.supabaseUrl).trim(),
    supabaseAnonKey: (next.supabaseAnonKey ?? current.supabaseAnonKey).trim(),
    firebaseDatabaseUrl: normalizeFirebaseUrl((next.firebaseDatabaseUrl ?? current.firebaseDatabaseUrl).trim()),
  };
  try {
    if (!merged.supabaseUrl && !merged.supabaseAnonKey && !merged.firebaseDatabaseUrl) {
      localStorage.removeItem(RUNTIME_CLOUD_KEY);
    } else {
      localStorage.setItem(RUNTIME_CLOUD_KEY, JSON.stringify(merged));
    }
  } catch {
    // ignore storage errors
  }
  return merged;
}

export function clearRuntimeCloudConfig() {
  try {
    localStorage.removeItem(RUNTIME_CLOUD_KEY);
  } catch {
    // ignore storage errors
  }
}

export function normalizeFirebaseUrl(url: string): string {
  const trimmed = url.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (!/^https?:\/\//i.test(trimmed)) return '';
  return trimmed;
}

/**
 * Resolves effective cloud keys:
 * Environment variables (.env / Vercel) are used first; if empty, optional keys
 * entered by the user inside the Co-op settings drawer fill in automatically.
 */
export function getEffectiveCloudConfig(): CloudCoopConfig {
  const env = getEnvCloudConfig();
  const runtime = getRuntimeCloudConfig();
  return {
    supabaseUrl: env.supabaseUrl || runtime.supabaseUrl,
    supabaseAnonKey: env.supabaseAnonKey || runtime.supabaseAnonKey,
    firebaseDatabaseUrl: env.firebaseDatabaseUrl || runtime.firebaseDatabaseUrl,
  };
}

export function hasSupabaseConfig(): boolean {
  const cfg = getEffectiveCloudConfig();
  return Boolean(cfg.supabaseUrl && cfg.supabaseAnonKey);
}

export function hasFirebaseConfig(): boolean {
  const cfg = getEffectiveCloudConfig();
  return Boolean(cfg.firebaseDatabaseUrl);
}

export function resolveCoopWsUrl(): string {
  if (NETWORK_CONFIG.wsUrlOverride) {
    return NETWORK_CONFIG.wsUrlOverride;
  }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws`;
}

export function resolvePreferredProvider(builtinServerAvailable: boolean): CoopProviderKind {
  if (hasSupabaseConfig()) return 'supabase';
  if (hasFirebaseConfig()) return 'firebase';
  if (NETWORK_CONFIG.wsUrlOverride || builtinServerAvailable) return 'ws';
  return 'none';
}
