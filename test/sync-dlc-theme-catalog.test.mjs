import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { syncDlcThemeCatalog } from '../scripts/sync-dlc-theme-catalog.mjs';
import { buildDlcIntegritySignPayload } from '../src/config/dlc-trust-roots.cjs';

const sha256Hex = (buf) => crypto.createHash('sha256').update(buf).digest('hex').toLowerCase();

function crc32(buf) {
  if (typeof zlib.crc32 === 'function') return zlib.crc32(buf) >>> 0;
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c ^= buf[i];
    for (let j = 0; j < 8; j += 1) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function buildZip(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const item of entries) {
    const nameBuf = Buffer.from(item.name, 'utf8');
    const raw = Buffer.isBuffer(item.data) ? item.data : Buffer.from(item.data || '');
    const crc = crc32(raw);
    const lfh = Buffer.alloc(30 + nameBuf.length);
    lfh.writeUInt32LE(0x04034b50, 0);
    lfh.writeUInt16LE(20, 4);
    lfh.writeUInt16LE(0, 8);
    lfh.writeUInt32LE(crc, 14);
    lfh.writeUInt32LE(raw.length, 18);
    lfh.writeUInt32LE(raw.length, 22);
    lfh.writeUInt16LE(nameBuf.length, 26);
    nameBuf.copy(lfh, 30);

    const cdh = Buffer.alloc(46 + nameBuf.length);
    cdh.writeUInt32LE(0x02014b50, 0);
    cdh.writeUInt16LE(20, 4);
    cdh.writeUInt16LE(20, 6);
    cdh.writeUInt32LE(crc, 16);
    cdh.writeUInt32LE(raw.length, 20);
    cdh.writeUInt32LE(raw.length, 24);
    cdh.writeUInt16LE(nameBuf.length, 28);
    cdh.writeUInt32LE((0o100644 << 16) >>> 0, 38);
    cdh.writeUInt32LE(offset, 42);
    nameBuf.copy(cdh, 46);
    locals.push(lfh, raw);
    centrals.push(cdh);
    offset += lfh.length + raw.length;
  }
  const cdBuf = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cdBuf, eocd]);
}

function makeEd25519Pair() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const pubB64 = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32).toString('base64');
  return { privateKey, pubB64 };
}

function makeNestedBorealisZip({ version, minPrismVersion = '1.1.0-beta.5', privateKey, tamperCss = false }) {
  const css = Buffer.from(':root{--br-ok:1;}', 'utf8');
  const js = Buffer.from('window.__agPrismThemePack={sync(){}};', 'utf8');
  const manifest = {
    id: 'theme-borealis',
    kind: 'theme',
    parentModule: 'appearance',
    themeId: 'borealis',
    name: 'Borealis',
    version,
    compat: { minPrismVersion },
    license: 'GPL-3.0-only',
    entry: { styles: { core: ['theme.css'], home: [], workspace: [] }, engines: [], scripts: ['runtime.js'] },
    integrity: {
      algorithm: 'sha256',
      sigVersion: 2,
      sigAlg: 'ed25519',
      files: {
        'theme.css': sha256Hex(css),
        'runtime.js': sha256Hex(js),
      },
    },
  };
  const payload = buildDlcIntegritySignPayload(manifest);
  manifest.integrity.signature = crypto.sign(null, Buffer.from(payload, 'utf8'), privateKey).toString('base64');
  return buildZip([
    { name: 'standalone/shell.sh', data: '#!/bin/sh\necho outer' },
    { name: 'prism-dlc/dlc.manifest.json', data: JSON.stringify(manifest) },
    { name: 'prism-dlc/theme.css', data: tamperCss ? Buffer.from(':root{--br-ok:2;}', 'utf8') : css },
    { name: 'prism-dlc/runtime.js', data: js },
  ]);
}

function makeInitialCatalog() {
  return {
    schemaVersion: 1,
    updatedAt: '2026-12-20T00:00:00.000Z',
    packs: [
      { id: 'wallpaper-scene-engine', kind: 'engine-dlc', version: '1.1.0', sha256: '1'.repeat(64), sizeBytes: 100 },
      { id: 'periodic-keyboard-3d', kind: 'ui-addon', version: '1.1.0', sha256: '2'.repeat(64), sizeBytes: 200 },
      {
        id: 'theme-borealis',
        kind: 'theme',
        themeId: 'borealis',
        name: 'Borealis',
        version: '0.1.0-beta.1',
        minPrismVersion: '1.1.0-beta.5',
        url: 'https://github.com/RMvdesi/prism-borealis-console/releases/download/v0.1.0-beta.1/theme-borealis-v0.1.0-beta.1.zip',
        sha256: '3'.repeat(64),
        sizeBytes: 300,
      },
    ],
  };
}

function makeMockFetch({ releases, latestTag, zipBuf, zipUrl }) {
  return async (url) => {
    if (url.includes('api.github.com/repos/RMvdesi/prism-borealis-console/releases')) {
      return new Response(JSON.stringify(releases), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (url.includes('api.github.com/repos/RMvdesi/obsidian-prism/releases/latest')) {
      return new Response(JSON.stringify({ tag_name: latestTag }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (url === zipUrl) {
      return new Response(zipBuf, { status: 200, headers: { 'content-type': 'application/zip' } });
    }
    return new Response('not found', { status: 404 });
  };
}

test('1. Verifies nested prism-dlc/ Ed25519 V2 ZIP, floors minPrismVersion to 1.1.2, and preserves all other DLC packs', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-sync-cat-'));
  try {
    const manifestPath = path.join(tmp, 'manifest.json');
    const orig = makeInitialCatalog();
    fs.writeFileSync(manifestPath, JSON.stringify(orig, null, 2) + '\n', 'utf8');
    const { privateKey, pubB64 } = makeEd25519Pair();
    const zipBuf = makeNestedBorealisZip({ version: '0.2.0-beta.1', minPrismVersion: '1.1.0-beta.5', privateKey });
    const zipUrl = 'https://github.com/RMvdesi/prism-borealis-console/releases/download/v0.2.0-beta.1/prism-borealis-v0.2.0-beta.1.zip';
    const releases = [
      { tag_name: 'v0.1.0-beta.1', draft: false, prerelease: true, assets: [{ name: 'theme-borealis-v0.1.0-beta.1.zip', browser_download_url: 'https://github.com/RMvdesi/prism-borealis-console/releases/download/v0.1.0-beta.1/x.zip' }] },
      { tag_name: 'v0.2.0-beta.1', draft: false, prerelease: true, assets: [{ name: 'prism-borealis-v0.2.0-beta.1.zip', browser_download_url: zipUrl }] },
      { tag_name: 'v9.9.9', draft: true, prerelease: false, assets: [{ name: 'prism-borealis-v9.9.9.zip', browser_download_url: 'https://github.com/RMvdesi/prism-borealis-console/releases/download/v9.9.9/draft.zip' }] },
    ];

    const res = await syncDlcThemeCatalog({
      manifestPath,
      trustedEd25519Pubkeys: [pubB64],
      skipDnsLookup: true,
      fetchFn: makeMockFetch({ releases, latestTag: 'v1.1.2', zipBuf, zipUrl }),
      log: () => {},
    });
    assert.equal(res.ok, true);
    assert.equal(res.changed, true);
    assert.equal(res.version, '0.2.0-beta.1');
    assert.equal(res.minPrismVersion, '1.1.2');
    assert.equal(res.isNested, true);

    const saved = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    assert.deepEqual(saved.packs[0], orig.packs[0], 'wallpaper-scene-engine must stay untouched');
    assert.deepEqual(saved.packs[1], orig.packs[1], 'periodic-keyboard-3d must stay untouched');
    assert.equal(saved.packs[2].version, '0.2.0-beta.1');
    assert.equal(saved.packs[2].minPrismVersion, '1.1.2');
    assert.equal(saved.packs[2].sha256, sha256Hex(zipBuf));
    assert.equal(saved.packs[2].sizeBytes, zipBuf.length);
    assert.equal(saved.packs[2].url, zipUrl);

    // 4. Idempotent second run performs zero writes (keeps updatedAt and mtime unchanged)
    const beforeRaw = fs.readFileSync(manifestPath, 'utf8');
    const noopRes = await syncDlcThemeCatalog({
      manifestPath,
      trustedEd25519Pubkeys: [pubB64],
      skipDnsLookup: true,
      fetchFn: makeMockFetch({ releases, latestTag: 'v1.1.2', zipBuf, zipUrl }),
      log: () => {},
    });
    assert.equal(noopRes.ok, true);
    assert.equal(noopRes.changed, false);
    assert.equal(fs.readFileSync(manifestPath, 'utf8'), beforeRaw);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('2. Holds back nested prism-dlc/ package when public releases/latest is still v1.1.1', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-sync-hold-'));
  try {
    const manifestPath = path.join(tmp, 'manifest.json');
    const origText = JSON.stringify(makeInitialCatalog(), null, 2) + '\n';
    fs.writeFileSync(manifestPath, origText, 'utf8');
    const { privateKey, pubB64 } = makeEd25519Pair();
    const zipBuf = makeNestedBorealisZip({ version: '0.2.0', privateKey });
    const zipUrl = 'https://github.com/RMvdesi/prism-borealis-console/releases/download/v0.2.0/theme-borealis-v0.2.0.zip';
    const releases = [{ tag_name: 'v0.2.0', draft: false, prerelease: false, assets: [{ name: 'theme-borealis-v0.2.0.zip', browser_download_url: zipUrl }] }];

    const res = await syncDlcThemeCatalog({
      manifestPath,
      trustedEd25519Pubkeys: [pubB64],
      skipDnsLookup: true,
      fetchFn: makeMockFetch({ releases, latestTag: 'v1.1.1', zipBuf, zipUrl }),
      log: () => {},
    });
    assert.equal(res.ok, true);
    assert.equal(res.skipped, true);
    assert.equal(res.changed, false);
    assert.equal(res.reason, 'public_latest_below_v112');
    assert.equal(fs.readFileSync(manifestPath, 'utf8'), origText, 'manifest must stay unmodified');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('3. Hard-rejects tampered signature / file contents without modifying manifest.json', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-sync-bad-'));
  try {
    const manifestPath = path.join(tmp, 'manifest.json');
    const origText = JSON.stringify(makeInitialCatalog(), null, 2) + '\n';
    fs.writeFileSync(manifestPath, origText, 'utf8');
    const { privateKey, pubB64 } = makeEd25519Pair();
    const tamperedZip = makeNestedBorealisZip({ version: '0.2.0', privateKey, tamperCss: true });
    const zipUrl = 'https://github.com/RMvdesi/prism-borealis-console/releases/download/v0.2.0/theme-borealis-v0.2.0.zip';
    const releases = [{ tag_name: 'v0.2.0', draft: false, prerelease: false, assets: [{ name: 'theme-borealis-v0.2.0.zip', browser_download_url: zipUrl }] }];

    await assert.rejects(
      () => syncDlcThemeCatalog({
        manifestPath,
        trustedEd25519Pubkeys: [pubB64],
        allowPreV112: true,
        skipDnsLookup: true,
        fetchFn: makeMockFetch({ releases, latestTag: 'v1.1.2', zipBuf: tamperedZip, zipUrl }),
        log: () => {},
      }),
      /verification failed|integrity/i,
    );
    assert.equal(fs.readFileSync(manifestPath, 'utf8'), origText, 'manifest must remain untouched on tampered archive');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
