/**
 * Extra connections that carry file bytes next to the main one. A single WebRTC
 * data channel slows to a crawl on any lossy or distant network, because each lost
 * packet halves its speed; several share the work and fill the line.
 *
 * They are set up over the main channel, so they need nothing from the server.
 * The sides may want different numbers; the smaller one counts.
 * One failing is harmless: the receiver asks again for what it did not get.
 */

type Message = { t: 'lane'; n: number; description?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit };

export class Lanes {
  private readonly lanes: { pc: RTCPeerConnection; channel: RTCDataChannel; work: Promise<void> }[];
  private readonly main: RTCDataChannel;

  constructor(count: number, main: RTCDataChannel, iceServers: RTCIceServer[], offerer: boolean, message: (data: ArrayBuffer) => void) {
    this.main = main;
    this.lanes = Array.from({ length: count }, (_, n) => {
      const pc = new RTCPeerConnection({ iceServers });
      const channel = pc.createDataChannel('bytes', { negotiated: true, id: 0 });
      channel.binaryType = 'arraybuffer';
      channel.onmessage = event => { if (typeof event.data !== 'string') message(event.data); };
      pc.onicecandidate = ({ candidate }) => { if (candidate) this.send({ t: 'lane', n, candidate: candidate.toJSON() }); };
      pc.onconnectionstatechange = () => { if (pc.connectionState === 'failed') pc.close(); };
      return { pc, channel, work: Promise.resolve() };
    });
    if (offerer) this.lanes.forEach((_, n) => this.run(n, () => this.describe(n)));
  }

  open(): RTCDataChannel[] {
    return this.lanes.map(lane => lane.channel).filter(channel => channel.readyState === 'open');
  }

  /** True when the message was about lanes. */
  receive(data: string | ArrayBuffer): boolean {
    if (typeof data !== 'string' || !data.startsWith('{"t":"lane"')) return false;
    const { n, description, candidate } = JSON.parse(data) as Message;
    const pc = this.lanes[n]?.pc;
    if (pc) {
      this.run(n, async () => {
        if (description) {
          await pc.setRemoteDescription(description);
          if (description.type === 'offer') await this.describe(n);
        } else if (candidate) {
          await pc.addIceCandidate(candidate);
        }
      });
    }
    return true;
  }

  close() { for (const { pc } of this.lanes) pc.close(); }

  private async describe(n: number) {
    const { pc } = this.lanes[n];
    await pc.setLocalDescription();
    this.send({ t: 'lane', n, description: pc.localDescription!.toJSON() });
  }

  private run(n: number, step: () => Promise<void>) {
    const lane = this.lanes[n];
    lane.work = lane.work.then(step).catch(error => { if (lane.pc.signalingState !== 'closed') console.error('[lane]', error); });
  }

  private send(message: Message) {
    if (this.main.readyState === 'open') this.main.send(JSON.stringify(message));
  }
}
