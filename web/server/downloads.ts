/**
 * Fixed addresses for the newest apps. The page of the latest release redirects to
 * its version; unlike GitHub's API, that has no hourly limit.
 */
const REPOSITORY = 'https://github.com/MOT1209/conecter-app';
const FILES: Record<string, (version: string) => string> = {
  android: v => `Wasl-${v}.apk`,
  windows: v => `Wasl-${v}_x64-setup.exe`,
};
const FRESH_MS = 10 * 60_000;

let known: string | null = null;
let checked = 0;

export async function latestVersion(): Promise<string | null> {
  if (Date.now() - checked < FRESH_MS) return known;
  checked = Date.now();
  try {
    const response = await fetch(`${REPOSITORY}/releases/latest`, { redirect: 'manual', signal: AbortSignal.timeout(5000) });
    known = /\/tag\/v(\d+\.\d+\.\d+)$/.exec(response.headers.get('location') ?? '')?.[1] ?? known;
  } catch (error) {
    console.error('[downloads]', error);
  }
  if (!known) checked = 0; // try again next time
  return known;
}

/** Null when there is no such app. */
export async function downloadUrl(app: string): Promise<string | null> {
  if (!Object.hasOwn(FILES, app)) return null;
  const version = await latestVersion();
  return version ? `${REPOSITORY}/releases/download/v${version}/${FILES[app](version)}` : `${REPOSITORY}/releases/latest`;
}
