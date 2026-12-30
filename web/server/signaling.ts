import type { Server } from 'node:http';
import { WebSocketServer, type WebSocket } from 'ws';
import { router } from './routes.ts';

const MAX_RELAY_BYTES = 256 * 1024;

export function attachSignaling(server: Server, { pingMs = 15_000 } = {}) {
  const wss = new WebSocketServer({ server, maxPayload: MAX_RELAY_BYTES });
  const connect = router();
  const alive = new WeakSet<WebSocket>();

  wss.on('connection', (socket, request) => {
    alive.add(socket);
    socket.on('pong', () => alive.add(socket));
    connect(socket, request);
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
