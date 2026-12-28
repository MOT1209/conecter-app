import type { WebSocket } from 'ws';

/**
 * Where devices holding a group link announce themselves to the one that made it.
 * Messages are opaque encrypted blobs, passed to everyone else in the lobby.
 */
const MAX_LOBBIES = 5000;
const MAX_SOCKETS = 20;
const MAX_BYTES = 2048;
const RATE_LIMIT = 40; // messages per 10 s

const lobbies = new Map<string, Set<WebSocket>>();

export function handleLobby(socket: WebSocket, id: string) {
  const lobby = lobbies.get(id) ?? new Set<WebSocket>();
  if (lobby.size >= MAX_SOCKETS || (!lobbies.has(id) && lobbies.size >= MAX_LOBBIES)) { socket.close(4003, 'busy'); return; }
  lobbies.set(id, lobby.add(socket));

  let count = 0;
  let windowStart = Date.now();
  socket.on('message', raw => {
    const now = Date.now();
    if (now - windowStart > 10_000) { windowStart = now; count = 0; }
    const text = raw.toString();
    if (++count > RATE_LIMIT || text.length > MAX_BYTES) { socket.close(4002, 'rate limit'); return; }
    for (const other of lobby) if (other !== socket && other.readyState === other.OPEN) other.send(text);
  });
  socket.on('close', () => {
    lobby.delete(socket);
    if (lobby.size === 0 && lobbies.get(id) === lobby) lobbies.delete(id);
  });
}
