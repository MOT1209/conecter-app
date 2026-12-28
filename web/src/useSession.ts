import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, type LinkState } from './lib/link.ts';
import { openRoom } from './lib/room.ts';
import type { Device } from './lib/devices.ts';
import { Pairing, type PairState } from './lib/pairing.ts';
import { disk, loadKept } from './lib/disk.ts';
import { Transfers, type Transfer } from './lib/transfers.ts';

/** Connects to the room behind `secret` and exposes its live state. */
export function useSession(secret: string | null, onSaved: (device: Device) => void) {
  const [state, setState] = useState<LinkState>('joining');
  const [transfers, setTransfers] = useState<Transfer[]>([]);
  const [pairState, setPairState] = useState<PairState>('idle');
  const pairing = useRef<Pairing | null>(null);
  const saved = useRef(onSaved);
  saved.current = onSaved;
  const store = useRef<Transfers | null>(null);
  const link = useRef<Link | null>(null);
  /** Chosen before the room exists. */
  const early = useRef<(File | string)[]>([]);

  useEffect(() => {
    if (!secret) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // Progress changes thousands of times a second; the screen needs ten.
    const refresh = () => {
      timer ??= setTimeout(() => { timer = undefined; setTransfers(current.list()); }, 100);
    };
    const current = new Transfers(refresh, disk);
    store.current = current;
    current.add(early.current.splice(0));
    const pair = new Pairing(setPairState, device => saved.current(device));
    pairing.current = pair;
    setState('joining');

    void (async () => {
      const [room, config] = await Promise.all([
        openRoom(secret),
        fetch('/config.json').then(r => r.json()),
        loadKept(),
      ]);
      if (cancelled) return;
      link.current = new Link(room, config.iceServers, {
        state: setState,
        open: (channel, lanes) => {
          current.attach(channel, lanes);
          pair.attach(data => { if (channel.readyState === 'open') channel.send(data); });
        },
        lost: () => {
          current.detach();
          pair.attach(null);
        },
        message: data => { if (!pair.receive(data)) current.receive(data); },
      });
    })().catch(error => {
      console.error('[session]', error);
      if (!cancelled) setState('failed');
    });

    return () => {
      cancelled = true;
      clearTimeout(timer);
      link.current?.close();
      link.current = null;
      store.current = null;
      pairing.current = null;
      current.dispose();
      setTransfers([]);
      setState('joining');
    };
  }, [secret]);

  return {
    state,
    transfers,
    add: useCallback((items: (File | string)[]) => {
      if (store.current) store.current.add(items);
      else early.current.push(...items);
    }, []),
    pairState,
    askToSave: useCallback(() => pairing.current?.ask(), []),
    answerSave: useCallback((yes: boolean) => pairing.current?.answer(yes), []),
    /** Take what is not sent yet along to the next secret. */
    carry: useCallback(() => { early.current.push(...store.current?.unsent() ?? []); }, []),
    accept: useCallback((key: string) => store.current?.accept(key), []),
    cancel: useCallback((key: string) => store.current?.cancel(key), []),
    retry: useCallback(() => (link.current ? link.current.retry() : location.reload()), []),
  };
}

/** Keep the screen on: a phone that sleeps drops the connection. */
export function useWakeLock(active: boolean) {
  useEffect(() => {
    if (!active || !navigator.wakeLock) return;
    let lock: WakeLockSentinel | undefined;
    let ended = false;
    const request = () => {
      if (document.visibilityState !== 'visible') return;
      navigator.wakeLock.request('screen').then(l => { if (ended) void l.release(); else lock = l; }, () => {});
    };
    request();
    document.addEventListener('visibilitychange', request);
    return () => {
      ended = true;
      document.removeEventListener('visibilitychange', request);
      void lock?.release();
    };
  }, [active]);
}
