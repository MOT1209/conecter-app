import { useEffect, useRef, useState } from 'react';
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
    const current = new Group(secret, () => {
      timer ??= setTimeout(() => { timer = undefined; setView(current.view()); }, 150);
    });
    group.current = current;
    current.add(early.current.splice(0));
    setView(current.view());
    return () => {
      clearTimeout(timer);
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
