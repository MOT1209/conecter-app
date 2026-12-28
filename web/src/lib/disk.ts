import type { Reply, Request } from './disk.worker.ts';
import { MemorySink, type Kept, type Sink, type Store } from './storage.ts';

/**
 * Keeps larger files in the browser's private folder (OPFS): they do not need to
 * fit in memory, and what arrived survives closing the page.
 */
const MIN_SIZE = 1024 * 1024;
/** Without that folder, as in some private windows, a file has to fit in memory. */
const MAX_IN_MEMORY = 1024 ** 3;
const DAY = 24 * 60 * 60_000;
const KEEP_MS = 7 * DAY;
/** A saved file may still be copying to the Downloads folder. */
const KEEP_SAVED_MS = 60 * 60_000;

let worker: Worker | undefined;
let kept = new Map<string, Kept>();
const sinks = new Map<string, DiskSink>();
const waiting = new Map<string, { resolve(): void; reject(error: string): void }>();

function post(request: Request, transfer: Transferable[] = []) {
  if (!worker) {
    worker = new Worker(new URL('./disk.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data: { key, op, error } }: MessageEvent<Reply>) => {
      const waiter = waiting.get(`${op} ${key}`);
      waiting.delete(`${op} ${key}`);
      if (error) {
        if (waiter) waiter.reject(error);
        else if (op === 'write') sinks.get(key)?.onerror?.(reason(error));
      } else waiter?.resolve();
    };
    worker.onerror = () => {
      for (const waiter of waiting.values()) waiter.reject('worker');
      waiting.clear();
      for (const sink of sinks.values()) sink.onerror?.('other');
    };
  }
  worker.postMessage(request, transfer);
}

const ask = (request: Request) => new Promise<void>((resolve, reject) => {
  waiting.set(`${request.op} ${request.op === 'open' ? request.kept.key : request.key}`, { resolve, reject });
  post(request);
});

const reason = (error: string) => (error === 'QuotaExceededError' ? 'space' : 'other');
const folder = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('wasl', { create: true });

class DiskSink implements Sink {
  readonly key: string;
  have: Kept['have'];
  onerror?: Sink['onerror'];
  private readonly file: Kept;

  constructor(file: Kept) {
    this.file = file;
    this.key = file.key;
    this.have = file.have;
    sinks.set(this.key, this);
  }

  write(index: number, data: ArrayBuffer) { post({ op: 'write', key: this.key, index, data }, [data]); }

  async finish() {
    await ask({ op: 'finish', key: this.key }).catch(error => { throw reason(error); });
    sinks.delete(this.key);
    this.file.done = true;
    return disk.file(this.key);
  }

  close() {
    sinks.delete(this.key);
    void ask({ op: 'close', key: this.key }).then(loadKept).catch(() => {});
  }

  discard() {
    sinks.delete(this.key);
    forget(this.key);
  }
}

export const disk: Store = {
  list: () => [...kept.values()],

  async open(meta, from) {
    if (meta.size >= MIN_SIZE) {
      // A kept file may be gone, or in use by another tab; then start over.
      if (from) {
        try {
          await ask({ op: 'open', kept: from, fresh: false });
          Object.assign(from, { origin: meta.origin, id: meta.id });
          return new DiskSink(from);
        } catch { /* below */ }
      }
      const file: Kept = { ...meta, key: crypto.randomUUID(), have: [], done: false, saved: false, at: Date.now() };
      try {
        const { quota = Infinity, usage = 0 } = await navigator.storage.estimate();
        if (meta.size > quota - usage) throw 'QuotaExceededError';
        await ask({ op: 'open', kept: file, fresh: true });
        kept.set(file.key, file);
        return new DiskSink(file);
      } catch (error) {
        forget(file.key);
        console.warn('[disk]', error);
        if (meta.size > MAX_IN_MEMORY) throw 'space';
      }
    }
    return new MemorySink(meta);
  },

  async file(key) {
    const file = await (await (await folder()).getFileHandle(`${key}.part`)).getFile();
    return file.slice(0, file.size, kept.get(key)?.type ?? '');
  },
};

export function forget(key: string) {
  kept.delete(key);
  void ask({ op: 'delete', key }).catch(() => {});
}

/** The user has the file now; the copy here goes later. */
export function markSaved(key: string) {
  const file = kept.get(key);
  if (!file) return;
  file.saved = true;
  void ask({ op: 'saved', key }).catch(() => {});
}

/** Reads what earlier visits left, dropping what is old. */
export async function loadKept(): Promise<void> {
  const found = new Map<string, Kept>();
  try {
    const dir = await folder();
    const entries = (dir as unknown as { values(): AsyncIterable<FileSystemFileHandle> }).values();
    const names: string[] = [];
    for await (const entry of entries) names.push(entry.name);
    for (const name of names) {
      const [key, ext] = name.split('.');
      if (sinks.has(key)) continue;
      try {
        const file = await (await dir.getFileHandle(name)).getFile();
        if (ext === 'json') {
          const entry = JSON.parse(await file.text()) as Kept;
          if (Date.now() - entry.at > (entry.saved ? KEEP_SAVED_MS : KEEP_MS)) forget(key);
          else found.set(key, entry);
        } else if (!names.includes(`${key}.json`) && Date.now() - file.lastModified > DAY) forget(key);
      } catch { /* being written by another tab */ }
    }
  } catch { /* no such folder in this browser: nothing is kept */ }
  for (const [key] of sinks) if (kept.has(key)) found.set(key, kept.get(key)!);
  kept = found;
}
