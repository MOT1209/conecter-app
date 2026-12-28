import type { Transfer } from './transfers.ts';

/** On phones the share sheet is how a file reaches Photos, Files or another app. */
const isPhone = () => matchMedia('(pointer: coarse)').matches;

export async function save(transfers: Transfer[]) {
  const ready = transfers.filter(t => t.blob);
  const files = ready.map(t => new File([t.blob!], t.name, { type: t.type }));
  if (isPhone() && navigator.canShare?.({ files })) {
    try {
      await navigator.share({ files });
      return;
    } catch (error) {
      if ((error as DOMException).name === 'AbortError') return; // the user closed the sheet
    }
  }
  for (const t of ready) {
    const anchor = document.createElement('a');
    anchor.href = t.url!;
    anchor.download = t.name;
    anchor.click();
    // Browsers drop downloads fired in the same instant.
    if (ready.length > 1) await new Promise(resolve => setTimeout(resolve, 300));
  }
}
