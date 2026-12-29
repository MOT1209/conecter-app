import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { attachSignaling } from '../server/signaling.ts';
import { Relay } from '../src/lib/relay.ts';
import { newSecret, openRoom } from '../src/lib/room.ts';

let server: Server;
let wss: ReturnType<typeof attachSignaling>;
before(async () => {
  server = createServer();
  wss = attachSignaling(server);
  await new Promise<void>(resolve => server.listen(0, resolve));
  Object.assign(globalThis, { location: { origin: `http://localhost:${(server.address() as AddressInfo).port}` } });
});
after(() => { wss.clients.forEach(c => c.terminate()); wss.close(); server.close(); });

const opened = (relay: Relay) => new Promise<void>(resolve => { relay.onopen = resolve; });

test('texts and bytes pass in order, encrypted, and closing reaches the other side', async () => {
  const room = await openRoom(newSecret());
  const [a, b] = [new Relay(room, 'device-aaaa', 'device-bbbb'), new Relay(room, 'device-bbbb', 'device-aaaa')];
  const raw: Buffer[] = [];
  await Promise.all([opened(a), opened(b)]);
  assert.ok(a.context.length > 100 && a.context === b.context);
  wss.clients.forEach(c => c.on('message', (data: Buffer) => raw.push(data)));

  const got: (string | ArrayBuffer)[] = [];
  const all = new Promise<void>(resolve => { b.onmessage = ({ data }) => { got.push(data); if (got.length === 101) resolve(); }; });
  a.send('مرحبا');
  for (let i = 0; i < 100; i++) a.send(new Uint8Array(60_000).fill(i).buffer);
  assert.ok(a.bufferedAmount > 0);
  await all;
  assert.equal(got[0], 'مرحبا');
  assert.ok(got.slice(1).every((data, i) => (data as ArrayBuffer).byteLength === 60_000 && new Uint8Array(data as ArrayBuffer)[59_999] === i));
  assert.ok(raw.length > 0 && !raw.some(data => data.includes('مرحبا')));

  const closed = new Promise<void>(resolve => { b.onclose = resolve; });
  a.close();
  await closed;
  assert.equal(b.readyState, 'closed');
});
