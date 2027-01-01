import type {
  ComputedWeaponStats,
  Lang,
  StageConfig,
  StageWaveConfig,
  ThemeId,
  UpgradeConfig,
  UpgradeId,
  WeaponConfig,
  WeaponId,
} from './types';

export const WORLD_WIDTH = 1760;
export const WORLD_HEIGHT = 1080;
export const MAX_STAGE = 50;

export const WEAPON_ORDER: WeaponId[] = [
  'pistol',
  'shotgun',
  'smg',
  'ak47',
  'plasma',
  'rpg',
];

export const WEAPONS: Record<WeaponId, WeaponConfig> = {
  pistol: {
    id: 'pistol',
    name: 'M9 Pistol',
    nameAr: 'مسدس M9',
    role: 'Reliable sidearm',
    roleAr: 'سلاح ثانوي موثوق',
    price: 0,
    baseDamage: 24,
    fireRate: 4.5,
    reloadTime: 1.05,
    magSize: 15,
    bulletSpeed: 980,
    pellets: 1,
    spread: 0.04,
    knockback: 75,
    range: 760,
    color: '#9ca3af',
    tracerColor: '#fde68a',
    auto: true,
    recoil: 2.8,
    shellType: 'brass',
    maxLevel: 5,
    upgradeBaseCost: 190,
  },
  shotgun: {
    id: 'shotgun',
    name: 'Tactical Shotgun',
    nameAr: 'شوتجن تكتيكي',
    role: 'Crowd knockback',
    roleAr: 'دفع وحشود قريبة',
    price: 580,
    baseDamage: 21,
    fireRate: 1.45,
    reloadTime: 1.65,
    magSize: 8,
    bulletSpeed: 880,
    pellets: 6,
    spread: 0.28,
    knockback: 175,
    range: 460,
    color: '#d97706',
    tracerColor: '#fdba74',
    auto: true,
    recoil: 8.5,
    shellType: 'red',
    maxLevel: 5,
    upgradeBaseCost: 310,
  },
  smg: {
    id: 'smg',
    name: 'MP5 SMG',
    nameAr: 'رشاش MP5',
    role: 'Runner shredder',
    roleAr: 'مبيد العدائين السريع',
    price: 1250,
    baseDamage: 18,
    fireRate: 9.6,
    reloadTime: 1.35,
    magSize: 42,
    bulletSpeed: 960,
    pellets: 1,
    spread: 0.11,
    knockback: 55,
    range: 680,
    color: '#64748b',
    tracerColor: '#fef08a',
    auto: true,
    recoil: 2.2,
    shellType: 'brass',
    maxLevel: 5,
    upgradeBaseCost: 390,
  },
  ak47: {
    id: 'ak47',
    name: 'AK-47 Rifle',
    nameAr: 'بندقية AK-47',
    role: 'High-impact mid',
    roleAr: 'ضرر عالٍ ومدى متوسط',
    price: 2750,
    baseDamage: 40,
    fireRate: 6.2,
    reloadTime: 1.55,
    magSize: 36,
    bulletSpeed: 1120,
    pellets: 1,
    spread: 0.055,
    knockback: 105,
    range: 860,
    color: '#b45309',
    tracerColor: '#fbbf24',
    auto: true,
    recoil: 4.5,
    shellType: 'brass',
    maxLevel: 5,
    upgradeBaseCost: 540,
  },
  plasma: {
    id: 'plasma',
    name: 'Plasma Minigun',
    nameAr: 'ميني غان بلازما',
    role: 'Extreme laser DPS',
    roleAr: 'نيران بلازما فائقة',
    price: 6800,
    baseDamage: 30,
    fireRate: 12.0,
    reloadTime: 2.2,
    magSize: 90,
    bulletSpeed: 1200,
    pellets: 1,
    spread: 0.075,
    knockback: 65,
    range: 880,
    moveSlowFactor: 0.72,
    color: '#38bdf8',
    tracerColor: '#7dd3fc',
    auto: true,
    recoil: 3.1,
    shellType: 'plasma',
    maxLevel: 5,
    upgradeBaseCost: 780,
  },
  rpg: {
    id: 'rpg',
    name: 'RPG Launcher',
    nameAr: 'قاذف صواريخ RPG',
    role: 'Explosive AoE',
    roleAr: 'انفجار واسع للحشود',
    price: 11200,
    baseDamage: 185,
    fireRate: 0.9,
    reloadTime: 2.1,
    magSize: 4,
    bulletSpeed: 680,
    pellets: 1,
    spread: 0.025,
    knockback: 420,
    range: 920,
    explosiveRadius: 155,
    color: '#ef4444',
    tracerColor: '#fb923c',
    auto: true,
    recoil: 11.5,
    shellType: 'rocket',
    maxLevel: 5,
    upgradeBaseCost: 1000,
  },
};

export function getWeaponStats(id: WeaponId, level: number): ComputedWeaponStats {
  const w = WEAPONS[id];
  const lv = Math.max(1, Math.min(w.maxLevel, level));
  const step = lv - 1;
  return {
    damage: Math.round(w.baseDamage * (1 + step * 0.24)),
    fireRate: +(w.fireRate * (1 + step * 0.1)).toFixed(2),
    reloadTime: Math.max(0.55, +(w.reloadTime * (1 - step * 0.09)).toFixed(2)),
    magSize: Math.round(w.magSize * (1 + step * 0.2)),
    upgradeCost: Math.round(w.upgradeBaseCost * Math.pow(1.65, step)),
  };
}

export const UPGRADES: UpgradeConfig[] = [
  {
    id: 'maxHp',
    name: 'Vitality Rig',
    nameAr: 'تعزيز الصحة',
    desc: '+25 Max HP per level',
    descAr: '+25 صحة قصوى لكل مستوى',
    maxLevel: 6,
    baseCost: 250,
    costStep: 260,
  },
  {
    id: 'shield',
    name: 'Kevlar Shield',
    nameAr: 'درع كيفلر',
    desc: '+20 regenerating armor',
    descAr: '+20 درع متجدد',
    maxLevel: 5,
    baseCost: 330,
    costStep: 320,
  },
  {
    id: 'speed',
    name: 'Combat Boots',
    nameAr: 'أحذية قتالية',
    desc: '+7% move speed',
    descAr: '+7% سرعة حركة',
    maxLevel: 5,
    baseCost: 290,
    costStep: 290,
  },
  {
    id: 'magnet',
    name: 'Coin Magnet',
    nameAr: 'مغناطيس العملات',
    desc: '+45px pickup radius',
    descAr: '+45 مدى جذب العملات',
    maxLevel: 5,
    baseCost: 220,
    costStep: 230,
  },
  {
    id: 'grenadeCap',
    name: 'Ordnance Belt',
    nameAr: 'حزام القنابل',
    desc: '+1 max grenade slot',
    descAr: '+1 سعة قنابل إضافية',
    maxLevel: 4,
    baseCost: 360,
    costStep: 360,
  },
];

export const GRENADE_REFILL_COST = 170;
export const MEDKIT_COST = 250;
export const MAX_MEDKITS = 5;
export const TURRET_COST = 340;
export const MAX_TURRETS = 4;
export const MAX_DRONE_LEVEL = 5;

export function getDroneCost(currentLevel: number): number {
  if (currentLevel <= 0) return 920;
  return Math.round(680 * Math.pow(1.75, currentLevel - 1));
}

export function getDroneStats(level: number): {
  damage: number;
  fireRate: number;
  range: number;
  barrels: number;
  pierce: number;
} {
  const lv = Math.max(1, Math.min(MAX_DRONE_LEVEL, level));
  return {
    damage: 16 + (lv - 1) * 9,
    fireRate: +(2.6 + (lv - 1) * 0.75).toFixed(2),
    range: 420 + (lv - 1) * 45,
    barrels: lv >= 3 ? 2 : 1,
    pierce: lv >= 5 ? 1 : 0,
  };
}

export function getUpgradeCost(id: UpgradeId, currentLevel: number): number {
  const cfg = UPGRADES.find((u) => u.id === id)!;
  return Math.round(cfg.baseCost + currentLevel * cfg.costStep * (1 + currentLevel * 0.14));
}

export function getPlayerMaxHp(upgrades: Record<UpgradeId, number>): number {
  return 100 + (upgrades.maxHp || 0) * 25;
}

export function getPlayerMaxShield(upgrades: Record<UpgradeId, number>): number {
  return 15 + (upgrades.shield || 0) * 20;
}

export function getPlayerSpeed(upgrades: Record<UpgradeId, number>): number {
  return 248 * (1 + (upgrades.speed || 0) * 0.07);
}

export function getPlayerMagnetRadius(upgrades: Record<UpgradeId, number>): number {
  return 125 + (upgrades.magnet || 0) * 45;
}

export function getPlayerMaxGrenades(upgrades: Record<UpgradeId, number>): number {
  return 3 + (upgrades.grenadeCap || 0);
}

const HIGHWAY_NAMES: Array<[string, string]> = [
  ['Mile 01 · Overpass', 'الميل 01 · الجسر'],
  ['Mile 02 · Exit Ramp', 'الميل 02 · المنحدر'],
  ['Mile 03 · Wreck Pile', 'الميل 03 · الحطام'],
  ['Mile 04 · Fuel Stop', 'الميل 04 · المحطة'],
  ['Mile 05 · Iron Gate', 'الميل 05 · البوابة الحديدية'],
  ['Mile 06 · Dust Lane', 'الميل 06 · ممر الغبار'],
  ['Mile 07 · Convoy Wreck', 'الميل 07 · قافلة محطمة'],
  ['Mile 08 · Toll Booth', 'الميل 08 · كشك العبور'],
  ['Mile 09 · Dark Bridge', 'الميل 09 · الجسر المظلم'],
  ['Mile 10 · Dead End', 'الميل 10 · طريق مسدود'],
];

const HOSPITAL_NAMES: Array<[string, string]> = [
  ['Ward 11 · Triage Gate', 'الجناح 11 · بوابة الفرز'],
  ['Ward 12 · Bay Zero', 'الجناح 12 · الساحة صفر'],
  ['Ward 13 · Ambulance Lot', 'الجناح 13 · موقف الإسعاف'],
  ['Ward 14 · Foggy Court', 'الجناح 14 · الفناء الضبابي'],
  ['Ward 15 · Bio-Hazard', 'الجناح 15 · خطر بيولوجي'],
  ['Ward 16 · Morgue Yard', 'الجناح 16 · ساحة المشرحة'],
  ['Ward 17 · Cold Wing', 'الجناح 17 · الجناح البارد'],
  ['Ward 18 · Night Shift', 'الجناح 18 · المناوبة الليلية'],
  ['Ward 19 · Quarantine', 'الجناح 19 · الحجر الصحي'],
  ['Ward 20 · Patient Zero', 'الجناح 20 · المريض صفر'],
];

const CITY_NAMES: Array<[string, string]> = [
  ['Zone 21 · Red Avenue', 'المنطقة 21 · الشارع الأحمر'],
  ['Zone 22 · Ash Plaza', 'المنطقة 22 · ساحة الرماد'],
  ['Zone 23 · Toxic Cross', 'المنطقة 23 · التقاطع السام'],
  ['Zone 24 · Fallen Tower', 'المنطقة 24 · البرج الساقط'],
  ['Zone 25 · Blood Altar', 'المنطقة 25 · مذبح الدم'],
  ['Zone 26 · Shatter Row', 'المنطقة 26 · صف الدمار'],
  ['Zone 27 · Eclipse Block', 'المنطقة 27 · حي الكسوف'],
  ['Zone 28 · Final Barricade', 'المنطقة 28 · الحاجز الأخير'],
  ['Zone 29 · Crimson Core', 'المنطقة 29 · القلب القرمزي'],
  ['Zone 30 · Last Stand', 'المنطقة 30 · الصمود الأخير'],
];

const HARBOR_NAMES: Array<[string, string]> = [
  ['Pier 31 · Fog Dock', 'الرصيف 31 · مرسى الضباب'],
  ['Pier 32 · Rust Containers', 'الرصيف 32 · الحاويات الصدئة'],
  ['Pier 33 · Oil Spill', 'الرصيف 33 · تسرب النفط'],
  ['Pier 34 · Crane Shadow', 'الرصيف 34 · ظل الرافعة'],
  ['Pier 35 · Dark Cargo', 'الرصيف 35 · الشحنة المظلمة'],
  ['Pier 36 · Flooded Slip', 'الرصيف 36 · الممر المغمور'],
  ['Pier 37 · Dead Freight', 'الرصيف 37 · سفينة الأشباح'],
  ['Pier 38 · Siren Wharf', 'الرصيف 38 · رصيف الصفارات'],
  ['Pier 39 · Storm Break', 'الرصيف 39 · كاسر العاصفة'],
  ['Pier 40 · Harbor Evac', 'الرصيف 40 · إخلاء الميناء'],
];

const BUNKER_NAMES: Array<[string, string]> = [
  ['Sector 41 · Blast Gate', 'القطاع 41 · بوابة التفجير'],
  ['Sector 42 · Lead Hall', 'القطاع 42 · بهو الرصاص'],
  ['Sector 43 · Reactor Deck', 'القطاع 43 · سطح المفاعل'],
  ['Sector 44 · Fallout Shaft', 'القطاع 44 · نفق الإشعاع'],
  ['Sector 45 · Vault Door', 'القطاع 45 · باب الخزنة'],
  ['Sector 46 · Cryo Tubes', 'القطاع 46 · أنابيب التجميد'],
  ['Sector 47 · Red Siren', 'القطاع 47 · الإنذار الأحمر'],
  ['Sector 48 · Command Core', 'القطاع 48 · مركز القيادة'],
  ['Sector 49 · Final Seal', 'القطاع 49 · الختم الأخير'],
  ['Sector 50 · Zero Dawn', 'القطاع 50 · الفجر الصفر'],
];

const BOSS_NAMES: Record<number, [string, string]> = {
  5: ['IRON JAW', 'الفك الحديدي'],
  10: ['HIGHWAY REAPER', 'حاصد الطريق'],
  15: ['DOCTOR PLAGUE', 'طبيب الطاعون'],
  20: ['WARDENS COLLAPSE', 'وحش الحجر'],
  25: ['CRIMSON TITAN', 'عملاق الدم'],
  30: ['OVERLORD OMEGA', 'الزعيم أوميغا'],
  35: ['KRAKEN BRUTE', 'وحش الميناء'],
  40: ['STORM ADMIRAL', 'أدميرال العاصفة'],
  45: ['CORE WARDEN', 'حارس المفاعل'],
  50: ['OMEGA ARCHITECT', 'مهندس أوميغا'],
};

function buildStages(): StageConfig[] {
  const list: StageConfig[] = [];
  for (let s = 1; s <= MAX_STAGE; s++) {
    const theme: ThemeId =
      s <= 10
        ? 'highway'
        : s <= 20
          ? 'hospital'
          : s <= 30
            ? 'deadcity'
            : s <= 40
              ? 'harbor'
              : 'bunker';
    const idx = (s - 1) % 10;
    const [name, nameAr] =
      theme === 'highway'
        ? HIGHWAY_NAMES[idx]
        : theme === 'hospital'
          ? HOSPITAL_NAMES[idx]
          : theme === 'deadcity'
            ? CITY_NAMES[idx]
            : theme === 'harbor'
              ? HARBOR_NAMES[idx]
              : BUNKER_NAMES[idx];
    const isBossStage = s % 5 === 0;
    const waves: StageWaveConfig[] = [];

    const baseWalkers = 8 + Math.floor(Math.min(s, 35) * 1.65) + Math.max(0, s - 35);
    const waveCount = isBossStage ? 3 : s <= 2 ? 2 : s >= 35 ? 4 : 3;

    for (let w = 1; w <= waveCount; w++) {
      const counts: StageWaveConfig['counts'] = {};
      const factor = 1 + (w - 1) * 0.4;
      counts.walker = Math.round(baseWalkers * factor * (s > 16 ? 0.85 : 1));
      if (s >= 1) {
        counts.runner = Math.round((s === 1 ? 2 : 3 + Math.min(s, 40) * 0.56) * (w >= 2 ? 1.3 : 0.85));
      }
      if (s >= 2) {
        counts.brute = Math.max(1, Math.round((s - 0.5) * 0.34 * (w / 1.9)));
      }
      if (s >= 3) {
        counts.spitter = Math.max(1, Math.round((s - 1.5) * 0.28 * (w === waveCount ? 1.35 : 0.9)));
      }
      if (s >= 5) {
        counts.exploder = Math.max(1, Math.round((s - 3) * 0.26 * (w >= 2 ? 1.3 : 0.75)));
      }
      if (s >= 4) {
        counts.leaper = Math.max(1, Math.round((s - 2.5) * 0.25 * (w >= 2 ? 1.25 : 0.8)));
      }
      if (s >= 6) {
        counts.riot = Math.max(1, Math.round((s - 4.5) * 0.22 * (w === waveCount ? 1.25 : 0.85)));
      }
      if (s >= 11) {
        counts.stalker = Math.max(1, Math.round((s - 9.5) * 0.23 * (w >= 2 ? 1.22 : 0.8)));
      }
      if (s >= 16) {
        counts.medic = Math.max(1, Math.round((s - 14.5) * 0.14 * (w === waveCount ? 1.2 : 0.75)));
      }
      if (s >= 21) {
        counts.juggernaut = Math.max(1, Math.round((s - 19.5) * 0.15 * (w >= 2 ? 1.18 : 0.75)));
      }
      if (s >= 26) {
        counts.phantom = Math.max(1, Math.round((s - 24.5) * 0.14 * (w === waveCount ? 1.2 : 0.8)));
      }
      if (isBossStage && w === waveCount) {
        const [bn, bnAr] = BOSS_NAMES[s] || ['TITAN', 'العملاق'];
        counts.boss = 1;
        waves.push({
          counts,
          spawnInterval: Math.max(0.28, 0.85 - s * 0.015),
          hordeBurst: true,
          bossName: bn,
          bossNameAr: bnAr,
        });
      } else {
        waves.push({
          counts,
          spawnInterval: Math.max(0.28, 0.95 - s * 0.016 - w * 0.045),
          hordeBurst: w === waveCount && s >= 3,
        });
      }
    }

    list.push({
      stage: s,
      theme,
      name,
      nameAr,
      isBossStage,
      hpScale: 1.12 + (s - 1) * 0.19,
      speedScale: 1.04 + Math.min(0.54, (s - 1) * 0.015),
      cashBonus: 75 + s * 32 + (isBossStage ? 220 : 0),
      waves,
      barrelCount: theme === 'deadcity' || theme === 'bunker' ? 6 : 5,
      crateCount: isBossStage ? 4 : 3,
      toxicBarrels: theme === 'deadcity' || theme === 'bunker',
    });
  }
  return list;
}

export const STAGES: StageConfig[] = buildStages();

export const THEME_LABELS: Record<ThemeId, { en: string; ar: string }> = {
  highway: { en: 'Abandoned Highway · Dusk', ar: 'الطريق المهجور · الغسق' },
  hospital: { en: 'Quarantine Hospital · Night', ar: 'مستشفى الحجر · الليل' },
  deadcity: { en: 'Dead City Core · Blood Moon', ar: 'قلب المدينة · قمر الدم' },
  harbor: { en: 'Cursed Harbor · Storm Fog', ar: 'الميناء الملعون · ضباب العاصفة' },
  bunker: { en: 'Zero Bunker · Nuclear Dawn', ar: 'المخبأ الصفر · الفجر النووي' },
};

export function t(lang: Lang, en: string, ar: string): string {
  return lang === 'ar' ? ar : en;
}

export const UI_TEXT = {
  play: { en: 'PLAY', ar: 'العب' },
  continue: { en: 'CONTINUE', ar: 'متابعة' },
  stages: { en: 'STAGES', ar: 'المراحل' },
  shop: { en: 'ARMORY', ar: 'المتجر' },
  pause: { en: 'PAUSE', ar: 'إيقاف' },
  resume: { en: 'RESUME', ar: 'استئناف' },
  retry: { en: 'RETRY', ar: 'إعادة' },
  nextStage: { en: 'NEXT STAGE', ar: 'المرحلة التالية' },
  menu: { en: 'MENU', ar: 'القائمة' },
  buy: { en: 'BUY', ar: 'شراء' },
  equip: { en: 'EQUIP', ar: 'تجهيز' },
  equipped: { en: 'EQUIPPED', ar: 'مجهّز' },
  upgrade: { en: 'UPGRADE', ar: 'تطوير' },
  maxed: { en: 'MAX', ar: 'أقصى حد' },
  weapons: { en: 'WEAPONS', ar: 'الأسلحة' },
  upgrades: { en: 'GEAR & STATS', ar: 'الترقيات والعتاد' },
  stage: { en: 'STAGE', ar: 'المرحلة' },
  wave: { en: 'WAVE', ar: 'الموجة' },
  kills: { en: 'KILLS', ar: 'القتلى' },
  headshots: { en: 'CRITS', ar: 'حاسمة' },
  combo: { en: 'BEST COMBO', ar: 'أعلى كومبو' },
  earned: { en: 'CASH EARNED', ar: 'المال المكتسب' },
  stageClear: { en: 'STAGE CLEARED', ar: 'اكتملت المرحلة' },
  gameOver: { en: 'OVERRUN', ar: 'تم الاجتياح' },
  victory: { en: 'LAST STAND WON', ar: 'انتصار الصمود الأخير' },
  rotateTitle: { en: 'ROTATE TO LANDSCAPE', ar: 'أدِر الجهاز بالعرض' },
  rotateSub: {
    en: 'This shooter plays best sideways with dual-thumb controls.',
    ar: 'اللعبة مصممة للوضع الأفقي مع تحكم بالإبهامين.',
  },
  reload: { en: 'RELOAD', ar: 'إعادة' },
  dash: { en: 'DASH', ar: 'اندفاع' },
  grenade: { en: 'BOMB', ar: 'قنبلة' },
  heal: { en: 'MED', ar: 'علاج' },
  controlsHint: {
    en: 'WASD move · Mouse aim & fire · R reload · Space dash · E grenade · Q medkit',
    ar: 'WASD حركة · الماوس تصويب · R إعادة · Space اندفاع · E قنبلة · Q علاج',
  },
  refillGrenade: { en: 'Grenade +1', ar: 'قنبلة +1' },
  refillMedkit: { en: 'Medkit +1', ar: 'حقيبة علاج +1' },
  refillTurret: { en: 'Auto-Turret +1', ar: 'مدفع آلي +1' },
  turret: { en: 'TURRET', ar: 'مدفع' },
  droneTitle: { en: 'Helper Robot Drone', ar: 'روبوت مساعد مقاتل' },
  droneDesc: {
    en: 'Orbits you & auto-shoots nearby zombies (dual bolts Lv.3+)',
    ar: 'يحلق حولك ويطلق تلقائياً على الزومبي (طلقتان من مستوى 3)',
  },
  full: { en: 'FULL', ar: 'ممتلئ' },
  bossWave: { en: 'BOSS INCOMING', ar: 'الزعيم قادم' },
  hordeWave: { en: 'HORDE WARNING', ar: 'تحذير: حشد قادم' },
  best: { en: 'BEST', ar: 'الأفضل' },
  farmHint: {
    en: 'Replay any unlocked stage to earn cash for upgrades & robots',
    ar: 'أعد لعب أي مرحلة مفتوحة لتجميع الفلوس وتطوير العتاد والروبوت',
  },
};
