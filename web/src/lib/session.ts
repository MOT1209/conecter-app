import { Check } from './check.ts';
import type { Device } from './devices.ts';
import { disk, loadKept } from './disk.ts';
import { Link, type LinkState } from './link.ts';
import { Pairing, type PairState } from './pairing.ts';
import { isSecret, newSecret, openRoom } from './room.ts';
import { Transfers } from './transfers.ts';

/** Parallel connections for bytes, when there is just one other device. */
export const PAIR_LANES = 8;

interface Events {
  state(state: LinkState): void;
  /** Often: thousands of times a second while bytes move. */
  changed(): void;
  pairing?(state: PairState): void;
  saved?(device: Device): void;
  /** The pictures that prove which device is on the other end; null while unknown. */
  check?(code: number[] | null): void;
  /** Whether bytes go through the server. */
  relayed?(relayed: boolean): void;
  /** The link was used up: the two meet under this secret from now on. */
  moved?(secret: string): void;
}

let config: Promise<{ iceServers: RTCIceServer[] }> | undefined;
const loadConfig = () => (config ??= fetch('/config.json').then(r => r.json()).catch(error => {
  config = undefined;
  throw error;
}));

/** One other device: the connection to it and what moves over it. */
export class Session {
  readonly transfers: Transfers;
  readonly pairing: Pairing | null;
  private link: Link | null = null;
  private readonly events: Events;
  private post: ((message: object) => void) | null = null;
  private once = false;
  private next: string | null = null;
  private closed = false;

  constructor(secret: string, lanes: number, events: Events) {
    this.transfers = new Transfers(events.changed, disk);
    const pairing = events.saved ? new Pairing(s => events.pairing?.(s), events.saved) : null;
    this.pairing = pairing;
    this.events = events;
    const check = new Check(code => events.check?.(code));
    void (async () => {
      const [room, { iceServers }] = await Promise.all([openRoom(secret), loadConfig(), loadKept()]);
      if (this.closed) return;
      this.link = new Link(room, iceServers, lanes, {
        state: events.state,
        open: ({ channel, lanes: open, context, relayed }) => {
          const send = (data: string) => { if (channel.readyState === 'open') channel.send(data); };
          this.post = message => send(JSON.stringify(message));
          events.relayed?.(relayed);
          check.attach(send, context);
          this.transfers.attach(channel, open);
          pairing?.attach(send);
          this.offerMove();
        },
        lost: () => {
          this.post = null;
          check.attach(null);
          this.transfers.detach();
          pairing?.attach(null);
        },
        message: data => {
          if (!check.receive(data) && !this.receiveMove(data) && !pairing?.receive(data)) this.transfers.receive(data);
        },
      });
    })().catch(error => {
      console.error('[session]', error);
      if (!this.closed) events.state('failed');
    });
  }

  /** Whether the link stops working once a device has used it. */
  setOnce(once: boolean) {
    this.once = once;
    this.offerMove();
  }

  private offerMove() {
    if (!this.once || !this.post) return;
    this.next ??= newSecret();
    this.post({ t: 'move', secret: this.next });
  }

  /** True when the message was about moving. */
  private receiveMove(data: string | ArrayBuffer): boolean {
    if (typeof data !== 'string' || !data.startsWith('{"t":"move')) return false;
    const message = JSON.parse(data) as { t: 'move' | 'moved'; secret?: string };
    if (message.t === 'move' && this.events.moved && isSecret(message.secret ?? '')) {
      this.post?.({ t: 'moved' });
      void this.move(message.secret!);
    } else if (message.t === 'moved' && this.next) {
      this.once = false;
      void this.move(this.next);
    }
    return true;
  }

  private async move(secret: string) {
    const room = await openRoom(secret);
    if (this.closed) return;
    this.link?.move(room);
    this.events.moved?.(secret);
  }

  /** False when it never got as far as connecting. */
  retry(): boolean {
    this.link?.retry();
    return this.link !== null;
  }

  close() {
    this.closed = true;
    this.link?.close();
    this.transfers.dispose();
  }
}
