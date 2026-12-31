import type { IncomingMessage } from 'node:http';
import type { WebSocket } from 'ws';

/**
 * What one address may take, so that it cannot use the server up for everybody.
 * Generous: a school or a mobile network shows the server one address.
 */
const MAX_OPEN = 60;
const MAX_NEW_PER_MINUTE = 300;

const open = new Map<string, number>();
let started = new Map<string, number>();
let windowStart = 0;

/** As told by the proxy in front: Cloudflare's header cannot be forged through it. */
export function clientOf(request: IncomingMessage): string {
  const { 'cf-connecting-ip': cloudflare, 'x-forwarded-for': forwarded } = request.headers;
  return String(cloudflare ?? forwarded ?? request.socket.remoteAddress).split(',')[0].trim();
}

/** Counts a new connection, or closes it when its address has too many. */
export function admit(socket: WebSocket, client: string): boolean {
  const now = Date.now();
  if (now - windowStart > 60_000) { windowStart = now; started = new Map(); }
  const recent = (started.get(client) ?? 0) + 1;
  const held = (open.get(client) ?? 0) + 1;
  if (recent > MAX_NEW_PER_MINUTE || held > MAX_OPEN) { socket.close(4003, 'busy'); return false; }
  started.set(client, recent);
  open.set(client, held);
  socket.once('close', () => {
    const left = open.get(client)! - 1;
    if (left) open.set(client, left); else open.delete(client);
  });
  return true;
}
