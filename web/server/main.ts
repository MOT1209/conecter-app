import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dynamic, HEADERS, ice } from './http.ts';
import { attachSignaling } from './signaling.ts';

const PORT = Number(process.env.PORT ?? 8080);
const DIST = fileURLToPath(new URL('../dist', import.meta.url));

const iceServers = ice(process.env.ICE_SERVERS);

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2', '.woff': 'font/woff',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json',
};
const server = createServer(async (request, response) => {
  const path = (request.url ?? '/').split('?')[0];
  const answer = await dynamic(path, iceServers);
  if (answer) {
    response.writeHead(answer.status, answer.headers);
    response.end(answer.body);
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
