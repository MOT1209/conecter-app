import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { WebSocket } from 'ws';
import { attachSignaling } from '../server/signaling.ts';

const http = createServer();
const wss = attachSignaling(http);
await once(http.listen(0), 'listening');
const { port } = http.address() as AddressInfo;
after(() => { wss.clients.forEach(c => c.terminate()); wss.close(); http.close(); });

function join(room: string, client: string) {
  const socket = new WebSocket(`ws://localhost:${port}/signal?room=${room}&client=${client}`);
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
