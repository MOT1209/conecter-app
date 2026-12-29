import { Lanes } from './lanes.ts';
import { Relay } from './relay.ts';
import type { Channel } from './transfers.ts';
import type { Room } from './room.ts';

/**
 * Keeps one peer-to-peer connection to whoever else holds the link.
 *
 * Each connection attempt has its own random id on both sides. Peers exchange
 * ids with `hello`; an unfamiliar id means the other side started over, so this
 * side does too. The higher id makes the offer, so they never both do.
 *
 * When a direct connection fails, the next attempt goes through the server. Either
 * side can ask for that in its `hello`, so both always try the same way.
 */
export type LinkState = 'joining' | 'waiting' | 'linking' | 'connected' | 'failed' | 'full' | 'offline';

type Signal = { from: string; to?: string } & (
  | { kind: 'hello'; relay?: boolean }
  | { kind: 'description'; description: RTCSessionDescriptionInit }
  | { kind: 'candidate'; candidate: RTCIceCandidateInit }
);

const LINK_TIMEOUT_MS = 15_000;
const MAX_ATTEMPTS = 3;

/** Survives a reload of this tab, so the server recognises us coming back. */
function tabId(): string {
  const saved = sessionStorage.getItem('wasl-tab');
  if (saved) return saved;
  const id = crypto.randomUUID();
  sessionStorage.setItem('wasl-tab', id);
  return id;
}

export interface Opened {
  channel: Channel;
  lanes: () => Channel[];
  /** The same on both sides, and different for every connection. */
  context: string;
  relayed: boolean;
}

export class Link {
  private socket: WebSocket | null = null;
  private pc: RTCPeerConnection | null = null;
  private relay: Relay | null = null;
  private channel: Channel | null = null;
  /** Changes only together with `me`, or the two sides could disagree. */
  private wantRelay = false;
  private lanes: Lanes | null = null;
  private me = crypto.randomUUID();
  private remote: string | null = null;
  private peerPresent = false;
  private attempts = 0;
  private retryDelay = 1000;
  private linkTimer?: ReturnType<typeof setTimeout>;
  private socketTimer?: ReturnType<typeof setTimeout>;
  private outbox = Promise.resolve();
  private inbox = Promise.resolve();
  private closed = false;
  private room: Room;
  private readonly iceServers: RTCIceServer[];
  private readonly laneCount: number;
  private readonly events: {
    state(state: LinkState): void;
    open(opened: Opened): void;
    lost(): void;
    message(data: string | ArrayBuffer): void;
  };

  constructor(room: Room, iceServers: RTCIceServer[], laneCount: number, events: Link['events']) {
    this.room = room;
    this.iceServers = iceServers;
    this.laneCount = laneCount;
    this.events = events;
    this.connectSocket();
    document.addEventListener('visibilitychange', this.wake);
    addEventListener('online', this.wake);
    addEventListener('pagehide', this.close);
  }

  retry() {
    this.attempts = -1; // so the next one is direct again
    this.restart();
  }

  /** Meet in another room from now on, without interrupting the connection. */
  move(room: Room) {
    this.room = room;
    this.connectSocket();
  }

  close = () => {
    this.closed = true;
    clearTimeout(this.socketTimer);
    document.removeEventListener('visibilitychange', this.wake);
    removeEventListener('online', this.wake);
    removeEventListener('pagehide', this.close);
    this.dropPeer();
    this.socket?.close();
  };

  // ── Signaling server ───────────────────────────────────────────────────────

  private connectSocket() {
    clearTimeout(this.socketTimer);
    const old = this.socket;
    this.socket = null; // so that its closing is not taken for a problem
    old?.close();
    const url = new URL('/signal', location.href);
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    url.hash = '';
    url.search = new URLSearchParams({ room: this.room.id, client: tabId() }).toString();
    const socket = new WebSocket(url);
    this.socket = socket;

    socket.onmessage = event => {
      const message = JSON.parse(event.data);
      if (message.type === 'signal') {
        this.inbox = this.inbox.then(() => this.onSignal(message.data)).catch(console.error);
        return;
      }
      this.retryDelay = 1000;
      this.peerPresent = message.type === 'joined' ? message.peer : message.type === 'peer-joined';
      if (this.peerPresent) {
        this.attempts = 0;
        if (!this.isConnected()) {
          this.dropPeer();
          this.me = crypto.randomUUID();
          this.wantRelay = false;
        }
        this.hello();
      }
      this.report();
    };
    socket.onclose = event => {
      if (this.closed || this.socket !== socket) return;
      if (event.code === 4001) { this.events.state('full'); return; }
      // The peer connection does not depend on the server once it is up.
      if (!this.isConnected()) this.events.state('offline');
      this.socketTimer = setTimeout(() => this.connectSocket(), this.retryDelay);
      this.retryDelay = Math.min(this.retryDelay * 2, 15_000);
    };
  }

  /** Phones suspend background tabs; reconnect at once when back on screen. */
  private wake = () => {
    if (document.visibilityState === 'visible' && this.socket?.readyState === WebSocket.CLOSED && !this.closed) {
      this.connectSocket();
    }
  };

  private signal(message: Signal) {
    this.outbox = this.outbox.then(async () => {
      const sealed = await this.room.seal(message);
      if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(sealed);
    }).catch(console.error);
  }

  private hello() { this.signal({ kind: 'hello', from: this.me, relay: this.wantRelay }); }

  private async onSignal(sealed: string) {
    const message = await this.room.open(sealed) as Signal | null;
    if (!message || message.from === this.me || this.closed) return;

    if (message.kind === 'hello') {
      if (message.from === this.remote && (this.pc || this.relay)) return;
      this.dropPeer();
      this.remote = message.from;
      this.hello();
      if (this.wantRelay || message.relay) this.startRelay(); else await this.startPeer();
      return;
    }
    if (message.from !== this.remote || message.to !== this.me || !this.pc) return;

    const { pc } = this;
    if (message.kind === 'candidate') {
      // Others may still work.
      await pc.addIceCandidate(message.candidate).catch(error => console.warn('[link]', error));
      return;
    }
    await this.describe(pc, async () => {
      await pc.setRemoteDescription(message.description);
      if (message.description.type === 'offer') {
        await pc.setLocalDescription();
        this.sendDescription();
      }
    });
  }

  /** Browsers now and then refuse a description; starting over beats waiting for the timeout. */
  private async describe(pc: RTCPeerConnection, work: () => Promise<void>) {
    try {
      await work();
    } catch (error) {
      if (this.pc !== pc) return; // given up in the meantime
      console.warn('[link]', error);
      this.restart(false);
    }
  }

  // ── Peer connection ────────────────────────────────────────────────────────

  private startRelay() {
    const remote = this.remote!;
    const relay = new Relay(this.room, this.me, remote);
    this.relay = relay;
    this.report();
    this.linkTimer = setTimeout(() => this.restart(), LINK_TIMEOUT_MS);
    relay.onopen = () => {
      if (this.relay !== relay) return;
      clearTimeout(this.linkTimer);
      this.attempts = 0;
      this.channel = relay;
      this.report();
      this.events.open({ channel: relay, lanes: () => [], context: relay.context, relayed: true });
    };
    relay.onmessage = ({ data }) => { if (this.relay === relay) this.events.message(data); };
    relay.onclose = () => { if (this.relay === relay) this.restart(); };
  }

  private async startPeer() {
    const pc = new RTCPeerConnection({ iceServers: this.iceServers });
    const remote = this.remote!;
    this.pc = pc;
    this.report();
    this.linkTimer = setTimeout(() => this.restart(), LINK_TIMEOUT_MS);

    pc.onicecandidate = ({ candidate }) => {
      if (candidate && this.pc === pc) {
        this.signal({ kind: 'candidate', candidate: candidate.toJSON(), from: this.me, to: remote });
      }
    };
    pc.onconnectionstatechange = () => {
      if (this.pc === pc && pc.connectionState === 'failed') this.restart();
    };

    // Both sides describe the same channel, so neither waits for ondatachannel.
    const channel = pc.createDataChannel('files', { negotiated: true, id: 0 });
    channel.binaryType = 'arraybuffer';
    channel.onopen = () => {
      if (this.pc !== pc) return;
      clearTimeout(this.linkTimer);
      this.attempts = 0;
      this.channel = channel;
      this.report();
      const lanes = new Lanes(this.laneCount, channel, this.iceServers, this.me > remote, data => {
        if (this.channel === channel) this.events.message(data);
      });
      this.lanes = lanes;
      const context = [pc.localDescription, pc.remoteDescription]
        .map(d => /a=fingerprint:(.+)/.exec(d?.sdp ?? '')?.[1].trim()).sort().join(' ');
      this.events.open({ channel, lanes: () => lanes.open(), context, relayed: false });
    };
    channel.onmessage = event => {
      if (this.channel === channel && !this.lanes?.receive(event.data)) this.events.message(event.data);
    };
    channel.onclose = () => { if (this.pc === pc) this.restart(); };

    if (this.me > remote) {
      await this.describe(pc, async () => {
        await pc.setLocalDescription();
        this.sendDescription();
      });
    }
  }

  private sendDescription() {
    if (!this.pc?.localDescription || !this.remote) return;
    this.signal({
      kind: 'description', description: this.pc.localDescription.toJSON(), from: this.me, to: this.remote,
    });
  }

  private dropPeer() {
    clearTimeout(this.linkTimer);
    const wasOpen = this.channel !== null;
    const { pc, relay } = this;
    this.pc = null;
    this.relay = null;
    this.channel = null;
    this.remote = null;
    this.lanes?.close();
    this.lanes = null;
    pc?.close();
    relay?.close();
    if (wasOpen) this.events.lost();
  }

  /** `blocked`: the network may be the reason, so go through the server next. */
  private restart(blocked = true) {
    if (this.closed) return;
    // One that worked for a while is tried the same way again.
    const worked = this.channel !== null;
    const relayed = this.relay !== null;
    this.dropPeer();
    this.me = crypto.randomUUID();
    if (this.peerPresent && !worked) this.attempts++;
    this.wantRelay = worked ? relayed : this.attempts > (blocked ? 0 : 1);
    if (this.peerPresent && this.attempts > MAX_ATTEMPTS) { this.events.state('failed'); return; }
    if (this.peerPresent) this.hello();
    this.report();
  }

  private isConnected() { return this.channel?.readyState === 'open'; }

  private report() {
    if (this.closed) return;
    this.events.state(this.isConnected() ? 'connected' : this.peerPresent ? 'linking' : 'waiting');
  }
}
