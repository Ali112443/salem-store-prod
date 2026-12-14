#!/usr/bin/env node
/**
 * Upload the re-encoded bundle banners (perf-fixes, step 1) to NEW Storage paths.
 *
 * DEFAULT IS A DRY RUN. Pass --upload to really upload.
 *
 *   node --env-file=.env.local scripts/upload-cleaned-banners.mjs            # dry run
 *   node --env-file=.env.local scripts/upload-cleaned-banners.mjs --upload   # upload
 *
 * Environment (never hardcoded, never printed):
 *   SUPABASE_URL               https://<project-ref>.supabase.co
 *   SUPABASE_SERVICE_ROLE_KEY  needed for --upload only
 *
 * Safety:
 *   - Uploads only to product-images/cleaned-banners/<file>; never overwrites (x-upsert: false).
 *   - A target that already exists with the same size is skipped; a different size aborts the run
 *     before anything is uploaded.
 *   - Never deletes or modifies existing objects. The old banners stay where they are (rollback).
 *   - Sets Cache-Control: max-age=31536000 (file names are versioned by size suffix; a new
 *     image must get a new name).
 *   - Verifies every file is really WebP (magic bytes) and 1600x500 before uploading.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const SRC_DIR = resolve(ROOT, 'backups/perf-fixes/cleaned-banners');
const BUCKET = 'product-images';
const PREFIX = 'cleaned-banners';
const CACHE_SECONDS = '31536000';
const doUpload = process.argv.includes('--upload');

const url = (process.env.SUPABASE_URL ?? '').replace(/\/+$/, '');
const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? '';
if (!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(url)) throw new Error('SUPABASE_URL missing or invalid');
if (doUpload && !key) throw new Error('SUPABASE_SERVICE_ROLE_KEY is required for --upload');

/** Returns {width,height} for a lossy/lossless/extended WebP, or null if the bytes are not WebP. */
function webpSize(b) {
  if (b.toString('ascii', 0, 4) !== 'RIFF' || b.toString('ascii', 8, 12) !== 'WEBP') return null;
  const chunk = b.toString('ascii', 12, 16);
  if (chunk === 'VP8X') return { width: 1 + b.readUIntLE(24, 3), height: 1 + b.readUIntLE(27, 3) };
  if (chunk === 'VP8 ') return { width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff };
  if (chunk === 'VP8L') {
    const v = b.readUInt32LE(21);
    return { width: (v & 0x3fff) + 1, height: ((v >> 14) & 0x3fff) + 1 };
  }
  return null;
}

const files = readdirSync(SRC_DIR).filter((f) => f.endsWith('.webp')).sort();
if (files.length !== 3) throw new Error(`Expected 3 banners in ${SRC_DIR}, found ${files.length}`);

const plan = [];
for (const file of files) {
  const bytes = readFileSync(join(SRC_DIR, file));
  const size = webpSize(bytes);
  if (!size) throw new Error(`${file}: not a WebP file (magic bytes)`);
  if (size.width !== 1600 || size.height !== 500) throw new Error(`${file}: ${size.width}x${size.height}, expected 1600x500`);
  const objectPath = `${PREFIX}/${file}`;
  const publicUrl = `${url}/storage/v1/object/public/${BUCKET}/${objectPath}`;
  const head = await fetch(publicUrl, { method: 'HEAD' });
  let state = 'new';
  if (head.ok) {
    const remoteLen = Number(head.headers.get('content-length'));
    if (remoteLen !== bytes.length) throw new Error(`${objectPath} already exists with a different size (${remoteLen} vs ${bytes.length}); refusing`);
    state = 'exists-same-size';
  }
  plan.push({ file, bytes, objectPath, publicUrl, state });
  console.log(`${state.padEnd(17)} ${objectPath}  ${Math.round(bytes.length / 1024)} KB  ${size.width}x${size.height}`);
}

if (!doUpload) {
  console.log('\nDry run only. Re-run with --upload to upload the "new" files.');
  process.exit(0);
}

for (const item of plan.filter((p) => p.state === 'new')) {
  const res = await fetch(`${url}/storage/v1/object/${BUCKET}/${item.objectPath}`, {
    method: 'POST',
    headers: {
      apikey: key,
      authorization: `Bearer ${key}`,
      'content-type': 'image/webp',
      'cache-control': `max-age=${CACHE_SECONDS}`,
      'x-upsert': 'false',
    },
    body: item.bytes,
  });
  if (!res.ok) throw new Error(`Upload failed for ${item.objectPath}: HTTP ${res.status} ${await res.text()}`);
  console.log(`uploaded          ${item.objectPath}`);
}

console.log('\nVerifying public URLs:');
for (const item of plan) {
  const res = await fetch(item.publicUrl);
  const body = Buffer.from(await res.arrayBuffer());
  const ok = res.ok && webpSize(body) && body.length === item.bytes.length;
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${res.status} ${res.headers.get('content-type')} | ${res.headers.get('cache-control')} | ${item.publicUrl}`);
  if (!ok) process.exitCode = 1;
}
