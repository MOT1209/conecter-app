import { isSecret } from './room.ts';
import { tr } from './i18n.ts';

/** A device saved with the consent of both sides. */
export interface Device {
  /** The other device's own random id, so saving it again replaces it. */
  id: string;
  name: string;
  /** Shared by the two devices only; opens the same room every time. */
  secret: string;
}

const KEY = 'wasl-devices';

/** This device's own random id. */
export function deviceId(): string {
  const saved = localStorage.getItem('wasl-device');
  if (saved) return saved;
  const id = crypto.randomUUID();
  localStorage.setItem('wasl-device', id);
  return id;
}

export function deviceName(): string {
  const ua = navigator.userAgent;
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return tr('آيباد', 'iPad');
  if (/iPhone/.test(ua)) return tr('آيفون', 'iPhone');
  if (/Android/.test(ua)) return tr('هاتف أندرويد', 'Android phone');
  if (/Windows/.test(ua)) return tr('كمبيوتر ويندوز', 'Windows computer');
  if (/Macintosh/.test(ua)) return tr('جهاز ماك', 'Mac');
  return tr('كمبيوتر', 'Computer');
}

export function loadDevices(): Device[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? '[]') as Device[];
    return list.filter(d => d.id && d.name && isSecret(d.secret));
  } catch {
    return [];
  }
}

export function storeDevices(devices: Device[]) {
  localStorage.setItem(KEY, JSON.stringify(devices));
}

/** Adds a device, or refreshes it while keeping the name the user gave it. */
export function withDevice(devices: Device[], device: Device): Device[] {
  const known = devices.find(d => d.id === device.id);
  if (known) return devices.map(d => (d === known ? { ...device, name: known.name } : d));
  let name = device.name;
  for (let n = 2; devices.some(d => d.name === name); n++) name = `${device.name} ${n}`;
  return [...devices, { ...device, name }];
}
