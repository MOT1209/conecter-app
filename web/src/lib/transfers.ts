/**
 * File transfer over one ordered data channel. Control messages are JSON
 * strings; file bytes are binary frames of [transfer id: u32][data].
 *
 * Nothing is sent until the receiver accepts. A transfer cut by a lost
 * connection resumes from the last received byte when the same page returns.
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
  /** Received content, once complete. */
  blob?: Blob;
  url?: string;
}

interface Outgoing extends Transfer { file?: File }
interface Incoming extends Transfer { origin: string; parts: BlobPart[]; pending: ArrayBuffer[]; pendingBytes: number }

type Control =
  | { t: 'offer'; origin: string; files: { id: number; name: string; size: number; type: string }[] }
  | { t: 'text'; origin: string; id: number; text: string }
  | { t: 'accept'; id: number; offset: number }
  | { t: 'cancel'; id: number; by: 'sender' | 'receiver' }
  | { t: 'done'; id: number };

/** The parts of RTCDataChannel this needs. */
export interface Channel extends EventTarget {
  readonly readyState: string;
  readonly bufferedAmount: number;
  bufferedAmountLowThreshold: number;
  send(data: string | ArrayBuffer): void;
}

const FRAME = 64 * 1024 - 4;
const READ_BLOCK = FRAME * 16;
const BUFFER_HIGH = 4 * 1024 * 1024;
/** Received frames are folded into a Blob this often, so the browser can move
 *  them out of memory instead of holding a whole video in RAM. */
const FOLD_BYTES = 16 * 1024 * 1024;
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
  private peerOrigin = '';
  private nextId = 1;
  private pumping = false;
  private meters = new Map<string, { at: number; bytes: number }>();
  private readonly onChange: () => void;

  constructor(onChange: () => void) { this.onChange = onChange; }

  /** A fresh snapshot, newest last. */
  list(): Transfer[] { return this.order.map(t => ({ ...t })); }

  attach(channel: Channel) {
    this.channel = channel;
    channel.bufferedAmountLowThreshold = BUFFER_HIGH / 4;
    this.offer([...this.out.values()].filter(t => !isFinished(t)));
  }

  detach() {
    this.channel = null;
    for (const t of this.order) {
      if (t.status === 'active' || t.status === 'queued') this.set(t, 'paused');
    }
    this.onChange();
  }

  add(items: Iterable<File | string>) {
    const added = [...items].map(item => {
      const id = this.nextId++;
      const base = { key: `out:${id}`, id, direction: 'out', bytes: 0, speed: 0, status: 'offered' } as const;
      const file = typeof item === 'string' && item.length > MAX_TEXT
        ? new File([item], 'text.txt', { type: 'text/plain' }) : item;
      const t: Outgoing = typeof file === 'string'
        ? { ...base, name: '', size: 0, type: '', text: file }
        : { ...base, name: file.name, size: file.size, type: file.type, file };
      this.out.set(id, t);
      this.order.push(t);
      return t;
    });
    this.offer(added);
    this.onChange();
  }

  /** What the other side has not received yet, to send it elsewhere. */
  unsent(): (File | string)[] {
    return [...this.out.values()].filter(t => !isFinished(t)).map(t => t.file ?? t.text!);
  }

  accept(key: string) {
    const t = this.in.get(key);
    if (!t || t.status !== 'offered' || !this.channel) return;
    this.set(t, 'active');
    this.send({ t: 'accept', id: t.id, offset: 0 });
    if (t.size === 0) this.finish(t);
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
        t.bytes = Math.min(Math.max(0, Number(message.offset) || 0), t.size);
        this.set(t, 'queued');
        void this.pump();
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

  private onOffer(origin: string, files: { id: number; name: string; size: number; type: string }[]) {
    if (typeof origin !== 'string' || !Array.isArray(files) || files.length > MAX_OFFER) return;
    this.meet(origin);
    for (const file of files) {
      if (!Number.isSafeInteger(file.id) || !Number.isSafeInteger(file.size) || file.size < 0) continue;
      const known = this.incoming(file.id);
      if (known) {
        if (known.status === 'paused') {
          this.set(known, 'active');
          this.send({ t: 'accept', id: known.id, offset: known.bytes });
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
        bytes: 0, speed: 0, status: 'offered', parts: [], pending: [], pendingBytes: 0,
      };
      this.in.set(t.key, t);
      this.order.push(t);
    }
  }

  private onText(origin: string, id: number, text: string) {
    if (typeof origin !== 'string' || !Number.isSafeInteger(id) || typeof text !== 'string') return;
    this.meet(origin);
    if (!this.incoming(id)) {
      const t: Incoming = {
        key: `in:${origin}:${id}`, id, direction: 'in', origin, name: '', size: 0, type: '',
        text: text.slice(0, MAX_TEXT), bytes: 0, speed: 0, status: 'done', parts: [], pending: [], pendingBytes: 0,
      };
      this.in.set(t.key, t);
      this.order.push(t);
    }
    this.send({ t: 'done', id });
  }

  private meet(origin: string) {
    if (origin === this.peerOrigin) return;
    // A different page is on the other end: what the old one was sending is gone.
    for (const t of this.in.values()) if (!isFinished(t)) this.set(t, 'failed');
    this.peerOrigin = origin;
  }

  private incoming(id: number) { return this.in.get(`in:${this.peerOrigin}:${id}`); }

  private offer(items: Outgoing[]) {
    if (!this.channel) return;
    for (const { id, text } of items) {
      if (text !== undefined) this.send({ t: 'text', origin: this.origin, id, text });
    }
    const files = items.filter(t => t.file);
    for (let i = 0; i < files.length; i += 100) {
      this.send({
        t: 'offer', origin: this.origin,
        files: files.slice(i, i + 100).map(({ id, name, size, type }) => ({ id, name, size, type })),
      });
    }
  }

  private send(message: Control) {
    if (this.channel?.readyState === 'open') this.channel.send(JSON.stringify(message));
  }

  // ── Bytes ──────────────────────────────────────────────────────────────────

  private onFrame(frame: ArrayBuffer) {
    if (frame.byteLength < 4) return;
    const t = this.incoming(new DataView(frame).getUint32(0));
    if (!t || t.status !== 'active') return; // still in flight when it was cancelled
    const data = frame.slice(4);
    if (t.bytes + data.byteLength > t.size) {
      this.set(t, 'failed');
      this.send({ t: 'cancel', id: t.id, by: 'receiver' });
      this.onChange();
      return;
    }
    t.pending.push(data);
    t.pendingBytes += data.byteLength;
    if (t.pendingBytes >= FOLD_BYTES) this.fold(t);
    this.progress(t, t.bytes + data.byteLength);
    if (t.bytes === t.size) this.finish(t);
    this.onChange();
  }

  private fold(t: Incoming) {
    t.parts.push(new Blob(t.pending));
    t.pending = [];
    t.pendingBytes = 0;
  }

  private finish(t: Incoming) {
    this.fold(t);
    t.blob = new Blob(t.parts, { type: t.type });
    t.url = URL.createObjectURL(t.blob);
    t.parts = [];
    this.set(t, 'done');
    this.send({ t: 'done', id: t.id });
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
    let offset = t.bytes;
    while (offset < t.size && live()) {
      const block = await file.slice(offset, offset + READ_BLOCK).arrayBuffer();
      for (let i = 0; i < block.byteLength; i += FRAME) {
        if (channel.bufferedAmount > BUFFER_HIGH) await drained(channel);
        if (!live()) return;
        const data = new Uint8Array(block, i, Math.min(FRAME, block.byteLength - i));
        const frame = new Uint8Array(4 + data.byteLength);
        new DataView(frame.buffer).setUint32(0, t.id);
        frame.set(data, 4);
        channel.send(frame.buffer);
        offset += data.byteLength;
        // What is still buffered here has not left yet.
        this.progress(t, Math.max(t.bytes, offset - channel.bufferedAmount));
        this.onChange();
      }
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
    if (isFinished(t) && t.direction === 'in' && status !== 'done') {
      Object.assign(t, { parts: [], pending: [], pendingBytes: 0 }); // free the partial file
    }
  }
}

function drained(channel: Channel): Promise<void> {
  return new Promise(resolve => {
    const finish = () => {
      channel.removeEventListener('bufferedamountlow', finish);
      channel.removeEventListener('close', finish);
      resolve();
    };
    channel.addEventListener('bufferedamountlow', finish);
    channel.addEventListener('close', finish);
    if (channel.readyState !== 'open' || channel.bufferedAmount <= channel.bufferedAmountLowThreshold) finish();
  });
}
