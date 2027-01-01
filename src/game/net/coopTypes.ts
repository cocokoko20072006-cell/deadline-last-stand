import type { GameMode, ThemeId, WeaponId, ZombieType } from '../types';

export type CoopRole = 'solo' | 'host' | 'guest';

export interface CoopMemberInfo {
  id: string;
  name: string;
  role: 'host' | 'guest';
  ready: boolean;
  unlockedStage: number;
}

export interface CoopRoomState {
  code: string;
  stage: number;
  phase: 'lobby' | 'playing' | 'stage_clear' | 'game_over' | 'victory';
  players: CoopMemberInfo[];
  bothPresent: boolean;
  allReady: boolean;
  maxStage: number;
}

export interface RemotePlayerState {
  id: string;
  name: string;
  role: 'host' | 'guest';
  x: number;
  y: number;
  angle: number;
  weapon: WeaponId;
  hp: number;
  maxHp: number;
  shield: number;
  maxShield: number;
  reloading: boolean;
  dashTimer: number;
  animPhase: number;
  hitFlash: number;
  muzzleFlash: number;
  downed: boolean;
  reviveProgress: number; // 0..1 while teammate revives them
  kills: number;
  score: number;
}

export interface NetZombieSnapshot {
  id: number;
  t: ZombieType;
  x: number;
  y: number;
  a: number;
  hp: number;
  mhp: number;
  r: number;
  s: string;
  hf: number;
  bp: number;
  bn?: string;
}

export interface NetPropSnapshot {
  id: number;
  x: number;
  y: number;
  hp: number;
  d: boolean;
}

export interface NetPickupSnapshot {
  x: number;
  y: number;
  k: string;
  v: number;
}

export interface NetWorldSnapshot {
  stage: number;
  theme: ThemeId;
  wave: number;
  totalWaves: number;
  spawnLeft: number;
  mode: GameMode;
  zombies: NetZombieSnapshot[];
  props: NetPropSnapshot[];
  pickups: NetPickupSnapshot[];
  heliActive: boolean;
  heliTimeLeft: number;
  heliTotalTime: number;
  heliScroll: number;
  heliNextEn: string;
  heliNextAr: string;
  overdrive: number;
  cryo: number;
  doublecash: number;
  banner?: { text: string; sub?: string; color: string; id: number } | null;
}

export type PlayerActionEvent =
  | {
      kind: 'shoot';
      weapon: WeaponId;
      x: number;
      y: number;
      angle: number;
      isCrit?: boolean;
    }
  | {
      kind: 'grenade';
      x: number;
      y: number;
      vx: number;
      vy: number;
      vz: number;
      angle: number;
      radius: number;
      damage: number;
    }
  | {
      kind: 'turret';
      x: number;
      y: number;
      angle: number;
      damage: number;
    }
  | {
      kind: 'dash';
      x: number;
      y: number;
    }
  | {
      kind: 'reload';
    }
  | {
      kind: 'damage_zombie';
      zombieId: number;
      dmg: number;
      kbX: number;
      kbY: number;
      isCrit: boolean;
    }
  | {
      kind: 'damage_prop';
      propId: number;
      dmg: number;
    }
  | {
      kind: 'explosion';
      x: number;
      y: number;
      radius: number;
      toxic?: boolean;
    }
  | {
      kind: 'revive_tick';
      progress: number;
      completed: boolean;
    }
  | {
      kind: 'pickup_claim';
      x: number;
      y: number;
    };

export type CoopServerMessage =
  | { type: 'room:joined'; playerId: string; role: 'host' | 'guest'; room: CoopRoomState }
  | { type: 'room:update'; room: CoopRoomState; result?: string }
  | { type: 'room:peer_left'; leftName: string; room: CoopRoomState }
  | { type: 'room:left' }
  | { type: 'room:error'; code: string; message: string }
  | { type: 'room:pong'; t: number; serverTime: number }
  | { type: 'game:start'; stage: number; startedAt: number; room: CoopRoomState }
  | { type: 'player:state'; senderId: string; role: 'host' | 'guest'; state: RemotePlayerState }
  | { type: 'player:event'; senderId: string; role: 'host' | 'guest'; event: PlayerActionEvent }
  | { type: 'host:world'; senderId: string; world: NetWorldSnapshot }
  | { type: 'game:pause'; senderId: string; paused: boolean };
