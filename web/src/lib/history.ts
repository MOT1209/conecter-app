import { isFinished, type Transfer } from './transfers.ts';

/** What was sent and received, kept on this device only. Texts are left out. */
export interface Entry { name: string; size: number; out: boolean; at: number }

const KEY = 'wasl-history';
const MAX = 200;

export function loadHistory(): Entry[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '[]') as Entry[];
  } catch {
    return [];
  }
}
export const clearHistory = () => localStorage.removeItem(KEY);

export function addHistory(entries: Omit<Entry, 'at'>[]) {
  if (!entries.length) return;
  const at = Date.now();
  try {
    localStorage.setItem(KEY, JSON.stringify([...entries.map(e => ({ ...e, at })), ...loadHistory()].slice(0, MAX)));
  } catch { /* storage is full or blocked: the log is not worth an error */ }
}

/** Adds each transfer once, when it completes. */
export function recorder() {
  const seen = new Set<string>();
  return (transfers: Transfer[]) => addHistory(transfers.filter(t => {
    if (!isFinished(t) || seen.has(t.key)) return false;
    seen.add(t.key);
    return t.status === 'done' && t.text === undefined;
  }).map(t => ({ name: t.name, size: t.size, out: t.direction === 'out' })));
}
