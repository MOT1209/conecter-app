/**
 * The Wasl Android app shows this site inside itself and provides
 * `window.waslApp` for what a page cannot do there (WebBridge.kt).
 */
interface Bridge { postMessage(message: string): void; onmessage: ((event: MessageEvent<string>) => void) | null }
const bridge = (window as unknown as { waslApp?: Bridge }).waslApp;

export const inApp = bridge !== undefined;

const waiting = new Map<string, (error?: string) => void>();
if (bridge) {
  bridge.onmessage = event => {
    const { id, error } = JSON.parse(event.data) as { id: string; error?: string };
    waiting.get(id)?.(error);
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

export const shareInApp = (text: string) => bridge!.postMessage(JSON.stringify({ op: 'share', text }));

/** While busy the app keeps running in the background. */
export const setBusyInApp = (on: boolean) => bridge?.postMessage(JSON.stringify({ op: 'busy', on }));
