import {
  Frames, FRAME, bytesIn, frames, memoryStore, type Kept, type Run, type Sink, type Store,
} from './storage.ts';

/**
 * File transfer. Control messages are JSON strings on the main channel; file bytes
 * are frames of [transfer id: u32][frame index: u32][data] on any channel.
 *
 * Nothing is sent until the receiver accepts, by saying which frames it already
 * has. That is also how a transfer resumes: after a lost connection, after the
 * receiver's page was closed, or when a sender picks the same file again.
 *
 * Short texts travel whole inside a control message and need no acceptance.
 */
export type Status = 'offered' | 'queued' | 'active' | 'paused' | 'done' | 'declined' | 'cancelled' | 'failed';

export interface Transfer {
  key: string;
  id: number;
  direction: 'out' | 'in';
  name: string;
  size: number;
  type: string;
  bytes: number;
  speed: number;
  status: Status;
  /** Set when this is a text rather than a file. */
  text?: string;
  /** Why it failed, when known. */
  reason?: 'space' | 'other';
  /** Set when the received file outlives the page. */
  kept?: string;
  /** Received content, once complete. */
  blob?: Blob;
  url?: string;
}

interface Outgoing extends Transfer { file?: File; print?: Promise<string>; todo: Run[] }
interface Incoming extends Transfer {
  origin: string; print: string; from?: Kept; sink?: Promise<Sink>; open?: Sink; frames?: Frames;
  /** When a frame last arrived, once the sender says it sent everything. */
  sentAll: boolean; heard: number;
}
interface Offer { id: number; name: string; size: number; type: string; print: string }

type Control =
  | { t: 'offer'; origin: string; files: Offer[] }
  | { t: 'text'; origin: string; id: number; text: string }
  | { t: 'accept'; id: number; have: Run[] }
  | { t: 'sent'; id: number }
  | { t: 'cancel'; id: number; by: 'sender' | 'receiver' }
  | { t: 'done'; id: number };

/** The parts of RTCDataChannel this needs. */
export interface Channel extends EventTarget {
  readonly readyState: string;
  readonly bufferedAmount: number;
  bufferedAmountLowThreshold: number;
  send(data: string | ArrayBuffer): void;
}

const HEADER = 8;
const READ_FRAMES = 16;
/** Shared by the channels, so that a slow line never queues more than this. */
const BUFFER_HIGH = 4 * 1024 * 1024;
/** Runs that fit in one message. Leaving some out only means sending them again. */
const MAX_RUNS = 2000;
/** Ask again for missing frames after this long without any. */
const STALL_MS = 10_000;
const MAX_OFFER = 1000;
/** Longer texts go as a file: one message has to stay well under 64 KB. */
const MAX_TEXT = 10_000;
const FINISHED: Status[] = ['done', 'declined', 'cancelled', 'failed'];
export const isFinished = (t: Transfer) => FINISHED.includes(t.status);

export class Transfers {
  private readonly origin = crypto.randomUUID();
  private readonly out = new Map<number, Outgoing>();
  private readonly in = new Map<string, Incoming>();
  private order: Transfer[] = [];
  private channel: Channel | null = null;
  private lanes: () => Channel[] = () => [];
  private sending: Outgoing | null = null;
  private watch?: ReturnType<typeof setInterval>;
  private peerOrigin = '';
  private nextId = 1;
  private pumping = false;
  private meters = new Map<string, { at: number; bytes: number }>();
  private readonly onChange: () => void;
  private readonly store: Store;
  private readonly stallMs: number;

  constructor(onChange: () => void, store: Store = memoryStore, stallMs = STALL_MS) {
    this.onChange = onChange;
    this.store = store;
    this.stallMs = stallMs;
  }

  /** A fresh snapshot, newest last. */
  list(): Transfer[] { return this.order.map(t => ({ ...t })); }

  /** `lanes` are extra channels for bytes; without any open, the main one carries them. */
  attach(channel: Channel, lanes: () => Channel[] = () => []) {
    this.channel = channel;
    this.lanes = lanes;
    clearInterval(this.watch);
    this.watch = setInterval(() => this.askAgain(), this.stallMs / 4);
    void this.offer([...this.out.values()].filter(t => !isFinished(t)));
  }

  detach() {
    this.channel = null;
    clearInterval(this.watch);
    for (const t of this.order) {
      if (t.status === 'active' || t.status === 'queued') this.set(t, 'paused');
    }
    this.onChange();
  }

  /** Returns the key of each. */
  add(items: Iterable<File | string>): string[] {
    const added = [...items].map(item => {
      const id = this.nextId++;
      const base = { key: `out:${id}`, id, direction: 'out', bytes: 0, speed: 0, status: 'offered', todo: [] as Run[] } as const;
      const file = typeof item === 'string' && item.length > MAX_TEXT
        ? new File([item], 'text.txt', { type: 'text/plain' }) : item;
      const t: Outgoing = typeof file === 'string'
        ? { ...base, name: '', size: 0, type: '', text: file }
        : { ...base, name: file.name, size: file.size, type: file.type, file };
      this.out.set(id, t);
      this.order.push(t);
      return t;
    });
    void this.offer(added);
    this.onChange();
    return added.map(t => t.key);
  }

  /** What the other side has not received yet, to send it elsewhere. */
  unsent(): (File | string)[] {
    return [...this.out.values()].filter(t => !isFinished(t)).map(t => t.file ?? t.text!);
  }

  accept(key: string) {
    const t = this.in.get(key);
    if (!t || t.status !== 'offered' || !this.channel) return;
    void this.start(t);
    this.onChange();
  }

  /** Decline an offer, or stop a transfer from either side. */
  cancel(key: string) {
    const t = this.order.find(x => x.key === key);
    if (!t || isFinished(t)) return;
    const wasOffer = t.direction === 'in' && t.status === 'offered';
    this.set(t, wasOffer ? 'declined' : 'cancelled');
    this.send({ t: 'cancel', id: t.id, by: t.direction === 'out' ? 'sender' : 'receiver' });
    this.onChange();
  }

  dispose() {
    this.channel = null;
    clearInterval(this.watch);
    for (const t of this.in.values()) if (!isFinished(t)) t.open?.close();
    for (const t of this.order) if (t.url) URL.revokeObjectURL(t.url);
    this.order = [];
  }

  receive(data: string | ArrayBuffer) {
    if (typeof data === 'string') this.onControl(JSON.parse(data) as Control);
    else this.onFrame(data);
  }

  // ── Control ────────────────────────────────────────────────────────────────

  private onControl(message: Control) {
    switch (message.t) {
      case 'offer': this.onOffer(message.origin, message.files); break;
      case 'text': this.onText(message.origin, message.id, message.text); break;
      case 'accept': {
        const t = this.out.get(message.id);
        if (!t?.file || isFinished(t)) break;
        t.todo = new Frames(t.size, Array.isArray(message.have) ? message.have : []).missing();
        t.bytes = t.size - bytesIn(t.todo, t.size);
        if (this.sending === t) break; // carries on with the new list
        this.set(t, 'queued');
        void this.pump();
        break;
      }
      case 'sent': {
        const t = this.incoming(message.id);
        if (t) { t.sentAll = true; t.heard = Date.now(); }
        break;
      }
      case 'cancel': {
        const t = message.by === 'receiver' ? this.out.get(message.id) : this.incoming(message.id);
        if (!t || isFinished(t)) break;
        this.set(t, message.by === 'receiver' && t.bytes === 0 ? 'declined' : 'cancelled');
        break;
      }
      case 'done': {
        const t = this.out.get(message.id);
        // Only the receiver knows the file really arrived.
        if (t && !isFinished(t)) { t.bytes = t.size; this.set(t, 'done'); }
        break;
      }
    }
    this.onChange();
  }

  private onOffer(origin: string, files: Offer[]) {
    if (typeof origin !== 'string' || !Array.isArray(files) || files.length > MAX_OFFER) return;
    this.meet(origin);
    for (const file of files) {
      if (!Number.isSafeInteger(file.id) || !Number.isSafeInteger(file.size) || file.size < 0) continue;
      const known = this.incoming(file.id);
      if (known) {
        if (known.status === 'paused') {
          void this.start(known);
        } else if (known.status === 'done') {
          this.send({ t: 'done', id: known.id });
        } else if (isFinished(known)) {
          this.send({ t: 'cancel', id: known.id, by: 'receiver' });
        }
        continue;
      }
      const t: Incoming = {
        key: `in:${origin}:${file.id}`, id: file.id, direction: 'in', origin,
        name: String(file.name).slice(0, 255) || 'file', size: file.size, type: String(file.type),
        bytes: 0, speed: 0, status: 'offered', print: String(file.print ?? ''), sentAll: false, heard: 0,
      };
      this.in.set(t.key, t);
      this.order.push(t);
      this.recall(t);
    }
  }

  /** Look for what an earlier page, or an earlier offer, left of this file. */
  private recall(t: Incoming) {
    const kept = this.store.list();
    // The sender's page is still the same one, so this was accepted before.
    const same = kept.find(k => k.origin === t.origin && k.id === t.id && k.size === t.size);
    if (same?.done) {
      this.set(t, 'active');
      this.store.file(same.key).then(blob => this.complete(t, blob, same.key), () => { this.set(t, 'offered'); this.onChange(); });
      return;
    }
    t.from = same ?? kept.find(k => !k.done && t.print !== '' && k.print === t.print && k.size === t.size);
    if (!t.from) return;
    t.bytes = bytesIn(t.from.have, t.size);
    this.order = this.order.filter(old => old === t || old.kept !== t.from!.key);
    if (same) void this.start(t);
  }

  /** Begin or continue receiving. */
  private async start(t: Incoming) {
    const { channel } = this;
    this.set(t, 'active');
    t.sentAll = false;
    try {
      t.sink ??= this.store.open({
        origin: t.origin, id: t.id, name: t.name, size: t.size, type: t.type, print: t.print,
      }, t.from);
      const sink = await t.sink;
      if (!t.open) {
        t.open = sink;
        t.kept = sink.key;
        t.frames = new Frames(t.size, sink.have);
        t.bytes = bytesIn(t.frames.runs(), t.size);
        sink.onerror = reason => this.fail(t, reason);
        if (isFinished(t)) { sink.discard(); return; } // cancelled meanwhile
      }
    } catch (error) {
      this.fail(t, error === 'space' ? 'space' : 'other');
      return;
    }
    if (this.channel !== channel || t.status !== 'active') return;
    if (t.frames!.count === t.frames!.total) void this.finish(t);
    else this.request(t);
    this.onChange();
  }

  private request(t: Incoming) {
    this.send({ t: 'accept', id: t.id, have: t.frames!.runs().slice(0, MAX_RUNS) });
  }

  /** Frames on a lane that broke are lost, while the rest goes on. */
  private askAgain() {
    for (const t of this.in.values()) {
      if (t.status !== 'active' || !t.sentAll || !t.frames || Date.now() - t.heard < this.stallMs) continue;
      if (t.frames.count === t.frames.total) continue;
      t.sentAll = false;
      this.request(t);
    }
  }

  private onText(origin: string, id: number, text: string) {
    if (typeof origin !== 'string' || !Number.isSafeInteger(id) || typeof text !== 'string') return;
    this.meet(origin);
    if (!this.incoming(id)) {
      const t: Incoming = {
        key: `in:${origin}:${id}`, id, direction: 'in', origin, name: '', size: 0, type: '',
        text: text.slice(0, MAX_TEXT), bytes: 0, speed: 0, status: 'done', print: '', sentAll: false, heard: 0,
      };
      this.in.set(t.key, t);
      this.order.push(t);
    }
    this.send({ t: 'done', id });
  }

  private meet(origin: string) {
    if (origin === this.peerOrigin) return;
    // A different page is on the other end: what the old one was sending is gone.
    // On disk its part stays, in case the same file is offered again.
    for (const t of this.in.values()) if (!isFinished(t)) { this.set(t, 'failed'); t.open?.close(); }
    this.peerOrigin = origin;
  }

  private incoming(id: number) { return this.in.get(`in:${this.peerOrigin}:${id}`); }

  private async offer(items: Outgoing[]) {
    const { channel } = this;
    if (!channel) return;
    for (const { id, text } of items) {
      if (text !== undefined) this.send({ t: 'text', origin: this.origin, id, text });
    }
    const files = items.filter(t => t.file);
    for (let i = 0; i < files.length; i += 100) {
      const batch = await Promise.all(files.slice(i, i + 100).map(async t => {
        t.print ??= fingerprint(t.file!).catch(() => ''); // unreadable: sending will say so
        return { id: t.id, name: t.name, size: t.size, type: t.type, print: await t.print, t };
      }));
      if (this.channel !== channel) return;
      this.send({
        t: 'offer', origin: this.origin,
        files: batch.filter(({ t }) => !isFinished(t)).map(({ t: _, ...offer }) => offer),
      });
    }
  }

  private send(message: Control) {
    if (this.channel?.readyState === 'open') this.channel.send(JSON.stringify(message));
  }

  // ── Bytes ──────────────────────────────────────────────────────────────────

  private onFrame(frame: ArrayBuffer) {
    if (frame.byteLength <= HEADER) return;
    const view = new DataView(frame);
    const t = this.incoming(view.getUint32(0));
    if (!t || t.status !== 'active' || !t.open || !t.frames) return; // still in flight when it was cancelled
    const index = view.getUint32(4);
    const length = frame.byteLength - HEADER;
    if (index >= t.frames.total || length !== Math.min(FRAME, t.size - index * FRAME)) {
      this.fail(t, 'other');
      return;
    }
    t.heard = Date.now();
    if (t.frames.has(index)) return;
    t.frames.add(index);
    t.open.write(index, frame.slice(HEADER));
    this.progress(t, t.bytes + length);
    if (t.frames.count === t.frames.total) void this.finish(t);
    this.onChange();
  }

  private async finish(t: Incoming) {
    try {
      this.complete(t, await t.open!.finish(), t.open!.key);
    } catch (error) {
      this.fail(t, error === 'space' ? 'space' : 'other');
    }
  }

  private complete(t: Incoming, blob: Blob, kept?: string) {
    if (isFinished(t)) { t.open?.discard(); return; } // cancelled at the last moment
    t.blob = blob;
    t.url = URL.createObjectURL(blob);
    t.bytes = t.size;
    t.kept = kept;
    this.set(t, 'done');
    this.send({ t: 'done', id: t.id });
    this.onChange();
  }

  private fail(t: Incoming, reason: 'space' | 'other') {
    if (isFinished(t)) return;
    t.reason = reason;
    this.set(t, 'failed');
    t.open?.discard();
    this.send({ t: 'cancel', id: t.id, by: 'receiver' });
    this.onChange();
  }

  /** Send accepted files one after another. */
  private async pump() {
    if (this.pumping) return;
    this.pumping = true;
    try {
      for (;;) {
        const next = [...this.out.values()].find(t => t.status === 'queued');
        if (!next || !this.channel) return;
        this.set(next, 'active');
        try {
          await this.sendFile(next, next.file!, this.channel);
        } catch (error) {
          console.error('[transfer]', error);
          // Unreadable file (moved, or revoked by the OS) — not a lost connection.
          if (this.channel && next.status === 'active') {
            this.set(next, 'failed');
            this.send({ t: 'cancel', id: next.id, by: 'sender' });
            this.onChange();
          }
        }
      }
    } finally {
      this.pumping = false;
    }
  }

  private async sendFile(t: Outgoing, file: File, channel: Channel) {
    const live = () => this.channel === channel && channel.readyState === 'open' && t.status === 'active';
    const read = ([start, end]: Run) => file.slice(start * FRAME, Math.min(end * FRAME, t.size)).arrayBuffer();
    this.sending = t;
    try {
      // The next block is read while this one leaves.
      let next = this.take(t);
      let block = next && read(next);
      while (next && live()) {
        const { todo } = t;
        const [start, end] = next;
        const data = await block!;
        next = this.take(t);
        block = next && read(next);
        block?.catch(() => {}); // reported when it is awaited
        for (let index = start; index < end; index++) {
          const via = await this.room(channel);
          if (!live()) return;
          if (t.todo !== todo) break; // the receiver asked for something else
          const body = new Uint8Array(data, (index - start) * FRAME, Math.min(FRAME, data.byteLength - (index - start) * FRAME));
          const frame = new Uint8Array(HEADER + body.byteLength);
          const view = new DataView(frame.buffer);
          view.setUint32(0, t.id);
          view.setUint32(4, index);
          frame.set(body, HEADER);
          via.send(frame.buffer);
          // What is still queued here has not left yet.
          const queued = this.pipes(channel).reduce((sum, c) => sum + c.bufferedAmount, 0);
          const left = bytesIn(t.todo, t.size) + (next ? bytesIn([next], t.size) : 0) + bytesIn([[index + 1, end]], t.size);
          this.progress(t, Math.max(t.bytes, t.size - left - queued));
          this.onChange();
        }
        if (t.todo !== todo) { next = this.take(t); block = next && read(next); }
      }
      if (live()) this.send({ t: 'sent', id: t.id });
    } finally {
      this.sending = null;
    }
  }

  /** The next few frames to send. */
  private take(t: Outgoing): Run | undefined {
    const run = t.todo[0];
    if (!run) return undefined;
    const end = Math.min(run[0] + READ_FRAMES, run[1]);
    const taken: Run = [run[0], end];
    if (end === run[1]) t.todo.shift(); else run[0] = end;
    return taken;
  }

  /** The channels that carry bytes: the main one stays free for messages. */
  private pipes(main: Channel): Channel[] {
    const lanes = this.lanes();
    return lanes.length ? lanes : [main];
  }

  /** Waits for a channel that can take a frame, preferring the emptiest. */
  private async room(main: Channel): Promise<Channel> {
    for (;;) {
      const pipes = this.pipes(main);
      const high = BUFFER_HIGH / pipes.length;
      const best = pipes.reduce((a, b) => (b.bufferedAmount < a.bufferedAmount ? b : a));
      if (best.bufferedAmount < high || main.readyState !== 'open') return best;
      for (const pipe of pipes) pipe.bufferedAmountLowThreshold = high / 2;
      await drained([main, ...pipes]);
    }
  }

  private progress(t: Transfer, bytes: number) {
    t.bytes = bytes;
    const now = performance.now();
    const meter = this.meters.get(t.key);
    if (!meter) { this.meters.set(t.key, { at: now, bytes }); return; }
    const seconds = (now - meter.at) / 1000;
    if (seconds < 0.5) return;
    const rate = (bytes - meter.bytes) / seconds;
    t.speed = t.speed ? t.speed * 0.6 + rate * 0.4 : rate;
    this.meters.set(t.key, { at: now, bytes });
  }

  private set(t: Transfer, status: Status) {
    t.status = status;
    if (status !== 'active') { t.speed = 0; this.meters.delete(t.key); }
    if (t.direction === 'in' && (status === 'cancelled' || status === 'declined')) (t as Incoming).open?.discard();
  }
}

/** Tells whether a file picked again is the same one, without reading all of it. */
async function fingerprint(file: File): Promise<string> {
  if (frames(file.size) < 16) return ''; // quicker to send again
  const SAMPLES = 16, LENGTH = 4096;
  const samples = Array.from({ length: SAMPLES }, (_, i) => {
    const at = Math.floor((file.size - LENGTH) * i / (SAMPLES - 1));
    return file.slice(at, at + LENGTH);
  });
  const digest = await crypto.subtle.digest('SHA-256', await new Blob(samples).arrayBuffer());
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
}

/** Resolves when any of the channels has room, or closes. */
function drained(channels: Channel[]): Promise<void> {
  return new Promise(resolve => {
    const done = () => {
      for (const c of channels) for (const e of ['bufferedamountlow', 'close']) c.removeEventListener(e, done);
      resolve();
    };
    for (const c of channels) for (const e of ['bufferedamountlow', 'close']) c.addEventListener(e, done);
    if (channels.some((c, i) => c.readyState !== 'open' || (i > 0 && c.bufferedAmount <= c.bufferedAmountLowThreshold))) done();
  });
}
