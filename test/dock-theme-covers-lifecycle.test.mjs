// Theme Gallery & Wallpaper Gallery Cover/Thumbnail Blob Lifecycle Regression Tests
// Covers: Themes -> System -> Themes roundtrip, hot-reinject bridge takeover, revoked Blob URL recovery,
// Dock close memory purge, dlcEpoch cache invalidation, and dock-wp-gallery thumbnail rebind.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createSettingsMiniDom } from './helpers/mini-dom.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const DOCK_DIR = path.join(ROOT, 'vendor', 'prism-dock');
const FAKE_WEBP_B64 = Buffer.from('RIFF\x18\x00\x00\x00WEBPVP8 \x0c\x00\x00\x00\x30\x01\x00\x9d\x01\x2a').toString('base64');

function loadScripts(names, extra = {}) {
  const { doc, win } = createSettingsMiniDom();
  if (typeof doc.createTextNode !== 'function') {
    doc.createTextNode = (txt) => ({ nodeType: 3, textContent: String(txt ?? ''), parentNode: null, remove() {} });
  }
  const timers = new Set();
  const sandbox = {
    ...win,
    document: doc,
    console,
    Date,
    Math,
    JSON,
    Map,
    Set,
    WeakMap,
    Array,
    Object,
    String,
    Number,
    Boolean,
    RegExp,
    Promise,
    Uint8Array,
    Error,
    TypeError,
    setTimeout: (fn, ms) => {
      const id = setTimeout(() => { timers.delete(id); fn(); }, Math.min(Number(ms) || 0, 20));
      timers.add(id);
      return id;
    },
    clearTimeout: (id) => { timers.delete(id); clearTimeout(id); },
    atob: (s) => Buffer.from(s, 'base64').toString('binary'),
    Blob: class FakeBlob { constructor(parts, opts) { this.parts = parts; this.type = opts?.type || ''; } },
    ...extra,
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  const ctx = vm.createContext(sandbox);
  for (const name of names) {
    const src = fs.readFileSync(path.join(DOCK_DIR, name), 'utf8');
    vm.runInContext(src, ctx, { filename: name });
  }
  const cleanup = () => { for (const id of timers) clearTimeout(id); timers.clear(); };
  return { doc, sandbox, ctx, cleanup };
}

function findAll(root, pred, out = []) {
  if (!root) return out;
  if (pred(root)) out.push(root);
  for (const ch of root.childNodes || root.children || []) findAll(ch, pred, out);
  return out;
}

function makeTrackedUrlApi() {
  let seq = 0;
  const live = new Set();
  const revoked = new Set();
  const api = {
    createObjectURL(blob) {
      assert.ok(blob, 'createObjectURL must receive a non-null Blob');
      const u = `blob:ag-test-${++seq}`;
      live.add(u);
      return u;
    },
    revokeObjectURL(u) {
      live.delete(u);
      revoked.add(u);
    },
  };
  return { api, live, revoked };
}

test('1. Theme gallery tab roundtrip (Themes -> System -> Themes) revokes old Blob URLs cleanly and mints fresh valid URLs on return', async () => {
  const { api: urlApi, live, revoked } = makeTrackedUrlApi();
  const { doc, sandbox, cleanup } = loadScripts(['dock-theme-readme.js', 'dock-theme-covers.js', 'dock-theme-gallery.js'], { URL: urlApi });
  try {
    let coverRpcCalls = 0;
    const state = {
      open: true,
      lang: 'zh-CN',
      dlcEpoch: 0,
      dlcState: {
        ok: true,
        showDownloadableContent: true,
        installed: [{ id: 'theme-borealis', kind: 'theme', themeId: 'borealis', name: 'Borealis', version: '0.1.0-beta.1', installed: true }],
        packs: [{ id: 'theme-borealis', kind: 'theme', themeId: 'borealis', name: 'Borealis', version: '0.1.0-beta.1', installed: true }],
      },
      config: { language: 'zh-CN', themeId: 'classic', showDownloadableContent: true },
    };
    const sharedUiState = {};
    const callDock = async (act, payload) => {
      if (act === 'cover-asset') {
        coverRpcCalls += 1;
        return { ok: true, base64: FAKE_WEBP_B64, mimeType: 'image/webp', themeId: payload?.themeId };
      }
      return { ok: true, phase: 'idle' };
    };

    // Mount 1: Themes tab
    const host1 = doc.createElement('div');
    const view1 = sandbox.__agPrismThemeGallery.renderThemeGallery(
      { doc, win: sandbox, state, config: state.config, callDock, toast: () => {} },
      host1,
      { uiState: sharedUiState }
    );
    await new Promise((r) => setImmediate(r));
    await new Promise((r) => setImmediate(r));

    const classic1 = findAll(host1, (n) => n.getAttribute?.('data-testid') === 'pd-theme-poster-classic')[0];
    const borealis1 = findAll(host1, (n) => n.getAttribute?.('data-testid') === 'pd-theme-poster-borealis')[0];
    const urlClassic1 = classic1?.getAttribute('src') || '';
    const urlBorealis1 = borealis1?.getAttribute('src') || '';
    assert.ok(urlClassic1.startsWith('blob:') && live.has(urlClassic1), `Classic cover must bind live blob URL, got ${urlClassic1}`);
    assert.ok(urlBorealis1.startsWith('blob:') && live.has(urlBorealis1), `Borealis cover must bind live blob URL, got ${urlBorealis1}`);
    assert.equal(coverRpcCalls, 2, 'First mount should fetch both classic and borealis covers once');

    // Switch away to System tab (Dock remains open -> unmountAll revokes old Blob URLs, preserves Blob store)
    view1.unmount();
    assert.equal(live.size, 0, 'Switching away from Themes tab must revoke all previous Blob URLs (0 leak)');
    assert.ok(revoked.has(urlClassic1) && revoked.has(urlBorealis1), 'Previous Blob URLs must be revoked on tab leave');
    assert.ok(sharedUiState.coverBlobStore instanceof Map && sharedUiState.coverBlobStore.size === 2, 'Blob store must retain decoded Blobs while Dock stays open');

    // Mount 2: Return to Themes tab -> must synchronously mint brand-new unrevoked Blob URLs (never reuse revoked ones!)
    const host2 = doc.createElement('div');
    const view2 = sandbox.__agPrismThemeGallery.renderThemeGallery(
      { doc, win: sandbox, state, config: state.config, callDock, toast: () => {} },
      host2,
      { uiState: sharedUiState }
    );
    const classic2 = findAll(host2, (n) => n.getAttribute?.('data-testid') === 'pd-theme-poster-classic')[0];
    const borealis2 = findAll(host2, (n) => n.getAttribute?.('data-testid') === 'pd-theme-poster-borealis')[0];
    const urlClassic2 = classic2?.getAttribute('src') || '';
    const urlBorealis2 = borealis2?.getAttribute('src') || '';

    assert.ok(urlClassic2.startsWith('blob:') && live.has(urlClassic2) && !revoked.has(urlClassic2), `Return Classic URL must be live & unrevoked: ${urlClassic2}`);
    assert.ok(urlBorealis2.startsWith('blob:') && live.has(urlBorealis2) && !revoked.has(urlBorealis2), `Return Borealis URL must be live & unrevoked: ${urlBorealis2}`);
    assert.notEqual(urlClassic2, urlClassic1, 'Return Classic URL must be freshly minted, not the revoked URL');
    assert.notEqual(urlBorealis2, urlBorealis1, 'Return Borealis URL must be freshly minted, not the revoked URL');
    assert.equal(coverRpcCalls, 2, 'Return from System tab while Dock is open should mint fresh URLs from Blob store without extra RPC');

    // Close Dock completely -> unmountAll must revoke URLs AND purge Blob store (0 memory leak when Dock closed)
    state.open = false;
    view2.unmount();
    assert.equal(live.size, 0, 'Closing Dock must revoke all live Blob URLs');
    assert.equal(sharedUiState.coverBlobStore.size, 0, 'Closing Dock must purge coverBlobStore so closed Dock retains 0 Blob memory');
  } finally {
    cleanup();
  }
});

test('2. Hot-reinject bridge takeover + broken img error self-healing never leave black empty cover boxes', async () => {
  const { api: urlApi, live, revoked } = makeTrackedUrlApi();
  const { doc, sandbox, ctx, cleanup } = loadScripts(['dock-theme-readme.js', 'dock-theme-covers.js', 'dock-theme-gallery.js'], { URL: urlApi });
  try {
    // 2a) Simulate hot-reinject: dock-shell ctx.bridges is stale (ctx.callDock would hang/fail),
    // while window.__agPrismDockBridges was hot-reloaded with a fresh live callDock!
    let freshBridgeCalls = 0;
    const staleBridges = { callDock: () => new Promise(() => {}) };
    sandbox.__agPrismDockBridges = {
      callDock: async (act, payload) => {
        if (act === 'cover-asset') {
          freshBridgeCalls += 1;
          return { ok: true, base64: FAKE_WEBP_B64, mimeType: 'image/webp', themeId: payload?.themeId };
        }
        return { ok: true };
      },
    };
    sandbox.__agPrismDockBridge = { isOnline: () => true };

    const host = doc.createElement('div');
    const state = {
      open: true,
      lang: 'zh-CN',
      dlcEpoch: 1,
      dlcState: {
        ok: true,
        showDownloadableContent: true,
        installed: [{ id: 'theme-borealis', kind: 'theme', themeId: 'borealis', name: 'Borealis', version: '0.1.0-beta.1', installed: true }],
        packs: [{ id: 'theme-borealis', kind: 'theme', themeId: 'borealis', name: 'Borealis', version: '0.1.0-beta.1', installed: true }],
      },
      config: { language: 'zh-CN', themeId: 'classic', showDownloadableContent: true },
    };
    const ui = {};
    const view = sandbox.__agPrismThemeGallery.renderThemeGallery(
      { doc, win: sandbox, state, config: state.config, bridges: staleBridges, callDock: staleBridges.callDock, toast: () => {} },
      host,
      { uiState: ui }
    );
    await new Promise((r) => setImmediate(r));
    await new Promise((r) => setImmediate(r));
    assert.equal(freshBridgeCalls, 2, 'Hot-reinjected live __agPrismDockBridges must serve cover-asset immediately without hanging on orphaned closure');
    const brImg = findAll(host, (n) => n.getAttribute?.('data-testid') === 'pd-theme-poster-borealis')[0];
    const brBox = findAll(host, (n) => n.getAttribute?.('data-testid') === 'pd-theme-cover-borealis')[0];
    const firstUrl = brImg?.getAttribute('src') || '';
    assert.ok(firstUrl.startsWith('blob:') && live.has(firstUrl), 'Hot-reinject mount must bind live Borealis cover URL');

    // 2b) Simulate an img decoding/revoked-blob error -> must strip has-poster/is-loaded, evict dead URL, re-fetch & recover!
    brImg.dispatchEvent({ type: 'error' });
    assert.ok(revoked.has(firstUrl), 'Broken cover img error must revoke & evict failed URL');
    await new Promise((r) => setImmediate(r));
    await new Promise((r) => setImmediate(r));
    const recoveredUrl = brImg.getAttribute('src') || '';
    assert.ok(recoveredUrl.startsWith('blob:') && recoveredUrl !== firstUrl && live.has(recoveredUrl), `Error recovery must re-fetch and bind fresh URL, got ${recoveredUrl}`);
    assert.equal(freshBridgeCalls, 3, 'Error recovery should issue 1 forceRefresh cover-asset call');

    // 2c) Hot-reinject dock-theme-covers.js + dock-theme-gallery.js scripts again -> new instance rebinds valid URLs
    view.unmount();
    for (const name of ['dock-theme-covers.js', 'dock-theme-gallery.js']) {
      vm.runInContext(fs.readFileSync(path.join(DOCK_DIR, name), 'utf8'), ctx, { filename: name });
    }
    state.dlcEpoch = 2; // epoch bump must invalidate old Blob cache & re-fetch fresh cover
    const hostAfterReinject = doc.createElement('div');
    const viewAfter = sandbox.__agPrismThemeGallery.renderThemeGallery(
      { doc, win: sandbox, state, config: state.config, bridges: staleBridges, callDock: staleBridges.callDock, toast: () => {} },
      hostAfterReinject,
      { uiState: ui }
    );
    await new Promise((r) => setImmediate(r));
    await new Promise((r) => setImmediate(r));
    const brImgAfter = findAll(hostAfterReinject, (n) => n.getAttribute?.('data-testid') === 'pd-theme-poster-borealis')[0];
    const urlAfter = brImgAfter?.getAttribute('src') || '';
    assert.ok(urlAfter.startsWith('blob:') && live.has(urlAfter) && !revoked.has(urlAfter), `Post-reinject cover URL must be valid & live: ${urlAfter}`);
    assert.ok(brBox && brImgAfter, 'Cover nodes must remain valid across script hot-reinject');
    state.open = false;
    viewAfter.unmount();
    assert.equal(live.size, 0, 'Final unmount must leave 0 leaked Blob URLs');
  } finally {
    cleanup();
  }
});

test('3. Co-origin dock-wp-gallery.js revokes owned blob thumbs on leave and rebinds stalled/stripped thumbnails on tab return', () => {
  const { api: urlApi, live, revoked } = makeTrackedUrlApi();
  const { doc, sandbox, cleanup } = loadScripts(['dock-wp-gallery.js'], { URL: urlApi });
  try {
    const host = doc.createElement('div');
    const ui = { dlcOk: true, dlcStatus: 'ready', dlcChk: true, ep: 0, steamItems: [], subtab: 'gallery' };
    const mk = (_c, tag, attrs, kids) => {
      const n = doc.createElement(tag);
      if (attrs) {
        for (const [k, v] of Object.entries(attrs)) {
          if (v == null || v === false) continue;
          if (k === 'text') n.textContent = String(v);
          else if (k === 'class') n.className = String(v);
          else if (k === 'style' && typeof v === 'object') Object.assign(n.style, v);
          else n.setAttribute(k, v === true ? '' : String(v));
        }
      }
      for (const ch of (Array.isArray(kids) ? kids : [kids])) if (ch) n.appendChild(ch);
      return n;
    };
    const fakeBlobThumb = urlApi.createObjectURL(new sandbox.Blob([new Uint8Array(4)], { type: 'image/webp' }));
    const steamItem = { id: '42', title: 'Calm Rain', type: 'image', hasPreview: true };
    const wpBr = {
      state: ui,
      mk,
      tx: (_c, k, fb) => fb || k,
      clearNode: (n) => { while (n.firstChild) n.removeChild(n.firstChild); },
      getWp: () => ({
        wp: { steam: { items: [steamItem], authorized: true, authorizedRoot: 'C:/ws', scanned: true } },
        cfg: { showDownloadableContent: true, slots: { dark: { source: {} } }, library: { favorites: [], recent: [] } },
      }),
      getSlotCfg: (cfg) => cfg.slots.dark,
      resolveSlotKey: () => 'dark',
      normPath: (s) => s,
      buildThumbUrl: () => 'http://127.0.0.1:41999/api/wallpaper/media/steam-thumb/42',
      callWp: async () => ({ ok: true }),
      onDlcStateChanged: () => {},
      syncActiveSelection: () => {},
    };
    const wpCtx = { doc, win: sandbox, lang: 'zh-CN', state: { open: true, lang: 'zh-CN', config: { showDownloadableContent: true } }, callDock: async () => ({ ok: true, packs: [], installed: [] }) };

    sandbox.__agPrismDockWpGallery.renderGallery(host, wpCtx, wpBr);
    const card = findAll(host, (n) => n.getAttribute?.('data-wp-id') === '42')[0];
    assert.ok(card, 'Steam card must render');
    const img1 = card.querySelector('img.wp-card-canvas');
    assert.equal(img1?.getAttribute('src'), 'http://127.0.0.1:41999/api/wallpaper/media/steam-thumb/42', 'Initial thumbnail must bind loopback media URL');

    // Simulate stalled/cancelled thumb (src stripped by mid-flight rstPl) -> onHydrated must rebind automatically!
    img1.removeAttribute('src');
    card._pt = { x: true };
    sandbox.__agPrismDockWpGallery.onHydrated(wpCtx, wpBr);
    const img2 = card.querySelector('img.wp-card-canvas');
    assert.equal(img2?.getAttribute('src'), 'http://127.0.0.1:41999/api/wallpaper/media/steam-thumb/42', 'Stalled/stripped card thumbnail must auto-rebind on hydration/return');

    // Simulate a blob: thumbnail URL bound & then tab leave (disposeActive('panel-close')) -> must revoke cleanly!
    wpBr.buildThumbUrl = () => fakeBlobThumb;
    sandbox.__agPrismDockWpGallery.renderGallery(host, wpCtx, wpBr);
    assert.ok(live.has(fakeBlobThumb), 'Active blob thumbnail must stay live while tab is open');
    sandbox.__agPrismDockWpGallery.disposeActive('panel-close');
    assert.ok(revoked.has(fakeBlobThumb), 'Leaving Wallpaper tab must revoke owned blob thumbnail URLs (0 leak)');
  } finally {
    cleanup();
  }
});
