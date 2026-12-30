// Asks the running app about itself through WebView2's debugging port, to check an
// installed Wasl from the outside. Used by .github/workflows/msix.yml.
//   node check-app.mjs <packaged|installer> <version> [folder for screenshots]
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { connect } from 'node:tls';
import { chromium } from 'playwright-core';

const [kind, version, shots] = process.argv.slice(2);
const packaged = kind === 'packaged';

async function retry(what, action, tries = 40) {
  for (let i = 1; ; i++) {
    try { return await action(); } catch (error) {
      if (i === tries) throw new Error(`${what}: ${error.message}`);
      await new Promise(done => setTimeout(done, 1000));
    }
  }
}

const browser = await retry('no debugging port', () => chromium.connectOverCDP('http://127.0.0.1:9222'));
const page = await retry('no window', async () => {
  const found = browser.contexts().flatMap(c => c.pages()).find(p => p.url().includes('tauri.localhost'));
  assert(found, 'page not there yet');
  return found;
});
const invoke = (command, args) => page.evaluate(([c, a]) => window.__TAURI_INTERNALS__.invoke(c, a), [command, args]);

// The interface is drawn and the two servers run.
await page.getByRole('button', { name: 'الإعدادات' }).waitFor();
const info = await retry('servers not started', async () => {
  const answer = await invoke('get_system_info');
  assert(answer.tls_fingerprint, 'no certificate yet');
  return answer;
});
for (const port of [50321, 50322]) {
  const seen = await retry(`port ${port}`, () => new Promise((resolve, reject) => {
    const socket = connect({ host: '127.0.0.1', port, rejectUnauthorized: false, timeout: 5000 }, () => {
      resolve(socket.getPeerCertificate().fingerprint256.replaceAll(':', '').toLowerCase());
      socket.destroy();
    });
    socket.on('error', reject).on('timeout', () => socket.destroy(new Error('timeout')));
  }), 10);
  assert.equal(seen, info.tls_fingerprint.replaceAll(':', '').toLowerCase(), `certificate on ${port}`);
}
const history = await invoke('get_transfer_history');
assert(Array.isArray(history));

assert.equal(await invoke('is_packaged'), packaged);
await page.getByRole('button', { name: 'الإعدادات' }).click();
await page.getByText(version, { exact: true }).waitFor();

// Who updates it.
assert.equal(await page.getByText('يحدّثه متجر Microsoft').count(), packaged ? 1 : 0);
assert.equal(await page.getByRole('button', { name: /بحث عن تحديثات|تنزيل|تحديث الآن/ }).count(), packaged ? 0 : 1);

// Starting with Windows: the user's choice from the Store, on by default otherwise.
const startup = page.getByRole('switch', { name: 'التشغيل مع بدء ويندوز' });
const isOn = () => invoke('get_autostart_enabled');
assert.equal(await isOn(), !packaged, 'startup at first');
for (const expected of [packaged, !packaged]) {
  await startup.click();
  await retry('startup switch', async () => assert.equal(await isOn(), expected), 10);
  assert.equal(await startup.getAttribute('aria-checked'), String(expected));
}

if (shots) {
  mkdirSync(shots, { recursive: true });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1.5, mobile: false });
  const shoot = async name => {
    await page.waitForTimeout(1500);
    await page.screenshot({ path: `${shots}/${name}.png`, scale: 'device' });
  };
  await page.waitForTimeout(6000); // messages at the start go away
  await shoot('2-settings');
  await page.getByText('بصمة الشهادة').scrollIntoViewIfNeeded();
  await shoot('3-security');
  await page.getByRole('button', { name: 'الرئيسية' }).click();
  await shoot('1-home');
  await page.evaluate(() => localStorage.setItem('wasl.theme', 'dark'));
  await page.reload();
  await page.waitForTimeout(6000);
  await shoot('4-home-dark');
  await cdp.send('Emulation.clearDeviceMetricsOverride');
}
console.log(JSON.stringify({ kind, version, device: info.device_id }));
await browser.close();
