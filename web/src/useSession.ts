import { useCallback, useEffect, useRef, useState } from 'react';
import type { LinkState } from './lib/link.ts';
import type { Device } from './lib/devices.ts';
import type { PairState } from './lib/pairing.ts';
import { Session } from './lib/session.ts';
import { recorder } from './lib/history.ts';
import type { Transfer } from './lib/transfers.ts';

/** Connects to the room behind `secret` and exposes its live state. */
export function useSession(secret: string | null, lanes: number, movable: boolean, onSaved: (device: Device) => void) {
  const [state, setState] = useState<LinkState>('joining');
  const [transfers, setTransfers] = useState<Transfer[]>([]);
  const [pairState, setPairState] = useState<PairState>('idle');
  const [check, setCheck] = useState<number[] | null>(null);
  const [relayed, setRelayed] = useState(false);
  const [once, setOnce] = useState(false);
  /** Set after a link that works once was used: where the two meet now. */
  const [moved, setMoved] = useState<string | null>(null);
  const saved = useRef(onSaved);
  saved.current = onSaved;
  const session = useRef<Session | null>(null);
  /** Chosen before the room exists. */
  const early = useRef<(File | string)[]>([]);

  useEffect(() => {
    if (!secret) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const record = recorder();
    const show = () => { const list = current.transfers.list(); record(list); setTransfers(list); };
    const current = new Session(secret, lanes, {
      state: setState,
      // Progress changes thousands of times a second; the screen needs ten.
      changed: () => {
        timer ??= setTimeout(() => { timer = undefined; show(); }, 100);
      },
      pairing: setPairState,
      saved: device => saved.current(device),
      check: setCheck,
      relayed: setRelayed,
      ...movable && { moved: (next: string) => { history.replaceState(null, '', `#${next}`); setMoved(next); } },
    });
    session.current = current;
    current.transfers.add(early.current.splice(0));
    setState('joining');
    return () => {
      clearTimeout(timer);
      show();
      current.close();
      session.current = null;
      setTransfers([]);
      setState('joining');
      setOnce(false);
      setMoved(null);
    };
  }, [secret, lanes]);

  return {
    state,
    transfers,
    add: useCallback((items: (File | string)[]) => {
      if (session.current) session.current.transfers.add(items);
      else early.current.push(...items);
    }, []),
    pairState,
    check,
    relayed,
    once,
    moved,
    changeOnce: useCallback((next: boolean) => { setOnce(next); session.current?.setOnce(next); }, []),
    askToSave: useCallback(() => session.current?.pairing?.ask(), []),
    answerSave: useCallback((yes: boolean) => session.current?.pairing?.answer(yes), []),
    unsent: useCallback(() => session.current?.transfers.unsent() ?? [], []),
    /** Take what is not sent yet along to the next secret. */
    carry: useCallback(() => { early.current.push(...session.current?.transfers.unsent() ?? []); }, []),
    accept: useCallback((key: string) => session.current?.transfers.accept(key), []),
    cancel: useCallback((key: string) => session.current?.transfers.cancel(key), []),
    retry: useCallback(() => { if (!session.current?.retry()) location.reload(); }, []),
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
