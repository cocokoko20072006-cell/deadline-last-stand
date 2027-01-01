import dotenv from 'dotenv';
import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { WebSocket, WebSocketServer } from 'ws';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

// ===== Co-op Room Types (Server-Authoritative Room & Ready-Up State) =====
interface RoomMember {
  id: string;
  name: string;
  role: 'host' | 'guest';
  ready: boolean;
  unlockedStage: number;
  ws: WebSocket;
  lastSeen: number;
}

interface CoopRoom {
  code: string;
  stage: number;
  phase: 'lobby' | 'playing' | 'stage_clear' | 'game_over' | 'victory';
  members: Map<string, RoomMember>;
  createdAt: number;
  updatedAt: number;
}

const rooms = new Map<string, CoopRoom>();
const socketToRoom = new Map<WebSocket, { code: string; playerId: string }>();

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const MAX_STAGE = 50;
const ROOM_IDLE_TTL_MS = 25 * 60 * 1000;

function generateRoomCode(): string {
  for (let attempt = 0; attempt < 24; attempt++) {
    let code = '';
    for (let i = 0; i < 5; i++) {
      code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
    }
    if (!rooms.has(code)) return code;
  }
  return `D${Date.now().toString(36).slice(-4).toUpperCase()}`;
}

function makePlayerId(): string {
  return `p_${Math.random().toString(36).slice(2, 10)}`;
}

function safeSend(ws: WebSocket, payload: unknown): void {
  if (ws.readyState === WebSocket.OPEN) {
    try {
      ws.send(JSON.stringify(payload));
    } catch {
      // Ignore send errors on closing sockets
    }
  }
}

function serializeRoom(room: CoopRoom) {
  const players = Array.from(room.members.values()).map((m) => ({
    id: m.id,
    name: m.name,
    role: m.role,
    ready: m.ready,
    unlockedStage: m.unlockedStage,
  }));
  const bothPresent = players.length === 2;
  const allReady = bothPresent && players.every((p) => p.ready);
  return {
    code: room.code,
    stage: room.stage,
    phase: room.phase,
    players,
    bothPresent,
    allReady,
    maxStage: MAX_STAGE,
  };
}

function broadcastRoom(room: CoopRoom, extra?: Record<string, unknown>): void {
  const msg = { type: 'room:update', room: serializeRoom(room), ...(extra || {}) };
  for (const m of room.members.values()) {
    safeSend(m.ws, msg);
  }
}

function relayToOthers(room: CoopRoom, senderId: string, msg: unknown): void {
  for (const m of room.members.values()) {
    if (m.id !== senderId) {
      safeSend(m.ws, msg);
    }
  }
}

function removeFromCurrentRoom(ws: WebSocket, notify = true): void {
  const info = socketToRoom.get(ws);
  if (!info) return;
  socketToRoom.delete(ws);

  const room = rooms.get(info.code);
  if (!room) return;
  const leaving = room.members.get(info.playerId);
  room.members.delete(info.playerId);
  room.updatedAt = Date.now();

  if (room.members.size === 0) {
    rooms.delete(info.code);
    return;
  }

  // If the host left, promote the remaining guest to host and return to lobby
  if (leaving?.role === 'host') {
    const nextHost = room.members.values().next().value as RoomMember | undefined;
    if (nextHost) {
      nextHost.role = 'host';
      nextHost.ready = false;
    }
  } else {
    for (const m of room.members.values()) {
      m.ready = false;
    }
  }
  room.phase = 'lobby';

  if (notify) {
    for (const m of room.members.values()) {
      safeSend(m.ws, {
        type: 'room:peer_left',
        leftName: leaving?.name || 'Player',
        room: serializeRoom(room),
      });
    }
  }
}

function maybeStartIfAllReady(room: CoopRoom): void {
  if (room.members.size < 2) return;
  const members = Array.from(room.members.values());
  if (!members.every((m) => m.ready)) return;

  room.phase = 'playing';
  room.updatedAt = Date.now();
  // Reset ready flags so next stage transition requires both players to press Ready again
  for (const m of members) m.ready = false;

  const startMsg = {
    type: 'game:start',
    stage: room.stage,
    startedAt: Date.now(),
    room: serializeRoom(room),
  };
  for (const m of members) {
    safeSend(m.ws, startMsg);
  }
}

function clampStage(val: unknown): number {
  const n = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(n)) return 1;
  return Math.max(1, Math.min(MAX_STAGE, Math.floor(n)));
}

function sanitizeName(val: unknown, fallback: string): string {
  if (typeof val !== 'string') return fallback;
  const trimmed = val.trim().replace(/[^\p{L}\p{N}\s\-_]/gu, '').slice(0, 16);
  return trimmed || fallback;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '64kb' }));

  // Lightweight health & real connectivity check endpoint for the Mandatory Online Gate
  app.get('/api/health', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    res.json({
      ok: true,
      online: true,
      serverTime: Date.now(),
      roomsActive: rooms.size,
      playersOnline: socketToRoom.size,
    });
  });

  const server = http.createServer(app);

  // Real WebSocket server for 2-player online Co-op on `/ws` only.
  // Using `noServer: true` prevents `ws` from destroying Vite's HMR upgrade requests.
  const wss = new WebSocketServer({ noServer: true, maxPayload: 256 * 1024 });

  server.on('upgrade', (req, socket, head) => {
    const pathname = (req.url || '').split('?')[0];
    if (pathname === '/ws') {
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, req);
      });
    }
  });

  wss.on('connection', (ws) => {
    let alive = true;
    ws.on('pong', () => {
      alive = true;
    });

    const heartbeat = setInterval(() => {
      if (!alive) {
        clearInterval(heartbeat);
        ws.terminate();
        return;
      }
      alive = false;
      try {
        ws.ping();
      } catch {
        clearInterval(heartbeat);
      }
    }, 20000);

    ws.on('message', (raw) => {
      let data: Record<string, unknown>;
      try {
        data = JSON.parse(String(raw)) as Record<string, unknown>;
      } catch {
        safeSend(ws, { type: 'room:error', code: 'BAD_JSON', message: 'Invalid message format' });
        return;
      }

      const type = String(data.type || '');

      if (type === 'room:ping') {
        safeSend(ws, { type: 'room:pong', t: data.t ?? Date.now(), serverTime: Date.now() });
        return;
      }

      if (type === 'room:create') {
        removeFromCurrentRoom(ws, true);
        const code = generateRoomCode();
        const playerId = makePlayerId();
        const name = sanitizeName(data.name, 'P1');
        const unlockedStage = clampStage(data.unlockedStage);
        const stage = clampStage(data.stage ?? 1);

        const room: CoopRoom = {
          code,
          stage: Math.min(stage, unlockedStage),
          phase: 'lobby',
          members: new Map(),
          createdAt: Date.now(),
          updatedAt: Date.now(),
        };
        room.members.set(playerId, {
          id: playerId,
          name,
          role: 'host',
          ready: false,
          unlockedStage,
          ws,
          lastSeen: Date.now(),
        });
        rooms.set(code, room);
        socketToRoom.set(ws, { code, playerId });

        safeSend(ws, {
          type: 'room:joined',
          playerId,
          role: 'host',
          room: serializeRoom(room),
        });
        return;
      }

      if (type === 'room:join') {
        const rawCode = typeof data.code === 'string' ? data.code.trim().toUpperCase() : '';
        if (!rawCode || rawCode.length < 4 || rawCode.length > 6) {
          safeSend(ws, { type: 'room:error', code: 'INVALID_CODE', message: 'Enter a valid 5-character room code.' });
          return;
        }
        const room = rooms.get(rawCode);
        if (!room) {
          safeSend(ws, { type: 'room:error', code: 'NOT_FOUND', message: 'Room not found.' });
          return;
        }
        if (room.members.size >= 2) {
          safeSend(ws, { type: 'room:error', code: 'ROOM_FULL', message: 'Room is already full (2/2).' });
          return;
        }

        removeFromCurrentRoom(ws, true);
        const playerId = makePlayerId();
        const name = sanitizeName(data.name, 'P2');
        const unlockedStage = clampStage(data.unlockedStage);

        room.members.set(playerId, {
          id: playerId,
          name,
          role: 'guest',
          ready: false,
          unlockedStage,
          ws,
          lastSeen: Date.now(),
        });
        room.updatedAt = Date.now();
        socketToRoom.set(ws, { code: rawCode, playerId });

        safeSend(ws, {
          type: 'room:joined',
          playerId,
          role: 'guest',
          room: serializeRoom(room),
        });
        broadcastRoom(room);
        return;
      }

      if (type === 'room:leave') {
        removeFromCurrentRoom(ws, true);
        safeSend(ws, { type: 'room:left' });
        return;
      }

      // All following events require membership in an active room
      const info = socketToRoom.get(ws);
      if (!info) return;
      const room = rooms.get(info.code);
      if (!room) return;
      const member = room.members.get(info.playerId);
      if (!member) return;
      member.lastSeen = Date.now();
      room.updatedAt = Date.now();

      if (type === 'room:select_stage') {
        // Host controls selected stage; changing stage resets ready checks so both confirm!
        if (member.role !== 'host') return;
        const nextStage = clampStage(data.stage);
        if (room.stage !== nextStage) {
          room.stage = nextStage;
          for (const m of room.members.values()) m.ready = false;
        }
        broadcastRoom(room);
        return;
      }

      if (type === 'room:ready') {
        const nextReady = Boolean(data.ready);
        member.ready = nextReady;
        if (typeof data.stage === 'number' && member.role === 'host') {
          room.stage = clampStage(data.stage);
        }
        broadcastRoom(room);
        // Server enforces BOTH players must be ready before starting ANY stage/retry
        maybeStartIfAllReady(room);
        return;
      }

      if (type === 'game:result') {
        // Host reports stage clear / game over / victory so both enter the ready-up screen
        if (member.role !== 'host') return;
        const result = String(data.result || '');
        if (result === 'stage_clear' || result === 'game_over' || result === 'victory') {
          room.phase = result;
          if (result === 'stage_clear' && typeof data.nextStage === 'number') {
            room.stage = clampStage(data.nextStage);
          } else if (typeof data.stage === 'number') {
            room.stage = clampStage(data.stage);
          }
          for (const m of room.members.values()) m.ready = false;
          broadcastRoom(room, { result });
        }
        return;
      }

      if (
        type === 'player:state' ||
        type === 'player:event' ||
        type === 'host:world' ||
        type === 'game:pause'
      ) {
        // Minimal relay with sender identity attached
        relayToOthers(room, member.id, { ...data, senderId: member.id, role: member.role });
      }
    });

    ws.on('close', () => {
      clearInterval(heartbeat);
      removeFromCurrentRoom(ws, true);
    });

    ws.on('error', () => {
      clearInterval(heartbeat);
      removeFromCurrentRoom(ws, true);
    });
  });

  // Periodic stale room cleanup
  const cleanupInterval = setInterval(() => {
    const now = Date.now();
    for (const [code, room] of rooms.entries()) {
      if (room.members.size === 0 || now - room.updatedAt > ROOM_IDLE_TTL_MS) {
        for (const m of room.members.values()) {
          socketToRoom.delete(m.ws);
          try {
            m.ws.close(1000, 'Room expired');
          } catch {
            // Ignore close errors
          }
        }
        rooms.delete(code);
      }
    }
  }, 60000);

  server.on('close', () => clearInterval(cleanupInterval));

  // Mount Vite middleware in dev or serve built SPA in production
  if (!IS_PROD) {
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: !hmrDisabled,
        ws: { server },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get(/.*/, (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`DEADLINE server listening on http://0.0.0.0:${PORT} (WS: /ws)`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
