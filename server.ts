import http from 'http';
import path from 'path';
import fs from 'fs';
import express from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import { createServer as createViteServer } from 'vite';

interface RemotePlayerState {
  id: string;
  callsign: string;
  aircraftId: string;
  room: string;
  x: number;
  y: number;
  z: number;
  qx: number;
  qy: number;
  qz: number;
  qw: number;
  speedKts: number;
  headingDeg: number;
  afterburner: boolean;
  gearDown: boolean;
  crashed: boolean;
  updatedAt: number;
}

interface ClientSession {
  id: string;
  ws: WebSocket;
  room: string;
}

const PORT = Number(process.env.PORT) || 3000;
const players = new Map<string, RemotePlayerState>();
const sessions = new Map<string, ClientSession>();

let nextId = 1;
const MAX_CALLSIGN_LEN = 16;
const MAX_ROOM_LEN = 24;
const ALLOWED_AIRCRAFT = new Set([
  'typhoon_f2k',
  'falcon_x',
  'eagle_f15qa',
  'lightning_f35q',
  'su57_q',
  'a350_q',
  'a380_q',
  'dreamliner_787q',
  'b777f_cargo',
  'commuter_q200',
  'vip_global_8000',
  'oryx_x1',
  'seaplane_a5',
  'concorde_gulf',
  'edge_racer',
  'mustang_p51q',
]);

function cleanString(value: unknown, fallback: string, maxLen: number): string {
  if (typeof value !== 'string') return fallback;
  const cleaned = value.replace(/[^a-zA-Z0-9_\-\s]/g, '').trim().slice(0, maxLen);
  return cleaned.length > 0 ? cleaned : fallback;
}

function clampNum(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, value));
}

function broadcastRoom(room: string, payload: unknown, excludeId?: string): void {
  const msg = JSON.stringify(payload);
  sessions.forEach((session) => {
    if (session.room === room && session.id !== excludeId && session.ws.readyState === WebSocket.OPEN) {
      session.ws.send(msg);
    }
  });
}

function getRoomPlayers(room: string): RemotePlayerState[] {
  const list: RemotePlayerState[] = [];
  players.forEach((p) => {
    if (p.room === room) list.push(p);
  });
  return list;
}

async function start(): Promise<void> {
  const app = express();
  app.use(express.json());

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, onlinePlayers: players.size });
  });

  app.get('/api/rooms', (_req, res) => {
    const counts: Record<string, number> = {};
    players.forEach((p) => {
      counts[p.room] = (counts[p.room] || 0) + 1;
    });
    res.json({ rooms: counts, total: players.size });
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws) => {
    const id = `pilot-${nextId++}-${Math.random().toString(36).slice(2, 6)}`;
    let currentRoom = 'doha-main';
    sessions.set(id, { id, ws, room: currentRoom });

    ws.on('message', (raw) => {
      let data: Record<string, unknown>;
      try {
        const parsed: unknown = JSON.parse(String(raw));
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return;
        data = parsed as Record<string, unknown>;
      } catch {
        return;
      }

      const type = data.type;
      if (type === 'player:join') {
        const newRoom = cleanString(data.room, 'doha-main', MAX_ROOM_LEN).toLowerCase();
        const callsign = cleanString(data.callsign, `QTR-${id.slice(-3).toUpperCase()}`, MAX_CALLSIGN_LEN);
        const rawAc = typeof data.aircraftId === 'string' ? data.aircraftId : 'typhoon_f2k';
        const aircraftId = ALLOWED_AIRCRAFT.has(rawAc) ? rawAc : 'typhoon_f2k';

        // If switching rooms, notify old room
        if (players.has(id) && currentRoom !== newRoom) {
          broadcastRoom(currentRoom, { type: 'player:left', id }, id);
        }

        currentRoom = newRoom;
        const session = sessions.get(id);
        if (session) session.room = currentRoom;

        const state: RemotePlayerState = {
          id,
          callsign,
          aircraftId,
          room: currentRoom,
          x: clampNum(data.x, -7000, 7000, 0),
          y: clampNum(data.y, -20, 2200, 120),
          z: clampNum(data.z, -7000, 7000, 0),
          qx: clampNum(data.qx, -1, 1, 0),
          qy: clampNum(data.qy, -1, 1, 0),
          qz: clampNum(data.qz, -1, 1, 0),
          qw: clampNum(data.qw, -1, 1, 1),
          speedKts: clampNum(data.speedKts, 0, 2000, 0),
          headingDeg: clampNum(data.headingDeg, 0, 360, 0),
          afterburner: Boolean(data.afterburner),
          gearDown: Boolean(data.gearDown),
          crashed: false,
          updatedAt: Date.now(),
        };
        players.set(id, state);

        // Send initial room snapshot to the joining client
        ws.send(
          JSON.stringify({
            type: 'world:init',
            selfId: id,
            room: currentRoom,
            players: getRoomPlayers(currentRoom),
          })
        );

        // Broadcast join to others in the same room
        broadcastRoom(currentRoom, { type: 'player:joined', player: state }, id);
      } else if (type === 'player:state') {
        const existing = players.get(id);
        if (!existing) return;

        existing.x = clampNum(data.x, -7000, 7000, existing.x);
        existing.y = clampNum(data.y, -20, 2200, existing.y);
        existing.z = clampNum(data.z, -7000, 7000, existing.z);
        existing.qx = clampNum(data.qx, -1, 1, existing.qx);
        existing.qy = clampNum(data.qy, -1, 1, existing.qy);
        existing.qz = clampNum(data.qz, -1, 1, existing.qz);
        existing.qw = clampNum(data.qw, -1, 1, existing.qw);
        existing.speedKts = clampNum(data.speedKts, 0, 2000, existing.speedKts);
        existing.headingDeg = clampNum(data.headingDeg, 0, 360, existing.headingDeg);
        existing.afterburner = Boolean(data.afterburner);
        existing.gearDown = Boolean(data.gearDown);
        existing.crashed = Boolean(data.crashed);
        if (typeof data.aircraftId === 'string' && ALLOWED_AIRCRAFT.has(data.aircraftId)) {
          existing.aircraftId = data.aircraftId;
        }
        if (typeof data.callsign === 'string') {
          existing.callsign = cleanString(data.callsign, existing.callsign, MAX_CALLSIGN_LEN);
        }
        existing.updatedAt = Date.now();

        broadcastRoom(currentRoom, { type: 'player:updated', player: existing }, id);
      } else if (type === 'player:crash') {
        const existing = players.get(id);
        if (!existing) return;
        existing.crashed = true;
        existing.x = clampNum(data.x, -7000, 7000, existing.x);
        existing.y = clampNum(data.y, -20, 2200, existing.y);
        existing.z = clampNum(data.z, -7000, 7000, existing.z);
        broadcastRoom(
          currentRoom,
          {
            type: 'player:crashed',
            id,
            x: existing.x,
            y: existing.y,
            z: existing.z,
            isWater: Boolean(data.isWater),
          },
          id
        );
      } else if (type === 'player:callout') {
        const existing = players.get(id);
        if (!existing) return;
        const message = cleanString(data.message, '', 64);
        if (!message) return;
        broadcastRoom(currentRoom, {
          type: 'player:callout',
          id,
          callsign: existing.callsign,
          message,
          ts: Date.now(),
        });
      }
    });

    const cleanup = () => {
      sessions.delete(id);
      if (players.has(id)) {
        players.delete(id);
        broadcastRoom(currentRoom, { type: 'player:left', id }, id);
      }
    };

    ws.on('close', cleanup);
    ws.on('error', cleanup);
  });

  // Periodic stale-client sweep (30s timeout)
  setInterval(() => {
    const now = Date.now();
    players.forEach((p, id) => {
      if (now - p.updatedAt > 30000) {
        players.delete(id);
        const s = sessions.get(id);
        if (s) {
          sessions.delete(id);
          s.ws.terminate();
        }
        broadcastRoom(p.room, { type: 'player:left', id }, id);
      }
    });
  }, 10000);

  const isProd = process.env.NODE_ENV === 'production';
  const distDir = path.resolve(import.meta.dirname, 'dist');

  if (!isProd || !fs.existsSync(distDir)) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Skyward Qatar server listening on http://0.0.0.0:${PORT}`);
  });
}

start().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
