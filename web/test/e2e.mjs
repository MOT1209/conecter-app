// Two phones exchange files through the real server and real WebRTC.
// Needs `npm run build` first and Playwright with Chromium available.
// SHOTS=<dir> also saves screenshots.
import { createRequire } from 'node:module';
import { execFileSync, spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { once } from 'node:events';

const { chromium, devices } = createRequire(import.meta.url)('playwright');
const PORT = 8093;
const BASE = `http://localhost:${PORT}`;
const shots = process.env.SHOTS;
const server = spawn(process.execPath, ['server/main.ts'], { env: { ...process.env, PORT, ICE_SERVERS: '[]' } });
server.stderr.pipe(process.stderr);
await once(server.stdout, 'data');

// Without a UTF-8 locale Chromium on Linux drops Arabic file names.
const browser = await chromium.launch({
  env: { ...process.env, LC_ALL: 'C.UTF-8' },
  args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
});
const sha = data => createHash('sha256').update(data).digest('hex');
const errors = [];
async function phone(name, options = {}) {
  const context = await browser.newContext({ locale: 'ar', permissions: ['microphone'], ...devices[name], ...options });
  // Headless Chromium has no share sheet; phones do.
  await context.addInitScript(() => {
    window.shared = [];
    navigator.canShare = () => true;
    navigator.share = async data => {
      window.shared.push(data.files?.map(f => f.name));
      if (window.shareFails) throw new DOMException('blocked', 'NotAllowedError');
    };
  });
  const page = await context.newPage();
  page.on('pageerror', e => errors.push(`${name}: ${e}`));
  page.on('console', m => { if (m.type() === 'error') errors.push(`${name}: ${m.text()}`); });
  return page;
}
const shot = async (page, name) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png`, fullPage: true }); };
const rows = (page, status) => page.locator(`.row[data-status="${status}"]`);

async function fits(page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  assert.ok(overflow <= 0, `page overflows by ${overflow}px`);
}

try {
  const a = await phone('Pixel 7');
  const b = await phone('iPhone 14', { colorScheme: 'dark' });
  await a.goto(BASE);
  await fits(a);
  await shot(a, '1-home');

  const video = randomBytes(40 * 1024 * 1024);
  const photo = await a.locator('.wordmark').screenshot();
  await a.locator('input[type=file][multiple]:not([webkitdirectory])').first().setInputFiles([
    { name: 'صورة العائلة.png', mimeType: 'image/png', buffer: photo },
    { name: 'رحلة.bin', mimeType: 'application/octet-stream', buffer: video },
  ]);
  const link = await a.getByLabel('رابط الاتصال').inputValue();
  await a.locator('.qr').waitFor();
  await shot(a, '2-invite');

  await b.goto(link);
  await rows(b, 'offered').nth(1).waitFor();
  await shot(b, '3-offer');
  await b.getByRole('button', { name: 'قبول الكل' }).click();
  await rows(b, 'done').nth(1).waitFor();
  await rows(a, 'done').nth(1).waitFor();
  await shot(b, '4-received');
  await shot(a, '5-sent');

  // iPhone: saving opens the share sheet, and downloads if that is refused.
  const saveTrip = rows(b, 'done').filter({ hasText: 'رحلة' }).getByRole('button', { name: 'حفظ' });
  await saveTrip.click();
  await b.waitForFunction(() => window.shared.length === 1);
  await b.evaluate(() => { window.shareFails = true; });
  const saved = b.waitForEvent('download');
  await saveTrip.click();
  assert.equal(sha(await readFile(await (await saved).path())), sha(video), 'content differs');
  console.log('ok - phone to phone, 40 MB intact');

  await b.locator('input[type=file][multiple]:not([webkitdirectory])').first().setInputFiles({ name: 'رد.txt', mimeType: 'text/plain', buffer: Buffer.from('شكرًا') });
  await rows(a, 'offered').getByRole('button', { name: 'قبول' }).click();
  await rows(a, 'done').filter({ hasText: 'رد' }).waitFor();
  // Android: saving downloads at once; sharing is a separate button.
  const reply = a.waitForEvent('download');
  await rows(a, 'done').filter({ hasText: 'رد' }).getByRole('button', { name: 'حفظ' }).click();
  assert.equal((await readFile(await (await reply).path())).toString(), 'شكرًا');
  assert.equal((await reply).suggestedFilename(), 'رد.txt');
  assert.deepEqual(await a.evaluate(() => window.shared), []);
  await shot(a, '6-saved');
  await a.getByRole('button', { name: 'مشاركة رد.txt' }).click();
  assert.deepEqual(await a.evaluate(() => window.shared), [['رد.txt']]);
  console.log('ok - the other direction');

  await b.getByLabel('نص للإرسال').fill('https://example.com/صفحة');
  await b.getByRole('button', { name: 'إرسال' }).click();
  await a.getByText('https://example.com/صفحة').waitFor();
  await a.getByRole('link', { name: 'فتح الرابط' }).waitFor();
  await shot(a, '7-text');
  console.log('ok - text and links');

  // Extras: a folder, a voice note and a shrunken photo.
  const folder = await mkdtemp(join(tmpdir(), 'wasl-'));
  await mkdir(join(folder, 'رحلة', 'صور'), { recursive: true });
  await writeFile(join(folder, 'رحلة', 'اقرأ.txt'), 'مرحبا');
  await writeFile(join(folder, 'رحلة', 'صور', 'a.bin'), video.subarray(0, 100_000));
  await b.locator('input[webkitdirectory]').setInputFiles(join(folder, 'رحلة'));
  await rows(a, 'offered').filter({ hasText: 'رحلة.zip' }).getByRole('button', { name: 'قبول' }).click();
  const zipped = a.waitForEvent('download');
  await rows(a, 'done').filter({ hasText: 'رحلة.zip' }).getByRole('button', { name: 'حفظ' }).click();
  execFileSync('python3', ['-I', '-c', `
import sys, zipfile
z = zipfile.ZipFile(sys.argv[1])
assert z.testzip() is None
assert sorted(z.namelist()) == sorted(['رحلة/اقرأ.txt', 'رحلة/صور/a.bin']), z.namelist()
assert z.read('رحلة/اقرأ.txt').decode() == 'مرحبا'`, await (await zipped).path()]);
  console.log('ok - folder as a zip');

  await b.getByRole('button', { name: 'تسجيل صوتي' }).click();
  await b.waitForTimeout(1500);
  await b.getByRole('button', { name: 'إيقاف وإرسال' }).click();
  await rows(a, 'offered').filter({ hasText: 'تسجيل' }).getByRole('button', { name: 'قبول' }).click();
  await rows(a, 'done').filter({ hasText: 'تسجيل' }).locator('audio').waitFor();
  console.log('ok - voice note');

  const big = Buffer.from(await b.evaluate(async () => {
    const c = Object.assign(document.createElement('canvas'), { width: 4000, height: 3000 });
    const x = c.getContext('2d');
    for (let i = 0; i < 4000; i++) { x.fillStyle = `hsl(${i * 7},80%,50%)`; x.fillRect((i * 97) % 4000, (i * 57) % 3000, 60, 60); }
    return (await new Promise(r => c.toBlob(r, 'image/jpeg', 1))).arrayBuffer().then(d => [...new Uint8Array(d)]);
  }));
  await b.getByLabel('تصغير الصور').check();
  await b.locator('input[type=file][multiple]').first().setInputFiles({ name: 'كبيرة.jpg', mimeType: 'image/jpeg', buffer: big });
  await rows(a, 'offered').filter({ hasText: 'كبيرة' }).getByRole('button', { name: 'قبول' }).click();
  const small = rows(a, 'done').filter({ hasText: 'كبيرة' }).locator('img');
  await small.waitFor();
  assert.equal(await small.evaluate(async img => { await img.decode(); return img.naturalWidth; }), 2048);
  await shot(a, '9-extras');
  console.log('ok - photo shrunk');

  // Joining by typing the code, in English.
  const [d, e] = [await phone('Pixel 7', { locale: 'en-US' }), await phone('iPhone 14', { locale: 'en-US' })];
  await d.goto(BASE);
  await fits(d);
  await shot(d, '10-english');
  await d.getByRole('button', { name: 'Receive files' }).click();
  const shown = d.locator('.code bdi').filter({ hasText: /^\d{4}$/ });
  let code = await shown.innerText();
  await shot(d, '11-code');
  await e.goto(BASE);
  await e.getByLabel('Connection code').fill(code);
  await e.getByRole('button', { name: 'Connect' }).click();
  await shot(e, '12-asking');
  await d.getByRole('button', { name: 'Decline' }).click();
  await e.getByText('did not allow it').waitFor();
  code = await shown.innerText();
  // Arabic digits work too.
  await e.getByLabel('Connection code').fill(code.replace(/\d/g, n => String.fromCharCode(0x660 + Number(n))));
  await e.getByRole('button', { name: 'Connect' }).click();
  await d.getByRole('button', { name: 'Allow' }).waitFor();
  await shot(d, '13-request');
  await d.getByRole('button', { name: 'Allow' }).click();
  await d.getByText('Connected.').waitFor();
  for (const page of [d, e]) {
    assert.ok(!/[\u0600-\u06ff]/.test(await page.locator('main').innerText()), 'untranslated text');
  }
  console.log('ok - joined by four digits after approval, in English');

  // Saving each other, then connecting with one tap.
  await d.getByRole('button', { name: 'Save this device' }).click();
  await e.getByRole('button', { name: 'Not now' }).click();
  await d.getByText('did not agree').waitFor();
  await d.getByRole('button', { name: 'Save this device' }).click();
  await shot(e, '14-save');
  await e.getByRole('button', { name: 'Save device', exact: true }).click();
  await d.getByText('Device saved.').waitFor();
  await d.getByRole('button', { name: 'End', exact: true }).click();
  await e.getByRole('button', { name: 'End', exact: true }).click();
  await d.getByText('Ready now').waitFor();
  await e.getByText('Ready now').waitFor();
  await fits(d);
  await shot(d, '15-devices');
  await d.getByRole('button', { name: 'Connect to iPhone' }).click();
  await d.getByText('Connected to iPhone').waitFor();
  await e.getByText('Connected to Android phone').waitFor();
  assert.ok(!d.url().includes('#'), 'a saved secret must not be in the address');
  // Leaving must not pull anyone back in.
  await e.getByRole('button', { name: 'End', exact: true }).click();
  await d.getByText('Waiting for iPhone').waitFor();
  await e.waitForTimeout(1000);
  await e.getByText('Your devices').waitFor();
  await d.getByRole('button', { name: 'End', exact: true }).click();

  // Calling while the other side is closed, with files already picked.
  await e.goto('about:blank');
  await d.getByText('Wasl is not open there').waitFor();
  await d.locator('input[type=file][multiple]:not([webkitdirectory])').first().setInputFiles({ name: 'later.txt', mimeType: 'text/plain', buffer: Buffer.from('x') });
  await d.getByText('Or send to a saved device').waitFor();
  await shot(d, '16-send-to');
  await d.getByRole('button', { name: 'Connect to iPhone' }).click();
  await d.getByText('Waiting for iPhone').waitFor();
  assert.equal(await d.locator('.qr').count(), 0);
  await e.goto(BASE);
  await rows(e, 'offered').filter({ hasText: 'later.txt' }).getByRole('button', { name: 'Accept' }).click();
  await rows(d, 'done').filter({ hasText: 'later.txt' }).waitFor();
  await d.getByRole('button', { name: 'End', exact: true }).click();
  await e.getByRole('button', { name: 'End', exact: true }).click();
  await d.getByRole('button', { name: 'Edit' }).click();
  d.once('dialog', dialog => dialog.accept('Mum'));
  await d.getByRole('button', { name: 'Rename iPhone' }).click();
  d.once('dialog', dialog => dialog.accept());
  await d.getByRole('button', { name: 'Remove Mum' }).click();
  await d.getByText('Your devices').waitFor({ state: 'detached' });
  await e.getByText('Wasl is not open there').waitFor();
  console.log('ok - saved devices');

  // What Android does when the user picks Wasl in the gallery's share menu.
  const s = await phone('Pixel 7');
  await s.goto(BASE);
  await s.evaluate(async () => {
    await navigator.serviceWorker.ready;
    const form = Object.assign(document.createElement('form'), {
      action: '/share', method: 'POST', enctype: 'multipart/form-data',
    });
    form.innerHTML = '<input type=file name=files multiple><input name=text value="من المعرض">';
    const data = new DataTransfer();
    data.items.add(new File(['jpeg'], 'صورة المعرض.jpg', { type: 'image/jpeg' }));
    form.elements[0].files = data.files;
    document.body.append(form);
    form.submit();
  });
  await s.getByText('صورة المعرض.jpg').waitFor();
  await s.getByText('من المعرض', { exact: true }).waitFor();
  await s.getByLabel('رابط الاتصال').waitFor();
  assert.equal(new URL(s.url()).search, '');
  await shot(s, '8-shared');
  console.log('ok - shared from another app');

  const c = await phone('Pixel 7');
  await c.goto(link);
  await c.getByText('هذا الرابط مستخدم بين جهازين').waitFor();
  console.log('ok - a third device is refused');

  await b.reload();
  await b.getByText('الجهازان متصلان').waitFor();
  await a.locator('input[type=file][multiple]:not([webkitdirectory])').first().setInputFiles({ name: 'بعد.txt', mimeType: 'text/plain', buffer: Buffer.from('x') });
  await rows(b, 'offered').getByRole('button', { name: 'قبول' }).click();
  await rows(a, 'done').filter({ hasText: 'بعد' }).waitFor();
  console.log('ok - reconnects after a reload');

  // The receiver closes the page halfway: it continues without asking again.
  const input = page => page.locator('input[type=file][multiple]:not([webkitdirectory])').first();
  const long = { name: 'طويل.bin', mimeType: 'application/octet-stream', buffer: video };
  const halfway = page => page.waitForFunction(() => {
    const bar = document.querySelector('.row[data-status=active] progress');
    return bar && bar.value > bar.max * 0.2 && bar.value < bar.max * 0.9;
  }, null, { polling: 5 });
  const savedAs = async (page, row) => {
    const file = page.waitForEvent('download');
    await page.evaluate(() => { window.shareFails = true; });
    await row.getByRole('button', { name: 'حفظ' }).click();
    return sha(await readFile(await (await file).path()));
  };
  await input(a).setInputFiles(long);
  await rows(b, 'offered').getByRole('button', { name: 'قبول' }).click();
  await halfway(b);
  await b.waitForTimeout(0);
  await b.goto('about:blank');
  await b.goto(link);
  const back = rows(b, 'done').filter({ hasText: 'طويل' });
  await back.waitFor();
  assert.equal(await savedAs(b, back), sha(video), 'resumed content differs');
  console.log('ok - continues after the receiver closed the page');

  // The sender closes the page: picking the same file again continues it.
  const long2 = { ...long, name: 'ثانٍ.bin', buffer: Buffer.from(video).reverse() };
  await input(a).setInputFiles(long2);
  await rows(b, 'offered').getByRole('button', { name: 'قبول' }).click();
  await halfway(b);
  await a.goto('about:blank');
  await b.getByText('سيُستأنف').waitFor();
  await b.waitForTimeout(1000); // what arrived is recorded twice a second
  await b.goto('about:blank');
  await b.goto(BASE);
  await b.locator('[data-kept=partial]').filter({ hasText: 'ثانٍ' }).waitFor();
  await fits(b);
  await shot(b, '17-kept');
  await b.goto('about:blank');
  await a.goto(link);
  await b.goto(link);
  await a.getByText('الجهازان متصلان').waitFor();
  await input(a).setInputFiles(long2);
  await rows(b, 'offered').getByText('سابقًا').waitFor();
  await shot(b, '18-continue');
  await rows(b, 'offered').getByRole('button', { name: 'قبول' }).click();
  await rows(b, 'done').filter({ hasText: 'ثانٍ' }).waitFor();
  // Closed before saving: the file is still there.
  await b.goto('about:blank');
  await b.goto(BASE);
  const unsaved = b.locator('[data-kept=done]').filter({ hasText: 'ثانٍ' });
  assert.equal(await savedAs(b, unsaved), sha(long2.buffer), 'kept content differs');
  assert.equal(await b.locator('[data-kept]').filter({ hasText: 'طويل' }).count(), 0, 'saved files are not offered again');
  console.log('ok - continues after the sender closed the page');

  await b.close();
  await a.getByText('في انتظار الجهاز الآخر').waitFor();
  console.log('ok - notices the other side leaving');

  for (const page of [a, c, d, s]) await fits(page);
  assert.deepEqual(errors, []);
  console.log('ok - no page errors');
} finally {
  await browser.close();
  server.kill();
}
