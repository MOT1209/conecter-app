import type { WebSocket } from 'ws';

/**
 * Passes encrypted bytes between two devices whose networks allow no direct
 * connection. Traffic costs the host money, so it is limited per connection and
 * per day, in all and for each address; RELAY_DAILY_GB=0 turns it off.
 */
const GB = 1024 ** 3;
const DAILY = Number(process.env.RELAY_DAILY_GB ?? 3) * GB;
const PER_CONNECTION = GB;
const PER_CLIENT = Number(process.env.RELAY_CLIENT_GB ?? 1) * GB;
const MAX_PAIRS = 200;
/** Stop reading from one side while this much waits for the other. */
const HIGH = 1024 * 1024;

const pairs = new Map<string, WebSocket[]>();
let day = '';
let used = 0;
const spent = new Map<string, number>(); // today, by address

export function handleRelay(socket: WebSocket, room: string, pair: string, client: string) {
  const today = new Date().toISOString().slice(0, 10);
  if (day !== today) { day = today; used = 0; spent.clear(); }
  if (used >= DAILY || (spent.get(client) ?? 0) >= PER_CLIENT) { socket.close(4010, 'limit'); return; }

  const id = `${room} ${pair}`;
  let sides = pairs.get(id);
  if (!sides) {
    if (pairs.size >= MAX_PAIRS) { socket.close(4003, 'busy'); return; }
    pairs.set(id, (sides = []));
  }
  if (sides.length >= 2) { socket.close(4001, 'full'); return; }
  sides.push(socket);
  const both = sides;
  const lonely = setTimeout(() => { if (both.length < 2) socket.close(4004, 'alone'); }, 30_000);
  if (both.length === 2) both.forEach(side => side.send('ready'));

  let passed = 0;
  socket.on('message', (data: Buffer, binary) => {
    const other = both.find(side => side !== socket);
    if (!other || !binary) { socket.close(4000, 'bad request'); return; }
    passed += data.length;
    used += data.length;
    const mine = (spent.get(client) ?? 0) + data.length;
    spent.set(client, mine);
    if (passed > PER_CONNECTION || mine > PER_CLIENT || used > DAILY) { socket.close(4010, 'limit'); return; }
    other.send(data, () => { if (socket.isPaused && other.bufferedAmount < HIGH / 2) socket.resume(); });
    if (other.bufferedAmount > HIGH) socket.pause();
  });
  socket.on('close', () => {
    clearTimeout(lonely);
    if (pairs.get(id) === both) pairs.delete(id);
    both.forEach(side => { if (side.isPaused) side.resume(); if (side !== socket) side.close(4005, 'peer left'); });
  });
}
