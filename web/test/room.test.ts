import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatSecret, newSecret, openRoom, parseSecret } from '../src/lib/room.ts';

test('both holders of a link derive the same room and read each other', async () => {
  const secret = newSecret();
  assert.equal(parseSecret(secret), secret);
  const [a, b] = await Promise.all([openRoom(secret), openRoom(secret)]);
  assert.equal(a.id, b.id);
  assert.match(a.id, /^[0-9a-f]{32}$/);
  assert.deepEqual(await b.open(await a.seal({ hello: 'مرحبا' })), { hello: 'مرحبا' });
});

test('codes are read the way people type them', () => {
  assert.equal(parseSecret(' ab1oz-٣4567 '), 'AB10Z34567');
  assert.equal(parseSecret(formatSecret('AB10Z34567')), 'AB10Z34567');
  for (const bad of ['', 'AB10Z', 'AB10Z345678', 'AB10Z3456U']) assert.equal(parseSecret(bad), null);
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
