import { sound } from './audio';
import {
  getDroneCost,
  getDroneStats,
  getPlayerMagnetRadius,
  getPlayerMaxGrenades,
  getPlayerMaxHp,
  getPlayerMaxShield,
  getPlayerSpeed,
  getUpgradeCost,
  getWeaponStats,
  GRENADE_REFILL_COST,
  MAX_DRONE_LEVEL,
  MAX_MEDKITS,
  MAX_STAGE,
  MAX_TURRETS,
  MEDKIT_COST,
  STAGES,
  t,
  TURRET_COST,
  UI_TEXT,
  UPGRADES,
  WEAPON_ORDER,
  WEAPONS,
  WORLD_HEIGHT,
  WORLD_WIDTH,
} from './data';
import { coopClient } from './net/coopClient';
import type {
  CoopRole,
  CoopServerMessage,
  NetWorldSnapshot,
  PlayerActionEvent,
  RemotePlayerState,
} from './net/coopTypes';
import { NETWORK_CONFIG } from './net/networkConfig';
import { loadSave, persistSave } from './storage';
import { generateObstacles, getGroundCanvas } from './textures';
import type {
  AcidPuddle,
  Bullet,
  Decal,
  FloatingText,
  GameMode,
  Grenade,
  HudSnapshot,
  Lang,
  MapObstacle,
  MapProp,
  Particle,
  Pickup,
  SaveData,
  ShellCasing,
  ThemeId,
  Turret,
  UpgradeId,
  WeaponId,
  Zombie,
  ZombieType,
} from './types';

const MAX_BULLETS = 220;
const MAX_PARTICLES = 420;
const MAX_DECALS = 95;
const MAX_SHELLS = 70;
const MAX_FLOATING_TEXTS = 40;
const COMBO_WINDOW = 3.2;

export class GameEngine {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private onHudUpdate: (snap: HudSnapshot) => void;
  private onSaveUpdate: (save: SaveData) => void;

  public save: SaveData;
  private rafId = 0;
  private lastTime = 0;
  private hudAccum = 0;
  private time = 0;

  private mode: GameMode = 'MENU';
  private viewW = 1280;
  private viewH = 720;
  private dpr = 1;
  private zoom = 1;

  // World
  private stageIndex = 1;
  private theme: ThemeId = 'highway';
  private groundCanvas: HTMLCanvasElement | null = null;
  private obstacles: MapObstacle[] = [];
  private props: MapProp[] = [];
  private nextEntityId = 1;

  // Wave pacing
  private waveIndex = 0; // 0-based
  private spawnQueue: ZombieType[] = [];
  private spawnTimer = 0;
  private waveDelay = 0;
  private waveWarning = false;
  private activeBossName = '';

  // Player
  private player = {
    x: WORLD_WIDTH / 2,
    y: WORLD_HEIGHT / 2,
    vx: 0,
    vy: 0,
    angle: 0,
    radius: 20,
    hp: 100,
    maxHp: 100,
    shield: 20,
    maxShield: 20,
    shieldRegenDelay: 0,
    animPhase: 0,
    hitFlash: 0,
    invulnTimer: 0,
    dashTimer: 0,
    dashCd: 0,
    dashDirX: 1,
    dashDirY: 0,
    fireCd: 0,
    reloading: false,
    reloadTimer: 0,
    reloadDuration: 1,
    recoilOffset: 0,
    muzzleFlash: 0,
    muzzleAngle: 0,
  };
  private weaponAmmo: Record<WeaponId, number> = {
    pistol: 15,
    shotgun: 8,
    smg: 34,
    ak47: 30,
    plasma: 75,
    rpg: 4,
  };
  private afterimages: Array<{ x: number; y: number; angle: number; life: number }> = [];

  // Entities & pools
  private zombies: Zombie[] = [];
  private bullets: Bullet[] = [];
  private grenades: Grenade[] = [];
  private puddles: AcidPuddle[] = [];
  private pickups: Pickup[] = [];
  private particles: Particle[] = [];
  private decals: Decal[] = [];
  private shells: ShellCasing[] = [];
  private texts: FloatingText[] = [];
  private turrets: Turret[] = [];
  private shockwaves: Array<{ x: number; y: number; r: number; maxR: number; life: number; maxLife: number; color: string }> = [];

  // Companion helper robot drone
  private drone = {
    x: WORLD_WIDTH / 2 + 52,
    y: WORLD_HEIGHT / 2 - 42,
    angle: 0,
    orbitAngle: 0,
    fireCd: 0,
    muzzleFlash: 0,
  };

  // Camera & Juice
  private camX = WORLD_WIDTH / 2;
  private camY = WORLD_HEIGHT / 2;
  private shakeMag = 0;
  private hitStop = 0;
  private damageVignette = 0;
  private flashOverlay = 0;
  private flashColor = '#f59e0b';

  // Stats & Combo
  private score = 0;
  private stageKills = 0;
  private stageHeadshots = 0;
  private stageCashEarned = 0;
  private combo = 0;
  private comboTimer = 0;
  private bestCombo = 0;
  private banner: { text: string; sub?: string; color: string; timer: number; id: number } | null = null;
  private callout: { text: string; color: string; timer: number; id: number } | null = null;
  private bannerSeq = 1;

  // Input state
  private keys = new Set<string>();
  private mouseX = 0;
  private mouseY = 0;
  private mouseDown = false;
  private hasMouseMoved = false;
  private isTouchActive = false;

  // Virtual joysticks controlled by React touch overlay
  public moveStick = { active: false, dx: 0, dy: 0 };
  public aimStick = { active: false, dx: 0, dy: 0 };

  // Audio pacing timers
  private footstepCd = 0.25;
  private zombieGroanCd = 1.8;
  private heartbeatCd = 0.6;
  private assistedTarget: Zombie | null = null;

  // Active temporary power-up buffs
  private overdriveTimer = 0;
  private cryoTimer = 0;
  private doubleCashTimer = 0;

  // Grenade aiming preview state (hold-to-aim / release-to-throw)
  private grenadeAiming = false;
  private grenadeAimDragX = 0;
  private grenadeAimDragY = 0;

  // Helicopter Evacuation & Aerial Defense state (every 10 stages: 10, 20, 30)
  private heliEvac = {
    active: false,
    timeLeft: 0,
    totalTime: 180,
    scrollOffset: 0,
    rotorAngle: 0,
    rotorSoundCd: 0,
    supplyDropCd: 14,
    nextCityEn: '',
    nextCityAr: '',
    bossSpawned: false,
    bankAngle: 0,
  };
  private windStreaks: Array<{ x: number; y: number; len: number; spd: number; alpha: number }> = [];

  // AdMob / Interstitial / Revive state
  private adPaused = false;
  private reviveUsed = false;
  private onStageClear?: (clearedStage: number) => void;
  private orientationTimer: number | null = null;
  private particleCursor = 0;

  // Online Co-op Multiplayer state
  private coopRole: CoopRole = 'solo';
  private coopRoomCode = '';
  private coopUnsub: (() => void) | null = null;
  private remotePlayer: RemotePlayerState | null = null;
  private remoteTarget: { x: number; y: number; angle: number } | null = null;
  private localDowned = false;
  private localReviveProgress = 0;
  private coopPlayerSyncAccum = 0;
  private coopWorldSyncAccum = 0;
  private coopGuestSpawnLeft = 0;
  private coopGuestWave = 1;
  private coopGuestTotalWaves = 2;

  // Menu roam zombies
  private menuCamAngle = 0;

  constructor(
    canvas: HTMLCanvasElement,
    onHudUpdate: (snap: HudSnapshot) => void,
    onSaveUpdate: (save: SaveData) => void,
    onStageClear?: (clearedStage: number) => void
  ) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false })!;
    this.onHudUpdate = onHudUpdate;
    this.onSaveUpdate = onSaveUpdate;
    this.onStageClear = onStageClear;

    this.save = loadSave();
    sound.muted = this.save.muted;

    // Pre-allocate object pools
    for (let i = 0; i < MAX_BULLETS; i++) {
      this.bullets.push({
        active: false,
        x: 0,
        y: 0,
        prevX: 0,
        prevY: 0,
        vx: 0,
        vy: 0,
        damage: 0,
        knockback: 0,
        radius: 4,
        life: 0,
        maxLife: 1,
        color: '#fff',
        tracerColor: '#fff',
        fromEnemy: false,
        explosiveRadius: 0,
        isCrit: false,
        pierce: 0,
      });
    }
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.particles.push({
        active: false,
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        size: 3,
        color: '#fff',
        alpha: 1,
        life: 0,
        maxLife: 1,
        drag: 0.94,
        kind: 'dot',
        angle: 0,
        vAngle: 0,
      });
    }

    this.resize();
    this.setupMenuScene();
    this.bindEvents();
    this.lastTime = performance.now();
    this.emitHud();
    this.loop(this.lastTime);
  }

  private bindEvents() {
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('orientationchange', this.handleOrientationChange);
    window.addEventListener('blur', this.handleBlur);
    document.addEventListener('visibilitychange', this.handleVisibilityChange);
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('touchstart', this.handleUnlockAudio, { passive: true });
    window.addEventListener('pointerdown', this.handleUnlockAudio, { passive: true });
    this.canvas.addEventListener('pointermove', this.handlePointerMove);
    this.canvas.addEventListener('pointerdown', this.handlePointerDown);
    window.addEventListener('pointerup', this.handlePointerUp);
    window.addEventListener('pointercancel', this.handlePointerUp);
    this.canvas.addEventListener('contextmenu', this.preventDefault);
  }

  public destroy() {
    cancelAnimationFrame(this.rafId);
    if (this.orientationTimer !== null) {
      window.clearTimeout(this.orientationTimer);
      this.orientationTimer = null;
    }
    this.clearCoopSession();
    this.grenadeAiming = false;
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('orientationchange', this.handleOrientationChange);
    window.removeEventListener('blur', this.handleBlur);
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('touchstart', this.handleUnlockAudio);
    window.removeEventListener('pointerdown', this.handleUnlockAudio);
    this.canvas.removeEventListener('pointermove', this.handlePointerMove);
    this.canvas.removeEventListener('pointerdown', this.handlePointerDown);
    window.removeEventListener('pointerup', this.handlePointerUp);
    window.removeEventListener('pointercancel', this.handlePointerUp);
    this.canvas.removeEventListener('contextmenu', this.preventDefault);
  }

  private handleUnlockAudio = () => {
    sound.unlock();
  };

  private preventDefault = (e: Event) => e.preventDefault();

  private handleResize = () => this.resize();

  private handleOrientationChange = () => {
    this.resize();
    if (this.orientationTimer !== null) {
      window.clearTimeout(this.orientationTimer);
    }
    this.orientationTimer = window.setTimeout(() => {
      this.orientationTimer = null;
      this.resize();
    }, 120);
  };

  private handleBlur = () => {
    this.resetInputState();
  };

  private handleVisibilityChange = () => {
    if (document.hidden) {
      this.resetInputState();
    } else {
      this.lastTime = performance.now();
    }
  };

  public resetInputState() {
    this.keys.clear();
    this.mouseDown = false;
    this.moveStick.active = false;
    this.moveStick.dx = 0;
    this.moveStick.dy = 0;
    this.aimStick.active = false;
    this.aimStick.dx = 0;
    this.aimStick.dy = 0;
    this.assistedTarget = null;
    this.player.vx = 0;
    this.player.vy = 0;
    this.player.dashTimer = 0;
    this.player.fireCd = 0;
    this.player.recoilOffset = 0;
    this.player.muzzleFlash = 0;
    this.grenadeAiming = false;
    this.grenadeAimDragX = 0;
    this.grenadeAimDragY = 0;
  }

  public resize() {
    const parent = this.canvas.parentElement;
    const w = parent ? parent.clientWidth || window.innerWidth : window.innerWidth;
    const h = parent ? parent.clientHeight || window.innerHeight : window.innerHeight;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.viewW = Math.max(320, Math.ceil(w));
    this.viewH = Math.max(240, Math.ceil(h));
    this.canvas.width = Math.floor(this.viewW * this.dpr);
    this.canvas.height = Math.floor(this.viewH * this.dpr);
    this.canvas.style.width = '100%';
    this.canvas.style.height = '100%';
    // Responsive zoom with cover-floor so arena fills 100% of any landscape aspect ratio with zero black bars
    const baseZoom = Math.min(this.viewW / 1080, this.viewH / 620);
    const minCoverZoom = Math.max(this.viewW / WORLD_WIDTH, this.viewH / WORLD_HEIGHT);
    this.zoom = Math.max(minCoverZoom, Math.min(1.18, Math.max(0.68, baseZoom)));
  }

  private handleKeyDown = (e: KeyboardEvent) => {
    if (this.adPaused) return;
    sound.unlock();
    const k = e.key.toLowerCase();

    if (k === 'escape' || k === 'p') {
      if (this.mode === 'PLAYING') this.setPaused(true);
      else if (this.mode === 'PAUSED') this.setPaused(false);
    }
    if (this.mode !== 'PLAYING') return;
    this.keys.add(k);

    if (k === 'r') this.triggerReload();
    if (k === ' ' || k === 'shift') {
      e.preventDefault();
      this.triggerDash();
    }
    if ((k === 'e' || k === 'g') && !e.repeat) {
      this.setGrenadeAiming(true);
    }
    if (k === 'q' || k === 'f') this.triggerMedkit();
    if (k === 't' || k === 'c') this.triggerTurret();

    const num = parseInt(k, 10);
    if (num >= 1 && num <= WEAPON_ORDER.length) {
      const wid = WEAPON_ORDER[num - 1];
      if (this.save.ownedWeapons.includes(wid)) this.switchWeapon(wid);
    }
  };

  private handleKeyUp = (e: KeyboardEvent) => {
    const k = e.key.toLowerCase();
    this.keys.delete(k);
    if ((k === 'e' || k === 'g') && this.grenadeAiming) {
      this.setGrenadeAiming(false);
      this.triggerGrenade();
    }
  };

  private handlePointerMove = (e: PointerEvent) => {
    if (e.pointerType === 'touch') return;
    const rect = this.canvas.getBoundingClientRect();
    this.mouseX = e.clientX - rect.left;
    this.mouseY = e.clientY - rect.top;
    this.hasMouseMoved = true;
  };

  private handlePointerDown = (e: PointerEvent) => {
    if (this.adPaused) return;
    sound.unlock();
    if (e.pointerType === 'touch') {
      this.isTouchActive = true;
      return;
    }
    if (e.button === 0 && this.mode === 'PLAYING') {
      const rect = this.canvas.getBoundingClientRect();
      this.mouseX = e.clientX - rect.left;
      this.mouseY = e.clientY - rect.top;
      this.hasMouseMoved = true;
      this.mouseDown = true;
    }
  };

  private handlePointerUp = (e: PointerEvent) => {
    if (e.pointerType !== 'touch') {
      this.mouseDown = false;
    }
  };

  public markTouchActive() {
    this.isTouchActive = true;
    sound.unlock();
  }

  // ===== Public Actions =====

  public setLang(lang: Lang) {
    this.save.lang = lang;
    this.commitSave();
    this.emitHud();
  }

  public toggleMute() {
    sound.unlock();
    this.save.muted = !this.save.muted;
    sound.muted = this.save.muted;
    this.commitSave();
    this.emitHud();
  }

  public setPaused(paused: boolean) {
    if (paused && this.mode === 'PLAYING') {
      this.mode = 'PAUSED';
      this.resetInputState();
      this.shakeMag = 0;
      this.hitStop = 0;
      this.emitHud();
    } else if (!paused && this.mode === 'PAUSED') {
      this.mode = 'PLAYING';
      this.lastTime = performance.now();
      this.emitHud();
    }
  }

  public setAdPaused(paused: boolean) {
    this.adPaused = paused;
    if (paused) {
      sound.muted = true;
      this.resetInputState();
      this.shakeMag = 0;
      this.hitStop = 0;
    } else {
      sound.muted = this.save.muted;
      this.lastTime = performance.now();
    }
  }

  public grantAdCash(amount: number) {
    this.save.cash += amount;
    this.stageCashEarned += amount;
    this.commitSave();
    sound.buy();
    this.emitHud();
  }

  public revivePlayer() {
    if (this.mode !== 'GAME_OVER' || this.reviveUsed) return;
    this.reviveUsed = true;
    const p = this.player;
    p.hp = p.maxHp;
    p.shield = p.maxShield;
    p.invulnTimer = 3.0;
    p.hitFlash = 0;
    p.reloading = false;
    p.fireCd = 0;
    p.dashCd = 0;
    p.shieldRegenDelay = 0;
    this.damageVignette = 0;
    this.flashColor = '#38bdf8';
    this.flashOverlay = 0.45;
    this.shakeMag = 14;
    this.shockwaves.push({
      x: p.x,
      y: p.y,
      r: 18,
      maxR: 340,
      life: 0.48,
      maxLife: 0.48,
      color: '#38bdf8',
    });

    // Push nearby zombies far back for breathing room!
    for (const z of this.zombies) {
      const dx = z.x - p.x;
      const dy = z.y - p.y;
      const dist = Math.hypot(dx, dy) || 1;
      if (dist < 360) {
        const push = (1 - dist / 380) * 680 + 260;
        z.vx += (dx / dist) * push;
        z.vy += (dy / dist) * push;
        z.attackCd = Math.max(z.attackCd, 1.0);
      }
    }

    this.resetInputState();
    this.mode = 'PLAYING';
    this.lastTime = performance.now();
    this.showCallout(t(this.save.lang, 'REVIVED!', 'تم الإنعاش!'), '#38bdf8');
    sound.powerup('cryo');
    this.emitHud();
  }

  public goToMenu() {
    this.mode = 'MENU';
    this.resetInputState();
    this.shakeMag = 0;
    this.hitStop = 0;
    this.setupMenuScene();
    this.emitHud();
  }

  public setCoopSession(role: 'host' | 'guest', roomCode: string) {
    this.coopRole = role;
    this.coopRoomCode = roomCode;
    this.remotePlayer = null;
    this.remoteTarget = null;
    this.localDowned = false;
    this.localReviveProgress = 0;
    if (!this.coopUnsub) {
      this.coopUnsub = coopClient.subscribe(this.handleCoopMessage);
    }
    this.emitHud();
  }

  public clearCoopSession() {
    this.coopRole = 'solo';
    this.coopRoomCode = '';
    this.remotePlayer = null;
    this.remoteTarget = null;
    this.localDowned = false;
    this.localReviveProgress = 0;
    if (this.coopUnsub) {
      this.coopUnsub();
      this.coopUnsub = null;
    }
    this.emitHud();
  }

  private handleCoopMessage = (msg: CoopServerMessage) => {
    if (this.coopRole === 'solo') return;

    if (msg.type === 'room:peer_left') {
      this.remotePlayer = null;
      this.remoteTarget = null;
      this.showCallout(t(this.save.lang, 'ALLY LEFT', 'غادر صديقك'), '#f87171');
      this.emitHud();
      return;
    }

    if (msg.type === 'room:update' || msg.type === 'game:start') {
      const me = msg.room.players.find((p) => p.id === coopClient.playerId);
      if (me && me.role !== this.coopRole) {
        this.coopRole = me.role;
      }
      if (msg.type === 'room:update' && msg.result) {
        if (this.coopRole === 'guest') {
          this.resetInputState();
          this.shakeMag = 0;
          this.hitStop = 0;
          if (msg.result === 'stage_clear') {
            if (this.stageIndex < MAX_STAGE && this.save.unlockedStage <= this.stageIndex) {
              this.save.unlockedStage = this.stageIndex + 1;
              this.commitSave();
            }
            this.mode = 'STAGE_CLEAR';
            sound.stageClear();
          } else if (msg.result === 'victory') {
            this.mode = 'VICTORY';
            sound.stageClear();
          } else if (msg.result === 'game_over') {
            this.mode = 'GAME_OVER';
            sound.gameOver();
          }
          this.emitHud();
        }
      }
      return;
    }

    if (msg.type === 'player:state') {
      const s = msg.state;
      if (!this.remotePlayer) {
        this.remotePlayer = { ...s };
      } else {
        this.remotePlayer = {
          ...s,
          x: this.remotePlayer.x,
          y: this.remotePlayer.y,
          angle: this.remotePlayer.angle,
        };
      }
      this.remoteTarget = { x: s.x, y: s.y, angle: s.angle };
      return;
    }

    if (msg.type === 'player:event') {
      this.applyRemoteEvent(msg.event);
      return;
    }

    if (msg.type === 'host:world' && this.coopRole === 'guest') {
      this.applyHostWorldSnapshot(msg.world);
    }
  };

  private applyRemoteEvent(ev: PlayerActionEvent) {
    if (this.mode !== 'PLAYING') return;
    if (ev.kind === 'shoot') {
      const cfg = WEAPONS[ev.weapon];
      sound.shoot(ev.weapon);
      this.spawnBullet({
        x: ev.x,
        y: ev.y,
        vx: Math.cos(ev.angle) * cfg.bulletSpeed,
        vy: Math.sin(ev.angle) * cfg.bulletSpeed,
        damage: 0, // visual-only tracer; Host reconciles real damage via damage_zombie
        knockback: 0,
        radius: ev.weapon === 'rpg' ? 9 : ev.weapon === 'plasma' ? 6 : 4,
        maxLife: cfg.range / cfg.bulletSpeed,
        color: cfg.color,
        tracerColor: '#67e8f9',
        fromEnemy: false,
        weaponId: ev.weapon,
        explosiveRadius: 0,
        isCrit: Boolean(ev.isCrit),
        pierce: 0,
      });
    } else if (ev.kind === 'grenade') {
      sound.throwGrenade();
      this.grenades.push({
        x: ev.x,
        y: ev.y,
        z: 22,
        vx: ev.vx,
        vy: ev.vy,
        vz: ev.vz,
        angle: ev.angle,
        vAngle: 12,
        fuse: 1.35,
        maxFuse: 1.35,
        radius: ev.radius,
        damage: this.coopRole === 'host' ? ev.damage : 0,
        beepCd: 0.28,
        hasBounced: false,
      });
    } else if (ev.kind === 'turret') {
      sound.turretDeploy();
      this.turrets.push({
        id: this.nextEntityId++,
        x: ev.x,
        y: ev.y,
        angle: ev.angle,
        life: 18,
        maxLife: 18,
        fireCd: 0.25,
        muzzleFlash: 0,
        damage: this.coopRole === 'host' ? ev.damage : 0,
      });
    } else if (ev.kind === 'dash') {
      sound.dash();
      this.spawnParticle(ev.x, ev.y + 8, 0, 0, 9, 'rgba(56,189,248,0.5)', 0.3, 'smoke');
    } else if (ev.kind === 'explosion' && this.coopRole === 'guest') {
      this.triggerExplosion(ev.x, ev.y, ev.radius, 0, false, Boolean(ev.toxic));
    } else if (ev.kind === 'damage_zombie' && this.coopRole === 'host') {
      const z = this.zombies.find((item) => item.id === ev.zombieId);
      if (z) {
        this.damageZombie(z, ev.dmg, ev.kbX, ev.kbY, ev.isCrit);
      }
    } else if (ev.kind === 'damage_prop' && this.coopRole === 'host') {
      const prop = this.props.find((p) => p.id === ev.propId);
      if (prop && !prop.destroyed) {
        prop.hp -= ev.dmg;
        prop.hitFlash = 1;
        if (prop.hp <= 0) this.destroyProp(prop);
      }
    } else if (ev.kind === 'revive_tick') {
      this.localReviveProgress = ev.progress;
      if (ev.completed && this.localDowned) {
        this.localDowned = false;
        this.localReviveProgress = 0;
        this.player.hp = Math.round(this.player.maxHp * 0.65);
        this.player.shield = this.player.maxShield;
        this.player.invulnTimer = 2.0;
        sound.powerup('cryo');
        this.showCallout(t(this.save.lang, 'REVIVED BY ALLY!', 'أنعشك صديقك!'), '#38bdf8');
      }
    } else if (ev.kind === 'pickup_claim' && this.coopRole === 'host') {
      for (let i = this.pickups.length - 1; i >= 0; i--) {
        if (Math.hypot(this.pickups[i].x - ev.x, this.pickups[i].y - ev.y) < 60) {
          this.pickups.splice(i, 1);
          break;
        }
      }
    }
  }

  private applyHostWorldSnapshot(w: NetWorldSnapshot) {
    this.coopGuestSpawnLeft = w.spawnLeft;
    this.coopGuestWave = w.wave;
    this.coopGuestTotalWaves = w.totalWaves;
    this.overdriveTimer = w.overdrive;
    this.cryoTimer = w.cryo;
    this.doubleCashTimer = w.doublecash;

    if (w.heliActive && !this.heliEvac.active) {
      this.heliEvac = {
        active: true,
        timeLeft: w.heliTimeLeft,
        totalTime: w.heliTotalTime,
        scrollOffset: w.heliScroll,
        rotorAngle: 0,
        rotorSoundCd: 0.05,
        supplyDropCd: 99,
        nextCityEn: w.heliNextEn,
        nextCityAr: w.heliNextAr,
        bossSpawned: false,
        bankAngle: 0,
      };
      this.obstacles = [];
      this.props = [];
      this.decals = [];
      this.windStreaks = [];
      for (let i = 0; i < 32; i++) {
        this.windStreaks.push({
          x: Math.random() * this.viewW,
          y: Math.random() * this.viewH,
          len: 28 + Math.random() * 58,
          spd: 520 + Math.random() * 340,
          alpha: 0.12 + Math.random() * 0.22,
        });
      }
      sound.heliEvacHorn();
    } else if (w.heliActive) {
      this.heliEvac.timeLeft = w.heliTimeLeft;
      this.heliEvac.totalTime = w.heliTotalTime;
      this.heliEvac.scrollOffset = w.heliScroll;
      this.heliEvac.nextCityEn = w.heliNextEn;
      this.heliEvac.nextCityAr = w.heliNextAr;
    } else if (!w.heliActive && this.heliEvac.active) {
      this.heliEvac.active = false;
      this.windStreaks = [];
    }

    // Reconcile zombies cleanly by ID with smooth position blend
    const seenIds = new Set<number>();
    const existingById = new Map(this.zombies.map((z) => [z.id, z]));
    const nextZombies: Zombie[] = [];
    for (const nz of w.zombies) {
      seenIds.add(nz.id);
      const ex = existingById.get(nz.id);
      if (ex) {
        ex.x += (nz.x - ex.x) * 0.55;
        ex.y += (nz.y - ex.y) * 0.55;
        ex.angle = nz.a;
        ex.hp = nz.hp;
        ex.maxHp = nz.mhp;
        ex.state = nz.s as Zombie['state'];
        ex.hitFlash = Math.max(ex.hitFlash, nz.hf);
        ex.bossPhase = nz.bp;
        ex.bossName = nz.bn;
        nextZombies.push(ex);
      } else {
        nextZombies.push({
          id: nz.id,
          type: nz.t,
          x: nz.x,
          y: nz.y,
          vx: 0,
          vy: 0,
          radius: nz.r,
          hp: nz.hp,
          maxHp: nz.mhp,
          speed: 110,
          damage: 14,
          angle: nz.a,
          animPhase: Math.random() * 6,
          hitFlash: nz.hf,
          attackCd: 0.5,
          specialCd: 2,
          state: nz.s as Zombie['state'],
          stateTimer: 0,
          chargeDirX: 0,
          chargeDirY: 0,
          beepTimer: 0.25,
          cashValue: 12,
          scoreValue: 25,
          bossPhase: nz.bp,
          bossName: nz.bn,
        });
      }
    }
    this.zombies = nextZombies;

    // Sync props destruction state
    for (const np of w.props) {
      const local = this.props.find((p) => p.id === np.id);
      if (local) {
        local.hp = np.hp;
        if (np.d && !local.destroyed) {
          local.destroyed = true;
        }
      }
    }

    // Sync pickups
    this.pickups = w.pickups.slice(0, 48).map((pk) => ({
      x: pk.x,
      y: pk.y,
      vx: 0,
      vy: 0,
      kind: pk.k as Pickup['kind'],
      value: pk.v,
      life: 14,
      bob: this.time * 4,
      magnetized: false,
    }));
  }

  private buildHostWorldSnapshot(): NetWorldSnapshot {
    const stageCfg = STAGES[this.stageIndex - 1];
    return {
      stage: this.stageIndex,
      theme: this.theme,
      wave: this.waveIndex + 1,
      totalWaves: stageCfg.waves.length,
      spawnLeft: this.spawnQueue.length,
      mode: this.mode,
      zombies: this.zombies.slice(0, 48).map((z) => ({
        id: z.id,
        t: z.type,
        x: Math.round(z.x),
        y: Math.round(z.y),
        a: Number(z.angle.toFixed(2)),
        hp: Math.max(0, Math.ceil(z.hp)),
        mhp: z.maxHp,
        r: z.radius,
        s: z.state,
        hf: Number(z.hitFlash.toFixed(2)),
        bp: z.bossPhase,
        bn: z.bossName,
      })),
      props: this.props.map((p) => ({
        id: p.id,
        x: Math.round(p.x),
        y: Math.round(p.y),
        hp: Math.max(0, Math.ceil(p.hp)),
        d: p.destroyed,
      })),
      pickups: this.pickups.slice(0, 36).map((pk) => ({
        x: Math.round(pk.x),
        y: Math.round(pk.y),
        k: pk.kind,
        v: pk.value,
      })),
      heliActive: this.heliEvac.active,
      heliTimeLeft: Number(this.heliEvac.timeLeft.toFixed(1)),
      heliTotalTime: this.heliEvac.totalTime,
      heliScroll: Math.round(this.heliEvac.scrollOffset),
      heliNextEn: this.heliEvac.nextCityEn,
      heliNextAr: this.heliEvac.nextCityAr,
      overdrive: Number(this.overdriveTimer.toFixed(1)),
      cryo: Number(this.cryoTimer.toFixed(1)),
      doublecash: Number(this.doubleCashTimer.toFixed(1)),
    };
  }

  private getLocalPlayerNetState(): RemotePlayerState {
    const p = this.player;
    return {
      id: coopClient.playerId || 'local',
      name: this.coopRole === 'host' ? 'P1' : 'P2',
      role: this.coopRole === 'host' ? 'host' : 'guest',
      x: Math.round(p.x),
      y: Math.round(p.y),
      angle: Number(p.angle.toFixed(2)),
      weapon: this.save.equippedWeapon,
      hp: Math.ceil(p.hp),
      maxHp: p.maxHp,
      shield: Math.ceil(p.shield),
      maxShield: p.maxShield,
      reloading: p.reloading,
      dashTimer: Number(p.dashTimer.toFixed(2)),
      animPhase: Number(p.animPhase.toFixed(2)),
      hitFlash: Number(p.hitFlash.toFixed(2)),
      muzzleFlash: Number(p.muzzleFlash.toFixed(2)),
      downed: this.localDowned,
      reviveProgress: Number(this.localReviveProgress.toFixed(2)),
      kills: this.stageKills,
      score: this.score,
    };
  }

  public startStage(stageNum: number) {
    sound.unlock();
    this.resetInputState();
    const clamped = Math.max(1, Math.min(MAX_STAGE, stageNum));
    const stageCfg = STAGES[clamped - 1];
    this.stageIndex = clamped;
    this.save.currentStage = clamped;
    this.localDowned = false;
    this.localReviveProgress = 0;
    this.coopGuestSpawnLeft = 0;
    this.coopGuestWave = 1;
    this.coopGuestTotalWaves = stageCfg.waves.length;
    this.commitSave();

    this.theme = stageCfg.theme;
    this.groundCanvas = getGroundCanvas(stageCfg.theme, clamped);
    this.obstacles = generateObstacles(stageCfg.theme, clamped);

    this.resetPools();
    this.spawnProps(stageCfg.barrelCount, stageCfg.crateCount, stageCfg.toxicBarrels);

    // Reset player stats from save
    const maxHp = getPlayerMaxHp(this.save.upgrades);
    const maxShield = getPlayerMaxShield(this.save.upgrades);
    // Offset spawn slightly in Co-op so Host & Guest don't stack on top of each other
    const coopOffset = this.coopRole === 'host' ? -46 : this.coopRole === 'guest' ? 46 : 0;
    this.player.x = WORLD_WIDTH / 2 + coopOffset;
    this.player.y = WORLD_HEIGHT / 2;
    this.player.vx = 0;
    this.player.vy = 0;
    this.player.hp = maxHp;
    this.player.maxHp = maxHp;
    this.player.shield = maxShield;
    this.player.maxShield = maxShield;
    this.player.shieldRegenDelay = 0;
    this.player.hitFlash = 0;
    this.player.invulnTimer = 0.6;
    this.player.dashTimer = 0;
    this.player.dashCd = 0;
    this.player.fireCd = 0;
    this.player.reloading = false;
    this.player.reloadTimer = 0;
    this.player.recoilOffset = 0;
    this.player.muzzleFlash = 0;
    this.afterimages = [];

    // Ensure full magazines on stage start
    for (const wid of WEAPON_ORDER) {
      const stats = getWeaponStats(wid, this.save.weaponLevels[wid]);
      this.weaponAmmo[wid] = stats.magSize;
    }

    // Center camera
    this.camX = this.player.x;
    this.camY = this.player.y;
    this.shakeMag = 0;
    this.hitStop = 0;
    this.damageVignette = 0;
    this.flashOverlay = 0;

    // Reset run counters
    this.score = 0;
    this.stageKills = 0;
    this.stageHeadshots = 0;
    this.stageCashEarned = 0;
    this.combo = 0;
    this.comboTimer = 0;
    this.bestCombo = 0;
    this.reviveUsed = false;
    this.heliEvac.active = false;
    this.heliEvac.timeLeft = 0;
    this.heliEvac.scrollOffset = 0;
    this.heliEvac.bossSpawned = false;
    this.windStreaks = [];

    // Begin Wave 1
    this.waveIndex = 0;
    this.beginWave();
    this.mode = 'PLAYING';
    this.lastTime = performance.now();
    this.emitHud();
  }

  public switchWeapon(id: WeaponId) {
    if (!this.save.ownedWeapons.includes(id)) return;
    if (this.save.equippedWeapon === id) {
      // Tapping the already equipped weapon reloads directly
      this.triggerReload();
      return;
    }
    this.save.equippedWeapon = id;
    this.player.reloading = false;
    this.player.reloadTimer = 0;
    this.player.fireCd = 0.14;
    sound.reload(true);
    this.commitSave();
    this.emitHud();
  }

  public buyOrEquipWeapon(id: WeaponId): boolean {
    sound.unlock();
    const w = WEAPONS[id];
    if (this.save.ownedWeapons.includes(id)) {
      this.save.equippedWeapon = id;
      this.player.reloading = false;
      this.player.reloadTimer = 0;
      sound.reload(true);
      this.commitSave();
      this.emitHud();
      return false;
    }
    if (this.save.cash < w.price) return false;
    this.save.cash -= w.price;
    this.save.ownedWeapons.push(id);
    this.save.equippedWeapon = id;
    const stats = getWeaponStats(id, this.save.weaponLevels[id]);
    this.weaponAmmo[id] = stats.magSize;
    sound.buy();
    this.commitSave();
    this.emitHud();
    return true;
  }

  public upgradeWeapon(id: WeaponId) {
    sound.unlock();
    if (!this.save.ownedWeapons.includes(id)) return;
    const curLv = this.save.weaponLevels[id] || 1;
    if (curLv >= WEAPONS[id].maxLevel) return;
    const stats = getWeaponStats(id, curLv);
    if (this.save.cash < stats.upgradeCost) return;
    this.save.cash -= stats.upgradeCost;
    this.save.weaponLevels[id] = curLv + 1;
    const newStats = getWeaponStats(id, curLv + 1);
    this.weaponAmmo[id] = newStats.magSize;
    sound.buy();
    this.commitSave();
    this.emitHud();
  }

  public buyUpgrade(id: UpgradeId) {
    sound.unlock();
    const cfg = UPGRADES.find((u) => u.id === id)!;
    const curLv = this.save.upgrades[id] || 0;
    if (curLv >= cfg.maxLevel) return;
    const cost = getUpgradeCost(id, curLv);
    if (this.save.cash < cost) return;
    this.save.cash -= cost;
    this.save.upgrades[id] = curLv + 1;
    if (id === 'grenadeCap') {
      this.save.grenades = Math.min(getPlayerMaxGrenades(this.save.upgrades), this.save.grenades + 1);
    }
    sound.buy();
    this.commitSave();
    this.emitHud();
  }

  public buyGrenade() {
    sound.unlock();
    const maxG = getPlayerMaxGrenades(this.save.upgrades);
    if (this.save.grenades >= maxG || this.save.cash < GRENADE_REFILL_COST) return;
    this.save.cash -= GRENADE_REFILL_COST;
    this.save.grenades += 1;
    sound.pickup('grenade');
    this.commitSave();
    this.emitHud();
  }

  public buyMedkit() {
    sound.unlock();
    if (this.save.medkits >= MAX_MEDKITS || this.save.cash < MEDKIT_COST) return;
    this.save.cash -= MEDKIT_COST;
    this.save.medkits += 1;
    sound.pickup('medkit');
    this.commitSave();
    this.emitHud();
  }

  public buyOrUpgradeDrone() {
    sound.unlock();
    if (this.save.droneLevel >= MAX_DRONE_LEVEL) return;
    const cost = getDroneCost(this.save.droneLevel);
    if (this.save.cash < cost) return;
    this.save.cash -= cost;
    this.save.droneLevel += 1;
    sound.buy();
    this.commitSave();
    this.emitHud();
  }

  public buyTurret() {
    sound.unlock();
    if (this.save.turrets >= MAX_TURRETS || this.save.cash < TURRET_COST) return;
    this.save.cash -= TURRET_COST;
    this.save.turrets += 1;
    sound.turretDeploy();
    this.commitSave();
    this.emitHud();
  }

  public triggerTurret() {
    if (this.mode !== 'PLAYING' || this.save.turrets <= 0) return;
    this.save.turrets -= 1;
    this.commitSave();
    const tx = Math.max(64, Math.min(WORLD_WIDTH - 64, this.player.x + Math.cos(this.player.angle) * 44));
    const ty = Math.max(64, Math.min(WORLD_HEIGHT - 64, this.player.y + Math.sin(this.player.angle) * 44));
    this.turrets.push({
      id: this.nextEntityId++,
      x: tx,
      y: ty,
      angle: this.player.angle,
      life: 18,
      maxLife: 18,
      fireCd: 0.25,
      muzzleFlash: 0,
      damage: 24 + this.stageIndex * 4,
    });
    sound.turretDeploy();
    this.shockwaves.push({ x: tx, y: ty, r: 8, maxR: 52, life: 0.28, maxLife: 0.28, color: '#f59e0b' });
    this.addFloatingText(tx, ty - 28, t(this.save.lang, 'TURRET ACTIVE', 'تم نشر المدفع!'), '#fbbf24', 1.1);
    if (this.coopRole !== 'solo') {
      coopClient.sendPlayerEvent({
        kind: 'turret',
        x: tx,
        y: ty,
        angle: this.player.angle,
        damage: 24 + this.stageIndex * 4,
      });
    }
    this.emitHud();
  }

  public triggerReload() {
    if (this.mode !== 'PLAYING' || this.player.reloading) return;
    const wid = this.save.equippedWeapon;
    const stats = getWeaponStats(wid, this.save.weaponLevels[wid]);
    if (this.weaponAmmo[wid] >= stats.magSize) return;
    this.player.reloading = true;
    this.player.reloadDuration = stats.reloadTime;
    this.player.reloadTimer = stats.reloadTime;
    sound.reload(false);
    if (this.coopRole !== 'solo') {
      coopClient.sendPlayerEvent({ kind: 'reload' });
    }
    this.emitHud();
  }

  public triggerDash() {
    if (this.mode !== 'PLAYING' || this.player.dashCd > 0 || this.player.dashTimer > 0) return;
    let dx = 0;
    let dy = 0;
    if (this.moveStick.active) {
      dx = this.moveStick.dx;
      dy = this.moveStick.dy;
    } else {
      if (this.keys.has('w') || this.keys.has('arrowup')) dy -= 1;
      if (this.keys.has('s') || this.keys.has('arrowdown')) dy += 1;
      if (this.keys.has('a') || this.keys.has('arrowleft')) dx -= 1;
      if (this.keys.has('d') || this.keys.has('arrowright')) dx += 1;
    }
    const len = Math.hypot(dx, dy);
    if (len < 0.1) {
      dx = Math.cos(this.player.angle);
      dy = Math.sin(this.player.angle);
    } else {
      dx /= len;
      dy /= len;
    }
    this.player.dashDirX = dx;
    this.player.dashDirY = dy;
    this.player.dashTimer = 0.19;
    this.player.invulnTimer = Math.max(this.player.invulnTimer, 0.25);
    this.player.dashCd = 2.0;
    sound.dash();
    if (this.coopRole !== 'solo') {
      coopClient.sendPlayerEvent({ kind: 'dash', x: this.player.x, y: this.player.y });
    }
    for (let i = 0; i < 10; i++) {
      this.spawnParticle(
        this.player.x,
        this.player.y + 8,
        -dx * (60 + Math.random() * 90) + (Math.random() - 0.5) * 60,
        -dy * (60 + Math.random() * 90) + (Math.random() - 0.5) * 60,
        5 + Math.random() * 5,
        'rgba(220,210,195,0.6)',
        0.35,
        'smoke'
      );
    }
  }

  public setGrenadeAiming(active: boolean, dragDx = 0, dragDy = 0) {
    if (this.mode !== 'PLAYING' || this.save.grenades <= 0) {
      this.grenadeAiming = false;
      this.grenadeAimDragX = 0;
      this.grenadeAimDragY = 0;
      return;
    }
    this.grenadeAiming = active;
    this.grenadeAimDragX = dragDx;
    this.grenadeAimDragY = dragDy;
  }

  private computeGrenadeThrowParams(): {
    angle: number;
    speed: number;
    vz: number;
    targetX: number;
    targetY: number;
  } {
    const p = this.player;
    const gravity = 780;
    let angle = p.angle;
    let targetDist = 290;

    if (Math.hypot(this.grenadeAimDragX, this.grenadeAimDragY) > 0.18) {
      angle = Math.atan2(this.grenadeAimDragY, this.grenadeAimDragX);
      const dragMag = Math.min(1, Math.hypot(this.grenadeAimDragX, this.grenadeAimDragY));
      targetDist = 175 + dragMag * 265;
    } else if (this.hasMouseMoved && !this.isTouchActive) {
      const wm = this.screenToWorld(this.mouseX, this.mouseY);
      angle = Math.atan2(wm.y - p.y, wm.x - p.x);
      targetDist = Math.max(150, Math.min(430, Math.hypot(wm.x - p.x, wm.y - p.y)));
    } else if (this.assistedTarget && this.zombies.includes(this.assistedTarget)) {
      angle = Math.atan2(this.assistedTarget.y - p.y, this.assistedTarget.x - p.x);
      targetDist = Math.max(150, Math.min(420, Math.hypot(this.assistedTarget.x - p.x, this.assistedTarget.y - p.y)));
    } else if (this.zombies.length > 0) {
      // Find nearest zombie cluster in forward direction
      let bestScore = Infinity;
      for (const z of this.zombies) {
        const d = Math.hypot(z.x - p.x, z.y - p.y);
        if (d < 100 || d > 470) continue;
        let diff = Math.atan2(z.y - p.y, z.x - p.x) - p.angle;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        const sc = Math.abs(diff) * 260 + d * 0.55;
        if (sc < bestScore) {
          bestScore = sc;
          angle = Math.atan2(z.y - p.y, z.x - p.x);
          targetDist = Math.max(150, Math.min(420, d));
        }
      }
    }

    const vz = 315;
    const flightTime = (2 * vz) / gravity; // ~0.81s crisp arc to first bounce
    const speed = targetDist / (flightTime * 1.18);
    const targetX = Math.max(60, Math.min(WORLD_WIDTH - 60, p.x + Math.cos(angle) * targetDist));
    const targetY = Math.max(60, Math.min(WORLD_HEIGHT - 60, p.y + Math.sin(angle) * targetDist));
    return { angle, speed, vz, targetX, targetY };
  }

  public triggerGrenade() {
    if (this.mode !== 'PLAYING' || this.save.grenades <= 0) return;
    const params = this.computeGrenadeThrowParams();
    this.grenadeAiming = false;
    this.grenadeAimDragX = 0;
    this.grenadeAimDragY = 0;
    this.save.grenades -= 1;
    this.commitSave();
    const gx = this.player.x + Math.cos(params.angle) * 22;
    const gy = this.player.y + Math.sin(params.angle) * 22;
    const gvx = Math.cos(params.angle) * params.speed;
    const gvy = Math.sin(params.angle) * params.speed;
    const gDamage = 280 + this.stageIndex * 22;
    this.grenades.push({
      x: gx,
      y: gy,
      z: 22,
      vx: gvx,
      vy: gvy,
      vz: params.vz,
      angle: params.angle,
      vAngle: 12,
      fuse: 1.35,
      maxFuse: 1.35,
      radius: 182,
      damage: this.coopRole === 'guest' ? 0 : gDamage,
      beepCd: 0.28,
      hasBounced: false,
    });
    if (this.coopRole !== 'solo') {
      coopClient.sendPlayerEvent({
        kind: 'grenade',
        x: gx,
        y: gy,
        vx: gvx,
        vy: gvy,
        vz: params.vz,
        angle: params.angle,
        radius: 182,
        damage: gDamage,
      });
    }
    sound.throwGrenade();
    this.emitHud();
  }

  public triggerMedkit() {
    if (this.mode !== 'PLAYING' || this.save.medkits <= 0) return;
    if (this.player.hp >= this.player.maxHp) return;
    this.save.medkits -= 1;
    this.commitSave();
    const healAmt = Math.round(this.player.maxHp * 0.52);
    this.player.hp = Math.min(this.player.maxHp, this.player.hp + healAmt);
    this.addFloatingText(this.player.x, this.player.y - 34, `+${healAmt} HP`, '#4ade80', 1.25);
    sound.pickup('medkit');
    for (let i = 0; i < 14; i++) {
      const a = Math.random() * Math.PI * 2;
      this.spawnParticle(
        this.player.x + Math.cos(a) * 14,
        this.player.y + Math.sin(a) * 14,
        Math.cos(a) * 55,
        Math.sin(a) * 55 - 40,
        4 + Math.random() * 3,
        '#4ade80',
        0.55,
        'dot'
      );
    }
    this.emitHud();
  }

  // ===== Setup Helpers =====

  private commitSave() {
    persistSave(this.save);
    this.onSaveUpdate({ ...this.save });
  }

  private resetPools() {
    this.zombies = [];
    this.grenades = [];
    this.puddles = [];
    this.pickups = [];
    this.decals = [];
    this.shells = [];
    this.texts = [];
    this.turrets = [];
    this.shockwaves = [];
    this.afterimages = [];
    this.spawnQueue = [];
    this.waveWarning = false;
    this.waveDelay = 0;
    this.activeBossName = '';
    this.banner = null;
    this.callout = null;
    this.heliEvac.active = false;
    this.heliEvac.timeLeft = 0;
    this.heliEvac.scrollOffset = 0;
    this.heliEvac.bossSpawned = false;
    this.heliEvac.bankAngle = 0;
    this.windStreaks = [];
    this.overdriveTimer = 0;
    this.cryoTimer = 0;
    this.doubleCashTimer = 0;
    this.drone.x = WORLD_WIDTH / 2 + 52;
    this.drone.y = WORLD_HEIGHT / 2 - 42;
    this.drone.fireCd = 0.2;
    this.particleCursor = 0;
    for (const b of this.bullets) b.active = false;
    for (const p of this.particles) p.active = false;
  }

  private setupMenuScene() {
    this.theme = 'highway';
    this.groundCanvas = getGroundCanvas('highway', 1);
    this.obstacles = generateObstacles('highway', 1);
    this.resetPools();
    this.spawnProps(4, 3, false);
    this.player.x = WORLD_WIDTH / 2;
    this.player.y = WORLD_HEIGHT / 2;
    this.player.angle = -0.25;
    for (let i = 0; i < 20; i++) {
      const type: ZombieType =
        i === 4
          ? 'riot'
          : i === 9
            ? 'leaper'
            : i === 11
              ? 'stalker'
              : i === 13
                ? 'medic'
                : i === 15
                  ? 'juggernaut'
                  : i === 17
                    ? 'phantom'
                    : i % 7 === 0
                      ? 'brute'
                      : i % 5 === 0
                        ? 'runner'
                        : i % 6 === 0
                          ? 'exploder'
                          : 'walker';
      this.spawnZombie(type, true);
    }
  }

  private spawnProps(barrelCount: number, crateCount: number, toxic: boolean) {
    this.props = [];
    const tryPlace = (minDistFromCenter: number): { x: number; y: number } | null => {
      for (let k = 0; k < 40; k++) {
        const x = 140 + Math.random() * (WORLD_WIDTH - 280);
        const y = 130 + Math.random() * (WORLD_HEIGHT - 260);
        if (Math.hypot(x - WORLD_WIDTH / 2, y - WORLD_HEIGHT / 2) < minDistFromCenter) continue;
        if (this.obstacles.some((o) => x > o.x - 42 && x < o.x + o.w + 42 && y > o.y - 42 && y < o.y + o.h + 42))
          continue;
        if (this.props.some((p) => Math.hypot(x - p.x, y - p.y) < 115)) continue;
        return { x, y };
      }
      return null;
    };

    for (let i = 0; i < barrelCount; i++) {
      const pos = tryPlace(180);
      if (!pos) continue;
      this.props.push({
        id: this.nextEntityId++,
        x: pos.x,
        y: pos.y,
        radius: 19,
        hp: 40,
        maxHp: 40,
        kind: toxic && i % 2 === 0 ? 'toxic' : 'fuel',
        hitFlash: 0,
        destroyed: false,
      });
    }
    for (let i = 0; i < crateCount; i++) {
      const pos = tryPlace(210);
      if (!pos) continue;
      this.props.push({
        id: this.nextEntityId++,
        x: pos.x,
        y: pos.y,
        radius: 21,
        hp: 55,
        maxHp: 55,
        kind: 'crate',
        hitFlash: 0,
        destroyed: false,
      });
    }
  }

  private beginWave() {
    const stageCfg = STAGES[this.stageIndex - 1];
    const waveCfg = stageCfg.waves[this.waveIndex];
    this.spawnQueue = [];

    const types: ZombieType[] = [
      'walker',
      'runner',
      'brute',
      'spitter',
      'exploder',
      'leaper',
      'riot',
      'stalker',
      'medic',
      'juggernaut',
      'phantom',
    ];
    // Co-op Online Mode is noticeably harder (+35% zombie wave size!)
    const countMult = this.coopRole !== 'solo' ? 1.35 : 1;
    for (const tp of types) {
      const baseCount = waveCfg.counts[tp] || 0;
      const count = baseCount > 0 ? Math.max(1, Math.round(baseCount * countMult)) : 0;
      for (let i = 0; i < count; i++) this.spawnQueue.push(tp);
    }
    // Shuffle non-boss queue
    for (let i = this.spawnQueue.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [this.spawnQueue[i], this.spawnQueue[j]] = [this.spawnQueue[j], this.spawnQueue[i]];
    }

    // Put boss near start of queue so it makes a dramatic entrance
    if (waveCfg.counts.boss) {
      this.activeBossName =
        this.save.lang === 'ar'
          ? waveCfg.bossNameAr || waveCfg.bossName || 'BOSS'
          : waveCfg.bossName || 'BOSS';
      this.spawnQueue.splice(Math.min(2, this.spawnQueue.length), 0, 'boss');
      this.waveWarning = true;
      sound.waveHorn(true);
      this.showBanner(
        t(this.save.lang, UI_TEXT.bossWave.en, UI_TEXT.bossWave.ar),
        this.activeBossName,
        '#ef4444'
      );
    } else if (this.waveIndex === 0 && (this.stageIndex === 4 || this.stageIndex === 6 || this.stageIndex === 11 || this.stageIndex === 16 || this.stageIndex === 21 || this.stageIndex === 26)) {
      const introMap: Record<number, { en: string; ar: string; color: string }> = {
        4: { en: 'LEAPER · Fast pouncer', ar: 'القافز · ينقض عليك بسرعة', color: '#c084fc' },
        6: { en: 'RIOT SHIELD · Flank or use explosives', ar: 'مدرّع الشغب · يصدّ الرصاص من الأمام', color: '#7dd3fc' },
        11: { en: 'SHADOW STALKER · Stealth ambusher', ar: 'الشبح المتسلّل · يتخفى ثم ينقض', color: '#a78bfa' },
        16: { en: 'BIO-HEALER · Kill it first!', ar: 'المُعالِج السام · اقتله أولاً!', color: '#34d399' },
        21: { en: 'JUGGERNAUT · Armored shockwave slam', ar: 'العملاق المدرّع · درع ثقيل وصدمة أرضية', color: '#fb923c' },
        26: { en: 'VOID PHANTOM · Triple barrage & summons', ar: 'شبح الفراغ · 3 طلقات ويستدعي عدائين', color: '#f472b6' },
      };
      const info = introMap[this.stageIndex];
      this.waveWarning = true;
      sound.waveHorn(true);
      this.showBanner(
        t(this.save.lang, 'NEW THREAT!', 'تهديد جديد!'),
        t(this.save.lang, info.en, info.ar),
        info.color
      );
    } else if (waveCfg.hordeBurst) {
      this.waveWarning = true;
      sound.waveHorn(false);
      this.showBanner(
        t(this.save.lang, UI_TEXT.hordeWave.en, UI_TEXT.hordeWave.ar),
        `${t(this.save.lang, UI_TEXT.wave.en, UI_TEXT.wave.ar)} ${this.waveIndex + 1}/${stageCfg.waves.length}`,
        '#f59e0b'
      );
    } else {
      this.waveWarning = false;
      sound.waveHorn(false);
      this.showBanner(
        `${t(this.save.lang, UI_TEXT.wave.en, UI_TEXT.wave.ar)} ${this.waveIndex + 1}`,
        `${stageCfg.waves.length > 1 ? `${this.waveIndex + 1} / ${stageCfg.waves.length}` : ''}`,
        '#f59e0b'
      );
    }

    this.spawnTimer = 0.6;
  }

  private showBanner(text: string, sub: string, color: string) {
    this.banner = { text, sub, color, timer: 2.35, id: this.bannerSeq++ };
  }

  private showCallout(text: string, color: string) {
    this.callout = { text, color, timer: 1.45, id: this.bannerSeq++ };
  }

  private spawnZombie(type: ZombieType, menuRoam = false) {
    const stageCfg = STAGES[this.stageIndex - 1];
    const side = Math.floor(Math.random() * 4);
    let x = 0;
    let y = 0;
    const pad = 54;
    if (menuRoam) {
      x = 120 + Math.random() * (WORLD_WIDTH - 240);
      y = 120 + Math.random() * (WORLD_HEIGHT - 240);
    } else if (side === 0) {
      x = pad + Math.random() * (WORLD_WIDTH - pad * 2);
      y = pad;
    } else if (side === 1) {
      x = WORLD_WIDTH - pad;
      y = pad + Math.random() * (WORLD_HEIGHT - pad * 2);
    } else if (side === 2) {
      x = pad + Math.random() * (WORLD_WIDTH - pad * 2);
      y = WORLD_HEIGHT - pad;
    } else {
      x = pad;
      y = pad + Math.random() * (WORLD_HEIGHT - pad * 2);
    }

    let hp = 56;
    let speed = 104;
    let radius = 18;
    let damage = 12;
    let cash = 12;
    let score = 20;

    switch (type) {
      case 'walker':
        hp = 58;
        speed = 118 + Math.random() * 18;
        radius = 18;
        damage = 13;
        cash = 9;
        score = 25;
        break;
      case 'runner':
        hp = 40;
        speed = 188 + Math.random() * 20;
        radius = 15;
        damage = 11;
        cash = 13;
        score = 40;
        break;
      case 'brute':
        hp = 248;
        speed = 88;
        radius = 29;
        damage = 28;
        cash = 28;
        score = 85;
        break;
      case 'spitter':
        hp = 76;
        speed = 100;
        radius = 18;
        damage = 15;
        cash = 21;
        score = 65;
        break;
      case 'exploder':
        hp = 70;
        speed = 134;
        radius = 22;
        damage = 38;
        cash = 22;
        score = 70;
        break;
      case 'leaper':
        hp = 62;
        speed = 162;
        radius = 16;
        damage = 19;
        cash = 19;
        score = 60;
        break;
      case 'riot':
        hp = 168;
        speed = 96;
        radius = 21;
        damage = 21;
        cash = 26;
        score = 75;
        break;
      case 'stalker':
        hp = 96;
        speed = 196 + Math.random() * 22;
        radius = 17;
        damage = 20;
        cash = 30;
        score = 95;
        break;
      case 'medic':
        hp = 155;
        speed = 112;
        radius = 20;
        damage = 14;
        cash = 38;
        score = 115;
        break;
      case 'juggernaut':
        hp = 420;
        speed = 82;
        radius = 31;
        damage = 34;
        cash = 52;
        score = 160;
        break;
      case 'phantom':
        hp = 215;
        speed = 108;
        radius = 22;
        damage = 22;
        cash = 60;
        score = 190;
        break;
      case 'boss':
        hp = 2200 + this.stageIndex * 340;
        speed = 122;
        radius = 46;
        damage = 42;
        cash = 310 + this.stageIndex * 24;
        score = 1800;
        break;
    }

    // Co-op Online difficulty boost: +45% zombie HP (+60% Boss HP) and +8% speed
    const coopHpMult = this.coopRole !== 'solo' ? (type === 'boss' ? 1.6 : 1.45) : 1;
    const coopSpdMult = this.coopRole !== 'solo' ? 1.08 : 1;
    const hpScaled = Math.round(hp * (type === 'boss' ? 1 : stageCfg.hpScale) * coopHpMult);
    const speedScaled = speed * (menuRoam ? 0.54 : stageCfg.speedScale) * coopSpdMult;
    const dmgScaled = Math.round(damage * (1 + (this.stageIndex - 1) * 0.032));

    this.zombies.push({
      id: this.nextEntityId++,
      type,
      x,
      y,
      vx: 0,
      vy: 0,
      radius,
      hp: hpScaled,
      maxHp: hpScaled,
      speed: speedScaled,
      damage: dmgScaled,
      angle: Math.random() * Math.PI * 2,
      animPhase: Math.random() * Math.PI * 2,
      hitFlash: 0,
      attackCd: 0.4,
      specialCd:
        type === 'boss'
          ? 3.5
          : type === 'medic'
            ? 3.2
            : type === 'phantom'
              ? 2.2
              : type === 'juggernaut'
                ? 3.8
                : type === 'stalker'
                  ? 1.4
                  : type === 'runner'
                    ? 2.5
                    : 1.8,
      state: 'chase',
      stateTimer: 0,
      chargeDirX: 0,
      chargeDirY: 0,
      beepTimer: 0.25,
      cashValue: cash,
      scoreValue: score,
      bossPhase: 1,
      bossName: type === 'boss' ? this.activeBossName : undefined,
    });
  }

  // ===== Main Loop =====

  private loop = (now: number) => {
    const rawDt = (now - this.lastTime) / 1000;
    this.lastTime = now;

    if (this.adPaused) {
      // Strictly freeze simulation (dt = 0) while any ad plays
      this.render();
      this.rafId = requestAnimationFrame(this.loop);
      return;
    }

    const dt = Math.min(Math.max(rawDt, 0.001), 0.05);

    this.time += dt;

    if (this.mode === 'MENU') {
      this.updateMenu(dt);
    } else if (this.mode === 'PLAYING') {
      if (this.hitStop > 0) {
        this.hitStop -= dt;
      } else {
        this.updatePlaying(dt);
      }
    } else if (this.shakeMag !== 0) {
      this.shakeMag = 0;
    }

    this.render();

    this.hudAccum += dt;
    if (this.hudAccum >= 0.075) {
      this.hudAccum = 0;
      this.emitHud();
    }

    this.rafId = requestAnimationFrame(this.loop);
  };

  private updateMenu(dt: number) {
    this.menuCamAngle += dt * 0.14;
    this.camX = WORLD_WIDTH / 2 + Math.cos(this.menuCamAngle) * 180;
    this.camY = WORLD_HEIGHT / 2 + Math.sin(this.menuCamAngle * 1.2) * 110;
    for (const z of this.zombies) {
      z.animPhase += dt * 4.5;
      z.angle += Math.sin(this.time * 0.6 + z.id) * dt * 0.7;
      z.x += Math.cos(z.angle) * z.speed * 0.45 * dt;
      z.y += Math.sin(z.angle) * z.speed * 0.45 * dt;
      if (z.x < 90 || z.x > WORLD_WIDTH - 90) z.angle = Math.PI - z.angle;
      if (z.y < 90 || z.y > WORLD_HEIGHT - 90) z.angle = -z.angle;
      this.resolveCircleObstacles(z);
    }
    this.updateParticles(dt);
  }

  private updatePlaying(dt: number) {
    // Decay juice timers
    this.shakeMag = Math.max(0, this.shakeMag - dt * 28);
    this.damageVignette = Math.max(0, this.damageVignette - dt * 2.2);
    this.flashOverlay = Math.max(0, this.flashOverlay - dt * 4.5);
    this.overdriveTimer = Math.max(0, this.overdriveTimer - dt);
    this.cryoTimer = Math.max(0, this.cryoTimer - dt);
    this.doubleCashTimer = Math.max(0, this.doubleCashTimer - dt);

    if (this.banner) {
      this.banner.timer -= dt;
      if (this.banner.timer <= 0) this.banner = null;
    }
    if (this.callout) {
      this.callout.timer -= dt;
      if (this.callout.timer <= 0) this.callout = null;
    }
    if (this.comboTimer > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) {
        this.combo = 0;
        this.comboTimer = 0;
      }
    }

    // Guest relies on Host for wave spawning & authoritative zombies, while running local movement/bullets/fx
    if (this.coopRole !== 'guest') {
      if (this.heliEvac.active) {
        this.updateHeliEvac(dt);
      } else {
        this.updateWaves(dt);
      }
    } else if (this.heliEvac.active) {
      this.heliEvac.rotorAngle += dt * 36;
      this.heliEvac.rotorSoundCd -= dt;
      if (this.heliEvac.rotorSoundCd <= 0) {
        sound.heliRotorTick(0.75);
        this.heliEvac.rotorSoundCd = 0.145;
      }
      for (const ws of this.windStreaks) {
        ws.y += ws.spd * dt;
        if (ws.y > this.viewH + 60) {
          ws.y = -ws.len - Math.random() * 120;
          ws.x = Math.random() * this.viewW;
        }
      }
    }

    if (!this.localDowned) {
      this.updatePlayer(dt);
    } else {
      this.player.vx = 0;
      this.player.vy = 0;
      this.player.hitFlash = Math.max(0, this.player.hitFlash - dt * 5);
    }

    // Smooth remote teammate interpolation & automatic revive when standing near downed ally
    if (this.coopRole !== 'solo' && this.remotePlayer && this.remoteTarget) {
      const rp = this.remotePlayer;
      rp.x += (this.remoteTarget.x - rp.x) * Math.min(1, dt * 14);
      rp.y += (this.remoteTarget.y - rp.y) * Math.min(1, dt * 14);
      rp.angle = this.remoteTarget.angle;
      rp.muzzleFlash = Math.max(0, rp.muzzleFlash - dt * 14);
      if (rp.downed && !this.localDowned) {
        const dAlly = Math.hypot(this.player.x - rp.x, this.player.y - rp.y);
        if (dAlly < 76) {
          rp.reviveProgress = Math.min(1, (rp.reviveProgress || 0) + dt * 0.55);
          coopClient.sendPlayerEvent({
            kind: 'revive_tick',
            progress: rp.reviveProgress,
            completed: rp.reviveProgress >= 1,
          });
          if (rp.reviveProgress >= 1) {
            rp.downed = false;
            rp.reviveProgress = 0;
            this.showCallout(t(this.save.lang, 'ALLY REVIVED!', 'تم إنعاش صديقك!'), '#38bdf8');
          }
        }
      }
    }

    for (const prop of this.props) {
      if (prop.hitFlash > 0) prop.hitFlash = Math.max(0, prop.hitFlash - dt * 7);
    }
    this.updateBullets(dt);

    // Diverse ambient zombie groans / snarls / screeches & low-HP heartbeat
    if (this.zombies.length > 0) {
      this.zombieGroanCd -= dt;
      if (this.zombieGroanCd <= 0) {
        const hasBoss = this.zombies.some((z) => z.type === 'boss');
        const hasFast = this.zombies.some((z) => z.type === 'runner' || z.type === 'leaper');
        const hasHeavy = this.zombies.some((z) => z.type === 'brute' || z.type === 'juggernaut' || z.type === 'riot');
        const r = Math.random();
        const variant =
          hasFast && r < 0.34 ? 'screech' : hasHeavy && r < 0.68 ? 'snarl' : 'groan';
        sound.zombieGroan(hasBoss && Math.random() < 0.42, variant);
        this.zombieGroanCd = 2.2 + Math.random() * 2.5;
      }
    }
    if (this.player.hp > 0 && this.player.hp < this.player.maxHp * 0.32) {
      this.heartbeatCd -= dt;
      if (this.heartbeatCd <= 0) {
        sound.heartbeat();
        this.heartbeatCd = this.player.hp < this.player.maxHp * 0.16 ? 0.62 : 0.95;
      }
    }
    this.updateGrenades(dt);
    this.updateDrone(dt);
    this.updateTurrets(dt);
    if (this.coopRole !== 'guest') {
      this.updateZombies(dt);
    } else {
      for (const z of this.zombies) {
        z.hitFlash = Math.max(0, z.hitFlash - dt * 6);
        z.animPhase += dt * 7.2;
      }
    }
    this.updatePuddles(dt);
    this.updatePickups(dt);
    this.updateParticles(dt);
    this.updateDecalsAndShells(dt);
    this.updateTextsAndShockwaves(dt);

    // Online Co-op network sync broadcast (throttled)
    if (this.coopRole !== 'solo') {
      this.coopPlayerSyncAccum += dt;
      if (this.coopPlayerSyncAccum >= 1 / NETWORK_CONFIG.playerSyncHz) {
        this.coopPlayerSyncAccum = 0;
        coopClient.sendPlayerState(this.getLocalPlayerNetState());
      }
      if (this.coopRole === 'host') {
        this.coopWorldSyncAccum += dt;
        if (this.coopWorldSyncAccum >= 1 / NETWORK_CONFIG.worldSyncHz) {
          this.coopWorldSyncAccum = 0;
          coopClient.sendHostWorld(this.buildHostWorldSnapshot());
        }
        // If both Host and Guest are downed, end the stage
        if (this.localDowned && this.remotePlayer && this.remotePlayer.downed) {
          this.triggerGameOverNow();
        }
      }
    }

    // Smooth camera following player + slight aim lead
    const lookAhead = this.heliEvac.active ? 32 : 58;
    const targetX = this.player.x + Math.cos(this.player.angle) * lookAhead;
    const targetY = this.player.y + Math.sin(this.player.angle) * lookAhead;
    const smooth = 1 - Math.exp(-7.5 * dt);
    this.camX += (targetX - this.camX) * smooth;
    this.camY += (targetY - this.camY) * smooth;
  }

  private startHeliEvac() {
    const duration =
      this.stageIndex >= 50
        ? 450
        : this.stageIndex >= 40
          ? 390
          : this.stageIndex >= 30
            ? 330
            : this.stageIndex >= 20
              ? 270
              : 180; // 3m (10), 4.5m (20), 5.5m (30), 6.5m (40), 7.5m (50)
    const nextCityEn =
      this.stageIndex === 10
        ? 'QUARANTINE HOSPITAL'
        : this.stageIndex === 20
          ? 'DEAD CITY CORE'
          : this.stageIndex === 30
            ? 'CURSED HARBOR'
            : this.stageIndex === 40
              ? 'ZERO BUNKER'
              : 'SAFE ZONE EXTRACTION';
    const nextCityAr =
      this.stageIndex === 10
        ? 'مستشفى الحجر الصحي'
        : this.stageIndex === 20
          ? 'قلب المدينة الميتة'
          : this.stageIndex === 30
            ? 'الميناء الملعون'
            : this.stageIndex === 40
              ? 'المخبأ الصفر'
              : 'منطقة الإخلاء الآمنة';

    this.heliEvac = {
      active: true,
      timeLeft: duration,
      totalTime: duration,
      scrollOffset: 0,
      rotorAngle: 0,
      rotorSoundCd: 0.05,
      supplyDropCd: 12,
      nextCityEn,
      nextCityAr,
      bossSpawned: false,
      bankAngle: 0,
    };

    // Clear ground obstacles so the helicopter flies freely overhead
    this.obstacles = [];
    this.props = [];
    this.puddles = [];
    this.decals = [];
    this.shells = [];
    this.turrets = [];
    this.zombies = [];
    this.grenades = [];
    this.spawnQueue = [];
    this.waveWarning = true;
    this.spawnTimer = 0.6;

    // Restore some hull HP & full shield for the evacuation run
    this.player.hp = Math.min(this.player.maxHp, this.player.hp + Math.round(this.player.maxHp * 0.45));
    this.player.shield = this.player.maxShield;
    this.player.invulnTimer = 2.0;
    this.player.x = WORLD_WIDTH / 2;
    this.player.y = WORLD_HEIGHT / 2;

    // Wind streaks for flight speed sensation
    this.windStreaks = [];
    for (let i = 0; i < 36; i++) {
      this.windStreaks.push({
        x: Math.random() * this.viewW,
        y: Math.random() * this.viewH,
        len: 28 + Math.random() * 58,
        spd: 520 + Math.random() * 340,
        alpha: 0.12 + Math.random() * 0.22,
      });
    }

    sound.heliEvacHorn();
    this.flashColor = '#fbbf24';
    this.flashOverlay = 0.28;
    this.showBanner(
      t(this.save.lang, 'HELI EVACUATION!', 'إخلاء بالهليكوبتر!'),
      t(this.save.lang, `DEFEND FOR ${Math.round(duration / 60 * 10) / 10} MIN · TO ${nextCityEn}`, `دافع أثناء الطيران نحو ${nextCityAr}`),
      '#fbbf24'
    );
    this.emitHud();
  }

  private updateHeliEvac(dt: number) {
    const h = this.heliEvac;
    h.timeLeft = Math.max(0, h.timeLeft - dt);
    h.scrollOffset = (h.scrollOffset + 340 * dt) % WORLD_HEIGHT;
    h.rotorAngle += dt * 36;
    const targetBank = Math.max(-0.22, Math.min(0.22, this.player.vx / 1100));
    h.bankAngle += (targetBank - h.bankAngle) * Math.min(1, dt * 8);

    // Subtle rhythmic rotor sound
    h.rotorSoundCd -= dt;
    if (h.rotorSoundCd <= 0) {
      sound.heliRotorTick(0.85);
      h.rotorSoundCd = 0.145;
    }

    // Wind streaks flying past
    for (const ws of this.windStreaks) {
      ws.y += ws.spd * dt;
      if (ws.y > this.viewH + 60) {
        ws.y = -ws.len - Math.random() * 120;
        ws.x = Math.random() * this.viewW;
      }
    }
    // Ground scorch/blood decals scroll smoothly beneath the flying helicopter
    for (let i = this.decals.length - 1; i >= 0; i--) {
      this.decals[i].y += 340 * dt;
      if (this.decals[i].y > WORLD_HEIGHT + 120) this.decals.splice(i, 1);
    }

    // Occasional air-drop supplies (grenades, medkits, buffs, big cash)
    h.supplyDropCd -= dt;
    if (h.supplyDropCd <= 0) {
      h.supplyDropCd = 13 + Math.random() * 6;
      const sx = 180 + Math.random() * (WORLD_WIDTH - 360);
      const sy = 150 + Math.random() * (WORLD_HEIGHT - 300);
      const kinds: Pickup['kind'][] = ['medkit', 'grenade', 'shield', 'overdrive', 'cryo', 'doublecash', 'bigcoin'];
      const pick = kinds[Math.floor(Math.random() * kinds.length)];
      this.spawnPickup(sx, sy, pick, pick === 'bigcoin' ? 60 : pick === 'shield' ? 30 : 1);
      this.showCallout(t(this.save.lang, 'AIR DROP!', 'إمداد جوي!'), '#38bdf8');
    }

    // Escalating aerial horde waves
    const progress = 1 - h.timeLeft / Math.max(1, h.totalTime);
    const maxOnScreen = Math.min(40, 14 + Math.floor(progress * 20) + (this.stageIndex >= 20 ? 4 : 0));
    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0 && this.zombies.length < maxOnScreen) {
      const interval = Math.max(0.28, 0.72 - progress * 0.34 - (this.stageIndex / 30) * 0.12);
      this.spawnTimer = interval;

      const r = Math.random();
      let type: ZombieType = 'walker';
      if (this.stageIndex >= 20 && r > 0.9) type = 'phantom';
      else if (this.stageIndex >= 20 && r > 0.82) type = 'juggernaut';
      else if (r > 0.74) type = 'spitter';
      else if (r > 0.62) type = 'leaper';
      else if (r > 0.52) type = 'exploder';
      else if (r > 0.42) type = 'brute';
      else if (r > 0.33) type = 'riot';
      else if (r > 0.16) type = 'runner';
      this.spawnZombie(type);
    }

    // Dramatic mini-boss ambush at ~65% flight progress
    if (!h.bossSpawned && progress >= 0.65) {
      h.bossSpawned = true;
      this.activeBossName = t(
        this.save.lang,
        this.stageIndex === 10
          ? 'SKY HUNTER'
          : this.stageIndex === 20
            ? 'PLAGUE WRAITH'
            : this.stageIndex === 30
              ? 'OMEGA CHASER'
              : this.stageIndex === 40
                ? 'STORM RAPTOR'
                : 'FALLOUT REAPER',
        this.stageIndex === 10
          ? 'صياد السماء'
          : this.stageIndex === 20
            ? 'طيف الطاعون'
            : this.stageIndex === 30
              ? 'مطارد أوميغا'
              : this.stageIndex === 40
                ? 'صقر العاصفة'
                : 'حاصد الإشعاع'
      );
      this.spawnZombie('boss');
      sound.waveHorn(true);
      this.showBanner(
        t(this.save.lang, 'INTERCEPTOR BOSS!', 'زعيم يعترض الطائرة!'),
        this.activeBossName,
        '#ef4444'
      );
    }

    // Finished evacuation timer!
    if (h.timeLeft <= 0) {
      h.active = false;
      const evacBonus = this.stageIndex * 55 + 200;
      this.save.cash += evacBonus;
      this.stageCashEarned += evacBonus;
      this.finishCurrentStage();
    }
  }

  private finishCurrentStage() {
    const stageCfg = STAGES[this.stageIndex - 1];
    const bonus = stageCfg.cashBonus;
    this.save.cash += bonus;
    this.stageCashEarned += bonus;
    if (this.score > this.save.highScore) this.save.highScore = this.score;
    if (this.stageIndex < MAX_STAGE && this.save.unlockedStage <= this.stageIndex) {
      this.save.unlockedStage = this.stageIndex + 1;
    }
    this.commitSave();
    sound.stageClear();
    const isVictory = this.stageIndex >= MAX_STAGE;
    this.mode = isVictory ? 'VICTORY' : 'STAGE_CLEAR';
    if (this.coopRole === 'host') {
      coopClient.reportGameResult(
        isVictory ? 'victory' : 'stage_clear',
        this.stageIndex,
        Math.min(MAX_STAGE, this.stageIndex + 1)
      );
    }
    this.resetInputState();
    this.shakeMag = 0;
    this.hitStop = 0;
    this.emitHud();
    this.onStageClear?.(this.stageIndex);
  }

  private updateWaves(dt: number) {
    const stageCfg = STAGES[this.stageIndex - 1];
    const waveCfg = stageCfg.waves[this.waveIndex];
    if (this.spawnQueue.length > 0) {
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0 && this.zombies.length < 38) {
        const nextType = this.spawnQueue.shift()!;
        this.spawnZombie(nextType);
        this.spawnTimer = waveCfg.spawnInterval * (0.85 + Math.random() * 0.3);
      }
    } else if (this.zombies.length === 0) {
      this.waveDelay += dt;
      if (this.waveDelay >= 1.1) {
        this.waveDelay = 0;
        if (this.waveIndex + 1 < stageCfg.waves.length) {
          this.waveIndex += 1;
          this.beginWave();
        } else if (this.stageIndex % 10 === 0 && !this.heliEvac.active) {
          // Every 10 stages (10, 20, 30): launch Helicopter Evacuation & Aerial Defense!
          this.startHeliEvac();
        } else {
          this.finishCurrentStage();
        }
      }
    }
  }

  private updatePlayer(dt: number) {
    const p = this.player;
    p.hitFlash = Math.max(0, p.hitFlash - dt * 5);
    p.invulnTimer = Math.max(0, p.invulnTimer - dt);
    p.dashCd = Math.max(0, p.dashCd - dt);
    p.fireCd = Math.max(0, p.fireCd - dt);
    p.recoilOffset = Math.max(0, p.recoilOffset - dt * 42);
    p.muzzleFlash = Math.max(0, p.muzzleFlash - dt * 16);

    // Shield regen after 5s without damage
    if (p.shieldRegenDelay > 0) {
      p.shieldRegenDelay -= dt;
    } else if (p.shield < p.maxShield) {
      p.shield = Math.min(p.maxShield, p.shield + dt * (6 + this.save.upgrades.shield * 2.4));
    }

    // Reloading
    if (p.reloading) {
      p.reloadTimer -= dt;
      if (p.reloadTimer <= 0) {
        p.reloading = false;
        const wid = this.save.equippedWeapon;
        this.weaponAmmo[wid] = getWeaponStats(wid, this.save.weaponLevels[wid]).magSize;
        sound.reload(true);
      }
    }

    // Movement
    let ix = 0;
    let iy = 0;
    if (this.moveStick.active) {
      ix = this.moveStick.dx;
      iy = this.moveStick.dy;
    } else {
      if (this.keys.has('w') || this.keys.has('arrowup')) iy -= 1;
      if (this.keys.has('s') || this.keys.has('arrowdown')) iy += 1;
      if (this.keys.has('a') || this.keys.has('arrowleft')) ix -= 1;
      if (this.keys.has('d') || this.keys.has('arrowright')) ix += 1;
      const l = Math.hypot(ix, iy);
      if (l > 1) {
        ix /= l;
        iy /= l;
      }
    }

    const wCfg = WEAPONS[this.save.equippedWeapon];
    const firingNow = this.isFiring();
    let speed = getPlayerSpeed(this.save.upgrades);
    if (firingNow && wCfg.moveSlowFactor) {
      speed *= wCfg.moveSlowFactor;
    }

    if (p.dashTimer > 0) {
      p.dashTimer -= dt;
      const dashSpeed = 760;
      p.vx = p.dashDirX * dashSpeed;
      p.vy = p.dashDirY * dashSpeed;
      if (Math.random() < 0.7) {
        this.afterimages.push({ x: p.x, y: p.y, angle: p.angle, life: 0.2 });
        if (this.afterimages.length > 18) this.afterimages.shift();
      }
    } else {
      p.vx = ix * speed;
      p.vy = iy * speed;
    }

    p.x += p.vx * dt;
    p.y += p.vy * dt;
    this.resolveCircleObstacles(p);

    const moving = Math.hypot(p.vx, p.vy) > 20;
    if (moving) {
      p.animPhase += dt * (p.dashTimer > 0 ? 18 : 11.5);
      this.footstepCd -= dt;
      if (this.footstepCd <= 0 && p.dashTimer <= 0) {
        sound.footstep(false);
        this.footstepCd = 0.28;
      }
    } else {
      this.footstepCd = 0.08;
    }

    for (let i = this.afterimages.length - 1; i >= 0; i--) {
      this.afterimages[i].life -= dt;
      if (this.afterimages[i].life <= 0) this.afterimages.splice(i, 1);
    }

    // Aiming with smart range-aware Aim Assist!
    this.assistedTarget = null;
    const weaponRange = WEAPONS[this.save.equippedWeapon].range;
    const lockMaxDist = Math.min(900, weaponRange * 1.05);
    const aimMag = Math.hypot(this.aimStick.dx, this.aimStick.dy);
    if (this.aimStick.active) {
      let bestTarget: Zombie | null = null;
      if (aimMag > 0.18 && this.zombies.length > 0) {
        // Directional cone aim assist (~27° cone, prioritizing close + aligned zombies)
        const baseAngle = Math.atan2(this.aimStick.dy, this.aimStick.dx);
        let bestScore = Infinity;
        for (const z of this.zombies) {
          const d = Math.hypot(z.x - p.x, z.y - p.y);
          if (d > lockMaxDist) continue;
          const za = Math.atan2(z.y - p.y, z.x - p.x);
          let diff = za - baseAngle;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          if (Math.abs(diff) < 0.48) {
            const score = Math.abs(diff) * 420 + d * 0.45;
            if (score < bestScore) {
              bestScore = score;
              bestTarget = z;
            }
          }
        }
        if (bestTarget) {
          const targetAngle = Math.atan2(bestTarget.y - p.y, bestTarget.x - p.x);
          p.angle = this.smoothAngleToward(p.angle, targetAngle, dt, 18);
          this.assistedTarget = bestTarget;
        } else {
          p.angle = this.smoothAngleToward(p.angle, baseAngle, dt, 24);
        }
      } else if (this.zombies.length > 0) {
        // Tap & hold right stick without dragging: auto-lock onto nearest zombie within weapon range
        let bestDist = lockMaxDist;
        for (const z of this.zombies) {
          const d = Math.hypot(z.x - p.x, z.y - p.y);
          if (d < bestDist) {
            bestDist = d;
            bestTarget = z;
          }
        }
        if (bestTarget) {
          const targetAngle = Math.atan2(bestTarget.y - p.y, bestTarget.x - p.x);
          p.angle = this.smoothAngleToward(p.angle, targetAngle, dt, 18);
          this.assistedTarget = bestTarget;
        }
      }
    } else if (this.hasMouseMoved && !this.isTouchActive) {
      const worldMouse = this.screenToWorld(this.mouseX, this.mouseY);
      const rawAngle = Math.atan2(worldMouse.y - p.y, worldMouse.x - p.x);
      let bestTarget: Zombie | null = null;
      if (this.zombies.length > 0) {
        let bestDiff = 0.14; // Subtle mouse magnetic assist (~8°)
        for (const z of this.zombies) {
          const d = Math.hypot(z.x - p.x, z.y - p.y);
          if (d > 820) continue;
          const za = Math.atan2(z.y - p.y, z.x - p.x);
          let diff = za - rawAngle;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          if (Math.abs(diff) < bestDiff) {
            bestDiff = Math.abs(diff);
            bestTarget = z;
          }
        }
      }
      if (bestTarget) {
        const targetAngle = Math.atan2(bestTarget.y - p.y, bestTarget.x - p.x);
        p.angle = this.smoothAngleToward(p.angle, targetAngle, dt, 24);
        this.assistedTarget = bestTarget;
      } else {
        p.angle = this.smoothAngleToward(p.angle, rawAngle, dt, 28);
      }
    } else if (this.zombies.length > 0 && moving) {
      // Face nearest nearby zombie while moving if not aiming
      let bestDist = 420;
      let nearest: Zombie | null = null;
      for (const z of this.zombies) {
        const d = Math.hypot(z.x - p.x, z.y - p.y);
        if (d < bestDist) {
          bestDist = d;
          nearest = z;
        }
      }
      const faceAngle = nearest
        ? Math.atan2(nearest.y - p.y, nearest.x - p.x)
        : Math.atan2(p.vy, p.vx);
      p.angle = this.smoothAngleToward(p.angle, faceAngle, dt, 14);
      this.assistedTarget = nearest;
    }

    // Firing
    if (firingNow && p.fireCd <= 0 && !p.reloading) {
      this.fireWeapon();
    }
  }

  private hasTargetInFiringLine(angle: number, range: number, coneRad = 0.42): number | null {
    const p = this.player;
    const maxD = Math.min(900, range * 1.05);
    let closest: number | null = null;

    for (const z of this.zombies) {
      const d = Math.hypot(z.x - p.x, z.y - p.y);
      if (d > maxD) continue;
      let diff = Math.atan2(z.y - p.y, z.x - p.x) - angle;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      if (Math.abs(diff) <= coneRad && (closest === null || d < closest)) {
        closest = d;
      }
    }

    for (const prop of this.props) {
      if (prop.destroyed) continue;
      const d = Math.hypot(prop.x - p.x, prop.y - p.y);
      if (d > maxD) continue;
      let diff = Math.atan2(prop.y - p.y, prop.x - p.x) - angle;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      if (Math.abs(diff) <= coneRad * 0.85 && (closest === null || d < closest)) {
        closest = d;
      }
    }

    return closest;
  }

  private smoothAngleToward(current: number, target: number, dt: number, speed: number): number {
    let diff = target - current;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    const t = 1 - Math.exp(-speed * dt);
    return current + diff * t;
  }

  private getWeaponBarrelTip(wid: WeaponId): { x: number; y: number; localX: number } {
    const p = this.player;
    // Matches the rendered weapon silhouette offset (rx, +7) in player-local space
    const localX =
      wid === 'rpg' ? 34 : wid === 'shotgun' || wid === 'ak47' ? 32 : wid === 'plasma' ? 28 : 23;
    const localY = 7;
    const cos = Math.cos(p.angle);
    const sin = Math.sin(p.angle);
    const effectiveX = localX - p.recoilOffset * 0.45;
    return {
      x: p.x + cos * effectiveX - sin * localY,
      y: p.y + sin * effectiveX + cos * localY,
      localX,
    };
  }

  private isFiring(): boolean {
    if (this.mode !== 'PLAYING' || this.adPaused) return false;
    if (this.aimStick.active) {
      const aimMag = Math.hypot(this.aimStick.dx, this.aimStick.dy);
      const range = WEAPONS[this.save.equippedWeapon].range;
      // Hold near center: only fire when auto-locked onto a zombie in range
      if (aimMag <= 0.18) {
        return this.assistedTarget !== null;
      }
      // Manual drag: fire when aimed at a zombie/barrel/crate, or deliberate stick push
      return (
        this.assistedTarget !== null ||
        this.hasTargetInFiringLine(this.player.angle, range) !== null ||
        aimMag > 0.78
      );
    }
    return this.mouseDown;
  }

  private fireWeapon() {
    if (this.mode !== 'PLAYING' || this.adPaused || this.player.hp <= 0) return;
    const wid = this.save.equippedWeapon;
    const cfg = WEAPONS[wid];
    const stats = getWeaponStats(wid, this.save.weaponLevels[wid]);
    const ammo = this.weaponAmmo[wid];
    if (ammo <= 0) {
      sound.dryFire();
      this.triggerReload();
      return;
    }

    this.weaponAmmo[wid] = ammo - 1;
    const rateMult = this.overdriveTimer > 0 ? 1.45 : 1;
    const shotInterval = 1 / (stats.fireRate * rateMult);
    // Consistent fire-rate cadence without carrying excessive negative debt
    this.player.fireCd = Math.max(0, this.player.fireCd) + shotInterval;
    this.player.recoilOffset = Math.min(8.5, cfg.recoil * 0.95);
    this.player.muzzleFlash = 1;
    this.player.muzzleAngle = this.player.angle;

    const barrel = this.getWeaponBarrelTip(wid);
    const mx = barrel.x;
    const my = barrel.y;

    for (let i = 0; i < cfg.pellets; i++) {
      const spreadOffset = (Math.random() - 0.5) * cfg.spread;
      const a = this.player.angle + spreadOffset;
      const isCrit = Math.random() < (wid === 'ak47' ? 0.22 : wid === 'pistol' ? 0.16 : 0.12);
      const dmg = Math.round(stats.damage * (isCrit ? 1.85 : 1));
      this.spawnBullet({
        x: mx,
        y: my,
        vx: Math.cos(a) * cfg.bulletSpeed,
        vy: Math.sin(a) * cfg.bulletSpeed,
        damage: dmg,
        knockback: cfg.knockback,
        radius: wid === 'rpg' ? 9 : wid === 'plasma' ? 6 : 4,
        maxLife: cfg.range / cfg.bulletSpeed,
        color: cfg.color,
        tracerColor: cfg.tracerColor,
        fromEnemy: false,
        weaponId: wid,
        explosiveRadius: cfg.explosiveRadius || 0,
        isCrit,
        pierce: wid === 'plasma' ? 1 : 0,
      });
    }

    // Shell casing
    if (cfg.shellType !== 'rocket') {
      const ejectAngle = this.player.angle + Math.PI * 0.55 + (Math.random() - 0.5) * 0.35;
      const ejectSpd = 85 + Math.random() * 55;
      this.shells.push({
        x: this.player.x + Math.cos(this.player.angle) * 8,
        y: this.player.y + Math.sin(this.player.angle) * 8,
        vx: Math.cos(ejectAngle) * ejectSpd,
        vy: Math.sin(ejectAngle) * ejectSpd,
        z: 16,
        vz: 90 + Math.random() * 45,
        angle: Math.random() * Math.PI * 2,
        vAngle: (Math.random() - 0.5) * 18,
        life: 3.4,
        kind: cfg.shellType,
      });
      if (this.shells.length > MAX_SHELLS) this.shells.shift();
    } else {
      // RPG backblast smoke
      for (let i = 0; i < 10; i++) {
        const ba = this.player.angle + Math.PI + (Math.random() - 0.5) * 0.65;
        this.spawnParticle(
          this.player.x + Math.cos(ba) * 16,
          this.player.y + Math.sin(ba) * 16,
          Math.cos(ba) * (70 + Math.random() * 90),
          Math.sin(ba) * (70 + Math.random() * 90),
          8 + Math.random() * 7,
          'rgba(200,190,180,0.65)',
          0.45,
          'smoke'
        );
      }
    }

    // Punchy recoil without excessive camera shake during sustained fire
    this.shakeMag = Math.max(this.shakeMag, Math.min(5.5, cfg.recoil * 0.42));
    sound.shoot(wid);

    if (this.coopRole !== 'solo') {
      coopClient.sendPlayerEvent({
        kind: 'shoot',
        weapon: wid,
        x: mx,
        y: my,
        angle: this.player.angle,
      });
    }

    if (this.weaponAmmo[wid] === 0) {
      this.triggerReload();
    }
  }

  private spawnBullet(cfg: Omit<Bullet, 'active' | 'prevX' | 'prevY' | 'life'>) {
    let slot = this.bullets.find((b) => !b.active);
    if (!slot) slot = this.bullets[0];
    slot.active = true;
    slot.x = cfg.x;
    slot.y = cfg.y;
    slot.prevX = cfg.x;
    slot.prevY = cfg.y;
    slot.vx = cfg.vx;
    slot.vy = cfg.vy;
    slot.damage = cfg.damage;
    slot.knockback = cfg.knockback;
    slot.radius = cfg.radius;
    slot.life = cfg.maxLife;
    slot.maxLife = cfg.maxLife;
    slot.color = cfg.color;
    slot.tracerColor = cfg.tracerColor;
    slot.fromEnemy = cfg.fromEnemy;
    slot.weaponId = cfg.weaponId;
    slot.explosiveRadius = cfg.explosiveRadius;
    slot.isCrit = cfg.isCrit;
    slot.pierce = cfg.pierce;
  }

  private updateBullets(dt: number) {
    for (const b of this.bullets) {
      if (!b.active) continue;
      b.prevX = b.x;
      b.prevY = b.y;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.life -= dt;

      if (b.weaponId === 'rpg' && Math.random() < 0.9) {
        this.spawnParticle(b.x, b.y, (Math.random() - 0.5) * 20, (Math.random() - 0.5) * 20, 6 + Math.random() * 5, 'rgba(220,200,180,0.6)', 0.35, 'smoke');
      }

      if (b.life <= 0 || b.x < 36 || b.x > WORLD_WIDTH - 36 || b.y < 36 || b.y > WORLD_HEIGHT - 36) {
        if (b.explosiveRadius > 0) {
          this.triggerExplosion(b.x, b.y, b.explosiveRadius, b.damage, true);
        }
        b.active = false;
        continue;
      }

      // Hit obstacles
      let hitWall = false;
      for (const o of this.obstacles) {
        if (b.x > o.x && b.x < o.x + o.w && b.y > o.y && b.y < o.y + o.h) {
          hitWall = true;
          break;
        }
      }
      if (hitWall) {
        if (b.fromEnemy) {
          this.spawnAcidPuddle(b.x, b.y);
        } else if (b.explosiveRadius > 0) {
          this.triggerExplosion(b.x, b.y, b.explosiveRadius, b.damage, true);
        } else {
          for (let i = 0; i < 4; i++) {
            this.spawnParticle(b.x, b.y, (Math.random() - 0.5) * 180, (Math.random() - 0.5) * 180, 2.5, '#fbbf24', 0.16, 'spark');
          }
        }
        b.active = false;
        continue;
      }

      if (b.fromEnemy) {
        if (Math.hypot(b.x - this.player.x, b.y - this.player.y) < b.radius + this.player.radius) {
          this.damagePlayer(b.damage, 0, 0);
          this.spawnAcidPuddle(b.x, b.y);
          b.active = false;
        }
        continue;
      }

      // Hit interactive props
      let hitProp = false;
      for (const prop of this.props) {
        if (prop.destroyed) continue;
        if (Math.hypot(b.x - prop.x, b.y - prop.y) < b.radius + prop.radius) {
          prop.hitFlash = 1;
          for (let i = 0; i < 4; i++) {
            this.spawnParticle(b.x, b.y, (Math.random() - 0.5) * 160, (Math.random() - 0.5) * 160, 3, prop.kind === 'crate' ? '#d97706' : '#fbbf24', 0.2, 'spark');
          }
          if (this.coopRole === 'guest') {
            if (b.damage > 0) {
              coopClient.sendPlayerEvent({ kind: 'damage_prop', propId: prop.id, dmg: b.damage });
            }
          } else {
            prop.hp -= b.damage;
            if (prop.hp <= 0) this.destroyProp(prop);
          }
          if (b.explosiveRadius > 0) {
            this.triggerExplosion(b.x, b.y, b.explosiveRadius, b.damage, true);
          }
          b.active = false;
          hitProp = true;
          break;
        }
      }
      if (hitProp) continue;

      // Hit zombies
      for (let i = this.zombies.length - 1; i >= 0; i--) {
        const z = this.zombies[i];
        if (Math.hypot(b.x - z.x, b.y - z.y) < b.radius + z.radius) {
          if (b.explosiveRadius > 0) {
            this.triggerExplosion(b.x, b.y, b.explosiveRadius, b.damage, true);
            b.active = false;
            break;
          }
          const len = Math.hypot(b.vx, b.vy) || 1;
          let finalDmg = b.damage;
          let finalKb = b.knockback;
          // Riot Shield zombie blocks 70% of frontal non-explosive bullet damage!
          if (z.type === 'riot') {
            const incomingAngle = Math.atan2(-b.vy, -b.vx);
            let diff = incomingAngle - z.angle;
            while (diff > Math.PI) diff -= Math.PI * 2;
            while (diff < -Math.PI) diff += Math.PI * 2;
            if (Math.abs(diff) < 1.05) {
              finalDmg = Math.max(2, Math.round(b.damage * 0.3));
              finalKb *= 0.25;
              sound.shieldClang();
              for (let s = 0; s < 5; s++) {
                const sa = z.angle + (Math.random() - 0.5) * 1.4;
                const sp = 140 + Math.random() * 140;
                this.spawnParticle(b.x, b.y, Math.cos(sa) * sp, Math.sin(sa) * sp, 2.8, '#bae6fd', 0.18, 'spark');
              }
              if (this.texts.length < MAX_FLOATING_TEXTS && Math.random() < 0.45) {
                this.addFloatingText(z.x, z.y - z.radius - 14, t(this.save.lang, 'SHIELD', 'صدّ!'), '#7dd3fc', 0.85);
              }
            }
          } else if (z.type === 'juggernaut' && !b.isCrit && b.weaponId !== 'plasma') {
            // Heavy exo-armor reduces standard non-crit bullet damage by 35%
            finalDmg = Math.max(3, Math.round(b.damage * 0.65));
            finalKb *= 0.4;
            if (Math.random() < 0.35) {
              sound.shieldClang();
              for (let s = 0; s < 3; s++) {
                const sa = Math.atan2(-b.vy, -b.vx) + (Math.random() - 0.5) * 1.1;
                this.spawnParticle(b.x, b.y, Math.cos(sa) * 150, Math.sin(sa) * 150, 2.6, '#fb923c', 0.16, 'spark');
              }
            }
          }
          this.damageZombie(z, finalDmg, (b.vx / len) * finalKb, (b.vy / len) * finalKb, b.isCrit && finalDmg === b.damage);
          if (b.pierce > 0) {
            b.pierce -= 1;
          } else {
            b.active = false;
            break;
          }
        }
      }
    }
  }

  private destroyProp(prop: MapProp) {
    if (prop.destroyed) return;
    prop.destroyed = true;
    if (prop.kind === 'fuel' || prop.kind === 'toxic') {
      this.triggerExplosion(prop.x, prop.y, prop.kind === 'toxic' ? 195 : 175, 290, true, prop.kind === 'toxic');
      if (prop.kind === 'toxic') {
        this.spawnAcidPuddle(prop.x, prop.y, 78);
      }
    } else {
      // Supply crate!
      sound.crateSmash();
      for (let i = 0; i < 12; i++) {
        const a = Math.random() * Math.PI * 2;
        const s = 70 + Math.random() * 140;
        this.spawnParticle(prop.x, prop.y, Math.cos(a) * s, Math.sin(a) * s, 5 + Math.random() * 4, i % 2 === 0 ? '#a16207' : '#78350f', 0.45, 'debris');
      }
      const r = Math.random();
      if (r < 0.22) {
        this.spawnPickup(prop.x, prop.y, 'medkit', 1);
      } else if (r < 0.42) {
        this.spawnPickup(prop.x, prop.y, 'grenade', 1);
      } else if (r < 0.54) {
        this.spawnPickup(prop.x, prop.y, 'shield', 28);
      } else if (r < 0.74) {
        const pKinds: Array<'overdrive' | 'cryo' | 'doublecash'> = ['overdrive', 'cryo', 'doublecash'];
        this.spawnPickup(prop.x, prop.y, pKinds[Math.floor(Math.random() * pKinds.length)], 1);
      } else {
        for (let c = 0; c < 3; c++) {
          this.spawnPickup(prop.x, prop.y, 'bigcoin', 16);
        }
      }
    }
  }

  private updateGrenades(dt: number) {
    for (let i = this.grenades.length - 1; i >= 0; i--) {
      const g = this.grenades[i];
      g.fuse -= dt;
      g.beepCd -= dt;
      if (g.beepCd <= 0) {
        sound.beep(g.fuse < 0.45);
        g.beepCd = g.fuse < 0.45 ? 0.12 : 0.25;
      }

      const prevX = g.x;
      const prevY = g.y;
      g.x += g.vx * dt;
      g.y += g.vy * dt;
      g.z += g.vz * dt;
      g.vz -= 780 * dt;
      g.angle += g.vAngle * dt;

      // Subtle trailing spark while fuse burns
      if (Math.random() < 0.42) {
        this.spawnParticle(
          g.x,
          g.y - g.z * 0.72,
          (Math.random() - 0.5) * 40,
          (Math.random() - 0.5) * 40 - 25,
          2.2,
          g.fuse < 0.4 ? '#ef4444' : '#fde047',
          0.18,
          'spark'
        );
      }

      if (g.z <= 0) {
        g.z = 0;
        if (Math.abs(g.vz) > 45) {
          sound.grenadeBounce();
          g.hasBounced = true;
          // Dust puff on ground bounce
          for (let d = 0; d < 4; d++) {
            this.spawnParticle(g.x, g.y + 4, (Math.random() - 0.5) * 65, (Math.random() - 0.5) * 45, 4.5, 'rgba(200,190,175,0.45)', 0.25, 'smoke');
          }
        }
        g.vz = Math.abs(g.vz) * 0.42;
        g.vx *= 0.58;
        g.vy *= 0.58;
        g.vAngle *= 0.62;
      }

      // Bounce off map obstacles realistically
      for (const o of this.obstacles) {
        if (g.z < 26 && g.x > o.x - 8 && g.x < o.x + o.w + 8 && g.y > o.y - 8 && g.y < o.y + o.h + 8) {
          const hitHoriz = prevX <= o.x - 8 || prevX >= o.x + o.w + 8;
          if (hitHoriz) g.vx *= -0.58;
          else g.vy *= -0.58;
          g.x = prevX;
          g.y = prevY;
          sound.grenadeBounce();
          break;
        }
      }

      // Bounce off arena edges
      if (g.x < 46 || g.x > WORLD_WIDTH - 46) {
        g.vx *= -0.6;
        sound.grenadeBounce();
      }
      if (g.y < 46 || g.y > WORLD_HEIGHT - 46) {
        g.vy *= -0.6;
        sound.grenadeBounce();
      }
      g.x = Math.max(46, Math.min(WORLD_WIDTH - 46, g.x));
      g.y = Math.max(46, Math.min(WORLD_HEIGHT - 46, g.y));

      if (g.fuse <= 0) {
        this.triggerExplosion(g.x, g.y, g.radius, g.damage, !this.heliEvac.active);
        this.grenades.splice(i, 1);
      }
    }
  }

  private triggerExplosion(
    x: number,
    y: number,
    radius: number,
    damage: number,
    hurtPlayerToo: boolean,
    toxic = false
  ) {
    sound.explosion(radius >= 150);
    if (this.coopRole === 'host' && damage > 0) {
      coopClient.sendPlayerEvent({ kind: 'explosion', x, y, radius, toxic });
    }
    this.shakeMag = Math.max(this.shakeMag, radius >= 150 ? 22 : 14);
    this.hitStop = Math.max(this.hitStop, 0.048);
    this.flashOverlay = toxic ? 0.2 : 0.3;
    this.flashColor = toxic ? '#84cc16' : '#fbbf24';

    this.addDecal(x, y, radius * 0.62, toxic ? '#2a3d14' : '#0f0e0d', 'scorch');
    // Double expanding shockwave rings
    this.shockwaves.push({
      x,
      y,
      r: 10,
      maxR: radius * 1.25,
      life: 0.38,
      maxLife: 0.38,
      color: toxic ? '#a3e635' : '#fef08a',
    });
    this.shockwaves.push({
      x,
      y,
      r: 6,
      maxR: radius * 0.92,
      life: 0.28,
      maxLife: 0.28,
      color: toxic ? '#4d7c0f' : '#ea580c',
    });
    if (this.shockwaves.length > 28) this.shockwaves.splice(0, this.shockwaves.length - 28);

    // Fiery core + high-velocity sparks + dark shrapnel chunks + dense smoke plume
    for (let i = 0; i < 36; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 90 + Math.random() * 340;
      const col = toxic
        ? i % 2 === 0 ? '#a3e635' : '#4d7c0f'
        : i % 4 === 0 ? '#fef9c3' : i % 3 === 0 ? '#fde047' : i % 2 === 0 ? '#f97316' : '#dc2626';
      this.spawnParticle(x, y, Math.cos(a) * spd, Math.sin(a) * spd, 6 + Math.random() * 13, col, 0.44 + Math.random() * 0.28, 'spark');
    }
    for (let i = 0; i < 14; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 120 + Math.random() * 260;
      this.spawnParticle(x, y, Math.cos(a) * spd, Math.sin(a) * spd, 5 + Math.random() * 6, '#1c1917', 0.55 + Math.random() * 0.25, 'debris');
    }
    for (let i = 0; i < 18; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 25 + Math.random() * 135;
      this.spawnParticle(x, y, Math.cos(a) * spd, Math.sin(a) * spd, 18 + Math.random() * 22, 'rgba(32,28,28,0.78)', 0.8 + Math.random() * 0.35, 'smoke');
    }

    // Damage zombies in blast radius
    for (let i = this.zombies.length - 1; i >= 0; i--) {
      const z = this.zombies[i];
      const dist = Math.hypot(z.x - x, z.y - y);
      if (dist < radius + z.radius) {
        const falloff = 1 - Math.max(0, dist - 20) / (radius + 45);
        const dmg = Math.max(25, Math.round(damage * Math.max(0.42, falloff)));
        const nx = dist > 1 ? (z.x - x) / dist : 1;
        const ny = dist > 1 ? (z.y - y) / dist : 0;
        this.damageZombie(z, dmg, nx * 420, ny * 420, falloff > 0.75);
      }
    }

    // Chain-react barrels
    for (const prop of this.props) {
      if (prop.destroyed) continue;
      if (Math.hypot(prop.x - x, prop.y - y) < radius * 0.92) {
        prop.hp = 0;
        this.destroyProp(prop);
      }
    }

    // Damage player if very close
    if (hurtPlayerToo) {
      const pd = Math.hypot(this.player.x - x, this.player.y - y);
      if (pd < radius * 0.78) {
        const selfDmg = Math.round((1 - pd / (radius * 0.9)) * 34);
        if (selfDmg > 0) {
          this.damagePlayer(selfDmg, ((this.player.x - x) / (pd || 1)) * 280, ((this.player.y - y) / (pd || 1)) * 280);
        }
      }
    }
  }

  private damageZombie(z: Zombie, dmg: number, kbX: number, kbY: number, isCrit: boolean) {
    if (dmg <= 0) return;
    if (this.coopRole === 'guest') {
      // Guest applies instant visual feedback and sends authoritative damage request to Host
      z.hitFlash = 1;
      sound.hitZombie(isCrit);
      if (this.texts.length < MAX_FLOATING_TEXTS) {
        this.addFloatingText(
          z.x + (Math.random() - 0.5) * 18,
          z.y - z.radius - 6,
          isCrit ? `${dmg}!` : `${dmg}`,
          isCrit ? '#fde047' : '#67e8f9',
          isCrit ? 1.15 : 0.9
        );
      }
      coopClient.sendPlayerEvent({
        kind: 'damage_zombie',
        zombieId: z.id,
        dmg,
        kbX,
        kbY,
        isCrit,
      });
      return;
    }

    z.hp -= dmg;
    z.hitFlash = 1;
    const kbMult =
      z.type === 'boss'
        ? 0.07
        : z.type === 'juggernaut'
          ? 0.16
          : z.type === 'brute'
            ? 0.26
            : z.type === 'riot'
              ? 0.35
              : z.type === 'phantom'
                ? 0.55
                : z.type === 'medic'
                  ? 0.65
                  : 0.82;
    z.vx += kbX * kbMult;
    z.vy += kbY * kbMult;

    sound.hitZombie(isCrit);

    // Blood/slime burst
    const bloodColor =
      z.type === 'spitter'
        ? '#84cc16'
        : z.type === 'medic'
          ? '#10b981'
          : z.type === 'phantom'
            ? '#f472b6'
            : z.type === 'stalker'
              ? '#818cf8'
              : z.type === 'exploder'
                ? '#f97316'
                : '#dc2626';
    for (let i = 0; i < (isCrit ? 8 : 5); i++) {
      const a = Math.atan2(kbY, kbX) + (Math.random() - 0.5) * 1.25;
      const spd = 70 + Math.random() * 145;
      this.spawnParticle(z.x, z.y, Math.cos(a) * spd, Math.sin(a) * spd, 3 + Math.random() * 4, bloodColor, 0.32 + Math.random() * 0.2, 'blood');
    }

    if (this.texts.length < MAX_FLOATING_TEXTS) {
      this.addFloatingText(
        z.x + (Math.random() - 0.5) * 18,
        z.y - z.radius - 6,
        isCrit ? `${dmg}!` : `${dmg}`,
        isCrit ? '#fde047' : '#f4f4f5',
        isCrit ? 1.18 : 0.92
      );
    }

    if (z.hp <= 0) {
      const idx = this.zombies.indexOf(z);
      if (idx !== -1) this.zombies.splice(idx, 1);
      this.handleZombieDeath(z, isCrit);
    }
  }

  private handleZombieDeath(z: Zombie, isCrit: boolean) {
    sound.killZombie();
    this.stageKills += 1;
    this.save.totalKills += 1;
    if (isCrit) this.stageHeadshots += 1;

    // Combo
    this.combo += 1;
    this.comboTimer = COMBO_WINDOW;
    if (this.combo > this.bestCombo) this.bestCombo = this.combo;
    const mult = this.getComboMultiplier();

    if (this.combo === 2) {
      this.showCallout(t(this.save.lang, 'DOUBLE KILL!', 'قتل مزدوج!'), '#fde047');
      sound.comboStinger(1);
    } else if (this.combo === 5) {
      this.showCallout(t(this.save.lang, 'KILLING SPREE!', 'سفاح!'), '#fb923c');
      sound.comboStinger(2);
    } else if (this.combo === 10) {
      this.showCallout(t(this.save.lang, 'RAMPAGE!', 'هياج دموي!'), '#ef4444');
      sound.comboStinger(3);
    } else if (this.combo === 18) {
      this.showCallout(t(this.save.lang, 'UNSTOPPABLE!', 'لا يُقهر!'), '#38bdf8');
      sound.comboStinger(4);
    } else if (isCrit && Math.random() < 0.32) {
      this.showCallout(t(this.save.lang, 'HEADSHOT!', 'إصابة بالرأس!'), '#fde047');
    }

    this.score += z.scoreValue * mult;

    // Splatter decal
    this.addDecal(
      z.x,
      z.y,
      z.radius * (z.type === 'boss' ? 1.9 : z.type === 'juggernaut' ? 1.45 : 1.15),
      z.type === 'spitter'
        ? '#4d7c0f'
        : z.type === 'medic'
          ? '#047857'
          : z.type === 'phantom'
            ? '#831843'
            : z.type === 'stalker'
              ? '#312e81'
              : z.type === 'exploder'
                ? '#9a3412'
                : z.type === 'leaper'
                  ? '#581c87'
                  : '#7f1d1d',
      z.type === 'spitter' || z.type === 'medic' ? 'slime' : 'blood'
    );

    // Exploder explodes on death!
    if (z.type === 'exploder') {
      this.triggerExplosion(z.x, z.y, 138, 175 + this.stageIndex * 8, true);
    } else if (z.type === 'boss') {
      this.triggerExplosion(z.x, z.y, 220, 120, false);
      this.showCallout(t(this.save.lang, 'BOSS DOWN!', 'سقط الزعيم!'), '#fde047');
      for (let i = 0; i < 6; i++) this.spawnPickup(z.x, z.y, 'bigcoin', 30);
      this.spawnPickup(z.x, z.y, 'medkit', 1);
      this.spawnPickup(z.x, z.y, 'grenade', 1);
      const pKinds: Array<'overdrive' | 'cryo' | 'doublecash'> = ['overdrive', 'cryo', 'doublecash'];
      this.spawnPickup(z.x, z.y, pKinds[Math.floor(Math.random() * pKinds.length)], 1);
    }

    // Coin drops (tougher post-boss elites pay out richer coins)
    const isHeavyElite = z.type === 'brute' || z.type === 'juggernaut' || z.type === 'phantom';
    const isMidElite = z.type === 'stalker' || z.type === 'medic';
    const coins = isHeavyElite ? 3 : isMidElite ? 2 : z.type === 'boss' ? 0 : 1;
    for (let i = 0; i < coins; i++) {
      this.spawnPickup(
        z.x,
        z.y,
        isHeavyElite ? 'bigcoin' : 'coin',
        Math.max(1, Math.round((z.cashValue / coins) * (1 + (mult - 1) * 0.18)))
      );
    }
    if (z.type !== 'boss') {
      const roll = Math.random();
      const powerupChance = isHeavyElite || isMidElite ? 0.115 : 0.068;
      if (roll < 0.034) {
        this.spawnPickup(z.x, z.y, Math.random() < 0.55 ? 'medkit' : 'shield', 25);
      } else if (roll < powerupChance) {
        const pKinds: Array<'overdrive' | 'cryo' | 'doublecash'> = ['overdrive', 'cryo', 'doublecash'];
        this.spawnPickup(z.x, z.y, pKinds[Math.floor(Math.random() * pKinds.length)], 1);
      }
    }
  }

  private getComboMultiplier(): number {
    if (this.combo >= 18) return 4;
    if (this.combo >= 10) return 3;
    if (this.combo >= 5) return 2;
    return 1;
  }

  private updateZombies(dt: number) {
    const p = this.player;
    for (let i = this.zombies.length - 1; i >= 0; i--) {
      const z = this.zombies[i];
      z.hitFlash = Math.max(0, z.hitFlash - dt * 6);
      z.attackCd = Math.max(0, z.attackCd - dt);
      z.specialCd = Math.max(0, z.specialCd - dt);

      // In Co-op, zombies chase whichever living player is closer!
      let targetX = p.x;
      let targetY = p.y;
      if (this.coopRole !== 'solo' && this.remotePlayer && !this.remotePlayer.downed) {
        if (this.localDowned) {
          targetX = this.remotePlayer.x;
          targetY = this.remotePlayer.y;
        } else {
          const dLocal = Math.hypot(p.x - z.x, p.y - z.y);
          const dMate = Math.hypot(this.remotePlayer.x - z.x, this.remotePlayer.y - z.y);
          if (dMate < dLocal) {
            targetX = this.remotePlayer.x;
            targetY = this.remotePlayer.y;
          }
        }
      }

      const dx = targetX - z.x;
      const dy = targetY - z.y;
      const dist = Math.hypot(dx, dy) || 1;
      const dirX = dx / dist;
      const dirY = dy / dist;

      // Damping knockback velocity
      const damp = Math.exp(-8 * dt);
      z.vx *= damp;
      z.vy *= damp;

      let moveSpeed = z.speed;
      let moveX = dirX;
      let moveY = dirY;

      if (z.type === 'runner') {
        if (z.state === 'chase' && z.specialCd <= 0 && dist < 380 && dist > 80) {
          z.state = 'sprint';
          z.stateTimer = 0.75;
          z.specialCd = 3.2;
        }
        if (z.state === 'sprint') {
          moveSpeed *= 1.65;
          z.stateTimer -= dt;
          if (Math.random() < 0.5) {
            this.spawnParticle(z.x, z.y + 8, -dirX * 30, -dirY * 30, 5, 'rgba(200,190,180,0.35)', 0.25, 'smoke');
          }
          if (z.stateTimer <= 0) z.state = 'chase';
        }
      } else if (z.type === 'spitter') {
        if (dist < 320 && dist > 150) {
          moveSpeed = 0;
          if (z.specialCd <= 0) {
            z.specialCd = 2.65;
            this.spawnBullet({
              x: z.x + dirX * 18,
              y: z.y + dirY * 18,
              vx: dirX * 380,
              vy: dirY * 380,
              damage: z.damage,
              knockback: 0,
              radius: 8,
              maxLife: 1.5,
              color: '#84cc16',
              tracerColor: '#bef264',
              fromEnemy: true,
              explosiveRadius: 0,
              isCrit: false,
              pierce: 0,
            });
          }
        } else if (dist <= 150) {
          moveX = -dirX;
          moveY = -dirY;
          moveSpeed *= 0.85;
        }
      } else if (z.type === 'exploder') {
        if (dist < 95 || z.state === 'beep') {
          z.state = 'beep';
          z.beepTimer -= dt;
          moveSpeed *= 1.35;
          z.stateTimer += dt;
          if (z.beepTimer <= 0) {
            sound.beep(z.stateTimer > 0.35);
            z.beepTimer = 0.14;
          }
          if (z.stateTimer >= 0.72 || dist < z.radius + p.radius + 8) {
            this.zombies.splice(i, 1);
            this.triggerExplosion(z.x, z.y, 138, 175 + this.stageIndex * 8, true);
            continue;
          }
        }
      } else if (z.type === 'leaper') {
        if (z.state === 'chase') {
          if (z.specialCd <= 0 && dist > 115 && dist < 330) {
            z.state = 'windup';
            z.stateTimer = 0.42;
            z.chargeDirX = dirX;
            z.chargeDirY = dirY;
            z.specialCd = 3.2;
          }
        } else if (z.state === 'windup') {
          moveSpeed = 0;
          z.stateTimer -= dt;
          if (z.stateTimer <= 0) {
            z.state = 'leap';
            z.stateTimer = 0.34;
            sound.leaperJump();
          }
        } else if (z.state === 'leap') {
          moveX = z.chargeDirX;
          moveY = z.chargeDirY;
          moveSpeed = 540;
          z.stateTimer -= dt;
          if (Math.random() < 0.85) {
            this.spawnParticle(z.x, z.y, -moveX * 50, -moveY * 50, 9, 'rgba(168,85,247,0.55)', 0.25, 'smoke');
          }
          if (z.stateTimer <= 0) z.state = 'chase';
        }
      } else if (z.type === 'stalker') {
        if (z.state === 'chase') {
          if (z.specialCd <= 0 && dist > 140) {
            // Enter stealth cloak while closing in
            z.state = 'windup';
            z.stateTimer = 2.0;
            z.specialCd = 4.6;
          }
        } else if (z.state === 'windup') {
          // Cloaked stealth dash
          moveSpeed *= 1.38;
          z.stateTimer -= dt;
          if (Math.random() < 0.25) {
            this.spawnParticle(z.x, z.y, -dirX * 30, -dirY * 30, 5, 'rgba(129,140,248,0.45)', 0.25, 'smoke');
          }
          if (z.stateTimer <= 0 || dist < 95) {
            z.state = 'sprint';
            z.stateTimer = 0.55;
            sound.leaperJump();
          }
        } else if (z.state === 'sprint') {
          // Uncloaked ambush lunge!
          moveSpeed *= 1.9;
          z.stateTimer -= dt;
          if (Math.random() < 0.55) {
            this.spawnParticle(z.x, z.y, -dirX * 45, -dirY * 45, 4, '#a78bfa', 0.2, 'spark');
          }
          if (z.stateTimer <= 0) z.state = 'chase';
        }
      } else if (z.type === 'medic') {
        if (dist < 260) {
          moveSpeed *= dist < 170 ? -0.7 : 0.25;
        }
        if (z.specialCd <= 0) {
          z.specialCd = 4.2;
          this.shockwaves.push({ x: z.x, y: z.y, r: 16, maxR: 185, life: 0.45, maxLife: 0.45, color: '#10b981' });
          sound.pickup('medkit');
          for (const ally of this.zombies) {
            if (ally.id === z.id || ally.type === 'boss') continue;
            if (Math.hypot(ally.x - z.x, ally.y - z.y) <= 185 && ally.hp < ally.maxHp) {
              const heal = Math.round(ally.maxHp * 0.18);
              ally.hp = Math.min(ally.maxHp, ally.hp + heal);
              if (this.texts.length < MAX_FLOATING_TEXTS) {
                this.addFloatingText(ally.x, ally.y - ally.radius - 10, `+${heal}`, '#34d399', 0.8);
              }
            }
          }
        }
      } else if (z.type === 'juggernaut') {
        if (z.state === 'chase') {
          if (z.specialCd <= 0 && dist < 145) {
            z.state = 'slam';
            z.stateTimer = 0.52;
            z.specialCd = 4.2;
          }
        } else if (z.state === 'slam') {
          moveSpeed = 0;
          z.stateTimer -= dt;
          if (z.stateTimer <= 0) {
            sound.slam();
            this.shakeMag = Math.max(this.shakeMag, 9);
            this.shockwaves.push({ x: z.x, y: z.y, r: 18, maxR: 155, life: 0.36, maxLife: 0.36, color: '#fb923c' });
            if (dist < 150) {
              this.damagePlayer(Math.round(z.damage * 1.15), dirX * 290, dirY * 290);
            }
            z.state = 'chase';
          }
        }
      } else if (z.type === 'phantom') {
        if (dist < 380 && dist > 180) {
          moveSpeed *= 0.25;
        } else if (dist <= 180) {
          moveX = -dirX;
          moveY = -dirY;
          moveSpeed *= 0.9;
        }
        if (z.specialCd <= 0 && dist < 490) {
          z.specialCd = 2.9;
          const baseA = Math.atan2(dy, dx);
          // Triple-shot fan barrage
          for (const offset of [-0.24, 0, 0.24]) {
            const a = baseA + offset;
            this.spawnBullet({
              x: z.x + Math.cos(a) * 22,
              y: z.y + Math.sin(a) * 22,
              vx: Math.cos(a) * 410,
              vy: Math.sin(a) * 410,
              damage: z.damage,
              knockback: 0,
              radius: 7,
              maxLife: 1.6,
              color: '#ec4899',
              tracerColor: '#f9a8d4',
              fromEnemy: true,
              explosiveRadius: 0,
              isCrit: false,
              pierce: 0,
            });
          }
          // Occasionally summon a fast runner if arena isn't overcrowded
          if (Math.random() < 0.28 && this.zombies.length < 34) {
            const sa = Math.random() * Math.PI * 2;
            const miniHp = Math.round(44 * STAGES[this.stageIndex - 1].hpScale);
            this.zombies.push({
              id: this.nextEntityId++,
              type: 'runner',
              x: Math.max(70, Math.min(WORLD_WIDTH - 70, z.x + Math.cos(sa) * 58)),
              y: Math.max(70, Math.min(WORLD_HEIGHT - 70, z.y + Math.sin(sa) * 58)),
              vx: 0,
              vy: 0,
              radius: 15,
              hp: miniHp,
              maxHp: miniHp,
              speed: 195 * STAGES[this.stageIndex - 1].speedScale,
              damage: 14,
              angle: sa,
              animPhase: 0,
              hitFlash: 0,
              attackCd: 0.45,
              specialCd: 2.4,
              state: 'chase',
              stateTimer: 0,
              chargeDirX: 0,
              chargeDirY: 0,
              beepTimer: 0,
              cashValue: 10,
              scoreValue: 25,
              bossPhase: 1,
            });
            this.shockwaves.push({ x: z.x, y: z.y, r: 12, maxR: 85, life: 0.3, maxLife: 0.3, color: '#ec4899' });
          }
        }
      } else if (z.type === 'boss') {
        z.bossPhase = z.hp < z.maxHp * 0.4 ? 3 : z.hp < z.maxHp * 0.72 ? 2 : 1;
        if (z.state === 'chase') {
          if (z.specialCd <= 0) {
            const roll = Math.random();
            if (roll < 0.45 && dist > 110) {
              z.state = 'windup';
              z.stateTimer = 0.65;
              z.chargeDirX = dirX;
              z.chargeDirY = dirY;
              z.specialCd = z.bossPhase === 3 ? 2.8 : 4.1;
              sound.waveHorn(true);
            } else if (roll < 0.78) {
              // Ground slam shockwave
              z.state = 'slam';
              z.stateTimer = 0.55;
              z.specialCd = z.bossPhase === 3 ? 3.4 : 4.8;
            } else {
              // Summon mini-zombies (capped so long fights / heli evac stay smooth on mobile)
              const count = Math.min(z.bossPhase === 3 ? 4 : 2, Math.max(0, 44 - this.zombies.length));
              for (let k = 0; k < count; k++) {
                const sa = Math.random() * Math.PI * 2;
                const mini: Zombie = {
                  id: this.nextEntityId++,
                  type: k === 0 ? 'runner' : 'walker',
                  x: Math.max(70, Math.min(WORLD_WIDTH - 70, z.x + Math.cos(sa) * 75)),
                  y: Math.max(70, Math.min(WORLD_HEIGHT - 70, z.y + Math.sin(sa) * 75)),
                  vx: 0,
                  vy: 0,
                  radius: k === 0 ? 15 : 18,
                  hp: Math.round(40 * STAGES[this.stageIndex - 1].hpScale),
                  maxHp: Math.round(40 * STAGES[this.stageIndex - 1].hpScale),
                  speed: k === 0 ? 165 : 102,
                  damage: 11,
                  angle: sa,
                  animPhase: 0,
                  hitFlash: 0,
                  attackCd: 0.5,
                  specialCd: 2.2,
                  state: 'chase',
                  stateTimer: 0,
                  chargeDirX: 0,
                  chargeDirY: 0,
                  beepTimer: 0,
                  cashValue: 10,
                  scoreValue: 20,
                  bossPhase: 1,
                };
                this.zombies.push(mini);
              }
              z.specialCd = 5.4;
              this.showCallout(t(this.save.lang, 'REINFORCEMENTS!', 'تعزيزات!'), '#ef4444');
            }
          }
        } else if (z.state === 'windup') {
          moveSpeed = 0;
          z.stateTimer -= dt;
          if (z.stateTimer <= 0) {
            z.state = 'charge';
            z.stateTimer = 0.52;
          }
        } else if (z.state === 'charge') {
          moveX = z.chargeDirX;
          moveY = z.chargeDirY;
          moveSpeed = 480;
          z.stateTimer -= dt;
          if (Math.random() < 0.7) {
            this.spawnParticle(z.x, z.y + 18, -moveX * 60, -moveY * 60, 12, 'rgba(200,150,120,0.45)', 0.35, 'smoke');
          }
          if (z.stateTimer <= 0) z.state = 'chase';
        } else if (z.state === 'slam') {
          moveSpeed = 0;
          z.stateTimer -= dt;
          if (z.stateTimer <= 0) {
            sound.slam();
            this.shakeMag = Math.max(this.shakeMag, 16);
            this.hitStop = 0.04;
            this.shockwaves.push({ x: z.x, y: z.y, r: 20, maxR: 225, life: 0.42, maxLife: 0.42, color: '#ef4444' });
            if (dist < 215) {
              this.damagePlayer(32, dirX * 360, dirY * 360);
            }
            z.state = 'chase';
          }
        }
      }

      if (this.cryoTimer > 0) {
        moveSpeed *= 0.35;
      }
      z.angle = z.state === 'windup' || z.state === 'charge' || z.state === 'leap' ? Math.atan2(z.chargeDirY, z.chargeDirX) : Math.atan2(dy, dx);
      z.x += (moveX * moveSpeed + z.vx) * dt;
      z.y += (moveY * moveSpeed + z.vy) * dt;
      z.animPhase += dt * (moveSpeed > 130 ? 11.5 : 6.2);

      // Soft separation between zombies
      for (let j = i - 1; j >= 0; j--) {
        const o = this.zombies[j];
        const sdx = z.x - o.x;
        const sdy = z.y - o.y;
        const sd = Math.hypot(sdx, sdy) || 0.1;
        const minD = z.radius + o.radius - 2;
        if (sd < minD) {
          const push = (minD - sd) * 0.42;
          const nx = sdx / sd;
          const ny = sdy / sd;
          z.x += nx * push;
          z.y += ny * push;
          o.x -= nx * push;
          o.y -= ny * push;
        }
      }

      this.resolveCircleObstacles(z);

      // Melee hit player
      if (Math.hypot(p.x - z.x, p.y - z.y) < p.radius + z.radius + 5 && z.attackCd <= 0) {
        z.attackCd = z.type === 'boss' ? 0.92 : 0.76;
        const kb = z.type === 'brute' || z.type === 'boss' ? 320 : 140;
        this.damagePlayer(z.damage, dirX * kb, dirY * kb);
      }
    }
  }

  private damagePlayer(amount: number, kbX: number, kbY: number) {
    const p = this.player;
    if (p.invulnTimer > 0 || this.mode !== 'PLAYING') return;

    p.hitFlash = 1;
    p.invulnTimer = 0.32;
    p.shieldRegenDelay = 5.0;
    this.damageVignette = 0.85;
    this.shakeMag = Math.max(this.shakeMag, 10);
    sound.playerHurt();

    let rem = amount;
    if (p.shield > 0) {
      const prevShield = p.shield;
      const absorbed = Math.min(p.shield, rem);
      p.shield -= absorbed;
      rem -= absorbed;
      if (prevShield > 0 && p.shield <= 0) {
        sound.shieldBreak();
      }
    }
    p.hp = Math.max(0, p.hp - rem);
    p.x += kbX * 0.04;
    p.y += kbY * 0.04;
    this.resolveCircleObstacles(p);

    this.addFloatingText(p.x, p.y - 30, `-${amount}`, '#f87171', 1.15);

    if (p.hp <= 0) {
      if (this.coopRole !== 'solo' && this.remotePlayer && !this.remotePlayer.downed) {
        // Go DOWNED so teammate can walk over and revive!
        if (!this.localDowned) {
          this.localDowned = true;
          this.localReviveProgress = 0;
          this.resetInputState();
          this.showCallout(t(this.save.lang, 'DOWNED! ALLY CAN REVIVE', 'سقطت! صديقك يمكنه إنعاشك'), '#ef4444');
          coopClient.sendPlayerState(this.getLocalPlayerNetState());
          this.emitHud();
        }
        return;
      }
      this.triggerGameOverNow();
    }
  }

  private triggerGameOverNow() {
    if (this.mode !== 'PLAYING') return;
    if (this.score > this.save.highScore) this.save.highScore = this.score;
    this.commitSave();
    sound.gameOver();
    this.mode = 'GAME_OVER';
    if (this.coopRole === 'host') {
      coopClient.reportGameResult('game_over', this.stageIndex);
    }
    this.resetInputState();
    this.shakeMag = 0;
    this.hitStop = 0;
    this.emitHud();
  }

  private spawnAcidPuddle(x: number, y: number, radius = 56) {
    sound.acidSplash();
    this.puddles.push({ x, y, radius, life: 5.5, maxLife: 5.5, tickCd: 0.2 });
    if (this.puddles.length > 16) this.puddles.shift();
    for (let i = 0; i < 9; i++) {
      const a = Math.random() * Math.PI * 2;
      this.spawnParticle(x, y, Math.cos(a) * 90, Math.sin(a) * 90, 4 + Math.random() * 4, '#a3e635', 0.32, 'blood');
    }
  }

  private updatePuddles(dt: number) {
    for (let i = this.puddles.length - 1; i >= 0; i--) {
      const pud = this.puddles[i];
      pud.life -= dt;
      pud.tickCd -= dt;
      if (pud.tickCd <= 0) {
        pud.tickCd = 0.45;
        if (Math.hypot(this.player.x - pud.x, this.player.y - pud.y) < pud.radius + this.player.radius * 0.5) {
          this.damagePlayer(7, 0, 0);
        }
      }
      if (pud.life <= 0) this.puddles.splice(i, 1);
    }
  }

  private spawnPickup(x: number, y: number, kind: Pickup['kind'], value: number) {
    const a = Math.random() * Math.PI * 2;
    const spd = 65 + Math.random() * 80;
    if (this.pickups.length >= 48) {
      const coinIdx = this.pickups.findIndex((pk) => pk.kind === 'coin');
      this.pickups.splice(coinIdx >= 0 ? coinIdx : 0, 1);
    }
    this.pickups.push({
      x,
      y,
      vx: Math.cos(a) * spd,
      vy: Math.sin(a) * spd,
      kind,
      value,
      life: 16,
      bob: Math.random() * Math.PI * 2,
      magnetized: false,
    });
  }

  private updatePickups(dt: number) {
    const p = this.player;
    const magR = getPlayerMagnetRadius(this.save.upgrades);
    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const pk = this.pickups[i];
      pk.life -= dt;
      pk.bob += dt * 5;
      pk.vx *= Math.exp(-6 * dt);
      pk.vy *= Math.exp(-6 * dt);

      const dx = p.x - pk.x;
      const dy = p.y - pk.y;
      const dist = Math.hypot(dx, dy) || 1;
      if (dist < magR || (pk.magnetized && (pk.kind === 'coin' || pk.kind === 'bigcoin'))) {
        pk.magnetized = true;
        const pull = 440 + (1 - Math.min(1, dist / magR)) * 220;
        pk.vx = (dx / dist) * pull;
        pk.vy = (dy / dist) * pull;
      }

      pk.x += pk.vx * dt;
      pk.y += pk.vy * dt;

      if (dist < p.radius + 18) {
        if (pk.kind === 'coin' || pk.kind === 'bigcoin') {
          const gained = this.doubleCashTimer > 0 ? pk.value * 2 : pk.value;
          this.save.cash += gained;
          this.stageCashEarned += gained;
          sound.coin(this.combo);
          this.addFloatingText(
            pk.x,
            pk.y - 16,
            this.doubleCashTimer > 0 ? `+$${gained} x2` : `+$${gained}`,
            this.doubleCashTimer > 0 ? '#fbbf24' : '#fde047',
            pk.kind === 'bigcoin' || this.doubleCashTimer > 0 ? 1.12 : 0.88
          );
        } else if (pk.kind === 'medkit') {
          const heal = Math.round(p.maxHp * 0.28);
          p.hp = Math.min(p.maxHp, p.hp + heal);
          sound.pickup('medkit');
          this.addFloatingText(pk.x, pk.y - 18, `+${heal} HP`, '#4ade80', 1.1);
        } else if (pk.kind === 'shield') {
          p.shield = Math.min(p.maxShield, p.shield + pk.value);
          sound.pickup('shield');
          this.addFloatingText(pk.x, pk.y - 18, `+${pk.value} SHD`, '#38bdf8', 1.05);
        } else if (pk.kind === 'grenade') {
          const maxG = getPlayerMaxGrenades(this.save.upgrades);
          this.save.grenades = Math.min(maxG, this.save.grenades + 1);
          sound.pickup('grenade');
          this.addFloatingText(pk.x, pk.y - 18, '+1 BOMB', '#fb923c', 1.05);
        } else if (pk.kind === 'overdrive') {
          this.overdriveTimer = 7.0;
          sound.powerup('overdrive');
          this.shockwaves.push({ x: p.x, y: p.y, r: 10, maxR: 95, life: 0.3, maxLife: 0.3, color: '#f59e0b' });
          this.showCallout(t(this.save.lang, 'RAPID FIRE!', 'إطلاق فائق!'), '#fbbf24');
        } else if (pk.kind === 'cryo') {
          this.cryoTimer = 4.5;
          sound.powerup('cryo');
          this.flashColor = '#38bdf8';
          this.flashOverlay = 0.25;
          this.shockwaves.push({ x: p.x, y: p.y, r: 16, maxR: 480, life: 0.55, maxLife: 0.55, color: '#38bdf8' });
          this.showCallout(t(this.save.lang, 'FREEZE!', 'تجميد!'), '#7dd3fc');
        } else if (pk.kind === 'doublecash') {
          this.doubleCashTimer = 10.0;
          sound.powerup('doublecash');
          this.shockwaves.push({ x: p.x, y: p.y, r: 10, maxR: 95, life: 0.3, maxLife: 0.3, color: '#4ade80' });
          this.showCallout(t(this.save.lang, 'DOUBLE CASH!', 'فلوس مضاعفة!'), '#4ade80');
        }
        if (this.coopRole === 'guest') {
          coopClient.sendPlayerEvent({ kind: 'pickup_claim', x: pk.x, y: pk.y });
        }
        this.pickups.splice(i, 1);
        continue;
      }
      if (pk.life <= 0) this.pickups.splice(i, 1);
    }
  }

  private resolveCircleObstacles(ent: { x: number; y: number; radius: number }) {
    const pad = 38 + ent.radius;
    ent.x = Math.max(pad, Math.min(WORLD_WIDTH - pad, ent.x));
    ent.y = Math.max(pad, Math.min(WORLD_HEIGHT - pad, ent.y));

    for (const o of this.obstacles) {
      const cx = Math.max(o.x, Math.min(ent.x, o.x + o.w));
      const cy = Math.max(o.y, Math.min(ent.y, o.y + o.h));
      const dx = ent.x - cx;
      const dy = ent.y - cy;
      const distSq = dx * dx + dy * dy;
      if (distSq < ent.radius * ent.radius) {
        const dist = Math.sqrt(distSq) || 0.001;
        const push = ent.radius - dist;
        ent.x += (dx / dist) * push;
        ent.y += (dy / dist) * push;
      }
    }
  }

  private spawnParticle(
    x: number,
    y: number,
    vx: number,
    vy: number,
    size: number,
    color: string,
    maxLife: number,
    kind: Particle['kind']
  ) {
    let slot: Particle | null = null;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const idx = (this.particleCursor + i) % MAX_PARTICLES;
      if (!this.particles[idx].active) {
        slot = this.particles[idx];
        this.particleCursor = (idx + 1) % MAX_PARTICLES;
        break;
      }
    }
    if (!slot) {
      slot = this.particles[this.particleCursor];
      this.particleCursor = (this.particleCursor + 1) % MAX_PARTICLES;
    }
    slot.active = true;
    slot.x = x;
    slot.y = y;
    slot.vx = vx;
    slot.vy = vy;
    slot.size = size;
    slot.color = color;
    slot.alpha = 1;
    slot.life = maxLife;
    slot.maxLife = maxLife;
    slot.drag = kind === 'smoke' ? 0.94 : kind === 'blood' ? 0.88 : 0.92;
    slot.kind = kind;
    slot.angle = Math.random() * Math.PI * 2;
    slot.vAngle = (Math.random() - 0.5) * 10;
  }

  private updateParticles(dt: number) {
    for (const pt of this.particles) {
      if (!pt.active) continue;
      pt.life -= dt;
      if (pt.life <= 0) {
        pt.active = false;
        continue;
      }
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.vx *= Math.pow(pt.drag, dt * 60);
      pt.vy *= Math.pow(pt.drag, dt * 60);
      pt.angle += pt.vAngle * dt;
      pt.alpha = Math.max(0, pt.life / pt.maxLife);
      if (pt.kind === 'smoke') pt.size += dt * 16;
    }
  }

  private addDecal(x: number, y: number, radius: number, color: string, kind: Decal['kind']) {
    this.decals.push({
      x,
      y,
      radius,
      color,
      alpha: kind === 'scorch' ? 0.65 : 0.58,
      life: 14,
      maxLife: 14,
      kind,
      seed: Math.random() * 100,
    });
    if (this.decals.length > MAX_DECALS) this.decals.shift();
  }

  private updateDecalsAndShells(dt: number) {
    for (let i = this.decals.length - 1; i >= 0; i--) {
      const d = this.decals[i];
      d.life -= dt;
      if (d.life <= 0) this.decals.splice(i, 1);
    }
    for (let i = this.shells.length - 1; i >= 0; i--) {
      const s = this.shells[i];
      s.life -= dt;
      if (s.z > 0 || Math.abs(s.vz) > 10) {
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.z += s.vz * dt;
        s.vz -= 520 * dt;
        s.angle += s.vAngle * dt;
        if (s.z <= 0) {
          s.z = 0;
          s.vz = Math.abs(s.vz) * 0.35;
          s.vx *= 0.45;
          s.vy *= 0.45;
          s.vAngle *= 0.45;
        }
      }
      if (s.life <= 0) this.shells.splice(i, 1);
    }
  }

  private addFloatingText(x: number, y: number, text: string, color: string, scale = 1) {
    this.texts.push({ x, y, vy: -52, text, color, scale, life: 0.72, maxLife: 0.72 });
    if (this.texts.length > MAX_FLOATING_TEXTS) this.texts.shift();
  }

  private updateTextsAndShockwaves(dt: number) {
    for (let i = this.texts.length - 1; i >= 0; i--) {
      const ft = this.texts[i];
      ft.life -= dt;
      ft.y += ft.vy * dt;
      ft.vy *= 0.94;
      if (ft.life <= 0) this.texts.splice(i, 1);
    }
    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const sw = this.shockwaves[i];
      sw.life -= dt;
      const t = 1 - sw.life / sw.maxLife;
      sw.r = sw.maxR * (1 - Math.pow(1 - t, 3));
      if (sw.life <= 0) this.shockwaves.splice(i, 1);
    }
  }

  private screenToWorld(sx: number, sy: number) {
    return {
      x: (sx - this.viewW / 2) / this.zoom + this.camX,
      y: (sy - this.viewH / 2) / this.zoom + this.camY,
    };
  }

  // ===== Rendering =====

  private render() {
    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle =
      this.theme === 'hospital'
        ? '#14191b'
        : this.theme === 'harbor'
          ? '#0c1824'
          : this.theme === 'bunker'
            ? '#131316'
            : this.theme === 'deadcity'
              ? '#1a1112'
              : '#1b1a17';
    ctx.fillRect(0, 0, this.viewW, this.viewH);

    // Clamp camera within world softly
    const halfW = this.viewW / (2 * this.zoom);
    const halfH = this.viewH / (2 * this.zoom);
    const cx = WORLD_WIDTH > halfW * 2 ? Math.max(halfW, Math.min(WORLD_WIDTH - halfW, this.camX)) : WORLD_WIDTH / 2;
    const cy = WORLD_HEIGHT > halfH * 2 ? Math.max(halfH, Math.min(WORLD_HEIGHT - halfH, this.camY)) : WORLD_HEIGHT / 2;

    const allowShake = this.mode === 'PLAYING' && !this.adPaused && this.shakeMag > 0.05;
    const shakeX = allowShake ? (Math.random() - 0.5) * this.shakeMag * 2 : 0;
    const shakeY = allowShake ? (Math.random() - 0.5) * this.shakeMag * 2 : 0;

    ctx.save();
    ctx.translate(this.viewW / 2 + shakeX, this.viewH / 2 + shakeY);
    ctx.scale(this.zoom, this.zoom);
    ctx.translate(-cx, -cy);

    // Terrain (scrolling vertically during Helicopter Evacuation to convey flight!)
    if (this.groundCanvas) {
      if (this.heliEvac.active) {
        const sy = this.heliEvac.scrollOffset;
        ctx.drawImage(this.groundCanvas, 0, sy - WORLD_HEIGHT);
        ctx.drawImage(this.groundCanvas, 0, sy);
      } else {
        ctx.drawImage(this.groundCanvas, 0, 0);
      }
    }

    // Decals (blood, slime, scorch)
    for (const d of this.decals) {
      ctx.save();
      ctx.globalAlpha = Math.min(d.alpha, (d.life / 4) * d.alpha);
      ctx.fillStyle = d.color;
      ctx.beginPath();
      ctx.ellipse(d.x, d.y, d.radius, d.radius * 0.72, d.seed, 0, Math.PI * 2);
      ctx.fill();
      if (d.kind !== 'scorch') {
        ctx.beginPath();
        ctx.arc(d.x + Math.cos(d.seed) * d.radius * 0.75, d.y + Math.sin(d.seed) * d.radius * 0.65, d.radius * 0.34, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // Acid puddles
    for (const pud of this.puddles) {
      const alpha = Math.min(1, pud.life / 1.4);
      ctx.save();
      ctx.globalAlpha = 0.62 * alpha;
      ctx.fillStyle = '#4d7c0f';
      ctx.beginPath();
      ctx.ellipse(pud.x, pud.y, pud.radius, pud.radius * 0.76, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#a3e635';
      ctx.lineWidth = 3;
      ctx.stroke();
      // Bubbles
      ctx.fillStyle = '#bef264';
      const br = 4 + Math.sin(this.time * 7 + pud.x) * 2;
      ctx.beginPath();
      ctx.arc(pud.x - 14, pud.y - 6, br, 0, Math.PI * 2);
      ctx.arc(pud.x + 12, pud.y + 8, Math.max(2, br - 1.5), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Shell casings
    for (const s of this.shells) {
      ctx.save();
      ctx.translate(s.x, s.y - s.z * 0.6);
      ctx.rotate(s.angle);
      ctx.globalAlpha = Math.min(1, s.life);
      ctx.fillStyle = s.kind === 'red' ? '#ef4444' : s.kind === 'plasma' ? '#38bdf8' : '#facc15';
      ctx.fillRect(-3.5, -1.6, 7, 3.2);
      ctx.restore();
    }

    // Shockwaves
    for (const sw of this.shockwaves) {
      ctx.save();
      ctx.strokeStyle = sw.color;
      ctx.lineWidth = 8 * (sw.life / sw.maxLife);
      ctx.globalAlpha = sw.life / sw.maxLife;
      ctx.beginPath();
      ctx.arc(sw.x, sw.y, sw.r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Target-lock aim assist reticle & laser sight
    if (this.mode === 'PLAYING' && this.aimStick.active) {
      const p = this.player;
      const weaponRange = WEAPONS[this.save.equippedWeapon].range;
      const lockedDist = this.assistedTarget
        ? Math.hypot(this.assistedTarget.x - p.x, this.assistedTarget.y - p.y)
        : this.hasTargetInFiringLine(p.angle, weaponRange);
      const isLocked = lockedDist !== null;
      const laserLen = isLocked ? Math.min(340, lockedDist) : Math.min(340, weaponRange * 0.65);
      const barrel = this.getWeaponBarrelTip(this.save.equippedWeapon);
      const sx = barrel.x;
      const sy = barrel.y;
      const ex = sx + Math.cos(p.angle) * laserLen;
      const ey = sy + Math.sin(p.angle) * laserLen;

      ctx.save();
      ctx.strokeStyle = isLocked ? 'rgba(251, 191, 36, 0.72)' : 'rgba(255, 255, 255, 0.26)';
      ctx.lineWidth = isLocked ? 2.5 : 1.5;
      if (!isLocked) ctx.setLineDash([8, 8]);
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(ex, ey);
      ctx.stroke();
      if (isLocked) {
        ctx.fillStyle = 'rgba(251, 191, 36, 0.9)';
        ctx.beginPath();
        ctx.arc(ex, ey, 4, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    if (this.mode === 'PLAYING' && this.assistedTarget && this.zombies.includes(this.assistedTarget)) {
      const tz = this.assistedTarget;
      const r = tz.radius + 9 + Math.sin(this.time * 12) * 2.5;
      ctx.save();
      ctx.translate(tz.x, tz.y);
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.85)';
      ctx.lineWidth = 2.5;
      ctx.setLineDash([7, 5]);
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Boss charge & slam telegraph cues
    for (const z of this.zombies) {
      if (z.type === 'boss' && z.state === 'windup') {
        ctx.save();
        ctx.strokeStyle = 'rgba(239, 68, 68, 0.72)';
        ctx.lineWidth = z.radius * 1.4;
        ctx.beginPath();
        ctx.moveTo(z.x, z.y);
        ctx.lineTo(z.x + z.chargeDirX * 320, z.y + z.chargeDirY * 320);
        ctx.stroke();
        ctx.restore();
      } else if (z.type === 'boss' && z.state === 'slam') {
        const prog = Math.max(0, Math.min(1, 1 - z.stateTimer / 0.55));
        ctx.save();
        ctx.fillStyle = `rgba(239, 68, 68, ${(0.12 + prog * 0.22).toFixed(3)})`;
        ctx.strokeStyle = 'rgba(239, 68, 68, 0.85)';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(z.x, z.y, 215 * prog, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      } else if (z.type === 'leaper' && z.state === 'windup') {
        ctx.save();
        ctx.strokeStyle = 'rgba(192, 132, 252, 0.85)';
        ctx.lineWidth = 10;
        ctx.setLineDash([12, 8]);
        ctx.beginPath();
        ctx.moveTo(z.x, z.y);
        ctx.lineTo(z.x + z.chargeDirX * 195, z.y + z.chargeDirY * 195);
        ctx.stroke();
        ctx.restore();
      } else if (z.type === 'juggernaut' && z.state === 'slam') {
        const prog = Math.max(0, Math.min(1, 1 - z.stateTimer / 0.52));
        ctx.save();
        ctx.fillStyle = `rgba(251, 146, 60, ${(0.12 + prog * 0.22).toFixed(3)})`;
        ctx.strokeStyle = 'rgba(251, 146, 60, 0.9)';
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.arc(z.x, z.y, 155 * prog, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    }

    // Pickups
    for (const pk of this.pickups) {
      this.drawPickup(ctx, pk);
    }

    // 2.5D Props
    for (const prop of this.props) {
      if (!prop.destroyed) this.drawProp(ctx, prop);
    }

    // 2.5D Obstacles
    for (const obs of this.obstacles) {
      this.drawObstacle(ctx, obs);
    }

    // Afterimages
    for (const ai of this.afterimages) {
      ctx.save();
      ctx.globalAlpha = ai.life * 2.2;
      ctx.fillStyle = '#38bdf8';
      ctx.beginPath();
      ctx.arc(ai.x, ai.y, 18, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Depth-sorted characters (zombies + player/helicopter + turrets + helper drone)
    const drawList: Array<{ y: number; draw: () => void }> = [];
    if (this.mode !== 'MENU') {
      if (!this.heliEvac.active) {
        drawList.push({ y: this.player.y, draw: () => this.drawPlayer(ctx) });
        if (this.coopRole !== 'solo' && this.remotePlayer) {
          drawList.push({ y: this.remotePlayer.y, draw: () => this.drawRemotePlayer(ctx) });
        }
      }
      for (const tr of this.turrets) {
        drawList.push({ y: tr.y, draw: () => this.drawTurret(ctx, tr) });
      }
      if (this.save.droneLevel > 0) {
        drawList.push({ y: this.drone.y + 40, draw: () => this.drawDrone(ctx) });
      }
    }
    for (const z of this.zombies) {
      drawList.push({ y: z.y, draw: () => this.drawZombie(ctx, z) });
    }
    drawList.sort((a, b) => a.y - b.y);
    for (const item of drawList) item.draw();

    // Helicopter rendered above ground zombies when in Evacuation Defense!
    if (this.mode !== 'MENU' && this.heliEvac.active) {
      this.drawHelicopter(ctx);
    }

    // Grenade Aiming Trajectory Arc & Blast Radius Indicator
    if (this.mode === 'PLAYING' && this.grenadeAiming && this.save.grenades > 0) {
      this.drawGrenadePreview(ctx);
    }

    // Grenades
    for (const g of this.grenades) {
      ctx.fillStyle = 'rgba(0,0,0,0.42)';
      ctx.beginPath();
      ctx.ellipse(g.x, g.y + 6, 9 + g.z * 0.04, 5 + g.z * 0.02, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.save();
      ctx.translate(g.x, g.y - g.z * 0.72);
      ctx.rotate(g.angle);
      ctx.fillStyle = '#3f6212';
      ctx.strokeStyle = '#09090b';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.ellipse(0, 0, 9.5, 7.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // Lever cap
      ctx.fillStyle = '#71717a';
      ctx.fillRect(-3, -10, 6, 4);
      if (Math.sin(this.time * (g.fuse < 0.4 ? 38 : 22)) > 0) {
        ctx.fillStyle = '#ef4444';
        ctx.beginPath();
        ctx.arc(0, -1, 3.2, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // Bullets & tracers
    for (const b of this.bullets) {
      if (!b.active) continue;
      if (b.fromEnemy) {
        ctx.fillStyle = '#a3e635';
        ctx.strokeStyle = '#1a2e05';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      } else if (b.weaponId === 'rpg') {
        const a = Math.atan2(b.vy, b.vx);
        ctx.save();
        ctx.translate(b.x, b.y);
        ctx.rotate(a);
        ctx.fillStyle = '#ef4444';
        ctx.strokeStyle = '#09090b';
        ctx.lineWidth = 2;
        ctx.fillRect(-10, -4.5, 20, 9);
        ctx.strokeRect(-10, -4.5, 20, 9);
        ctx.fillStyle = '#fde047';
        ctx.beginPath();
        ctx.moveTo(-10, -3.5);
        ctx.lineTo(-19, 0);
        ctx.lineTo(-10, 3.5);
        ctx.fill();
        ctx.restore();
      } else {
        ctx.strokeStyle = b.tracerColor;
        ctx.lineWidth = b.weaponId === 'plasma' ? 5 : b.isCrit ? 4 : 3;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(b.prevX, b.prevY);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
    }

    // Particles
    for (const pt of this.particles) {
      if (!pt.active) continue;
      ctx.save();
      ctx.globalAlpha = pt.alpha;
      ctx.fillStyle = pt.color;
      if (pt.kind === 'debris') {
        ctx.translate(pt.x, pt.y);
        ctx.rotate(pt.angle);
        ctx.fillRect(-pt.size / 2, -pt.size / 2, pt.size, pt.size * 0.7);
      } else {
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // Floating damage / cash numbers
    for (const ft of this.texts) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, ft.life / (ft.maxLife * 0.6));
      ctx.font = `800 ${Math.round(16 * ft.scale)}px "Barlow Condensed", sans-serif`;
      ctx.textAlign = 'center';
      ctx.lineWidth = 4;
      ctx.strokeStyle = '#09090b';
      ctx.strokeText(ft.text, ft.x, ft.y);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, ft.x, ft.y);
      ctx.restore();
    }

    ctx.restore();

    // Theme atmosphere & vignette overlays
    this.drawAtmosphere(ctx);

    // High-speed wind streaks during Helicopter Evacuation
    if (this.mode === 'PLAYING' && this.heliEvac.active) {
      ctx.save();
      ctx.strokeStyle = 'rgba(241, 245, 249, 0.25)';
      ctx.lineWidth = 1.6;
      for (const ws of this.windStreaks) {
        ctx.globalAlpha = ws.alpha;
        ctx.beginPath();
        ctx.moveTo(ws.x, ws.y);
        ctx.lineTo(ws.x, ws.y + ws.len);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Off-screen zombie arrows when few remain
    if (this.mode === 'PLAYING' && this.zombies.length > 0 && this.zombies.length <= 6) {
      this.drawOffscreenIndicators(ctx, cx, cy);
    }

    // Impact / damage flashes
    if (this.flashOverlay > 0.01) {
      ctx.save();
      ctx.globalAlpha = this.flashOverlay;
      ctx.fillStyle = this.flashColor;
      ctx.fillRect(0, 0, this.viewW, this.viewH);
      ctx.restore();
    }
    const lowHpFactor = this.mode === 'PLAYING' ? Math.max(0, 1 - this.player.hp / (this.player.maxHp * 0.35)) : 0;
    const redAlpha = Math.max(this.damageVignette * 0.45, lowHpFactor * (0.28 + Math.sin(this.time * 7) * 0.1));
    if (redAlpha > 0.01) {
      const rg = ctx.createRadialGradient(
        this.viewW / 2,
        this.viewH / 2,
        Math.min(this.viewW, this.viewH) * 0.28,
        this.viewW / 2,
        this.viewH / 2,
        Math.max(this.viewW, this.viewH) * 0.72
      );
      rg.addColorStop(0, 'rgba(220,38,38,0)');
      rg.addColorStop(1, `rgba(220,38,38,${redAlpha.toFixed(3)})`);
      ctx.fillStyle = rg;
      ctx.fillRect(0, 0, this.viewW, this.viewH);
    }

    // Crosshair for desktop mouse
    if (this.mode === 'PLAYING' && this.hasMouseMoved && !this.isTouchActive) {
      ctx.save();
      ctx.translate(this.mouseX, this.mouseY);
      ctx.strokeStyle = 'rgba(253, 224, 71, 0.9)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, 10, 0, Math.PI * 2);
      ctx.moveTo(-15, 0);
      ctx.lineTo(-6, 0);
      ctx.moveTo(6, 0);
      ctx.lineTo(15, 0);
      ctx.moveTo(0, -15);
      ctx.lineTo(0, -6);
      ctx.moveTo(0, 6);
      ctx.lineTo(0, 15);
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawAtmosphere(ctx: CanvasRenderingContext2D) {
    // Theme subtle lighting wash
    if (this.theme === 'highway') {
      ctx.fillStyle = 'rgba(245, 130, 50, 0.07)';
      ctx.fillRect(0, 0, this.viewW, this.viewH);
    } else if (this.theme === 'hospital') {
      ctx.fillStyle = 'rgba(20, 62, 78, 0.16)';
      ctx.fillRect(0, 0, this.viewW, this.viewH);
    } else if (this.theme === 'harbor') {
      ctx.fillStyle = 'rgba(14, 58, 92, 0.2)';
      ctx.fillRect(0, 0, this.viewW, this.viewH);
      // Light diagonal storm rain streaks
      ctx.save();
      ctx.strokeStyle = 'rgba(186, 230, 253, 0.16)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (let i = 0; i < 24; i++) {
        const rx = ((i * 97 + this.time * 420) % (this.viewW + 140)) - 70;
        const ry = ((i * 61 + this.time * 680) % (this.viewH + 140)) - 70;
        ctx.moveTo(rx, ry);
        ctx.lineTo(rx - 14, ry + 24);
      }
      ctx.stroke();
      ctx.restore();
    } else if (this.theme === 'bunker') {
      ctx.fillStyle = 'rgba(146, 64, 14, 0.12)';
      ctx.fillRect(0, 0, this.viewW, this.viewH);
    } else {
      ctx.fillStyle = 'rgba(130, 20, 34, 0.14)';
      ctx.fillRect(0, 0, this.viewW, this.viewH);
    }

    // Comic dark vignette
    const vg = ctx.createRadialGradient(
      this.viewW / 2,
      this.viewH / 2,
      Math.min(this.viewW, this.viewH) * 0.34,
      this.viewW / 2,
      this.viewH / 2,
      Math.max(this.viewW, this.viewH) * 0.78
    );
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, this.mode === 'MENU' ? 'rgba(6,6,10,0.72)' : 'rgba(6,6,10,0.46)');
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, this.viewW, this.viewH);
  }

  private drawOffscreenIndicators(ctx: CanvasRenderingContext2D, cx: number, cy: number) {
    for (const z of this.zombies) {
      const sx = (z.x - cx) * this.zoom + this.viewW / 2;
      const sy = (z.y - cy) * this.zoom + this.viewH / 2;
      if (sx > 24 && sx < this.viewW - 24 && sy > 24 && sy < this.viewH - 24) continue;
      const a = Math.atan2(sy - this.viewH / 2, sx - this.viewW / 2);
      const px = Math.max(36, Math.min(this.viewW - 36, sx));
      const py = Math.max(68, Math.min(this.viewH - 80, sy));
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(a);
      ctx.fillStyle = z.type === 'boss' ? '#ef4444' : '#f59e0b';
      ctx.strokeStyle = '#09090b';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(11, 0);
      ctx.lineTo(-7, -7);
      ctx.lineTo(-4, 0);
      ctx.lineTo(-7, 7);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawObstacle(ctx: CanvasRenderingContext2D, o: MapObstacle) {
    const ext = 16; // 2.5D top extrusion height
    // Ground shadow
    ctx.fillStyle = 'rgba(0,0,0,0.42)';
    ctx.fillRect(o.x + 8, o.y + 10, o.w, o.h);

    // Front extruded wall
    ctx.fillStyle = '#18181b';
    ctx.strokeStyle = '#09090b';
    ctx.lineWidth = 3;
    ctx.fillRect(o.x, o.y + o.h - ext, o.w, ext);
    ctx.strokeRect(o.x, o.y + o.h - ext, o.w, ext);

    // Top roof surface shifted up slightly
    ctx.fillStyle = o.color;
    ctx.fillRect(o.x, o.y - 6, o.w, o.h - ext + 6);
    ctx.strokeRect(o.x, o.y - 6, o.w, o.h - ext + 6);

    if (o.kind === 'car' || o.kind === 'ambulance') {
      // Windshield + rear glass
      ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
      ctx.fillRect(o.x + 22, o.y + 2, 26, o.h - ext - 10);
      ctx.fillRect(o.x + o.w - 42, o.y + 2, 20, o.h - ext - 10);
      if (o.kind === 'ambulance') {
        // Red cross on roof
        ctx.fillStyle = '#dc2626';
        const rx = o.x + o.w * 0.45;
        const ry = o.y + (o.h - ext) * 0.42;
        ctx.fillRect(rx - 14, ry - 5, 28, 10);
        ctx.fillRect(rx - 5, ry - 14, 10, 28);
        // Flashing ambulance siren lights!
        const blink = Math.floor(this.time * 5.5) % 2 === 0;
        const lc = blink ? 'rgba(239,68,68,0.45)' : 'rgba(56,189,248,0.45)';
        ctx.fillStyle = lc;
        ctx.beginPath();
        ctx.arc(o.x + 18, o.y + (o.h - ext) / 2, 46, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = blink ? '#ef4444' : '#38bdf8';
        ctx.fillRect(o.x + 12, o.y + 8, 8, o.h - ext - 22);
      }
    } else if (o.kind === 'barrier') {
      ctx.fillStyle = o.accent || '#f59e0b';
      for (let bx = o.x + 12; bx < o.x + o.w - 18; bx += 32) {
        ctx.fillRect(bx, o.y + o.h - ext + 4, 16, 7);
      }
    }
  }

  private drawProp(ctx: CanvasRenderingContext2D, prop: MapProp) {
    ctx.save();
    ctx.translate(prop.x, prop.y);
    // Shadow
    ctx.fillStyle = 'rgba(0,0,0,0.4)';
    ctx.beginPath();
    ctx.ellipse(4, 10, prop.radius * 1.05, prop.radius * 0.65, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#09090b';
    ctx.lineWidth = 3;

    if (prop.kind === 'fuel' || prop.kind === 'toxic') {
      const base = prop.hitFlash > 0.2 ? '#ffffff' : prop.kind === 'toxic' ? '#4d7c0f' : '#dc2626';
      const top = prop.hitFlash > 0.2 ? '#fde047' : prop.kind === 'toxic' ? '#a3e635' : '#ef4444';
      if (prop.kind === 'toxic') {
        const glow = ctx.createRadialGradient(0, 0, 6, 0, 0, 44);
        glow.addColorStop(0, 'rgba(163, 230, 53, 0.35)');
        glow.addColorStop(1, 'rgba(163, 230, 53, 0)');
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(0, 0, 44, 0, Math.PI * 2);
        ctx.fill();
      }
      // Body
      ctx.fillStyle = base;
      ctx.fillRect(-15, -14, 30, 26);
      ctx.strokeRect(-15, -14, 30, 26);
      // Top rim
      ctx.fillStyle = top;
      ctx.beginPath();
      ctx.ellipse(0, -14, 15, 8, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // Hazard stripe
      ctx.fillStyle = prop.kind === 'toxic' ? '#1a2e05' : '#fde047';
      ctx.fillRect(-14, -4, 28, 7);
    } else {
      // Wooden supply crate
      ctx.fillStyle = prop.hitFlash > 0.2 ? '#fef3c7' : '#92400e';
      ctx.fillRect(-19, -19, 38, 38);
      ctx.strokeRect(-19, -19, 38, 38);
      ctx.fillStyle = prop.hitFlash > 0.2 ? '#fff' : '#b45309';
      ctx.fillRect(-14, -14, 28, 28);
      ctx.strokeStyle = '#451a03';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(-14, -14);
      ctx.lineTo(14, 14);
      ctx.moveTo(14, -14);
      ctx.lineTo(-14, 14);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawPickup(ctx: CanvasRenderingContext2D, pk: Pickup) {
    const bobY = Math.sin(pk.bob) * 4;
    ctx.save();
    ctx.translate(pk.x, pk.y);
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.beginPath();
    ctx.ellipse(0, 10, 10, 5, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.translate(0, bobY);
    ctx.strokeStyle = '#09090b';
    ctx.lineWidth = 2.5;

    if (pk.kind === 'coin' || pk.kind === 'bigcoin') {
      const r = pk.kind === 'bigcoin' ? 10 : 7.5;
      ctx.fillStyle = pk.kind === 'bigcoin' ? '#f59e0b' : '#facc15';
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#fef9c3';
      ctx.beginPath();
      ctx.arc(-2, -2, r * 0.36, 0, Math.PI * 2);
      ctx.fill();
    } else if (pk.kind === 'medkit') {
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(-11, -9, 22, 18);
      ctx.strokeRect(-11, -9, 22, 18);
      ctx.fillStyle = '#ef4444';
      ctx.fillRect(-3, -6, 6, 12);
      ctx.fillRect(-6, -3, 12, 6);
    } else if (pk.kind === 'shield') {
      ctx.fillStyle = '#38bdf8';
      ctx.beginPath();
      ctx.moveTo(0, -11);
      ctx.lineTo(10, -5);
      ctx.lineTo(8, 5);
      ctx.lineTo(0, 11);
      ctx.lineTo(-8, 5);
      ctx.lineTo(-10, -5);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else if (pk.kind === 'overdrive') {
      const glow = ctx.createRadialGradient(0, 0, 2, 0, 0, 20);
      glow.addColorStop(0, 'rgba(251, 191, 36, 0.65)');
      glow.addColorStop(1, 'rgba(251, 191, 36, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(0, 0, 20, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#f59e0b';
      ctx.beginPath();
      ctx.arc(0, 0, 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#fef9c3';
      ctx.beginPath();
      ctx.moveTo(1, -7);
      ctx.lineTo(-4, 1);
      ctx.lineTo(0, 1);
      ctx.lineTo(-1, 7);
      ctx.lineTo(4, -1);
      ctx.lineTo(0, -1);
      ctx.closePath();
      ctx.fill();
    } else if (pk.kind === 'cryo') {
      const glow = ctx.createRadialGradient(0, 0, 2, 0, 0, 20);
      glow.addColorStop(0, 'rgba(56, 189, 248, 0.65)');
      glow.addColorStop(1, 'rgba(56, 189, 248, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(0, 0, 20, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#0ea5e9';
      ctx.beginPath();
      ctx.arc(0, 0, 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = '#e0f2fe';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(0, -6);
      ctx.lineTo(0, 6);
      ctx.moveTo(-6, 0);
      ctx.lineTo(6, 0);
      ctx.moveTo(-4, -4);
      ctx.lineTo(4, 4);
      ctx.moveTo(4, -4);
      ctx.lineTo(-4, 4);
      ctx.stroke();
    } else if (pk.kind === 'doublecash') {
      const glow = ctx.createRadialGradient(0, 0, 2, 0, 0, 20);
      glow.addColorStop(0, 'rgba(74, 222, 128, 0.65)');
      glow.addColorStop(1, 'rgba(74, 222, 128, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(0, 0, 20, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#16a34a';
      ctx.beginPath();
      ctx.arc(0, 0, 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#fef08a';
      ctx.font = 'bold 10px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('x2', 0, 0.5);
    } else {
      ctx.fillStyle = '#4d7c0f';
      ctx.beginPath();
      ctx.arc(0, 0, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#fb923c';
      ctx.fillRect(-3, -12, 6, 4);
    }
    ctx.restore();
  }

  private drawPlayer(ctx: CanvasRenderingContext2D) {
    const p = this.player;
    const wid = this.save.equippedWeapon;
    const stride = Math.sin(p.animPhase) * 6;

    ctx.save();
    ctx.translate(p.x, p.y);

    // Shadow
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.beginPath();
    ctx.ellipse(3, 13, 19, 10, 0, 0, Math.PI * 2);
    ctx.fill();

    // Overdrive golden aura ring
    if (this.overdriveTimer > 0) {
      ctx.save();
      ctx.strokeStyle = `rgba(251, 191, 36, ${0.55 + Math.sin(this.time * 16) * 0.25})`;
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.arc(0, 0, 26 + Math.sin(this.time * 14) * 2, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Revive / extended invincibility shield aura
    if (p.invulnTimer > 0.4) {
      ctx.save();
      const pulse = 0.5 + Math.sin(this.time * 18) * 0.25;
      ctx.fillStyle = `rgba(56, 189, 248, ${(pulse * 0.28).toFixed(3)})`;
      ctx.strokeStyle = `rgba(125, 211, 252, ${pulse.toFixed(3)})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, 31 + Math.sin(this.time * 14) * 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Rotate character torso toward aim
    ctx.rotate(p.angle);

    // Animated boots
    ctx.fillStyle = '#18181b';
    ctx.strokeStyle = '#09090b';
    ctx.lineWidth = 2;
    ctx.fillRect(-6 + stride, -13, 10, 7);
    ctx.fillRect(-6 - stride, 6, 10, 7);

    // Shoulders / jacket
    ctx.fillStyle = p.hitFlash > 0.2 ? '#f87171' : '#334155';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(-13, -16, 24, 32, 9);
    ctx.fill();
    ctx.stroke();

    // Tactical vest accent
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(-4, -10, 10, 20);

    // Weapon silhouette with recoil
    const rx = -p.recoilOffset;
    ctx.save();
    ctx.translate(rx, 7);
    ctx.strokeStyle = '#09090b';
    ctx.lineWidth = 2.5;
    if (wid === 'pistol') {
      ctx.fillStyle = '#9ca3af';
      ctx.fillRect(4, -3, 19, 6);
      ctx.strokeRect(4, -3, 19, 6);
    } else if (wid === 'shotgun') {
      ctx.fillStyle = '#78350f';
      ctx.fillRect(-2, -4, 14, 8);
      ctx.fillStyle = '#3f3f46';
      ctx.fillRect(10, -3.5, 22, 7);
      ctx.strokeRect(10, -3.5, 22, 7);
    } else if (wid === 'smg') {
      ctx.fillStyle = '#334155';
      ctx.fillRect(2, -4, 21, 8);
      ctx.strokeRect(2, -4, 21, 8);
    } else if (wid === 'ak47') {
      ctx.fillStyle = '#92400e';
      ctx.fillRect(-3, -4, 14, 8);
      ctx.fillStyle = '#27272a';
      ctx.fillRect(8, -3.5, 24, 7);
      ctx.strokeRect(8, -3.5, 24, 7);
    } else if (wid === 'plasma') {
      ctx.fillStyle = '#0284c7';
      ctx.fillRect(0, -6.5, 28, 13);
      ctx.strokeRect(0, -6.5, 28, 13);
      ctx.fillStyle = '#7dd3fc';
      ctx.fillRect(10, -3, 15, 6);
    } else {
      ctx.fillStyle = '#3f6212';
      ctx.fillRect(-6, -5.5, 36, 11);
      ctx.strokeRect(-6, -5.5, 36, 11);
      ctx.fillStyle = '#ef4444';
      ctx.fillRect(26, -6.5, 8, 13);
    }

    // Muzzle flash star & subtle glow halo aligned to exact barrel tip
    if (p.muzzleFlash > 0.12) {
      const mLen = wid === 'shotgun' || wid === 'rpg' ? 28 : wid === 'ak47' ? 24 : 18;
      const mx =
        wid === 'rpg' ? 34 : wid === 'shotgun' || wid === 'ak47' ? 32 : wid === 'plasma' ? 28 : 23;
      ctx.save();
      ctx.globalAlpha = 0.35 * p.muzzleFlash;
      ctx.fillStyle = wid === 'plasma' ? '#38bdf8' : '#f59e0b';
      ctx.beginPath();
      ctx.arc(mx + 4, 0, (wid === 'shotgun' || wid === 'rpg' ? 18 : 13) * p.muzzleFlash, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      ctx.fillStyle = wid === 'plasma' ? '#7dd3fc' : '#fef08a';
      ctx.beginPath();
      ctx.moveTo(mx, -6.5);
      ctx.lineTo(mx + mLen * p.muzzleFlash, 0);
      ctx.lineTo(mx, 6.5);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    // Helmet & visor
    ctx.fillStyle = p.hitFlash > 0.2 ? '#fff' : '#1e293b';
    ctx.strokeStyle = '#09090b';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, 12.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Visor strip
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(4, -7, 7, 14);
    ctx.strokeRect(4, -7, 7, 14);

    ctx.restore();

    // Reloading circular progress arc above head
    if (p.reloading) {
      const ratio = 1 - p.reloadTimer / p.reloadDuration;
      ctx.save();
      ctx.strokeStyle = 'rgba(0,0,0,0.65)';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(p.x, p.y - 34, 9, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(p.x, p.y - 34, 9, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ratio);
      ctx.stroke();
      ctx.restore();
    }

    // Downed pulsing ring in Co-op
    if (this.localDowned) {
      ctx.save();
      ctx.strokeStyle = `rgba(239, 68, 68, ${0.55 + Math.sin(this.time * 12) * 0.35})`;
      ctx.lineWidth = 4;
      ctx.setLineDash([8, 6]);
      ctx.beginPath();
      ctx.arc(p.x, p.y, 34, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawRemotePlayer(ctx: CanvasRenderingContext2D) {
    const rp = this.remotePlayer;
    if (!rp) return;
    const stride = Math.sin(rp.animPhase) * 6;

    ctx.save();
    ctx.translate(rp.x, rp.y);

    // Shadow
    ctx.fillStyle = 'rgba(0,0,0,0.42)';
    ctx.beginPath();
    ctx.ellipse(3, 13, 19, 10, 0, 0, Math.PI * 2);
    ctx.fill();

    // Downed revival ring
    if (rp.downed) {
      ctx.save();
      ctx.strokeStyle = 'rgba(239,68,68,0.85)';
      ctx.lineWidth = 4;
      ctx.setLineDash([7, 5]);
      ctx.beginPath();
      ctx.arc(0, 0, 36, 0, Math.PI * 2);
      ctx.stroke();
      if (rp.reviveProgress > 0) {
        ctx.setLineDash([]);
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.arc(0, 0, 42, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * rp.reviveProgress);
        ctx.stroke();
      }
      ctx.restore();
    }

    ctx.rotate(rp.angle);
    // Boots
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(-6 + stride, -13, 10, 7);
    ctx.fillRect(-6 - stride, 6, 10, 7);
    // Distinct cyan/teal co-op teammate suit
    ctx.fillStyle = rp.downed ? '#7f1d1d' : rp.hitFlash > 0.2 ? '#f87171' : '#0f766e';
    ctx.strokeStyle = '#09090b';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(-13, -16, 24, 32, 9);
    ctx.fill();
    ctx.stroke();
    // Vest stripe
    ctx.fillStyle = '#22d3ee';
    ctx.fillRect(-4, -10, 10, 20);
    // Gun silhouette
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(4, 4, 21, 6);
    ctx.strokeRect(4, 4, 21, 6);
    // Helmet & visor
    ctx.fillStyle = '#134e4a';
    ctx.beginPath();
    ctx.arc(0, 0, 12.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#fde047';
    ctx.fillRect(4, -7, 7, 14);
    ctx.restore();

    // Teammate name tag + micro HP bar
    ctx.save();
    ctx.font = 'bold 11px monospace';
    ctx.textAlign = 'center';
    ctx.fillStyle = rp.downed ? '#fca5a5' : '#67e8f9';
    ctx.fillText(rp.downed ? `${rp.name} · REVIVE` : rp.name, rp.x, rp.y - 31);
    const bw = 38;
    const ratio = Math.max(0, Math.min(1, rp.hp / Math.max(1, rp.maxHp)));
    ctx.fillStyle = 'rgba(0,0,0,0.65)';
    ctx.fillRect(rp.x - bw / 2, rp.y - 26, bw, 4);
    ctx.fillStyle = rp.downed ? '#ef4444' : '#22d3ee';
    ctx.fillRect(rp.x - bw / 2, rp.y - 26, bw * ratio, 4);
    ctx.restore();
  }

  private drawZombie(ctx: CanvasRenderingContext2D, z: Zombie) {
    ctx.save();
    ctx.translate(z.x, z.y);

    // Exploder pulsing warning ring
    if (z.type === 'exploder' && z.state === 'beep') {
      const pulse = 0.35 + Math.abs(Math.sin(this.time * 18)) * 0.45;
      ctx.strokeStyle = `rgba(249, 115, 22, ${pulse})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, 120 * (0.4 + Math.min(0.6, z.stateTimer)), 0, Math.PI * 2);
      ctx.stroke();
    }

    // Shadow
    ctx.fillStyle = 'rgba(0,0,0,0.42)';
    ctx.beginPath();
    ctx.ellipse(2, z.radius * 0.65, z.radius * 0.95, z.radius * 0.52, 0, 0, Math.PI * 2);
    ctx.fill();

    const sway = Math.sin(z.animPhase) * (z.type === 'runner' ? 6 : 3.5);
    ctx.rotate(z.angle);
    ctx.strokeStyle = '#09090b';
    ctx.lineWidth = z.type === 'boss' ? 4 : 2.8;

    if (z.type === 'stalker' && z.state === 'windup' && z.hitFlash <= 0.25) {
      ctx.globalAlpha = 0.26;
    }

    let bodyColor = '#4d7c4f';
    let headColor = '#65a35d';
    let eyeColor = '#fef08a';

    if (z.type === 'runner') {
      bodyColor = '#7f1d1d';
      headColor = '#9ca3af';
      eyeColor = '#ef4444';
    } else if (z.type === 'brute') {
      bodyColor = '#334155';
      headColor = '#586958';
      eyeColor = '#fb923c';
    } else if (z.type === 'spitter') {
      bodyColor = '#3f6212';
      headColor = '#84cc16';
      eyeColor = '#d9f99d';
    } else if (z.type === 'exploder') {
      bodyColor = Math.sin(this.time * (z.state === 'beep' ? 24 : 8)) > 0 ? '#f97316' : '#c2410c';
      headColor = '#fdba74';
      eyeColor = '#fef08a';
    } else if (z.type === 'leaper') {
      bodyColor = z.state === 'windup' ? '#7e22ce' : '#3b0764';
      headColor = '#6b21a8';
      eyeColor = '#e879f9';
    } else if (z.type === 'riot') {
      bodyColor = '#1e3a5f';
      headColor = '#334155';
      eyeColor = '#f87171';
    } else if (z.type === 'stalker') {
      bodyColor = z.state === 'sprint' ? '#4338ca' : '#1e1b4b';
      headColor = '#312e81';
      eyeColor = '#c4b5fd';
    } else if (z.type === 'medic') {
      bodyColor = '#065f46';
      headColor = '#e2e8f0';
      eyeColor = '#34d399';
    } else if (z.type === 'juggernaut') {
      bodyColor = '#27272a';
      headColor = '#44403c';
      eyeColor = '#fb923c';
    } else if (z.type === 'phantom') {
      bodyColor = '#500724';
      headColor = '#9d174d';
      eyeColor = '#fbcfe8';
    } else if (z.type === 'boss') {
      bodyColor = z.bossPhase === 3 ? '#7f1d1d' : '#27272a';
      headColor = '#526052';
      eyeColor = '#ef4444';
    }

    if (this.cryoTimer > 0) {
      bodyColor = '#0284c7';
      headColor = '#7dd3fc';
    }

    if (z.hitFlash > 0.25) {
      bodyColor = '#ffffff';
      headColor = '#ffffff';
    }

    // Reaching arms
    ctx.fillStyle = headColor;
    const armReach =
      z.type === 'boss' ? 40 : z.type === 'juggernaut' ? 32 : z.type === 'brute' ? 28 : z.type === 'leaper' || z.type === 'stalker' ? 24 : 20;
    const armW = z.type === 'boss' ? 14 : z.type === 'juggernaut' ? 12 : z.type === 'brute' ? 10 : z.type === 'leaper' ? 6 : 7;
    ctx.fillRect(4, -z.radius * 0.85, armReach + sway * 0.4, armW);
    ctx.strokeRect(4, -z.radius * 0.85, armReach + sway * 0.4, armW);
    ctx.fillRect(4, z.radius * 0.85 - armW, armReach - sway * 0.4, armW);
    ctx.strokeRect(4, z.radius * 0.85 - armW, armReach - sway * 0.4, armW);

    // Body torso
    ctx.fillStyle = bodyColor;
    ctx.beginPath();
    if (z.type === 'exploder') {
      const bloat = 1 + Math.sin(this.time * 10) * 0.08;
      ctx.arc(0, 0, z.radius * bloat, 0, Math.PI * 2);
    } else if (z.type === 'phantom') {
      // Hovering void halo behind body
      ctx.save();
      ctx.strokeStyle = '#f472b6';
      ctx.lineWidth = 3;
      ctx.setLineDash([7, 5]);
      ctx.beginPath();
      ctx.arc(0, 0, z.radius + 7, this.time * 3, this.time * 3 + Math.PI * 2);
      ctx.stroke();
      ctx.restore();
      ctx.arc(0, 0, z.radius * 0.88, 0, Math.PI * 2);
    } else {
      ctx.roundRect(-z.radius * 0.72, -z.radius * 0.88, z.radius * 1.44, z.radius * 1.76, z.radius * 0.45);
    }
    ctx.fill();
    ctx.stroke();

    // Special details
    if (z.type === 'spitter') {
      ctx.fillStyle = '#a3e635';
      ctx.beginPath();
      ctx.arc(-6, 0, 10 + Math.sin(this.time * 8) * 1.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (z.type === 'leaper') {
      // Glowing violet dorsal spines
      ctx.fillStyle = '#c084fc';
      ctx.beginPath();
      ctx.moveTo(-10, -7);
      ctx.lineTo(-17, -11);
      ctx.lineTo(-4, -3);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(-10, 7);
      ctx.lineTo(-17, 11);
      ctx.lineTo(-4, 3);
      ctx.closePath();
      ctx.fill();
    } else if (z.type === 'stalker') {
      // Twin shadow blades
      ctx.fillStyle = '#a78bfa';
      ctx.fillRect(14, -z.radius * 0.85, 14, 3.5);
      ctx.fillRect(14, z.radius * 0.85 - 3.5, 14, 3.5);
    } else if (z.type === 'medic') {
      // Pulsing emerald bio-tank + cross emblem
      ctx.fillStyle = '#34d399';
      const pulse = 8 + Math.sin(this.time * 9) * 1.8;
      ctx.beginPath();
      ctx.arc(-9, 0, pulse, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(-11.5, -5.5, 5, 11);
      ctx.fillRect(-14.5, -2.5, 11, 5);
    } else if (z.type === 'juggernaut') {
      // Heavy crimson-iron exo shoulder armor
      ctx.fillStyle = '#b91c1c';
      ctx.fillRect(-14, -z.radius - 3, 24, 10);
      ctx.fillRect(-14, z.radius - 7, 24, 10);
      ctx.strokeRect(-14, -z.radius - 3, 24, 10);
      ctx.strokeRect(-14, z.radius - 7, 24, 10);
      ctx.fillStyle = '#f59e0b';
      ctx.fillRect(6, -z.radius * 0.5, 6, z.radius);
    } else if (z.type === 'riot') {
      // Heavy front ballistic riot shield
      ctx.fillStyle = z.hitFlash > 0.25 ? '#e0f2fe' : '#475569';
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.roundRect(z.radius * 0.72, -z.radius * 1.08, 10, z.radius * 2.16, 4);
      ctx.fill();
      ctx.stroke();
      // Amber tactical caution stripe on shield
      ctx.fillStyle = '#f59e0b';
      ctx.fillRect(z.radius * 0.72 + 2, -z.radius * 0.78, 6, z.radius * 0.45);
      ctx.fillRect(z.radius * 0.72 + 2, z.radius * 0.33, 6, z.radius * 0.45);
      // Viewport slit
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(z.radius * 0.72 + 2, -5, 5, 10);
    } else if (z.type === 'boss') {
      // Shoulder spikes & armor plates
      ctx.fillStyle = '#ef4444';
      ctx.fillRect(-16, -z.radius - 4, 24, 12);
      ctx.fillRect(-16, z.radius - 8, 24, 12);
      ctx.strokeRect(-16, -z.radius - 4, 24, 12);
      ctx.strokeRect(-16, z.radius - 8, 24, 12);
    }

    // Head
    ctx.fillStyle = headColor;
    const hr = z.type === 'boss' ? 20 : z.type === 'juggernaut' ? 16 : z.type === 'brute' ? 14 : 11;
    ctx.beginPath();
    ctx.arc(z.type === 'runner' || z.type === 'leaper' || z.type === 'stalker' ? 5 : 2, 0, hr, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Glowing eyes
    ctx.fillStyle = eyeColor;
    ctx.fillRect(hr - 2, -hr * 0.45, 4, 4);
    ctx.fillRect(hr - 2, hr * 0.45 - 4, 4, 4);

    ctx.restore();

    // Compact health bar above injured non-boss zombies
    if (z.type !== 'boss' && z.hp < z.maxHp) {
      const bw = z.type === 'juggernaut' ? 48 : z.type === 'brute' ? 44 : z.type === 'phantom' || z.type === 'medic' ? 34 : 28;
      const ratio = Math.max(0, z.hp / z.maxHp);
      ctx.fillStyle = 'rgba(0,0,0,0.68)';
      ctx.fillRect(z.x - bw / 2, z.y - z.radius - 13, bw, 5);
      ctx.fillStyle =
        z.type === 'juggernaut'
          ? '#fb923c'
          : z.type === 'medic'
            ? '#34d399'
            : z.type === 'phantom'
              ? '#f472b6'
              : z.type === 'stalker'
                ? '#a78bfa'
                : z.type === 'brute'
                  ? '#f59e0b'
                  : '#ef4444';
      ctx.fillRect(z.x - bw / 2 + 1, z.y - z.radius - 12, (bw - 2) * ratio, 3);
    }
  }

  private emitHud() {
    const stageCfg = STAGES[this.stageIndex - 1];
    const wid = this.save.equippedWeapon;
    const wStats = getWeaponStats(wid, this.save.weaponLevels[wid]);
    const boss = this.zombies.find((z) => z.type === 'boss');

    this.onHudUpdate({
      mode: this.mode,
      stage: this.stageIndex,
      stageName: stageCfg.name,
      stageNameAr: stageCfg.nameAr,
      theme: stageCfg.theme,
      wave: this.coopRole === 'guest' ? this.coopGuestWave : this.waveIndex + 1,
      totalWaves: this.coopRole === 'guest' ? this.coopGuestTotalWaves : stageCfg.waves.length,
      zombiesRemaining:
        this.coopRole === 'guest'
          ? this.zombies.length + this.coopGuestSpawnLeft
          : this.zombies.length + this.spawnQueue.length,
      hp: Math.ceil(this.player.hp),
      maxHp: this.player.maxHp,
      shield: Math.ceil(this.player.shield),
      maxShield: this.player.maxShield,
      cash: this.save.cash,
      score: this.score,
      stageKills: this.stageKills,
      stageHeadshots: this.stageHeadshots,
      stageCashEarned: this.stageCashEarned,
      bestCombo: this.bestCombo,
      combo: this.combo,
      comboTimerRatio: Math.max(0, Math.min(1, this.comboTimer / COMBO_WINDOW)),
      multiplier: this.getComboMultiplier(),
      weapon: wid,
      ammo: this.weaponAmmo[wid],
      magSize: wStats.magSize,
      reloading: this.player.reloading,
      reloadRatio: this.player.reloading ? 1 - this.player.reloadTimer / this.player.reloadDuration : 1,
      dashReadyRatio: Math.max(0, Math.min(1, 1 - this.player.dashCd / 2.0)),
      grenades: this.save.grenades,
      maxGrenades: getPlayerMaxGrenades(this.save.upgrades),
      medkits: this.save.medkits,
      turrets: this.save.turrets,
      maxTurrets: MAX_TURRETS,
      droneLevel: this.save.droneLevel,
      boss: boss
        ? {
            name: boss.bossName || 'BOSS',
            hp: Math.max(0, Math.ceil(boss.hp)),
            maxHp: boss.maxHp,
            phase: boss.bossPhase,
          }
        : null,
      banner: this.banner
        ? { text: this.banner.text, sub: this.banner.sub, color: this.banner.color, id: this.banner.id }
        : null,
      callout: this.callout
        ? { text: this.callout.text, color: this.callout.color, id: this.callout.id }
        : null,
      ownedWeapons: [...this.save.ownedWeapons],
      weaponAmmoMap: { ...this.weaponAmmo },
      isTouchActive: this.isTouchActive,
      waveWarning: this.waveWarning,
      canRevive: !this.reviveUsed,
      buffs: {
        overdrive: this.overdriveTimer,
        cryo: this.cryoTimer,
        doublecash: this.doubleCashTimer,
      },
      heliEvac: this.heliEvac.active
        ? {
            active: true,
            timeLeft: this.heliEvac.timeLeft,
            totalTime: this.heliEvac.totalTime,
            nextCityEn: this.heliEvac.nextCityEn,
            nextCityAr: this.heliEvac.nextCityAr,
          }
        : null,
      occlusion: this.computeControlOcclusion(),
      coop:
        this.coopRole !== 'solo'
          ? {
              active: true,
              role: this.coopRole,
              roomCode: this.coopRoomCode,
              mateName: this.remotePlayer?.name || (this.coopRole === 'host' ? 'P2' : 'P1'),
              mateHp: this.remotePlayer ? Math.ceil(this.remotePlayer.hp) : 0,
              mateMaxHp: this.remotePlayer?.maxHp || 100,
              mateDowned: Boolean(this.remotePlayer?.downed),
              localDowned: this.localDowned,
              difficultyBoostPct: 45,
            }
          : null,
    });
  }

  private computeControlOcclusion() {
    const empty = { leftPad: false, rightStick: false, actionButtons: false, weaponBar: false };
    if (this.mode !== 'PLAYING') return empty;
    const halfW = this.viewW / (2 * this.zoom);
    const halfH = this.viewH / (2 * this.zoom);
    const cx = WORLD_WIDTH > halfW * 2 ? Math.max(halfW, Math.min(WORLD_WIDTH - halfW, this.camX)) : WORLD_WIDTH / 2;
    const cy = WORLD_HEIGHT > halfH * 2 ? Math.max(halfH, Math.min(WORLD_HEIGHT - halfH, this.camY)) : WORLD_HEIGHT / 2;

    const toScreen = (wx: number, wy: number) => ({
      x: (wx - cx) * this.zoom + this.viewW / 2,
      y: (wy - cy) * this.zoom + this.viewH / 2,
    });

    const compact = this.viewW < 640;
    const leftEdge = compact ? 140 : 175;
    const rightStickLeft = this.viewW - (compact ? 128 : 165);
    const actionLeft = this.viewW - (compact ? 245 : 335);
    const weaponMinX = compact ? 120 : this.viewW * 0.22;
    const weaponMaxX = compact ? actionLeft + 10 : this.viewW * 0.72;

    const checkPoint = (sx: number, sy: number, pad = 28) => {
      if (sy > this.viewH - 185 - pad && sx < leftEdge + pad) empty.leftPad = true;
      if (sy > this.viewH - 185 - pad && sx > rightStickLeft - pad) empty.rightStick = true;
      if (sy > this.viewH - 148 - pad && sx > actionLeft - pad && sx < rightStickLeft + pad) {
        empty.actionButtons = true;
      }
      if (sy > this.viewH - 92 - pad && sx > weaponMinX - pad && sx < weaponMaxX + pad) {
        empty.weaponBar = true;
      }
    };

    const ps = toScreen(this.player.x, this.player.y);
    checkPoint(ps.x, ps.y, 40);

    for (let i = 0; i < this.zombies.length; i++) {
      const z = this.zombies[i];
      const zs = toScreen(z.x, z.y);
      if (zs.y < this.viewH - 220) continue;
      checkPoint(zs.x, zs.y, 26);
      if (empty.leftPad && empty.rightStick && empty.actionButtons && empty.weaponBar) break;
    }

    return empty;
  }

  private drawGrenadePreview(ctx: CanvasRenderingContext2D) {
    const p = this.player;
    const { targetX, targetY } = this.computeGrenadeThrowParams();
    const blastR = 182;

    // Parabolic dotted arc from player to landing zone
    ctx.save();
    ctx.strokeStyle = 'rgba(251, 146, 60, 0.85)';
    ctx.lineWidth = 3;
    ctx.setLineDash([7, 7]);
    ctx.beginPath();
    const steps = 18;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const x = p.x + (targetX - p.x) * t;
      const y = p.y + (targetY - p.y) * t - Math.sin(t * Math.PI) * 95;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    // Pulsing blast radius landing circle
    const pulse = 0.22 + Math.sin(this.time * 10) * 0.08;
    ctx.setLineDash([10, 6]);
    ctx.fillStyle = `rgba(249, 115, 22, ${pulse.toFixed(3)})`;
    ctx.strokeStyle = 'rgba(253, 224, 71, 0.9)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(targetX, targetY, blastR * 0.62, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.setLineDash([]);
    ctx.fillStyle = '#fde047';
    ctx.beginPath();
    ctx.arc(targetX, targetY, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private drawHelicopter(ctx: CanvasRenderingContext2D) {
    const p = this.player;
    const h = this.heliEvac;
    const wid = this.save.equippedWeapon;
    const bob = Math.sin(this.time * 4.5) * 4;

    ctx.save();
    ctx.translate(p.x, p.y);

    // Large ground shadow cast beneath low-flying helicopter
    ctx.fillStyle = 'rgba(0,0,0,0.34)';
    ctx.beginPath();
    ctx.ellipse(38, 66, 78, 34, 0, 0, Math.PI * 2);
    ctx.fill();

    // Rotor wash dust ring on the ground
    ctx.strokeStyle = `rgba(226, 232, 240, ${(0.1 + Math.sin(this.time * 24) * 0.04).toFixed(3)})`;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 12, 82 + Math.sin(this.time * 28) * 6, 0, Math.PI * 2);
    ctx.stroke();

    // Subtle banking tilt when strafing left/right
    ctx.translate(0, bob);
    ctx.rotate(h.bankAngle);

    // Sweeping searchlight cone aimed with player's weapon!
    ctx.save();
    ctx.rotate(p.angle);
    const beam = ctx.createLinearGradient(20, 0, 360, 0);
    beam.addColorStop(0, 'rgba(254, 249, 195, 0.28)');
    beam.addColorStop(1, 'rgba(254, 249, 195, 0)');
    ctx.fillStyle = beam;
    ctx.beginPath();
    ctx.moveTo(22, -16);
    ctx.lineTo(360, -95);
    ctx.lineTo(360, 95);
    ctx.lineTo(22, 16);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Landing skids
    ctx.strokeStyle = '#09090b';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(-40, -34);
    ctx.lineTo(42, -34);
    ctx.moveTo(-40, 34);
    ctx.lineTo(42, 34);
    ctx.stroke();
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-38, -34);
    ctx.lineTo(40, -34);
    ctx.moveTo(-38, 34);
    ctx.lineTo(40, 34);
    ctx.stroke();

    // Tail boom extending upward/back
    ctx.fillStyle = '#365314';
    ctx.strokeStyle = '#09090b';
    ctx.lineWidth = 3;
    ctx.fillRect(-10, -108, 20, 74);
    ctx.strokeRect(-10, -108, 20, 74);
    // Horizontal stabilizer fin
    ctx.fillStyle = '#3f6212';
    ctx.fillRect(-30, -94, 60, 12);
    ctx.strokeRect(-30, -94, 60, 12);
    // Spinning tail rotor blur
    ctx.save();
    ctx.translate(14, -104);
    ctx.fillStyle = 'rgba(226, 232, 240, 0.55)';
    ctx.fillRect(-3, -18, 6, 36);
    ctx.restore();

    // Main military fuselage body
    ctx.fillStyle = p.hitFlash > 0.2 ? '#f87171' : '#3f6212';
    ctx.strokeStyle = '#09090b';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.roundRect(-34, -44, 68, 92, 28);
    ctx.fill();
    ctx.stroke();

    // Side tactical stripes
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(-32, -8, 64, 9);

    // Armored cockpit glass facing flight direction (bottom edge = forward)
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.roundRect(-24, 16, 48, 26, 12);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = 'rgba(125, 211, 252, 0.45)';
    ctx.beginPath();
    ctx.roundRect(-18, 20, 16, 14, 5);
    ctx.fill();

    // Door gunner turret mount (player aiming & firing weapon 360°!)
    ctx.save();
    ctx.rotate(p.angle);
    ctx.fillStyle = '#1e293b';
    ctx.beginPath();
    ctx.arc(0, 0, 15, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = wid === 'plasma' ? '#38bdf8' : wid === 'rpg' ? '#ef4444' : '#cbd5e1';
    ctx.fillRect(6, 2, 28 - p.recoilOffset * 0.4, 8);
    ctx.strokeRect(6, 2, 28 - p.recoilOffset * 0.4, 8);
    if (p.muzzleFlash > 0.12) {
      ctx.fillStyle = wid === 'plasma' ? '#7dd3fc' : '#fef08a';
      ctx.beginPath();
      ctx.moveTo(34, -2);
      ctx.lineTo(34 + 28 * p.muzzleFlash, 6);
      ctx.lineTo(34, 14);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    // Flashing red/white aviation beacon lights
    const blink = Math.floor(this.time * 5) % 2 === 0;
    ctx.fillStyle = blink ? '#ef4444' : '#7f1d1d';
    ctx.beginPath();
    ctx.arc(-32, -14, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = !blink ? '#22c55e' : '#14532d';
    ctx.beginPath();
    ctx.arc(32, -14, 4.5, 0, Math.PI * 2);
    ctx.fill();

    // Spinning Main Rotor Blades with motion-blur disc
    ctx.fillStyle = 'rgba(15, 23, 42, 0.18)';
    ctx.beginPath();
    ctx.arc(0, 0, 108, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    ctx.rotate(h.rotorAngle);
    ctx.fillStyle = 'rgba(24, 24, 27, 0.72)';
    ctx.fillRect(-108, -4.5, 216, 9);
    ctx.fillRect(-4.5, -108, 9, 216);
    ctx.fillStyle = 'rgba(245, 158, 11, 0.65)';
    ctx.fillRect(-108, -4.5, 12, 9);
    ctx.fillRect(96, -4.5, 12, 9);
    ctx.fillRect(-4.5, -108, 9, 12);
    ctx.fillRect(-4.5, 96, 9, 12);
    ctx.restore();

    // Central rotor hub
    ctx.fillStyle = '#18181b';
    ctx.strokeStyle = '#09090b';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(0, 0, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Revive shield glow if active
    if (p.invulnTimer > 0.4) {
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.65)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, 62 + Math.sin(this.time * 16) * 3, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.restore();
  }

  private updateDrone(dt: number) {
    if (this.save.droneLevel <= 0) return;
    const d = this.drone;
    d.orbitAngle += dt * 1.9;
    d.muzzleFlash = Math.max(0, d.muzzleFlash - dt * 14);
    d.fireCd = Math.max(0, d.fireCd - dt);

    const tx = this.player.x + Math.cos(d.orbitAngle) * 58;
    const ty = this.player.y + Math.sin(d.orbitAngle) * 58 - 18;
    const smooth = 1 - Math.exp(-8.5 * dt);
    d.x += (tx - d.x) * smooth;
    d.y += (ty - d.y) * smooth;

    const stats = getDroneStats(this.save.droneLevel);
    let target: Zombie | null = null;
    let bestDist = stats.range;
    for (const z of this.zombies) {
      const dist = Math.hypot(z.x - d.x, z.y - d.y);
      if (dist < bestDist) {
        bestDist = dist;
        target = z;
      }
    }

    if (target) {
      d.angle = Math.atan2(target.y - d.y, target.x - d.x);
      if (d.fireCd <= 0) {
        d.fireCd = 1 / stats.fireRate;
        d.muzzleFlash = 1;
        sound.droneShot();
        for (let b = 0; b < stats.barrels; b++) {
          const offset = stats.barrels === 2 ? (b === 0 ? -0.07 : 0.07) : 0;
          const a = d.angle + offset;
          this.spawnBullet({
            x: d.x + Math.cos(a) * 14,
            y: d.y + Math.sin(a) * 14,
            vx: Math.cos(a) * 1050,
            vy: Math.sin(a) * 1050,
            damage: stats.damage,
            knockback: 75,
            radius: 4.5,
            maxLife: 0.72,
            color: '#38bdf8',
            tracerColor: '#7dd3fc',
            fromEnemy: false,
            weaponId: 'plasma',
            explosiveRadius: 0,
            isCrit: false,
            pierce: stats.pierce,
          });
        }
      }
    } else {
      d.angle += dt * 1.4;
    }
  }

  private updateTurrets(dt: number) {
    for (let i = this.turrets.length - 1; i >= 0; i--) {
      const tr = this.turrets[i];
      tr.life -= dt;
      tr.fireCd = Math.max(0, tr.fireCd - dt);
      tr.muzzleFlash = Math.max(0, tr.muzzleFlash - dt * 15);
      if (tr.life <= 0) {
        for (let k = 0; k < 10; k++) {
          const a = Math.random() * Math.PI * 2;
          this.spawnParticle(tr.x, tr.y, Math.cos(a) * 90, Math.sin(a) * 90, 5, '#94a3b8', 0.4, 'smoke');
        }
        this.turrets.splice(i, 1);
        continue;
      }

      let target: Zombie | null = null;
      let bestDist = 520;
      for (const z of this.zombies) {
        const d = Math.hypot(z.x - tr.x, z.y - tr.y);
        if (d < bestDist) {
          bestDist = d;
          target = z;
        }
      }

      if (target) {
        tr.angle = Math.atan2(target.y - tr.y, target.x - tr.x);
        if (tr.fireCd <= 0) {
          tr.fireCd = 0.14; // Fast rapid-fire sentry!
          tr.muzzleFlash = 1;
          sound.turretShot();
          const a = tr.angle + (Math.random() - 0.5) * 0.08;
          this.spawnBullet({
            x: tr.x + Math.cos(a) * 24,
            y: tr.y + Math.sin(a) * 24,
            vx: Math.cos(a) * 1080,
            vy: Math.sin(a) * 1080,
            damage: tr.damage,
            knockback: 110,
            radius: 4,
            maxLife: 0.65,
            color: '#f59e0b',
            tracerColor: '#fde047',
            fromEnemy: false,
            weaponId: 'smg',
            explosiveRadius: 0,
            isCrit: Math.random() < 0.14,
            pierce: 0,
          });
        }
      } else {
        tr.angle += dt * 1.1;
      }
    }
  }

  private drawDrone(ctx: CanvasRenderingContext2D) {
    const d = this.drone;
    const bob = Math.sin(this.time * 6) * 4;
    ctx.save();
    // Shadow below hovering drone
    ctx.fillStyle = 'rgba(0,0,0,0.34)';
    ctx.beginPath();
    ctx.ellipse(d.x, d.y + 34, 12, 6, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.translate(d.x, d.y + bob);
    // Subtle cyan glow
    const glow = ctx.createRadialGradient(0, 0, 2, 0, 0, 26);
    glow.addColorStop(0, 'rgba(56, 189, 248, 0.35)');
    glow.addColorStop(1, 'rgba(56, 189, 248, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(0, 0, 26, 0, Math.PI * 2);
    ctx.fill();

    ctx.rotate(d.angle);
    ctx.strokeStyle = '#09090b';
    ctx.lineWidth = 2.5;
    // Side rotors
    ctx.fillStyle = '#0284c7';
    ctx.fillRect(-5, -16, 8, 6);
    ctx.fillRect(-5, 10, 8, 6);
    ctx.strokeRect(-5, -16, 8, 6);
    ctx.strokeRect(-5, 10, 8, 6);
    // Barrel
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(6, -3.5, 12, 7);
    ctx.strokeRect(6, -3.5, 12, 7);
    // Body
    ctx.fillStyle = '#e2e8f0';
    ctx.beginPath();
    ctx.arc(0, 0, 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // Glowing eye
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.arc(4, 0, 4.2, 0, Math.PI * 2);
    ctx.fill();
    // Muzzle flash
    if (d.muzzleFlash > 0.2) {
      ctx.fillStyle = '#bae6fd';
      ctx.beginPath();
      ctx.arc(19, 0, 6 * d.muzzleFlash, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawTurret(ctx: CanvasRenderingContext2D, tr: Turret) {
    ctx.save();
    ctx.translate(tr.x, tr.y);

    // Remaining duration arc ring
    const ratio = Math.max(0, tr.life / tr.maxLife);
    ctx.strokeStyle = 'rgba(0,0,0,0.45)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(0, 0, 26, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = ratio < 0.25 ? '#ef4444' : '#f59e0b';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, 26, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ratio);
    ctx.stroke();

    // Tripod shadow & legs
    ctx.fillStyle = 'rgba(0,0,0,0.4)';
    ctx.beginPath();
    ctx.ellipse(2, 8, 20, 11, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#09090b';
    ctx.lineWidth = 3;
    ctx.fillStyle = '#334155';
    ctx.beginPath();
    ctx.arc(0, 0, 15, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Rotating twin cannon head
    ctx.rotate(tr.angle);
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(4, -7, 22, 5);
    ctx.fillRect(4, 2, 22, 5);
    ctx.strokeRect(4, -7, 22, 5);
    ctx.strokeRect(4, 2, 22, 5);
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(-10, -10, 18, 20);
    ctx.strokeRect(-10, -10, 18, 20);

    if (tr.muzzleFlash > 0.2) {
      ctx.fillStyle = '#fef08a';
      ctx.beginPath();
      ctx.arc(28, -4.5, 5 * tr.muzzleFlash, 0, Math.PI * 2);
      ctx.arc(28, 4.5, 5 * tr.muzzleFlash, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}
