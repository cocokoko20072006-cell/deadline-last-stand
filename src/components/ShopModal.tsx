import { useState } from 'react';
import { Bomb, Bot, Coins, Cpu, Crosshair, HeartPulse, Shield, Video, X } from 'lucide-react';
import {
  getDroneCost,
  getDroneStats,
  getPlayerMaxGrenades,
  getUpgradeCost,
  getWeaponStats,
  GRENADE_REFILL_COST,
  MAX_DRONE_LEVEL,
  MAX_MEDKITS,
  MAX_TURRETS,
  MEDKIT_COST,
  t,
  TURRET_COST,
  UI_TEXT,
  UPGRADES,
  WEAPON_ORDER,
  WEAPONS,
} from '../game/data';
import type { Lang, SaveData, UpgradeId, WeaponId } from '../game/types';
import { WeaponIcon } from './WeaponIcon';

interface ShopModalProps {
  save: SaveData;
  lang: Lang;
  onClose: () => void;
  onBuyOrEquip: (id: WeaponId) => void;
  onUpgradeWeapon: (id: WeaponId) => void;
  onBuyUpgrade: (id: UpgradeId) => void;
  onBuyGrenade: () => void;
  onBuyMedkit: () => void;
  onBuyOrUpgradeDrone: () => void;
  onBuyTurret: () => void;
  onWatchCashAd: () => void;
  adCooldownLeft: number;
  adUsesLeft: number;
  adMaxUses: number;
  ctaLabel?: string;
  onCta?: () => void;
}

export function ShopModal({
  save,
  lang,
  onClose,
  onBuyOrEquip,
  onUpgradeWeapon,
  onBuyUpgrade,
  onBuyGrenade,
  onBuyMedkit,
  onBuyOrUpgradeDrone,
  onBuyTurret,
  onWatchCashAd,
  adCooldownLeft,
  adUsesLeft,
  adMaxUses,
  ctaLabel,
  onCta,
}: ShopModalProps) {
  const [tab, setTab] = useState<'weapons' | 'upgrades'>('weapons');
  const maxG = getPlayerMaxGrenades(save.upgrades);
  const droneLv = save.droneLevel || 0;
  const droneCost = getDroneCost(droneLv);
  const droneStats = getDroneStats(Math.max(1, droneLv));
  const adAvailable = adUsesLeft > 0 && adCooldownLeft <= 0;

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/78 backdrop-blur-sm safe-screen-pad"
      dir={lang === 'ar' ? 'rtl' : 'ltr'}
    >
      <div className="comic-panel flex max-h-[92dvh] w-full max-w-4xl flex-col overflow-hidden rounded-lg">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/12 bg-black/40 px-4 py-2.5">
          <div className="flex items-center gap-3">
            <h2 className="font-display text-2xl font-extrabold tracking-wide text-amber-400">
              {t(lang, UI_TEXT.shop.en, UI_TEXT.shop.ar)}
            </h2>
            <div className="flex items-center gap-1 rounded bg-white/8 p-0.5">
              <button
                onClick={() => setTab('weapons')}
                className={`px-3 py-1 text-xs font-bold tracking-wide rounded transition-colors whitespace-nowrap ${
                  tab === 'weapons'
                    ? 'bg-amber-500 text-zinc-950'
                    : 'text-zinc-300 hover:text-white'
                }`}
              >
                {t(lang, UI_TEXT.weapons.en, UI_TEXT.weapons.ar)}
              </button>
              <button
                onClick={() => setTab('upgrades')}
                className={`px-3 py-1 text-xs font-bold tracking-wide rounded transition-colors whitespace-nowrap ${
                  tab === 'upgrades'
                    ? 'bg-amber-500 text-zinc-950'
                    : 'text-zinc-300 hover:text-white'
                }`}
              >
                {t(lang, UI_TEXT.upgrades.en, UI_TEXT.upgrades.ar)}
              </button>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1.5 font-mono-num text-lg font-bold text-amber-300">
              <Coins className="h-4 w-4 text-amber-400" />
              <span>${save.cash.toLocaleString()}</span>
            </div>
            <button
              onClick={onClose}
              className="flex h-9 w-9 items-center justify-center rounded bg-white/10 text-white hover:bg-white/20"
              aria-label="Close"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="scroll-panel flex-1 overflow-y-auto p-3">
          {tab === 'weapons' ? (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {WEAPON_ORDER.map((wid) => {
                const w = WEAPONS[wid];
                const owned = save.ownedWeapons.includes(wid);
                const equipped = save.equippedWeapon === wid;
                const lv = save.weaponLevels[wid] || 1;
                const stats = getWeaponStats(wid, lv);
                const maxed = lv >= w.maxLevel;
                const canBuy = save.cash >= w.price;
                const canUpgrade = save.cash >= stats.upgradeCost;

                return (
                  <div
                    key={wid}
                    className={`flex flex-col justify-between rounded-md border-2 p-3 transition-colors ${
                      equipped
                        ? 'border-amber-400 bg-amber-500/10'
                        : owned
                          ? 'border-white/18 bg-zinc-900/80'
                          : 'border-white/10 bg-zinc-950/75'
                    }`}
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="font-display text-lg font-bold leading-tight text-white">
                            {t(lang, w.name, w.nameAr)}
                          </div>
                          <div className="text-[11px] text-zinc-400">
                            {t(lang, w.role, w.roleAr)}
                          </div>
                        </div>
                        <span className="font-mono-num text-xs font-bold text-amber-400">
                          Lv.{lv}/{w.maxLevel}
                        </span>
                      </div>

                      <div className="my-2.5 flex h-12 items-center justify-center rounded bg-black/45 px-2">
                        <WeaponIcon id={wid} className="h-9 w-24" />
                      </div>

                      <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] text-zinc-300 font-mono-num">
                        <div className="flex justify-between">
                          <span className="text-zinc-500">DMG</span>
                          <span>{stats.damage}{w.pellets > 1 ? `×${w.pellets}` : ''}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-zinc-500">ROF</span>
                          <span>{stats.fireRate}/s</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-zinc-500">MAG</span>
                          <span>{stats.magSize}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-zinc-500">RLD</span>
                          <span>{stats.reloadTime}s</span>
                        </div>
                      </div>
                    </div>

                    <div className="mt-3 flex gap-2">
                      {!owned ? (
                        <button
                          onClick={() => onBuyOrEquip(wid)}
                          disabled={!canBuy}
                          className="comic-btn flex-1 rounded bg-amber-500 px-3 py-1.5 font-display text-sm font-extrabold tracking-wide text-zinc-950 hover:bg-amber-400"
                        >
                          {t(lang, UI_TEXT.buy.en, UI_TEXT.buy.ar)} · ${w.price}
                        </button>
                      ) : (
                        <>
                          <button
                            onClick={() => onBuyOrEquip(wid)}
                            className={`comic-btn rounded px-3 py-1.5 font-display text-sm font-extrabold tracking-wide whitespace-nowrap ${
                              equipped
                                ? 'bg-emerald-600 text-white'
                                : 'bg-zinc-700 text-white hover:bg-zinc-600'
                            }`}
                          >
                            {equipped
                              ? t(lang, UI_TEXT.equipped.en, UI_TEXT.equipped.ar)
                              : t(lang, UI_TEXT.equip.en, UI_TEXT.equip.ar)}
                          </button>
                          <button
                            onClick={() => onUpgradeWeapon(wid)}
                            disabled={maxed || !canUpgrade}
                            className="comic-btn flex-1 rounded bg-amber-500 px-2 py-1.5 font-display text-sm font-extrabold tracking-wide text-zinc-950 hover:bg-amber-400 whitespace-nowrap"
                          >
                            {maxed
                              ? t(lang, UI_TEXT.maxed.en, UI_TEXT.maxed.ar)
                              : `${t(lang, UI_TEXT.upgrade.en, UI_TEXT.upgrade.ar)} $${stats.upgradeCost}`}
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="space-y-3">
              {/* Featured Companion Helper Robot Drone */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-md border-2 border-sky-400/55 bg-sky-950/35 p-3">
                <div className="flex items-start gap-3">
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-md bg-sky-500/20 border border-sky-400/50">
                    <Bot className="h-7 w-7 text-sky-300" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-display text-xl font-extrabold text-sky-300">
                        {t(lang, UI_TEXT.droneTitle.en, UI_TEXT.droneTitle.ar)}
                      </span>
                      <span className="font-mono-num text-xs font-bold text-amber-300">
                        {droneLv > 0 ? `Lv.${droneLv}/${MAX_DRONE_LEVEL}` : t(lang, 'NOT OWNED', 'غير مملوك')}
                      </span>
                    </div>
                    <p className="text-xs text-zinc-300">
                      {t(lang, UI_TEXT.droneDesc.en, UI_TEXT.droneDesc.ar)}
                    </p>
                    <div className="mt-1 flex items-center gap-3 font-mono-num text-[11px] text-sky-200">
                      <span>DMG {droneStats.damage}{droneStats.barrels > 1 ? '×2' : ''}</span>
                      <span>·</span>
                      <span>ROF {droneStats.fireRate}/s</span>
                      <span>·</span>
                      <span>RNG {droneStats.range}</span>
                    </div>
                  </div>
                </div>
                <button
                  onClick={onBuyOrUpgradeDrone}
                  disabled={droneLv >= MAX_DRONE_LEVEL || save.cash < droneCost}
                  className="comic-btn rounded bg-sky-400 px-5 py-2 font-display text-base font-extrabold text-zinc-950 hover:bg-sky-300 whitespace-nowrap"
                >
                  {droneLv >= MAX_DRONE_LEVEL
                    ? t(lang, UI_TEXT.maxed.en, UI_TEXT.maxed.ar)
                    : droneLv === 0
                      ? `${t(lang, UI_TEXT.buy.en, UI_TEXT.buy.ar)} · $${droneCost}`
                      : `${t(lang, UI_TEXT.upgrade.en, UI_TEXT.upgrade.ar)} · $${droneCost}`}
                </button>
              </div>

              {/* Consumable Refills */}
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                <div className="flex items-center justify-between rounded-md border-2 border-white/15 bg-zinc-900/80 p-3">
                  <div className="flex items-center gap-2.5">
                    <Bomb className="h-6 w-6 text-orange-400 shrink-0" />
                    <div>
                      <div className="font-display text-base font-bold text-white leading-tight">
                        {t(lang, UI_TEXT.refillGrenade.en, UI_TEXT.refillGrenade.ar)}
                      </div>
                      <div className="font-mono-num text-xs text-zinc-400">
                        {save.grenades} / {maxG}
                      </div>
                    </div>
                  </div>
                  <button
                    onClick={onBuyGrenade}
                    disabled={save.grenades >= maxG || save.cash < GRENADE_REFILL_COST}
                    className="comic-btn rounded bg-orange-500 px-3 py-1.5 font-display text-sm font-extrabold text-zinc-950 hover:bg-orange-400 whitespace-nowrap"
                  >
                    {save.grenades >= maxG
                      ? t(lang, UI_TEXT.full.en, UI_TEXT.full.ar)
                      : `$${GRENADE_REFILL_COST}`}
                  </button>
                </div>

                <div className="flex items-center justify-between rounded-md border-2 border-white/15 bg-zinc-900/80 p-3">
                  <div className="flex items-center gap-2.5">
                    <HeartPulse className="h-6 w-6 text-emerald-400 shrink-0" />
                    <div>
                      <div className="font-display text-base font-bold text-white leading-tight">
                        {t(lang, UI_TEXT.refillMedkit.en, UI_TEXT.refillMedkit.ar)}
                      </div>
                      <div className="font-mono-num text-xs text-zinc-400">
                        {save.medkits} / {MAX_MEDKITS}
                      </div>
                    </div>
                  </div>
                  <button
                    onClick={onBuyMedkit}
                    disabled={save.medkits >= MAX_MEDKITS || save.cash < MEDKIT_COST}
                    className="comic-btn rounded bg-emerald-500 px-3 py-1.5 font-display text-sm font-extrabold text-zinc-950 hover:bg-emerald-400 whitespace-nowrap"
                  >
                    {save.medkits >= MAX_MEDKITS
                      ? t(lang, UI_TEXT.full.en, UI_TEXT.full.ar)
                      : `$${MEDKIT_COST}`}
                  </button>
                </div>

                <div className="flex items-center justify-between rounded-md border-2 border-amber-400/30 bg-zinc-900/80 p-3">
                  <div className="flex items-center gap-2.5">
                    <Cpu className="h-6 w-6 text-amber-400 shrink-0" />
                    <div>
                      <div className="font-display text-base font-bold text-white leading-tight">
                        {t(lang, UI_TEXT.refillTurret.en, UI_TEXT.refillTurret.ar)}
                      </div>
                      <div className="font-mono-num text-xs text-zinc-400">
                        {save.turrets} / {MAX_TURRETS}
                      </div>
                    </div>
                  </div>
                  <button
                    onClick={onBuyTurret}
                    disabled={save.turrets >= MAX_TURRETS || save.cash < TURRET_COST}
                    className="comic-btn rounded bg-amber-500 px-3 py-1.5 font-display text-sm font-extrabold text-zinc-950 hover:bg-amber-400 whitespace-nowrap"
                  >
                    {save.turrets >= MAX_TURRETS
                      ? t(lang, UI_TEXT.full.en, UI_TEXT.full.ar)
                      : `$${TURRET_COST}`}
                  </button>
                </div>
              </div>

              {/* Permanent Stat Upgrades */}
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                {UPGRADES.map((u) => {
                  const lv = save.upgrades[u.id] || 0;
                  const maxed = lv >= u.maxLevel;
                  const cost = getUpgradeCost(u.id, lv);
                  return (
                    <div
                      key={u.id}
                      className="flex flex-col justify-between rounded-md border-2 border-white/15 bg-zinc-950/75 p-3"
                    >
                      <div>
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            {u.id === 'shield' ? (
                              <Shield className="h-4 w-4 text-sky-400" />
                            ) : (
                              <Crosshair className="h-4 w-4 text-amber-400" />
                            )}
                            <span className="font-display text-lg font-bold text-white">
                              {t(lang, u.name, u.nameAr)}
                            </span>
                          </div>
                          <span className="font-mono-num text-xs font-bold text-amber-400">
                            {lv}/{u.maxLevel}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-zinc-400">
                          {t(lang, u.desc, u.descAr)}
                        </p>
                        <div className="mt-2 flex gap-1">
                          {Array.from({ length: u.maxLevel }).map((_, i) => (
                            <div
                              key={i}
                              className={`h-1.5 flex-1 rounded-sm ${
                                i < lv ? 'bg-amber-400' : 'bg-white/12'
                              }`}
                            />
                          ))}
                        </div>
                      </div>
                      <button
                        onClick={() => onBuyUpgrade(u.id)}
                        disabled={maxed || save.cash < cost}
                        className="comic-btn mt-3 w-full rounded bg-amber-500 px-3 py-1.5 font-display text-sm font-extrabold text-zinc-950 hover:bg-amber-400"
                      >
                        {maxed
                          ? t(lang, UI_TEXT.maxed.en, UI_TEXT.maxed.ar)
                          : `${t(lang, UI_TEXT.upgrade.en, UI_TEXT.upgrade.ar)} · $${cost}`}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Footer with Rewarded Ad +500 Cash button & optional CTA */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/12 bg-black/45 px-4 py-2.5">
          <button
            onClick={onWatchCashAd}
            disabled={!adAvailable}
            className="comic-btn flex items-center gap-2 rounded bg-emerald-600 px-4 py-2 font-display text-sm sm:text-base font-extrabold tracking-wide text-white hover:bg-emerald-500 whitespace-nowrap"
          >
            <Video className="h-4 w-4 shrink-0" />
            <span>
              {adUsesLeft <= 0
                ? t(lang, `Ad Limit Reached (0/${adMaxUses})`, `تم استهلاك إعلانات المرحلة (0/${adMaxUses})`)
                : adCooldownLeft > 0
                  ? t(lang, `Free +$500 in ${adCooldownLeft}s`, `إعلان +$500 خلال ${adCooldownLeft}ث`)
                  : t(lang, `Watch Ad · +$500 (${adUsesLeft}/${adMaxUses})`, `شاهد إعلان · +$500 (${adUsesLeft}/${adMaxUses})`)}
            </span>
          </button>

          {ctaLabel && onCta && (
            <button
              onClick={onCta}
              className="comic-btn rounded bg-amber-500 px-6 py-2 font-display text-lg font-extrabold tracking-wider text-zinc-950 hover:bg-amber-400 whitespace-nowrap"
            >
              {ctaLabel}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
