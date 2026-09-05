import { check } from '@tauri-apps/plugin-updater';
import { relaunch } from '@tauri-apps/plugin-process';

export interface UpdateInfo {
  version: string;
  notes?: string;
}

/**
 * Ask the update endpoint whether a newer signed build exists.
 * Returns null when we are already current, or when the check fails (offline,
 * endpoint unreachable) — a failed check must never block using the app.
 */
export async function checkForUpdate(): Promise<UpdateInfo | null> {
  try {
    const update = await check();
    if (!update) return null;
    return { version: update.version, notes: update.body };
  } catch (e) {
    console.warn('[updater] check failed:', e);
    return null;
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
