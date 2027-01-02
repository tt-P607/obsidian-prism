import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { buildDlcIntegritySignPayload } from '../src/config/dlc-trust-roots.cjs';

const require = createRequire(import.meta.url);
const domBusModule = require('../src/runtime/dom-bus.js');
const hostThemeBridgeModule = require('../src/runtime/host-theme-bridge.js');
const ch30 = require('../src/channels/builders-ch30.cjs');
const { REMOVE_EXPRESSION } = require('../src/channels/teardown.cjs');
const { DEFAULT_CONFIG } = require('../src/config/schema.cjs');

const CYCLES = 100;

function createInstrumentedDomEnv() {
  const liveMOs = new Set();
  const liveROs = new Set();
  const liveIOs = new Set();
  const allMOs = [];
  const allROs = [];
  const allIOs = [];
  const activeTimers = new Map();
  const activeRafs = new Map();
  const winListeners = new Map();
  const docListeners = new Map();
  const elListeners = new Map();
  let timerSeq = 1;
  let rafSeq = 1;

  const trackAdd = (map, type, fn) => {
    let set = map.get(type);
    if (!set) {
      set = new Set();
      map.set(type, set);
    }
    set.add(fn);
  };
  const trackRemove = (map, type, fn) => {
    const set = map.get(type);
    if (!set) return;
    set.delete(fn);
    if (!set.size) map.delete(type);
  };
  const countMapListeners = (map) => {
    let n = 0;
    for (const set of map.values()) n += set.size;
    return n;
  };

  class TrackedMO {
    constructor(cb) {
      this.cb = cb;
      this.active = false;
      this.targets = new Set();
      allMOs.push(this);
    }
    observe(target) {
      this.active = true;
      this.targets.add(target);
      liveMOs.add(this);
    }
    disconnect() {
      this.active = false;
      this.targets.clear();
      liveMOs.delete(this);
    }
    takeRecords() {
      return [];
    }
    trigger(records) {
      this.cb(records, this);
    }
  }

  class TrackedRO {
    constructor(cb) {
      this.cb = cb;
      this.observed = new Set();
      allROs.push(this);
    }
    observe(el) {
      this.observed.add(el);
      liveROs.add(this);
    }
    unobserve(el) {
      this.observed.delete(el);
      if (!this.observed.size) liveROs.delete(this);
    }
    disconnect() {
      this.observed.clear();
      liveROs.delete(this);
    }
    trigger(entries) {
      this.cb(entries, this);
    }
  }

  class TrackedIO {
    constructor(cb) {
      this.cb = cb;
      this.observed = new Set();
      allIOs.push(this);
    }
    observe(el) {
      this.observed.add(el);
      liveIOs.add(this);
    }
    unobserve(el) {
      this.observed.delete(el);
      if (!this.observed.size) liveIOs.delete(this);
    }
    disconnect() {
      this.observed.clear();
      liveIOs.delete(this);
    }
    trigger(entries) {
      this.cb(entries, this);
    }
  }

  const makeEl = (tag) => {
    const attrs = new Map();
    const listeners = new Map();
    const el = {
      tagName: String(tag || 'div').toUpperCase(),
      nodeType: 1,
      isConnected: true,
      dataset: {},
      style: {},
      className: '',
      parentElement: null,
      parentNode: null,
      setAttribute(k, v) {
        attrs.set(k, String(v));
      },
      getAttribute(k) {
        return attrs.get(k) ?? null;
      },
      hasAttribute(k) {
        return attrs.has(k);
      },
      removeAttribute(k) {
        attrs.delete(k);
      },
      addEventListener(type, fn) {
        trackAdd(listeners, type, fn);
        trackAdd(elListeners, `${type}:${el._id}`, fn);
      },
      removeEventListener(type, fn) {
        trackRemove(listeners, type, fn);
        trackRemove(elListeners, `${type}:${el._id}`, fn);
      },
      _id: Math.random().toString(36).slice(2),
    };
    return el;
  };

  const html = makeEl('html');
  const body = makeEl('body');
  const doc = {
    documentElement: html,
    body,
    addEventListener(type, fn) {
      trackAdd(docListeners, type, fn);
    },
    removeEventListener(type, fn) {
      trackRemove(docListeners, type, fn);
    },
  };

  const win = {
    document: doc,
    MutationObserver: TrackedMO,
    ResizeObserver: TrackedRO,
    IntersectionObserver: TrackedIO,
    CustomEvent: class CustomEvent {
      constructor(type, init) {
        this.type = type;
        this.detail = init?.detail;
      }
    },
    addEventListener(type, fn) {
      trackAdd(winListeners, type, fn);
    },
    removeEventListener(type, fn) {
      trackRemove(winListeners, type, fn);
    },
    dispatchEvent() {},
    requestAnimationFrame(fn) {
      const id = rafSeq++;
      activeRafs.set(id, fn);
      return id;
    },
    cancelAnimationFrame(id) {
      activeRafs.delete(id);
    },
    setTimeout(fn, ms) {
      const id = timerSeq++;
      activeTimers.set(id, { fn, ms });
      return id;
    },
    clearTimeout(id) {
      activeTimers.delete(id);
    },
  };
  doc.defaultView = win;

  const flushRafs = () => {
    const batch = [...activeRafs.entries()];
    activeRafs.clear();
    for (const [, fn] of batch) fn(16);
  };

  return {
    win,
    doc,
    html,
    body,
    makeEl,
    liveMOs,
    liveROs,
    liveIOs,
    allMOs,
    allROs,
    allIOs,
    activeTimers,
    activeRafs,
    flushRafs,
    countWinListeners: () => countMapListeners(winListeners),
    countDocListeners: () => countMapListeners(docListeners),
    countElListeners: () => countMapListeners(elListeners),
  };
}

test('Stage 8 §10.3/§10.5 (1): dom-bus survives 100x mount -> switch -> teardown cycles with 0 leaks, idempotent double-dispose, and stale callback immunity', () => {
  const env = createInstrumentedDomEnv();
  const realSetTimeout = globalThis.setTimeout;
  const realClearTimeout = globalThis.clearTimeout;
  // Intercept global timers used inside dom-bus internal windows (bumpScrollBusy / setDragResizing)
  const globalTimers = new Set();
  globalThis.setTimeout = (fn, ms, ...args) => {
    const id = realSetTimeout(() => {
      globalTimers.delete(id);
      fn(...args);
    }, ms);
    globalTimers.add(id);
    return id;
  };
  globalThis.clearTimeout = (id) => {
    globalTimers.delete(id);
    return realClearTimeout(id);
  };

  try {
    let lastBus = null;
    for (let i = 0; i < CYCLES; i += 1) {
      const bus = domBusModule.createInstance(env.doc, env.win);
      lastBus = bus;
      bus.attach(env.doc, env.win);

      let subCalls = 0;
      let sizeCalls = 0;
      let visCalls = 0;
      let batchReads = 0;
      let batchWrites = 0;
      let taskRuns = 0;

      const elA = env.makeEl('div');
      const elB = env.makeEl('div');
      bus.subscribe(`sub-a-${i}`, () => { subCalls += 1; }, { childList: true, subtree: true, immediate: true });
      bus.subscribe(`sub-b-${i}`, () => { subCalls += 1; }, { attributes: true, attributeFilter: ['data-state'], rootOnly: true, immediate: true });
      bus.observeSize(elA, () => { sizeCalls += 1; });
      bus.observeVisibility(elB, () => { visCalls += 1; }, { doc: env.doc });

      // Simulate state switches & queued work
      bus.applyPerformanceMode(i % 2 === 0 ? 'performance' : 'quality', env.doc, env.win);
      bus.setStreaming(true);
      bus.beginRouteTransition(200);
      bus.setDragResizing(true);
      bus.bumpScrollBusy(120);
      bus.measure(`m-${i}`, () => { batchReads += 1; });
      bus.mutate(`w-${i}`, () => { batchWrites += 1; });
      bus.scheduleTask(`t-${i}`, () => { taskRuns += 1; }, { priority: 'background' });

      // Deliver live MO/RO/IO events before teardown
      for (const mo of [...env.liveMOs]) {
        mo.trigger([{ type: 'childList', target: env.body, addedNodes: [elA], removedNodes: [] }]);
      }
      for (const ro of [...env.liveROs]) {
        ro.trigger([{ target: elA, contentRect: { width: 320, height: 180 } }]);
      }
      for (const io of [...env.liveIOs]) {
        io.trigger([{ target: elB, isIntersecting: true }]);
      }
      bus.flushNow();
      assert.equal(batchReads, 1);
      assert.equal(batchWrites, 1);
      assert.ok(subCalls >= 1, `cycle ${i}: subscriber should receive live mutation`);
      assert.equal(sizeCalls, 1);
      assert.equal(visCalls, 1);

      const capturedMos = [...env.liveMOs];
      const capturedRos = [...env.liveROs];
      const capturedIos = [...env.liveIOs];

      // Teardown + idempotent double-dispose
      bus.dispose(env.doc, env.win);
      bus.dispose(env.doc, env.win);

      const dbg = bus.getDebugState();
      assert.equal(dbg.subscriberCount, 0, `cycle ${i}: subscriberCount must be 0`);
      assert.equal(dbg.observing, false, `cycle ${i}: observing must be false`);
      assert.equal(dbg.listenersAttached, false, `cycle ${i}: listenersAttached must be false`);
      assert.equal(dbg.sizeObservedCount, 0, `cycle ${i}: sizeObservedCount must be 0`);
      assert.equal(dbg.visibilityObservedCount, 0, `cycle ${i}: visibilityObservedCount must be 0`);
      assert.equal(dbg.pendingMeasures, 0, `cycle ${i}: pendingMeasures must be 0`);
      assert.equal(dbg.pendingMutates, 0, `cycle ${i}: pendingMutates must be 0`);
      assert.equal(dbg.pendingTasks, 0, `cycle ${i}: pendingTasks must be 0`);
      assert.equal(env.liveMOs.size, 0, `cycle ${i}: 0 leaked MutationObservers`);
      assert.equal(env.liveROs.size, 0, `cycle ${i}: 0 leaked ResizeObservers`);
      assert.equal(env.liveIOs.size, 0, `cycle ${i}: 0 leaked IntersectionObservers`);
      assert.equal(env.countWinListeners(), 0, `cycle ${i}: 0 leaked window listeners`);
      assert.equal(env.countDocListeners(), 0, `cycle ${i}: 0 leaked document listeners`);
      assert.equal(env.countElListeners(), 0, `cycle ${i}: 0 leaked element listeners`);
      assert.equal(env.activeRafs.size, 0, `cycle ${i}: 0 leaked rAF callbacks`);
      assert.equal(globalTimers.size, 0, `cycle ${i}: 0 leaked timers`);
      assert.equal(env.html.getAttribute('data-ag-cs-perf-mode'), null);
      assert.equal(env.html.getAttribute('data-ag-cs-resizing'), null);

      // Stale post-teardown callbacks must be completely ignored
      const prevSub = subCalls;
      const prevSize = sizeCalls;
      const prevVis = visCalls;
      for (const mo of capturedMos) mo.trigger([{ type: 'childList', target: env.body, addedNodes: [], removedNodes: [] }]);
      for (const ro of capturedRos) ro.trigger([{ target: elA, contentRect: { width: 100, height: 100 } }]);
      for (const io of capturedIos) io.trigger([{ target: elB, isIntersecting: false }]);
      env.flushRafs();
      assert.equal(subCalls, prevSub, `cycle ${i}: stale MO callback must not fire after dispose`);
      assert.equal(sizeCalls, prevSize, `cycle ${i}: stale RO callback must not fire after dispose`);
      assert.equal(visCalls, prevVis, `cycle ${i}: stale IO callback must not fire after dispose`);
      assert.equal(taskRuns, 0, `cycle ${i}: cancelled background task must not fire after dispose`);
    }

    // Recovery check after 100 cycles: re-attaching works cleanly
    let recovered = 0;
    lastBus.attach(env.doc, env.win);
    lastBus.subscribe('recover', () => { recovered += 1; }, { childList: true, immediate: true });
    for (const mo of [...env.liveMOs]) mo.trigger([{ type: 'childList', target: env.body, addedNodes: [], removedNodes: [] }]);
    assert.equal(recovered, 1, 'dom-bus must recover cleanly on re-mount after 100x dispose');
    lastBus.dispose(env.doc, env.win);
    assert.equal(env.liveMOs.size, 0);
  } finally {
    for (const id of globalTimers) realClearTimeout(id);
    globalThis.setTimeout = realSetTimeout;
    globalThis.clearTimeout = realClearTimeout;
  }
});

test('Stage 8 §10.3/§10.5 (2): host-theme-bridge survives 100x subscribe -> mode switch -> dispose cycles with 0 leaked provider or matchMedia listeners', () => {
  let rawMode = 3; // dark
  let systemDark = true;
  const providerSubs = new Set();
  const mediaListeners = new Set();

  const provider = {
    getState: () => rawMode,
    onDidChange(cb) {
      providerSubs.add(cb);
      return () => {
        providerSubs.delete(cb);
      };
    },
    pushUpdate(nextRaw) {
      rawMode = nextRaw;
      for (const cb of [...providerSubs]) cb(nextRaw);
    },
  };

  const rootEl = {
    id: 'root',
    isConnected: true,
    __reactContainer$stress: {
      current: {
        memoizedProps: { value: { themeModeProvider: provider } },
        child: null,
        sibling: null,
      },
    },
  };
  const doc = {
    documentElement: { classList: { contains: () => false, remove() {} } },
    body: { firstElementChild: rootEl, classList: { contains: () => false } },
    getElementById: (id) => (id === 'root' ? rootEl : null),
    querySelectorAll: () => [],
  };
  const mql = {
    get matches() {
      return systemDark;
    },
    addEventListener(ev, fn) {
      if (ev === 'change') mediaListeners.add(fn);
    },
    removeEventListener(ev, fn) {
      if (ev === 'change') mediaListeners.delete(fn);
    },
  };
  const win = {
    document: doc,
    matchMedia: (q) => (q.includes('dark') ? mql : { matches: !systemDark }),
  };
  doc.defaultView = win;

  try {
    for (let i = 0; i < CYCLES; i += 1) {
      const received = [];
      const u1 = hostThemeBridgeModule.subscribe((ev) => received.push(['u1', ev.mode, ev.resolvedTheme, ev.source]), { doc, win });
      const u2 = hostThemeBridgeModule.subscribe((ev) => received.push(['u2', ev.mode, ev.resolvedTheme, ev.source]), { doc, win });

      assert.equal(providerSubs.size, 1, `cycle ${i}: provider must hold exactly 1 shared subscription`);
      assert.equal(mediaListeners.size, 1, `cycle ${i}: matchMedia must hold exactly 1 listener`);

      const rLight = hostThemeBridgeModule.setMode('light', { doc, win });
      assert.equal(rLight.ok, true);
      assert.equal(rLight.resolvedTheme, 'light');

      const rAuto = hostThemeBridgeModule.setMode('auto', { doc, win });
      assert.equal(rAuto.ok, true);

      // Flip system theme via matchMedia
      systemDark = !systemDark;
      for (const fn of [...mediaListeners]) fn({ matches: systemDark });
      assert.ok(received.some((e) => e[3] === 'system'), `cycle ${i}: system matchMedia change must propagate`);

      const capturedProviderCbs = [...providerSubs];
      const capturedMediaCbs = [...mediaListeners];

      if (i % 2 === 0) {
        hostThemeBridgeModule.dispose();
        hostThemeBridgeModule.dispose(); // idempotent double-dispose
      } else {
        u1();
        u2();
        u2(); // idempotent double-unsub
        hostThemeBridgeModule.dispose();
      }

      assert.equal(providerSubs.size, 0, `cycle ${i}: 0 leaked provider subscriptions`);
      assert.equal(mediaListeners.size, 0, `cycle ${i}: 0 leaked matchMedia listeners`);
      assert.equal(hostThemeBridgeModule.getDebugState().listenerCount, 0);
      assert.equal(hostThemeBridgeModule.getDebugState().attached, false);

      // Stale callbacks after dispose must produce 0 events
      const countAfterDispose = received.length;
      for (const cb of capturedProviderCbs) cb(3);
      for (const fn of capturedMediaCbs) fn({ matches: !systemDark });
      assert.equal(received.length, countAfterDispose, `cycle ${i}: stale callbacks must be ignored after dispose`);

      // Reset provider state for next cycle
      rawMode = 3;
    }

    // Recovery after 100 cycles
    const postEvents = [];
    const unsub = hostThemeBridgeModule.subscribe((ev) => postEvents.push(ev), { doc, win });
    hostThemeBridgeModule.setMode('light', { doc, win });
    assert.equal(postEvents.length, 1);
    assert.equal(postEvents[0].resolvedTheme, 'light');
    unsub();
    assert.equal(providerSubs.size, 0);
    assert.equal(mediaListeners.size, 0);
  } finally {
    hostThemeBridgeModule.dispose();
  }
});

test('Stage 8 §10.3/§10.5 (3): Ch30 theme pack + REMOVE_EXPRESSION survive 100x mount -> switch -> teardown cycles with 0 leaked DOM, globals, timers, or blobs', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-stress-100x-'));
  try {
    const dlcDir = path.join(tmp, 'dlc');
    const packDir = path.join(dlcDir, 'theme-stress-fx');
    fs.mkdirSync(packDir, { recursive: true });
    const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
    const pubB64 = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32).toString('base64');

    const runtimeJs = `
(function (root) {
  'use strict';
  let dead = false;
  let tmr = 0;
  let raf = 0;
  let ownedEl = null;
  const onFocus = () => {};
  const api = {
    init(cfg) { return this.sync(cfg); },
    sync(cfg) {
      if (dead) return { ok: false, status: 'destroyed' };
      const doc = root.document;
      doc.documentElement.setAttribute('data-ag-theme-id', 'stress-fx');
      doc.documentElement.setAttribute('data-ag-br-polarity', cfg?.themeOverride || 'dark');
      if (!ownedEl) {
        ownedEl = doc.createElement('div');
        ownedEl.setAttribute('data-ag-prism-theme-pack-owned', '1');
        doc.body.appendChild(ownedEl);
        root.addEventListener('focus', onFocus);
        tmr = root.setTimeout(() => { tmr = 0; }, 5000);
        raf = root.requestAnimationFrame(() => { raf = 0; });
      }
      return { ok: true, status: 'mounted' };
    },
    syncConfig(cfg) { return this.sync(cfg); },
    getStatus() { return { status: dead ? 'destroyed' : 'mounted' }; },
    destroy() {
      if (dead) return;
      dead = true;
      if (tmr) { root.clearTimeout(tmr); tmr = 0; }
      if (raf) { root.cancelAnimationFrame(raf); raf = 0; }
      root.removeEventListener('focus', onFocus);
      ownedEl?.remove?.();
      ownedEl = null;
      root.document.documentElement.removeAttribute('data-ag-theme-id');
      root.document.documentElement.removeAttribute('data-ag-br-polarity');
    },
  };
  root.__agPrismThemePack = api;
})(typeof window !== 'undefined' ? window : globalThis);
`;
    const files = {
      'core.css': 'html[data-ag-theme-id="stress-fx"]{--stress-ok:1;}',
      'runtime.js': runtimeJs,
      'assets/tex.webp': Buffer.from('RIFF\x18\x00\x00\x00WEBPVP8 stress', 'binary'),
    };
    const hashes = {};
    for (const [rel, content] of Object.entries(files)) {
      const abs = path.join(packDir, ...rel.split('/'));
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      const buf = Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8');
      fs.writeFileSync(abs, buf);
      hashes[rel] = crypto.createHash('sha256').update(buf).digest('hex');
    }
    const manifest = {
      id: 'theme-stress-fx',
      kind: 'theme',
      parentModule: 'appearance',
      themeId: 'stress-fx',
      name: 'Stress FX',
      version: '1.0.0',
      compat: { minPrismVersion: '1.1.0-beta.5' },
      license: 'GPL-3.0-only',
      entry: { styles: { core: ['core.css'], home: [], workspace: [] }, engines: [], scripts: ['runtime.js'] },
      integrity: { algorithm: 'sha256', files: hashes },
    };
    manifest.integrity.sigAlg = 'ed25519';
    manifest.integrity.signature = crypto
      .sign(null, Buffer.from(buildDlcIntegritySignPayload(manifest), 'utf8'), privateKey)
      .toString('base64');
    fs.writeFileSync(path.join(packDir, 'dlc.manifest.json'), JSON.stringify(manifest), 'utf8');

    const darkExpr = ch30.buildThemePackChannel(
      { ...DEFAULT_CONFIG, themeId: 'stress-fx', themeOverride: 'dark' },
      { dlcDir, repoRoot: tmp, gitRepoDir: tmp, trustedEd25519Pubkeys: [pubB64], noCache: true },
    );
    const lightExpr = ch30.buildThemePackChannel(
      { ...DEFAULT_CONFIG, themeId: 'stress-fx', themeOverride: 'light' },
      { dlcDir, repoRoot: tmp, gitRepoDir: tmp, trustedEd25519Pubkeys: [pubB64], noCache: true },
    );

    const byId = new Map();
    const ownedNodes = new Set();
    const activeListeners = new Map();
    const activeTimers = new Map();
    const activeRafs = new Map();
    const liveBlobs = new Set();
    let timerId = 1;
    let rafId = 1;
    let blobSeq = 1;
    const pendingAssetReqs = [];

    const makeEl = (tag) => {
      const attrs = new Map();
      const cls = new Set();
      return {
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
        set className(v) {
          cls.clear();
          for (const c of String(v || '').split(/\s+/).filter(Boolean)) cls.add(c);
        },
        classList: {
          add: (...a) => a.forEach((c) => cls.add(c)),
          remove: (...a) => a.forEach((c) => cls.delete(c)),
          contains: (c) => cls.has(c),
        },
        style: { setProperty() {}, removeProperty() {} },
        setAttribute(k, v) {
          attrs.set(k, String(v));
          if (k === 'id') {
            this.id = String(v);
            byId.set(this.id, this);
          }
          if (k === 'data-ag-prism-theme-pack-owned' && String(v) === '1') ownedNodes.add(this);
        },
        getAttribute(k) {
          return attrs.get(k) ?? null;
        },
        hasAttribute(k) {
          return attrs.has(k);
        },
        removeAttribute(k) {
          attrs.delete(k);
          if (k === 'data-ag-prism-theme-pack-owned') ownedNodes.delete(this);
        },
        appendChild(c) {
          c.parentNode = this;
          this.children.push(c);
          if (c.id) byId.set(c.id, c);
          if (c.getAttribute?.('data-ag-prism-theme-pack-owned') === '1') ownedNodes.add(c);
          return c;
        },
        remove() {
          if (this.id && byId.get(this.id) === this) byId.delete(this.id);
          ownedNodes.delete(this);
          if (this.parentNode) {
            const idx = this.parentNode.children.indexOf(this);
            if (idx >= 0) this.parentNode.children.splice(idx, 1);
            this.parentNode = null;
          }
        },
      };
    };

    const html = makeEl('html');
    const head = makeEl('head');
    const body = makeEl('body');
    body.classList.add('theme-standalone');
    const doc = {
      documentElement: html,
      head,
      body,
      title: 'Antigravity',
      readyState: 'complete',
      createElement: (t) => makeEl(t),
      getElementById: (id) => byId.get(id) || null,
      querySelector: () => null,
      querySelectorAll(sel) {
        if (sel === '[data-ag-prism-theme-pack-owned="1"]') return [...ownedNodes];
        if (sel === '[id]') return [...byId.values()];
        return [];
      },
    };
    const win = {
      document: doc,
      location: { href: 'vscode-file://vscode-app/index.html', protocol: 'vscode-file:', pathname: '/index.html' },
      addEventListener(type, fn) {
        if (!activeListeners.has(type)) activeListeners.set(type, new Set());
        activeListeners.get(type).add(fn);
      },
      removeEventListener(type, fn) {
        const s = activeListeners.get(type);
        if (s) {
          s.delete(fn);
          if (!s.size) activeListeners.delete(type);
        }
      },
      setTimeout(fn, ms) {
        const id = timerId++;
        activeTimers.set(id, { fn, ms });
        return id;
      },
      clearTimeout(id) {
        activeTimers.delete(id);
      },
      requestAnimationFrame(fn) {
        const id = rafId++;
        activeRafs.set(id, fn);
        return id;
      },
      cancelAnimationFrame(id) {
        activeRafs.delete(id);
      },
      URL: {
        createObjectURL() {
          const u = `blob:stress-${blobSeq++}`;
          liveBlobs.add(u);
          return u;
        },
        revokeObjectURL(u) {
          liveBlobs.delete(u);
        },
      },
      Blob: class {
        constructor(parts, opts) {
          this.parts = parts;
          this.type = opts?.type || '';
        }
      },
      atob: (b64) => Buffer.from(b64, 'base64').toString('binary'),
      TextEncoder,
      __agPrismThemeAssetCall(raw) {
        pendingAssetReqs.push(JSON.parse(raw));
      },
      __agPrismSetting() {},
    };
    win.window = win;
    win.globalThis = win;
    win.self = win;
    win.top = win;
    const ctx = vm.createContext({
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
    });
    ctx.window = win;
    ctx.globalThis = win;

    for (let i = 0; i < CYCLES; i += 1) {
      const m1 = vm.runInContext(darkExpr, ctx);
      assert.equal(m1.ok, true, `cycle ${i}: mount dark`);
      assert.equal(html.getAttribute('data-ag-theme-id'), 'stress-fx');
      assert.equal(html.getAttribute('data-ag-br-polarity'), 'dark');

      const m2 = vm.runInContext(lightExpr, ctx);
      assert.equal(m2.ok, true, `cycle ${i}: switch to light`);
      assert.equal(html.getAttribute('data-ag-br-polarity'), 'light');

      // Kick off an asset load; on even cycles resolve before teardown, on odd cycles resolve AFTER teardown (stale async safety)
      const assetPromise = win.__agPrismThemeAssetBridge.loadAssetObjectUrl('assets/tex.webp', 'stress-fx').catch(() => null);
      const req = pendingAssetReqs.pop();
      assert.ok(req, `cycle ${i}: asset request queued`);
      if (i % 2 === 0) {
        win.__agPrismThemeAssetResolve(req.reqId, {
          ok: true,
          mimeType: 'image/webp',
          base64: Buffer.from('RIFF\x18\x00\x00\x00WEBPVP8 ok', 'binary').toString('base64'),
        });
        const resolvedUrl = await assetPromise;
        assert.ok(String(resolvedUrl).startsWith('blob:stress-'));
      }

      // Teardown (alternate Ch30 remove & full REMOVE_EXPRESSION) + idempotent double teardown
      const tearExpr = i % 10 === 9 ? REMOVE_EXPRESSION : ch30.THEME_PACK_REMOVE_EXPRESSION;
      vm.runInContext(tearExpr, ctx);
      vm.runInContext(ch30.THEME_PACK_REMOVE_EXPRESSION, ctx);

      // Odd cycles: resolve stale in-flight asset request AFTER teardown
      if (i % 2 === 1) {
        if (typeof win.__agPrismThemeAssetResolve === 'function') {
          win.__agPrismThemeAssetResolve(req.reqId, {
            ok: true,
            mimeType: 'image/webp',
            base64: Buffer.from('RIFF\x18\x00\x00\x00WEBPVP8 late', 'binary').toString('base64'),
          });
        }
        await assetPromise;
      }

      assert.equal(byId.size, 0, `cycle ${i}: 0 leaked style/id nodes`);
      assert.equal(ownedNodes.size, 0, `cycle ${i}: 0 leaked owned DOM nodes`);
      assert.equal(activeListeners.size, 0, `cycle ${i}: 0 leaked window listeners`);
      assert.equal(activeTimers.size, 0, `cycle ${i}: 0 leaked timers`);
      assert.equal(activeRafs.size, 0, `cycle ${i}: 0 leaked rAF handles`);
      assert.equal(liveBlobs.size, 0, `cycle ${i}: 0 unrevoked blob URLs`);
      assert.equal(html.getAttribute('data-ag-theme-id'), null);
      assert.equal(html.getAttribute('data-ag-br-polarity'), null);
      assert.equal(win.__agPrismThemePack, undefined);
      assert.equal(win.__agPrismThemeAssetBridge, undefined);
    }

    // Final recovery check after 100 cycles
    const recoverRes = vm.runInContext(darkExpr, ctx);
    assert.equal(recoverRes.ok, true);
    assert.equal(html.getAttribute('data-ag-theme-id'), 'stress-fx');
    vm.runInContext(ch30.THEME_PACK_REMOVE_EXPRESSION, ctx);
    assert.equal(byId.size, 0);
    assert.equal(ownedNodes.size, 0);
    assert.equal(liveBlobs.size, 0);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
