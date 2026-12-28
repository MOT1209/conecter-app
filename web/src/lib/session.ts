import type { Device } from './devices.ts';
import { disk, loadKept } from './disk.ts';
import { Link, type LinkState } from './link.ts';
import { Pairing, type PairState } from './pairing.ts';
import { openRoom } from './room.ts';
import { Transfers } from './transfers.ts';

/** Parallel connections for bytes, when there is just one other device. */
export const PAIR_LANES = 8;

interface Events {
  state(state: LinkState): void;
  /** Often: thousands of times a second while bytes move. */
  changed(): void;
  pairing?(state: PairState): void;
  saved?(device: Device): void;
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
  private closed = false;

  constructor(secret: string, lanes: number, events: Events) {
    this.transfers = new Transfers(events.changed, disk);
    const pairing = events.saved ? new Pairing(s => events.pairing?.(s), events.saved) : null;
    this.pairing = pairing;
    void (async () => {
      const [room, { iceServers }] = await Promise.all([openRoom(secret), loadConfig(), loadKept()]);
      if (this.closed) return;
      this.link = new Link(room, iceServers, lanes, {
        state: events.state,
        open: (channel, open) => {
          this.transfers.attach(channel, open);
          pairing?.attach(data => { if (channel.readyState === 'open') channel.send(data); });
        },
        lost: () => {
          this.transfers.detach();
          pairing?.attach(null);
        },
        message: data => { if (!pairing?.receive(data)) this.transfers.receive(data); },
      });
    })().catch(error => {
      console.error('[session]', error);
      if (!this.closed) events.state('failed');
    });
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
