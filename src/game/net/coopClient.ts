import { isBuiltinServerAvailable, probeBuiltinServer } from './connectivity';
import type {
  CoopRoomState,
  CoopServerMessage,
  NetWorldSnapshot,
  PlayerActionEvent,
  RemotePlayerState,
} from './coopTypes';
import { FirebaseRtdbCoopTransport } from './firebaseRtdbTransport';
import {
  NETWORK_CONFIG,
  resolveCoopWsUrl,
  resolvePreferredProvider,
  type CoopProviderKind,
} from './networkConfig';
import { SupabaseCoopTransport, type CoopTransport, type TransportCallbacks } from './supabaseTransport';

type Listener = (msg: CoopServerMessage) => void;
type StatusListener = (status: CoopConnectionStatus) => void;

export type CoopConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'error';

/**
 * Optional WebSocket transport used automatically when a built-in `/ws` server exists
 * (such as local dev preview) or if `VITE_COOP_WS_URL` is explicitly provided.
 * NOT required for Vercel / static hosting when Supabase or Firebase is configured.
 */
class WebSocketCoopTransport implements CoopTransport {
  public readonly kind = 'ws' as const;

  private ws: WebSocket | null = null;
  private pingTimer: number | null = null;
  private reconnectTimer: number | null = null;
  private reconnectAttempts = 0;
  private manualClose = false;
  private hasRoom = false;

  constructor(private cb: TransportCallbacks) {}

  public isConnected(): boolean {
    return this.ws !== null && this.ws.readyState === WebSocket.OPEN;
  }

  private connect(): Promise<void> {
    if (this.isConnected()) return Promise.resolve();
    this.manualClose = false;
    this.cb.onStatus('connecting');
    const url = resolveCoopWsUrl();

    return new Promise((resolve, reject) => {
      let settled = false;
      let socket: WebSocket;
      try {
        socket = new WebSocket(url);
      } catch (err) {
        this.cb.onStatus('error');
        reject(err);
        return;
      }
      this.ws = socket;

      socket.onopen = () => {
        this.reconnectAttempts = 0;
        this.cb.onStatus('connected');
        this.startHeartbeat();
        if (!settled) {
          settled = true;
          resolve();
        }
      };

      socket.onmessage = (ev) => {
        let msg: CoopServerMessage;
        try {
          msg = JSON.parse(String(ev.data)) as CoopServerMessage;
        } catch {
          return;
        }
        if (msg.type === 'room:pong') {
          this.cb.onLatency(Math.max(1, Date.now() - msg.t));
          return;
        }
        if (msg.type === 'room:joined') {
          this.hasRoom = true;
          this.cb.onSession(msg.playerId, msg.role, msg.room);
        } else if (msg.type === 'room:update' || msg.type === 'game:start' || msg.type === 'room:peer_left') {
          this.hasRoom = true;
          this.cb.onSession(null, null, msg.room);
        } else if (msg.type === 'room:left') {
          this.hasRoom = false;
          this.cb.onSession(null, null, null);
        }
        this.cb.onMessage(msg);
      };

      socket.onerror = () => {
        if (!settled) {
          settled = true;
          this.cb.onStatus('error');
          reject(new Error('WebSocket connection error'));
        }
      };

      socket.onclose = () => {
        this.stopHeartbeat();
        this.ws = null;
        if (!settled) {
          settled = true;
          this.cb.onStatus('error');
          reject(new Error('WebSocket closed'));
        } else {
          this.cb.onStatus('disconnected');
        }
        if (!this.manualClose && this.hasRoom && this.reconnectAttempts < NETWORK_CONFIG.maxReconnectAttempts) {
          this.reconnectTimer = window.setTimeout(() => {
            this.reconnectTimer = null;
            this.reconnectAttempts += 1;
            this.connect().catch(() => {});
          }, Math.min(4000, 800 * (this.reconnectAttempts + 1)));
        }
      };
    });
  }

  private startHeartbeat() {
    this.stopHeartbeat();
    this.pingTimer = window.setInterval(() => {
      if (this.isConnected()) {
        this.send({ type: 'room:ping', t: Date.now() });
      }
    }, 5000);
  }

  private stopHeartbeat() {
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private send(payload: unknown) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(JSON.stringify(payload));
      } catch {
        // ignore transient errors
      }
    }
  }

  public async createRoom(name: string, stage: number, unlockedStage: number) {
    await this.connect();
    this.send({ type: 'room:create', name, stage, unlockedStage });
  }

  public async joinRoom(code: string, name: string, unlockedStage: number) {
    await this.connect();
    this.send({ type: 'room:join', code: code.trim().toUpperCase(), name, unlockedStage });
  }

  public selectStage(stage: number) {
    this.send({ type: 'room:select_stage', stage });
  }

  public setReady(ready: boolean, stage?: number) {
    this.send({ type: 'room:ready', ready, stage });
  }

  public reportGameResult(result: 'stage_clear' | 'game_over' | 'victory', stage: number, nextStage?: number) {
    this.send({ type: 'game:result', result, stage, nextStage });
  }

  public sendPlayerState(state: RemotePlayerState) {
    this.send({ type: 'player:state', state });
  }

  public sendPlayerEvent(event: PlayerActionEvent) {
    this.send({ type: 'player:event', event });
  }

  public sendHostWorld(world: NetWorldSnapshot) {
    this.send({ type: 'host:world', world });
  }

  public sendPause(paused: boolean) {
    this.send({ type: 'game:pause', paused });
  }

  public leaveRoom() {
    this.hasRoom = false;
    this.send({ type: 'room:leave' });
    this.cb.onSession(null, null, null);
  }

  public disconnect() {
    this.manualClose = true;
    this.hasRoom = false;
    this.stopHeartbeat();
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.close(1000, 'Client disconnect');
      } catch {
        // ignore close errors
      }
      this.ws = null;
    }
    this.cb.onSession(null, null, null);
    this.cb.onStatus('disconnected');
  }
}

/**
 * Unified Multi-Provider Co-op Client (NO Render server required!):
 * Priority order:
 *  1. Supabase Realtime (`VITE_SUPABASE_URL` + `VITE_SUPABASE_ANON_KEY`, or UI cloud settings)
 *  2. Firebase Realtime Database (`VITE_FIREBASE_DATABASE_URL`, or UI cloud settings)
 *  3. Built-in `/ws` server (auto-detected on local dev server) or optional `VITE_COOP_WS_URL`
 */
class CoopClient {
  private transport: CoopTransport | null = null;
  private status: CoopConnectionStatus = 'disconnected';
  private listeners = new Set<Listener>();
  private statusListeners = new Set<StatusListener>();

  public playerId: string | null = null;
  public role: 'host' | 'guest' | null = null;
  public room: CoopRoomState | null = null;
  public latencyMs: number | null = null;

  private readonly callbacks: TransportCallbacks = {
    onMessage: (msg) => {
      for (const fn of this.listeners) fn(msg);
    },
    onStatus: (next) => {
      this.status = next;
      for (const fn of this.statusListeners) fn(next);
    },
    onLatency: (ms) => {
      this.latencyMs = ms;
    },
    onSession: (playerId, role, room) => {
      if (playerId !== null || room === null) {
        this.playerId = playerId;
      }
      if (role !== null || room === null) {
        this.role = role;
      }
      this.room = room;
      if (room && this.playerId) {
        const me = room.players.find((p) => p.id === this.playerId);
        if (me) this.role = me.role;
      }
    },
  };

  public subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  public onStatus(fn: StatusListener): () => void {
    this.statusListeners.add(fn);
    fn(this.status);
    return () => this.statusListeners.delete(fn);
  }

  public getStatus(): CoopConnectionStatus {
    return this.status;
  }

  public getActiveProvider(): CoopProviderKind {
    if (this.transport) return this.transport.kind;
    return resolvePreferredProvider(isBuiltinServerAvailable());
  }

  public isConnected(): boolean {
    return this.transport ? this.transport.isConnected() : false;
  }

  private async ensureTransport(): Promise<CoopTransport> {
    let preferred = resolvePreferredProvider(isBuiltinServerAvailable());
    if (preferred === 'none') {
      // One quick probe in case the built-in `/api/health` + `/ws` server is available
      const hasLocal = await probeBuiltinServer();
      preferred = resolvePreferredProvider(hasLocal);
    }

    if (preferred === 'none') {
      throw new Error('NO_CLOUD_PROVIDER');
    }

    if (!this.transport || this.transport.kind !== preferred) {
      if (this.transport) {
        this.transport.disconnect();
      }
      if (preferred === 'supabase') {
        this.transport = new SupabaseCoopTransport(this.callbacks);
      } else if (preferred === 'firebase') {
        this.transport = new FirebaseRtdbCoopTransport(this.callbacks);
      } else {
        this.transport = new WebSocketCoopTransport(this.callbacks);
      }
    }
    return this.transport;
  }

  /** Resets cached transport so newly saved Supabase/Firebase keys take effect immediately. */
  public refreshProvider() {
    if (this.transport && !this.room) {
      this.transport.disconnect();
      this.transport = null;
    }
  }

  public async createRoom(name: string, stage: number, unlockedStage: number) {
    const tr = await this.ensureTransport();
    await tr.createRoom(name, stage, unlockedStage);
  }

  public async joinRoom(code: string, name: string, unlockedStage: number) {
    const tr = await this.ensureTransport();
    await tr.joinRoom(code, name, unlockedStage);
  }

  public selectStage(stage: number) {
    this.transport?.selectStage(stage);
  }

  public setReady(ready: boolean, stage?: number) {
    this.transport?.setReady(ready, stage);
  }

  public reportGameResult(result: 'stage_clear' | 'game_over' | 'victory', stage: number, nextStage?: number) {
    this.transport?.reportGameResult(result, stage, nextStage);
  }

  public sendPlayerState(state: RemotePlayerState) {
    this.transport?.sendPlayerState(state);
  }

  public sendPlayerEvent(event: PlayerActionEvent) {
    this.transport?.sendPlayerEvent(event);
  }

  public sendHostWorld(world: NetWorldSnapshot) {
    this.transport?.sendHostWorld(world);
  }

  public sendPause(paused: boolean) {
    this.transport?.sendPause(paused);
  }

  public leaveRoom() {
    this.transport?.leaveRoom();
    this.playerId = null;
    this.role = null;
    this.room = null;
  }

  public disconnect() {
    this.transport?.disconnect();
    this.transport = null;
    this.playerId = null;
    this.role = null;
    this.room = null;
  }
}

export const coopClient = new CoopClient();
