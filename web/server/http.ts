import { downloadUrl, latestVersion } from './downloads.ts';

/** The few addresses that are not files, the same under Node and on Cloudflare. */
export const HEADERS = {
  'Content-Security-Policy':
    "default-src 'self'; font-src 'self' data:; connect-src 'self' ws: wss:; img-src 'self' data: blob:; media-src blob:; " +
    "style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
};

/** JSON array of RTCIceServer. Add a TURN server here for networks that block
 *  direct connections, e.g. [{"urls":"turn:host:3478","username":"u","credential":"p"}] */
export const ice = (setting: string | undefined): unknown => setting
  ? JSON.parse(setting)
  : [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }];

export interface Answer { status: number; headers: Record<string, string>; body?: string }

const answer = (status: number, headers: Record<string, string>, body?: string): Answer =>
  ({ status, headers: { ...HEADERS, 'Cache-Control': 'no-store', ...headers }, body });
const json = (data: object, headers: Record<string, string> = {}) =>
  answer(200, { 'Content-Type': 'application/json', ...headers }, JSON.stringify(data));

/** Null when `path` is for a file. */
export async function dynamic(path: string, iceServers: unknown): Promise<Answer | null> {
  if (path === '/config.json') return json({ iceServers });
  // The Windows app asks too, to say when there is a newer version.
  if (path === '/downloads.json') {
    return json({ version: await latestVersion() }, { 'Access-Control-Allow-Origin': '*' });
  }
  const download = path.startsWith('/download/') && await downloadUrl(path.slice('/download/'.length));
  if (download) return answer(302, { Location: download });
  // Normally the service worker takes this; without it, at least open the app.
  if (path === '/share') return answer(303, { Location: '/' });
  return null;
}
