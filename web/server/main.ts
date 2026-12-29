import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { downloadUrl, latestVersion } from './downloads.ts';
import { attachSignaling } from './signaling.ts';

const PORT = Number(process.env.PORT ?? 8080);
const DIST = fileURLToPath(new URL('../dist', import.meta.url));

/** JSON array of RTCIceServer. Add a TURN server here for networks that block
 *  direct connections, e.g. [{"urls":"turn:host:3478","username":"u","credential":"p"}] */
const iceServers = process.env.ICE_SERVERS
  ? JSON.parse(process.env.ICE_SERVERS)
  : [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }];

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2', '.woff': 'font/woff',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json',
};
const HEADERS = {
  'Content-Security-Policy':
    "default-src 'self'; font-src 'self' data:; connect-src 'self' ws: wss:; img-src 'self' data: blob:; media-src blob:; " +
    "style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
};

const server = createServer(async (request, response) => {
  const path = (request.url ?? '/').split('?')[0];
  if (path === '/config.json') {
    response.writeHead(200, { ...HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    response.end(JSON.stringify({ iceServers }));
    return;
  }
  // The Windows app asks too, to say when there is a newer version.
  if (path === '/downloads.json') {
    response.writeHead(200, { ...HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' });
    response.end(JSON.stringify({ version: await latestVersion() }));
    return;
  }
  const download = path.startsWith('/download/') && await downloadUrl(path.slice('/download/'.length));
  if (download) {
    response.writeHead(302, { ...HEADERS, Location: download, 'Cache-Control': 'no-store' });
    response.end();
    return;
  }
  // Normally the service worker takes this; without it, at least open the app.
  if (path === '/share') {
    response.writeHead(303, { ...HEADERS, Location: '/' });
    response.end();
    return;
  }
  try {
    const file = normalize(join(DIST, path === '/' ? 'index.html' : decodeURIComponent(path)));
    if (!file.startsWith(DIST + sep)) throw new Error('outside dist');
    const body = await readFile(file);
    response.writeHead(200, {
      ...HEADERS,
      'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream',
      'Cache-Control': path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
    });
    response.end(body);
  } catch {
    response.writeHead(404, { ...HEADERS, 'Content-Type': 'text/plain' });
    response.end('Not found');
  }
});

attachSignaling(server);
server.listen(PORT, () => console.log(`Wasl web on http://localhost:${PORT}`));
