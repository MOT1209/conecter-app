import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { Transfers, type Channel } from '../src/lib/transfers.ts';
import { FRAME, Frames, MemorySink, type Kept, type Store } from '../src/lib/storage.ts';

/** In-memory pair of channels; `limit` cuts the connection after N messages. */
const used = new Set<Transfers>();
afterEach(() => { for (const t of used) t.dispose(); used.clear(); });

function connect(a: Transfers, b: Transfers, limit = Infinity) {
  used.add(a).add(b);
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
  used.add(b);
  b.attach(Object.assign(new EventTarget(), {
    readyState: 'open', bufferedAmount: 0, bufferedAmountLowThreshold: 0, send() {},
  }));
  b.receive(JSON.stringify({ t: 'offer', origin: 'o', files: [{ id: 1, name: 'n', size: 2, type: '' }] }));
  b.accept(b.list()[0].key);
  await settle();
  b.receive(new Uint8Array([0, 0, 0, 1, 0, 0, 0, 0, 9, 9, 9]).buffer);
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

/** Byte channels to `to` with differing delays; the first loses everything. */
function lanes(to: Transfers, { broken = false } = {}) {
  return Array.from({ length: 4 }, (_, i) => Object.assign(new EventTarget(), {
    readyState: 'open', bufferedAmount: 0, bufferedAmountLowThreshold: 0,
    send(data: string | ArrayBuffer) {
      if (!(broken && i === 0)) setTimeout(() => to.receive(data), i * 7);
    },
  }));
}
/** Spreads frames evenly, as real buffers would. */
function rotate(channels: Channel[]) {
  let turn = 0;
  return () => { turn++; return channels.map((_, i) => channels[(i + turn) % channels.length]); };
}
const plain = () => Object.assign(new EventTarget(), {
  readyState: 'open', bufferedAmount: 0, bufferedAmountLowThreshold: 0, send(_: string | ArrayBuffer) {},
});

for (const broken of [false, true]) {
  test(`a file over several lanes arrives intact${broken ? ' when one loses its data' : ''}`, async () => {
    const a = new Transfers(() => {}), b = new Transfers(() => {}, undefined, 80);
    used.add(a).add(b);
    const [toB, toA] = [plain(), plain()];
    toB.send = data => queueMicrotask(() => b.receive(data));
    toA.send = data => queueMicrotask(() => a.receive(data));
    a.attach(toB, rotate(lanes(b, { broken })));
    b.attach(toA);
    const data = bytes(3_000_000);
    a.add([new File([data], 'v')]);
    await settle();
    b.accept(b.list()[0].key);
    for (let i = 0; i < 20 && b.list()[0].status !== 'done'; i++) await settle();
    assert.equal(b.list()[0].status, 'done');
    assert.deepEqual(await content(b.list()[0]), data);
  });
}

/** Keeps files between pages, like the disk does. */
function keeping(): Store {
  const kept = new Map<string, { kept: Kept; sink: MemorySink; frames: Frames }>();
  return {
    list: () => [...kept.values()].map(k => ({ ...k.kept, have: k.frames.runs() })),
    async open(meta, from) {
      const entry = (from && kept.get(from.key)) ?? {
        kept: { ...meta, key: `k${kept.size}`, have: [], done: false, saved: false, at: 0 },
        sink: new MemorySink(meta), frames: new Frames(meta.size),
      };
      kept.set(entry.kept.key, entry);
      return {
        key: entry.kept.key, have: entry.frames.runs(),
        write: (i, data) => { entry.frames.add(i); entry.sink.write(i, data); },
        finish: async () => { entry.kept.done = true; return entry.sink.finish(); },
        close() {}, discard() { kept.delete(entry.kept.key); },
      };
    },
    file: key => kept.get(key)!.sink.finish(),
  };
}

test('continues by itself when the receiver closed its page and came back', async () => {
  const store = keeping();
  const a = new Transfers(() => {}), b = new Transfers(() => {}, store);
  const cut = connect(a, b, 20);
  const data = bytes(3_000_000);
  a.add([new File([data], 'v')]);
  await settle();
  b.accept(b.list()[0].key);
  await settle();
  cut(); b.dispose();
  const c = new Transfers(() => {}, store);
  connect(a, c);
  await settle();
  assert.deepEqual([a.list()[0].status, c.list()[0].status], ['done', 'done']);
  assert.deepEqual(await content(c.list()[0]), data);

  // Complete but not saved when the page closed again: still there.
  const d = new Transfers(() => {}, store);
  assert.equal(store.list()[0].done, true);
  connect(a, d);
});

test('picking the same file again continues, after asking; another file does not', async () => {
  const store = keeping();
  const a = new Transfers(() => {}), b = new Transfers(() => {}, store);
  connect(a, b, 20);
  const data = bytes(3_000_000);
  a.add([new File([data], 'v')]);
  await settle();
  b.accept(b.list()[0].key);
  await settle();
  const had = b.list()[0].bytes;
  assert.ok(had > FRAME);

  const again = new Transfers(() => {});
  connect(again, b);
  const other = data.map(x => x ^ 1);
  again.add([new File([other], 'other'), new File([data], 'renamed')]);
  await settle();
  const offers = b.list().filter(t => t.status === 'offered');
  assert.deepEqual(offers.map(t => [t.name, t.bytes]), [['other', 0], ['renamed', had]]);
  assert.equal(b.list().length, 2, 'the interrupted row is replaced');
  b.accept(offers[1].key);
  await settle();
  assert.deepEqual(await content(b.list()[1]), data);
});
