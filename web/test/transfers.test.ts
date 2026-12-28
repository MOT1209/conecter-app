import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Transfers, type Channel } from '../src/lib/transfers.ts';

/** In-memory pair of channels; `limit` cuts the connection after N messages. */
function connect(a: Transfers, b: Transfers, limit = Infinity) {
  let open = true;
  let count = 0;
  const ends: End[] = [];
  const cut = () => {
    if (!open) return;
    open = false;
    a.detach(); b.detach();
    ends.forEach(e => e.dispatchEvent(new Event('close')));
  };
  class End extends EventTarget implements Channel {
    bufferedAmount = 0;
    bufferedAmountLowThreshold = 0;
    private to: Transfers;
    constructor(to: Transfers) { super(); this.to = to; }
    get readyState() { return open ? 'open' : 'closed'; }
    send(data: string | ArrayBuffer) {
      if (++count > limit) { queueMicrotask(cut); return; }
      queueMicrotask(() => { if (open) this.to.receive(data); });
    }
  }
  ends.push(new End(b), new End(a));
  a.attach(ends[0]); b.attach(ends[1]);
  return cut;
}

const settle = () => new Promise(resolve => setTimeout(resolve, 100));
const bytes = (n: number) => Uint8Array.from({ length: n }, (_, i) => (i * 31 + (i >> 8)) & 255);
const content = async (t: { blob?: Blob }) => new Uint8Array(await t.blob!.arrayBuffer());

test('nothing moves before the receiver accepts, then it arrives intact', async () => {
  const a = new Transfers(() => {}), b = new Transfers(() => {});
  connect(a, b);
  const data = bytes(3_000_000);
  a.add([new File([data], 'فيديو.mp4', { type: 'video/mp4' }), new File([], 'empty.txt')]);
  await settle();
  const [video, empty] = b.list();
  assert.deepEqual([video.status, video.bytes, video.name], ['offered', 0, 'فيديو.mp4']);
  b.accept(video.key); b.accept(empty.key);
  await settle();
  assert.deepEqual(b.list().map(t => t.status), ['done', 'done']);
  assert.deepEqual(a.list().map(t => t.status), ['done', 'done']);
  assert.deepEqual(await content(b.list()[0]), data);
});

test('resumes after the connection drops', async () => {
  const a = new Transfers(() => {}), b = new Transfers(() => {});
  connect(a, b, 20);
  const data = bytes(3_000_000);
  a.add([new File([data], 'v')]);
  await settle();
  b.accept(b.list()[0].key);
  await settle();
  const partial = b.list()[0];
  assert.equal(partial.status, 'paused');
  assert.ok(partial.bytes > 0 && partial.bytes < data.length);
  connect(a, b);
  await settle();
  assert.equal(b.list().length, 1);
  assert.deepEqual([a.list()[0].status, b.list()[0].status], ['done', 'done']);
  assert.deepEqual(await content(b.list()[0]), data);
});

test('declining tells the sender', async () => {
  const a = new Transfers(() => {}), b = new Transfers(() => {});
  connect(a, b);
  a.add([new File(['x'], 'x')]);
  await settle();
  b.cancel(b.list()[0].key);
  await settle();
  assert.equal(a.list()[0].status, 'declined');
});

test('a sender that exceeds the declared size is refused', async () => {
  const b = new Transfers(() => {});
  b.attach(Object.assign(new EventTarget(), {
    readyState: 'open', bufferedAmount: 0, bufferedAmountLowThreshold: 0, send() {},
  }));
  b.receive(JSON.stringify({ t: 'offer', origin: 'o', files: [{ id: 1, name: 'n', size: 2, type: '' }] }));
  b.accept(b.list()[0].key);
  b.receive(new Uint8Array([0, 0, 0, 1, 9, 9, 9]).buffer);
  assert.equal(b.list()[0].status, 'failed');
});

test('a text arrives once without being accepted, even if sent before connecting', async () => {
  const a = new Transfers(() => {}), b = new Transfers(() => {});
  a.add(['مرحبا https://example.com', 'x'.repeat(20_000)]);
  const cut = connect(a, b);
  await settle();
  assert.equal(a.list()[0].status, 'done');
  assert.deepEqual([b.list()[0].text, b.list()[0].status], ['مرحبا https://example.com', 'done']);
  assert.deepEqual([b.list()[1].name, b.list()[1].status], ['text.txt', 'offered']); // too long: a file
  cut();
  connect(a, b);
  await settle();
  assert.equal(b.list().length, 2);
});
