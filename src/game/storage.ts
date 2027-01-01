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

function safeInt(value: unknown, fallback: number, min: number, max = Number.MAX_SAFE_INTEGER): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(num)));
}

const VALID_WEAPONS: WeaponId[] = ['pistol', 'shotgun', 'smg', 'ak47', 'plasma', 'rpg'];
const VALID_UPGRADES: UpgradeId[] = ['maxHp', 'speed', 'magnet', 'shield', 'grenadeCap'];

export function loadSave(): SaveData {
  const def = createDefaultSave();
  try {
    const raw = window.localStorage.getItem(SAVE_KEY);
    if (!raw) return def;
    const parsed = JSON.parse(raw) as Partial<SaveData>;
    const owned: WeaponId[] = Array.isArray(parsed.ownedWeapons)
      ? Array.from(
          new Set<WeaponId>([
            'pistol',
            ...parsed.ownedWeapons.filter((w): w is WeaponId => VALID_WEAPONS.includes(w)),
          ])
        )
      : def.ownedWeapons;
    const equipped: WeaponId =
      parsed.equippedWeapon && owned.includes(parsed.equippedWeapon)
        ? parsed.equippedWeapon
        : 'pistol';

    const weaponLevels: Record<WeaponId, number> = { ...def.weaponLevels };
    if (parsed.weaponLevels && typeof parsed.weaponLevels === 'object') {
      for (const wid of VALID_WEAPONS) {
        weaponLevels[wid] = safeInt(parsed.weaponLevels[wid], def.weaponLevels[wid], 1, 10);
      }
    }

    const upgrades: Record<UpgradeId, number> = { ...def.upgrades };
    if (parsed.upgrades && typeof parsed.upgrades === 'object') {
      for (const uid of VALID_UPGRADES) {
        upgrades[uid] = safeInt(parsed.upgrades[uid], def.upgrades[uid], 0, 10);
      }
    }

    return {
      unlockedStage: safeInt(parsed.unlockedStage, 1, 1, 50),
      currentStage: safeInt(parsed.currentStage, 1, 1, 50),
      cash: safeInt(parsed.cash, def.cash, 0),
      highScore: safeInt(parsed.highScore, 0, 0),
      ownedWeapons: owned,
      weaponLevels,
      equippedWeapon: equipped,
      upgrades,
      droneLevel: safeInt(parsed.droneLevel, 0, 0, 5),
      turrets: safeInt(parsed.turrets, def.turrets, 0, 4),
      grenades: safeInt(parsed.grenades, def.grenades, 0, 15),
      medkits: safeInt(parsed.medkits, def.medkits, 0, 10),
      muted: Boolean(parsed.muted),
      lang: parsed.lang === 'ar' ? 'ar' : 'en',
      totalKills: safeInt(parsed.totalKills, 0, 0),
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
