import { useEffect, useRef, useState } from 'react';
import { tr } from './lib/i18n.ts';
import { notify } from './lib/notify.ts';
import type { Transfer } from './lib/transfers.ts';

const MOVING = ['active', 'queued', 'paused'];

/** How far the current batch is, from 0 to 1; null while nothing moves. */
export function useProgress(transfers: Pick<Transfer, 'key' | 'status' | 'bytes' | 'size'>[]): number | null {
  const batch = useRef(new Set<string>());
  const moving = transfers.filter(t => MOVING.includes(t.status));
  if (!moving.length) { batch.current.clear(); return null; }
  for (const t of moving) batch.current.add(t.key);
  // Finished ones still count, or the line would jump back after every file.
  const all = transfers.filter(t => batch.current.has(t.key) && (t.status === 'done' || MOVING.includes(t.status)));
  const size = all.reduce((sum, t) => sum + t.size, 0);
  return size ? all.reduce((sum, t) => sum + t.bytes, 0) / size : 0;
}

/** Marks the moment something arrives: true for two seconds, with a short vibration. */
export function useArrival(transfers: Transfer[]): boolean {
  const seen = useRef(new Set<string>());
  const [arrived, setArrived] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    const news = transfers.filter(t => !seen.current.has(`${t.key} ${t.status}`) && (t.status === 'done' || (t.status === 'offered' && t.direction === 'in')));
    for (const t of news) seen.current.add(`${t.key} ${t.status}`);
    const offers = news.filter(t => t.status === 'offered');
    const received = news.filter(t => t.status === 'done' && t.direction === 'in');
    if (offers.length) notify(tr('ملف جديد بانتظار موافقتك', 'A new file is waiting for you to accept'));
    else if (received.length) notify(received.some(t => t.text !== undefined) ? tr('وصلك نص جديد', 'You received a text') : tr('وصل الملف', 'The file arrived'));
    if (!news.some(t => t.status === 'done')) return;
    if (transfers.some(t => MOVING.includes(t.status))) return; // once, at the end
    if (received.length) navigator.vibrate?.(40);
    clearTimeout(timer.current);
    setArrived(true);
    timer.current = setTimeout(() => setArrived(false), 2000);
  }, [transfers]);
  return arrived;
}
