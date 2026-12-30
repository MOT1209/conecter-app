/**
 * A room is one 128-bit secret carried in the link's #fragment. Everything else
 * is derived from it, so the server learns the room id but never the key.
 */
export interface Room {
  id: string;
  /** Where two saved devices see each other online. */
  presenceId: string;
  seal(message: unknown): Promise<string>;
  /** Null when the message was not written by someone holding the link. */
  open(sealed: string): Promise<unknown>;
}

const toBase64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const fromBase64 = (text: string) => Uint8Array.from(atob(text), c => c.charCodeAt(0));

/** 16 bytes as they appear in a link. */
export const encodeSecret = (bytes: Uint8Array) =>
  toBase64(bytes).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');

export const newSecret = () => encodeSecret(crypto.getRandomValues(new Uint8Array(16)));

export const isSecret = (text: string) => /^[\w-]{22}$/.test(text);

export async function openRoom(secret: string): Promise<Room> {
  const raw = fromBase64(secret.replaceAll('-', '+').replaceAll('_', '/') + '==');
  const master = await crypto.subtle.importKey('raw', raw, 'HKDF', false, ['deriveBits', 'deriveKey']);
  const derive = (info: string) => ({
    name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(), info: new TextEncoder().encode(info),
  });

  const idFor = async (info: string) =>
    [...new Uint8Array(await crypto.subtle.deriveBits(derive(info), master, 128))]
      .map(b => b.toString(16).padStart(2, '0')).join('');
  const key = await crypto.subtle.deriveKey(
    derive('wasl-web signaling key'), master, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'],
  );

  return {
    // Changes with the transfer protocol, so that outdated pages never meet new ones.
    id: await idFor('wasl-web room id 3'),
    presenceId: await idFor('wasl-web presence id'),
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
