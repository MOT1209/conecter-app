// One phone sends to several, over the real server and real WebRTC. See e2e.mjs.
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { once } from 'node:events';

const { chromium, devices } = createRequire(import.meta.url)('playwright');
const PORT = 8094;
const BASE = `http://localhost:${PORT}`;
const shots = process.env.SHOTS;
const server = spawn(process.execPath, ['server/main.ts'], { env: { ...process.env, PORT, ICE_SERVERS: '[]' } });
server.stderr.pipe(process.stderr);
await once(server.stdout, 'data');
const browser = await chromium.launch({ env: { ...process.env, LC_ALL: 'C.UTF-8' } });
const sha = data => createHash('sha256').update(data).digest('hex');
const errors = [];
async function phone(name, locale = 'ar', saved = []) {
  const context = await browser.newContext({ locale, ...devices[name] });
  await context.addInitScript(list => { if (list.length) localStorage.setItem('wasl-devices', JSON.stringify(list)); }, saved);
  const page = await context.newPage();
  page.on('pageerror', e => errors.push(`${name}: ${e}`));
  page.on('console', m => { if (m.type() === 'error') errors.push(`${name}: ${m.text()}`); });
  return page;
}
async function shot(page, name) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  assert.ok(overflow <= 0, `${name} overflows by ${overflow}px`);
  if (shots) await page.screenshot({ path: `${shots}/${name}.png`, fullPage: true });
}
const pick = (page, ...files) => page.locator('input[type=file][multiple]:not([webkitdirectory])').first().setInputFiles(files);
const file = (name, buffer) => ({ name, mimeType: 'application/octet-stream', buffer });
const row = (page, text, status) => page.locator(status ? `.row[data-status="${status}"]` : '.row').filter({ hasText: text });
const accept = (page, text) => row(page, text, 'offered').getByRole('button', { name: 'قبول' }).click();

try {
  const secret = 'AbCdEfGhIjKlMnOpQrStUv';
  const saved = id => [{ id, name: 'جهاز أمي', secret }];
  const host = await phone('Pixel 7', 'ar', saved('mum'));
  const [b, c] = [await phone('iPhone 14'), await phone('Pixel 7')];
  const trip = randomBytes(20 * 1024 * 1024);
  await host.goto(BASE);
  await pick(host, file('رحلة.bin', trip), file('صغير.txt', Buffer.from('مرحبا')));
  await host.getByRole('button', { name: 'إرسال إلى أكثر من جهاز' }).click();
  const link = await host.getByLabel('رابط الاتصال').inputValue();
  assert.match(link, /#g\./);
  await row(host, 'رحلة').getByText('جاهز للإرسال').waitFor();
  await shot(host, '20-group-invite');

  // One opens the link, the other types the code.
  await b.goto(link);
  await row(b, 'رحلة', 'offered').waitFor();
  await host.getByRole('button', { name: 'إضافة جهاز آخر' }).click();
  const code = await host.locator('.code bdi').filter({ hasText: /^\d{4}$/ }).innerText();
  await c.goto(BASE);
  await c.getByLabel('رقم الاتصال').fill(code);
  await c.getByRole('button', { name: 'اتصال', exact: true }).click();
  await host.getByRole('button', { name: 'سماح' }).click();
  await row(c, 'رحلة', 'offered').waitFor();
  assert.equal(await b.getByRole('button', { name: 'حفظ هذا الجهاز' }).count(), 0);
  await b.getByRole('button', { name: 'قبول الكل' }).click();
  await c.getByRole('button', { name: 'قبول الكل' }).click();
  await row(host, 'رحلة').getByText('وصل إلى 2 من 2').waitFor();
  await host.getByText('وصله كل شيء').nth(1).waitFor();
  for (const page of [b, c]) {
    const download = page.waitForEvent('download');
    await page.evaluate(() => { navigator.canShare = () => false; });
    await row(page, 'رحلة', 'done').getByRole('button', { name: 'حفظ' }).click();
    assert.equal(sha(await readFile(await (await download).path())), sha(trip), 'content differs');
  }
  console.log('ok - one file to two devices, intact');

  await host.getByLabel('نص للإرسال').fill('نلتقي الساعة 5');
  await host.getByRole('button', { name: 'إرسال', exact: true }).click();
  await b.getByText('نلتقي الساعة 5').waitFor();
  await c.getByText('نلتقي الساعة 5').waitFor();
  await pick(b, file('رد.txt', Buffer.from('شكرًا')));
  await accept(host, 'رد.txt');
  await row(host, 'رد.txt', 'done').waitFor();
  await host.getByText('من آيفون').waitFor();
  assert.equal(await row(c, 'رد.txt').count(), 0, 'members must not see each other');
  console.log('ok - texts to all, and a member sending back');

  // A saved device joins with one tap, and gets what was sent before.
  const mum = await phone('Pixel 7', 'ar', saved('host'));
  await mum.goto(BASE);
  await mum.getByText('جاهز الآن').waitFor();
  await host.getByRole('button', { name: 'اتصال بجهاز جهاز أمي' }).click();
  await row(mum, 'رحلة', 'offered').waitFor();
  await mum.getByText('نلتقي الساعة 5').waitFor();
  await row(host, 'رحلة').getByText('وصل إلى 2 من 3').waitFor();
  console.log('ok - a saved device joins with one tap');

  await host.getByRole('button', { name: 'إخفاء الرابط' }).click();
  await shot(host, '21-group');

  // Closing a member's page and coming back; then the host's.
  await c.goto('about:blank');
  await host.getByText('أُغلقت الصفحة عليه').waitFor();
  await c.goto(link);
  await pick(host, file('بعد.txt', Buffer.from('x')));
  await accept(c, 'بعد.txt');
  await row(c, 'بعد.txt', 'done').waitFor();
  await host.reload();
  await host.locator('[data-member=connected]').nth(1).waitFor();
  await pick(host, file('ثالث.txt', Buffer.from('y')));
  await accept(b, 'ثالث.txt');
  await accept(c, 'ثالث.txt');
  await row(host, 'ثالث.txt').getByText('وصل إلى 2 من 2').waitFor();
  console.log('ok - members and host can come back');

  host.on('dialog', dialog => dialog.accept());
  await host.getByRole('button', { name: 'إزالة آيفون' }).click();
  await b.getByText('في انتظار المرسل').waitFor();
  await shot(b, '22-group-waiting');
  await b.reload();
  await b.getByText('في انتظار المرسل').waitFor();
  await b.waitForTimeout(1500);
  assert.equal(await host.locator('[data-member]').count(), 1, 'a removed device came back');
  await host.getByRole('button', { name: 'إنهاء الاتصال' }).click();
  await host.getByRole('button', { name: 'اختيار ملفات للإرسال' }).waitFor();
  await c.getByText('في انتظار المرسل').waitFor();
  console.log('ok - removing a device, and ending');

  const en = await phone('Pixel 7', 'en-US');
  await en.goto(BASE);
  await en.getByRole('button', { name: 'Receive files' }).click();
  await en.getByRole('button', { name: 'Send to several devices' }).click();
  await en.getByText('Share this link with everyone').waitFor();
  assert.ok(!/[\u0600-\u06ff]/.test(await en.locator('main').innerText()), 'untranslated text');
  assert.deepEqual(errors, []);
  console.log('ok - in English, no page errors');
} finally {
  await browser.close();
  server.kill();
}
