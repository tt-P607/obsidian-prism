import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const fsSafe = require('../src/utils/fs-safe.cjs');

import {
  WALLPAPER_CONFIG_FILENAME,
  collectAllowedConfigRoots,
  hasSymlinkInChain,
  resolveTrustedGeminiSubdir,
  resolveWallpaperConfigPath,
} from '../vendor/wallpaper/media-security.mjs';
import { writeConfigFileAtomicSync } from '../vendor/wallpaper/recipe-store.mjs';
import { assertChainNoSymlinkSync } from '../sidecars/daemon/brain-archive.mjs';
import { assertExportAncestorsNoSymlink } from '../src/daemon/prism-dock-reset.mjs';

const IS_WIN = process.platform === 'win32';

function makeMockWinFs(links, realDirs) {
  const norm = (p) => path.win32.resolve(String(p || '')).toLowerCase();
  const linkMap = new Map(Object.entries(links).map(([k, v]) => [norm(k), v]));
  const dirSet = new Set(realDirs.map(norm));
  const realpathFn = (p) => {
    const k = norm(p);
    if (linkMap.has(k)) return linkMap.get(k);
    for (const [lk, target] of linkMap.entries()) {
      const prefix = lk.endsWith('\\') ? lk : `${lk}\\`;
      if (k.startsWith(prefix)) {
        const rest = path.win32.resolve(String(p)).slice(lk.length + 1);
        const mapped = path.win32.join(target, rest);
        return linkMap.get(norm(mapped)) || mapped;
      }
    }
    return path.win32.resolve(String(p));
  };
  realpathFn.native = realpathFn;
  return {
    lstatSync(p) {
      const k = norm(p);
      if (linkMap.has(k)) return { isSymbolicLink: () => true, isDirectory: () => false };
      if (dirSet.has(k)) return { isSymbolicLink: () => false, isDirectory: () => true };
      const err = new Error(`ENOENT: ${p}`);
      err.code = 'ENOENT';
      throw err;
    },
    statSync(p) {
      const k = norm(p);
      if (linkMap.has(k)) {
        const t = linkMap.get(k);
        return { isSymbolicLink: () => false, isDirectory: () => dirSet.has(norm(t)) };
      }
      if (dirSet.has(k)) return { isSymbolicLink: () => false, isDirectory: () => true };
      const err = new Error(`ENOENT: ${p}`);
      err.code = 'ENOENT';
      throw err;
    },
    realpathSync: realpathFn,
  };
}

test('fs-safe resolveTrustedWindowsGeminiRootJunction supports parent ~/.gemini junction while rejecting untrusted targets', () => {
  const home = 'C:\\Users\\alice';
  const geminiLink = 'C:\\Users\\alice\\.gemini';
  const realGemini = 'D:\\GeminiData';
  const mockFs = makeMockWinFs(
    {
      [geminiLink]: realGemini,
      'C:\\Users\\alice\\.gemini\\evil-sub': 'D:\\Other',
    },
    [
      realGemini,
      'D:\\GeminiData\\config',
      'D:\\GeminiData\\antigravity',
      'C:\\Users\\alice\\.gemini\\config',
      'C:\\Users\\alice\\.gemini\\antigravity',
    ],
  );

  // Parent ~/.gemini itself is a trusted junction
  assert.equal(
    fsSafe.resolveTrustedWindowsGeminiRootJunction(geminiLink, { platform: 'win32', fsImpl: mockFs, homeDir: home }),
    realGemini,
  );
  // Existing regular subdir inside junctioned ~/.gemini
  assert.equal(
    fsSafe.resolveTrustedWindowsGeminiRootJunction('C:\\Users\\alice\\.gemini\\config', { platform: 'win32', fsImpl: mockFs, homeDir: home }),
    'D:\\GeminiData\\config',
  );
  // Missing subdir (~/.gemini/antigravity-cli not yet created) under junctioned ~/.gemini
  assert.equal(
    fsSafe.resolveTrustedWindowsGeminiRootJunction('C:\\Users\\alice\\.gemini\\antigravity-cli', { platform: 'win32', fsImpl: mockFs, homeDir: home }),
    'D:\\GeminiData\\antigravity-cli',
  );
  // Non-allowlisted subdir under junctioned ~/.gemini stays rejected
  assert.equal(
    fsSafe.resolveTrustedWindowsGeminiRootJunction('C:\\Users\\alice\\.gemini\\evil-sub', { platform: 'win32', fsImpl: mockFs, homeDir: home }),
    null,
  );
  // Non-Windows stays rejected
  assert.equal(
    fsSafe.resolveTrustedWindowsGeminiRootJunction(geminiLink, { platform: 'linux', fsImpl: mockFs, homeDir: home }),
    null,
  );

  // System directory target and UNC target stay strictly rejected
  const badSysFs = makeMockWinFs({ [geminiLink]: 'C:\\Windows\\System32' }, ['C:\\Windows\\System32']);
  assert.equal(
    fsSafe.resolveTrustedWindowsGeminiRootJunction(geminiLink, { platform: 'win32', fsImpl: badSysFs, homeDir: home }),
    null,
  );
  const badUncFs = makeMockWinFs({ [geminiLink]: '\\\\evil-server\\share\\.gemini' }, ['\\\\evil-server\\share\\.gemini']);
  assert.equal(
    fsSafe.resolveTrustedWindowsGeminiRootJunction(geminiLink, { platform: 'win32', fsImpl: badUncFs, homeDir: home }),
    null,
  );
  // Untrusted child symlink to Windows inside valid parent ~/.gemini junction stays rejected
  const mixedBadFs = makeMockWinFs(
    {
      [geminiLink]: realGemini,
      'C:\\Users\\alice\\.gemini\\config': 'C:\\Windows\\Temp',
    },
    [realGemini, 'C:\\Windows\\Temp'],
  );
  assert.equal(
    fsSafe.resolveTrustedWindowsGeminiRootJunction('C:\\Users\\alice\\.gemini\\config', { platform: 'win32', fsImpl: mixedBadFs, homeDir: home }),
    null,
  );
});

test('Windows live NTFS Junction at parent ~/.gemini works across media-security, recipe-store, brain-archive, and prism-dock-reset', { skip: !IS_WIN }, () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-gemini-junc-'));
  const origUserProfile = process.env.USERPROFILE;
  const origHome = process.env.HOME;
  const origCfgEnv = process.env.PRISM_WALLPAPER_CONFIG_PATH;
  try {
    const fakeHome = path.join(tmp, 'home');
    const realGemini = path.join(tmp, 'real-gemini');
    const realConfig = path.join(realGemini, 'config');
    const realAntigravity = path.join(realGemini, 'antigravity');
    const realSidecar = path.join(realAntigravity, 'sidecar_data', 'obsidian-prism', 'backups', 'exports');
    fs.mkdirSync(fakeHome, { recursive: true });
    fs.mkdirSync(realConfig, { recursive: true });
    fs.mkdirSync(realSidecar, { recursive: true });

    const junctionGemini = path.join(fakeHome, '.gemini');
    fs.symlinkSync(realGemini, junctionGemini, 'junction');

    process.env.USERPROFILE = fakeHome;
    process.env.HOME = fakeHome;
    delete process.env.PRISM_WALLPAPER_CONFIG_PATH;

    // 1. resolveTrustedGeminiSubdir resolves existing & missing subdirs to real target
    assert.equal(
      resolveTrustedGeminiSubdir('config', fakeHome).toLowerCase(),
      fs.realpathSync.native(realConfig).toLowerCase(),
    );
    assert.equal(
      resolveTrustedGeminiSubdir('antigravity-cli', fakeHome).toLowerCase(),
      path.join(fs.realpathSync.native(realGemini), 'antigravity-cli').toLowerCase(),
    );

    // 2. collectAllowedConfigRoots & resolveWallpaperConfigPath (default + env override + explicit configPath)
    const roots = collectAllowedConfigRoots(fakeHome);
    assert.ok(roots.realRoots.some((r) => r.toLowerCase() === fs.realpathSync.native(realGemini).toLowerCase()));
    const defaultCfgPath = resolveWallpaperConfigPath();
    assert.equal(
      defaultCfgPath.toLowerCase(),
      path.join(fs.realpathSync.native(realConfig), WALLPAPER_CONFIG_FILENAME).toLowerCase(),
    );

    const viaJunctionCfg = path.join(junctionGemini, 'config', WALLPAPER_CONFIG_FILENAME);
    process.env.PRISM_WALLPAPER_CONFIG_PATH = viaJunctionCfg;
    const overrideResolved = resolveWallpaperConfigPath();
    assert.equal(overrideResolved.toLowerCase(), defaultCfgPath.toLowerCase());
    delete process.env.PRISM_WALLPAPER_CONFIG_PATH;

    assert.equal(resolveWallpaperConfigPath({ configPath: viaJunctionCfg }).toLowerCase(), defaultCfgPath.toLowerCase());

    // 3. writeConfigFileAtomicSync succeeds through parent junction path and default path
    writeConfigFileAtomicSync(viaJunctionCfg, { enabled: true, opacity: 0.4 });
    assert.equal(fs.existsSync(path.join(realConfig, WALLPAPER_CONFIG_FILENAME)), true);

    // 4. Untrusted nested symlink under junctioned ~/.gemini/config MUST still be refused
    const evilOutside = path.join(tmp, 'evil-outside');
    fs.mkdirSync(evilOutside, { recursive: true });
    const evilLink = path.join(realConfig, 'evil-link');
    fs.symlinkSync(evilOutside, evilLink, 'junction');
    assert.equal(hasSymlinkInChain(path.join(evilLink, WALLPAPER_CONFIG_FILENAME), realGemini), true);
    assert.throws(
      () => writeConfigFileAtomicSync(path.join(junctionGemini, 'config', 'evil-link', WALLPAPER_CONFIG_FILENAME), { enabled: false }),
      /Refusing symbolic link/i,
    );

    // 5. PRISM_WALLPAPER_CONFIG_PATH pointing to untrusted nested symlink falls back to defaultPath
    process.env.PRISM_WALLPAPER_CONFIG_PATH = path.join(junctionGemini, 'config', 'evil-link', WALLPAPER_CONFIG_FILENAME);
    assert.equal(resolveWallpaperConfigPath().toLowerCase(), defaultCfgPath.toLowerCase());
    delete process.env.PRISM_WALLPAPER_CONFIG_PATH;

    // 6. brain-archive assertChainNoSymlinkSync, prism-dock-reset assertExportAncestorsNoSymlink & fs-safe atomic write allow parent ~/.gemini junction
    assert.doesNotThrow(() => fsSafe.writeFileAtomicNoSymlinkSync(path.join(junctionGemini, 'config', 'ok.json'), '{"ok":true}', { mkdir: true }));
    assert.doesNotThrow(() => fsSafe.assertSafeRegularFileSync(path.join(junctionGemini, 'config', 'ok.json')));
    assert.doesNotThrow(() => assertChainNoSymlinkSync(path.join(junctionGemini, 'antigravity', 'sidecar_data'), 'brain archive'));
    assert.doesNotThrow(() => assertExportAncestorsNoSymlink(path.join(junctionGemini, 'antigravity', 'sidecar_data', 'obsidian-prism', 'backups', 'exports')));
    assert.throws(
      () => assertChainNoSymlinkSync(path.join(junctionGemini, 'config', 'evil-link', 'x.json'), 'brain archive'),
      /Refusing symlink/i,
    );
    assert.throws(
      () => assertExportAncestorsNoSymlink(path.join(junctionGemini, 'config', 'evil-link')),
      /Refusing symbolic link/i,
    );
  } finally {
    if (origUserProfile === undefined) delete process.env.USERPROFILE; else process.env.USERPROFILE = origUserProfile;
    if (origHome === undefined) delete process.env.HOME; else process.env.HOME = origHome;
    if (origCfgEnv === undefined) delete process.env.PRISM_WALLPAPER_CONFIG_PATH; else process.env.PRISM_WALLPAPER_CONFIG_PATH = origCfgEnv;
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
