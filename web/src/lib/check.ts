/**
 * Four pictures that both screens show when, and only when, they are connected to
 * each other. They come from a random number of each side and the connection's own
 * keys. Each side commits to its number before seeing the other's, so someone in
 * the middle cannot search for numbers that make both screens match.
 */
type Message = { t: 'check'; commit: string } | { t: 'check-open'; nonce: string };

const hash = async (text: string) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
const hex = (bytes: Uint8Array) => [...bytes].map(b => b.toString(16).padStart(2, '0')).join('');

export class Check {
  private nonce = '';
  private context = '';
  private commit = '';
  private send: ((data: string) => void) | null = null;
  private work: Promise<void> = Promise.resolve();
  private readonly onCode: (code: number[] | null) => void;

  constructor(onCode: (code: number[] | null) => void) { this.onCode = onCode; }

  /** `context` has to be the same on both sides, and name this connection's keys. */
  attach(send: ((data: string) => void) | null, context = '') {
    this.send = send;
    this.commit = '';
    this.context = context;
    this.nonce = hex(crypto.getRandomValues(new Uint8Array(16)));
    this.onCode(null);
    if (!send) return;
    const { nonce } = this;
    this.run(async () => {
      const commit = hex(await hash(nonce));
      if (this.nonce === nonce) this.post({ t: 'check', commit });
    });
  }

  /** True when the message was about checking. */
  receive(data: string | ArrayBuffer): boolean {
    if (typeof data !== 'string' || !data.startsWith('{"t":"check')) return false;
    const message = JSON.parse(data) as Message;
    const mine = this.nonce;
    this.run(async () => {
      if (this.nonce !== mine) return; // of an earlier connection
      if (message.t === 'check') {
        if (this.commit) return;
        this.commit = String(message.commit);
        this.post({ t: 'check-open', nonce: mine });
      } else {
        const theirs = String(message.nonce);
        if (!this.commit || theirs === mine || hex(await hash(theirs)) !== this.commit) return;
        const bytes = await hash([...[mine, theirs].sort(), this.context].join(' '));
        if (this.nonce === mine) this.onCode([...bytes.slice(0, 4)].map(b => b % 32));
      }
    });
    return true;
  }

  private run(step: () => Promise<void>) { this.work = this.work.then(step).catch(error => console.error('[check]', error)); }
  private post(message: Message) { this.send?.(JSON.stringify(message)); }
}
