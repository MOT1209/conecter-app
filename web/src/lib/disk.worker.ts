import { Frames, FRAME, type Kept } from './storage.ts';

/**
 * Writes received files into the browser's private folder. For each file, KEY.part
 * holds the bytes and KEY.json what is known about it. A frame is listed there only
 * after its bytes were flushed, so a crash never leaves a hole that looks filled.
 */
export type Request =
  | { op: 'open'; kept: Kept; fresh: boolean }
  | { op: 'write'; key: string; index: number; data: ArrayBuffer }
  | { op: 'finish' | 'close' | 'delete' | 'saved'; key: string };
export interface Reply { key: string; op: Request['op']; error?: string }

/** Missing from the DOM typings, as only workers have it. */
interface Handle {
  write(data: BufferSource, options: { at: number }): number;
  truncate(size: number): void; flush(): void; close(): void;
}
interface Open { kept: Kept; frames: Frames; part: Handle; json: Handle; timer?: ReturnType<typeof setTimeout> }

const FLUSH_MS = 500;
const files = new Map<string, Open>();
const folder = navigator.storage.getDirectory().then(root => root.getDirectoryHandle('wasl', { create: true }));

async function handle(name: string): Promise<Handle> {
  const file = await (await folder).getFileHandle(name, { create: true });
  return (file as unknown as { createSyncAccessHandle(): Promise<Handle> }).createSyncAccessHandle();
}

async function describe(json: Handle, kept: Kept) {
  const bytes = new TextEncoder().encode(JSON.stringify(kept));
  json.write(bytes, { at: 0 });
  await json.truncate(bytes.byteLength);
  await json.flush();
}

async function flush(file: Open) {
  clearTimeout(file.timer);
  file.timer = undefined;
  await file.part.flush();
  await describe(file.json, { ...file.kept, have: file.frames.runs(), at: Date.now() });
}

async function close(key: string) {
  const file = files.get(key);
  if (!file) return;
  files.delete(key);
  clearTimeout(file.timer);
  await file.part.close();
  await file.json.close();
}

async function run(request: Request) {
  if (request.op === 'open') {
    const { kept } = request;
    const part = await handle(`${kept.key}.part`);
    let json: Handle | undefined;
    try {
      json = await handle(`${kept.key}.json`);
      const file: Open = { kept, frames: new Frames(kept.size, kept.have), part, json };
      if (request.fresh) await part.truncate(kept.size); // fails at once when it cannot fit
      await flush(file);
      files.set(kept.key, file);
    } catch (error) {
      await part.close();
      await json?.close();
      throw error;
    }
    return;
  }
  const { key } = request;
  const file = files.get(key);
  switch (request.op) {
    case 'write':
      if (!file) return;
      if (file.part.write(new Uint8Array(request.data), { at: request.index * FRAME }) !== request.data.byteLength) {
        throw new DOMException('short write', 'QuotaExceededError');
      }
      file.frames.add(request.index);
      // By timer, so that the last frames before an interruption count too.
      file.timer ??= setTimeout(() => {
        queue = queue.then(async () => {
          if (files.get(key) === file) await flush(file);
        }).catch(error => postMessage({ key, op: 'write', error: (error as Error).name } satisfies Reply));
      }, FLUSH_MS);
      return;
    case 'finish':
      if (!file) throw new Error('not open');
      if (file.frames.count !== file.frames.total) throw new Error('incomplete');
      file.kept.done = true;
      await flush(file);
      await close(key);
      return;
    case 'close':
      if (file) await flush(file);
      await close(key);
      return;
    case 'saved': {
      const name = `${key}.json`;
      const kept = JSON.parse(await (await (await (await folder).getFileHandle(name)).getFile()).text()) as Kept;
      const json = await handle(name);
      await describe(json, { ...kept, saved: true, at: Date.now() });
      await json.close();
      return;
    }
    case 'delete':
      await close(key);
      for (const ext of ['json', 'part']) await (await folder).removeEntry(`${key}.${ext}`).catch(() => {});
  }
}

let queue = Promise.resolve();
self.onmessage = (event: MessageEvent<Request>) => {
  const request = event.data;
  queue = queue.then(async () => {
    const key = request.op === 'open' ? request.kept.key : request.key;
    const reply = (error?: string) => postMessage({ key, op: request.op, error } satisfies Reply);
    try {
      await run(request);
      if (request.op !== 'write') reply();
    } catch (error) {
      reply((error as Error).name);
    }
  });
};
