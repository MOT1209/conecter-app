/**
 * Takes the pictures of the three steps on the first page, from the built site.
 * Run after changing those screens: `npm run build && node scripts/screens.mjs`.
 * Needs Playwright and ImageMagick.
 */
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { rm } from 'node:fs/promises';
import { createRequire } from 'node:module';

const { chromium } = createRequire(process.env.PLAYWRIGHT ?? import.meta.url)('playwright');
const server = spawn(process.execPath, ['server/main.ts'], { env: { ...process.env, PORT: '8095', ICE_SERVERS: '[]' } });
await once(server.stdout, 'data');
const browser = await chromium.launch({ env: { ...process.env, LC_ALL: 'C.UTF-8' } });

/** Three pictures of one shape, each framed around what its step is about. */
async function shot(page, name, selector) {
  // Only what matters for the step, small enough to fit the frame.
  await page.addStyleTag({ content: '.qr { width: 120px !important; height: auto } .waiting, input.link, .invite .actions, .invite > .note, .option, .save-device, .notify, .check { display: none !important }' });
  const box = await page.locator(selector).first().boundingBox();
  const png = `public/screens/${name}.png`;
  const width = 390, height = 260;
  const y = Math.max(0, box.y + (await page.evaluate(() => scrollY)) - 4);
  await page.screenshot({ path: png, clip: { x: 0, y, width, height }, fullPage: true });
  execFileSync('convert', [png, '-resize', '720x480', '-quality', '82', `public/screens/${name}.webp`]);
  await rm(png);
}

await Promise.all(['ar', 'en'].flatMap(lang => ['light', 'dark'].map(async theme => {
  const open = async () => {
    const context = await browser.newContext({ locale: lang, colorScheme: theme, viewport: { width: 390, height: 800 }, deviceScaleFactor: 2, reducedMotion: 'reduce' });
    return context.newPage();
  };
  const [a, b] = [await open(), await open()];
  await a.goto('http://localhost:8095');
  await shot(a, `1-${lang}-${theme}`, '.tool');
  await a.locator('input[type=file][multiple]:not([webkitdirectory])').first()
    .setInputFiles({ name: lang === 'ar' ? 'رحلة البحر.jpg' : 'beach trip.jpg', mimeType: 'image/jpeg', buffer: Buffer.alloc(2_400_000) });
  await a.locator('.code bdi').filter({ hasText: /\d{4}/ }).waitFor();
  await shot(a, `2-${lang}-${theme}`, '.qr');
  await b.goto(await a.locator('input.link').inputValue());
  await b.locator('.row[data-status=offered]').waitFor();
  await shot(b, `3-${lang}-${theme}`, '.status');
})));
await browser.close();
server.kill();
