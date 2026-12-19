import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, resolve } from 'node:path';
import { WebSocketServer, type WebSocket } from 'ws';
import { Match, cleanName, makeRoomCode } from '../shared/match.js';
import type { ClassId, InputState, TeamChoice } from '../shared/types.js';

const PORT = Number(process.env.PORT || 4177);
const DIST = resolve(process.cwd(), 'dist');
const TICK = 1 / 30;

interface Client {
  ws: WebSocket;
  room: Room | null;
  playerId: number;
  alive: boolean;
}

interface Room {
  code: string;
  match: Match;
  clients: Set<Client>;
  publicRoom: boolean;
  emptySince: number;
}

const rooms = new Map<string, Room>();
const clients = new Set<Client>();

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json',
  '.woff2': 'font/woff2',
  '.map': 'application/json',
};

function send(ws: WebSocket, msg: unknown): void {
  if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
}

function uniqueCode(): string {
  for (let i = 0; i < 20; i++) {
    const code = makeRoomCode();
    if (!rooms.has(code)) return code;
  }
  return makeRoomCode() + makeRoomCode();
}

function createRoom(publicRoom: boolean, bots: number): Room {
  const code = uniqueCode();
  const room: Room = {
    code,
    match: new Match({ botsPerTeam: bots, code }),
    clients: new Set(),
    publicRoom,
    emptySince: Date.now(),
  };
  rooms.set(code, room);
  return room;
}

function findQuickRoom(): Room {
  for (const room of rooms.values()) {
    if (room.publicRoom && room.match.humanCount() < 8) return room;
  }
  return createRoom(true, 4);
}

function leave(client: Client): void {
  const room = client.room;
  if (!room) return;
  room.clients.delete(client);
  if (client.playerId) room.match.removeHuman(client.playerId);
  client.room = null;
  client.playerId = 0;
  if (room.clients.size === 0) room.emptySince = Date.now();
}

function joinRoom(client: Client, room: Room, name: string, team: TeamChoice): void {
  leave(client);
  try {
    const player = room.match.addHuman(cleanName(name), team);
    client.room = room;
    client.playerId = player.id;
    room.clients.add(client);
    room.emptySince = 0;
    send(client.ws, { t: 'joined', id: player.id, code: room.code, team: player.team, hostId: room.match.hostId });
    send(client.ws, { t: 'snap', snap: room.match.view() });
  } catch (err) {
    send(client.ws, { t: 'error', message: err instanceof Error ? err.message : 'Could not join' });
  }
}

function handleMessage(client: Client, raw: string): void {
  if (raw.length > 4000) return;
  let msg: Record<string, unknown>;
  try {
    msg = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return;
  }
  const t = msg.t;
  if (t === 'quick' || t === 'create' || t === 'join') {
    const name = typeof msg.name === 'string' ? msg.name : 'Merc';
    const team = msg.team === 'red' || msg.team === 'blu' || msg.team === 'auto' ? msg.team : 'auto';
    if (t === 'quick') {
      joinRoom(client, findQuickRoom(), name, team);
      return;
    }
    if (t === 'create') {
      const bots = typeof msg.bots === 'number' && Number.isFinite(msg.bots) ? msg.bots : 4;
      const room = createRoom(Boolean(msg.publicRoom), bots);
      joinRoom(client, room, name, team);
      return;
    }
    const code = typeof msg.code === 'string' ? msg.code.trim().toUpperCase() : '';
    const room = rooms.get(code);
    if (!room) {
      send(client.ws, { t: 'error', message: 'No room with that code.' });
      return;
    }
    joinRoom(client, room, name, team);
    return;
  }
  if (!client.room || !client.playerId) return;
  if (t === 'class' && typeof msg.cls === 'string') {
    client.room.match.sim.setClass(client.playerId, msg.cls as ClassId);
    return;
  }
  if (t === 'input' && msg.input && typeof msg.input === 'object') {
    client.room.match.sim.setInput(client.playerId, msg.input as InputState);
    return;
  }
  if (t === 'bots') {
    const count = typeof msg.count === 'number' ? msg.count : Number.NaN;
    if (!Number.isFinite(count)) {
      send(client.ws, { t: 'error', message: 'Bot count must be a number.' });
      return;
    }
    try {
      client.room.match.setBots(count, client.playerId);
    } catch (err) {
      send(client.ws, { t: 'error', message: err instanceof Error ? err.message : 'Only the host can change bots' });
    }
    return;
  }
  if (t === 'leave') leave(client);
}

async function serveStatic(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const url = new URL(req.url || '/', 'http://localhost');
  if (url.pathname === '/health') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, rooms: rooms.size }));
    return;
  }
  let rel = decodeURIComponent(url.pathname);
  if (rel === '/') rel = '/index.html';
  const safe = normalize(rel).replace(/^(\.\.[/\\])+/, '');
  const file = join(DIST, safe);
  if (!file.startsWith(DIST)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
  try {
    const info = await stat(file);
    if (!info.isFile()) throw new Error('not a file');
    const body = await readFile(file);
    res.writeHead(200, { 'content-type': MIME[extname(file)] || 'application/octet-stream' });
    res.end(body);
  } catch {
    try {
      const body = await readFile(join(DIST, 'index.html'));
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(body);
    } catch {
      res.writeHead(503, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('Build the client with npm run build, or use npm run dev.');
    }
  }
}

const server = createServer((req, res) => {
  void serveStatic(req, res);
});

const wss = new WebSocketServer({ server, path: '/ws' });
wss.on('connection', (ws) => {
  const client: Client = { ws, room: null, playerId: 0, alive: true };
  clients.add(client);
  ws.on('message', (data) => {
    const raw = typeof data === 'string' ? data : data.toString();
    handleMessage(client, raw);
  });
  ws.on('close', () => {
    leave(client);
    clients.delete(client);
  });
  ws.on('error', () => {
    leave(client);
    clients.delete(client);
  });
});

let last = Date.now();
setInterval(() => {
  const now = Date.now();
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  for (const room of rooms.values()) {
    if (room.clients.size === 0 && room.emptySince && now - room.emptySince > 20000) {
      rooms.delete(room.code);
      continue;
    }
    if (room.clients.size === 0) continue;
    room.match.tick(dt || TICK);
    const snap = room.match.view();
    const payload = JSON.stringify({ t: 'snap', snap });
    for (const client of room.clients) {
      if (client.ws.readyState === client.ws.OPEN) client.ws.send(payload);
    }
  }
}, 1000 / 30);

server.listen(PORT, '0.0.0.0', () => {
  console.log(`2Fort CTF listening on http://127.0.0.1:${PORT}`);
});
