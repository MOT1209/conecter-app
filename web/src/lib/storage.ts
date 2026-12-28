/**
 * Where received bytes go. Files are cut into frames of FRAME bytes, which may
 * arrive in any order; `have` lists the frames already kept, as [start, end) runs.
 */
export const FRAME = 60 * 1024;
export type Run = [start: number, end: number];

export interface Meta { origin: string; id: number; name: string; size: number; type: string; print: string }

/** A file kept on this device, complete or not, that outlives the page. */
export interface Kept extends Meta { key: string; have: Run[]; done: boolean; saved: boolean; at: number }

export interface Sink {
  /** Set when the file outlives the page. */
  key?: string;
  have: Run[];
  onerror?: (error: 'space' | 'other') => void;
  write(index: number, data: ArrayBuffer): void;
  finish(): Promise<Blob>;
  /** Stop, but keep what arrived if it can outlive the page. */
  close(): void;
  discard(): void;
}

export interface Store {
  list(): Kept[];
  /** Continues `from` when given. Rejects with 'space' when it cannot fit. */
  open(meta: Meta, from?: Kept): Promise<Sink>;
  file(key: string): Promise<Blob>;
}

export const frames = (size: number) => Math.ceil(size / FRAME);

export class Frames {
  readonly total: number;
  count = 0;
  private readonly bits: Uint8Array;

  constructor(size: number, have: Run[] = []) {
    this.total = frames(size);
    this.bits = new Uint8Array(this.total);
    for (const [start, end] of have) for (let i = Math.max(0, start); i < Math.min(end, this.total); i++) this.add(i);
  }

  has(index: number) { return this.bits[index] === 1; }
  add(index: number) { if (!this.has(index)) { this.bits[index] = 1; this.count++; } }
  runs(): Run[] { return this.collect(1); }
  missing(): Run[] { return this.collect(0); }

  private collect(value: number): Run[] {
    const runs: Run[] = [];
    for (let i = 0; i < this.total;) {
      const start = this.bits.indexOf(value, i);
      if (start < 0) break;
      const next = this.bits.indexOf(1 - value, start);
      i = next < 0 ? this.total : next;
      runs.push([start, i]);
    }
    return runs;
  }
}

/** Bytes covered by runs of a file; only its last frame is short. */
export const bytesIn = (runs: Run[], size: number) =>
  runs.reduce((sum, [start, end]) => sum + Math.min(end * FRAME, size) - start * FRAME, 0);

/** Received frames are folded into Blobs, which the browser can move out of
 *  memory, instead of holding everything in RAM. */
const FOLD = 256;

export class MemorySink implements Sink {
  have: Run[] = [];
  private readonly type: string;
  private readonly total: number;
  private groups: { parts: (ArrayBuffer | undefined)[]; count: number; blob?: Blob }[] = [];

  constructor(meta: Meta) { this.type = meta.type; this.total = frames(meta.size); }

  write(index: number, data: ArrayBuffer) {
    const at = Math.floor(index / FOLD);
    const group = this.groups[at] ??= { parts: [], count: 0 };
    group.parts[index % FOLD] = data;
    if (++group.count === Math.min(FOLD, this.total - at * FOLD)) {
      group.blob = new Blob(group.parts as ArrayBuffer[]);
      group.parts = [];
    }
  }

  async finish() { return new Blob(this.groups.map(g => g.blob!), { type: this.type }); }
  close() { this.discard(); }
  discard() { this.groups = []; }
}

export const memoryStore: Store = {
  list: () => [],
  open: async meta => new MemorySink(meta),
  file: () => Promise.reject(new Error('not kept')),
};
