import { isSecret, newSecret } from './room.ts';
import { deviceId, deviceName, type Device } from './devices.ts';

/**
 * Agreeing to save each other, over the encrypted data channel. One side offers
 * a fresh secret, the other accepts; only then do both store it.
 */
export type PairState = 'idle' | 'asked' | 'asking' | 'saved' | 'declined';

type Message =
  | { t: 'pair'; secret: string; device: string; name: string }
  | { t: 'paired'; device: string; name: string }
  | { t: 'unpaired' };

export class Pairing {
  private mine: string | null = null;
  private theirs: Device | null = null;
  private send: ((data: string) => void) | null = null;
  private readonly onState: (state: PairState) => void;
  private readonly onSaved: (device: Device) => void;

  constructor(onState: (state: PairState) => void, onSaved: (device: Device) => void) {
    this.onState = onState;
    this.onSaved = onSaved;
  }

  /** Call with null when the connection is lost. */
  attach(send: ((data: string) => void) | null) {
    this.send = send;
    this.mine = this.theirs = null;
    this.onState('idle');
  }

  ask() {
    if (!this.send) return;
    this.mine = newSecret();
    this.post({ t: 'pair', secret: this.mine, device: deviceId(), name: deviceName() });
    this.onState('asked');
  }

  answer(yes: boolean) {
    const device = this.theirs;
    if (!device) return;
    this.theirs = null;
    if (!yes) { this.post({ t: 'unpaired' }); this.onState('idle'); return; }
    this.post({ t: 'paired', device: deviceId(), name: deviceName() });
    this.save(device);
  }

  /** True when the message was about pairing. */
  receive(data: string | ArrayBuffer): boolean {
    if (typeof data !== 'string') return false;
    const message = JSON.parse(data) as Message;
    switch (message.t) {
      case 'pair': {
        if (!isSecret(message.secret)) return true;
        const device = toDevice(message, message.secret);
        if (this.mine) {
          // Both asked at once, so both agree; settle on the same secret.
          if (this.mine < device.secret) device.secret = this.mine;
          this.save(device);
        } else {
          this.theirs = device;
          this.onState('asking');
        }
        return true;
      }
      case 'paired':
        if (this.mine) this.save(toDevice(message, this.mine));
        return true;
      case 'unpaired':
        if (this.mine) { this.mine = null; this.onState('declined'); }
        return true;
      default:
        return false;
    }
  }

  private save(device: Device) {
    this.mine = null;
    this.onSaved(device);
    this.onState('saved');
  }

  private post(message: Message) { this.send?.(JSON.stringify(message)); }
}

const toDevice = (message: { device: string; name: string }, secret: string): Device => ({
  id: String(message.device).slice(0, 64), name: String(message.name).slice(0, 40) || '?', secret,
});
