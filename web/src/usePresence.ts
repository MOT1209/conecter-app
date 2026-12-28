import { useEffect, useRef, useState } from 'react';
import type { Presence } from '../server/presence.ts';
import { deviceId, type Device } from './lib/devices.ts';
import { openRoom } from './lib/room.ts';

/** Presence of each saved device, by its secret. `calling` are the ones we call. */
export function usePresence(devices: Device[], calling: string[], active: boolean) {
  const [states, setStates] = useState<Record<string, Presence>>({});
  const socket = useRef<WebSocket | null>(null);
  const announce = useRef(() => {});

  // Kept apart from the socket, so that calling does not blink us offline.
  useEffect(() => {
    let stale = false;
    let secrets = new Map<string, string>();
    void Promise.all(devices.map(async d => [(await openRoom(d.secret)).presenceId, d.secret] as const)).then(pairs => {
      if (stale) return;
      secrets = new Map(pairs);
      announce.current = () => {
        const ws = socket.current;
        if (ws?.readyState !== WebSocket.OPEN) return;
        ws.onmessage = event => {
          const { id, state } = JSON.parse(event.data) as { id: string; state: Presence };
          const secret = secrets.get(id);
          if (secret) setStates(all => (all[secret] === state ? all : { ...all, [secret]: state }));
        };
        ws.send(JSON.stringify({
          ids: [...secrets.keys()], calling: pairs.filter(([, secret]) => calling.includes(secret)).map(([id]) => id),
        }));
      };
      announce.current();
    });
    return () => { stale = true; };
  }, [devices, calling.join()]);

  const wanted = active && devices.length > 0;
  useEffect(() => {
    if (!wanted) return;
    let closed = false;
    let delay = 1000;
    let timer: ReturnType<typeof setTimeout>;
    const connect = () => {
      clearTimeout(timer);
      const url = new URL(`/presence?client=${deviceId()}`, location.origin);
      url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(url);
      socket.current = ws;
      ws.onopen = () => { delay = 1000; announce.current(); };
      ws.onclose = () => {
        if (closed || socket.current !== ws) return;
        setStates({});
        timer = setTimeout(connect, delay);
        delay = Math.min(delay * 2, 15_000);
      };
    };
    // Phones cut the sockets of pages in the background.
    const wake = () => {
      if (document.visibilityState === 'visible' && socket.current?.readyState === WebSocket.CLOSED) connect();
    };
    connect();
    document.addEventListener('visibilitychange', wake);
    return () => {
      closed = true;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', wake);
      socket.current?.close();
      setStates({});
    };
  }, [wanted]);

  return states;
}
