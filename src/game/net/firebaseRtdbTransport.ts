import type {
  CoopMemberInfo,
  CoopRoomState,
  NetWorldSnapshot,
  PlayerActionEvent,
  RemotePlayerState,
} from './coopTypes';
import { getEffectiveCloudConfig } from './networkConfig';
import type { CoopTransport, TransportCallbacks } from './supabaseTransport';

const MAX_STAGE = 50;
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const STALE_MS = 18000;

function makeRoomCode(): string {
  let code = '';
  for (let i = 0; i < 5; i++) {
    code += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  }
  return code;
}

function makePlayerId(): string {
  return `fb_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`;
}

interface FbMember {
  id: string;
  name: string;
  ready: boolean;
  unlockedStage: number;
  joinedAt: number;
  isCreator?: boolean;
  lastSeen: number;
}

interface FbRoomDoc {
  stage: number;
  phase: CoopRoomState['phase'];
  startedAt?: number;
  members?: Record<string, FbMember>;
}

/**
 * Firebase Realtime Database Co-op Transport (zero-SDK REST + polling fallback).
 * Works directly on Vercel / PWA / Android WebView with NO Render server.
 *
 * Firebase RTDB Rules example:
 * {
 *   "rules": {
 *     "coop_rooms": {
 *       "$code": { ".read": true, ".write": true }
 *     }
 *   }
 * }
 */
export class FirebaseRtdbCoopTransport implements CoopTransport {
  public readonly kind = 'firebase' as const;

  private dbUrl = '';
  private roomCode: string | null = null;
  private playerId: string | null = null;
  private role: 'host' | 'guest' | null = null;
  private lastRoom: CoopRoomState | null = null;
  private lastMemberIds = new Map<string, string>();
  private lastStartedAt = 0;
  private lastEvSeq = 0;
  private lastPeerEvSeq = 0;
  private lastPauseT = 0;
  private pollTimer: number | null = null;
  private heartbeatTimer: number | null = null;
  private connected = false;
  private pollingInFlight = false;
  private startingLock = false;

  constructor(private cb: TransportCallbacks) {}

  public isConnected(): boolean {
    return this.connected && this.roomCode !== null;
  }

  private roomUrl(subPath = ''): string {
    const clean = subPath ? `/${subPath.replace(/^\/+/, '')}` : '';
    return `${this.dbUrl}/coop_rooms/${this.roomCode}${clean}.json`;
  }

  private async req<T = unknown>(
    path: string,
    method: 'GET' | 'PUT' | 'PATCH' | 'DELETE' = 'GET',
    body?: unknown
  ): Promise<T | null> {
    const controller = new AbortController();
    const tid = window.setTimeout(() => controller.abort(), 5000);
    try {
      const res = await fetch(this.roomUrl(path), {
        method,
        cache: 'no-store',
        signal: controller.signal,
        headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      if (!res.ok) return null;
      if (method === 'DELETE') return null;
      return (await res.json()) as T;
    } catch {
      return null;
    } finally {
      window.clearTimeout(tid);
    }
  }

  private parseMembers(doc: FbRoomDoc | null): FbMember[] {
    if (!doc?.members) return [];
    const now = Date.now();
    return Object.values(doc.members)
      .filter((m) => m && typeof m.id === 'string' && now - (m.lastSeen || 0) < STALE_MS)
      .sort((a, b) => {
        if (a.isCreator && !b.isCreator) return -1;
        if (!a.isCreator && b.isCreator) return 1;
        if (a.joinedAt !== b.joinedAt) return a.joinedAt - b.joinedAt;
        return a.id.localeCompare(b.id);
      });
  }

  private toRoomState(doc: FbRoomDoc, members: FbMember[]): CoopRoomState {
    const active = members.slice(0, 2);
    const players: CoopMemberInfo[] = active.map((m, idx) => ({
      id: m.id,
      name: m.name,
      role: idx === 0 ? 'host' : 'guest',
      ready: Boolean(m.ready),
      unlockedStage: Math.max(1, Math.min(MAX_STAGE, m.unlockedStage || 1)),
    }));
    return {
      code: this.roomCode || '',
      stage: Math.max(1, Math.min(MAX_STAGE, doc.stage || 1)),
      phase: doc.phase || 'lobby',
      players,
      bothPresent: players.length === 2,
      allReady: players.length === 2 && players[0].ready && players[1].ready,
      maxStage: MAX_STAGE,
    };
  }

  private startLoops() {
    this.stopLoops();
    this.heartbeatTimer = window.setInterval(() => {
      if (!this.isConnected() || !this.playerId) return;
      const t0 = Date.now();
      this.req(`members/${this.playerId}/lastSeen`, 'PUT', t0).then(() => {
        this.cb.onLatency(Math.max(1, Date.now() - t0));
      });
    }, 4000);

    // Poll room + relay at ~6 Hz (fast enough for smooth RTDB fallback without SDK bloat)
    this.pollTimer = window.setInterval(() => {
      if (!this.isConnected() || this.pollingInFlight) return;
      this.pollingInFlight = true;
      this.pollTick().finally(() => {
        this.pollingInFlight = false;
      });
    }, 170);
  }

  private stopLoops() {
    if (this.heartbeatTimer !== null) {
      window.clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.pollTimer !== null) {
      window.clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  private async pollTick() {
    if (!this.roomCode || !this.playerId) return;
    const data = await this.req<{
      stage: number;
      phase: CoopRoomState['phase'];
      startedAt?: number;
      members?: Record<string, FbMember>;
      relay?: {
        host_state?: RemotePlayerState;
        guest_state?: RemotePlayerState;
        host_world?: NetWorldSnapshot;
        host_ev?: { seq: number; senderId: string; event: PlayerActionEvent };
        guest_ev?: { seq: number; senderId: string; event: PlayerActionEvent };
        pause?: { senderId: string; paused: boolean; t: number };
      };
    }>('');
    if (!data) return;

    const members = this.parseMembers(data);
    if (members.length === 0) return;

    const room = this.toRoomState(data, members);
    const me = room.players.find((p) => p.id === this.playerId);
    if (me) this.role = me.role;

    // Peer left detection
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

    const prevSig = this.lastRoom ? JSON.stringify(this.lastRoom) : '';
    const nextSig = JSON.stringify(room);
    this.lastRoom = room;
    this.cb.onSession(this.playerId, this.role, room);

    if (leftName) {
      this.cb.onMessage({ type: 'room:peer_left', leftName, room });
    } else if (prevSig !== nextSig) {
      this.cb.onMessage({ type: 'room:update', room });
    }

    // Host enforces dual ready-up
    if (this.role === 'host' && room.allReady && room.phase !== 'playing' && !this.startingLock) {
      this.startingLock = true;
      const startedAt = Date.now();
      const patchMembers: Record<string, unknown> = {};
      for (const p of room.players) {
        patchMembers[`members/${p.id}/ready`] = false;
      }
      await this.req('', 'PATCH', {
        phase: 'playing',
        startedAt,
        ...patchMembers,
      });
      this.startingLock = false;
      return;
    }

    // Trigger game:start once when startedAt advances
    if (data.phase === 'playing' && data.startedAt && data.startedAt > this.lastStartedAt) {
      this.lastStartedAt = data.startedAt;
      this.cb.onMessage({
        type: 'game:start',
        stage: room.stage,
        startedAt: data.startedAt,
        room,
      });
    }

    // Relay updates
    const relay = data.relay;
    if (!relay) return;
    const peerRole = this.role === 'host' ? 'guest' : 'host';
    const peerState = peerRole === 'host' ? relay.host_state : relay.guest_state;
    if (peerState && peerState.id !== this.playerId) {
      this.cb.onMessage({
        type: 'player:state',
        senderId: peerState.id,
        role: peerRole,
        state: peerState,
      });
    }
    if (this.role === 'guest' && relay.host_world) {
      this.cb.onMessage({
        type: 'host:world',
        senderId: 'host',
        world: relay.host_world,
      });
    }
    const peerEv = peerRole === 'host' ? relay.host_ev : relay.guest_ev;
    if (peerEv && peerEv.senderId !== this.playerId && peerEv.seq > this.lastPeerEvSeq) {
      this.lastPeerEvSeq = peerEv.seq;
      this.cb.onMessage({
        type: 'player:event',
        senderId: peerEv.senderId,
        role: peerRole,
        event: peerEv.event,
      });
    }
    if (relay.pause && relay.pause.senderId !== this.playerId && relay.pause.t > this.lastPauseT) {
      this.lastPauseT = relay.pause.t;
      this.cb.onMessage({
        type: 'game:pause',
        senderId: relay.pause.senderId,
        paused: relay.pause.paused,
      });
    }
  }

  public async createRoom(name: string, stage: number, unlockedStage: number) {
    const cfg = getEffectiveCloudConfig();
    if (!cfg.firebaseDatabaseUrl) {
      throw new Error('Firebase Database URL missing');
    }
    this.stopLoops();
    this.cb.onStatus('connecting');
    this.dbUrl = cfg.firebaseDatabaseUrl;
    this.roomCode = makeRoomCode();
    this.playerId = makePlayerId();
    this.role = 'host';
    this.lastStartedAt = 0;
    this.lastEvSeq = 0;
    this.lastPeerEvSeq = 0;
    this.lastPauseT = 0;

    const now = Date.now();
    const member: FbMember = {
      id: this.playerId,
      name: name.trim().slice(0, 16) || 'Survivor',
      ready: false,
      unlockedStage: Math.max(1, Math.min(MAX_STAGE, unlockedStage || 1)),
      joinedAt: now,
      isCreator: true,
      lastSeen: now,
    };
    const doc: FbRoomDoc = {
      stage: Math.max(1, Math.min(MAX_STAGE, stage || 1)),
      phase: 'lobby',
      members: { [this.playerId]: member },
    };

    const res = await this.req('', 'PUT', doc);
    if (!res) {
      this.cb.onStatus('error');
      throw new Error('Could not create Firebase room');
    }

    const room = this.toRoomState(doc, [member]);
    this.lastRoom = room;
    this.lastMemberIds = new Map([[member.id, member.name]]);
    this.connected = true;
    this.cb.onStatus('connected');
    this.cb.onSession(this.playerId, 'host', room);
    this.cb.onMessage({ type: 'room:joined', playerId: this.playerId, role: 'host', room });
    this.startLoops();
  }

  public async joinRoom(code: string, name: string, unlockedStage: number) {
    const cfg = getEffectiveCloudConfig();
    if (!cfg.firebaseDatabaseUrl) {
      throw new Error('Firebase Database URL missing');
    }
    this.stopLoops();
    this.cb.onStatus('connecting');
    this.dbUrl = cfg.firebaseDatabaseUrl;
    this.roomCode = code.trim().toUpperCase();
    this.lastStartedAt = 0;
    this.lastEvSeq = 0;
    this.lastPeerEvSeq = 0;
    this.lastPauseT = 0;

    const existing = await this.req<FbRoomDoc>('');
    const existingMembers = this.parseMembers(existing);
    if (!existing || existingMembers.length === 0) {
      this.cb.onStatus('error');
      this.cb.onMessage({
        type: 'room:error',
        code: 'ROOM_NOT_FOUND',
        message: 'لا توجد غرفة بهذا الكود. تأكد من الكود وحاول مجدداً.',
      });
      return;
    }
    if (existingMembers.length >= 2) {
      this.cb.onStatus('error');
      this.cb.onMessage({
        type: 'room:error',
        code: 'ROOM_FULL',
        message: 'الغرفة ممتلئة (الحد الأقصى لاعبان).',
      });
      return;
    }

    this.playerId = makePlayerId();
    const now = Date.now();
    const member: FbMember = {
      id: this.playerId,
      name: name.trim().slice(0, 16) || 'Survivor',
      ready: false,
      unlockedStage: Math.max(1, Math.min(MAX_STAGE, unlockedStage || 1)),
      joinedAt: now,
      lastSeen: now,
    };
    await this.req(`members/${this.playerId}`, 'PUT', member);

    const allMembers = [...existingMembers, member];
    const room = this.toRoomState(existing, allMembers);
    const me = room.players.find((p) => p.id === this.playerId);
    this.role = me?.role || 'guest';
    this.lastRoom = room;
    this.lastMemberIds = new Map(room.players.map((p) => [p.id, p.name]));
    this.connected = true;
    this.cb.onStatus('connected');
    this.cb.onSession(this.playerId, this.role, room);
    this.cb.onMessage({ type: 'room:joined', playerId: this.playerId, role: this.role, room });
    this.startLoops();
  }

  public selectStage(stage: number) {
    if (this.role !== 'host' || !this.isConnected()) return;
    const s = Math.max(1, Math.min(MAX_STAGE, Math.round(stage)));
    const patch: Record<string, unknown> = { stage: s };
    if (this.lastRoom) {
      for (const p of this.lastRoom.players) {
        patch[`members/${p.id}/ready`] = false;
      }
    }
    this.req('', 'PATCH', patch);
  }

  public setReady(ready: boolean, stage?: number) {
    if (!this.playerId || !this.isConnected()) return;
    const patch: Record<string, unknown> = {
      [`members/${this.playerId}/ready`]: ready,
    };
    if (typeof stage === 'number' && this.role === 'host' && this.lastRoom?.phase !== 'playing') {
      patch.stage = Math.max(1, Math.min(MAX_STAGE, Math.round(stage)));
    }
    this.req('', 'PATCH', patch);
  }

  public reportGameResult(
    result: 'stage_clear' | 'game_over' | 'victory',
    stage: number,
    nextStage?: number
  ) {
    if (!this.isConnected()) return;
    const patch: Record<string, unknown> = {
      phase: result,
      stage: result === 'stage_clear' && typeof nextStage === 'number' ? nextStage : stage,
    };
    if (this.lastRoom) {
      for (const p of this.lastRoom.players) {
        patch[`members/${p.id}/ready`] = false;
      }
    }
    this.req('', 'PATCH', patch);
  }

  public sendPlayerState(state: RemotePlayerState) {
    if (!this.isConnected() || !this.role) return;
    const slot = this.role === 'host' ? 'relay/host_state' : 'relay/guest_state';
    this.req(slot, 'PUT', state);
  }

  public sendPlayerEvent(event: PlayerActionEvent) {
    if (!this.isConnected() || !this.playerId || !this.role) return;
    this.lastEvSeq += 1;
    const slot = this.role === 'host' ? 'relay/host_ev' : 'relay/guest_ev';
    this.req(slot, 'PUT', { seq: this.lastEvSeq, senderId: this.playerId, event });
  }

  public sendHostWorld(world: NetWorldSnapshot) {
    if (!this.isConnected() || this.role !== 'host') return;
    this.req('relay/host_world', 'PUT', world);
  }

  public sendPause(paused: boolean) {
    if (!this.isConnected() || !this.playerId) return;
    this.req('relay/pause', 'PUT', { senderId: this.playerId, paused, t: Date.now() });
  }

  public leaveRoom() {
    if (this.roomCode && this.playerId) {
      this.req(`members/${this.playerId}`, 'DELETE');
    }
    this.stopLoops();
    this.connected = false;
    this.roomCode = null;
    this.playerId = null;
    this.role = null;
    this.lastRoom = null;
    this.lastMemberIds.clear();
    this.cb.onSession(null, null, null);
    this.cb.onMessage({ type: 'room:left' });
  }

  public disconnect() {
    this.stopLoops();
    this.connected = false;
    this.roomCode = null;
    this.playerId = null;
    this.role = null;
    this.lastRoom = null;
    this.lastMemberIds.clear();
    this.cb.onSession(null, null, null);
    this.cb.onStatus('disconnected');
  }
}
