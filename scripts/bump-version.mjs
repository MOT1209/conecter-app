#!/usr/bin/env node
// Bump the version across every place Wasl records it.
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

// `pattern` must exist; a file already at this version is fine, because the
// release workflow stamps the tag's version over a commit that carries it.
function patch(rel, pattern, fn) {
  const path = join(root, rel);
  const before = readFileSync(path, 'utf8');
  if (!pattern.test(before)) {
    console.error(`! version not found in ${rel} — check the pattern`);
    process.exit(1);
  }
  const after = fn(before);
  if (after === before) return;
  writeFileSync(path, after);
  edits.push(rel);
}

// tauri.conf.json —  "version": "x.y.z"
patch('desktop/src-tauri/tauri.conf.json', /"version":\s*"/, s =>
  s.replace(/("version":\s*")[^"]+(")/, `$1${version}$2`));

// Cargo.toml — first `version = "x.y.z"` (the [package] one)
patch('desktop/src-tauri/Cargo.toml', /^version\s*=\s*"/m, s =>
  s.replace(/^(version\s*=\s*")[^"]+(")/m, `$1${version}$2`));

// package.json
patch('desktop/package.json', /"version":\s*"/, s =>
  s.replace(/("version":\s*")[^"]+(")/, `$1${version}$2`));

// build.gradle.kts — the fallbacks after `?:`; versionCode +1 when the name changes
const NAME = /(versionName\s*=.*\?:\s*")([^"]+)(")/;
const CODE = /(versionCode\s*=.*\?:\s*)(\d+)/;
patch('android/app/build.gradle.kts', NAME, s =>
  s.match(NAME)[2] === version ? s : s
    .replace(NAME, `$1${version}$3`)
    .replace(CODE, (_, p, n) => `${p}${Number(n) + 1}`));

const codeMatch = readFileSync(join(root, 'android/app/build.gradle.kts'), 'utf8')
  .match(CODE);

console.log(`\nbumped to ${version}  (android versionCode = ${codeMatch?.[2]})`);
console.log(edits.map(e => '  ' + e).join('\n'));
console.log('\nnext:');
console.log('  (cd desktop/src-tauri && cargo update -p desktop)');
console.log(`  git commit -am "release: v${version}" && git tag v${version} && git push origin HEAD v${version}`);
