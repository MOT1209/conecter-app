// The server the browser tests talk to: Node's, or Cloudflare's runtime with
// SERVER=cloudflare, run from the repository's root (both need `npm run build` first).
import { spawn } from 'node:child_process';

export async function serve(port) {
  const cloudflare = process.env.SERVER === 'cloudflare';
  const server = cloudflare
    ? spawn('npx', ['--yes', 'wrangler@4', 'dev', '--port', String(port), '--var', 'ICE_SERVERS:[]', '--inspector-port', String(port + 1000)],
        { detached: true, cwd: new URL('../..', import.meta.url), env: { ...process.env, CI: '1', WRANGLER_HIDE_BANNER: 'true', WRANGLER_SEND_METRICS: 'false' } })
    : spawn(process.execPath, ['server/main.ts'], { env: { ...process.env, PORT: port, ICE_SERVERS: '[]' } });
  server.stderr.pipe(process.stderr);
  await new Promise((resolve, reject) => {
    server.on('exit', code => reject(new Error(`server ended: ${code}`)));
    server.stdout.on('data', data => { if (!cloudflare || String(data).includes('Ready on')) resolve(); });
  });
  server.stdout.resume();
  if (cloudflare) server.kill = () => process.kill(-server.pid); // npx has children
  return server;
}
