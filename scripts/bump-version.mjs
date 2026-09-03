#!/usr/bin/env node
// Bump the version across every place DeviceLink records it.
//   node scripts/bump-version.mjs 0.2.1
//
// Touches:
//   desktop/src-tauri/tauri.conf.json   version
//   desktop/src-tauri/Cargo.toml        [package] version   (run `cargo update -p desktop` after)
//   desktop/package.json                version
//   android/app/build.gradle.kts        versionName + versionCode (auto-incremented)

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const version = process.argv[2];

if (!version || !/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(version)) {
  console.error('Usage: node scripts/bump-version.mjs <x.y.z[-tag]>');
  process.exit(1);
}

const edits = [];

function patch(rel, fn) {
  const path = join(root, rel);
  const before = readFileSync(path, 'utf8');
  const after = fn(before);
  if (after === before) {
    console.error(`! no change in ${rel} — check the pattern`);
    process.exit(1);
  }
  writeFileSync(path, after);
  edits.push(rel);
}

// tauri.conf.json —  "version": "x.y.z"
patch('desktop/src-tauri/tauri.conf.json', s =>
  s.replace(/("version":\s*")[^"]+(")/, `$1${version}$2`));

// Cargo.toml — first `version = "x.y.z"` (the [package] one)
patch('desktop/src-tauri/Cargo.toml', s =>
  s.replace(/^(version\s*=\s*")[^"]+(")/m, `$1${version}$2`));

// package.json
patch('desktop/package.json', s =>
  s.replace(/("version":\s*")[^"]+(")/, `$1${version}$2`));

// build.gradle.kts — versionName + versionCode (+1)
patch('android/app/build.gradle.kts', s => {
  let out = s.replace(/(versionName\s*=\s*")[^"]+(")/, `$1${version}$2`);
  out = out.replace(/(versionCode\s*=\s*)(\d+)/, (_, p, n) => `${p}${Number(n) + 1}`);
  return out;
});

const codeMatch = readFileSync(join(root, 'android/app/build.gradle.kts'), 'utf8')
  .match(/versionCode\s*=\s*(\d+)/);

console.log(`\nbumped to ${version}  (android versionCode = ${codeMatch?.[1]})`);
console.log(edits.map(e => '  ' + e).join('\n'));
console.log('\nnext:');
console.log('  (cd desktop/src-tauri && cargo update -p desktop)');
console.log(`  git commit -am "release: v${version}" && git tag v${version} && git push origin HEAD v${version}`);
