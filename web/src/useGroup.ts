import { useEffect, useRef, useState } from 'react';
import { addHistory, recorder } from './lib/history.ts';
import { Group, joinGroup, type GroupView } from './lib/group.ts';

const EMPTY: GroupView = { members: [], items: [] };

/** Hosts `secret`'s group while it is set. */
export function useGroup(secret: string | null) {
  const [view, setView] = useState(EMPTY);
  const group = useRef<Group | null>(null);
  /** Chosen before the group exists. */
  const early = useRef<(File | string)[]>([]);
  useEffect(() => {
    if (!secret) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const record = recorder();
    const sent = new Set<number>();
    const show = () => {
      const next = current.view();
      for (const m of next.members) record(m.incoming);
      const arrived = next.items.filter(i => i.done > 0 && i.text === undefined && !sent.has(i.index));
      arrived.forEach(i => sent.add(i.index));
      addHistory(arrived.map(i => ({ name: i.name, size: i.size, out: true })));
      setView(next);
    };
    const current = new Group(secret, () => {
      timer ??= setTimeout(() => { timer = undefined; show(); }, 150);
    });
    group.current = current;
    current.add(early.current.splice(0));
    setView(current.view());
    return () => {
      clearTimeout(timer);
      show();
      current.close();
      group.current = null;
      setView(EMPTY);
    };
  }, [secret]);
  const add = (items: (File | string)[]) => {
    if (group.current) group.current.add(items);
    else early.current.push(...items);
  };
  return { ...view, add, group };
}

/** As a member of `group`: the secret shared with its host, once known. */
export function useMembership(group: string | null) {
  const [secret, setSecret] = useState<string | null>(null);
  const [full, setFull] = useState(false);
  useEffect(() => {
    if (!group) return;
    const leave = joinGroup(group, setSecret, () => setFull(true));
    return () => { leave(); setSecret(null); setFull(false); };
  }, [group]);
  return { secret, full };
}
