/**
 * Google AdMob Configuration (com.deadline.laststand)
 *
 * Replace these values via environment variables (recommended on Vercel) or
 * directly before building the production Android wrapper (AAB):
 *
 * - VITE_ADMOB_APP_ID               -> Android AdMob App ID (format: ca-app-pub-XXXXXXXXXXXXXXXX~YYYYYYYYYY)
 * - VITE_ADMOB_REWARDED_CASH_ID     -> Rewarded Ad Unit ID for Shop (+500 Cash)
 * - VITE_ADMOB_REWARDED_REVIVE_ID   -> Rewarded Ad Unit ID for Game Over Revive
 * - VITE_ADMOB_INTERSTITIAL_ID      -> Interstitial Ad Unit ID (Stages 5/10/15/20/25/30 & new weapon unlock)
 * - VITE_ADMOB_TESTING              -> Set to "true" only during internal testing; omit or "false" for release
 *
 * NOTE: No Google test IDs are hardcoded here. Leave empty until you insert your
 * real AdMob IDs from https://admob.google.com/
 */
export interface AdMobConfig {
  appId: string;
  adUnits: {
    rewardedCash: string;
    rewardedRevive: string;
    interstitial: string;
  };
  isTesting: boolean;
}

export const ADMOB_CONFIG: AdMobConfig = {
  appId: import.meta.env.VITE_ADMOB_APP_ID?.trim() || '',
  adUnits: {
    rewardedCash: import.meta.env.VITE_ADMOB_REWARDED_CASH_ID?.trim() || '',
    rewardedRevive: import.meta.env.VITE_ADMOB_REWARDED_REVIVE_ID?.trim() || '',
    interstitial: import.meta.env.VITE_ADMOB_INTERSTITIAL_ID?.trim() || '',
  },
  isTesting: import.meta.env.VITE_ADMOB_TESTING === 'true',
};

export function resolveRewardedAdUnitId(placement?: string): string {
  if (placement === 'game_over_revive') {
    return ADMOB_CONFIG.adUnits.rewardedRevive;
  }
  return ADMOB_CONFIG.adUnits.rewardedCash;
}

export function isAdMobConfigured(): boolean {
  return Boolean(
    ADMOB_CONFIG.appId &&
      ADMOB_CONFIG.adUnits.rewardedCash &&
      ADMOB_CONFIG.adUnits.rewardedRevive &&
      ADMOB_CONFIG.adUnits.interstitial
  );
}
