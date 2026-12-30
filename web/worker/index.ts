/**
 * The same server on Cloudflare. The built files are served by Cloudflare itself
 * (see wrangler.jsonc and public/_headers); this takes the rest.
 *
 * One Durable Object holds every connection, as the single Node process does:
 * devices must meet in the same memory, and one that is always awake still fits
 * the free plan.
 */
import { Buffer } from 'node:buffer';
import { EventEmitter } from 'node:events';
import { dynamic, HEADERS, ice } from '../server/http.ts';
import { router } from '../server/routes.ts';

/** What Cloudflare provides; only the parts used here, to do without its types. */
interface Native {
  accept(): void;
  binaryType: string;
  send(data: string | ArrayBuffer | Uint8Array): void;
  close(code?: number, reason?: string): void;
  addEventListener(type: 'message' | 'close' | 'error', listener: (event: { data: string | ArrayBuffer; code: number }) => void): void;
}
declare const WebSocketPair: new () => { 0: Native; 1: Native };
interface Env {
  HUB: { idFromName(name: string): unknown; get(id: unknown): { fetch(request: Request): Promise<Response> } };
  ASSETS: { fetch(request: Request): Promise<Response> };
  ICE_SERVERS?: string;
}

const MAX_MESSAGE = 256 * 1024;

/** A connection as the handlers know it from the `ws` library. */
class Socket extends EventEmitter {
  readonly OPEN = 1;
  readyState = 1;
  // Cloudflare does not say what waits to leave; the two devices pace themselves.
  readonly bufferedAmount = 0;
  readonly isPaused = false;
  private readonly native: Native;

  constructor(native: Native) {
    super();
    this.native = native;
    native.addEventListener('message', ({ data }) => {
      if (this.readyState !== this.OPEN) return;
      const binary = typeof data !== 'string';
      const bytes = Buffer.from(data as ArrayBuffer);
      if (bytes.length > MAX_MESSAGE) this.close(1009, 'too big');
      else this.emit('message', bytes, binary);
    });
    native.addEventListener('close', ({ code }) => this.close(code));
    native.addEventListener('error', () => this.close(1011));
  }

  send(data: string | Uint8Array, sent?: () => void) {
    if (this.readyState !== this.OPEN) return;
    this.native.send(data);
    sent?.();
  }

  close(code = 1000, reason = '') {
    if (this.readyState !== this.OPEN) return;
    this.readyState = 3;
    // Codes such as 1005 and 1006 only describe what happened; they cannot be sent.
    const sendable = code === 1000 || (code >= 1007 && code <= 1014) || code >= 3000;
    try { this.native.close(sendable ? code : 1000, reason); } catch { /* gone already */ }
    queueMicrotask(() => this.emit('close', code));
  }

  terminate() { this.close(1000); }
  pause() {}
  resume() {}
}

export class Hub {
  private readonly connect = router();

  fetch(request: Request): Response {
    const { pathname, search } = new URL(request.url);
    const pair = new WebSocketPair();
    pair[1].binaryType = 'arraybuffer'; // or bytes arrive as Blobs
    pair[1].accept();
    this.connect(new Socket(pair[1]) as never, {
      url: pathname + search,
      headers: Object.fromEntries(request.headers),
      socket: {},
    } as never);
    return new Response(null, { status: 101, webSocket: pair[0] } as ResponseInit);
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.headers.get('Upgrade')?.toLowerCase() === 'websocket') {
      return env.HUB.get(env.HUB.idFromName('hub')).fetch(request);
    }
    const answer = await dynamic(new URL(request.url).pathname, ice(env.ICE_SERVERS));
    if (answer) return new Response(answer.body, answer);
    const file = await env.ASSETS.fetch(request);
    const response = new Response(file.body, file);
    for (const [name, value] of Object.entries(HEADERS)) response.headers.set(name, value);
    return response;
  },
};
