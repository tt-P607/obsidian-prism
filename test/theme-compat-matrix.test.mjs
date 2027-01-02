import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { buildDlcIntegritySignPayload } from '../src/config/dlc-trust-roots.cjs';
import { resolveCoverAssetPayload } from '../src/daemon/theme-asset-rpc.mjs';

const require = createRequire(import.meta.url);
const cdp = require('../cdp.js');
const ch30 = require('../src/channels/builders-ch30.cjs');
const { DEFAULT_CONFIG } = require('../src/config/schema.cjs');
const { readVerifiedThemePackFiles } = require('../src/channels/theme-pack-reader.cjs');
const { buildThemeSlotBundleExpression } = require('../src/channels/prism-dock-gallery-bundle.cjs');

function makeEd25519Pair() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const pubB64 = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32).toString('base64');
  return { privateKey, pubB64 };
}

function sha256Hex(content) {
  const buf = Buffer.isBuffer(content) ? content : Buffer.from(String(content), 'utf8');
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function writeSignedSyntheticTheme(
  packDir,
  {
    id = 'theme-synth-ceramic',
    themeId = 'synth-ceramic',
    version = '1.0.0',
    files,
    entry,
    covers,
    privateKey,
    tamperManifest = null,
  },
) {
  fs.mkdirSync(packDir, { recursive: true });
  const hashes = {};
  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(packDir, ...rel.split('/'));
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    const buf = Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8');
    fs.writeFileSync(abs, buf);
    hashes[rel] = sha256Hex(buf);
  }
  const manifest = {
    id,
    kind: 'theme',
    parentModule: 'appearance',
    themeId,
    name: 'Synth Ceramic Fixture',
    version,
    compat: { minPrismVersion: '1.1.0-beta.5' },
    license: 'GPL-3.0-only',
    capabilities: {
      palette: false,
      lightPreset: false,
      darkAura: false,
      accentTone: false,
      cornerStyle: false,
      logoInk: true,
      supportsWallpaper: false,
      supportsMascot: false,
    },
    ...(entry ? { entry } : {}),
    ...(covers ? { covers } : {}),
    integrity: { algorithm: 'sha256', files: hashes },
  };
  const payload = buildDlcIntegritySignPayload(manifest);
  manifest.integrity.sigAlg = 'ed25519';
  manifest.integrity.signature = crypto.sign(null, Buffer.from(payload, 'utf8'), privateKey).toString('base64');
  const finalManifest = tamperManifest ? tamperManifest(manifest) : manifest;
  fs.writeFileSync(path.join(packDir, 'dlc.manifest.json'), JSON.stringify(finalManifest, null, 2), 'utf8');
  return finalManifest;
}

function createFakeSyntheticFiles(fakeWebp) {
  const runtimeJs = `
(function (root) {
  'use strict';
  let destroyed = false;
  let initCount = 0;
  let syncCount = 0;
  let lastConfig = null;
  const api = {
    init(cfg) {
      if (destroyed) return { ok: false, status: 'destroyed' };
      initCount += 1;
      lastConfig = cfg;
      root.document.documentElement.setAttribute('data-ag-theme-id', 'synth-ceramic');
      root.document.documentElement.setAttribute('data-synth-polarity', cfg?.themeOverride || 'auto');
      return { ok: true, status: 'mounted' };
    },
    sync(cfg) {
      if (destroyed) return { ok: false, status: 'destroyed' };
      syncCount += 1;
      lastConfig = cfg;
      root.document.documentElement.setAttribute('data-ag-theme-id', 'synth-ceramic');
      root.document.documentElement.setAttribute('data-synth-polarity', cfg?.themeOverride || 'auto');
      const st = root.document.getElementById('ag-prism-theme-pack-css');
      if (st && typeof cfg?.cssText === 'string') st.textContent = cfg.cssText;
      return { ok: true, status: 'mounted' };
    },
    syncConfig(cfg) {
      return this.sync(cfg);
    },
    getStatus() {
      return { status: destroyed ? 'destroyed' : 'mounted' };
    },
    getDebugState() {
      return { destroyed, initCount, syncCount, themeId: 'synth-ceramic', lastThemeOverride: lastConfig?.themeOverride || 'auto' };
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      root.document.documentElement.removeAttribute('data-ag-theme-id');
      root.document.documentElement.removeAttribute('data-synth-polarity');
      root.__agSynthDestroyCount = (root.__agSynthDestroyCount || 0) + 1;
    },
  };
  root.__agPrismThemePack = api;
})(typeof window !== 'undefined' ? window : globalThis);
`;
  const dockSlotJs = `
(function (root) {
  'use strict';
  root.__agPrismThemeDockSlots = root.__agPrismThemeDockSlots || {};
  root.__agPrismThemeDockSlots['synth-ceramic'] = {
    mounted: false,
    mount(el) {
      this.mounted = true;
      if (el?.setAttribute) el.setAttribute('data-synth-slot', 'mounted');
    },
    unmount() {
      this.mounted = false;
    },
  };
})(typeof window !== 'undefined' ? window : globalThis);
`;
  return {
    'core.css': 'html[data-ag-theme-id="synth-ceramic"]{--synth-surface:#f7f4ef;}',
    'home.css': 'html[data-ag-theme-id="synth-ceramic"] .agy-home{background:var(--synth-surface);}',
    'workspace.css': 'html[data-ag-theme-id="synth-ceramic"] .workspace{color:#1f1d1a;}',
    'runtime.js': runtimeJs,
    'synth-slot.js': dockSlotJs,
    'covers/dark.webp': fakeWebp,
    'covers/light.webp': fakeWebp,
    'assets/grain.webp': fakeWebp,
  };
}

function createWindowDomSandbox({ onSetting = null, onAssetCall = null } = {}) {
  const byId = new Map();
  const owned = new Set();
  const revoked = [];
  let blobSeq = 0;

  const makeNode = (tag) => {
    const attrs = new Map();
    const cls = new Set();
    const styleProps = new Map();
    const node = {
      tagName: String(tag || 'div').toUpperCase(),
      nodeType: 1,
      id: '',
      textContent: '',
      hidden: false,
      parentNode: null,
      children: [],
      get attributes() {
        return [...attrs.entries()].map(([name, value]) => ({ name, value }));
      },
      get className() {
        return [...cls].join(' ');
      },
      set className(val) {
        cls.clear();
        for (const token of String(val || '').split(/\s+/).filter(Boolean)) cls.add(token);
      },
      classList: {
        add: (...items) => items.forEach((c) => cls.add(c)),
        remove: (...items) => items.forEach((c) => cls.delete(c)),
        contains: (c) => cls.has(c),
      },
      style: {
        setProperty: (k, v) => styleProps.set(k, String(v)),
        getPropertyValue: (k) => styleProps.get(k) || '',
        removeProperty: (k) => styleProps.delete(k),
      },
      setAttribute(k, v) {
        attrs.set(k, String(v));
        if (k === 'id') {
          this.id = String(v);
          byId.set(this.id, this);
        }
        if (k === 'data-ag-prism-theme-pack-owned' && String(v) === '1') owned.add(this);
      },
      getAttribute(k) {
        return attrs.get(k) ?? null;
      },
      hasAttribute(k) {
        return attrs.has(k);
      },
      removeAttribute(k) {
        attrs.delete(k);
        if (k === 'data-ag-prism-theme-pack-owned') owned.delete(this);
      },
      appendChild(child) {
        child.parentNode = this;
        this.children.push(child);
        if (child.id) byId.set(child.id, child);
        if (child.getAttribute?.('data-ag-prism-theme-pack-owned') === '1') owned.add(child);
        return child;
      },
      remove() {
        if (this.id && byId.get(this.id) === this) byId.delete(this.id);
        owned.delete(this);
        if (this.parentNode) {
          const idx = this.parentNode.children.indexOf(this);
          if (idx >= 0) this.parentNode.children.splice(idx, 1);
          this.parentNode = null;
        }
      },
    };
    return node;
  };

  const html = makeNode('html');
  const head = makeNode('head');
  const body = makeNode('body');
  body.classList.add('theme-standalone');
  const document = {
    documentElement: html,
    head,
    body,
    title: 'Antigravity',
    readyState: 'complete',
    createElement: (tag) => makeNode(tag),
    getElementById: (id) => byId.get(id) || null,
    querySelector: () => null,
    querySelectorAll(sel) {
      if (sel === '[data-ag-prism-theme-pack-owned="1"]') return [...owned];
      if (sel === '[id]') return [...byId.values()];
      if (sel.startsWith('[') && sel.endsWith(']')) {
        const attr = sel.slice(1, -1);
        return [html, head, body, ...head.children, ...body.children].filter((n) => n.hasAttribute(attr));
      }
      return [];
    },
  };

  const win = {
    document,
    location: { href: 'vscode-file://vscode-app/index.html', protocol: 'vscode-file:', pathname: '/index.html' },
    URL: {
      createObjectURL: () => `blob:synth-asset-${++blobSeq}`,
      revokeObjectURL: (url) => revoked.push(url),
    },
    Blob: class FakeBlob {
      constructor(parts, opts) {
        this.parts = parts;
        this.type = opts?.type || '';
      }
    },
    atob: (b64) => Buffer.from(b64, 'base64').toString('binary'),
    TextEncoder,
    __agPrismSetting: onSetting || (() => {}),
    __agPrismThemeAssetCall: onAssetCall || (() => {}),
  };
  win.window = win;
  win.globalThis = win;
  win.self = win;
  win.top = win;
  const context = vm.createContext({
    ...win,
    console,
    Promise,
    Map,
    Set,
    WeakMap,
    WeakSet,
    Object,
    Array,
    String,
    Number,
    Boolean,
    RegExp,
    Math,
    Date,
    JSON,
    Uint8Array,
    Error,
    setTimeout,
    clearTimeout,
  });
  context.window = win;
  context.globalThis = win;
  return { win, html, head, body, document, context, byId, owned, revoked };
}

test('Matrix §8.6 (1-2): Classic and no-external-theme mode disable Ch30 cleanly with zero bytes', () => {
  assert.equal(ch30.shouldEnableThemePack({}), false);
  assert.equal(ch30.shouldEnableThemePack({ themeId: '' }), false);
  assert.equal(ch30.shouldEnableThemePack({ themeId: 'classic' }), false);
  assert.equal(ch30.shouldEnableThemePack({ themeId: 'synth-ceramic' }), true);

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-matrix-classic-'));
  try {
    const emptyDlc = path.join(tmp, 'dlc');
    fs.mkdirSync(emptyDlc, { recursive: true });
    assert.equal(readVerifiedThemePackFiles('classic', { dlcDir: emptyDlc, repoRoot: tmp, gitRepoDir: tmp }), null);
    assert.equal(readVerifiedThemePackFiles('synth-ceramic', { dlcDir: emptyDlc, repoRoot: tmp, gitRepoDir: tmp }), null);

    const report = cdp.getChannelBudgetReport({ ...DEFAULT_CONFIG, themeId: 'classic' }, { noDiskCache: true });
    const themeRow = report.channels.find((c) => c.id === 'themePack');
    assert.ok(themeRow, 'channel budget report must list themePack');
    assert.equal(themeRow.enabled, false);
    assert.equal(themeRow.bytes, 0);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('Matrix §8.6 (3): Spec-compliant synthetic non-Borealis theme mounts, syncs in place, loads assets/covers/slot, and tears down cleanly', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-matrix-synth-'));
  try {
    const dlcDir = path.join(tmp, 'dlc');
    const { privateKey, pubB64 } = makeEd25519Pair();
    const fakeWebp = Buffer.from('RIFF\x24\x00\x00\x00WEBPVP8 synth-ceramic', 'binary');
    writeSignedSyntheticTheme(path.join(dlcDir, 'theme-synth-ceramic'), {
      id: 'theme-synth-ceramic',
      themeId: 'synth-ceramic',
      version: '1.2.3',
      files: createFakeSyntheticFiles(fakeWebp),
      entry: {
        styles: { core: ['core.css'], home: ['home.css'], workspace: ['workspace.css'] },
        engines: [],
        scripts: ['runtime.js'],
        dockSlot: 'synth-slot.js',
      },
      covers: { dark: 'covers/dark.webp', light: 'covers/light.webp' },
      privateKey,
    });

    const verified = readVerifiedThemePackFiles('synth-ceramic', {
      dlcDir,
      repoRoot: tmp,
      gitRepoDir: tmp,
      trustedEd25519Pubkeys: [pubB64],
    });
    assert.ok(verified, 'synthetic non-Borealis theme must pass signature + integrity verification');
    assert.equal(verified.source, 'dlc');
    assert.equal(verified.removable, true);
    assert.equal(verified.themeId, 'synth-ceramic');
    assert.equal(verified.version, '1.2.3');

    const expr = ch30.buildThemePackChannel(
      { ...DEFAULT_CONFIG, themeId: 'synth-ceramic', themeOverride: 'dark' },
      { dlcDir, repoRoot: tmp, gitRepoDir: tmp, trustedEd25519Pubkeys: [pubB64], noCache: true },
    );
    assert.ok(expr.includes('synth-ceramic'));

    const assetRequests = [];
    const sb = createWindowDomSandbox({
      onAssetCall(raw) {
        const req = JSON.parse(raw);
        assetRequests.push(req);
        sb.win.__agPrismThemeAssetResolve(req.reqId, {
          ok: true,
          mimeType: 'image/webp',
          base64: fakeWebp.toString('base64'),
        });
      },
    });

    const mountRes = vm.runInContext(expr, sb.context);
    assert.equal(mountRes.ok, true);
    assert.equal(mountRes.status, 'mounted');
    assert.equal(mountRes.themeId, 'synth-ceramic');
    assert.equal(sb.html.getAttribute('data-ag-prism-master'), '1');
    assert.equal(sb.html.getAttribute('data-ag-theme-id'), 'synth-ceramic');
    assert.equal(sb.html.getAttribute('data-synth-polarity'), 'dark');
    assert.ok(sb.document.getElementById('ag-prism-theme-pack-css')?.textContent.includes('--synth-surface'));

    // In-place sync when expression hash matches
    const syncRes = vm.runInContext(expr, sb.context);
    assert.equal(syncRes.ok, true);
    assert.equal(syncRes.syncedInPlace, true);

    // Asset bridge loads asset under synthetic themeId (zero hardcoded borealis)
    const blobUrl = await sb.win.__agPrismThemeAssetBridge.loadAssetObjectUrl('assets/grain.webp', 'synth-ceramic');
    assert.equal(blobUrl, 'blob:synth-asset-1');
    assert.equal(assetRequests.length, 1);
    assert.equal(assetRequests[0].themeId, 'synth-ceramic');
    assert.equal(assetRequests[0].assetPath, 'assets/grain.webp');

    // Dock slot expression dynamically reads manifest.entry.dockSlot
    const slotExpr = buildThemeSlotBundleExpression('synth-ceramic', {
      dlcDir,
      repoRoot: tmp,
      gitRepoDir: tmp,
      trustedEd25519Pubkeys: [pubB64],
    });
    assert.ok(slotExpr, 'dock slot expression must build for synthetic theme');
    vm.runInContext(slotExpr, sb.context);
    assert.equal(typeof sb.win.__agPrismThemeDockSlots?.['synth-ceramic']?.mount, 'function');

    // Verified WebP cover resolution for synthetic theme
    const cover = resolveCoverAssetPayload({
      themeId: 'synth-ceramic',
      polarity: 'dark',
      rootDir: tmp,
      gitRepoDir: tmp,
      dlcOpts: { dlcDir, trustedEd25519Pubkeys: [pubB64] },
    });
    assert.equal(cover.ok, true);
    assert.equal(cover.mimeType, 'image/webp');
    assert.deepEqual(Buffer.from(cover.base64, 'base64'), fakeWebp);

    // Teardown strips theme style, attributes, globals, and revokes blob URLs
    const rmRes = vm.runInContext(ch30.THEME_PACK_REMOVE_EXPRESSION, sb.context);
    assert.equal(rmRes.ok, true);
    assert.equal(sb.document.getElementById('ag-prism-theme-pack-css'), null);
    assert.equal(sb.html.getAttribute('data-ag-theme-id'), null);
    assert.equal(sb.html.getAttribute('data-synth-polarity'), null);
    assert.equal(sb.win.__agPrismThemePack, undefined);
    assert.deepEqual(sb.revoked, ['blob:synth-asset-1']);
    assert.equal(sb.win.__agSynthDestroyCount, 1);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('Matrix §8.6 (4-5): Installed-but-disabled, sleeping lifecycle, and uninstalled external themes fail closed to Classic', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-matrix-disabled-'));
  try {
    const baseDir = path.join(tmp, 'sidecar');
    const dlcDir = path.join(baseDir, 'dlc');
    const { privateKey, pubB64 } = makeEd25519Pair();
    const fakeWebp = Buffer.from('RIFF\x24\x00\x00\x00WEBPVP8 disabled', 'binary');
    const packDir = path.join(dlcDir, 'theme-synth-ceramic');
    writeSignedSyntheticTheme(packDir, {
      files: createFakeSyntheticFiles(fakeWebp),
      entry: { styles: { core: ['core.css'], home: [], workspace: [] }, engines: [], scripts: ['runtime.js'] },
      privateKey,
    });

    // Installed on disk, but user selects Classic -> Ch30 disabled
    assert.equal(ch30.shouldEnableThemePack({ ...DEFAULT_CONFIG, themeId: 'classic' }), false);

    // Marked disabled in module-memory.json -> fail closed
    const snapDir = path.join(baseDir, 'backups', 'snapshots');
    fs.mkdirSync(snapDir, { recursive: true });
    fs.writeFileSync(
      path.join(snapDir, 'module-memory.json'),
      JSON.stringify({ disabledDlcs: { 'theme-synth-ceramic': true } }),
      'utf8',
    );
    const disabledRead = readVerifiedThemePackFiles('synth-ceramic', {
      baseDir,
      dlcDir,
      repoRoot: tmp,
      gitRepoDir: tmp,
      trustedEd25519Pubkeys: [pubB64],
    });
    assert.equal(disabledRead, null, 'disabled theme DLC must fail closed');

    // Re-enable in module-memory, then mark sleeping in .dlc-meta.json -> fail closed
    fs.writeFileSync(path.join(snapDir, 'module-memory.json'), JSON.stringify({ disabledDlcs: {} }), 'utf8');
    fs.writeFileSync(
      path.join(packDir, '.dlc-meta.json'),
      JSON.stringify({ id: 'theme-synth-ceramic', sleeping: true }),
      'utf8',
    );
    const sleepingRead = readVerifiedThemePackFiles('synth-ceramic', {
      baseDir,
      dlcDir,
      repoRoot: tmp,
      gitRepoDir: tmp,
      trustedEd25519Pubkeys: [pubB64],
    });
    assert.equal(sleepingRead, null, 'sleeping theme DLC must fail closed');

    // Uninstall removes pack dir -> reader returns null & builder refuses to emit broken bundle
    fs.rmSync(packDir, { recursive: true, force: true });
    assert.equal(
      readVerifiedThemePackFiles('synth-ceramic', {
        baseDir,
        dlcDir,
        repoRoot: tmp,
        gitRepoDir: tmp,
        trustedEd25519Pubkeys: [pubB64],
      }),
      null,
    );
    const missingExpr = ch30.buildThemePackChannel(
      { ...DEFAULT_CONFIG, themeId: 'synth-ceramic' },
      { baseDir, dlcDir, repoRoot: tmp, gitRepoDir: tmp, trustedEd25519Pubkeys: [pubB64], noCache: true },
    );
    assert.equal(
      missingExpr,
      '',
      'missing uninstalled theme must fail closed to empty expression (Classic fallback) rather than emitting broken runtime',
    );
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('Matrix §8.6 (6): Fail-closed integrity matrix rejects missing/corrupt manifest, digest mismatch, bad/untrusted signature, undeclared file, and active CSS', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-matrix-failclosed-'));
  try {
    const { privateKey, pubB64 } = makeEd25519Pair();
    const untrusted = makeEd25519Pair();
    const fakeWebp = Buffer.from('RIFF\x24\x00\x00\x00WEBPVP8 fc', 'binary');
    const baseFiles = createFakeSyntheticFiles(fakeWebp);
    const entry = { styles: { core: ['core.css'], home: [], workspace: [] }, engines: [], scripts: ['runtime.js'] };

    const makeCaseDir = (name) => {
      const dlcDir = path.join(tmp, name, 'dlc');
      const packDir = path.join(dlcDir, 'theme-synth-ceramic');
      writeSignedSyntheticTheme(packDir, { files: baseFiles, entry, privateKey });
      return { dlcDir, packDir };
    };

    // 1) Missing manifest
    {
      const { dlcDir, packDir } = makeCaseDir('missing-manifest');
      fs.unlinkSync(path.join(packDir, 'dlc.manifest.json'));
      assert.equal(readVerifiedThemePackFiles('synth-ceramic', { dlcDir, repoRoot: tmp, gitRepoDir: tmp, trustedEd25519Pubkeys: [pubB64] }), null);
    }

    // 2) Corrupt JSON manifest
    {
      const { dlcDir, packDir } = makeCaseDir('corrupt-manifest');
      fs.writeFileSync(path.join(packDir, 'dlc.manifest.json'), '{"id":"theme-synth-ceramic",', 'utf8');
      assert.equal(readVerifiedThemePackFiles('synth-ceramic', { dlcDir, repoRoot: tmp, gitRepoDir: tmp, trustedEd25519Pubkeys: [pubB64] }), null);
    }

    // 3) Digest mismatch (tampered CSS)
    {
      const { dlcDir, packDir } = makeCaseDir('digest-mismatch');
      fs.appendFileSync(path.join(packDir, 'core.css'), '\n/* tampered */');
      assert.equal(readVerifiedThemePackFiles('synth-ceramic', { dlcDir, repoRoot: tmp, gitRepoDir: tmp, trustedEd25519Pubkeys: [pubB64] }), null);
    }

    // 4) Bad Ed25519 signature
    {
      const dlcDir = path.join(tmp, 'bad-sig', 'dlc');
      writeSignedSyntheticTheme(path.join(dlcDir, 'theme-synth-ceramic'), {
        files: baseFiles,
        entry,
        privateKey,
        tamperManifest: (m) => ({
          ...m,
          integrity: { ...m.integrity, signature: Buffer.alloc(64, 7).toString('base64') },
        }),
      });
      assert.equal(readVerifiedThemePackFiles('synth-ceramic', { dlcDir, repoRoot: tmp, gitRepoDir: tmp, trustedEd25519Pubkeys: [pubB64] }), null);
    }

    // 5) Signed with untrusted key
    {
      const dlcDir = path.join(tmp, 'untrusted-key', 'dlc');
      writeSignedSyntheticTheme(path.join(dlcDir, 'theme-synth-ceramic'), {
        files: baseFiles,
        entry,
        privateKey: untrusted.privateKey,
      });
      assert.equal(readVerifiedThemePackFiles('synth-ceramic', { dlcDir, repoRoot: tmp, gitRepoDir: tmp, trustedEd25519Pubkeys: [pubB64] }), null);
    }

    // 6) Undeclared extra file in pack directory
    {
      const { dlcDir, packDir } = makeCaseDir('undeclared-file');
      fs.writeFileSync(path.join(packDir, 'sneaky.js'), 'alert(1);', 'utf8');
      assert.equal(readVerifiedThemePackFiles('synth-ceramic', { dlcDir, repoRoot: tmp, gitRepoDir: tmp, trustedEd25519Pubkeys: [pubB64] }), null);
    }

    // 7) Static external CSS pack rejects active/remote/non-ASCII CSS
    for (const [label, badCss] of [
      ['has-selector', 'div:has(span){color:red;}'],
      ['at-import', '@import url("other.css");'],
      ['remote-url', 'body{background:url("https://evil.invalid/a.png");}'],
      ['javascript-url', 'body{background:url("javascript:alert(1)");}'],
    ]) {
      const extDlc = path.join(tmp, `ext-${label}`);
      const extPack = path.join(extDlc, 'ext-bad');
      fs.mkdirSync(extPack, { recursive: true });
      fs.writeFileSync(path.join(extPack, 'theme.css'), badCss, 'utf8');
      fs.writeFileSync(
        path.join(extPack, 'dlc.manifest.json'),
        JSON.stringify({
          id: 'ext-bad',
          kind: 'theme',
          cssEntry: 'theme.css',
          integrity: { algorithm: 'sha256', files: { 'theme.css': sha256Hex(badCss) } },
        }),
        'utf8',
      );
      const rejectedExpr = ch30.buildThemePackChannel(
        { ...DEFAULT_CONFIG, themeId: 'ext-bad' },
        { dlcDir: extDlc, noCache: true },
      );
      assert.equal(rejectedExpr, '', `static CSS pack must fail closed and reject ${label}`);
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('Matrix §8.6 (7-8): Theme preference switching isolates per-theme themePrefs and multi-window mount/teardown stays leak-free', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-matrix-prefs-'));
  try {
    const dlcDir = path.join(tmp, 'dlc');
    const { privateKey, pubB64 } = makeEd25519Pair();
    const fakeWebp = Buffer.from('RIFF\x24\x00\x00\x00WEBPVP8 prefs', 'binary');
    writeSignedSyntheticTheme(path.join(dlcDir, 'theme-synth-ceramic'), {
      files: createFakeSyntheticFiles(fakeWebp),
      entry: { styles: { core: ['core.css'], home: ['home.css'], workspace: ['workspace.css'] }, engines: [], scripts: ['runtime.js'] },
      privateKey,
    });

    const initialPrefs = {
      borealis: { orbSkin: 'aurora', soundEnabled: true },
      'synth-ceramic': { density: 'cozy' },
    };
    const darkExpr = ch30.buildThemePackChannel(
      { ...DEFAULT_CONFIG, themeId: 'synth-ceramic', themeOverride: 'dark', themePrefs: initialPrefs },
      { dlcDir, repoRoot: tmp, gitRepoDir: tmp, trustedEd25519Pubkeys: [pubB64], noCache: true },
    );
    const lightExpr = ch30.buildThemePackChannel(
      { ...DEFAULT_CONFIG, themeId: 'synth-ceramic', themeOverride: 'light', themePrefs: initialPrefs },
      { dlcDir, repoRoot: tmp, gitRepoDir: tmp, trustedEd25519Pubkeys: [pubB64], noCache: true },
    );

    // 5 independent simulated windows mount -> switch dark/light -> update isolated prefs -> teardown
    for (let w = 0; w < 5; w += 1) {
      const patches = [];
      const sb = createWindowDomSandbox({
        onSetting(raw) {
          patches.push(JSON.parse(raw));
        },
      });
      sb.html.setAttribute('data-theme', 'dark');
      sb.win.__agPrismThemeDockSlots = { unrelated: { keep: true } };

      assert.equal(vm.runInContext(darkExpr, sb.context).status, 'mounted');
      assert.equal(sb.html.getAttribute('data-synth-polarity'), 'dark');

      const setOk = sb.win.__agPrismThemePackSetPref('synth-ceramic', { density: 'compact', windowIndex: w });
      assert.equal(setOk, true);
      assert.equal(patches.length, 1);
      assert.deepEqual(patches[0].entries.themePrefs.borealis, { orbSkin: 'aurora', soundEnabled: true });
      assert.deepEqual(patches[0].entries.themePrefs['synth-ceramic'], { density: 'compact', windowIndex: w });

      // Prototype-pollution & control-char writes must be rejected without touching state
      assert.equal(sb.win.__agPrismThemePackSetPref('synth-ceramic', JSON.parse('{"__proto__":{"polluted":true}}')), false);
      assert.equal(sb.win.__agPrismThemePackSetPref('synth-ceramic', { 'bad\nkey': 'x' }), false);
      assert.equal(patches.length, 1);

      // Polarity switch syncs in-place
      const lightRes = vm.runInContext(lightExpr, sb.context);
      assert.equal(lightRes.ok, true);
      assert.equal(sb.html.getAttribute('data-synth-polarity'), 'light');

      // Teardown restores Classic cleanly while preserving host data-theme and unrelated slots
      const rmRes = vm.runInContext(ch30.THEME_PACK_REMOVE_EXPRESSION, sb.context);
      assert.equal(rmRes.ok, true);
      assert.equal(sb.html.getAttribute('data-ag-theme-id'), null);
      assert.equal(sb.html.getAttribute('data-theme'), 'dark', 'host data-theme must survive theme teardown');
      assert.equal(sb.byId.size, 0, `window ${w} must leave 0 style nodes`);
      assert.equal(sb.owned.size, 0, `window ${w} must leave 0 owned DOM nodes`);
      assert.equal(sb.win.__agPrismThemePack, undefined);
      assert.equal(sb.win.__agPrismThemeDockSlots.unrelated.keep, true);
      assert.equal(sb.win.__agSynthDestroyCount, 1);
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('Matrix §8.6 (7): scripts/test-theme-matrix.mjs CLI fails closed on unknown flags and missing option values', () => {
  const repoRoot = path.resolve(import.meta.dirname, '..');
  const cliScript = path.join(repoRoot, 'scripts', 'test-theme-matrix.mjs');
  const cases = [
    { args: ['--synthetic-only', '--strict-externals'], errRe: /Unknown argument: --strict-externals/ },
    { args: ['--synthetic-only', '--strict-external'], errRe: /cannot verify external inputs/ },
    { args: ['--synthetic-only', '--out'], errRe: /Missing required value for --out/ },
    { args: ['--synthetic-only', '--v022'], errRe: /Missing required value for --v022/ },
    { args: ['--synthetic-only', '--v025', '--json'], errRe: /Missing required value for --v025/ },
  ];
  for (const c of cases) {
    const res = spawnSync(process.execPath, [cliScript, ...c.args], {
      cwd: repoRoot,
      encoding: 'utf8',
      windowsHide: true,
    });
    assert.equal(res.status, 1, `Expected exit 1 for args ${c.args.join(' ')}, got ${res.status}`);
    assert.match(res.stderr, c.errRe);
  }
});

test('Theme matrix requires a completed non-empty run, including every external case', async () => {
  const { parseSpecOutput, passedTarget } = await import('../scripts/test-theme-matrix.mjs');
  const log = '✔ nested tests 900 pass 901 fail 3 (2ms)\nℹ tests 2\nℹ pass 2\nℹ fail 0\nℹ skipped 0\nℹ todo 0\nℹ cancelled 0\n';
  const run = { ...parseSpecOutput(log), exitCode: 0 };
  assert.equal(run.counts.tests, 2);
  assert.equal(passedTarget(run), true);
  assert.equal(passedTarget({ ...parseSpecOutput(''), exitCode: 0 }), false);
  for (const key of ['skipped', 'todo', 'fail', 'cancelled']) {
    assert.equal(passedTarget({ ...run, counts: { ...run.counts, [key]: 1 } }), false);
  }
});

test('Signed theme check refuses a manifest-shaped directory before loading any theme script', async t => {
  const { checkSignedBorealis } = await import('../scripts/test-theme-matrix.mjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-unverified-fixture-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, 'borealis-client.js'), '// inert fixture');
  fs.writeFileSync(path.join(dir, 'dlc.manifest.json'), JSON.stringify({
    id: 'theme-borealis', themeId: 'borealis', version: '0.2.5', kind: 'theme',
  }));
  assert.throws(() => checkSignedBorealis(dir), /Invalid signed Borealis input/);
});
