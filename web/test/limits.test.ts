// One address must not be able to use up the server for everybody.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { WebSocket } from 'ws';

process.env.RELAY_CLIENT_GB = String(1000 / 1024 ** 3); // 1000 bytes a day each
const { attachSignaling } = await import('../server/signaling.ts');

const http = createServer();
const wss = attachSignaling(http);
await once(http.listen(0), 'listening');
const { port } = http.address() as AddressInfo;
after(() => { wss.clients.forEach(c => c.terminate()); wss.close(); http.close(); });

const open = (path: string, ip: string) =>
  new WebSocket(`ws://localhost:${port}${path}`, { headers: { 'cf-connecting-ip': ip } });
const closeCode = async (socket: WebSocket) => (await once(socket, 'close'))[0];
const lobby = `/lobby?room=${'a'.repeat(32)}`;

test('one address holds only so many connections, and gets them back', async () => {
  const sockets = Array.from({ length: 60 }, (_, i) => open(`/signal?room=${String(i).padStart(32, '0')}&client=client-a`, '10.0.0.1'));
  await Promise.all(sockets.map(s => once(s, 'message')));
  assert.equal(await closeCode(open(lobby, '10.0.0.1')), 4003);
  const other = open('/code', '10.0.0.2');
  await once(other, 'message'); // others are not affected
  sockets[0].close();
  await once(sockets[0], 'close');
  await new Promise(resolve => setTimeout(resolve, 50));
  await once(open('/code', '10.0.0.1'), 'message');
});

test('one address opens only so many connections a minute', async () => {
  for (let i = 0; i < 300; i++) {
    const socket = open('/code', '10.0.1.1');
    await once(socket, 'message');
    socket.close();
    await once(socket, 'close');
  }
  assert.equal(await closeCode(open('/code', '10.0.1.1')), 4003);
});

test('one address relays only its share of the day', async () => {
  const relay = (pair: string, side: number) => open(`/relay?room=${'b'.repeat(32)}&pair=${pair}`, `10.0.2.${side}`);
  const pairUp = async (pair: string) => {
    const a = relay(pair, 1);
    await once(a, 'open');
    const b = relay(pair, 2);
    await Promise.all([once(a, 'message'), once(b, 'message')]); // ready
    return [a, b];
  };
  const [a, b] = await pairUp('pair-one');
  a.send(Buffer.alloc(800));
  await once(b, 'message');
  a.send(Buffer.alloc(800));
  assert.equal(await closeCode(a), 4010);
  // Spent for that address, not for the others.
  assert.equal(await closeCode(relay('pair-two', 1)), 4010);
  const c = relay('pair-three', 3);
  await once(c, 'open');
  const d = relay('pair-three', 4);
  await Promise.all([once(c, 'message'), once(d, 'message')]);
});
