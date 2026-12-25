import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import {
  MAX_DLC_FILE_COUNT,
  MAX_DLC_UNCOMPRESSED_BYTES,
  MAX_OUTER_ZIP_ENTRIES,
  parseSafeZipBuffer,
  validateZipEntryPath,
} from '../src/dlc/dlc-zip.mjs';
import { prepareDlcZipInstall } from '../src/dlc/dlc-paradigm.mjs';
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
    const method = item.deflate ? 8 : 0;
    const payload = item.deflate ? zlib.deflateRawSync(raw) : raw;
    const crc = item.isDir ? 0 : crc32(raw);
    const mode = item.mode ?? (item.isDir ? 0o040755 : 0o100644);
    const extAttr = (mode << 16) >>> 0;

    const lfh = Buffer.alloc(30 + nameBuf.length);
    lfh.writeUInt32LE(0x04034b50, 0);
    lfh.writeUInt16LE(20, 4);
    lfh.writeUInt16LE(0, 6);
    lfh.writeUInt16LE(method, 8);
    lfh.writeUInt32LE(crc, 14);
    lfh.writeUInt32LE(payload.length, 18);
    lfh.writeUInt32LE(raw.length, 22);
    lfh.writeUInt16LE(nameBuf.length, 26);
    nameBuf.copy(lfh, 30);

    const cdh = Buffer.alloc(46 + nameBuf.length);
    cdh.writeUInt32LE(0x02014b50, 0);
    cdh.writeUInt16LE(20, 4);
    cdh.writeUInt16LE(20, 6);
    cdh.writeUInt16LE(0, 8);
    cdh.writeUInt16LE(method, 10);
    cdh.writeUInt32LE(crc, 16);
    cdh.writeUInt32LE(payload.length, 20);
    cdh.writeUInt32LE(raw.length, 24);
    cdh.writeUInt16LE(nameBuf.length, 28);
    cdh.writeUInt32LE(extAttr, 38);
    cdh.writeUInt32LE(offset, 42);
    nameBuf.copy(cdh, 46);

    locals.push(lfh, payload);
    centrals.push(cdh);
    offset += lfh.length + payload.length;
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

function makeSignedThemeManifest(id, themeId, filesMap, privateKey, { keyPrefix = '' } = {}) {
  const integrityFiles = {};
  for (const [rel, buf] of Object.entries(filesMap)) {
    integrityFiles[keyPrefix + rel] = sha256Hex(Buffer.from(buf));
  }
  const manifest = {
    id,
    kind: 'theme',
    parentModule: 'appearance',
    themeId,
    name: 'Signed Theme',
    version: '1.1.0',
    compat: { minPrismVersion: '1.1.0' },
    license: 'MIT',
    entry: { styles: { core: ['theme.css'], home: [], workspace: [] }, engines: [], scripts: ['runtime.js'] },
    integrity: { algorithm: 'sha256', files: integrityFiles },
  };
  const payload = buildDlcIntegritySignPayload(manifest);
  manifest.integrity.sigAlg = 'ed25519';
  manifest.integrity.signature = crypto.sign(null, Buffer.from(payload, 'utf8'), privateKey).toString('base64');
  return manifest;
}

function makeEd25519Pair() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const pubB64 = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32).toString('base64');
  return { privateKey, pubB64 };
}

function stubValidateManifest(rawManifest, opts = {}) {
  if (!rawManifest?.id || !rawManifest?.kind || !rawManifest?.integrity?.files) {
    return { ok: false, error: 'invalid_manifest' };
  }
  const signedTheme = rawManifest.kind === 'theme' && Boolean(rawManifest.integrity?.signature);
  if (signedTheme && Array.isArray(opts.trustedEd25519Pubkeys)) {
    const { verifyManifestEd25519SignatureSync } = requireShim();
    if (!verifyManifestEd25519SignatureSync(rawManifest, opts.trustedEd25519Pubkeys)) {
      return { ok: false, error: 'bad_signature' };
    }
  }
  return { ok: true, manifest: rawManifest, signedTheme };
}

import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const requireShim = () => require('../src/channels/theme-pack-reader.cjs');

test('parseSafeZipBuffer auto-strips prism-dlc/ from mixed cross-platform release ZIP and skips outer shell files', () => {
  const { privateKey, pubB64 } = makeEd25519Pair();
  const files = {
    'theme.css': Buffer.from(':root{--br-accent:#fff;}', 'utf8'),
    'runtime.js': Buffer.from('window.__agPrismThemePack={sync(){}};', 'utf8'),
  };
  const manifest = makeSignedThemeManifest('theme-borealis', 'borealis', files, privateKey);

  // Include >256 outer shell files (with .exe/.sh/symlinks) that must be ignored without counting toward DLC quota
  const outerShell = [];
  for (let i = 0; i < 270; i += 1) {
    outerShell.push({ name: `standalone/asset-${i}.sh`, data: '#!/bin/sh\necho shell' });
  }
  outerShell.push(
    { name: 'standalone/bin/runner.exe', data: 'MZFAKE' },
    { name: 'standalone/link', data: '/etc/passwd', mode: 0o120777 },
    { name: 'theme/theme.css', data: '/* light shell */' },
    { name: 'prism-dlc/', isDir: true },
    { name: 'prism-dlc/sub/', isDir: true },
    { name: 'prism-dlc/dlc.manifest.json', data: JSON.stringify(manifest) },
    { name: 'prism-dlc/theme.css', data: files['theme.css'] },
    { name: 'prism-dlc/runtime.js', data: files['runtime.js'] },
  );

  const zip = buildZip(outerShell);
  const parsed = parseSafeZipBuffer(zip, { trustedEd25519Pubkeys: [pubB64] });
  assert.equal(parsed.ok, true, JSON.stringify(parsed));
  assert.deepEqual(parsed.entries.map((e) => e.path).sort(), ['dlc.manifest.json', 'runtime.js', 'theme.css']);

  const prepared = prepareDlcZipInstall(
    zip,
    { trustedEd25519Pubkeys: [pubB64] },
    { sha256Hex, parseSafeZipBuffer, validateDlcPackManifest: stubValidateManifest, validateZipEntryPath },
  );
  assert.equal(prepared.ok, true, JSON.stringify(prepared));
  assert.equal(prepared.signedTheme, true);
});

test('pure root-manifest ZIP remains 100% compatible without stripping', () => {
  const { privateKey, pubB64 } = makeEd25519Pair();
  const files = {
    'theme.css': Buffer.from(':root{--ok:1;}', 'utf8'),
    'runtime.js': Buffer.from('window.__agPrismThemePack={};', 'utf8'),
  };
  const manifest = makeSignedThemeManifest('theme-aurora', 'aurora', files, privateKey);
  const zip = buildZip([
    { name: 'dlc.manifest.json', data: JSON.stringify(manifest) },
    { name: 'theme.css', data: files['theme.css'] },
    { name: 'runtime.js', data: files['runtime.js'] },
  ]);
  const parsed = parseSafeZipBuffer(zip, { trustedEd25519Pubkeys: [pubB64] });
  assert.equal(parsed.ok, true);
  assert.deepEqual(parsed.entries.map((e) => e.path).sort(), ['dlc.manifest.json', 'runtime.js', 'theme.css']);
});

test('when both root manifest and prism-dlc/ manifest exist, root mode wins without stripping', () => {
  const rootManifest = { id: 'theme-root', kind: 'theme', integrity: { files: { 'theme.css': sha256Hex(Buffer.from('a{}')) } } };
  const subManifest = { id: 'theme-sub', kind: 'theme', integrity: { files: { 'theme.css': sha256Hex(Buffer.from('b{}')) } } };
  const zip = buildZip([
    { name: 'dlc.manifest.json', data: JSON.stringify(rootManifest) },
    { name: 'theme.css', data: 'a{}' },
    { name: 'prism-dlc/dlc.manifest.json', data: JSON.stringify(subManifest) },
    { name: 'prism-dlc/theme.css', data: 'b{}' },
  ]);
  const parsed = parseSafeZipBuffer(zip);
  assert.equal(parsed.ok, true);
  assert.ok(parsed.entries.some((e) => e.path === 'prism-dlc/theme.css'), 'must preserve unstripped path in root mode');
});

test('prism-dlc/ mode strictly enforces Zip-Slip, symlink, disallowed ext, reserved name, undeclared file, and prefix mismatch', () => {
  const { privateKey, pubB64 } = makeEd25519Pair();
  const baseFiles = {
    'theme.css': Buffer.from(':root{--a:1;}', 'utf8'),
    'runtime.js': Buffer.from('window.__agPrismThemePack={};', 'utf8'),
  };
  const validManifest = makeSignedThemeManifest('theme-aurora', 'aurora', baseFiles, privateKey);

  // Zip-Slip inside prism-dlc/
  const slipZip = buildZip([
    { name: 'prism-dlc/dlc.manifest.json', data: JSON.stringify(validManifest) },
    { name: 'prism-dlc/theme.css', data: baseFiles['theme.css'] },
    { name: 'prism-dlc/runtime.js', data: baseFiles['runtime.js'] },
    { name: 'prism-dlc/../escape.css', data: 'x{}' },
  ]);
  assert.equal(parseSafeZipBuffer(slipZip, { trustedEd25519Pubkeys: [pubB64] }).error, 'zip_slip_detected');

  // Symlink inside prism-dlc/
  const symlinkZip = buildZip([
    { name: 'prism-dlc/dlc.manifest.json', data: JSON.stringify(validManifest) },
    { name: 'prism-dlc/theme.css', data: baseFiles['theme.css'] },
    { name: 'prism-dlc/link.css', data: '/etc/passwd', mode: 0o120777 },
  ]);
  assert.equal(parseSafeZipBuffer(symlinkZip, { trustedEd25519Pubkeys: [pubB64] }).error, 'zip_symlink_not_allowed');

  // Disallowed extension inside prism-dlc/
  const exeZip = buildZip([
    { name: 'prism-dlc/dlc.manifest.json', data: JSON.stringify(validManifest) },
    { name: 'prism-dlc/theme.css', data: baseFiles['theme.css'] },
    { name: 'prism-dlc/runtime.js', data: baseFiles['runtime.js'] },
    { name: 'prism-dlc/evil.exe', data: 'MZ' },
  ]);
  assert.equal(parseSafeZipBuffer(exeZip, { trustedEd25519Pubkeys: [pubB64] }).error, 'dlc_disallowed_extension');

  // Reserved .dlc-meta.json inside prism-dlc/
  const metaZip = buildZip([
    { name: 'prism-dlc/dlc.manifest.json', data: JSON.stringify(validManifest) },
    { name: 'prism-dlc/.dlc-meta.json', data: '{}' },
  ]);
  assert.equal(parseSafeZipBuffer(metaZip, { trustedEd25519Pubkeys: [pubB64] }).error, 'reserved_dlc_filename');

  // Undeclared file inside prism-dlc/
  const extraZip = buildZip([
    { name: 'prism-dlc/dlc.manifest.json', data: JSON.stringify(validManifest) },
    { name: 'prism-dlc/theme.css', data: baseFiles['theme.css'] },
    { name: 'prism-dlc/runtime.js', data: baseFiles['runtime.js'] },
    { name: 'prism-dlc/sneaky.css', data: 'body{}' },
  ]);
  const extraRes = prepareDlcZipInstall(
    extraZip,
    { trustedEd25519Pubkeys: [pubB64] },
    { sha256Hex, parseSafeZipBuffer, validateDlcPackManifest: stubValidateManifest, validateZipEntryPath },
  );
  assert.equal(extraRes.ok, false);
  assert.equal(extraRes.code, 'dlc_undeclared_file');

  // Manifest erroneously declaring prism-dlc/ prefix inside integrity.files must fail
  const prefixedManifest = makeSignedThemeManifest('theme-aurora', 'aurora', baseFiles, privateKey, { keyPrefix: 'prism-dlc/' });
  const prefZip = buildZip([
    { name: 'prism-dlc/dlc.manifest.json', data: JSON.stringify(prefixedManifest) },
    { name: 'prism-dlc/theme.css', data: baseFiles['theme.css'] },
    { name: 'prism-dlc/runtime.js', data: baseFiles['runtime.js'] },
  ]);
  const prefRes = prepareDlcZipInstall(
    prefZip,
    { trustedEd25519Pubkeys: [pubB64] },
    { sha256Hex, parseSafeZipBuffer, validateDlcPackManifest: stubValidateManifest, validateZipEntryPath },
  );
  assert.equal(prefRes.ok, false);
  assert.equal(prefRes.code, 'dlc_undeclared_file');
});

test('prism-dlc/ enforces 256-file subtree cap, outer 4096 CD cap, and 64 MiB uncompressed cap', () => {
  const { privateKey, pubB64 } = makeEd25519Pair();
  const baseFiles = { 'theme.css': Buffer.from('a{}'), 'runtime.js': Buffer.from('1;') };
  const manifest = makeSignedThemeManifest('theme-aurora', 'aurora', baseFiles, privateKey);

  // 257 files inside prism-dlc/ (exceeds MAX_DLC_FILE_COUNT=256)
  const manySub = [{ name: 'prism-dlc/dlc.manifest.json', data: JSON.stringify(manifest) }];
  for (let i = 0; i < MAX_DLC_FILE_COUNT; i += 1) {
    manySub.push({ name: `prism-dlc/f${i}.txt`, data: 'x' });
  }
  assert.equal(parseSafeZipBuffer(buildZip(manySub), { trustedEd25519Pubkeys: [pubB64] }).error, 'zip_too_many_entries');

  // Outer CD exceeding MAX_OUTER_ZIP_ENTRIES=4096
  const bombOuter = [{ name: 'prism-dlc/dlc.manifest.json', data: JSON.stringify(manifest) }];
  for (let i = 0; i < MAX_OUTER_ZIP_ENTRIES; i += 1) {
    bombOuter.push({ name: `s/${i}.txt`, data: '' });
  }
  assert.equal(parseSafeZipBuffer(buildZip(bombOuter), { trustedEd25519Pubkeys: [pubB64] }).error, 'zip_too_many_entries');

  // Subtree uncompressed > maxBytes (deflated highly compressible payload)
  const bigTxt = Buffer.alloc(MAX_DLC_UNCOMPRESSED_BYTES + 1024, 65);
  const bigZip = buildZip([
    { name: 'prism-dlc/dlc.manifest.json', data: JSON.stringify(manifest) },
    { name: 'prism-dlc/big.txt', data: bigTxt, deflate: true },
  ]);
  assert.ok(bigZip.byteLength < 1024 * 1024, 'deflated test zip should stay small');
  assert.equal(parseSafeZipBuffer(bigZip, { trustedEd25519Pubkeys: [pubB64] }).error, 'zip_size_limit_exceeded');
});
