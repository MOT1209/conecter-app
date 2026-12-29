import { deviceId, deviceName, type Device } from './devices.ts';
import type { LinkState } from './link.ts';
import { encodeSecret, isSecret, newSecret, openRoom } from './room.ts';
import { Session } from './session.ts';
import { isFinished, type Transfer } from './transfers.ts';

/**
 * One device sending to several. A group link leads to a lobby, where each device
 * that opens it announces itself. The host then connects to each one separately,
 * with a secret derived from the group's and the member's id.
 */
const PREFIX = 'g.';
/** Every member costs the host upload speed and memory. */
export const MAX_MEMBERS = 8;
export const GROUP_LANES = 3;

export const newGroup = () => PREFIX + newSecret();
export const isGroup = (text: string | null): text is string => !!text?.startsWith(PREFIX) && isSecret(text.slice(PREFIX.length));

type Message = { t: 'host' } | { t: 'here'; member: string; name: string } | { t: 'full'; member: string };

async function digest(text: string): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return encodeSecret(new Uint8Array(bytes).slice(0, 16));
}

/** Stays connected to the lobby, telling `opened` each time it is (again). */
class Lobby {
  private socket: WebSocket | null = null;
  private timer?: ReturnType<typeof setTimeout>;
  private delay = 1000;
  private closed = false;
  private readonly room: ReturnType<typeof openRoom>;
  private readonly opened: () => void;
  private readonly message: (message: Message) => void;

  constructor(group: string, opened: () => void, message: (message: Message) => void) {
    this.room = openRoom(group.slice(PREFIX.length));
    this.opened = opened;
    this.message = message;
    void this.connect();
    document.addEventListener('visibilitychange', this.wake);
  }

  async send(message: Message) {
    const sealed = await (await this.room).seal(message);
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(sealed);
  }

  close() {
    this.closed = true;
    clearTimeout(this.timer);
    document.removeEventListener('visibilitychange', this.wake);
    this.socket?.close();
  }

  private wake = () => {
    if (document.visibilityState === 'visible' && this.socket?.readyState === WebSocket.CLOSED) void this.connect();
  };

  private async connect() {
    clearTimeout(this.timer);
    const room = await this.room;
    if (this.closed) return;
    const url = new URL(`/lobby?room=${room.id}`, location.origin);
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    const socket = new WebSocket(url);
    this.socket = socket;
    socket.onopen = () => { this.delay = 1000; this.opened(); };
    socket.onmessage = async event => {
      const message = await room.open(event.data) as Message | null;
      if (message && !this.closed) this.message(message);
    };
    socket.onclose = () => {
      if (this.closed || this.socket !== socket) return;
      this.timer = setTimeout(() => void this.connect(), this.delay);
      this.delay = Math.min(this.delay * 2, 15_000);
    };
  }
}

/** Joins as a member. `ready` gets the secret shared with the host alone. */
export function joinGroup(group: string, ready: (secret: string) => void, full: () => void): () => void {
  let closed = false;
  let lobby: Lobby | undefined;
  void (async () => {
    // The same on every visit, so that transfers can resume, but not linkable across groups.
    const member = await digest(`${group} ${deviceId()}`);
    const secret = await digest(`${group} pair ${member}`);
    if (closed) return;
    const announce = () => void lobby!.send({ t: 'here', member, name: deviceName() });
    lobby = new Lobby(group, announce, message => {
      if (message.t === 'host') announce();
      if (message.t === 'full' && message.member === member) full();
    });
    ready(secret);
  })().catch(error => console.error('[group]', error));
  return () => { closed = true; lobby?.close(); };
}

interface Member {
  id: string; name: string; device?: Device; session: Session; state: LinkState;
  check: number[] | null;
  /** Transfer keys by item. */
  keys: Map<Entry, string>;
}
interface Entry { item: File | string; cancelled: boolean }

export interface MemberView {
  id: string; name: string; state: LinkState; secret?: string;
  /** Of what was sent to this device. */
  bytes: number; size: number; speed: number; done: number; count: number; waiting: boolean;
  incoming: Transfer[];
  check: number[] | null;
}
export interface ItemView {
  index: number; name: string; size: number; text?: string;
  done: number; declined: number; count: number; bytes: number; cancelled: boolean;
}
export interface GroupView { members: MemberView[]; items: ItemView[] }

export class Group {
  private readonly lobby: Lobby;
  private readonly changed: () => void;
  private members: Member[] = [];
  private readonly removed = new Set<string>();
  private readonly entries: Entry[] = [];

  constructor(group: string, changed: () => void) {
    this.changed = changed;
    this.lobby = new Lobby(group, () => void this.lobby.send({ t: 'host' }), message => {
      if (message.t !== 'here' || !isSecret(message.member) || this.removed.has(message.member)) return;
      void digest(`${group} pair ${message.member}`).then(secret =>
        this.join(message.member, String(message.name).slice(0, 40) || '?', secret));
    });
  }

  add(items: (File | string)[]) {
    const added = items.map(item => ({ item, cancelled: false }));
    this.entries.push(...added);
    for (const member of this.members) this.give(member, added);
    this.changed();
  }

  /** Connect to a saved device too. */
  invite(device: Device) { this.join(`saved ${device.id}`, device.name, device.secret, device); }

  cancelItem(index: number) {
    const entry = this.entries[index];
    entry.cancelled = true;
    for (const { session, keys } of this.members) {
      const key = keys.get(entry);
      if (key) session.transfers.cancel(key);
    }
    this.changed();
  }

  remove(id: string) {
    const member = this.members.find(m => m.id === id);
    if (!member) return;
    // A saved device can be added again; one that came by the link stays out.
    if (!member.device) this.removed.add(id);
    this.members = this.members.filter(m => m !== member);
    member.session.close();
    this.changed();
  }

  retry(id: string) { this.members.find(m => m.id === id)?.session.retry(); }
  accept(id: string, key: string) { this.members.find(m => m.id === id)?.session.transfers.accept(key); }
  cancel(id: string, key: string) { this.members.find(m => m.id === id)?.session.transfers.cancel(key); }

  view(): GroupView {
    const lists = new Map(this.members.map(m => [m, new Map(m.session.transfers.list().map(t => [t.key, t]))]));
    const sum = (list: Transfer[], of: (t: Transfer) => number) => list.reduce((total, t) => total + of(t), 0);
    return {
      members: this.members.map(m => {
        const all = [...lists.get(m)!.values()];
        const sent = all.filter(t => t.direction === 'out' && !['declined', 'cancelled'].includes(t.status));
        return {
          id: m.id, name: m.name, state: m.state, secret: m.device?.secret,
          bytes: sum(sent, t => t.bytes), size: sum(sent, t => t.size), speed: sum(sent, t => t.speed),
          done: sent.filter(t => t.status === 'done').length, count: sent.length,
          waiting: sent.some(t => t.status === 'offered' && t.text === undefined),
          incoming: all.filter(t => t.direction === 'in'),
          check: m.check,
        };
      }),
      items: this.entries.map((entry, index) => {
        const { item, cancelled } = entry;
        const copies = this.members.map(m => lists.get(m)!.get(m.keys.get(entry) ?? '')).filter(t => t !== undefined);
        return {
          index, cancelled, name: typeof item === 'string' ? '' : item.name, size: typeof item === 'string' ? 0 : item.size,
          text: typeof item === 'string' ? item : undefined, count: copies.length, bytes: sum(copies, t => t.bytes),
          done: copies.filter(t => t.status === 'done').length,
          declined: copies.filter(t => t.status === 'declined').length,
        };
      }),
    };
  }

  /** Whether leaving now would interrupt something. */
  busy(): boolean {
    return this.members.some(m => m.state === 'connected' && m.session.transfers.list().some(t => !isFinished(t)));
  }

  close() {
    this.lobby.close();
    for (const { session } of this.members) session.close();
  }

  private join(id: string, name: string, secret: string, device?: Device) {
    if (this.members.some(m => m.id === id)) return;
    if (this.members.length >= MAX_MEMBERS) { void this.lobby.send({ t: 'full', member: id }); return; }
    if (!device) for (let n = 2, base = name; this.members.some(m => m.name === name); n++) name = `${base} ${n}`;
    const member: Member = {
      id, name, device, state: 'joining', check: null, keys: new Map(),
      session: new Session(secret, GROUP_LANES, {
        state: state => { member.state = state; this.changed(); },
        changed: this.changed,
        check: code => { member.check = code; this.changed(); },
      }),
    };
    this.members.push(member);
    this.give(member, this.entries.filter(e => !e.cancelled));
    this.changed();
  }

  private give(member: Member, entries: Entry[]) {
    const keys = member.session.transfers.add(entries.map(e => e.item));
    entries.forEach((entry, i) => member.keys.set(entry, keys[i]));
  }
}
