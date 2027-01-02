import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  stripExtendedWinPrefix,
  canonicalizeRealPathSync,
  realpathNativeCleanSync,
  realpathNativeCleanAsync,
  hasWindowsReservedDeviceSegment,
  isBlockedUncPath,
  isBlockedUncOrDevicePath,
  isWindowsShortNameSegment,
  hasWindowsShortNameSegment,
  isWindowsShortName,
  hasUserShortNameOutsideOsTmp,
  hasNonDriveColonSegment,
  hasDotDotSegment,
  splitCleanPathSegments,
  hasCleanTailSegments,
  hasCleanNonHiddenTail,
  isBlockedGeminiPluginSubpath,
  isAllowedGeminiWorkspaceSubdir,
  isAllowedGeminiSubpath,
} from '../src/security/path-guard.mjs';
import {
  isBlockedUncPath as omniIsBlockedUncPath,
  isSensitiveFilePath,
  hasNonDriveColonSegment as omniHasNonDriveColon,
  isWindowsShortNameSegment as omniIsShortSeg,
} from '../vendor/omni-viewer/omni-path-security.mjs';
import {
  hasBlockedInlineDiffUnc,
  isSensitiveInlineDiffPath,
  resolveInlineDiffCandidatePath,
  hasDotDotPathSegment,
  hasWindowsShortNameSegment as diffHasShortSeg,
} from '../src/daemon/inline-diff-filter.mjs';
import {
  isHardBlockedRawPath,
  isAuthorizedGeminiPathAllowed,
} from '../src/daemon/codex-media-service.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

test('path-guard SSOT: extended Windows prefix stripping & realpath helpers', async () => {
  assert.equal(stripExtendedWinPrefix('\\\\?\\C:\\Users\\dev\\notes.md'), 'C:\\Users\\dev\\notes.md');
  assert.equal(stripExtendedWinPrefix('\\\\?\\d:\\work\\file.ts'), 'd:\\work\\file.ts');
  assert.equal(stripExtendedWinPrefix('\\\\?\\UNC\\server\\share\\x'), '\\\\?\\UNC\\server\\share\\x');
  assert.equal(stripExtendedWinPrefix('/tmp/demo.txt'), '/tmp/demo.txt');
  assert.equal(stripExtendedWinPrefix(''), '');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-path-guard-'));
  try {
    const file = path.join(tmpDir, 'sample.txt');
    fs.writeFileSync(file, 'ok', 'utf8');
    const syncReal = realpathNativeCleanSync(file);
    const canonReal = canonicalizeRealPathSync(file);
    const asyncReal = await realpathNativeCleanAsync(file);
    assert.equal(syncReal.startsWith('\\\\?\\'), false);
    assert.equal(canonReal, syncReal);
    assert.equal(asyncReal, syncReal);

    const missing = path.join(tmpDir, 'does-not-exist.txt');
    assert.equal(canonicalizeRealPathSync(missing), path.resolve(missing));
    assert.throws(() => realpathNativeCleanSync(missing));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('path-guard SSOT: UNC, NT device prefixes, and Windows reserved DOS device names', () => {
  // Remote UNC & NT device paths blocked in both standard and strict modes
  const alwaysBlocked = [
    '\\\\198.51.100.42\\share\\leak.md',
    '//198.51.100.42/share/leak.md',
    'file://198.51.100.42/share/leak.md',
    '\\\\?\\UNC\\198.51.100.42\\share\\leak.md',
    '\\\\?\\GLOBALROOT\\Device\\LanmanRedirector\\evil\\a',
    '\\\\.\\GLOBALROOT\\Device\\WebDavRedirector\\evil\\a',
    '/?/C:/Windows/win.ini',
    '\\??\\C:\\Windows\\win.ini',
    '/GLOBALROOT/Device/Mup/evil/a',
    '/Device/LanmanRedirector/evil/a',
  ];
  for (const p of alwaysBlocked) {
    assert.equal(isBlockedUncPath(p), true, `isBlockedUncPath must block ${p}`);
    assert.equal(isBlockedUncOrDevicePath(p), true, `isBlockedUncOrDevicePath must block ${p}`);
    assert.equal(hasBlockedInlineDiffUnc(p), true, `hasBlockedInlineDiffUnc must block ${p}`);
  }

  // Loopback / WSL / extended local drive allowed in Omni isBlockedUncPath, blocked in strict mode
  for (const p of [
    '\\\\wsl.localhost\\Ubuntu\\home\\dev\\notes.md',
    '\\\\localhost\\c$\\temp\\demo.md',
    '\\\\?\\C:\\Users\\dev\\notes.md',
  ]) {
    assert.equal(isBlockedUncPath(p), false, `Omni isBlockedUncPath allows ${p}`);
    assert.equal(isBlockedUncOrDevicePath(p), true, `Strict isBlockedUncOrDevicePath blocks ${p}`);
    assert.equal(hasBlockedInlineDiffUnc(p), true, `Inline Diff blocks double-slash ${p}`);
  }

  // Windows DOS reserved device names
  assert.equal(hasWindowsReservedDeviceSegment('C:\\work\\CON'), true);
  assert.equal(hasWindowsReservedDeviceSegment('C:\\work\\aux.txt'), true);
  assert.equal(hasWindowsReservedDeviceSegment('/work/com1/foo.png'), true);
  assert.equal(hasWindowsReservedDeviceSegment('/work/console.txt'), false);
  assert.equal(isBlockedUncOrDevicePath('C:\\work\\nul.png'), true);
  assert.equal(isBlockedUncOrDevicePath('C:\\work\\nul.png', { blockReservedDeviceNames: false }), false);
  assert.equal(hasBlockedInlineDiffUnc('C:\\work\\aux.ts'), false);
});

test('path-guard SSOT: Windows 8.3 short names, NTFS ADS colons, traversal (..), and clean segments', () => {
  assert.equal(isWindowsShortName, hasWindowsShortNameSegment);
  assert.equal(isWindowsShortNameSegment('progra~1'), true);
  assert.equal(isWindowsShortNameSegment('admini~2'), true);
  assert.equal(isWindowsShortNameSegment('normal~file'), false);
  assert.equal(isWindowsShortNameSegment('tilde~'), false);
  assert.equal(hasWindowsShortNameSegment('C:\\PROGRA~1\\foo.txt'), true);
  assert.equal(hasWindowsShortNameSegment('C:\\Program Files\\foo.txt'), false);
  assert.equal(hasUserShortNameOutsideOsTmp('C:\\PROGRA~1\\foo.txt'), true);

  // NTFS ADS non-drive colon detection
  assert.equal(hasNonDriveColonSegment('C:\\work\\safe.txt'), false);
  assert.equal(hasNonDriveColonSegment('C:\\work\\safe.txt::$DATA'), true);
  assert.equal(hasNonDriveColonSegment('C:\\work\\dir:stream\\safe.txt'), true);
  assert.equal(hasNonDriveColonSegment('/tmp/a:b.txt'), true);

  // Dot-dot traversal (fail-closed on non-string)
  assert.equal(hasDotDotSegment('../secret.env'), true);
  assert.equal(hasDotDotSegment('C:\\work\\..\\secret.env'), true);
  assert.equal(hasDotDotSegment(null), true);
  assert.equal(hasDotDotSegment('C:\\work\\a..b\\file.txt'), false);

  // splitCleanPathSegments file:/// opt-in vs fail-closed
  const strictUri = splitCleanPathSegments('file:///C:/work/demo.ts');
  assert.equal(strictUri.hasNonDriveColon, true, 'default splitCleanPathSegments treats file: as non-drive colon');
  const uriAllowed = splitCleanPathSegments('file:///C:/work/demo.ts', { allowFileUriScheme: true });
  assert.equal(uriAllowed.hasNonDriveColon, false, 'allowFileUriScheme allows file:///C:/ drive colon');
  const uriAds = splitCleanPathSegments('file:///C:/work/demo.ts::$DATA', { allowFileUriScheme: true });
  assert.equal(uriAds.hasNonDriveColon, true, 'allowFileUriScheme still blocks NTFS ADS colon');
  const trailingDot = splitCleanPathSegments('C:\\work\\secrets.json.');
  assert.equal(trailingDot.rawBase, 'secrets.json.');
  assert.equal(trailingDot.cleanBase, 'secrets.json');
  assert.equal(hasCleanTailSegments(trailingDot.segs, trailingDot.segPairs, 1), false);
  const hiddenScratch = splitCleanPathSegments('C:\\Users\\me\\.gemini\\antigravity\\scratch\\.env');
  assert.equal(hasCleanNonHiddenTail(hiddenScratch.segs, hiddenScratch.segPairs, 5), false);
});

test('path-guard SSOT: .gemini trusted subpath allowlists and denylists', () => {
  const checkGemini = (p, opts) => {
    const parsed = splitCleanPathSegments(p);
    const idx = parsed.segs.indexOf('.gemini');
    return {
      allowed: isAllowedGeminiSubpath(parsed.segs, idx, parsed.segPairs, opts),
      wsAllowed: isAllowedGeminiWorkspaceSubdir(parsed.segs, parsed.segPairs, idx),
      pluginBlocked: isBlockedGeminiPluginSubpath(parsed.segs, idx),
    };
  };

  assert.equal(checkGemini('C:\\Users\\me\\.gemini\\config\\plugins\\obsidian-prism\\README.md').allowed, true);
  assert.equal(checkGemini('C:\\Users\\me\\.gemini\\config\\plugins\\obsidian-prism\\dlc\\pack.zip').allowed, false);
  assert.equal(checkGemini('C:\\Users\\me\\.gemini\\config\\plugins\\obsidian-prism\\backups\\snapshots\\s.json').pluginBlocked, true);
  assert.equal(checkGemini('C:\\Users\\me\\.gemini\\antigravity\\scratch\\notes.md').allowed, true);
  assert.equal(checkGemini('C:\\Users\\me\\.gemini\\antigravity\\scratch\\notes.md').wsAllowed, true);
  assert.equal(checkGemini('C:\\Users\\me\\.gemini\\antigravity\\scratch\\settings.json').allowed, false);
  assert.equal(checkGemini('C:\\Users\\me\\.gemini\\antigravity\\scratch\\.hidden.md').allowed, false);
  assert.equal(checkGemini('C:\\Users\\me\\.gemini\\antigravity\\scratch\\a:b.md').allowed, false);
  assert.equal(checkGemini('C:\\Users\\me\\.gemini\\antigravity\\conversations_archive\\run.mjs').allowed, true);
  assert.equal(checkGemini('C:\\Users\\me\\.gemini\\antigravity\\conversations_archive\\sub\\run.mjs').allowed, false);

  assert.equal(checkGemini('C:\\Users\\me\\.gemini\\GEMINI.md').allowed, false);
  assert.equal(checkGemini('C:\\Users\\me\\.gemini\\GEMINI.md', { allowRootDoc: true }).allowed, true);
  assert.equal(checkGemini('C:\\Users\\me\\.gemini\\plans\\roadmap.md').allowed, false);
  assert.equal(checkGemini('C:\\Users\\me\\.gemini\\plans\\roadmap.md', { allowPlans: true }).allowed, true);
  assert.equal(checkGemini('C:\\Users\\me\\.gemini\\plans\\settings.json', { allowPlans: true }).allowed, false);
});

test('path-guard SSOT: all 4 consumers import from src/security/path-guard.mjs and preserve security parity', () => {
  // Reference identity + static SSOT wiring verification
  assert.equal(omniIsBlockedUncPath, isBlockedUncPath);
  assert.equal(omniHasNonDriveColon, hasNonDriveColonSegment);
  assert.equal(omniIsShortSeg, isWindowsShortNameSegment);
  assert.equal(hasDotDotPathSegment, hasDotDotSegment);
  assert.equal(diffHasShortSeg, hasWindowsShortNameSegment);

  for (const rel of [
    'vendor/omni-viewer/omni-path-security.mjs',
    'vendor/omni-viewer/omni-server.mjs',
    'src/daemon/inline-diff-filter.mjs',
    'src/daemon/codex-media-service.mjs',
  ]) {
    const src = fs.readFileSync(path.join(ROOT_DIR, rel), 'utf8');
    assert.ok(src.includes('security/path-guard.mjs'), `${rel} must consume src/security/path-guard.mjs`);
  }
  const diffFilterSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/daemon/inline-diff-filter.mjs'), 'utf8');
  assert.equal(
    diffFilterSrc.includes('omni-server.mjs'),
    false,
    'inline-diff-filter.mjs must depend on L1 path-guard.mjs instead of vendor/omni-viewer/omni-server.mjs'
  );

  // Cross-consumer NTFS ADS + file:/// + scratch + brain parity
  assert.equal(isSensitiveFilePath('file:///C:/Users/me/project/src/app.js'), false);
  assert.equal(isSensitiveInlineDiffPath('file:///C:/Users/me/project/src/app.js'), false);
  assert.equal(isSensitiveFilePath('file:///C:/Users/me/project/src/app.js::$DATA'), true);
  assert.equal(isSensitiveInlineDiffPath('file:///C:/Users/me/project/src/app.js::$DATA'), true);
  assert.equal(isSensitiveFilePath('C:\\Users\\me\\.gemini\\antigravity\\scratch\\demo.md'), false);
  assert.equal(isSensitiveInlineDiffPath('C:\\Users\\me\\.gemini\\antigravity\\scratch\\demo.md'), false);
  assert.equal(isSensitiveFilePath('C:\\Users\\me\\.gemini\\antigravity\\scratch\\settings.json'), true);
  assert.equal(isSensitiveInlineDiffPath('C:\\Users\\me\\.gemini\\antigravity\\scratch\\settings.json'), true);

  if (process.platform === 'win32') {
    assert.deepEqual(resolveInlineDiffCandidatePath('C:\\work\\safe.txt::$DATA'), { ok: false, error: 'invalid_uri' });
    assert.deepEqual(resolveInlineDiffCandidatePath('file:///C:/work/safe.txt::$DATA'), { ok: false, error: 'invalid_uri' });
  }

  assert.equal(isHardBlockedRawPath('C:\\work\\img.png::$DATA'), true);
  assert.equal(isHardBlockedRawPath('C:\\work\\CON\\img.png'), true);
  assert.equal(isHardBlockedRawPath('\\\\198.51.100.42\\share\\img.png'), true);
  assert.equal(isHardBlockedRawPath('C:\\Users\\me\\.gemini\\antigravity\\scratch\\shot.png'), false);
  assert.equal(
    isAuthorizedGeminiPathAllowed('C:\\Users\\me\\.gemini\\antigravity\\scratch\\shot.png', { kind: 'workspace' }),
    true
  );
  assert.equal(
    isAuthorizedGeminiPathAllowed('C:\\Users\\me\\.gemini\\antigravity\\scratch\\settings.json', { kind: 'workspace' }),
    false
  );
  assert.equal(
    isAuthorizedGeminiPathAllowed('C:\\Users\\me\\.gemini\\antigravity\\brain\\conv-123\\shot.png', { kind: 'brain' }),
    true
  );
  assert.equal(
    isAuthorizedGeminiPathAllowed('file:///C:/Users/me/.gemini/antigravity/brain/conv-123/shot.png', { kind: 'brain' }),
    false
  );
});

test('path-guard SSOT P1 regressions: 8.3 short names with extensions & strict wrapped/file:// UNC/device blocking', () => {
  // P1-1 (S1-83-EXT): 8.3 short filenames WITH 1-3 char extensions (plus trailing dot/space bypass)
  for (const seg of ['SETTIN~1.JSO', 'CONFIG~1.TOM', 'OBSIDI~1.JSO', 'SECRET~1.ENV', 'a~1.c', 'SETTIN~1.JSO.']) {
    assert.equal(isWindowsShortNameSegment(seg), true, `isWindowsShortNameSegment must block ${seg}`);
  }
  for (const okSeg of ['normal~file', 'tilde~', '~1', 'backup~1.json', 'file~1.a.b', 'file~1a', 'readme.md']) {
    assert.equal(isWindowsShortNameSegment(okSeg), false, `isWindowsShortNameSegment must allow ${okSeg}`);
  }
  for (const p of [
    'C:\\Users\\me\\.gemini\\antigravity\\scratch\\myproj\\SETTIN~1.JSO',
    'C:\\Users\\me\\.gemini\\antigravity\\scratch\\myproj\\CONFIG~1.TOM',
    'C:\\Users\\me\\work\\OBSIDI~1.JSO',
    'C:\\Users\\me\\work\\SECRET~1.ENV',
  ]) {
    assert.equal(hasWindowsShortNameSegment(p), true, `hasWindowsShortNameSegment must block ${p}`);
    assert.equal(hasUserShortNameOutsideOsTmp(p), true, `hasUserShortNameOutsideOsTmp must block ${p}`);
    assert.equal(resolveInlineDiffCandidatePath(p).ok, false, `inline-diff must block ${p}`);
  }
  assert.equal(
    isSensitiveFilePath('C:\\Users\\me\\.gemini\\antigravity\\scratch\\myproj\\SETTIN~1.JSO'),
    true,
    'omni isSensitiveFilePath must block 8.3 short name inside scratch'
  );
  assert.equal(
    isAuthorizedGeminiPathAllowed('C:\\Users\\me\\.gemini\\antigravity\\scratch\\myproj\\SETTIN~1.JSO', { kind: 'workspace' }),
    false,
    'codex isAuthorizedGeminiPathAllowed must block 8.3 short name inside scratch'
  );

  // P1-2 (S1-UNC-STRICT): strict mode blocks wrapped @/quoted/file:// loopback UNC & extended-drive forms
  const strictBlocked = [
    'file://localhost/c$/Windows/win.ini',
    'file://wsl.localhost/Ubuntu/etc/passwd',
    'file://127.0.0.1/c$/Windows/win.ini',
    'file://[::1]/c$/Windows/win.ini',
    'file:////?/C:/Windows/win.ini',
    'file:///\\\\localhost\\c$\\Windows\\win.ini',
    'file:///%5c%5clocalhost%5cc%24%5cWindows%5cwin.ini',
    '@\\\\localhost\\c$\\demo.png',
    '"\\\\localhost\\c$\\demo.png"',
    "'\\\\localhost\\c$\\demo.png'",
    '@"\\\\localhost\\c$\\demo.png"',
    '"\\\\?\\C:\\demo.png"',
  ];
  for (const v of strictBlocked) {
    assert.equal(isBlockedUncOrDevicePath(v), true, `strict isBlockedUncOrDevicePath must block ${v}`);
    assert.equal(hasBlockedInlineDiffUnc(v), true, `hasBlockedInlineDiffUnc must block ${v}`);
    assert.equal(isHardBlockedRawPath(v), true, `codex isHardBlockedRawPath must block ${v}`);
  }

  // Non-strict Omni isBlockedUncPath still permits loopback/WSL/extended local drives and standard local file:/// URIs
  for (const allowed of [
    'file:///C:/work/safe.ts',
    'file://localhost/c$/temp/demo.md',
    'file://wsl.localhost/Ubuntu/home/dev/notes.md',
    'file:////?/C:/Users/dev/notes.md',
    '@\\\\localhost\\c$\\temp\\demo.md',
    '"\\\\?\\C:\\Users\\dev\\notes.md"',
  ]) {
    assert.equal(isBlockedUncPath(allowed), false, `Omni isBlockedUncPath must still allow ${allowed}`);
  }
  // Standard local file:/// URI remains allowed even in strict mode
  assert.equal(isBlockedUncOrDevicePath('file:///C:/work/safe.ts'), false);
  assert.equal(hasBlockedInlineDiffUnc('file:///C:/work/safe.ts'), false);
  // Reserved DOS device name stays blocked even when allowExtendedLocalDrive: true
  assert.equal(isBlockedUncOrDevicePath('\\\\?\\C:\\work\\CON', { allowExtendedLocalDrive: true }), true);
});
