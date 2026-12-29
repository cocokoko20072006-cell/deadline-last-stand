import type { SaveData, UpgradeId, WeaponId } from './types';

const SAVE_KEY = 'deadline_last_stand_save_v1';

export function createDefaultSave(): SaveData {
  return {
    unlockedStage: 1,
    currentStage: 1,
    cash: 100,
    highScore: 0,
    ownedWeapons: ['pistol'],
    weaponLevels: {
      pistol: 1,
      shotgun: 1,
      smg: 1,
      ak47: 1,
      plasma: 1,
      rpg: 1,
    },
    equippedWeapon: 'pistol',
    upgrades: {
      maxHp: 0,
      speed: 0,
      magnet: 0,
      shield: 0,
      grenadeCap: 0,
    },
    droneLevel: 0,
    turrets: 1,
    grenades: 3,
    medkits: 1,
    muted: false,
    lang: 'en',
    totalKills: 0,
  };
}

export function loadSave(): SaveData {
  const def = createDefaultSave();
  try {
    const raw = window.localStorage.getItem(SAVE_KEY);
    if (!raw) return def;
    const parsed = JSON.parse(raw) as Partial<SaveData>;
    const owned: WeaponId[] = Array.isArray(parsed.ownedWeapons)
      ? Array.from(new Set<WeaponId>(['pistol', ...parsed.ownedWeapons]))
      : def.ownedWeapons;
    const equipped: WeaponId =
      parsed.equippedWeapon && owned.includes(parsed.equippedWeapon)
        ? parsed.equippedWeapon
        : 'pistol';

    const weaponLevels: Record<WeaponId, number> = {
      ...def.weaponLevels,
      ...(parsed.weaponLevels || {}),
    };
    const upgrades: Record<UpgradeId, number> = {
      ...def.upgrades,
      ...(parsed.upgrades || {}),
    };

    return {
      unlockedStage: Math.max(1, Math.min(30, parsed.unlockedStage || 1)),
      currentStage: Math.max(1, Math.min(30, parsed.currentStage || 1)),
      cash: Math.max(0, Math.floor(parsed.cash ?? def.cash)),
      highScore: Math.max(0, Math.floor(parsed.highScore ?? 0)),
      ownedWeapons: owned,
      weaponLevels,
      equippedWeapon: equipped,
      upgrades,
      droneLevel: Math.max(0, Math.min(5, Math.floor(parsed.droneLevel ?? 0))),
      turrets: Math.max(0, Math.min(4, Math.floor(parsed.turrets ?? def.turrets))),
      grenades: Math.max(0, Math.floor(parsed.grenades ?? def.grenades)),
      medkits: Math.max(0, Math.floor(parsed.medkits ?? def.medkits)),
      muted: Boolean(parsed.muted),
      lang: parsed.lang === 'ar' ? 'ar' : 'en',
      totalKills: Math.max(0, Math.floor(parsed.totalKills ?? 0)),
    };
  } catch {
    return def;
  }
}

export function persistSave(save: SaveData): void {
  try {
    window.localStorage.setItem(SAVE_KEY, JSON.stringify(save));
  } catch {
    // Ignore storage quota errors in restricted sandboxes
  }
}
