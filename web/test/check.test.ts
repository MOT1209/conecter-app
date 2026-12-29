import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Check } from '../src/lib/check.ts';

/** Busy machines take a while, so wait for the pictures rather than for a time. */
async function shown(...sides: { seen: unknown[] }[]) {
  const end = Date.now() + 5000;
  while (Date.now() < end && !sides.every(side => side.seen.at(-1))) await new Promise(resolve => setTimeout(resolve, 5));
}
type Send = (data: string) => void;

function side() {
  const seen: (number[] | null)[] = [];
  return { check: new Check(code => seen.push(code)), seen };
}

test('both sides of one connection show the same pictures', async () => {
  const [a, b] = [side(), side()];
  const toB: Send = data => queueMicrotask(() => b.check.receive(data));
  const toA: Send = data => queueMicrotask(() => a.check.receive(data));
  a.check.attach(toB, 'keys');
  b.check.attach(toA, 'keys');
  await shown(a, b);
  const code = a.seen.at(-1);
  assert.equal(code?.length, 4);
  assert.ok(code.every(n => n >= 0 && n < 32));
  assert.deepEqual(b.seen.at(-1), code);
});

test('different keys give different pictures, and a changed number gives none', async () => {
  const [a, b] = [side(), side()];
  a.check.attach(data => queueMicrotask(() => b.check.receive(data)), 'keys with the attacker');
  b.check.attach(data => queueMicrotask(() => a.check.receive(data)), 'other keys with the attacker');
  await shown(a, b);
  assert.ok(a.seen.at(-1) && b.seen.at(-1));
  assert.notDeepEqual(a.seen.at(-1), b.seen.at(-1));

  const [c, d] = [side(), side()];
  const forge: Send = data => d.check.receive(data.replace(/"nonce":"../, '"nonce":"zz'));
  c.check.attach(data => queueMicrotask(() => forge(data)), 'keys');
  d.check.attach(data => queueMicrotask(() => c.check.receive(data)), 'keys');
  await shown(c); // d has the forged number by then
  await new Promise(resolve => setTimeout(resolve, 100));
  assert.equal(d.seen.at(-1), null);
});
