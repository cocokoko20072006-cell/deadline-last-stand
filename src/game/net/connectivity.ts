import { getEffectiveCloudConfig, NETWORK_CONFIG } from './networkConfig';

let builtinServerDetected: boolean | null = null;

/**
 * True only when the current host actually serves the built-in `/api/health` JSON backend
 * (e.g. local dev server). On static hosts like Vercel this is safely `false`.
 */
export function isBuiltinServerAvailable(): boolean {
  return builtinServerDetected === true;
}

async function pingJsonEndpoint(url: string, timeoutMs: number): Promise<boolean> {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const sep = url.includes('?') ? '&' : '?';
    const res = await fetch(`${url}${sep}t=${Date.now()}`, {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
      headers: { 'Cache-Control': 'no-cache' },
    });
    if (!res.ok) return false;
    const contentType = res.headers.get('content-type') || '';
    if (url.startsWith('/api/') && !contentType.includes('application/json')) {
      return false;
    }
    return true;
  } catch {
    return false;
  } finally {
    window.clearTimeout(timeoutId);
  }
}

async function pingNoCorsEndpoint(url: string, timeoutMs: number): Promise<boolean> {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const sep = url.includes('?') ? '&' : '?';
    // `no-cors` fetch succeeds (opaque response) when DNS + network reach the host,
    // and rejects with a network error when offline/disconnected.
    const res = await fetch(`${url}${sep}t=${Date.now()}`, {
      method: 'GET',
      mode: 'no-cors',
      cache: 'no-store',
      signal: controller.signal,
    });
    return res.type === 'opaque' || res.ok;
  } catch {
    return false;
  } finally {
    window.clearTimeout(timeoutId);
  }
}

/**
 * Probes same-origin `/api/health` once (or briefly) to detect whether a built-in
 * Node/Express server is running on this host. Never blocks static deployments.
 */
export async function probeBuiltinServer(): Promise<boolean> {
  const ok = await pingJsonEndpoint('/api/health', 2000);
  builtinServerDetected = ok;
  return ok;
}

/**
 * Reliable internet connectivity check with NO dependency on Render or VITE_ONLINE_PING_URL:
 * 1) Checks `navigator.onLine === false` immediately.
 * 2) If `VITE_ONLINE_PING_URL` is provided, checks it first.
 * 3) Checks same-origin `/api/health` (if present, also marks built-in `/ws` available).
 * 4) Automatically falls back to fast, reliable public endpoints (Google 204 / Cloudflare)
 *    plus configured Supabase/Firebase origin if available.
 */
export async function checkOnlineStatus(): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return false;
  }

  const timeoutMs = NETWORK_CONFIG.pingTimeoutMs;

  // 1) Custom ping URL (optional)
  if (NETWORK_CONFIG.pingUrl) {
    const customOk = await pingJsonEndpoint(NETWORK_CONFIG.pingUrl, timeoutMs);
    if (customOk) return true;
    // Try no-cors if server exists without CORS headers
    const customNoCorsOk = await pingNoCorsEndpoint(NETWORK_CONFIG.pingUrl, timeoutMs);
    if (customNoCorsOk) return true;
  }

  // 2) Same-origin built-in backend check (skipped quickly after known absent on static hosts)
  if (builtinServerDetected !== false) {
    const localOk = await pingJsonEndpoint('/api/health', builtinServerDetected === null ? 1800 : timeoutMs);
    builtinServerDetected = localOk;
    if (localOk) return true;
  }

  // 3) Zero-config reliable public fallback endpoints (works on Vercel / PWA / Android WebView)
  const fallbacks = [...NETWORK_CONFIG.fallbackPingUrls];
  const cloud = getEffectiveCloudConfig();
  if (cloud.supabaseUrl) {
    fallbacks.unshift(`${cloud.supabaseUrl.replace(/\/+$/, '')}/auth/v1/health`);
  } else if (cloud.firebaseDatabaseUrl) {
    fallbacks.unshift(`${cloud.firebaseDatabaseUrl}/.json?shallow=true`);
  }

  // Race fallbacks in parallel so the first healthy endpoint resolves quickly
  const checks = fallbacks.map((url) =>
    pingNoCorsEndpoint(url, timeoutMs).then((ok) => {
      if (!ok) throw new Error('ping_failed');
      return true;
    })
  );

  try {
    await Promise.any(checks);
    return true;
  } catch {
    return false;
  }
}
