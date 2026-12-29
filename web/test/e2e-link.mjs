// How two devices meet: pictures, links that work once, and networks that allow
// no direct connection. See e2e.mjs.
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { once } from 'node:events';

const { chromium } = createRequire(import.meta.url)('playwright');
const PORT = 8098;
const BASE = `http://localhost:${PORT}`;
const shots = process.env.SHOTS;
const server = spawn(process.execPath, ['server/main.ts'], { env: { ...process.env, PORT, ICE_SERVERS: '[]' } });
server.stderr.pipe(process.stderr);
await once(server.stdout, 'data');
const browser = await chromium.launch({ env: { ...process.env, LC_ALL: 'C.UTF-8' } });
const sha = data => createHash('sha256').update(data).digest('hex');
const errors = [];
async function open(blocked = false) {
  const page = await (await browser.newContext({ locale: 'ar', viewport: { width: 420, height: 800 } })).newPage();
  if (blocked) {
    // Without the other side's addresses no direct connection is possible.
    await page.addInitScript(() => {
      RTCPeerConnection.prototype.addIceCandidate = async () => {};
      const set = RTCPeerConnection.prototype.setRemoteDescription;
      RTCPeerConnection.prototype.setRemoteDescription = function ({ type, sdp }) {
        return set.call(this, { type, sdp: sdp.replace(/a=candidate.*\r\n/g, '') });
      };
    });
  }
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  return page;
}
const pick = (page, name, buffer) => page.locator('input[type=file][multiple]:not([webkitdirectory])').first()
  .setInputFiles({ name, mimeType: 'application/octet-stream', buffer });
const row = (page, status) => page.locator(`.row[data-status="${status}"]`);
const pictures = page => page.locator('.pictures').getAttribute('aria-label');
const shot = async (page, name) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png`, fullPage: true }); };

async function onceOnly() {
  const [a, b, c] = [await open(), await open(), await open()];
  await a.goto(BASE);
  await pick(a, 'سر.txt', Buffer.from('مرة'));
  const link = await a.getByLabel('رابط الاتصال').inputValue();
  await a.getByLabel('اجعل الرابط يعمل مرة واحدة').check();
  await b.goto(link);
  await row(b, 'offered').getByRole('button', { name: 'قبول' }).click();
  await row(a, 'done').waitFor();
  assert.equal(await pictures(a), await pictures(b));
  assert.equal((await pictures(a)).split('، ').length, 4);
  await shot(a, '30-connected');
  console.log('ok - both screens show the same pictures');

  assert.ok(a.url() !== link && a.url() === b.url(), 'both moved to a new link');
  await c.goto(link);
  await c.getByText('في انتظار الجهاز الآخر').waitFor();
  await b.reload();
  await b.getByText('الجهازان متصلان').waitFor();
  assert.equal(await c.locator('.row').count(), 0);
  console.log('ok - a link that works once is useless afterwards, yet the two reconnect');

  await a.getByRole('button', { name: 'إنهاء الاتصال' }).click();
  await a.getByText('سجل الملفات').click();
  await a.locator('.log').getByText('سر.txt').waitFor();
  await a.getByRole('button', { name: 'الوضع الداكن' }).click();
  await a.reload();
  await a.getByRole('button', { name: 'الوضع الفاتح' }).waitFor();
  console.log('ok - history and theme are remembered');
}

async function relayed() {
  const [a, b] = [await open(true), await open(true)];
  const data = randomBytes(20 * 1024 * 1024);
  await a.goto(BASE);
  await pick(a, 'بعيد.bin', data);
  await b.goto(await a.getByLabel('رابط الاتصال').inputValue());
  await row(b, 'offered').getByRole('button', { name: 'قبول' }).click({ timeout: 45_000 });
  await b.getByText('عبر خادمنا').waitFor();
  await b.waitForFunction(() => document.querySelector('.wordmark.moving') && document.querySelector('.overall'), null, { polling: 5 });
  await row(b, 'done').waitFor();
  await row(a, 'done').waitFor();
  assert.equal(await pictures(a), await pictures(b));
  const download = b.waitForEvent('download');
  await row(b, 'done').getByRole('button', { name: 'حفظ' }).click();
  assert.equal(sha(await readFile(await (await download).path())), sha(data), 'content differs');
  await shot(b, '31-relayed');
  await a.reload();
  await a.getByText('الجهازان متصلان').waitFor({ timeout: 45_000 });
  console.log('ok - works through the server when networks block a direct connection');
}

async function refused() {
  const [a, b] = [await open(), await open()];
  for (const page of [a, b]) {
    await page.addInitScript(() => {
      const set = RTCPeerConnection.prototype.setLocalDescription;
      RTCPeerConnection.prototype.setLocalDescription = function () {
        RTCPeerConnection.prototype.setLocalDescription = set;
        return Promise.reject(new DOMException('refused once', 'OperationError'));
      };
    });
  }
  await a.goto(BASE);
  await pick(a, 'ثانية.txt', Buffer.from('مرتين'));
  await b.goto(await a.getByLabel('رابط الاتصال').inputValue());
  await row(b, 'offered').waitFor({ timeout: 12_000 }); // before the 15 s timeout
  assert.equal(await b.getByText('عبر خادمنا').count(), 0, 'still direct');
  console.log('ok - starts over at once when the browser refuses to connect');
}

async function pictureBatch() {
  const [a, b] = [await open(), await open()];
  await a.goto(BASE);
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==', 'base64');
  await a.locator('input[type=file][multiple]:not([webkitdirectory])').first().setInputFiles(
    ['واحد.png', 'اثنان.png'].map(name => ({ name, mimeType: 'image/png', buffer: png })));
  await b.goto(await a.getByLabel('رابط الاتصال').inputValue());
  await b.getByRole('button', { name: 'قبول الكل' }).click();
  await b.locator('.gallery img').nth(1).waitFor();
  await b.locator('.burst').waitFor({ state: 'attached' });
  await shot(b, '32-pictures');
  console.log('ok - received pictures show side by side, with a little celebration');
}

try {
  await Promise.all([onceOnly(), relayed(), refused(), pictureBatch()]);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  server.kill();
}
