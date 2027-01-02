// External Theme Standard VT Events, Borealis Hardcoding Cleanup & 2.43 Host Compat Retirement Suite
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import {
  normalizeExternalThemeId,
  resolveSharedThemeConfigName,
  readSharedThemeConfig,
  writeSharedThemePreset,
  readSharedBorealisConfig,
  startPrismMasterSignal,
} from '../src/daemon/theme-interop.mjs';
import { ChannelServiceManager } from '../src/daemon/channel-services.mjs';
import {
  V243_CONTRACT_SPECS,
  parseHtmlToReadonlyDoc,
  evaluateV243ContractsInDoc,
  buildLiveV243ContractsExpression,
  runSnapshotProbe,
  formatCompatReport,
} from '../scripts/probe-host-compat.mjs';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(import.meta.dirname, '..');
const { createThemeToggleController } = require(path.join(ROOT, 'src', 'runtime', 'theme-toggle.js'));
const partitionsMod = require(path.join(ROOT, 'vendor', 'project-partitions', 'partitions-client.js'));
const pePanelMod = require(path.join(ROOT, 'vendor', 'prompt-enhancer', 'prompt-enhancer-panel.js'));
require(path.join(ROOT, 'vendor', 'prompt-suggester', 'suggester-client.js'));
const createSuggesterRuntime = globalThis.__agPrismSuggesterFactory;
const orchPanelMod = require(path.join(ROOT, 'src', 'runtime', 'orch-crystal-panel.js'));
const sidebarMotionMod = require(path.join(ROOT, 'src', 'runtime', 'sidebar-motion.js'));
const codexUiMod = require(path.join(ROOT, 'src', 'runtime', 'mascot-codex-ui.js'));
const titlebarOverlayMod = require(path.join(ROOT, 'src', 'runtime', 'titlebar-overlay.js'));
const hostSelectorsMod = require(path.join(ROOT, 'src', 'compat', 'host-selectors.cjs'));

function makeThemeToggleHarness(initialHtmlAttrs = {}) {
  const stMap = new Map();
  const hAttrs = new Map(Object.entries(initialHtmlAttrs));
  const hProps = new Map();
  const clsSet = new Set();
  const sidebarAttrs = new Map();
  const toolbarAttrs = new Map();
  let animCalls = 0;
  let resolveVt = null;
  const dispatched = [];

  const mkAttrTarget = (map) => ({
    setAttribute: (k, v) => map.set(k, String(v)),
    getAttribute: (k) => (map.has(k) ? map.get(k) : null),
    removeAttribute: (k) => map.delete(k),
  });
  const sidebarEl = mkAttrTarget(sidebarAttrs);
  const toolbarEl = mkAttrTarget(toolbarAttrs);
  const head = {
    appendChild(el) {
      el.parentNode = head;
      if (el.id) stMap.set(el.id, el);
      return el;
    },
  };
  const h = {
    classList: {
      contains: (c) => clsSet.has(c),
      add: (...a) => a.forEach((c) => clsSet.add(c)),
      remove: (...a) => a.forEach((c) => clsSet.delete(c)),
    },
    setAttribute: (k, v) => hAttrs.set(k, String(v)),
    getAttribute: (k) => (hAttrs.has(k) ? hAttrs.get(k) : null),
    removeAttribute: (k) => hAttrs.delete(k),
    style: {
      setProperty: (k, v) => hProps.set(k, String(v)),
      getPropertyValue: (k) => hProps.get(k) || '',
      removeProperty: (k) => hProps.delete(k),
    },
    animate: () => {
      animCalls += 1;
      return {};
    },
  };
  const doc = {
    documentElement: h,
    head,
    body: {
      classList: { contains: () => false, add() {}, remove() {} },
      style: { setProperty() {}, getPropertyValue: () => '', removeProperty() {} },
    },
    createElement: () => ({
      id: '',
      textContent: '',
      disabled: false,
      parentNode: null,
      remove() {
        this.parentNode = null;
        stMap.delete(this.id);
      },
    }),
    getElementById: (id) => stMap.get(id) || null,
    querySelector: (sel) => {
      if (sel.includes('sidebar-split')) return sidebarEl;
      if (sel.includes('pane-titlebar-toolbar')) return toolbarEl;
      return null;
    },
    startViewTransition: (cb) => {
      cb();
      return {
        ready: Promise.resolve(),
        finished: new Promise((r) => {
          resolveVt = r;
        }),
      };
    },
    dispatchEvent: (ev) => dispatched.push(['doc', ev.type, ev.detail]),
  };
  const win = {
    innerWidth: 1280,
    innerHeight: 800,
    CustomEvent: class {
      constructor(type, init) {
        this.type = type;
        this.detail = init?.detail;
      }
    },
    dispatchEvent: (ev) => dispatched.push(['win', ev.type, ev.detail]),
  };
  const cfg = { themeOverride: 'dark', language: 'en', performanceMode: 'quality' };
  const ctl = createThemeToggleController({
    W: win,
    D: doc,
    gC: () => cfg,
    sO: (v) => {
      cfg.themeOverride = v;
    },
    gL: () => 'en',
    isD: () => false,
    mR: () => false,
    aR: () => {},
    eO: (v) => {
      cfg.themeOverride = v;
    },
    oT: () => {},
    gM: (fn) => fn(),
    sA: (e, k, v) => e.setAttribute(k, v),
  });
  return {
    ctl,
    win,
    doc,
    hAttrs,
    hProps,
    sidebarAttrs,
    toolbarAttrs,
    stMap,
    dispatched,
    getAnimCalls: () => animCalls,
    finishVt: () => resolveVt?.(),
  };
}

test('1. theme-toggle emits standard ag-theme:vt-* + legacy ag-br:vt-* pairs and dual freeze attrs for Borealis and synthetic external themes', async () => {
  // 1a) Synthetic non-Borealis external theme ("aurora-ext")
  const syn = makeThemeToggleHarness({ 'data-ag-theme-id': 'aurora-ext' });
  try {
    syn.win.__agPrismToggleTheme('light');
    assert.equal(syn.hAttrs.get('data-ag-theme-vt-freeze'), '1');
    assert.equal(syn.hAttrs.get('data-ag-br-vt-freeze'), '1');
    assert.equal(syn.sidebarAttrs.get('data-ag-theme-vt-freeze'), '1');
    assert.equal(syn.sidebarAttrs.get('data-ag-br-vt-freeze'), '1');
    assert.equal(syn.toolbarAttrs.get('data-ag-theme-vt-freeze'), '1');
    assert.equal(syn.toolbarAttrs.get('data-ag-br-vt-freeze'), '1');
    assert.ok(syn.hProps.has('--vt-x') && syn.hProps.has('--vt-y') && syn.hProps.has('--vt-r'));

    const pauseStd = syn.dispatched.find((x) => x[0] === 'doc' && x[1] === 'ag-theme:vt-pause');
    const pauseLeg = syn.dispatched.find((x) => x[0] === 'doc' && x[1] === 'ag-br:vt-pause');
    assert.ok(pauseStd && pauseLeg, 'must emit both standard and legacy pause events on document');
    assert.equal(pauseStd[2]?.themeId, 'aurora-ext');
    assert.equal(pauseStd[2]?.cycleId, pauseLeg[2]?.cycleId);
    assert.ok(syn.dispatched.some((x) => x[0] === 'win' && x[1] === 'ag-theme:vt-pause'));
    assert.ok(syn.dispatched.some((x) => x[0] === 'win' && x[1] === 'ag-br:vt-pause'));

    await Promise.resolve();
    assert.equal(syn.getAnimCalls(), 1, 'non-custom-VT external theme keeps circular clip-path fallback');

    syn.finishVt();
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(syn.hAttrs.has('data-ag-theme-vt-freeze'), false);
    assert.equal(syn.hAttrs.has('data-ag-br-vt-freeze'), false);
    assert.equal(syn.sidebarAttrs.has('data-ag-theme-vt-freeze'), false);
    assert.equal(syn.toolbarAttrs.has('data-ag-br-vt-freeze'), false);
    const resStd = syn.dispatched.find((x) => x[0] === 'doc' && x[1] === 'ag-theme:vt-resume');
    const resLeg = syn.dispatched.find((x) => x[0] === 'doc' && x[1] === 'ag-br:vt-resume');
    assert.ok(resStd && resLeg, 'must emit both standard and legacy resume events on finish');
    assert.equal(resStd[2]?.cycleId, pauseStd[2]?.cycleId);
    assert.equal(resLeg[2]?.cycleId, pauseStd[2]?.cycleId);

    // 1b) External theme opting into custom CSS VT skips h.animate
    syn.hAttrs.set('data-ag-theme-vt-css', '1');
    const beforeAnim = syn.getAnimCalls();
    syn.win.__agPrismToggleTheme('dark');
    await Promise.resolve();
    assert.equal(syn.getAnimCalls(), beforeAnim, 'data-ag-theme-vt-css="1" must skip h.animate');
    // Dispose while mid-VT clears both attrs and emits both resume events
    syn.dispatched.length = 0;
    syn.ctl.dispose();
    assert.equal(syn.hAttrs.has('data-ag-theme-vt-freeze'), false);
    assert.equal(syn.hAttrs.has('data-ag-br-vt-freeze'), false);
    assert.ok(syn.dispatched.some((x) => x[1] === 'ag-theme:vt-resume'));
    assert.ok(syn.dispatched.some((x) => x[1] === 'ag-br:vt-resume'));
  } finally {
    syn.ctl.dispose();
  }

  // 1c) Borealis keeps animCalls=0 and respects outer standard data-ag-theme-vt-freeze ownership
  const br = makeThemeToggleHarness({ 'data-ag-theme-id': 'borealis', 'data-ag-theme-vt-freeze': '1' });
  try {
    br.win.__agPrismToggleTheme('light');
    await Promise.resolve();
    assert.equal(br.getAnimCalls(), 0, 'Borealis must never layer h.animate');
    br.finishVt();
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(br.hAttrs.get('data-ag-theme-vt-freeze'), '1', 'must not clear externally owned data-ag-theme-vt-freeze');
    assert.equal(br.dispatched.some((x) => x[1] === 'ag-theme:vt-resume' || x[1] === 'ag-br:vt-resume'), false);
  } finally {
    br.ctl.dispose();
  }
});

test('2. Dual-event VT resume deduplication & zero listener leak in partitions-client, prompt-enhancer-panel, and suggester-client', async () => {
  // 2a) partitions-client.js
  {
    const docListeners = new Map();
    const htmlAttrs = new Map();
    const rafQueue = [];
    const docEl = {
      classList: { contains: () => false },
      getAttribute: (k) => (htmlAttrs.has(k) ? htmlAttrs.get(k) : null),
      setAttribute: (k, v) => htmlAttrs.set(k, String(v)),
      removeAttribute: (k) => htmlAttrs.delete(k),
    };
    const doc = {
      hidden: false,
      documentElement: docEl,
      head: { appendChild() {} },
      body: { appendChild() {} },
      createElement: () => ({ style: {}, setAttribute() {}, removeAttribute() {}, appendChild() {}, remove() {}, classList: { add() {}, remove() {} } }),
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener(ev, fn) {
        if (!docListeners.has(ev)) docListeners.set(ev, new Set());
        docListeners.get(ev).add(fn);
      },
      removeEventListener(ev, fn) {
        docListeners.get(ev)?.delete(fn);
      },
      dispatchEvent(ev) {
        for (const fn of [...(docListeners.get(ev.type) || [])]) fn(ev);
      },
    };
    let guarded = false;
    const win = {
      document: doc,
      requestAnimationFrame: (fn) => {
        rafQueue.push(fn);
        return rafQueue.length;
      },
      cancelAnimationFrame() {},
      addEventListener() {},
      removeEventListener() {},
      __agPrismDomBus: {
        isTransitionGuarded: () => guarded,
        subscribe: () => () => {},
      },
    };
    const ctrl = partitionsMod.createProjectPartitionsController({ win, doc, enabled: true });
    try {
      // Standard freeze attr alone defers render and registers BOTH resume listeners
      htmlAttrs.set('data-ag-theme-vt-freeze', '1');
      rafQueue.length = 0;
      ctrl.sync({ projectPartitions: 'on' });
      // sync() calls immediate render; trigger non-immediate schedRender via popstate
      const popHandlers = [];
      win.addEventListener = (ev, fn) => { if (ev === 'popstate') popHandlers.push(fn); };
      const ctrl2 = partitionsMod.createProjectPartitionsController({ win, doc, enabled: true });
      try {
        rafQueue.length = 0;
        popHandlers[0]();
        assert.equal(docListeners.get('ag-theme:vt-resume')?.size, 1);
        assert.equal(docListeners.get('ag-br:vt-resume')?.size, 1);

        // Same-cycle dual dispatch (even while domBus remains guarded -> re-entry test!) must fire ONCE
        guarded = true;
        htmlAttrs.delete('data-ag-theme-vt-freeze');
        let addCountBefore = 0;
        const origAdd = doc.addEventListener.bind(doc);
        doc.addEventListener = (ev, fn) => {
          if (ev === 'ag-theme:vt-resume') addCountBefore += 1;
          return origAdd(ev, fn);
        };
        doc.dispatchEvent({ type: 'ag-theme:vt-resume', detail: { cycleId: 11 } });
        doc.dispatchEvent({ type: 'ag-br:vt-resume', detail: { cycleId: 11 } });
        assert.equal(docListeners.get('ag-theme:vt-resume')?.size || 0, 0);
        assert.equal(docListeners.get('ag-br:vt-resume')?.size || 0, 0);
        assert.equal(addCountBefore, 0, 'guarded re-entry without vt-freeze must not re-bind vt listeners');
        doc.addEventListener = origAdd;

        // Flush pending guarded timer via immediate sync(), then test normal dual dispatch -> schedules exactly 1 rAF
        guarded = false;
        ctrl2.sync({ projectPartitions: 'on' });
        htmlAttrs.set('data-ag-theme-vt-freeze', '1');
        popHandlers[0]();
        assert.equal(docListeners.get('ag-theme:vt-resume')?.size, 1);
        assert.equal(docListeners.get('ag-br:vt-resume')?.size, 1);
        htmlAttrs.delete('data-ag-theme-vt-freeze');
        rafQueue.length = 0;
        doc.dispatchEvent({ type: 'ag-theme:vt-resume', detail: { cycleId: 12 } });
        doc.dispatchEvent({ type: 'ag-br:vt-resume', detail: { cycleId: 12 } });
        assert.equal(rafQueue.length, 1, 'partitions-client must wake exactly once for dual resume pair');
        assert.equal(docListeners.get('ag-theme:vt-resume')?.size || 0, 0);
        assert.equal(docListeners.get('ag-br:vt-resume')?.size || 0, 0);

        // Drain rAF, then verify legacy-only ag-br:vt-resume still wakes once and cleans up standard listener
        rafQueue.shift()();
        htmlAttrs.set('data-ag-br-vt-freeze', '1');
        popHandlers[0]();
        htmlAttrs.delete('data-ag-br-vt-freeze');
        rafQueue.length = 0;
        doc.dispatchEvent({ type: 'ag-br:vt-resume', detail: { cycleId: 13 } });
        assert.equal(rafQueue.length, 1, 'partitions-client must still wake on legacy-only ag-br:vt-resume');
        assert.equal(docListeners.get('ag-theme:vt-resume')?.size || 0, 0);
        assert.equal(docListeners.get('ag-br:vt-resume')?.size || 0, 0);

        // Drain rAF, then destroy while waiting cleans up both listeners
        rafQueue.shift()();
        htmlAttrs.set('data-ag-theme-vt-freeze', '1');
        popHandlers[0]();
        assert.equal(docListeners.get('ag-theme:vt-resume')?.size, 1);
        assert.equal(docListeners.get('ag-br:vt-resume')?.size, 1);
      } finally {
        ctrl2.destroy();
      }
      assert.equal(docListeners.get('ag-theme:vt-resume')?.size || 0, 0);
      assert.equal(docListeners.get('ag-br:vt-resume')?.size || 0, 0);
    } finally {
      ctrl.destroy();
    }
  }

  // 2b) prompt-enhancer-panel.js
  {
    const docListeners = new Map();
    const htmlAttrs = new Map();
    const rafQueue = [];
    const mkNode = (tag) => {
      const a = new Map();
      const ch = [];
      const n = {
        nodeType: 1,
        tagName: tag.toUpperCase(),
        hidden: false,
        style: {},
        children: ch,
        classList: { contains: () => false },
        setAttribute: (k, v) => a.set(k, String(v)),
        getAttribute: (k) => (a.has(k) ? a.get(k) : null),
        removeAttribute: (k) => a.delete(k),
        appendChild: (c) => { ch.push(c); c.parentNode = n; c.parentElement = n; return c; },
        insertBefore: (c) => { ch.unshift(c); c.parentNode = n; c.parentElement = n; return c; },
        removeChild: (c) => { const i = ch.indexOf(c); if (i >= 0) ch.splice(i, 1); },
        remove() {},
        querySelector: () => null,
        querySelectorAll: () => [],
        getBoundingClientRect: () => ({ left: 100, right: 600, top: 200, bottom: 260, width: 500, height: 60 }),
      };
      return n;
    };
    const docEl = {
      clientWidth: 1280,
      classList: { contains: () => false },
      getAttribute: (k) => (htmlAttrs.has(k) ? htmlAttrs.get(k) : null),
    };
    const doc = {
      documentElement: docEl,
      body: mkNode('body'),
      createElement: (t) => mkNode(t),
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener(ev, fn) {
        if (!docListeners.has(ev)) docListeners.set(ev, new Set());
        docListeners.get(ev).add(fn);
      },
      removeEventListener(ev, fn) {
        docListeners.get(ev)?.delete(fn);
      },
      dispatchEvent(ev) {
        for (const fn of [...(docListeners.get(ev.type) || [])]) fn(ev);
      },
    };
    const win = {
      innerWidth: 1280,
      requestAnimationFrame: (fn) => {
        rafQueue.push(fn);
        return rafQueue.length;
      },
      cancelAnimationFrame() {},
    };
    const suite = pePanelMod.createSuite({ doc, win, onAction() {} });
    const anchor = mkNode('div');
    try {
      htmlAttrs.set('data-ag-theme-vt-freeze', '1');
      suite.mount(anchor);
      assert.equal(rafQueue.length, 1);
      // Run rAF while frozen -> attaches BOTH resume listeners
      rafQueue.shift()();
      assert.equal(docListeners.get('ag-theme:vt-resume')?.size, 1);
      assert.equal(docListeners.get('ag-br:vt-resume')?.size, 1);

      // Dual dispatch with same cycleId schedules position EXACTLY ONCE
      htmlAttrs.delete('data-ag-theme-vt-freeze');
      rafQueue.length = 0;
      doc.dispatchEvent({ type: 'ag-theme:vt-resume', detail: { cycleId: 21 } });
      doc.dispatchEvent({ type: 'ag-br:vt-resume', detail: { cycleId: 21 } });
      assert.equal(rafQueue.length, 1, 'prompt-enhancer-panel must deduplicate dual resume to 1 schedulePosition');
      assert.equal(docListeners.get('ag-theme:vt-resume')?.size || 0, 0);
      assert.equal(docListeners.get('ag-br:vt-resume')?.size || 0, 0);

      // Legacy-only ag-br:vt-resume wakes once & cleans up standard listener
      htmlAttrs.set('data-ag-br-vt-freeze', '1');
      rafQueue.shift()();
      assert.equal(docListeners.get('ag-theme:vt-resume')?.size, 1);
      assert.equal(docListeners.get('ag-br:vt-resume')?.size, 1);
      htmlAttrs.delete('data-ag-br-vt-freeze');
      rafQueue.length = 0;
      doc.dispatchEvent({ type: 'ag-br:vt-resume', detail: { cycleId: 22 } });
      assert.equal(rafQueue.length, 1);
      assert.equal(docListeners.get('ag-theme:vt-resume')?.size || 0, 0);
      assert.equal(docListeners.get('ag-br:vt-resume')?.size || 0, 0);

      // Unmount while waiting clears both listeners
      htmlAttrs.set('data-ag-theme-vt-freeze', '1');
      rafQueue.shift()();
      assert.equal(docListeners.get('ag-theme:vt-resume')?.size, 1);
      assert.equal(docListeners.get('ag-br:vt-resume')?.size, 1);
    } finally {
      suite.unmount();
    }
    assert.equal(docListeners.get('ag-theme:vt-resume')?.size || 0, 0);
    assert.equal(docListeners.get('ag-br:vt-resume')?.size || 0, 0);
  }

  // 2c) suggester-client.js
  {
    const docListeners = new Map();
    const htmlAttrs = new Map();
    const rafQueue = [];
    let domBusCb = null;
    const docEl = {
      classList: { contains: () => false },
      getAttribute: (k) => (htmlAttrs.has(k) ? htmlAttrs.get(k) : null),
      setAttribute: (k, v) => htmlAttrs.set(k, String(v)),
      removeAttribute: (k) => htmlAttrs.delete(k),
      appendChild() {},
    };
    const doc = {
      hidden: false,
      documentElement: docEl,
      head: { appendChild() {} },
      body: { appendChild() {} },
      createElement: () => ({ id: '', textContent: '', setAttribute() {}, remove() {} }),
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener(ev, fn) {
        if (!docListeners.has(ev)) docListeners.set(ev, new Set());
        docListeners.get(ev).add(fn);
      },
      removeEventListener(ev, fn) {
        docListeners.get(ev)?.delete(fn);
      },
      dispatchEvent(ev) {
        for (const fn of [...(docListeners.get(ev.type) || [])]) fn(ev);
      },
    };
    let fakeNow = 10000;
    const win = {
      document: doc,
      Date: { now: () => fakeNow },
      requestAnimationFrame: (fn) => {
        rafQueue.push(fn);
        return rafQueue.length;
      },
      cancelAnimationFrame() {},
      __agPrismDomBus: {
        isTransitionGuarded: () => false,
        subscribe: (_id, cb) => {
          domBusCb = cb;
          return () => { domBusCb = null; };
        },
      },
    };
    const rt = createSuggesterRuntime({ window: win, document: doc, now: () => fakeNow });
    try {
      rt.applyConfig({ enabled: true, ttlMinutes: 15 });
      assert.equal(typeof domBusCb, 'function');

      // Standard freeze attr triggers VT wait on BOTH resume events
      htmlAttrs.set('data-ag-theme-vt-freeze', '1');
      domBusCb([{ type: 'attributes', target: docEl, attributeName: 'data-ag-cs-lang' }]);
      assert.equal(docListeners.get('ag-theme:vt-resume')?.size, 1);
      assert.equal(docListeners.get('ag-br:vt-resume')?.size, 1);

      // Dual dispatch with same cycleId schedules mount EXACTLY ONCE
      htmlAttrs.delete('data-ag-theme-vt-freeze');
      rafQueue.length = 0;
      doc.dispatchEvent({ type: 'ag-theme:vt-resume', detail: { cycleId: 31 } });
      doc.dispatchEvent({ type: 'ag-br:vt-resume', detail: { cycleId: 31 } });
      assert.equal(rafQueue.length, 1, 'suggester-client must deduplicate dual resume to 1 schedMount');
      assert.equal(docListeners.get('ag-theme:vt-resume')?.size || 0, 0);
      assert.equal(docListeners.get('ag-br:vt-resume')?.size || 0, 0);

      // Drain mount rAF, then verify legacy-only ag-br:vt-resume without cycleId after 100ms
      rafQueue.shift()();
      fakeNow += 100;
      htmlAttrs.set('data-ag-br-vt-freeze', '1');
      domBusCb([{ type: 'attributes', target: docEl, attributeName: 'data-ag-cs-lang' }]);
      htmlAttrs.delete('data-ag-br-vt-freeze');
      rafQueue.length = 0;
      doc.dispatchEvent({ type: 'ag-br:vt-resume' });
      assert.equal(rafQueue.length, 1);
      assert.equal(docListeners.get('ag-theme:vt-resume')?.size || 0, 0);
      assert.equal(docListeners.get('ag-br:vt-resume')?.size || 0, 0);

      // Destroy while waiting cleans up both listeners
      rafQueue.shift()();
      fakeNow += 100;
      htmlAttrs.set('data-ag-theme-vt-freeze', '1');
      domBusCb([{ type: 'attributes', target: docEl, attributeName: 'data-ag-cs-lang' }]);
      assert.equal(docListeners.get('ag-theme:vt-resume')?.size, 1);
      assert.equal(docListeners.get('ag-br:vt-resume')?.size, 1);
    } finally {
      rt.destroy();
    }
    assert.equal(docListeners.get('ag-theme:vt-resume')?.size || 0, 0);
    assert.equal(docListeners.get('ag-br:vt-resume')?.size || 0, 0);
  }
});

test('3. Generic external theme support (no Borealis hardcoding) in orch-crystal-panel, sidebar-motion, and mascot-codex-ui', async () => {
  // 3a) orch-crystal-panel.js suppresses crystal bar on synthetic non-Borealis external theme and honors opt-in cap
  {
    const prevDoc = globalThis.document;
    const htmlAttrs = new Map();
    const makeEl = (tag) => {
      const a = new Map();
      const ch = [];
      const el = {
        nodeType: 1,
        tagName: tag.toUpperCase(),
        isConnected: true,
        parentElement: null,
        children: ch,
        className: '',
        textContent: '',
        classList: { contains: () => false, add() {}, remove() {} },
        style: { setProperty() {}, getPropertyValue: () => '', removeProperty() {} },
        getAttribute: (k) => (a.has(k) ? a.get(k) : null),
        setAttribute: (k, v) => a.set(k, String(v)),
        hasAttribute: (k) => a.has(k),
        removeAttribute: (k) => a.delete(k),
        appendChild: (c) => { c.parentElement = el; ch.push(c); return c; },
        remove() {
          el.isConnected = false;
          if (el.parentElement) {
            const idx = el.parentElement.children.indexOf(el);
            if (idx >= 0) el.parentElement.children.splice(idx, 1);
          }
        },
        querySelectorAll(sel) {
          const out = [];
          const walk = (n) => {
            for (const c of n.children || []) {
              if (
                (sel.includes('orchestrator-effort-bar') && c.getAttribute('data-testid') === 'orchestrator-effort-bar') ||
                (sel.includes('model-selector-orchestrator') && c.getAttribute('data-testid') === 'model-selector-orchestrator') ||
                (sel.includes('data-ces-model-selected') && c.getAttribute('data-ces-model-selected') === 'true')
              ) {
                out.push(c);
              }
              walk(c);
            }
          };
          walk(el);
          return out;
        },
        querySelector(sel) {
          return el.querySelectorAll(sel)[0] || null;
        },
      };
      return el;
    };
    const panel = makeEl('div');
    panel.setAttribute('data-testid', 'model-selector-panel');
    const orchRow = makeEl('button');
    orchRow.setAttribute('data-testid', 'model-selector-orchestrator');
    orchRow.setAttribute('data-ces-model-selected', 'true');
    orchRow.textContent = 'Orchestrator';
    panel.appendChild(orchRow);
    const fakeDoc = {
      hidden: false,
      documentElement: {
        getAttribute: (k) => (htmlAttrs.has(k) ? htmlAttrs.get(k) : null),
        hasAttribute: (k) => htmlAttrs.has(k),
      },
      createElement: (t) => makeEl(t),
      querySelector: (s) => (s.includes('model-selector-panel') ? panel : null),
      querySelectorAll: (s) => (s.includes('model-selector-panel') ? [panel] : []),
    };
    globalThis.document = fakeDoc;
    let cfgThemeId = 'classic';
    const ctl = orchPanelMod.createOrchCrystalPanelController({
      crystalPrismCore: null,
      getCrystalPrismCore: () => null,
      isDestroyed: () => false,
      isZh: () => false,
      isDarkTheme: () => true,
      motionReduced: () => true,
      getMinFrameGapMs: () => 16,
      canMountRealCanvas: () => false,
      getLastPointerPos: () => null,
      setAttrIfChanged: (el, k, v) => el.setAttribute(k, v),
      getCfg: () => ({ effortSliderModule: 'on', themeId: cfgThemeId }),
      readButtonLabelWithoutGlyph: (e) => e.textContent || '',
      stripTranslatedEffortSuffix: (s) => s,
      syncModelMenuAttrs: () => {},
      clearPanelRowGlyphs: () => {},
    });
    try {
      // Synthetic external theme via DOM data-ag-theme-id="aurora-ext" -> must suppress
      htmlAttrs.set('data-ag-theme-id', 'aurora-ext');
      ctl.syncModelSelectorPanel({ isOrchestrator: true });
      assert.equal(panel.querySelector('[data-testid="orchestrator-effort-bar"]'), null, 'aurora-ext must suppress orchestrator-effort-bar');

      // Synthetic external theme via cfg.themeId alone -> must suppress
      htmlAttrs.clear();
      cfgThemeId = 'solstice';
      ctl.syncModelSelectorPanel({ isOrchestrator: true });
      assert.equal(panel.querySelector('[data-testid="orchestrator-effort-bar"]'), null, 'cfg.themeId=solstice must suppress orchestrator-effort-bar');

      // External theme with explicit opt-in capability -> mounts bar
      htmlAttrs.set('data-ag-theme-id', 'aurora-ext');
      htmlAttrs.set('data-ag-theme-cap-effort-slider', 'on');
      ctl.syncModelSelectorPanel({ isOrchestrator: true });
      assert.ok(panel.querySelector('[data-testid="orchestrator-effort-bar"]'), 'opt-in external theme must allow orchestrator-effort-bar');

      // Switching back to classic -> mounts bar cleanly
      htmlAttrs.clear();
      cfgThemeId = 'classic';
      ctl.syncModelSelectorPanel({ isOrchestrator: true });
      assert.ok(panel.querySelector('[data-testid="orchestrator-effort-bar"]'));
    } finally {
      ctl.teardownCrystalMount();
      globalThis.document = prevDoc;
    }
  }

  // 3b) sidebar-motion.js blocks WAAPI motion on synthetic external theme and honors opt-in cap
  {
    const runMotionProbe = async (htmlAttrsObj, cfgExtra = {}) => {
      let closed = false;
      const effects = [];
      const windowListeners = new Map();
      const mkNode = (x, w, ch = 0) => ({
        isConnected: true,
        getBoundingClientRect: () => ({ left: x + (closed ? ch : 0), width: w, top: 0 }),
        animate: () => {
          const a = { finished: Promise.resolve(), cancel() {} };
          effects.push(a);
          return a;
        },
      });
      const inner = mkNode(0, 256, -256);
      const sash = mkNode(256, 1, -256);
      const chat = mkNode(370, 768, -128);
      const composer = mkNode(370, 768, -128);
      const title = mkNode(265, 310, -89);
      const toolbar = mkNode(1152, 100);
      const header = { firstElementChild: { firstElementChild: title }, lastElementChild: toolbar };
      const conv = {
        firstElementChild: null,
        lastElementChild: { firstElementChild: composer, contains: () => true },
        querySelector: (s) => (s.includes('autoscroll') ? { firstElementChild: chat } : {}),
      };
      const main = {
        querySelectorAll: () => [conv],
        querySelector: (s) => (s.includes('pane-titlebar') ? { parentElement: header } : s.includes('aux-pane') ? { lastElementChild: { style: { width: '0px' } } } : null),
      };
      const split = {
        children: [{ firstElementChild: inner }, sash, main],
        isConnected: true,
        getBoundingClientRect: () => ({ width: 1252 }),
        setAttribute() {},
        removeAttribute() {},
      };
      const button = { closest: (s) => (s.includes('sidebar-split') ? split : button) };
      const attrsMap = new Map(Object.entries(htmlAttrsObj || {}));
      const doc = {
        hidden: false,
        documentElement: { getAttribute: (k) => (attrsMap.has(k) ? attrsMap.get(k) : null) },
        head: { appendChild() {} },
        createElement: () => ({ textContent: '', remove() {} }),
      };
      const win = {
        matchMedia: () => ({ matches: false }),
        addEventListener: (k, fn) => windowListeners.set(k, fn),
        removeEventListener: (k) => windowListeners.delete(k),
      };
      const ctrl = sidebarMotionMod.create(doc, win, () => ({ motionLevel: 'ultra', ...cfgExtra }));
      try {
        windowListeners.get('click')({ target: button, button: 0 });
        closed = true;
        for (let i = 0; i < 6; i++) await Promise.resolve();
        return effects.length;
      } finally {
        ctrl.destroy();
      }
    };

    assert.equal(await runMotionProbe({ 'data-ag-theme-id': 'aurora-ext' }), 0, 'aurora-ext must suppress sidebar-motion');
    assert.equal(await runMotionProbe({ 'data-ag-theme-id': 'borealis' }), 0, 'borealis must suppress sidebar-motion');
    assert.equal(await runMotionProbe({}, { themeId: 'solstice' }), 0, 'cfg.themeId=solstice must suppress sidebar-motion');
    assert.equal(await runMotionProbe({ 'data-ag-prism-theme-pack': '1' }), 0, 'data-ag-prism-theme-pack must suppress sidebar-motion');
    assert.ok((await runMotionProbe({ 'data-ag-theme-id': 'aurora-ext', 'data-ag-theme-cap-sidebar-motion': 'on' })) > 0, 'opt-in cap must allow sidebar-motion');
    assert.ok((await runMotionProbe({ 'data-ag-theme-id': 'classic' })) > 0, 'classic theme must run sidebar-motion');
  }

  // 3c) mascot-codex-ui.js Shadow DOM CSS generalizes to any non-classic external theme with --ag-theme-* -> --ag-borealis-* fallback
  {
    const src = fs.readFileSync(path.join(ROOT, 'src', 'runtime', 'mascot-codex-ui.js'), 'utf8');
    assert.equal(src.includes('data-ag-theme-id="borealis"'), false, 'mascot-codex-ui.js must not hardcode data-ag-theme-id="borealis"');
    const styles = [];
    const makeEl = (tag) => {
      const ch = [];
      const a = new Map();
      const el = {
        nodeType: 1,
        tagName: tag.toUpperCase(),
        id: '',
        textContent: '',
        className: '',
        style: { setProperty() {}, display: '' },
        children: ch,
        get firstChild() { return ch[0] || null; },
        setAttribute: (k, v) => { a.set(k, String(v)); if (k === 'id') el.id = String(v); },
        getAttribute: (k) => (a.has(k) ? a.get(k) : null),
        removeAttribute: (k) => a.delete(k),
        appendChild: (c) => { ch.push(c); c.parentNode = el; if (c.tagName === 'STYLE') styles.push(c); return c; },
        removeChild: (c) => { const i = ch.indexOf(c); if (i >= 0) ch.splice(i, 1); },
        remove() {},
        addEventListener() {},
        removeEventListener() {},
        querySelector: (sel) => (sel === `#${codexUiMod.STYLE_ID}` ? styles.find((s) => s.id === codexUiMod.STYLE_ID) || null : null),
      };
      return el;
    };
    const doc = {
      documentElement: makeEl('html'),
      head: makeEl('head'),
      body: makeEl('body'),
      createElement: (t) => makeEl(t),
      getElementById: () => null,
    };
    const shadowRoot = makeEl('div');
    shadowRoot.host = makeEl('div');
    const panel = codexUiMod.mountCodexPanel({ doc, win: { addEventListener() {}, removeEventListener() {} }, container: shadowRoot, styleRoot: shadowRoot });
    try {
      const shadowStyle = shadowRoot.querySelector(`#${codexUiMod.STYLE_ID}`);
      assert.ok(shadowStyle, 'must inject shadow style');
      const css = shadowStyle.textContent;
      assert.ok(css.includes(':host-context(html[data-ag-theme-id]:not([data-ag-theme-id="classic"]))'));
      assert.ok(css.includes('var(--ag-theme-canvas,var(--ag-borealis-canvas,#1a1a1d))'));
      assert.ok(css.includes('var(--ag-theme-surface,var(--ag-borealis-surface,#222328))'));
      assert.ok(css.includes('var(--ag-theme-ink-1,var(--ag-borealis-ink-1,#eef0f4))'));
      assert.equal(/[^\x09\x0a\x20-\x7e]/.test(css), false, 'shadow CSS must be 100% ASCII');
      assert.equal(/:has\s*\(/.test(css), false, 'shadow CSS must contain 0 :has(');
      assert.equal(css.includes('*'), false, 'shadow CSS must contain 0 * universal selectors');
    } finally {
      panel.dispose();
    }
  }
});

test('4. theme-interop generalizes shared preset mirror to non-Borealis external themes while keeping Borealis backward compatible', () => {
  assert.equal(normalizeExternalThemeId('aurora-ext'), 'aurora-ext');
  assert.equal(normalizeExternalThemeId('Borealis'), 'borealis');
  assert.equal(normalizeExternalThemeId('classic'), null);
  assert.equal(normalizeExternalThemeId('../etc'), null);
  assert.equal(normalizeExternalThemeId('a/b'), null);
  assert.equal(resolveSharedThemeConfigName('aurora-ext'), 'aurora-ext-config.json');
  assert.equal(resolveSharedThemeConfigName('classic'), null);

  const geminiConfigDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-ext-interop-'));
  const opts = { geminiConfigDir };
  let master = null;
  try {
    // Direct generic read/write for non-Borealis external theme
    const extPath = path.join(geminiConfigDir, 'aurora-ext-config.json');
    fs.writeFileSync(extPath, JSON.stringify({ localKeep: 42 }) + '\n', 'utf8');
    const wr = writeSharedThemePreset('aurora-ext', 'nord_mist', opts);
    assert.equal(wr.ok, true);
    assert.equal(wr.themeId, 'aurora-ext');
    assert.equal(wr.homePreset, 'nord_mist');
    const rawExt = JSON.parse(fs.readFileSync(extPath, 'utf8'));
    assert.equal(rawExt.themeId, 'aurora-ext');
    assert.equal(rawExt.homePreset, 'nord_mist');
    assert.equal(rawExt.borealisHomePreset, undefined, 'non-Borealis theme must not write legacy borealisHomePreset key');
    assert.equal(rawExt.localKeep, 42, 'must preserve unknown standalone fields');
    const rd = readSharedThemeConfig('aurora-ext', opts);
    assert.equal(rd?.themeId, 'aurora-ext');
    assert.equal(rd?.homePreset, 'nord_mist');
    assert.equal(rd?.source, 'obsidian-prism');

    // Invalid themeId / preset fail closed
    assert.equal(writeSharedThemePreset('classic', 'nord_mist', opts).error, 'invalid_theme_id');
    assert.equal(writeSharedThemePreset('../escape', 'nord_mist', opts).error, 'invalid_theme_id');
    assert.equal(writeSharedThemePreset('aurora-ext', 'bad preset!', opts).error, 'invalid_preset');

    // Master signal routes writePreset/readPreset to active non-Borealis theme or explicit target
    master = startPrismMasterSignal(() => 'aurora-ext', opts);
    assert.ok(master);
    assert.equal(master.writePreset('polar_dusk').ok, true);
    assert.equal(master.readPreset()?.homePreset, 'polar_dusk');
    assert.equal(master.writePreset('dawn_clay', 'solstice').ok, true);
    assert.equal(readSharedThemeConfig('solstice', opts)?.homePreset, 'dawn_clay');
    assert.equal(master.writePreset('x', 'classic').ok, false);

    // Borealis backward compatibility preserved: strict preset allowlist + borealisHomePreset mirror
    master.refresh('borealis');
    assert.equal(master.writePreset('not_a_borealis_preset').ok, false);
    assert.equal(master.writePreset('porcelain').ok, true);
    const brRaw = JSON.parse(fs.readFileSync(path.join(geminiConfigDir, 'borealis-config.json'), 'utf8'));
    assert.equal(brRaw.homePreset, 'porcelain');
    assert.equal(brRaw.borealisHomePreset, 'porcelain');
    assert.equal(readSharedBorealisConfig(opts)?.homePreset, 'porcelain');
  } finally {
    master?.stop();
    fs.rmSync(geminiConfigDir, { recursive: true, force: true });
  }
});

test('5. host-selectors.cjs annotates v2.33-v2.36 retirement metadata & exposes transparent retirement ledger', () => {
  const policy = hostSelectorsMod.HOST_COMPAT_RETIREMENT_POLICY;
  assert.equal(policy.currentHostWindow, '2.43.x');
  assert.equal(policy.activeWindowDepth, 2);
  assert.equal(policy.legacyCutoffHostVersion, '2.36.x');

  const semverRe = /^2\.(?:4[5-9]|[5-9]\d)\.\d+$/;
  const legacyContracts = hostSelectorsMod.HOST_SELECTOR_CONTRACTS.filter((c) => /^2\.3[3-6]\./.test(c.sinceHostVersion));
  assert.equal(legacyContracts.length, hostSelectorsMod.HOST_SELECTOR_CONTRACTS.length);
  for (const c of legacyContracts) {
    assert.match(c.fallback.retireAfterHostVersion || '', semverRe, `${c.id}.fallback missing retireAfterHostVersion`);
    assert.match(c.structural.retireAfterHostVersion || '', semverRe, `${c.id}.structural missing retireAfterHostVersion`);
  }

  const retEntries = hostSelectorsMod.getSelectorRetirementEntries();
  assert.equal(retEntries.length, legacyContracts.length * 2);
  assert.ok(Object.isFrozen(retEntries));

  const tildeEntry = hostSelectorsMod.HOST_LEGACY_COMPAT_LEDGER.find((e) => e.id === 'markdown-single-tilde-guard');
  assert.ok(tildeEntry, 'HOST_LEGACY_COMPAT_LEDGER must track markdown-single-tilde-guard');
  assert.equal(tildeEntry.nativeSinceHostVersion, '2.43.0');
  assert.equal(tildeEntry.retireAfterHostVersion, '2.45.0');

  // Verify matchedRetireAfterHostVersion surfaces on fallback/structural hits and stays null on primary
  const html = `<!doctype html><html><body>
    <div class="agy-shell">
      <div data-testid="sidebar-split"></div>
      <div data-testid="pane-titlebar-toolbar"></div>
      <div data-testid="conversation-view">
        <div class="overflow-y-auto"></div>
        <div data-testid="agent-input-box">
          <div data-testid="composer-footer"><button data-testid="model-selector-trigger">M</button></div>
        </div>
      </div>
    </div>
  </body></html>`;
  const doc = parseHtmlToReadonlyDoc(html);
  const rep = hostSelectorsMod.evaluateSelectorsInDoc(doc);
  assert.equal(rep.results.find((r) => r.id === 'sidebarSplit')?.matchedRetireAfterHostVersion, null);
  assert.equal(rep.results.find((r) => r.id === 'composerFooter')?.matchedLayer, 'fallback');
  assert.equal(rep.results.find((r) => r.id === 'composerFooter')?.matchedRetireAfterHostVersion, '2.45.0');
  assert.equal(rep.results.find((r) => r.id === 'autoscrollViewport')?.matchedLayer, 'structural');
  assert.equal(rep.results.find((r) => r.id === 'autoscrollViewport')?.matchedRetireAfterHostVersion, '2.45.0');

  const liveExpr = hostSelectorsMod.buildLiveProbeExpression();
  const liveRep = vm.runInNewContext(liveExpr, { document: doc, location: {} });
  assert.equal(liveRep.results.find((r) => r.id === 'composerFooter')?.matchedRetireAfterHostVersion, '2.45.0');
  assert.equal(liveRep.results.find((r) => r.id === 'sidebarSplit')?.matchedRetireAfterHostVersion, null);
});

test('6. probe-host-compat.mjs 2.43.x contract probe (themeModeProvider, nativeI18nSwitcher, singleTildeNative) & matrix.md sync', () => {
  // 6a) Offline snapshot probe detects native i18n signals & singleTildeNative without breaking strict contracts
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-v243-probe-'));
  try {
    const snapPath = path.join(tmpDir, 'v243.html');
    fs.writeFileSync(
      snapPath,
      [
        '<!doctype html><html lang="zh-CN" data-ag-native-i18n="zh-CN"><body class="theme-standalone theme-dark">',
        '<div class="agy-shell">',
        '<div data-testid="sidebar-split"></div>',
        '<div data-testid="pane-titlebar-toolbar"></div>',
        '<main data-testid="main-content-body">',
        '<div data-testid="auto-locale-butter-bar"></div>',
        '<button role="combobox" aria-label="Display Language">简体中文</button>',
        '<div data-testid="conversation-view"><div data-testid="autoscroll-viewport"></div><div data-testid="agent-input-box"><div class="agy-composer-footer"><button data-testid="model-selector-trigger">M</button></div></div></div>',
        '</main>',
        '<aside data-testid="overview-panel-host"></aside>',
        '</div></body></html>',
      ].join(''),
      'utf8'
    );
    const rep = runSnapshotProbe(snapPath, { userAgent: 'Mozilla/5.0 Antigravity/2.43.1 Electron/44.9.1' });
    assert.equal(rep.overallStatus, 'OK');
    assert.equal(rep.v243Contracts.advisory, true);
    assert.equal(rep.v243Contracts.nonGating, true);
    assert.equal(rep.v243Contracts.status, 'DETECTED');
    const tp = rep.v243Contracts.entries.find((e) => e.id === 'themeModeProvider');
    const ni = rep.v243Contracts.entries.find((e) => e.id === 'nativeI18nSwitcher');
    const st = rep.v243Contracts.entries.find((e) => e.id === 'singleTildeNative');
    assert.equal(tp.snapshotStatic, true);
    assert.equal(tp.modeHint, 'dark');
    assert.equal(ni.found, true);
    assert.equal(ni.locale, 'zh-CN');
    assert.equal(ni.hasButterBar, true);
    assert.equal(ni.hasSwitcherControl, true);
    assert.equal(st.found, true);
    assert.equal(st.retireGuardAfterHostVersion, '2.45.0');

    // Prism-owned html[lang] must NOT falsely trigger nativeI18nSwitcher
    const ownedDoc = parseHtmlToReadonlyDoc('<!doctype html><html lang="zh-CN" data-ag-prism-lang-owned="1"><body></body></html>');
    const ownedEval = evaluateV243ContractsInDoc(ownedDoc);
    assert.equal(ownedEval.entries.find((e) => e.id === 'nativeI18nSwitcher')?.found, false);

    const formatted = formatCompatReport(rep);
    assert.ok(formatted.includes('v2.43 Host Contracts (Advisory / Non-gating)'));
    assert.ok(formatted.includes('themeModeProvider') && formatted.includes('nativeI18nSwitcher') && formatted.includes('singleTildeNative'));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  // 6b) Live expression compiles cleanly, has 0 DOM/provider write calls, and reads Fiber contracts safely
  const liveExpr = buildLiveV243ContractsExpression();
  assert.doesNotThrow(() => new vm.Script(liveExpr));
  for (const forbidden of [
    '.pushUpdate(',
    '.click(',
    '.focus(',
    '.dispatchEvent(',
    '.setAttribute(',
    '.removeAttribute(',
    '.appendChild(',
    '.remove(',
    'innerHTML',
    'outerHTML',
    'insertAdjacentHTML',
  ]) {
    assert.equal(liveExpr.includes(forbidden), false, `Live v243 probe must not call ${forbidden}`);
  }
  let pushCalls = 0;
  let writeCalls = 0;
  const fakeProvider = {
    getState: () => 2,
    onDidChange: () => () => {},
    pushUpdate: () => { pushCalls += 1; },
  };
  const i18nCtxFiber = {
    memoizedProps: { value: { enabled: true, locale: 'ja', supportedLocales: ['en', 'zh-CN', 'ja', 'ko'] } },
    child: null,
    sibling: null,
  };
  const themeCtxFiber = {
    memoizedProps: { value: { themeModeProvider: fakeProvider } },
    child: i18nCtxFiber,
    sibling: null,
  };
  const rootEl = { __reactContainer$v243: { current: { child: themeCtxFiber, sibling: null } } };
  const liveRes = vm.runInNewContext(liveExpr, {
    document: {
      documentElement: {
        getAttribute: (k) => (k === 'lang' ? 'ja' : null),
        hasAttribute: () => false,
        setAttribute: () => { writeCalls += 1; },
      },
      body: { firstElementChild: rootEl },
      getElementById: (id) => (id === 'root' ? rootEl : null),
      querySelectorAll: (sel) => (sel.includes('auto-locale-butter-bar') ? [{}] : []),
    },
    window: {
      __APP_CONFIG__: { appVersion: '2.43.1' },
      __agPrismHostThemeBridge: { getDebugState: () => ({ attached: true }) },
    },
    navigator: { userAgent: 'Mozilla/5.0 Antigravity/2.43.1 Electron/44.9.1' },
    chrome: { i18n: { getUILanguage: () => 'ja' } },
  });
  assert.equal(pushCalls, 0, 'Live probe must NEVER invoke themeModeProvider.pushUpdate');
  assert.equal(writeCalls, 0, 'Live probe must NEVER write DOM');
  assert.equal(liveRes.status, 'DETECTED');
  const liveTp = liveRes.entries.find((e) => e.id === 'themeModeProvider');
  const liveNi = liveRes.entries.find((e) => e.id === 'nativeI18nSwitcher');
  const liveSt = liveRes.entries.find((e) => e.id === 'singleTildeNative');
  assert.equal(liveTp.found, true);
  assert.equal(liveTp.rawMode, 2);
  assert.equal(liveTp.mode, 'light');
  assert.equal(liveTp.bridgeAttached, true);
  assert.equal(liveNi.found, true);
  assert.equal(liveNi.locale, 'ja');
  assert.equal(liveNi.supportedLocaleCount, 4);
  assert.equal(liveNi.hasButterBar, true);
  assert.equal(liveSt.found, true);
  assert.ok(V243_CONTRACT_SPECS.nativeI18nButterBarSel.includes('auto-locale-butter-bar'));

  // 6c) docs/host-compat/matrix.md syncs 2.43.1 native coverage, 2.45 retirement window, 0 private paths & valid relative links
  const matrixPath = path.join(ROOT, 'docs', 'host-compat', 'matrix.md');
  const matrixRaw = fs.readFileSync(matrixPath, 'utf8');
  for (const needle of [
    'markdown-single-tilde-guard.js',
    '2.45.0',
    'themeModeProvider',
    'retireAfterHostVersion',
    'HOST_LEGACY_COMPAT_LEDGER',
    'ag-theme:vt-pause',
    'ag-theme:vt-resume',
    'v243Contracts',
  ]) {
    assert.ok(matrixRaw.includes(needle), `docs/host-compat/matrix.md missing ${needle}`);
  }
  const privRe = new RegExp('[A-Za-z]:\\\\Users\\\\|\\/Users\\/[^/\\s]+\\/|' + 'work' + 'space_program', 'i');
  assert.equal(privRe.test(matrixRaw), false, 'matrix.md must contain 0 private paths');
  const stripped = matrixRaw.replace(/```[\s\S]*?```/g, '').replace(/`[^`\n]+`/g, '');
  for (const m of stripped.matchAll(/\]\(([^)\s]+)\)/g)) {
    const rawRef = m[1];
    if (/^(?:https?:|mailto:|#)/i.test(rawRef)) continue;
    const clean = rawRef.split('#')[0].split('?')[0];
    if (!clean) continue;
    assert.equal(fs.existsSync(path.resolve(path.dirname(matrixPath), clean)), true, `Broken link in matrix.md: ${rawRef}`);
  }
});

test('7. Red-team regressions (E1/E3/E4/E6): mirrorBorealisPreset isolation, titlebar standard VT freeze, cross-cycle cycleId=1 wake & English-host html-lang locale', async (t) => {
  // E1: mirrorBorealisPreset writes borealis-config.json even when another external theme is active
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-e1-mirror-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    writeSharedThemePreset('aurora-ext', 'nord_mist', { geminiConfigDir: dir });
    const sig = startPrismMasterSignal(() => 'aurora-ext', { geminiConfigDir: dir });
    assert.ok(sig, 'startPrismMasterSignal must initialize cleanly');
    t.after(() => sig.stop());
    const fakeSvc = { _themeMasterSignal: sig };
    const res = ChannelServiceManager.prototype.mirrorBorealisPreset.call(fakeSvc, 'porcelain');
    assert.equal(res.ok, true);
    assert.equal(res.themeId, 'borealis');
    assert.equal(readSharedThemeConfig('aurora-ext', { geminiConfigDir: dir })?.homePreset, 'nord_mist', 'Active aurora-ext preset must NOT be overwritten');
    assert.equal(readSharedThemeConfig('borealis', { geminiConfigDir: dir })?.homePreset, 'porcelain', 'borealis-config.json must receive porcelain');
  }

  // E3: titlebar-overlay honors standard data-ag-theme-vt-freeze="1" identical to legacy data-ag-br-vt-freeze="1"
  {
    const attrs = new Map();
    let csCalls = 0;
    let overlayCalls = 0;
    const doc = {
      documentElement: {
        classList: { contains: () => false },
        getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
        style: { getPropertyValue: () => '', setProperty() {}, removeProperty() {} },
      },
      getElementById: () => ({ sheet: {} }),
      querySelector: () => null,
    };
    const win = {
      document: doc,
      electronNative: {
        setTitleBarOverlay: () => { overlayCalls += 1; },
      },
      getComputedStyle: () => {
        csCalls += 1;
        return { getPropertyValue: (k) => (k === '--background' ? '#101012' : '#fafafa') };
      },
      addEventListener() {},
      removeEventListener() {},
    };
    titlebarOverlayMod.syncTitleBarOverlay({ win, doc, isDark: true, force: true });
    assert.equal(overlayCalls, 1);
    const csBase = csCalls;
    attrs.set('data-ag-theme-vt-freeze', '1');
    titlebarOverlayMod.syncTitleBarOverlay({ win, doc, isDark: true });
    assert.equal(csCalls, csBase, 'Standard data-ag-theme-vt-freeze must skip getComputedStyle during VT');
    assert.equal(overlayCalls, 1, 'Standard data-ag-theme-vt-freeze must skip setTitleBarOverlay during VT');
    titlebarOverlayMod.dispose(doc, win);
  }

  // E4: repeated cycleId=1 across separate VT cycles (>50ms apart) wakes all 3 VT consumers cleanly
  {
    // 4a) partitions-client
    const pListeners = new Map();
    const pHtml = new Map();
    const pRaf = [];
    const pPop = [];
    const pDoc = {
      documentElement: { classList: { contains: () => false }, getAttribute: (k) => (pHtml.has(k) ? pHtml.get(k) : null) },
      body: { appendChild() {}, querySelectorAll: () => [] },
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener: (ev, fn) => { if (!pListeners.has(ev)) pListeners.set(ev, new Set()); pListeners.get(ev).add(fn); },
      removeEventListener: (ev, fn) => { pListeners.get(ev)?.delete(fn); },
      dispatchEvent: (ev) => { for (const fn of [...(pListeners.get(ev.type) || [])]) fn(ev); },
    };
    const pWin = {
      location: { pathname: '/a' },
      requestAnimationFrame: (fn) => { pRaf.push(fn); return pRaf.length; },
      cancelAnimationFrame() {},
      addEventListener: (ev, fn) => { if (ev === 'popstate') pPop.push(fn); },
      removeEventListener() {},
    };
    const pCtrl = partitionsMod.createProjectPartitionsController({ doc: pDoc, win: pWin, config: { projectPartitions: 'on' } });
    try {
      pHtml.set('data-ag-theme-vt-freeze', '1');
      pPop[0]();
      pHtml.delete('data-ag-theme-vt-freeze');
      pRaf.length = 0;
      pDoc.dispatchEvent({ type: 'ag-theme:vt-resume', detail: { cycleId: 1 } });
      assert.equal(pRaf.length, 1);
      pRaf.shift()();
      await new Promise((r) => setTimeout(r, 70));
      pHtml.set('data-ag-theme-vt-freeze', '1');
      pPop[0]();
      pHtml.delete('data-ag-theme-vt-freeze');
      pRaf.length = 0;
      pDoc.dispatchEvent({ type: 'ag-theme:vt-resume', detail: { cycleId: 1 } });
      assert.equal(pRaf.length, 1, 'partitions-client must wake on new VT cycle reusing cycleId=1 after >50ms');
      assert.equal(pListeners.get('ag-theme:vt-resume')?.size || 0, 0);
    } finally {
      pCtrl.destroy();
    }

    // 4b) prompt-enhancer-panel
    const peListeners = new Map();
    const peHtml = new Map();
    const peRaf = [];
    const mkPeNode = () => {
      const a = new Map();
      const ch = [];
      const n = {
        nodeType: 1, hidden: false, style: {}, children: ch,
        classList: { contains: () => false },
        setAttribute: (k, v) => a.set(k, String(v)),
        getAttribute: (k) => (a.has(k) ? a.get(k) : null),
        removeAttribute: (k) => a.delete(k),
        appendChild: (c) => { ch.push(c); c.parentNode = n; c.parentElement = n; return c; },
        insertBefore: (c) => { ch.unshift(c); c.parentNode = n; c.parentElement = n; return c; },
        removeChild: (c) => { const i = ch.indexOf(c); if (i >= 0) ch.splice(i, 1); }, remove() {}, querySelector: () => null, querySelectorAll: () => [],
        getBoundingClientRect: () => ({ left: 100, right: 600, top: 200, bottom: 260, width: 500, height: 60 }),
      };
      return n;
    };
    const peDoc = {
      documentElement: { clientWidth: 1280, classList: { contains: () => false }, getAttribute: (k) => (peHtml.has(k) ? peHtml.get(k) : null) },
      body: mkPeNode(),
      createElement: () => mkPeNode(),
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener: (ev, fn) => { if (!peListeners.has(ev)) peListeners.set(ev, new Set()); peListeners.get(ev).add(fn); },
      removeEventListener: (ev, fn) => { peListeners.get(ev)?.delete(fn); },
      dispatchEvent: (ev) => { for (const fn of [...(peListeners.get(ev.type) || [])]) fn(ev); },
    };
    const peWin = { innerWidth: 1280, requestAnimationFrame: (fn) => { peRaf.push(fn); return peRaf.length; }, cancelAnimationFrame() {} };
    const peSuite = pePanelMod.createSuite({ doc: peDoc, win: peWin, onAction() {} });
    try {
      peHtml.set('data-ag-theme-vt-freeze', '1');
      peSuite.mount(mkPeNode());
      peRaf.shift()();
      peHtml.delete('data-ag-theme-vt-freeze');
      peRaf.length = 0;
      peDoc.dispatchEvent({ type: 'ag-theme:vt-resume', detail: { cycleId: 1 } });
      assert.equal(peRaf.length, 1);
      await new Promise((r) => setTimeout(r, 70));
      peHtml.set('data-ag-theme-vt-freeze', '1');
      peRaf.shift()();
      peHtml.delete('data-ag-theme-vt-freeze');
      peRaf.length = 0;
      peDoc.dispatchEvent({ type: 'ag-theme:vt-resume', detail: { cycleId: 1 } });
      assert.equal(peRaf.length, 1, 'prompt-enhancer-panel must wake on new VT cycle reusing cycleId=1 after >50ms');
      assert.equal(peListeners.get('ag-theme:vt-resume')?.size || 0, 0);
    } finally {
      peSuite.unmount();
    }

    // 4c) suggester-client
    const sgListeners = new Map();
    const sgHtml = new Map();
    const sgRaf = [];
    let sgBusCb = null;
    let sgClock = 10000;
    const sgDocEl = {
      classList: { contains: () => false },
      getAttribute: (k) => (sgHtml.has(k) ? sgHtml.get(k) : null),
      setAttribute: (k, v) => sgHtml.set(k, String(v)),
      removeAttribute: (k) => sgHtml.delete(k),
      appendChild() {},
    };
    const sgDoc = {
      hidden: false,
      documentElement: sgDocEl,
      head: { appendChild() {} },
      body: { appendChild() {} },
      createElement: () => ({ id: '', textContent: '', setAttribute() {}, remove() {} }),
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener: (ev, fn) => { if (!sgListeners.has(ev)) sgListeners.set(ev, new Set()); sgListeners.get(ev).add(fn); },
      removeEventListener: (ev, fn) => { sgListeners.get(ev)?.delete(fn); },
      dispatchEvent: (ev) => { for (const fn of [...(sgListeners.get(ev.type) || [])]) fn(ev); },
    };
    const sgWin = {
      document: sgDoc,
      Date: { now: () => sgClock },
      requestAnimationFrame: (fn) => { sgRaf.push(fn); return sgRaf.length; },
      cancelAnimationFrame() {},
      __agPrismDomBus: {
        isTransitionGuarded: () => false,
        subscribe: (_id, cb) => { sgBusCb = cb; return () => { sgBusCb = null; }; },
      },
    };
    const sgRt = createSuggesterRuntime({ window: sgWin, document: sgDoc, now: () => sgClock });
    try {
      sgRt.applyConfig({ enabled: true, ttlMinutes: 15 });
      assert.equal(typeof sgBusCb, 'function');
      sgHtml.set('data-ag-theme-vt-freeze', '1');
      sgBusCb([{ type: 'attributes', target: sgDocEl, attributeName: 'data-ag-cs-lang' }]);
      assert.equal(sgListeners.get('ag-theme:vt-resume')?.size, 1);
      sgHtml.delete('data-ag-theme-vt-freeze');
      sgRaf.length = 0;
      sgDoc.dispatchEvent({ type: 'ag-theme:vt-resume', detail: { cycleId: 1 } });
      assert.equal(sgRaf.length, 1);
      sgRaf.shift()();

      sgClock += 1000;
      sgHtml.set('data-ag-theme-vt-freeze', '1');
      sgBusCb([{ type: 'attributes', target: sgDocEl, attributeName: 'data-ag-cs-lang' }]);
      assert.equal(sgListeners.get('ag-theme:vt-resume')?.size, 1);
      sgHtml.delete('data-ag-theme-vt-freeze');
      sgRaf.length = 0;
      sgDoc.dispatchEvent({ type: 'ag-theme:vt-resume', detail: { cycleId: 1 } });
      assert.equal(sgRaf.length, 1, 'suggester-client must wake on new VT cycle reusing cycleId=1 after >50ms');
      assert.equal(sgListeners.get('ag-theme:vt-resume')?.size || 0, 0);
    } finally {
      sgRt.destroy();
    }
  }

  // E6: English Electron chrome.i18n.getUILanguage() must not shadow non-English html[lang] locale in live probe
  {
    const liveExpr = buildLiveV243ContractsExpression();
    const res = vm.runInNewContext(liveExpr, {
      document: {
        documentElement: {
          getAttribute: (k) => (k === 'lang' ? 'zh-CN' : null),
          hasAttribute: () => false,
        },
        body: { firstElementChild: null },
        getElementById: () => null,
        querySelectorAll: () => [],
      },
      window: { __APP_CONFIG__: { appVersion: '2.43.1' } },
      navigator: { userAgent: 'Mozilla/5.0 Antigravity/2.43.1' },
      chrome: { i18n: { getUILanguage: () => 'en-US' } },
    });
    const ni = res.entries.find((e) => e.id === 'nativeI18nSwitcher');
    assert.equal(ni.found, true);
    assert.deepEqual(Array.from(ni.detectedVia), ['html-lang:zh-CN']);
    assert.equal(ni.locale, 'zh-CN', 'locale must reflect html-lang:zh-CN instead of non-matching en-US chromeLang');
  }
});
