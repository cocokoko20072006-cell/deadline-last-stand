import { createClient, type RealtimeChannel, type SupabaseClient } from '@supabase/supabase-js';
import type {
  CoopMemberInfo,
  CoopRoomState,
  CoopServerMessage,
  NetWorldSnapshot,
  PlayerActionEvent,
  RemotePlayerState,
} from './coopTypes';
import { getEffectiveCloudConfig } from './networkConfig';

const MAX_STAGE = 50;
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function makeRoomCode(): string {
  let code = '';
  for (let i = 0; i < 5; i++) {
    code += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  }
  return code;
}

function makePlayerId(): string {
  return `p_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`;
}

interface PresenceMember {
  id: string;
  name: string;
  ready: boolean;
  unlockedStage: number;
  joinedAt: number;
  isCreator?: boolean;
}

interface RoomMetaPayload {
  stage: number;
  phase: CoopRoomState['phase'];
  startedAt?: number;
}

export interface TransportCallbacks {
  onMessage: (msg: CoopServerMessage) => void;
  onStatus: (status: 'disconnected' | 'connecting' | 'connected' | 'error') => void;
  onLatency: (ms: number | null) => void;
  onSession: (playerId: string | null, role: 'host' | 'guest' | null, room: CoopRoomState | null) => void;
}

export interface CoopTransport {
  readonly kind: 'supabase' | 'firebase' | 'ws';
  isConnected(): boolean;
  createRoom(name: string, stage: number, unlockedStage: number): Promise<void>;
  joinRoom(code: string, name: string, unlockedStage: number): Promise<void>;
  selectStage(stage: number): void;
  setReady(ready: boolean, stage?: number): void;
  reportGameResult(result: 'stage_clear' | 'game_over' | 'victory', stage: number, nextStage?: number): void;
  sendPlayerState(state: RemotePlayerState): void;
  sendPlayerEvent(event: PlayerActionEvent): void;
  sendHostWorld(world: NetWorldSnapshot): void;
  sendPause(paused: boolean): void;
  leaveRoom(): void;
  disconnect(): void;
}

/**
 * Supabase Realtime Co-op Transport (Broadcast + Presence).
 * Works directly from static hosts (Vercel / PWA / Android WebView) with NO Render server
 * and NO SQL tables required.
 */
export class SupabaseCoopTransport implements CoopTransport {
  public readonly kind = 'supabase' as const;

  private client: SupabaseClient | null = null;
  private channel: RealtimeChannel | null = null;
  private playerId: string | null = null;
  private role: 'host' | 'guest' | null = null;
  private roomCode: string | null = null;
  private roomStage = 1;
  private roomPhase: CoopRoomState['phase'] = 'lobby';
  private localPresence: PresenceMember | null = null;
  private lastRoom: CoopRoomState | null = null;
  private lastMemberIds = new Map<string, string>(); // id -> name
  private pingTimer: number | null = null;
  private startingLock = false;
  private connected = false;
  private cachedUrl = '';
  private cachedKey = '';

  constructor(private cb: TransportCallbacks) {}

  public isConnected(): boolean {
    return this.connected && this.channel !== null;
  }

  private ensureClient(): SupabaseClient {
    const cfg = getEffectiveCloudConfig();
    if (!cfg.supabaseUrl || !cfg.supabaseAnonKey) {
      throw new Error('Supabase keys are missing');
    }
    if (!this.client || this.cachedUrl !== cfg.supabaseUrl || this.cachedKey !== cfg.supabaseAnonKey) {
      this.cachedUrl = cfg.supabaseUrl;
      this.cachedKey = cfg.supabaseAnonKey;
      this.client = createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
        realtime: {
          params: {
            eventsPerSecond: 30,
          },
        },
        auth: {
          persistSession: false,
          autoRefreshToken: false,
        },
      });
    }
    return this.client;
  }

  private extractMembers(channel: RealtimeChannel): PresenceMember[] {
    const rawState = channel.presenceState<PresenceMember>();
    const byId = new Map<string, PresenceMember>();
    for (const key of Object.keys(rawState)) {
      const entries = rawState[key];
      if (!Array.isArray(entries) || entries.length === 0) continue;
      // Pick the latest entry for each presence key
      const m = entries[entries.length - 1];
      if (m && typeof m.id === 'string') {
        byId.set(m.id, m);
      }
    }
    return Array.from(byId.values()).sort((a, b) => {
      if (a.isCreator && !b.isCreator) return -1;
      if (!a.isCreator && b.isCreator) return 1;
      if (a.joinedAt !== b.joinedAt) return a.joinedAt - b.joinedAt;
      return a.id.localeCompare(b.id);
    });
  }

  private buildRoomState(members: PresenceMember[]): CoopRoomState {
    const active = members.slice(0, 2);
    const players: CoopMemberInfo[] = active.map((m, idx) => ({
      id: m.id,
      name: m.name,
      role: idx === 0 ? 'host' : 'guest',
      ready: Boolean(m.ready),
      unlockedStage: Math.max(1, Math.min(MAX_STAGE, m.unlockedStage || 1)),
    }));
    const bothPresent = players.length === 2;
    const allReady = bothPresent && players[0].ready && players[1].ready;
    return {
      code: this.roomCode || '',
      stage: this.roomStage,
      phase: this.roomPhase,
      players,
      bothPresent,
      allReady,
      maxStage: MAX_STAGE,
    };
  }

  private broadcast(event: string, payload: unknown) {
    if (!this.channel || !this.connected) return;
    this.channel.send({
      type: 'broadcast',
      event,
      payload,
    });
  }

  private syncPresenceMeta() {
    if (!this.channel || !this.localPresence) return;
    this.channel.track(this.localPresence).catch(() => {});
  }

  private handlePresenceSync(isJoinCheck = false) {
    if (!this.channel || !this.playerId || !this.roomCode) return;
    const members = this.extractMembers(this.channel);
    if (members.length === 0) return;

    // Enforce max 2 players cleanly
    const myIdx = members.findIndex((m) => m.id === this.playerId);
    if (myIdx >= 2) {
      this.cleanupChannel();
      this.cb.onMessage({
        type: 'room:error',
        code: 'ROOM_FULL',
        message: 'الغرفة ممتلئة (الحد الأقصى لاعبان).',
      });
      return;
    }

    const room = this.buildRoomState(members);
    const me = room.players.find((p) => p.id === this.playerId);
    if (me) this.role = me.role;

    // Detect if a peer left
    let leftName: string | null = null;
    if (this.lastMemberIds.size > room.players.length) {
      for (const [oldId, oldName] of this.lastMemberIds.entries()) {
        if (!room.players.some((p) => p.id === oldId)) {
          leftName = oldName;
          break;
        }
      }
    }
    this.lastMemberIds = new Map(room.players.map((p) => [p.id, p.name]));

    this.lastRoom = room;
    this.cb.onSession(this.playerId, this.role, room);

    if (leftName) {
      this.startingLock = false;
      this.cb.onMessage({ type: 'room:peer_left', leftName, room });
    } else if (!isJoinCheck) {
      this.cb.onMessage({ type: 'room:update', room });
    }

    // Host enforces DUAL READY-UP before broadcasting game:start
    if (
      this.role === 'host' &&
      room.allReady &&
      this.roomPhase !== 'playing' &&
      !this.startingLock
    ) {
      this.startingLock = true;
      this.roomPhase = 'playing';
      const startedAt = Date.now();
      const startRoom: CoopRoomState = {
        ...room,
        phase: 'playing',
        allReady: false,
        players: room.players.map((p) => ({ ...p, ready: false })),
      };
      this.lastRoom = startRoom;
      if (this.localPresence) {
        this.localPresence = { ...this.localPresence, ready: false };
        this.syncPresenceMeta();
      }
      this.broadcast('game:start', {
        stage: this.roomStage,
        startedAt,
        room: startRoom,
      });
      this.cb.onSession(this.playerId, this.role, startRoom);
      this.cb.onMessage({
        type: 'game:start',
        stage: this.roomStage,
        startedAt,
        room: startRoom,
      });
      window.setTimeout(() => {
        this.startingLock = false;
      }, 600);
    }
  }

  private async openChannel(
    code: string,
    name: string,
    unlockedStage: number,
    isCreator: boolean,
    initialStage: number
  ): Promise<void> {
    this.cleanupChannel();
    const client = this.ensureClient();

    this.cb.onStatus('connecting');
    const cleanCode = code.trim().toUpperCase();
    const playerId = makePlayerId();
    this.playerId = playerId;
    this.roomCode = cleanCode;
    this.roomStage = Math.max(1, Math.min(MAX_STAGE, initialStage || 1));
    this.roomPhase = 'lobby';
    this.role = isCreator ? 'host' : 'guest';
    this.startingLock = false;
    this.lastMemberIds.clear();

    this.localPresence = {
      id: playerId,
      name: name.trim().slice(0, 16) || 'Survivor',
      ready: false,
      unlockedStage: Math.max(1, Math.min(MAX_STAGE, unlockedStage || 1)),
      joinedAt: Date.now(),
      isCreator,
    };

    const channel = client.channel(`deadline-coop-${cleanCode}`, {
      config: {
        broadcast: { self: false, ack: false },
        presence: { key: playerId },
      },
    });
    this.channel = channel;

    channel
      .on('presence', { event: 'sync' }, () => {
        this.handlePresenceSync(false);
      })
      .on('broadcast', { event: 'room:meta' }, ({ payload }) => {
        const meta = payload as RoomMetaPayload;
        if (!meta) return;
        if (typeof meta.stage === 'number') {
          this.roomStage = Math.max(1, Math.min(MAX_STAGE, meta.stage));
        }
        if (meta.phase) {
          this.roomPhase = meta.phase;
        }
        if (this.lastRoom) {
          const updated: CoopRoomState = {
            ...this.lastRoom,
            stage: this.roomStage,
            phase: this.roomPhase,
          };
          this.lastRoom = updated;
          this.cb.onSession(this.playerId, this.role, updated);
          this.cb.onMessage({ type: 'room:update', room: updated });
        }
      })
      .on('broadcast', { event: 'game:start' }, ({ payload }) => {
        const p = payload as { stage: number; startedAt: number; room: CoopRoomState };
        if (!p || !p.room) return;
        this.roomStage = p.stage;
        this.roomPhase = 'playing';
        this.lastRoom = p.room;
        if (this.localPresence) {
          this.localPresence = { ...this.localPresence, ready: false };
          this.syncPresenceMeta();
        }
        const me = p.room.players.find((m) => m.id === this.playerId);
        if (me) this.role = me.role;
        this.cb.onSession(this.playerId, this.role, p.room);
        this.cb.onMessage({
          type: 'game:start',
          stage: p.stage,
          startedAt: p.startedAt,
          room: p.room,
        });
      })
      .on('broadcast', { event: 'player:state' }, ({ payload }) => {
        const p = payload as { senderId: string; role: 'host' | 'guest'; state: RemotePlayerState };
        if (!p || p.senderId === this.playerId) return;
        this.cb.onMessage({
          type: 'player:state',
          senderId: p.senderId,
          role: p.role,
          state: p.state,
        });
      })
      .on('broadcast', { event: 'player:event' }, ({ payload }) => {
        const p = payload as { senderId: string; role: 'host' | 'guest'; event: PlayerActionEvent };
        if (!p || p.senderId === this.playerId) return;
        this.cb.onMessage({
          type: 'player:event',
          senderId: p.senderId,
          role: p.role,
          event: p.event,
        });
      })
      .on('broadcast', { event: 'host:world' }, ({ payload }) => {
        const p = payload as { senderId: string; world: NetWorldSnapshot };
        if (!p || p.senderId === this.playerId) return;
        this.cb.onMessage({
          type: 'host:world',
          senderId: p.senderId,
          world: p.world,
        });
      })
      .on('broadcast', { event: 'game:pause' }, ({ payload }) => {
        const p = payload as { senderId: string; paused: boolean };
        if (!p || p.senderId === this.playerId) return;
        this.cb.onMessage({
          type: 'game:pause',
          senderId: p.senderId,
          paused: p.paused,
        });
      })
      .on('broadcast', { event: 'room:ping' }, ({ payload }) => {
        const p = payload as { t: number; senderId: string };
        if (!p || p.senderId === this.playerId) return;
        this.broadcast('room:pong', { t: p.t, serverTime: Date.now(), to: p.senderId });
      })
      .on('broadcast', { event: 'room:pong' }, ({ payload }) => {
        const p = payload as { t: number; to: string };
        if (!p || p.to !== this.playerId) return;
        this.cb.onLatency(Math.max(1, Date.now() - p.t));
      })
      .on('broadcast', { event: 'room:req_meta' }, () => {
        if (this.role === 'host') {
          this.broadcast('room:meta', {
            stage: this.roomStage,
            phase: this.roomPhase,
          });
        }
      });

    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const timer = window.setTimeout(() => {
        if (!settled) {
          settled = true;
          reject(new Error('Supabase Realtime subscribe timeout'));
        }
      }, 9000);

      channel.subscribe(async (status) => {
        if (status === 'SUBSCRIBED') {
          window.clearTimeout(timer);
          this.connected = true;
          this.cb.onStatus('connected');
          try {
            await channel.track(this.localPresence!);
          } catch {
            // ignore track retry
          }
          if (!isCreator) {
            // Wait briefly for initial presence sync so typo'd codes don't create ghost rooms
            window.setTimeout(() => {
              const members = this.extractMembers(channel);
              const others = members.filter((m) => m.id !== this.playerId);
              if (others.length === 0) {
                this.cleanupChannel();
                this.cb.onMessage({
                  type: 'room:error',
                  code: 'ROOM_NOT_FOUND',
                  message: 'لا توجد غرفة بهذا الكود. تأكد من الكود وحاول مجدداً.',
                });
                if (!settled) {
                  settled = true;
                  resolve();
                }
                return;
              }
              if (members.length > 2) {
                this.cleanupChannel();
                this.cb.onMessage({
                  type: 'room:error',
                  code: 'ROOM_FULL',
                  message: 'الغرفة ممتلئة (الحد الأقصى لاعبان).',
                });
                if (!settled) {
                  settled = true;
                  resolve();
                }
                return;
              }
              const room = this.buildRoomState(members);
              const me = room.players.find((p) => p.id === this.playerId);
              this.role = me?.role || 'guest';
              this.lastRoom = room;
              this.lastMemberIds = new Map(room.players.map((p) => [p.id, p.name]));
              this.cb.onSession(this.playerId, this.role, room);
              this.cb.onMessage({
                type: 'room:joined',
                playerId: this.playerId!,
                role: this.role,
                room,
              });
              this.broadcast('room:req_meta', {});
              this.startHeartbeat();
              if (!settled) {
                settled = true;
                resolve();
              }
            }, 950);
          } else {
            const members = this.extractMembers(channel);
            const room = this.buildRoomState(
              members.length > 0 ? members : [this.localPresence!]
            );
            this.role = 'host';
            this.lastRoom = room;
            this.lastMemberIds = new Map(room.players.map((p) => [p.id, p.name]));
            this.cb.onSession(this.playerId, this.role, room);
            this.cb.onMessage({
              type: 'room:joined',
              playerId: this.playerId!,
              role: 'host',
              room,
            });
            this.startHeartbeat();
            if (!settled) {
              settled = true;
              resolve();
            }
          }
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          window.clearTimeout(timer);
          this.connected = false;
          this.cb.onStatus('error');
          if (!settled) {
            settled = true;
            reject(new Error('Supabase Realtime connection error'));
          }
        } else if (status === 'CLOSED') {
          this.connected = false;
          this.cb.onStatus('disconnected');
        }
      });
    });
  }

  private startHeartbeat() {
    this.stopHeartbeat();
    this.pingTimer = window.setInterval(() => {
      if (this.isConnected() && this.playerId) {
        this.broadcast('room:ping', { t: Date.now(), senderId: this.playerId });
      }
    }, 5000);
  }

  private stopHeartbeat() {
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private cleanupChannel() {
    this.stopHeartbeat();
    this.connected = false;
    if (this.channel) {
      const ch = this.channel;
      this.channel = null;
      ch.unsubscribe().catch(() => {});
      if (this.client) {
        this.client.removeChannel(ch).catch(() => {});
      }
    }
  }

  public async createRoom(name: string, stage: number, unlockedStage: number) {
    const code = makeRoomCode();
    await this.openChannel(code, name, unlockedStage, true, stage);
  }

  public async joinRoom(code: string, name: string, unlockedStage: number) {
    await this.openChannel(code, name, unlockedStage, false, 1);
  }

  public selectStage(stage: number) {
    if (this.role !== 'host') return;
    this.roomStage = Math.max(1, Math.min(MAX_STAGE, Math.round(stage)));
    if (this.localPresence) {
      this.localPresence = { ...this.localPresence, ready: false };
      this.syncPresenceMeta();
    }
    this.broadcast('room:meta', { stage: this.roomStage, phase: this.roomPhase });
    if (this.lastRoom) {
      const updated: CoopRoomState = {
        ...this.lastRoom,
        stage: this.roomStage,
        allReady: false,
      };
      this.lastRoom = updated;
      this.cb.onSession(this.playerId, this.role, updated);
      this.cb.onMessage({ type: 'room:update', room: updated });
    }
  }

  public setReady(ready: boolean, stage?: number) {
    if (!this.localPresence) return;
    if (typeof stage === 'number' && this.role === 'host' && this.roomPhase !== 'playing') {
      this.roomStage = Math.max(1, Math.min(MAX_STAGE, Math.round(stage)));
      this.broadcast('room:meta', { stage: this.roomStage, phase: this.roomPhase });
    }
    this.localPresence = { ...this.localPresence, ready };
    this.syncPresenceMeta();
    if (this.lastRoom) {
      const nextPlayers = this.lastRoom.players.map((p) =>
        p.id === this.playerId ? { ...p, ready } : p
      );
      const updated: CoopRoomState = {
        ...this.lastRoom,
        stage: this.roomStage,
        players: nextPlayers,
        allReady: nextPlayers.length === 2 && nextPlayers[0].ready && nextPlayers[1].ready,
      };
      this.lastRoom = updated;
      this.cb.onSession(this.playerId, this.role, updated);
      this.cb.onMessage({ type: 'room:update', room: updated });
    }
  }

  public reportGameResult(
    result: 'stage_clear' | 'game_over' | 'victory',
    stage: number,
    nextStage?: number
  ) {
    this.roomPhase = result;
    if (result === 'stage_clear' && typeof nextStage === 'number') {
      this.roomStage = Math.max(1, Math.min(MAX_STAGE, nextStage));
    } else {
      this.roomStage = Math.max(1, Math.min(MAX_STAGE, stage));
    }
    if (this.localPresence) {
      this.localPresence = { ...this.localPresence, ready: false };
      this.syncPresenceMeta();
    }
    if (this.role === 'host') {
      this.broadcast('room:meta', { stage: this.roomStage, phase: this.roomPhase });
    }
    if (this.lastRoom) {
      const updated: CoopRoomState = {
        ...this.lastRoom,
        stage: this.roomStage,
        phase: this.roomPhase,
        allReady: false,
        players: this.lastRoom.players.map((p) => ({ ...p, ready: false })),
      };
      this.lastRoom = updated;
      this.cb.onSession(this.playerId, this.role, updated);
      this.cb.onMessage({ type: 'room:update', room: updated, result });
    }
  }

  public sendPlayerState(state: RemotePlayerState) {
    if (!this.playerId || !this.role) return;
    this.broadcast('player:state', { senderId: this.playerId, role: this.role, state });
  }

  public sendPlayerEvent(event: PlayerActionEvent) {
    if (!this.playerId || !this.role) return;
    this.broadcast('player:event', { senderId: this.playerId, role: this.role, event });
  }

  public sendHostWorld(world: NetWorldSnapshot) {
    if (!this.playerId || this.role !== 'host') return;
    this.broadcast('host:world', { senderId: this.playerId, world });
  }

  public sendPause(paused: boolean) {
    if (!this.playerId) return;
    this.broadcast('game:pause', { senderId: this.playerId, paused });
  }

  public leaveRoom() {
    this.cleanupChannel();
    this.playerId = null;
    this.role = null;
    this.roomCode = null;
    this.lastRoom = null;
    this.lastMemberIds.clear();
    this.cb.onSession(null, null, null);
    this.cb.onMessage({ type: 'room:left' });
  }

  public disconnect() {
    this.cleanupChannel();
    this.playerId = null;
    this.role = null;
    this.roomCode = null;
    this.lastRoom = null;
    this.lastMemberIds.clear();
    this.cb.onSession(null, null, null);
    this.cb.onStatus('disconnected');
  }
}
