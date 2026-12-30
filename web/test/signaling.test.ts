import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { connect, type AddressInfo } from 'node:net';
import { WebSocket } from 'ws';
import { attachSignaling } from '../server/signaling.ts';

const http = createServer();
const wss = attachSignaling(http);
await once(http.listen(0), 'listening');
const { port } = http.address() as AddressInfo;
after(() => { wss.clients.forEach(c => c.terminate()); wss.close(); http.close(); });

const join = (room: string, client: string) => open(`/signal?room=${room}&client=${client}`);

function open(path: string) {
  const socket = new WebSocket(`ws://localhost:${port}${path}`);
  const queue: any[] = [];
  let wake = () => {};
  socket.on('message', raw => { queue.push(JSON.parse(raw.toString())); wake(); });
  const next = async () => {
    while (!queue.length) await new Promise<void>(resolve => { wake = resolve; });
    return queue.shift();
  };
  return { socket, next };
}
const closeCode = async (socket: WebSocket) => (await once(socket, 'close'))[0];

test('relays between two members and turns a third away', async () => {
  const room = 'a'.repeat(32);
  const a = join(room, 'client-a');
  assert.deepEqual(await a.next(), { type: 'joined', peer: false });
  const b = join(room, 'client-b');
  assert.deepEqual(await b.next(), { type: 'joined', peer: true });
  assert.deepEqual(await a.next(), { type: 'peer-joined' });
  a.socket.send('sealed');
  assert.deepEqual(await b.next(), { type: 'signal', data: 'sealed' });
  assert.equal(await closeCode(join(room, 'client-c').socket), 4001);
  b.socket.close();
  assert.deepEqual(await a.next(), { type: 'peer-left' });
});

test('the same tab returning replaces its old socket', async () => {
  const room = 'b'.repeat(32);
  const a = join(room, 'client-a'); await a.next();
  const b = join(room, 'client-b'); await b.next(); await a.next();
  const again = join(room, 'client-b');
  assert.deepEqual(await again.next(), { type: 'joined', peer: true });
  assert.deepEqual(await a.next(), { type: 'peer-joined' });
});

test('rejects malformed rooms', async () => {
  assert.equal(await closeCode(join('nope', 'client-a').socket), 4000);
});

test('a code passes one request and one answer, and works once', async () => {
  const host = open('/code');
  const { code } = await host.next();
  assert.match(code, /^\d{4}$/);
  const guest = open(`/code?join=${code}`);
  await once(guest.socket, 'open');
  guest.socket.send('"key"');
  assert.deepEqual(await host.next(), { type: 'request', data: '"key"' });
  assert.equal(await closeCode(open(`/code?join=${code}`).socket), 4004);
  host.socket.send('"answer"');
  assert.equal(await guest.next(), 'answer');
});

test('declining a code tells the other device', async () => {
  const host = open('/code');
  const { code } = await host.next();
  const guest = open(`/code?join=${code}`);
  await once(guest.socket, 'open');
  guest.socket.send('"key"');
  await host.next();
  host.socket.close();
  assert.equal(await closeCode(guest.socket), 4006);
});

test('guessing codes is cut off', async () => {
  for (let i = 0; i < 12; i++) await closeCode(open('/code?join=none').socket);
  const host = open('/code');
  const { code } = await host.next();
  assert.equal(await closeCode(open(`/code?join=${code}`).socket), 4005);
});

test('presence shows saved devices to each other, not to other tabs of the same one', async () => {
  const id = 'c'.repeat(32);
  const watch = (device: string) => open(`/presence?client=${device}`);
  const say = (w: ReturnType<typeof open>, calling: string | null) => w.socket.send(JSON.stringify({ ids: [id], calling }));
  const a = watch('device-a'), sameA = watch('device-a'), b = watch('device-b');
  await Promise.all([a, sameA, b].map(w => once(w.socket, 'open')));
  say(a, null);
  assert.deepEqual(await a.next(), { id, state: 'away' });
  say(sameA, null);
  assert.deepEqual([await a.next(), await sameA.next()], [{ id, state: 'away' }, { id, state: 'away' }]);
  say(b, id);
  assert.deepEqual([await a.next(), await b.next()], [{ id, state: 'calling' }, { id, state: 'here' }]);
  b.socket.close();
  assert.deepEqual(await a.next(), { id, state: 'away' });
});

test('an unreadable address closes only that socket', async () => {
  const raw = connect(port, 'localhost');
  await once(raw, 'connect');
  raw.write('GET //[ HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' +
    'Sec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n');
  raw.resume();
  await once(raw, 'close');
  assert.deepEqual(await join('f'.repeat(32), 'client-a').next(), { type: 'joined', peer: false });
});
