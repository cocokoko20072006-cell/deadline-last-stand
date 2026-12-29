import { useEffect, useState } from 'react';
import { Download, X } from 'lucide-react';
import { t } from '../game/data';
import type { Lang } from '../game/types';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

interface PWAInstallButtonProps {
  lang: Lang;
}

export function PWAInstallButton({ lang }: PWAInstallButtonProps) {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  useEffect(() => {
    const standalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    setIsInstalled(standalone);

    const ua = window.navigator.userAgent.toLowerCase();
    setIsIOS(/iphone|ipad|ipod/.test(ua));

    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const handleInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    window.addEventListener('appinstalled', handleInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
      window.removeEventListener('appinstalled', handleInstalled);
    };
  }, []);

  if (isInstalled) return null;

  const handleInstall = async () => {
    if (!deferredPrompt) return;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setIsInstalled(true);
      setDeferredPrompt(null);
    }
  };

  if (deferredPrompt) {
    return (
      <button
        onClick={handleInstall}
        className="comic-btn flex h-10 items-center gap-1.5 rounded bg-emerald-600/95 px-3 text-xs font-bold text-white hover:bg-emerald-500 whitespace-nowrap"
      >
        <Download className="h-4 w-4" />
        <span>{t(lang, 'Install', 'تثبيت')}</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          onClick={() => setShowIOSGuide(true)}
          className="comic-btn flex h-10 items-center gap-1.5 rounded bg-zinc-900/90 px-3 text-xs font-bold text-emerald-300 hover:bg-zinc-800 whitespace-nowrap"
        >
          <Download className="h-4 w-4" />
          <span>{t(lang, 'Install', 'تثبيت')}</span>
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
            <div
              className="comic-panel relative w-full max-w-xs rounded-lg p-5 text-center"
              dir={lang === 'ar' ? 'rtl' : 'ltr'}
            >
              <button
                onClick={() => setShowIOSGuide(false)}
                className="absolute right-3 top-3 text-zinc-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
              <h3 className="font-display text-xl font-extrabold text-amber-400">
                {t(lang, 'Install on iPhone', 'تثبيت على آيفون')}
              </h3>
              <p className="mt-2 text-xs text-zinc-300 leading-relaxed">
                {t(
                  lang,
                  'Tap the Share button in Safari, then choose "Add to Home Screen".',
                  'اضغط زر المشاركة في متصفح Safari، ثم اختر "إضافة إلى الشاشة الرئيسية".'
                )}
              </p>
              <button
                onClick={() => setShowIOSGuide(false)}
                className="comic-btn mt-4 w-full rounded bg-amber-500 py-2 font-display text-sm font-extrabold text-zinc-950"
              >
                {t(lang, 'Got it', 'حسناً')}
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
}
