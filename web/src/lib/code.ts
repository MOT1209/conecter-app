import { encodeSecret, openRoom, type Room } from './room.ts';

/**
 * Passes the room secret to a device that typed the four-digit code. The two
 * agree on a one-off key (ECDH), so the server relays the secret without being
 * able to read it. Unlike with a link, this trusts the server not to swap keys.
 */
export type JoinError = 'unknown' | 'limited' | 'declined' | 'offline';

const CURVE = { name: 'ECDH', namedCurve: 'P-256' };
const newKeys = () => crypto.subtle.generateKey(CURVE, false, ['deriveBits']);
const publicKey = async (keys: CryptoKeyPair) => crypto.subtle.exportKey('jwk', keys.publicKey);

async function agree(keys: CryptoKeyPair, theirs: JsonWebKey): Promise<Room> {
  const key = await crypto.subtle.importKey('jwk', theirs, CURVE, false, []);
  const bits = await crypto.subtle.deriveBits({ name: 'ECDH', public: key }, keys.privateKey, 256);
  return openRoom(encodeSecret(new Uint8Array(await crypto.subtle.digest('SHA-256', bits)).slice(0, 16)));
}

function connect(query = '') {
  const url = new URL(`/code${query}`, location.origin);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  return new WebSocket(url);
}

export interface Request { allow(): void; decline(): void }

/** Shows a code for `secret`, renewing it when it is used or expires. */
export function offerCode(secret: string, events: {
  code(code: string | null): void;
  request(request: Request | null): void;
}): () => void {
  let socket: WebSocket;
  let timer: ReturnType<typeof setTimeout>;
  let closed = false;
  const open = () => {
    const current = connect();
    socket = current;
    current.onmessage = event => {
      const message = JSON.parse(event.data);
      if (message.type === 'code') events.code(message.code);
      if (message.type === 'request') {
        events.request({
          allow: () => {
            events.request(null);
            void (async () => {
              const keys = await newKeys();
              const channel = await agree(keys, JSON.parse(message.data));
              current.send(JSON.stringify({ key: await publicKey(keys), sealed: await channel.seal(secret) }));
            })().catch(error => { console.error('[code]', error); current.close(); });
          },
          decline: () => current.close(),
        });
      }
    };
    current.onclose = () => {
      if (closed) return;
      events.code(null);
      events.request(null);
      timer = setTimeout(open, 1500);
    };
  };
  open();
  return () => { closed = true; clearTimeout(timer); socket.close(); };
}

/** Reads four digits, Arabic or Latin. Null when incomplete. */
export function parseCode(text: string): string | null {
  const digits = text.replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 0x660)).replace(/\s/g, '');
  return /^\d{4}$/.test(digits) ? digits : null;
}

/** Resolves with the room secret once the other person allows it. */
export async function redeemCode(code: string): Promise<string> {
  const keys = await newKeys();
  const mine = await publicKey(keys);
  return new Promise((resolve, reject: (reason: JoinError) => void) => {
    const socket = connect(`?join=${code}`);
    let answered = false;
    socket.onopen = () => socket.send(JSON.stringify(mine));
    socket.onmessage = async event => {
      answered = true;
      try {
        const { key, sealed } = JSON.parse(event.data);
        const secret = await (await agree(keys, key)).open(sealed);
        if (typeof secret === 'string') resolve(secret); else reject('offline');
      } catch {
        reject('offline');
      }
    };
    socket.onclose = event => {
      if (answered) return;
      const reasons: Record<number, JoinError> = { 4004: 'unknown', 4005: 'limited', 4006: 'declined' };
      reject(reasons[event.code] ?? 'offline');
    };
  });
}
