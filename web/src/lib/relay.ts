import type { Room } from './room.ts';

const CURVE = { name: 'ECDH', namedCurve: 'P-256' };
const text = new TextEncoder();

interface Keys { encrypt: CryptoKey; decrypt: CryptoKey }

/**
 * Stands in for a data channel when two networks allow no direct connection: the
 * bytes go through our server, which cannot read them. The two agree on keys used for
 * this connection only, sealed with the room's, and count their messages, so the server
 * cannot replay, reorder or drop any without the decryption failing.
 */
export class Relay extends EventTarget {
  readyState: 'connecting' | 'open' | 'closed' = 'connecting';
  bufferedAmountLowThreshold = 0;
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onmessage: ((event: { data: string | ArrayBuffer }) => void) | null = null;
  private waiting = 0; // bytes still being encrypted
  private sent = 0;
  private received = 0;
  private outbox: Promise<void> = Promise.resolve();
  private inbox: Promise<void> = Promise.resolve();
  private poll?: ReturnType<typeof setInterval>;
  private readonly socket: WebSocket;
  private keys: Keys | null = null;
  /** The same on both sides, and different for every connection. Set once open. */
  context = '';

  constructor(room: Room, me: string, remote: string) {
    super();
    const url = new URL('/relay', location.origin);
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    url.search = new URLSearchParams({ room: room.id, pair: me < remote ? me : remote }).toString();
    const mine = crypto.subtle.generateKey(CURVE, false, ['deriveBits']);
    const socket = new WebSocket(url);
    this.socket = socket;
    socket.binaryType = 'arraybuffer';
    socket.onmessage = ({ data }) => {
      if (typeof data === 'string') { // the server's only message: both are here
        this.outbox = this.outbox.then(async () => {
          const key = await crypto.subtle.exportKey('jwk', (await mine).publicKey);
          socket.send(text.encode(await room.seal({ from: me, key })));
        }).catch(error => this.fail(error));
        return;
      }
      this.inbox = this.inbox.then(async () => {
        if (!this.keys) {
          const hello = await room.open(new TextDecoder().decode(data)) as { from: string; key: JsonWebKey } | null;
          if (hello?.from !== remote) throw new Error('not from the other device');
          this.keys = await agree(await mine, hello.key, me, remote);
          this.context = [(await crypto.subtle.exportKey('jwk', (await mine).publicKey)), hello.key]
            .map(k => `${k.x} ${k.y}`).sort().join(' ');
          await this.outbox; // our own key leaves before anything else
          if (this.readyState !== 'connecting') return;
          this.readyState = 'open';
          this.onopen?.();
          return;
        }
        const iv = counter(this.received++);
        const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, this.keys.decrypt, data as ArrayBuffer);
        if (this.readyState !== 'open') return;
        const body = plain.slice(1);
        this.onmessage?.({ data: new Uint8Array(plain)[0] ? body : new TextDecoder().decode(body) });
      }).catch(error => this.fail(error));
    };
    socket.onclose = () => this.end();
  }

  get bufferedAmount() { return this.waiting + this.socket.bufferedAmount; }

  send(data: string | ArrayBuffer) {
    const body = typeof data === 'string' ? text.encode(data) : new Uint8Array(data);
    const plain = new Uint8Array(1 + body.byteLength);
    plain[0] = typeof data === 'string' ? 0 : 1;
    plain.set(body, 1);
    const iv = counter(this.sent++);
    this.waiting += body.byteLength;
    this.outbox = this.outbox.then(async () => {
      const sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, this.keys!.encrypt, plain);
      this.waiting -= body.byteLength;
      if (this.readyState === 'open') this.socket.send(sealed);
    }).catch(error => this.fail(error));
    // WebSockets do not say when they have room again.
    this.poll ??= setInterval(() => {
      if (this.bufferedAmount > this.bufferedAmountLowThreshold) return;
      clearInterval(this.poll);
      this.poll = undefined;
      this.dispatchEvent(new Event('bufferedamountlow'));
    }, 20);
  }

  close() { this.end(); }

  private fail(error: unknown) {
    if (this.readyState !== 'closed') console.error('[relay]', error);
    this.close();
  }

  private end() {
    if (this.readyState === 'closed') return;
    this.readyState = 'closed';
    clearInterval(this.poll);
    this.socket.close();
    this.dispatchEvent(new Event('close'));
    this.onclose?.();
  }
}

/** One key per direction, so the two sides never use the same key and counter. */
async function agree(mine: CryptoKeyPair, theirs: JsonWebKey, me: string, remote: string): Promise<Keys> {
  const key = await crypto.subtle.importKey('jwk', theirs, CURVE, false, []);
  const bits = await crypto.subtle.deriveBits({ name: 'ECDH', public: key }, mine.privateKey, 256);
  const master = await crypto.subtle.importKey('raw', bits, 'HKDF', false, ['deriveKey']);
  const derive = (way: string, use: KeyUsage) => crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(), info: text.encode(`wasl-web relay ${way}`) },
    master, { name: 'AES-GCM', length: 256 }, false, [use]);
  return { encrypt: await derive(`${me} ${remote}`, 'encrypt'), decrypt: await derive(`${remote} ${me}`, 'decrypt') };
}

function counter(n: number) {
  const iv = new Uint8Array(12);
  new DataView(iv.buffer).setBigUint64(4, BigInt(n));
  return iv;
}
