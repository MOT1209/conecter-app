import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isSecret, newSecret, openRoom } from '../src/lib/room.ts';

test('both holders of a link derive the same room and read each other', async () => {
  const secret = newSecret();
  assert.ok(isSecret(secret));
  const [a, b] = await Promise.all([openRoom(secret), openRoom(secret)]);
  assert.equal(a.id, b.id);
  assert.match(a.id, /^[0-9a-f]{32}$/);
  assert.deepEqual(await b.open(await a.seal({ hello: 'مرحبا' })), { hello: 'مرحبا' });
});

test('another link cannot read, and tampering is detected', async () => {
  const [a, other] = await Promise.all([openRoom(newSecret()), openRoom(newSecret())]);
  assert.notEqual(a.id, other.id);
  const sealed = await a.seal({ x: 1 });
  assert.equal(await other.open(sealed), null);
  const flipped = sealed.slice(0, -4) + (sealed.at(-4) === 'A' ? 'B' : 'A') + sealed.slice(-3);
  assert.equal(await a.open(flipped), null);
  assert.equal(await a.open('garbage'), null);
});
