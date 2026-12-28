import type { WebSocket } from 'ws';

/**
 * Tells saved devices when the other one has Wasl open or is calling. Both derive
 * the same presence id from their shared secret, so nobody else can ask about it.
 */
export type Presence = 'away' | 'here' | 'calling';

const MAX_IDS = 100;
const RATE_LIMIT = 60; // messages per 10 s

interface Watcher { socket: WebSocket; device: string; ids: string[]; calling: string[] }
const watchers = new Map<string, Set<Watcher>>();

export function handlePresence(socket: WebSocket, device: string) {
  const me: Watcher = { socket, device, ids: [], calling: [] };
  let count = 0;
  let windowStart = Date.now();

  const update = (ids: string[], calling: string[]) => {
    const touched = new Set([...me.ids, ...ids]);
    for (const id of me.ids) {
      const set = watchers.get(id);
      set?.delete(me);
      if (set?.size === 0) watchers.delete(id);
    }
    me.ids = ids;
    me.calling = calling;
    for (const id of ids) {
      const set = watchers.get(id) ?? new Set();
      watchers.set(id, set.add(me));
    }
    for (const id of touched) for (const watcher of watchers.get(id) ?? []) tell(watcher, id);
  };

  socket.on('message', raw => {
    const now = Date.now();
    if (now - windowStart > 10_000) { windowStart = now; count = 0; }
    if (++count > RATE_LIMIT) { socket.close(4002, 'rate limit'); return; }
    try {
      const { ids, calling } = JSON.parse(raw.toString());
      const valid = Array.isArray(ids) && ids.length <= MAX_IDS && ids.every(id => /^[0-9a-f]{32}$/.test(id));
      if (!valid) throw new Error('bad ids');
      update([...new Set<string>(ids)], ids.filter(id => [calling].flat().includes(id)));
    } catch {
      socket.close(4000, 'bad request');
    }
  });
  socket.on('close', () => update([], []));
}

function tell(watcher: Watcher, id: string) {
  let state: Presence = 'away';
  for (const other of watchers.get(id) ?? []) {
    if (other.device === watcher.device) continue; // another tab of the same device
    if (other.calling.includes(id)) state = 'calling';
    else if (state === 'away') state = 'here';
  }
  if (watcher.socket.readyState === watcher.socket.OPEN) watcher.socket.send(JSON.stringify({ id, state }));
}
