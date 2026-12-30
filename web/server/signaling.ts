import type { Server } from 'node:http';
import { WebSocketServer, type WebSocket } from 'ws';
import { handleCode } from './codes.ts';
import { handleLobby } from './lobby.ts';
import { handlePresence } from './presence.ts';
import { handleRelay } from './relay.ts';

/**
 * Introduces two browsers to each other. It only ever sees a room id and opaque
 * encrypted blobs: files travel directly between the peers, and the key that
 * encrypts the blobs stays in the link's #fragment, which browsers never send.
 */

const MAX_MESSAGE_BYTES = 64 * 1024;
const MAX_RELAY_BYTES = 256 * 1024;
const MAX_ROOMS = 10_000;
/** Messages one socket may send per 10 s; a handshake needs a few dozen. */
const RATE_LIMIT = 200;

interface Member { clientId: string; socket: WebSocket }

export function attachSignaling(server: Server, { pingMs = 15_000 } = {}) {
  const wss = new WebSocketServer({ server, maxPayload: MAX_RELAY_BYTES });
  const rooms = new Map<string, Member[]>();
  const alive = new WeakSet<WebSocket>();

  const send = (socket: WebSocket, message: object) => {
    if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(message));
  };

  wss.on('connection', (socket, request) => {
    let url: URL;
    try {
      url = new URL(request.url ?? '', 'http://localhost');
    } catch { // e.g. "//["; thrown here, it would end the whole server
      socket.terminate();
      return;
    }
    const { pathname, searchParams: params } = url;
    alive.add(socket);
    socket.on('pong', () => alive.add(socket));
    socket.on('error', () => socket.terminate());
    if (pathname === '/relay' && /^[0-9a-f]{32}$/.test(params.get('room') ?? '') && /^[\w-]{8,64}$/.test(params.get('pair') ?? '')) {
      handleRelay(socket, params.get('room')!, params.get('pair')!);
      return;
    }
    // Everything else is small. Before the other listeners, so they never see it.
    socket.on('message', (raw: Buffer) => { if (raw.length > MAX_MESSAGE_BYTES) socket.terminate(); });
    if (pathname === '/code') { handleCode(socket, request, params); return; }
    if (pathname === '/presence' && /^[\w-]{8,64}$/.test(params.get('client') ?? '')) {
      handlePresence(socket, params.get('client')!);
      return;
    }
    if (pathname === '/lobby' && /^[0-9a-f]{32}$/.test(params.get('room') ?? '')) {
      handleLobby(socket, params.get('room')!);
      return;
    }
    if (pathname !== '/signal') { socket.close(4000, 'bad request'); return; }

    const room = params.get('room') ?? '';
    const clientId = params.get('client') ?? '';
    if (!/^[0-9a-f]{32}$/.test(room) || !/^[\w-]{8,64}$/.test(clientId)) {
      socket.close(4000, 'bad request');
      return;
    }

    let members = rooms.get(room);
    if (!members) {
      if (rooms.size >= MAX_ROOMS) { socket.close(4003, 'busy'); return; }
      rooms.set(room, (members = []));
    }
    const list = members;

    // The same tab coming back replaces its dead socket instead of being
    // turned away because the room still looks full.
    const stale = list.findIndex(m => m.clientId === clientId);
    if (stale >= 0) list.splice(stale, 1)[0].socket.terminate();
    if (list.length >= 2) { socket.close(4001, 'full'); return; }

    const me: Member = { clientId, socket };
    const others = () => list.filter(m => m !== me);
    list.push(me);
    send(socket, { type: 'joined', peer: others().length > 0 });
    others().forEach(m => send(m.socket, { type: 'peer-joined' }));

    let count = 0;
    let windowStart = Date.now();
    socket.on('message', raw => {
      const now = Date.now();
      if (now - windowStart > 10_000) { windowStart = now; count = 0; }
      if (++count > RATE_LIMIT) { socket.close(4002, 'rate limit'); return; }
      others().forEach(m => send(m.socket, { type: 'signal', data: raw.toString() }));
    });
    socket.on('close', () => {
      const index = list.indexOf(me);
      if (index < 0) return; // replaced by the same tab
      list.splice(index, 1);
      list.forEach(m => send(m.socket, { type: 'peer-left' }));
      if (list.length === 0 && rooms.get(room) === list) rooms.delete(room);
    });
  });

  // A phone that loses signal never says goodbye; find out by asking.
  const timer = setInterval(() => {
    for (const socket of wss.clients) {
      if (!alive.has(socket)) { socket.terminate(); continue; }
      alive.delete(socket);
      socket.ping();
    }
  }, pingMs);
  wss.on('close', () => clearInterval(timer));
  return wss;
}
