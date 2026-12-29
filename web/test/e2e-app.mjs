// The page inside the Android app: a stand-in for WebBridge.kt receives what the
// page asks for. Needs `npm run build` first and Playwright with Chromium.
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import assert from 'node:assert/strict';
import { once } from 'node:events';

const { chromium, devices } = createRequire(import.meta.url)('playwright');
const PORT = 8095;
const BASE = `http://localhost:${PORT}`;
const server = spawn(process.execPath, ['server/main.ts'], { env: { ...process.env, PORT, ICE_SERVERS: '[]' } });
server.stderr.pipe(process.stderr);
await once(server.stdout, 'data');
const browser = await chromium.launch({ env: { ...process.env, LC_ALL: 'C.UTF-8' } });

const files = new Map(); // id → what the app has been given
const busy = [];
const shared = [];
const pending = []; // what another app shared to this one
let full = false;
function app(message) {
  const { id, op, ...rest } = JSON.parse(message);
  if (op === 'busy') { busy.push(rest.on); return null; }
  if (op === 'notify') return null;
  if (op === 'shared') {
    const files = pending.splice(0);
    return files.length ? JSON.stringify({ shared: { text: 'من تطبيق آخر', files } }) : null;
  }
  if (op === 'share') { shared.push(rest.text); return null; }
  if (op === 'open') files.set(id, { ...rest, parts: [], state: 'open' });
  const file = files.get(id);
  if (op === 'write') {
    if (full) return JSON.stringify({ id, error: 'No space left on device' });
    file.parts.push(Buffer.from(rest.data, 'base64'));
  }
  if (op === 'close') file.state = 'closed';
  if (op === 'discard') file.state = 'discarded';
  return JSON.stringify({ id });
}

try {
  const pixel = devices['Pixel 7'];
  const inside = await browser.newContext({
    ...pixel, locale: 'ar', userAgent: pixel.userAgent.replace('Android 14; Pixel 7', 'Android 14; Pixel 7; wv'),
  });
  await inside.exposeFunction('toApp', app);
  await inside.addInitScript(() => {
    delete Navigator.prototype.share; // WebView has none
    window.waslApp = {
      onmessage: null,
      async postMessage(message) {
        const data = await window.toApp(message);
        if (data) this.onmessage({ data });
      },
    };
  });
  const a = await inside.newPage();
  const b = await (await browser.newContext({ ...devices['Desktop Chrome'], locale: 'ar' })).newPage();
  const errors = [];
  for (const page of [a, b]) page.on('pageerror', e => errors.push(String(e)));

  await b.goto(BASE);
  const video = randomBytes(10 * 1024 * 1024 + 7);
  const input = page => page.locator('input[type=file][multiple]:not([webkitdirectory])').first();
  await input(b).setInputFiles([
    { name: 'فيديو.mp4', mimeType: 'video/mp4', buffer: video },
    { name: 'فارغ.txt', mimeType: 'text/plain', buffer: Buffer.alloc(0) },
  ]);
  await a.goto(await b.getByLabel('رابط الاتصال').inputValue());
  await a.getByRole('button', { name: 'قبول الكل' }).click();
  const done = a.locator('.row[data-status="done"]');
  await done.nth(1).waitFor();
  assert.equal(await a.locator('input[webkitdirectory]').count(), 0, 'WebView cannot pick folders');
  assert.equal(await a.getByText('المتصفح المدمج').count(), 0);

  const video1 = done.filter({ hasText: 'فيديو' });
  full = true;
  a.once('dialog', dialog => dialog.accept());
  const alerted = a.waitForEvent('dialog');
  await video1.getByRole('button', { name: 'حفظ' }).click();
  assert.match((await alerted).message(), /تعذّر الحفظ/);
  assert.equal([...files.values()][0].state, 'discarded');
  full = false;
  files.clear();
  console.log('ok - a failed save is reported');

  for (const name of ['فيديو', 'فارغ']) {
    await done.filter({ hasText: name }).getByRole('button', { name: 'حفظ' }).click();
    await done.filter({ hasText: name }).getByText('في التنزيلات').waitFor();
  }
  const [first, second] = files.values();
  const sha = data => createHash('sha256').update(data).digest('hex');
  assert.equal(sha(Buffer.concat(first.parts)), sha(video), 'content differs');
  assert.deepEqual([first.name, first.type, first.state], ['فيديو.mp4', 'video/mp4', 'closed']);
  assert.deepEqual([second.name, second.state, Buffer.concat(second.parts).length], ['فارغ.txt', 'closed', 0]);
  console.log('ok - files are saved through the app');

  assert.ok(busy.includes(true), 'the app was never told to stay awake');
  assert.equal(busy.at(-1), false);
  console.log('ok - the app knows when something is moving');

  await a.goto('about:blank');
  await a.goto(BASE);
  await input(a).setInputFiles({ name: 'رد.txt', mimeType: 'text/plain', buffer: Buffer.from('شكرًا') });
  await a.getByRole('button', { name: 'مشاركة الرابط' }).click();
  await a.waitForTimeout(100);
  assert.deepEqual(shared, [await a.getByLabel('رابط الاتصال').inputValue()]);
  console.log('ok - links are shared through the app');

  // Shared from the gallery: the app serves the file, the page sends it.
  await inside.route('**/app-shared/0', route => route.fulfill({ body: 'jpeg', contentType: 'image/jpeg' }));
  pending.push({ url: '/app-shared/0', name: 'صورة.jpg', type: 'image/jpeg' });
  await a.goto('about:blank');
  await a.goto(BASE);
  await a.locator('.row').filter({ hasText: 'صورة.jpg' }).waitFor();
  await a.getByText('من تطبيق آخر').waitFor();
  assert.equal(await a.locator('#apps').count(), 0, 'the app must not advertise itself');
  console.log('ok - what other apps share is sent');
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  server.kill();
}
