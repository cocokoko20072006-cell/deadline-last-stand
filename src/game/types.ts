export type Lang = 'en' | 'ar';

export type GameMode =
  | 'MENU'
  | 'PLAYING'
  | 'PAUSED'
  | 'STAGE_CLEAR'
  | 'GAME_OVER'
  | 'VICTORY';

export type WeaponId = 'pistol' | 'shotgun' | 'smg' | 'ak47' | 'plasma' | 'rpg';

export type ZombieType =
  | 'walker'
  | 'runner'
  | 'brute'
  | 'spitter'
  | 'exploder'
  | 'leaper'
  | 'riot'
  | 'stalker'
  | 'medic'
  | 'juggernaut'
  | 'phantom'
  | 'boss';

export type ThemeId = 'highway' | 'hospital' | 'deadcity' | 'harbor' | 'bunker';

export type UpgradeId = 'maxHp' | 'speed' | 'magnet' | 'shield' | 'grenadeCap';

export interface WeaponConfig {
  id: WeaponId;
  name: string;
  nameAr: string;
  role: string;
  roleAr: string;
  price: number;
  baseDamage: number;
  fireRate: number; // shots per second
  reloadTime: number; // seconds
  magSize: number;
  bulletSpeed: number;
  pellets: number;
  spread: number; // radians
  knockback: number;
  range: number;
  explosiveRadius?: number;
  moveSlowFactor?: number; // 0.72 while firing minigun
  color: string;
  tracerColor: string;
  auto: boolean;
  recoil: number;
  shellType: 'brass' | 'red' | 'plasma' | 'rocket';
  maxLevel: number;
  upgradeBaseCost: number;
}

export interface ComputedWeaponStats {
  damage: number;
  fireRate: number;
  reloadTime: number;
  magSize: number;
  upgradeCost: number;
}

export interface UpgradeConfig {
  id: UpgradeId;
  name: string;
  nameAr: string;
  desc: string;
  descAr: string;
  maxLevel: number;
  baseCost: number;
  costStep: number;
}

export interface StageWaveConfig {
  counts: Partial<Record<ZombieType, number>>;
  spawnInterval: number;
  hordeBurst?: boolean;
  bossName?: string;
  bossNameAr?: string;
}

export interface StageConfig {
  stage: number;
  theme: ThemeId;
  name: string;
  nameAr: string;
  isBossStage: boolean;
  hpScale: number;
  speedScale: number;
  cashBonus: number;
  waves: StageWaveConfig[];
  barrelCount: number;
  crateCount: number;
  toxicBarrels: boolean;
}

export interface SaveData {
  unlockedStage: number;
  currentStage: number;
  cash: number;
  highScore: number;
  ownedWeapons: WeaponId[];
  weaponLevels: Record<WeaponId, number>;
  equippedWeapon: WeaponId;
  upgrades: Record<UpgradeId, number>;
  droneLevel: number; // 0 = not owned, 1..5 = upgraded helper robot
  turrets: number; // deployable auto-turrets
  grenades: number;
  medkits: number;
  muted: boolean;
  lang: Lang;
  totalKills: number;
}

export interface Turret {
  id: number;
  x: number;
  y: number;
  angle: number;
  life: number;
  maxLife: number;
  fireCd: number;
  muzzleFlash: number;
  damage: number;
}

export interface MapObstacle {
  x: number;
  y: number;
  w: number;
  h: number;
  kind: 'barrier' | 'car' | 'ambulance' | 'rubble' | 'wall';
  color: string;
  accent?: string;
  angle?: number;
}

export interface MapProp {
  id: number;
  x: number;
  y: number;
  radius: number;
  hp: number;
  maxHp: number;
  kind: 'fuel' | 'toxic' | 'crate';
  hitFlash: number;
  destroyed: boolean;
}

export interface Zombie {
  id: number;
  type: ZombieType;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  hp: number;
  maxHp: number;
  speed: number;
  damage: number;
  angle: number;
  animPhase: number;
  hitFlash: number;
  attackCd: number;
  specialCd: number;
  state: 'chase' | 'windup' | 'sprint' | 'charge' | 'slam' | 'spit' | 'beep' | 'leap';
  stateTimer: number;
  chargeDirX: number;
  chargeDirY: number;
  beepTimer: number;
  cashValue: number;
  scoreValue: number;
  bossPhase: number;
  bossName?: string;
}

export interface Bullet {
  active: boolean;
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  vx: number;
  vy: number;
  damage: number;
  knockback: number;
  radius: number;
  life: number;
  maxLife: number;
  color: string;
  tracerColor: string;
  fromEnemy: boolean;
  weaponId?: WeaponId;
  explosiveRadius: number;
  isCrit: boolean;
  pierce: number;
}

export interface Grenade {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  angle: number;
  vAngle: number;
  fuse: number;
  maxFuse: number;
  radius: number;
  damage: number;
  beepCd: number;
  hasBounced: boolean;
}

export interface AcidPuddle {
  x: number;
  y: number;
  radius: number;
  life: number;
  maxLife: number;
  tickCd: number;
}

export interface Pickup {
  x: number;
  y: number;
  vx: number;
  vy: number;
  kind: 'coin' | 'bigcoin' | 'medkit' | 'shield' | 'grenade' | 'overdrive' | 'cryo' | 'doublecash';
  value: number;
  life: number;
  bob: number;
  magnetized: boolean;
}

export interface Particle {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  alpha: number;
  life: number;
  maxLife: number;
  drag: number;
  kind: 'dot' | 'spark' | 'smoke' | 'ring' | 'blood' | 'debris';
  angle: number;
  vAngle: number;
}

export interface Decal {
  x: number;
  y: number;
  radius: number;
  color: string;
  alpha: number;
  life: number;
  maxLife: number;
  kind: 'blood' | 'slime' | 'scorch';
  seed: number;
}

export interface ShellCasing {
  x: number;
  y: number;
  vx: number;
  vy: number;
  z: number;
  vz: number;
  angle: number;
  vAngle: number;
  life: number;
  kind: 'brass' | 'red' | 'plasma';
}

export interface FloatingText {
  x: number;
  y: number;
  vy: number;
  text: string;
  color: string;
  scale: number;
  life: number;
  maxLife: number;
}

export interface HeliEvacInfo {
  active: boolean;
  timeLeft: number;
  totalTime: number;
  nextCityEn: string;
  nextCityAr: string;
}

export interface ControlOcclusion {
  leftPad: boolean;
  rightStick: boolean;
  actionButtons: boolean;
  weaponBar: boolean;
}

export interface HudSnapshot {
  mode: GameMode;
  stage: number;
  stageName: string;
  stageNameAr: string;
  theme: ThemeId;
  wave: number;
  totalWaves: number;
  zombiesRemaining: number;
  hp: number;
  maxHp: number;
  shield: number;
  maxShield: number;
  cash: number;
  score: number;
  stageKills: number;
  stageHeadshots: number;
  stageCashEarned: number;
  bestCombo: number;
  combo: number;
  comboTimerRatio: number; // 0..1
  multiplier: number;
  weapon: WeaponId;
  ammo: number;
  magSize: number;
  reloading: boolean;
  reloadRatio: number; // 0..1
  dashReadyRatio: number; // 0..1 (1 = ready)
  grenades: number;
  maxGrenades: number;
  medkits: number;
  turrets: number;
  maxTurrets: number;
  droneLevel: number;
  boss: {
    name: string;
    hp: number;
    maxHp: number;
    phase: number;
  } | null;
  banner: {
    text: string;
    sub?: string;
    color: string;
    id: number;
  } | null;
  callout: {
    text: string;
    color: string;
    id: number;
  } | null;
  ownedWeapons: WeaponId[];
  weaponAmmoMap: Record<WeaponId, number>;
  isTouchActive: boolean;
  waveWarning: boolean;
  canRevive: boolean;
  buffs: {
    overdrive: number;
    cryo: number;
    doublecash: number;
  };
  heliEvac: HeliEvacInfo | null;
  occlusion: ControlOcclusion;
  coop?: {
    active: boolean;
    role: 'host' | 'guest';
    roomCode: string;
    mateName: string;
    mateHp: number;
    mateMaxHp: number;
    mateDowned: boolean;
    localDowned: boolean;
    difficultyBoostPct: number;
  } | null;
}
