import { ADMOB_CONFIG, AdMobConfig, isAdMobConfigured, resolveRewardedAdUnitId } from './adConfig';

export type AdType = 'rewarded' | 'interstitial';

export interface ActiveAdState {
  active: boolean;
  type: AdType;
  secondsLeft: number;
  totalSeconds: number;
  placement?: string;
}

interface NativeCapacitorAdMob {
  prepareRewardVideoAd?: (opts?: Record<string, unknown>) => Promise<unknown>;
  showRewardVideoAd?: () => Promise<{ type?: string; amount?: number } | unknown>;
  prepareInterstitial?: (opts?: Record<string, unknown>) => Promise<unknown>;
  showInterstitial?: () => Promise<unknown>;
}

interface AndroidAdBridge {
  showRewardedAd?: (placement?: string, adUnitId?: string) => void;
  showInterstitialAd?: (adUnitId?: string) => void;
}

export interface AdManagerAPI {
  showRewardedAd: (onRewardEarned: () => void, onClosed?: () => void, placement?: string) => void;
  showInterstitialAd: (onClosed?: () => void) => void;
  isShowingAd: () => boolean;
  getConfig: () => AdMobConfig;
  isConfigured: () => boolean;
}

declare global {
  interface Window {
    AdManager?: AdManagerAPI;
    Capacitor?: {
      Plugins?: {
        AdMob?: NativeCapacitorAdMob;
      };
    };
    AndroidAdBridge?: AndroidAdBridge;
    __onNativeAdReward?: () => void;
    __onNativeAdClosed?: () => void;
  }
}

type AdStateListener = (state: ActiveAdState) => void;

const MOCK_AD_SECONDS = 5;

class AdController implements AdManagerAPI {
  private showing = false;
  private timerId: number | null = null;
  private state: ActiveAdState = {
    active: false,
    type: 'rewarded',
    secondsLeft: 0,
    totalSeconds: MOCK_AD_SECONDS,
  };
  private listeners = new Set<AdStateListener>();
  private pauseHandler: ((paused: boolean) => void) | null = null;
  private rewardCb: (() => void) | null = null;
  private closeCb: (() => void) | null = null;

  public isShowingAd(): boolean {
    return this.showing;
  }

  public getConfig(): AdMobConfig {
    return ADMOB_CONFIG;
  }

  public isConfigured(): boolean {
    return isAdMobConfigured();
  }

  public getState(): ActiveAdState {
    return this.state;
  }

  public subscribe(listener: AdStateListener): () => void {
    this.listeners.add(listener);
    listener(this.state);
    return () => this.listeners.delete(listener);
  }

  public setPauseHandler(handler: (paused: boolean) => void) {
    this.pauseHandler = handler;
  }

  private emit() {
    for (const l of this.listeners) l(this.state);
  }

  private finish(grantReward: boolean) {
    if (this.timerId !== null) {
      window.clearInterval(this.timerId);
      this.timerId = null;
    }
    const reward = this.rewardCb;
    const close = this.closeCb;
    this.rewardCb = null;
    this.closeCb = null;
    this.showing = false;
    this.state = {
      active: false,
      type: this.state.type,
      secondsLeft: 0,
      totalSeconds: MOCK_AD_SECONDS,
    };
    this.emit();
    this.pauseHandler?.(false);

    if (grantReward && reward) reward();
    if (close) close();
  }

  private startMockOverlay(type: AdType, placement?: string) {
    this.state = {
      active: true,
      type,
      secondsLeft: MOCK_AD_SECONDS,
      totalSeconds: MOCK_AD_SECONDS,
      placement,
    };
    this.emit();

    this.timerId = window.setInterval(() => {
      const next = this.state.secondsLeft - 1;
      if (next <= 0) {
        this.finish(type === 'rewarded');
      } else {
        this.state = { ...this.state, secondsLeft: next };
        this.emit();
      }
    }, 1000);
  }

  public closeEarly() {
    if (!this.showing) return;
    // Interstitials can be closed once countdown hits 0 or via skip; rewarded cancels without reward if closed early
    const grant = this.state.type === 'rewarded' && this.state.secondsLeft <= 0;
    this.finish(grant);
  }

  public showRewardedAd(onRewardEarned: () => void, onClosed?: () => void, placement?: string): void {
    if (this.showing) return;
    this.showing = true;
    this.rewardCb = onRewardEarned;
    this.closeCb = onClosed || null;
    this.pauseHandler?.(true);

    // 1. Capacitor AdMob plugin bridge
    const rewardedUnitId = resolveRewardedAdUnitId(placement);
    const capAdMob = window.Capacitor?.Plugins?.AdMob;
    if (capAdMob && typeof capAdMob.showRewardVideoAd === 'function') {
      const run = async () => {
        try {
          if (typeof capAdMob.prepareRewardVideoAd === 'function') {
            const opts: Record<string, unknown> = { isTesting: ADMOB_CONFIG.isTesting };
            if (rewardedUnitId) opts.adId = rewardedUnitId;
            await capAdMob.prepareRewardVideoAd(opts);
          }
          await capAdMob.showRewardVideoAd!();
          this.finish(true);
        } catch {
          this.finish(false);
        }
      };
      void run();
      return;
    }

    // 2. Custom Android WebView JavaScript Interface bridge
    if (window.AndroidAdBridge && typeof window.AndroidAdBridge.showRewardedAd === 'function') {
      let earned = false;
      window.__onNativeAdReward = () => {
        earned = true;
      };
      window.__onNativeAdClosed = () => {
        window.__onNativeAdReward = undefined;
        window.__onNativeAdClosed = undefined;
        this.finish(earned);
      };
      try {
        window.AndroidAdBridge.showRewardedAd(placement || 'rewarded', rewardedUnitId);
      } catch {
        window.__onNativeAdReward = undefined;
        window.__onNativeAdClosed = undefined;
        this.startMockOverlay('rewarded', placement);
      }
      return;
    }

    // 3. Browser simulation / Test Ad Overlay
    this.startMockOverlay('rewarded', placement);
  }

  public showInterstitialAd(onClosed?: () => void): void {
    if (this.showing) return;
    this.showing = true;
    this.rewardCb = null;
    this.closeCb = onClosed || null;
    this.pauseHandler?.(true);

    // 1. Capacitor AdMob plugin bridge
    const interstitialUnitId = ADMOB_CONFIG.adUnits.interstitial;
    const capAdMob = window.Capacitor?.Plugins?.AdMob;
    if (capAdMob && typeof capAdMob.showInterstitial === 'function') {
      const run = async () => {
        try {
          if (typeof capAdMob.prepareInterstitial === 'function') {
            const opts: Record<string, unknown> = { isTesting: ADMOB_CONFIG.isTesting };
            if (interstitialUnitId) opts.adId = interstitialUnitId;
            await capAdMob.prepareInterstitial(opts);
          }
          await capAdMob.showInterstitial!();
        } finally {
          this.finish(false);
        }
      };
      void run();
      return;
    }

    // 2. Custom Android WebView JavaScript Interface bridge
    if (window.AndroidAdBridge && typeof window.AndroidAdBridge.showInterstitialAd === 'function') {
      window.__onNativeAdClosed = () => {
        window.__onNativeAdClosed = undefined;
        this.finish(false);
      };
      try {
        window.AndroidAdBridge.showInterstitialAd(interstitialUnitId);
      } catch {
        window.__onNativeAdClosed = undefined;
        this.startMockOverlay('interstitial', 'stage_clear');
      }
      return;
    }

    // 3. Browser simulation / Test Ad Overlay
    this.startMockOverlay('interstitial', 'stage_clear');
  }
}

export const adController = new AdController();

// Expose global window.AdManager bridge for native wrappers & QA testing
if (typeof window !== 'undefined') {
  window.AdManager = adController;
}
