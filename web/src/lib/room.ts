/**
 * A room is one secret: ten letters and digits, carried in the link's #fragment
 * or typed by hand. Everything else is derived from it, so the server learns the
 * room id but never the key. Ten symbols are 50 bits; the slow derivation makes
 * working back from the room id to the code impractical while a room exists.
 */
export interface Room {
  id: string;
  seal(message: unknown): Promise<string>;
  /** Null when the message was not written by someone holding the link. */
  open(sealed: string): Promise<unknown>;
}

const toBase64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const fromBase64 = (text: string) => Uint8Array.from(atob(text), c => c.charCodeAt(0));

/** No I, L, O or U, which are easily misread. */
const SYMBOLS = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const LENGTH = 10;
const ITERATIONS = 300_000;

export function newSecret(): string {
  return [...crypto.getRandomValues(new Uint8Array(LENGTH))].map(byte => SYMBOLS[byte & 31]).join('');
}

/** Reads a code the way people type it. Null when it cannot be one. */
export function parseSecret(text: string): string | null {
  const code = text.toUpperCase()
    .replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 0x660))
    .replace(/[\s-]/g, '').replaceAll('O', '0').replace(/[IL]/g, '1');
  return code.length === LENGTH && [...code].every(c => SYMBOLS.includes(c)) ? code : null;
}

export const formatSecret = (secret: string) => `${secret.slice(0, 5)}-${secret.slice(5)}`;

export async function openRoom(secret: string): Promise<Room> {
  const code = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), 'PBKDF2', false, ['deriveBits']);
  const raw = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode('wasl-web code'), iterations: ITERATIONS }, code, 256,
  );
  const master = await crypto.subtle.importKey('raw', raw, 'HKDF', false, ['deriveBits', 'deriveKey']);
  const derive = (info: string) => ({
    name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(), info: new TextEncoder().encode(info),
  });

  const idBits = await crypto.subtle.deriveBits(derive('wasl-web room id'), master, 128);
  const key = await crypto.subtle.deriveKey(
    derive('wasl-web signaling key'), master, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'],
  );

  return {
    id: [...new Uint8Array(idBits)].map(b => b.toString(16).padStart(2, '0')).join(''),
    async seal(message) {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const plain = new TextEncoder().encode(JSON.stringify(message));
      const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plain));
      return `${toBase64(iv)}.${toBase64(cipher)}`;
    },
    async open(sealed) {
      try {
        const [iv, cipher] = sealed.split('.').map(fromBase64);
        const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, cipher);
        return JSON.parse(new TextDecoder().decode(plain));
      } catch {
        return null;
      }
    },
  };
}
