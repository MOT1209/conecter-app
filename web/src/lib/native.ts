/**
 * The Wasl Android app shows this site inside itself and provides
 * `window.waslApp` for what a page cannot do there (WebBridge.kt).
 */
interface Bridge { postMessage(message: string): void; onmessage: ((event: MessageEvent<string>) => void) | null }
const bridge = (window as unknown as { waslApp?: Bridge }).waslApp;

export const inApp = bridge !== undefined;

// The Windows app opens the site with ?app=windows; it needs no bridge.
if (new URLSearchParams(location.search).get('app') === 'windows') sessionStorage.setItem('wasl-app', '1');
/** Shown inside one of our apps, so there is no point in advertising them. */
export const embedded = inApp || sessionStorage.getItem('wasl-app') === '1';

/** What another app shared to Wasl; the app serves the files on our own origin. */
interface Shared { text?: string; files: { url: string; name: string; type: string }[] }
let onShared: ((items: (File | string)[]) => void) | null = null;
async function receive({ text, files }: Shared) {
  const items: (File | string)[] = await Promise.all(files.map(async ({ url, name, type }) => {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`shared file: ${response.status}`);
    return new File([await response.blob()], name, { type });
  }));
  if (text) items.push(text);
  if (items.length) onShared?.(items);
}

const waiting = new Map<string, (error?: string) => void>();
if (bridge) {
  bridge.onmessage = event => {
    const { id, error, shared } = JSON.parse(event.data) as { id?: string; error?: string; shared?: Shared };
    if (shared) void receive(shared).catch(console.error);
    else waiting.get(id!)?.(error);
  };
}

const ask = (message: { id: string; op: string; [key: string]: string }) => new Promise<void>((resolve, reject) => {
  waiting.set(message.id, error => {
    waiting.delete(message.id);
    if (error) reject(new Error(error)); else resolve();
  });
  bridge!.postMessage(JSON.stringify(message));
});

const base64 = (blob: Blob) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve((reader.result as string).split(',')[1] ?? '');
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(blob);
});

/** Hands a file to the app in pieces, each once the last one is written. */
export async function saveInApp(blob: Blob, name: string) {
  const PIECE = 3 * 512 * 1024;
  const id = crypto.randomUUID();
  await ask({ id, op: 'open', name, type: blob.type });
  try {
    for (let at = 0; at < blob.size; at += PIECE) {
      await ask({ id, op: 'write', data: await base64(blob.slice(at, at + PIECE)) });
    }
    await ask({ id, op: 'close' });
  } catch (error) {
    await ask({ id, op: 'discard' }).catch(() => {});
    throw error;
  }
}

/** Calls `take` now if something was shared, and whenever something is later. */
export function takeSharedInApp(take: (items: (File | string)[]) => void) {
  onShared = take;
  bridge?.postMessage(JSON.stringify({ op: 'shared' }));
}

export const notifyInApp = (text: string) => bridge!.postMessage(JSON.stringify({ op: 'notify', text }));

export const shareInApp = (text: string) => bridge!.postMessage(JSON.stringify({ op: 'share', text }));

/** While busy the app keeps running in the background. */
export const setBusyInApp = (on: boolean) => bridge?.postMessage(JSON.stringify({ op: 'busy', on }));
