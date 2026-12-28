import { useCallback, useEffect, useRef, useState } from 'react';
import type { LinkState } from './lib/link.ts';
import type { Device } from './lib/devices.ts';
import type { PairState } from './lib/pairing.ts';
import { Session } from './lib/session.ts';
import type { Transfer } from './lib/transfers.ts';

/** Connects to the room behind `secret` and exposes its live state. */
export function useSession(secret: string | null, lanes: number, onSaved: (device: Device) => void) {
  const [state, setState] = useState<LinkState>('joining');
  const [transfers, setTransfers] = useState<Transfer[]>([]);
  const [pairState, setPairState] = useState<PairState>('idle');
  const saved = useRef(onSaved);
  saved.current = onSaved;
  const session = useRef<Session | null>(null);
  /** Chosen before the room exists. */
  const early = useRef<(File | string)[]>([]);

  useEffect(() => {
    if (!secret) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const current = new Session(secret, lanes, {
      state: setState,
      // Progress changes thousands of times a second; the screen needs ten.
      changed: () => {
        timer ??= setTimeout(() => { timer = undefined; setTransfers(current.transfers.list()); }, 100);
      },
      pairing: setPairState,
      saved: device => saved.current(device),
    });
    session.current = current;
    current.transfers.add(early.current.splice(0));
    setState('joining');
    return () => {
      clearTimeout(timer);
      current.close();
      session.current = null;
      setTransfers([]);
      setState('joining');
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
