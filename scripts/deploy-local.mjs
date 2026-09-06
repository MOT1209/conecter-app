#!/usr/bin/env node
/**
 * Build and install Wasl on this machine and the attached phone, in one command.
 *
 *   node scripts/deploy-local.mjs            # both
 *   node scripts/deploy-local.mjs --desktop  # Windows installer only
 *   node scripts/deploy-local.mjs --android  # signed APK only
 *
 * Builds run STRICTLY ONE AT A TIME: running the Tauri and Gradle release
 * builds concurrently exhausted this machine and made link.exe fail to
 * initialise (0xc0000142).
 */

import { execSync, spawnSync } from 'node:child_process';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const only = args.find(a => a === '--desktop' || a === '--android');
const doDesktop = !only || only === '--desktop';
const doAndroid = !only || only === '--android';

function run(cmd, cwd) {
  console.log(`\n▶ ${cmd}\n   (${cwd})`);
  execSync(cmd, { cwd, stdio: 'inherit', shell: true });
}

function newestFile(dir, ext) {
  if (!existsSync(dir)) return null;
  const hits = readdirSync(dir, { withFileTypes: true })
    .filter(e => e.isFile() && e.name.toLowerCase().endsWith(ext))
    .map(e => join(dir, e.name));
  // Newest by modification time — a lexical sort would pick "0.10" over "0.9".
  return hits.length
    ? hits.reduce((a, b) => (statSync(a).mtimeMs >= statSync(b).mtimeMs ? a : b))
    : null;
}

if (doDesktop) {
  console.log('\n═══ Desktop: building release installer ═══');
  run('npx tauri build', join(root, 'desktop'));

  const nsisDir = join(root, 'desktop/src-tauri/target/release/bundle/nsis');
  const setup = newestFile(nsisDir, '.exe');
  if (!setup) {
    console.error('✗ No NSIS installer produced — check the build output above.');
    process.exit(1);
  }

  // /S = silent: upgrades the installed copy in place.
  console.log(`\n▶ Installing ${setup}`);
  const res = spawnSync(setup, ['/S'], { stdio: 'inherit', shell: false });
  if (res.status !== 0) {
    console.error(`✗ Installer exited with ${res.status}`);
    process.exit(1);
  }
  console.log('✓ Desktop installed/updated.');
}

if (doAndroid) {
  console.log('\n═══ Android: building signed release APK ═══');
  const androidDir = join(root, 'android');
  run('./gradlew :app:assembleRelease --console=plain', androidDir);

  const apk = join(androidDir, 'app/build/outputs/apk/release/app-release.apk');
  if (!existsSync(apk)) {
    console.error('✗ No release APK produced.');
    process.exit(1);
  }

  const devices = spawnSync('adb', ['devices'], { encoding: 'utf8', shell: true });
  const connected = (devices.stdout || '')
    .split('\n').slice(1).filter(l => l.trim().endsWith('device')).length;

  if (!connected) {
    console.warn(`⚠ No phone connected over adb — APK is ready at:\n   ${apk}`);
  } else {
    run(`adb install -r "${apk}"`, root);
    console.log('✓ Phone updated.');
  }
}

console.log('\n✓ Done.');
