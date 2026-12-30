import { check } from '@tauri-apps/plugin-updater';
import { getVersion } from '@tauri-apps/api/app';
import { relaunch } from '@tauri-apps/plugin-process';
import { invoke } from '@tauri-apps/api/core';

export interface UpdateInfo {
  version: string;
  notes?: string;
  /** Where to download it, when it is not signed for updating by itself. */
  page?: string;
}

const SITE = 'https://conecter-app.onrender.com';

/** Installed from the Microsoft Store, which updates it; Wasl must not do so itself. */
export const isPackaged = () => invoke<boolean>('is_packaged').catch(() => false);

/** Whether version `a` is after `b`; both are numbers with dots. */
export function isNewer(a: string, b: string): boolean {
  const [x, y] = [a, b].map(v => v.split('.').map(Number));
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
  return false;
}

/** Releases without a signed package still have a page to download from. */
async function newerOnSite(): Promise<UpdateInfo | null> {
  try {
    const { version } = await (await fetch(`${SITE}/downloads.json`)).json() as { version: string | null };
    return version && isNewer(version, await getVersion()) ? { version, page: `${SITE}/download/windows` } : null;
  } catch (e) {
    console.warn('[updater] site check failed:', e);
    return null;
  }
}

/**
 * Ask the update endpoint whether a newer signed build exists.
 * Returns null when we are already current, or when the check fails (offline,
 * endpoint unreachable) — a failed check must never block using the app.
 */
export async function checkForUpdate(): Promise<UpdateInfo | null> {
  if (await isPackaged()) return null;
  try {
    const update = await check();
    if (!update) return newerOnSite();
    return { version: update.version, notes: update.body };
  } catch (e) {
    console.warn('[updater] check failed:', e);
    return newerOnSite();
  }
}

/**
 * Download and install the pending update, then restart into it.
 * `onProgress` reports 0..1 while the package downloads.
 */
export async function installUpdate(onProgress?: (fraction: number) => void): Promise<void> {
  const update = await check();
  if (!update) throw new Error('لا يوجد تحديث متاح');

  let total = 0;
  let downloaded = 0;

  await update.downloadAndInstall(event => {
    switch (event.event) {
      case 'Started':
        total = event.data.contentLength ?? 0;
        break;
      case 'Progress':
        downloaded += event.data.chunkLength;
        if (total > 0) onProgress?.(Math.min(downloaded / total, 1));
        break;
      case 'Finished':
        onProgress?.(1);
        break;
    }
  });

  await relaunch();
}
