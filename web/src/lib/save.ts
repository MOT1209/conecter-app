import type { Transfer } from './transfers.ts';
import { markSaved } from './disk.ts';
import { inApp, saveInApp } from './native.ts';

/** What saving needs to know, whether just received or kept from before. */
export type Received = Pick<Transfer, 'name' | 'type' | 'blob' | 'url' | 'kept'>;

/** iPadOS calls itself a Mac, but no Mac has a touch screen. */
export const isAppleMobile = /iPhone|iPad|iPod/.test(navigator.userAgent)
  || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

/** Browsers built into other apps (QR scanners, chats) usually ignore downloads. */
export const cannotDownload = !inApp && /; wv\)|FBAN|FBAV|Instagram|Line\//.test(navigator.userAgent);

const toFiles = (transfers: Received[]) =>
  transfers.filter(t => t.blob).map(t => new File([t.blob!], t.name, { type: t.type }));

/** Whether to offer sharing next to saving. On iPhone, saving already shares. */
export const canShare = (t: Received) =>
  !isAppleMobile && matchMedia('(pointer: coarse)').matches && !!navigator.canShare?.({ files: toFiles([t]) });

/** Open the share sheet. False when the browser could not open it. */
export async function share(transfers: Received[]): Promise<boolean> {
  const files = toFiles(transfers);
  if (!navigator.canShare?.({ files })) return false;
  try {
    await navigator.share({ files });
    for (const t of transfers) if (t.kept) markSaved(t.kept);
    return true;
  } catch (error) {
    return (error as DOMException).name === 'AbortError'; // the user closed the sheet
  }
}

/**
 * Put files on the device. The iPhone share sheet has "Save Image", the only way
 * into Photos. Android's sheet lists only apps, so there it must be a download.
 */
export async function save(transfers: Received[]): Promise<'shared' | 'downloading'> {
  if (inApp) {
    for (const t of transfers) {
      if (!t.blob) continue;
      await saveInApp(t.blob, t.name);
      if (t.kept) markSaved(t.kept);
    }
    return 'downloading';
  }
  if (isAppleMobile && await share(transfers)) return 'shared';
  const ready = transfers.filter(t => t.url);
  for (const t of ready) {
    const anchor = document.createElement('a');
    anchor.href = t.url!;
    anchor.download = t.name;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    if (t.kept) markSaved(t.kept);
    // Browsers drop downloads fired in the same instant.
    if (ready.length > 1) await new Promise(resolve => setTimeout(resolve, 300));
  }
  return 'downloading';
}
