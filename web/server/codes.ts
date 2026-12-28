import { randomInt } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { WebSocket } from 'ws';

/**
 * Four-digit codes for when a link or QR cannot be passed on. A code is easy to
 * guess, so it is never a key: it only lets one device ask the other to connect.
 * It works once, for ten minutes, and the person showing it has to approve.
 */

const LIFETIME_MS = 10 * 60_000;
/** Beyond this, guesses would hit someone's code too often. */
const MAX_CODES = 2000;
const MAX_MISSES_PER_CLIENT = 10;
const MAX_MISSES_TOTAL = 300;

const hosts = new Map<string, WebSocket>();
let misses = new Map<string, number>();
let missesTotal = 0;
let windowStart = 0;

export function handleCode(socket: WebSocket, request: IncomingMessage, params: URLSearchParams) {
  const code = params.get('join');
  if (code === null) host(socket);
  else join(socket, code, clientOf(request));
}

function host(socket: WebSocket) {
  if (hosts.size >= MAX_CODES) { socket.close(4003, 'busy'); return; }
  let code: string;
  do code = String(randomInt(10_000)).padStart(4, '0'); while (hosts.has(code));
  hosts.set(code, socket);
  const timer = setTimeout(() => socket.close(4008, 'expired'), LIFETIME_MS);
  socket.on('close', () => {
    clearTimeout(timer);
    if (hosts.get(code) === socket) hosts.delete(code);
  });
  socket.send(JSON.stringify({ type: 'code', code }));
}

function join(socket: WebSocket, code: string, client: string) {
  const now = Date.now();
  if (now - windowStart > 60_000) { windowStart = now; misses = new Map(); missesTotal = 0; }
  if ((misses.get(client) ?? 0) >= MAX_MISSES_PER_CLIENT || missesTotal >= MAX_MISSES_TOTAL) {
    socket.close(4005, 'too many tries');
    return;
  }
  const other = hosts.get(code);
  if (!other) {
    misses.set(client, (misses.get(client) ?? 0) + 1);
    missesTotal++;
    socket.close(4004, 'unknown code');
    return;
  }
  hosts.delete(code); // spent, whatever the answer

  // One message each way: the joiner's public key, then the host's answer.
  socket.once('message', data => other.send(JSON.stringify({ type: 'request', data: data.toString() })));
  other.once('message', data => {
    socket.send(data.toString());
    socket.close(1000);
    other.close(1000);
  });
  socket.on('close', () => other.close(1000));
  other.on('close', () => socket.close(4006, 'declined'));
}

function clientOf(request: IncomingMessage): string {
  const { 'cf-connecting-ip': cloudflare, 'x-forwarded-for': forwarded } = request.headers;
  return String(cloudflare ?? forwarded ?? request.socket.remoteAddress).split(',')[0].trim();
}
