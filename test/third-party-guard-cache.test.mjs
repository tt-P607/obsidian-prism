import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { readUiRuntimeSource } from './helpers/read-ui-runtime.mjs';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

const guardSrcRaw = fs.readFileSync(path.join(ROOT_DIR, 'src', 'runtime', 'third-party-guard.js'), 'utf8');
const domBusSrcRaw = fs.readFileSync(path.join(ROOT_DIR, 'src', 'runtime', 'dom-bus.js'), 'utf8');
const compat = require(path.join(ROOT_DIR, 'src', 'compat', 'third-party-compat.cjs'));
const { preprocessPartToUnits } = require(path.join(ROOT_DIR, 'src', 'compiler', 'part-preprocess.cjs'));

function matchSingleSelector(el, sel) {
  if (!sel || !el || el.nodeType !== 1) return false;
  let rest = sel.trim();
  const tagMatch = rest.match(/^[a-zA-Z0-9_-]+/);
  if (tagMatch && !rest.startsWith('#') && !rest.startsWith('.') && !rest.startsWith('[')) {
    if (el.tagName.toLowerCase() !== tagMatch[0].toLowerCase()) return false;
    rest = rest.slice(tagMatch[0].length);
  }
  for (const m of rest.matchAll(/#([a-zA-Z0-9_-]+)/g)) {
    if (el.id !== m[1]) return false;
  }
  for (const m of rest.matchAll(/\.([a-zA-Z0-9_-]+)/g)) {
    if (!el.classList.contains(m[1])) return false;
  }
  for (const m of rest.matchAll(/\[([^\]=]+)(?:="([^"]*)")?\]/g)) {
    if (m[2] !== undefined) {
      if (el.getAttribute(m[1]) !== m[2]) return false;
    } else if (!el.hasAttribute(m[1])) {
      return false;
    }
  }
  return Boolean(tagMatch || /[#.\[]/.test(rest));
}

function matchAll(roots, sel) {
  const out = [];
  const walk = (list) => {
    for (const node of list) {
      if (!node || node.nodeType !== 1) continue;
      if (node.matches(sel)) out.push(node);
      if (node.children?.length) walk(node.children);
    }
  };
  walk(roots);
  return out;
}

function createMockElement(tag, ownerDoc, opts = {}) {
  const attrs = new Map(Object.entries(opts.attrs || {}));
  if (opts.id) attrs.set('id', String(opts.id));
  if (opts.className) attrs.set('class', String(opts.className));
  const children = [];
  let _parent = null;
  let _connected = opts.connected ?? false;
  let _parentReadCount = 0;

  const syncConnected = (node, connected) => {
    node._setConnected(connected);
    for (const child of node.children) syncConnected(child, connected);
  };

  const el = {
    nodeType: 1,
    tagName: String(tag || 'div').toUpperCase(),
    children,
    childNodes: children,
    ownerDocument: ownerDoc,
    style: {
      setProperty() {},
      removeProperty() {},
      getPropertyValue() {
        return '';
      },
    },
    _setConnected(v) {
      _connected = Boolean(v);
    },
    _resetParentReadCount() {
      _parentReadCount = 0;
    },
    _getParentReadCount() {
      return _parentReadCount;
    },
    get isConnected() {
      return _connected;
    },
    set isConnected(v) {
      _connected = Boolean(v);
    },
    get parentElement() {
      _parentReadCount += 1;
      return _parent;
    },
    set parentElement(v) {
      _parent = v || null;
    },
    get parentNode() {
      _parentReadCount += 1;
      return _parent;
    },
    set parentNode(v) {
      _parent = v || null;
    },
    get firstElementChild() {
      return children[0] || null;
    },
    get id() {
      return attrs.get('id') || '';
    },
    set id(v) {
      if (v) attrs.set('id', String(v));
      else attrs.delete('id');
    },
    get className() {
      return attrs.get('class') || '';
    },
    set className(v) {
      if (v) attrs.set('class', String(v));
      else attrs.delete('class');
    },
    classList: {
      contains(c) {
        return String(attrs.get('class') || '')
          .split(/\s+/)
          .filter(Boolean)
          .includes(c);
      },
      add(c) {
        const s = new Set(
          String(attrs.get('class') || '')
            .split(/\s+/)
            .filter(Boolean)
        );
        s.add(c);
        attrs.set('class', [...s].join(' '));
      },
      remove(c) {
        const s = new Set(
          String(attrs.get('class') || '')
            .split(/\s+/)
            .filter(Boolean)
        );
        s.delete(c);
        attrs.set('class', [...s].join(' '));
      },
    },
    getAttribute(k) {
      return attrs.has(String(k)) ? attrs.get(String(k)) : null;
    },
    hasAttribute(k) {
      return attrs.has(String(k));
    },
    setAttribute(k, v) {
      attrs.set(String(k), String(v));
    },
    removeAttribute(k) {
      attrs.delete(String(k));
    },
    appendChild(child) {
      if (!child) return child;
      if (child._rawParent) {
        const prevChildren = child._rawParent.children;
        const idx = prevChildren.indexOf(child);
        if (idx >= 0) prevChildren.splice(idx, 1);
      }
      child._rawParent = el;
      child.parentElement = el;
      children.push(child);
      if (child._setConnected) syncConnected(child, _connected);
      return child;
    },
    remove() {
      if (!el._rawParent) return;
      const prevChildren = el._rawParent.children;
      const idx = prevChildren.indexOf(el);
      if (idx >= 0) prevChildren.splice(idx, 1);
      el._rawParent = null;
      _parent = null;
      syncConnected(el, false);
    },
    matches(sel) {
      return String(sel)
        .split(',')
        .some((part) => matchSingleSelector(el, part.trim()));
    },
    closest(sel) {
      let cur = el;
      while (cur && cur.nodeType === 1) {
        if (cur.matches(sel)) return cur;
        cur = cur._rawParent || null;
      }
      return null;
    },
    querySelector(sel) {
      return matchAll(children, sel)[0] || null;
    },
    querySelectorAll(sel) {
      return matchAll(children, sel);
    },
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent() {
      return true;
    },
    getBoundingClientRect() {
      return { left: 0, top: 0, width: 120, height: 32, right: 120, bottom: 32 };
    },
  };
  el._rawParent = null;
  return el;
}

function createSandboxEnv({ withDomBus = false, customProviders = null, withUiRuntime = false } = {}) {
  const mos = [];
  class MockMutationObserver {
    constructor(cb) {
      this.cb = cb;
      this.target = null;
      this.opts = null;
      this.connected = false;
      this.pending = [];
      mos.push(this);
    }
    observe(target, opts) {
      this.target = target;
      this.opts = opts;
      this.connected = true;
    }
    disconnect() {
      this.connected = false;
      this.pending.length = 0;
    }
    takeRecords() {
      return this.pending.splice(0, this.pending.length);
    }
    emit(records) {
      if (!this.connected) return;
      this.cb(records, this);
    }
  }

  const doc = {
    title: 'Antigravity',
    hidden: false,
    readyState: 'complete',
    documentElement: null,
    head: null,
    body: null,
    styleSheets: [],
    createElement(tag, opts) {
      return createMockElement(tag, doc, opts);
    },
    getElementById(id) {
      return matchAll([doc.documentElement], `#${id}`)[0] || null;
    },
    querySelector(sel) {
      return matchAll([doc.documentElement], sel)[0] || null;
    },
    querySelectorAll(sel) {
      return matchAll([doc.documentElement], sel);
    },
    getElementsByTagName(tag) {
      return matchAll([doc.documentElement], tag);
    },
    addEventListener() {},
    removeEventListener() {},
  };
  doc.documentElement = createMockElement('html', doc, { connected: true });
  doc.head = createMockElement('head', doc);
  doc.body = createMockElement('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  const storage = new Map();
  let rafScheduledCount = 0;
  const win = {
    document: doc,
    navigator: { language: 'en-US' },
    location: { protocol: 'http:', hostname: '127.0.0.1', href: 'http://127.0.0.1/workspace', pathname: '/workspace' },
    innerWidth: 1440,
    innerHeight: 900,
    MutationObserver: MockMutationObserver,
    localStorage: {
      getItem: (k) => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => storage.set(k, String(v)),
      removeItem: (k) => storage.delete(k),
    },
    getComputedStyle: () => ({ display: 'flex', visibility: 'visible', opacity: '1' }),
    requestAnimationFrame: () => {
      rafScheduledCount += 1;
      return rafScheduledCount;
    },
    cancelAnimationFrame: () => {},
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent() {
      return true;
    },
  };
  win.window = win;
  doc.defaultView = win;

  const sb = {
    window: win,
    document: doc,
    localStorage: win.localStorage,
    navigator: win.navigator,
    location: win.location,
    performance: { now: () => 1 },
    MutationObserver: MockMutationObserver,
    requestAnimationFrame: win.requestAnimationFrame,
    cancelAnimationFrame: win.cancelAnimationFrame,
    getComputedStyle: win.getComputedStyle,
    setTimeout,
    clearTimeout,
    setInterval: () => 0,
    clearInterval: () => {},
    HTMLStyleElement: function () {},
    Element: function () {},
    Node: function () {},
    CSS: { escape: (s) => String(s) },
  };
  sb.globalThis = sb;
  if (customProviders) {
    sb.__agPrismCompatProviders = customProviders;
    win.__agPrismCompatProviders = customProviders;
  }

  if (withDomBus) {
    vm.runInNewContext(domBusSrcRaw, sb, { filename: 'dom-bus.js' });
  }

  const guardCode = customProviders
    ? guardSrcRaw
    : preprocessPartToUnits('src/runtime/third-party-guard.js', guardSrcRaw)[0].src;
  vm.runInNewContext(guardCode, sb, { filename: 'third-party-guard.js' });

  if (withUiRuntime) {
    sb.module = { exports: {} };
    vm.runInNewContext(readUiRuntimeSource(), sb, { filename: 'ui-runtime.js' });
    const factory = sb.module.exports || sb.__agCsUiMain || win.__agCsUiMain;
    factory({ features: {}, language: 'en' });
  }

  return {
    doc,
    win,
    sb,
    mos,
    guard: win.__agPrismThirdPartyGuard,
    domBus: win.__agPrismDomBus || null,
    uiApi: win.__agPrism || null,
    getRafCount: () => rafScheduledCount,
  };
}

test('1-4. Standalone (no active domBus) reflects dynamic parent, multi-ancestor, self attr, and wrapper reparent changes immediately', () => {
  const { doc, guard } = createSandboxEnv({ withDomBus: false });

  // 1) Direct parent dynamically gains and loses foreign identity
  const p1 = doc.createElement('div');
  const c1 = doc.createElement('span');
  doc.body.appendChild(p1);
  p1.appendChild(c1);
  assert.equal(guard.isForeignPluginNode(c1), false);
  p1.id = 'agy-theme-switcher';
  assert.equal(guard.isForeignPluginNode(p1), true);
  assert.equal(guard.isForeignPluginNode(c1), true);
  p1.id = '';
  assert.equal(guard.isForeignPluginNode(p1), false);
  assert.equal(guard.isForeignPluginNode(c1), false);

  // 2) Multi-level ancestor (great-grandparent -> grandparent -> parent -> leaf) dynamically gains & loses foreign identity
  const ggp = doc.createElement('div');
  const gp = doc.createElement('div');
  const p2 = doc.createElement('div');
  const leaf = doc.createElement('button');
  doc.body.appendChild(ggp);
  ggp.appendChild(gp);
  gp.appendChild(p2);
  p2.appendChild(leaf);
  assert.equal(guard.isForeignPluginNode(leaf), false);
  ggp.setAttribute('data-agy-powertools-root', '1');
  assert.equal(guard.isForeignPluginNode(leaf), true);
  ggp.removeAttribute('data-agy-powertools-root');
  assert.equal(guard.isForeignPluginNode(leaf), false);

  // 3) Self dynamically gains & removes authentic foreign attributes
  const selfNode = doc.createElement('div');
  doc.body.appendChild(selfNode);
  assert.equal(guard.isForeignPluginNode(selfNode), false);
  selfNode.setAttribute('data-ag-pulse-bar', 'true');
  assert.equal(guard.isForeignPluginNode(selfNode), true);
  selfNode.removeAttribute('data-ag-pulse-bar');
  assert.equal(guard.isForeignPluginNode(selfNode), false);

  // 4) Wrapper reparenting / React node reuse while leaf.parentElement reference stays identical
  const hostBox = doc.createElement('div');
  const foreignBox = doc.createElement('div', { className: 'agy-telemetry-bar' });
  doc.body.appendChild(hostBox);
  doc.body.appendChild(foreignBox);
  const wrapper = doc.createElement('div');
  const innerBtn = doc.createElement('button');
  hostBox.appendChild(wrapper);
  wrapper.appendChild(innerBtn);
  assert.equal(guard.isForeignPluginNode(innerBtn), false);
  foreignBox.appendChild(wrapper);
  assert.equal(innerBtn.parentElement, wrapper);
  assert.equal(guard.isForeignPluginNode(innerBtn), true);
  hostBox.appendChild(wrapper);
  assert.equal(innerBtn.parentElement, wrapper);
  assert.equal(guard.isForeignPluginNode(innerBtn), false);
});

test('5. Self-stamp WeakSet cleans recycled host nodes while preserving external data-ag-ext-plugin="1" and Prism data-ag-owned modals', () => {
  const { doc, guard } = createSandboxEnv({ withDomBus: false });
  const hostBox = doc.createElement('div');
  const foreignRoot = doc.createElement('div', { id: 'agy-theme-menu' });
  const menu = doc.createElement('div', { attrs: { role: 'menu' } });
  const subMenu = doc.createElement('div', { attrs: { 'data-testid': 'context-menu-submenu-popup' } });
  doc.body.appendChild(hostBox);
  doc.body.appendChild(foreignRoot);
  foreignRoot.appendChild(menu);
  menu.appendChild(subMenu);

  // 5a) stampForeignMutation marks via Prism WeakSet; recycling menu into host clears stamp automatically
  guard.stampForeignMutation({ target: foreignRoot, addedNodes: [menu] });
  assert.equal(foreignRoot.getAttribute('data-ag-ext-plugin'), '1');
  assert.equal(menu.getAttribute('data-ag-ext-plugin'), '1');
  assert.equal(subMenu.getAttribute('data-ag-ext-plugin'), '1');
  assert.equal(guard.isPrismForeignStamped(menu), true);
  assert.equal(guard.isPrismForeignStamped(subMenu), true);

  hostBox.appendChild(menu);
  guard.stampForeignMutation({ type: 'childList', target: hostBox, addedNodes: [menu] });
  assert.equal(guard.isForeignPluginNode(menu), false);
  assert.equal(guard.isForeignPluginNode(subMenu), false);
  assert.equal(menu.hasAttribute('data-ag-ext-plugin'), false, 'recycled menu must lose Prism self-stamp');
  assert.equal(subMenu.hasAttribute('data-ag-ext-plugin'), false, 'nested submenu must also lose Prism self-stamp');
  assert.equal(guard.isPrismForeignStamped(menu), false);

  // 5b) Foreign root losing its identity cleans self + stamped children on attribute mutation
  const foreignRoot2 = doc.createElement('div', { id: 'gemini-neko-panel' });
  const childDialog = doc.createElement('div', { attrs: { role: 'dialog' } });
  doc.body.appendChild(foreignRoot2);
  foreignRoot2.appendChild(childDialog);
  guard.stampForeignMutation({ type: 'childList', target: doc.body, addedNodes: [foreignRoot2] });
  assert.equal(foreignRoot2.getAttribute('data-ag-ext-plugin'), '1');
  assert.equal(childDialog.getAttribute('data-ag-ext-plugin'), '1');
  foreignRoot2.id = '';
  guard.stampForeignMutation({ type: 'attributes', target: foreignRoot2, attributeName: 'id' });
  assert.equal(foreignRoot2.hasAttribute('data-ag-ext-plugin'), false);
  assert.equal(childDialog.hasAttribute('data-ag-ext-plugin'), false);
  assert.equal(guard.isForeignPluginNode(childDialog), false);

  // 5c) External explicit data-ag-ext-plugin="1" is NEVER captured as Prism self-stamp and survives reparenting
  const extExplicit = doc.createElement('div', { attrs: { role: 'menu', 'data-ag-ext-plugin': '1' } });
  foreignRoot.appendChild(extExplicit);
  guard.stampForeignMutation({ type: 'childList', target: foreignRoot, addedNodes: [extExplicit] });
  assert.equal(guard.isPrismForeignStamped(extExplicit), false);
  hostBox.appendChild(extExplicit);
  assert.equal(guard.isForeignPluginNode(extExplicit), true);
  assert.equal(extExplicit.getAttribute('data-ag-ext-plugin'), '1');

  // 5d) Prism's own data-ag-owned modal with data-ag-ext-plugin="1" (e.g. lightbox) stays non-foreign & keeps attr
  const prismModal = doc.createElement('div', {
    attrs: { 'data-ag-owned': '1', 'data-ag-ext-plugin': '1', role: 'dialog' },
  });
  doc.body.appendChild(prismModal);
  assert.equal(guard.markPrismForeignStamp(prismModal), false);
  assert.equal(guard.isForeignPluginNode(prismModal), false);
  assert.equal(prismModal.getAttribute('data-ag-ext-plugin'), '1');
});

test('5e. ui-runtime syncPopupOverlayMirrors uses Prism self-stamp and cleans recycled overlays while preserving external stamps', () => {
  const { doc, guard, domBus, uiApi, mos, getRafCount } = createSandboxEnv({ withDomBus: true, withUiRuntime: true });
  try {
    const rootMo = mos.find((m) => m.connected && m.opts?.subtree === true);
    assert.ok(rootMo, 'ui-runtime must attach active subtree rootMo via domBus');
    assert.equal(domBus.isObserving(), true);
    assert.equal(domBus.isForeignCacheObserving(), true);

    // Verify ROOT_ATTR_FILTER includes all FOREIGN_OBSERVE_ATTRS and excludes style on subtree rootMo
    assert.equal(rootMo.opts.attributeFilter.includes('style'), false, 'subtree rootMo must NEVER watch style');
    for (const attr of guard.FOREIGN_OBSERVE_ATTRS) {
      assert.equal(
        rootMo.opts.attributeFilter.includes(attr),
        true,
        `ui-runtime-root attributeFilter must include ${attr}`
      );
    }

    const hostBox = doc.createElement('div');
    const foreignRoot = doc.createElement('div', { id: 'agy-theme-menu' });
    const recycledOv = doc.createElement('div', { className: 'agy-overlay', attrs: { role: 'menu' } });
    const directSyncMenu = doc.createElement('div', { attrs: { role: 'menu' } });
    const externalMenu = doc.createElement('div', { attrs: { role: 'menu', 'data-ag-ext-plugin': '1' } });
    const prismOwnedModal = doc.createElement('div', {
      attrs: { role: 'dialog', 'data-ag-owned': '1', 'data-ag-ext-plugin': '1' },
    });
    doc.body.appendChild(hostBox);
    doc.body.appendChild(foreignRoot);
    foreignRoot.appendChild(recycledOv);
    foreignRoot.appendChild(directSyncMenu);
    doc.body.appendChild(externalMenu);
    doc.body.appendChild(prismOwnedModal);

    uiApi.sync();
    assert.equal(recycledOv.getAttribute('data-ag-ext-plugin'), '1');
    assert.equal(guard.isPrismForeignStamped(recycledOv), true);
    assert.equal(directSyncMenu.getAttribute('data-ag-ext-plugin'), '1');
    assert.equal(guard.isPrismForeignStamped(directSyncMenu), true);
    assert.equal(externalMenu.getAttribute('data-ag-ext-plugin'), '1');
    assert.equal(guard.isPrismForeignStamped(externalMenu), false);
    assert.equal(prismOwnedModal.getAttribute('data-ag-ext-plugin'), '1');

    // Recycle recycledOv via domBus childList + recycle directSyncMenu straight into syncPopupOverlayMirrors
    hostBox.appendChild(recycledOv);
    rootMo.emit([{ type: 'childList', target: hostBox, addedNodes: [recycledOv], removedNodes: [] }]);
    hostBox.appendChild(directSyncMenu);
    guard.invalidateForeignCache();
    assert.equal(directSyncMenu.getAttribute('data-ag-ext-plugin'), '1', 'stamp still present prior to syncPopupOverlayMirrors');
    uiApi.sync();

    assert.equal(recycledOv.hasAttribute('data-ag-ext-plugin'), false, 'recycled overlay must lose Prism self-stamp');
    assert.equal(directSyncMenu.hasAttribute('data-ag-ext-plugin'), false, 'syncPopupOverlayMirrors itself must clean recycled Prism-stamped menu');
    assert.equal(guard.isForeignPluginNode(recycledOv), false);
    assert.equal(guard.isForeignPluginNode(directSyncMenu), false);
    assert.equal(externalMenu.getAttribute('data-ag-ext-plugin'), '1', 'external menu stamp must be preserved');
    assert.equal(prismOwnedModal.getAttribute('data-ag-ext-plugin'), '1', 'Prism own modal attr must be preserved');

    // Pure foreign identity attribute mutations on non-foreign nodes must NOT schedule false dirty syncs
    const syncsBefore = uiApi.getState().perf.syncCount;
    const rafsBefore = getRafCount();
    const benign = doc.createElement('div');
    doc.body.appendChild(benign);
    benign.id = 'plain-host-node';
    const epochBefore = guard.getCacheEpoch();
    rootMo.emit([{ type: 'attributes', target: benign, attributeName: 'id' }]);
    assert.equal(guard.getCacheEpoch(), epochBefore + 1, 'id attr mutation must still advance cache epoch');
    rootMo.emit([{ type: 'attributes', target: benign, attributeName: 'data-ag-pulse-bar' }]);
    assert.equal(guard.getCacheEpoch(), epochBefore + 2, 'authentic foreign attr mutation must advance cache epoch');
    assert.equal(uiApi.getState().perf.syncCount, syncsBefore, 'benign foreign-observe attrs must not trigger extra sync');
    assert.equal(getRafCount(), rafsBefore, 'benign foreign-observe attrs must not schedule rAF sync');
  } finally {
    uiApi?.destroy?.();
    domBus?.dispose?.(doc);
  }
});

test('6 & 8. dom-bus epoch invalidation: 0 invalidations on characterData, instant on childList/attributes, O(1) cache hits with 0 parent walks, and safe dispose/detached fallback', () => {
  const { doc, guard, domBus, mos } = createSandboxEnv({ withDomBus: true });
  try {
    // Initially no subscribers -> not observing -> cache untrusted
    assert.equal(domBus.isObserving(), false);
    assert.equal(domBus.isForeignCacheObserving(), false);

    // Subscribing root-attr-only (slots[1]) sets isObserving=true but isForeignCacheObserving=false
    const unsubRootAttr = domBus.subscribe('root-attr-only', () => {}, {
      observeOptions: { childList: false, subtree: false, attributes: true, attributeFilter: ['data-ag-cs-win-blur'] },
    });
    assert.equal(domBus.isObserving(), true);
    assert.equal(domBus.isForeignCacheObserving(), false);

    // Subscribing narrow attributeFilter (missing foreign attrs) keeps isForeignCacheObserving=false
    const unsubNarrow = domBus.subscribe('narrow-sub', () => {}, {
      observeOptions: { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] },
    });
    assert.equal(domBus.isForeignCacheObserving(), false);
    unsubNarrow();

    // Full subtree childList + attributes + characterData activates O(1) epoch cache
    const unsubSubtree = domBus.subscribe('full-subtree', () => {}, {
      observeOptions: { childList: true, subtree: true, attributes: true, characterData: true },
    });
    assert.equal(domBus.isObserving(), true);
    assert.equal(domBus.isForeignCacheObserving(), true);

    const rootMo = mos.find((m) => m.connected && m.opts?.subtree === true);
    const rootAttrMo = mos.find((m) => m.connected && m.opts?.subtree === false && m.target === doc.documentElement);
    assert.ok(rootMo && rootAttrMo);

    // Build 5-level DOM chain
    const lvl1 = doc.createElement('div');
    const lvl2 = doc.createElement('div');
    const lvl3 = doc.createElement('div');
    const lvl4 = doc.createElement('div');
    const leaf = doc.createElement('span');
    doc.body.appendChild(lvl1);
    lvl1.appendChild(lvl2);
    lvl2.appendChild(lvl3);
    lvl3.appendChild(lvl4);
    lvl4.appendChild(leaf);

    // First call populates epoch cache
    assert.equal(guard.isForeignPluginNode(leaf), false);
    assert.ok(leaf._getParentReadCount() > 0 && lvl4._getParentReadCount() > 0);

    // Reset parentElement read counters and verify 100 same-epoch calls do ZERO ancestor walks
    for (const n of [leaf, lvl4, lvl3, lvl2, lvl1]) n._resetParentReadCount();
    const epoch0 = guard.getCacheEpoch();
    for (let i = 0; i < 100; i++) {
      assert.equal(guard.isForeignPluginNode(leaf), false);
    }
    assert.equal(leaf._getParentReadCount(), 0, 'same-epoch cache hit must read leaf.parentElement 0 times');
    assert.equal(lvl4._getParentReadCount(), 0, 'same-epoch cache hit must read ancestor.parentElement 0 times');
    assert.equal(guard.getCacheEpoch(), epoch0);

    // 20 pure characterData streaming batches -> strictly 0 epoch invalidations & still 0 parent walks!
    const textTarget = { nodeType: 3, parentElement: leaf, parentNode: leaf };
    for (let i = 0; i < 20; i++) {
      rootMo.emit([{ type: 'characterData', target: textTarget }]);
    }
    assert.equal(guard.getCacheEpoch(), epoch0, 'pure characterData streaming batches must trigger 0 epoch invalidations');
    for (const n of [leaf, lvl4, lvl3, lvl2, lvl1]) n._resetParentReadCount();
    for (let i = 0; i < 50; i++) {
      assert.equal(guard.isForeignPluginNode(leaf), false);
    }
    assert.equal(leaf._getParentReadCount(), 0);
    assert.equal(lvl4._getParentReadCount(), 0);

    // Root-only <html> attribute toggle (slots[1]) -> 0 epoch invalidations
    rootAttrMo.emit([{ type: 'attributes', target: doc.documentElement, attributeName: 'data-ag-cs-win-blur' }]);
    assert.equal(guard.getCacheEpoch(), epoch0, 'root-only html attr toggle must not churn foreign cache epoch');

    // Attributes mutation on top ancestor -> immediate epoch invalidation + flip to true
    lvl1.id = 'agy-theme-switcher';
    rootMo.emit([{ type: 'attributes', target: lvl1, attributeName: 'id' }]);
    assert.equal(guard.getCacheEpoch(), epoch0 + 1);
    assert.equal(guard.isForeignPluginNode(leaf), true);
    assert.ok(leaf._getParentReadCount() > 0);

    // Repeat calls in new epoch hit O(1) cache again with 0 walks
    for (const n of [leaf, lvl4, lvl3, lvl2, lvl1]) n._resetParentReadCount();
    for (let i = 0; i < 50; i++) {
      assert.equal(guard.isForeignPluginNode(leaf), true);
    }
    assert.equal(leaf._getParentReadCount(), 0);
    assert.equal(lvl4._getParentReadCount(), 0);

    // childList reparenting mutation -> immediate epoch invalidation + flip back to false
    const cleanHost = doc.createElement('div');
    doc.body.appendChild(cleanHost);
    cleanHost.appendChild(lvl3);
    rootMo.emit([{ type: 'childList', target: cleanHost, addedNodes: [lvl3], removedNodes: [] }]);
    assert.equal(guard.getCacheEpoch(), epoch0 + 2);
    assert.equal(guard.isForeignPluginNode(leaf), false);

    // discardMutations() advances epoch on childList/attributes, NOT on characterData
    const epBeforeDiscard = guard.getCacheEpoch();
    rootMo.pending.push({ type: 'characterData', target: textTarget });
    domBus.discardMutations();
    assert.equal(guard.getCacheEpoch(), epBeforeDiscard, 'discardMutations(characterData) must not bump epoch');
    rootMo.pending.push({ type: 'childList', target: cleanHost, addedNodes: [], removedNodes: [] });
    domBus.discardMutations();
    assert.equal(guard.getCacheEpoch(), epBeforeDiscard + 1, 'discardMutations(childList) must bump epoch');

    // Detached node (isConnected === false) never trusts cross-call cache even while domBus observes
    const detached = doc.createElement('div');
    assert.equal(detached.isConnected, false);
    assert.equal(guard.isForeignPluginNode(detached), false);
    detached.setAttribute('data-ag-pulse-bar', 'true');
    assert.equal(guard.isForeignPluginNode(detached), true, 'detached node must compute live without stale cache');
    detached.removeAttribute('data-ag-pulse-bar');
    assert.equal(guard.isForeignPluginNode(detached), false);

    // dispose() invalidates cache, sets isObserving=false, and subsequent standalone mutations stay live
    const epBeforeDispose = guard.getCacheEpoch();
    unsubSubtree();
    unsubRootAttr();
    domBus.dispose(doc);
    assert.equal(domBus.isObserving(), false);
    assert.equal(domBus.isForeignCacheObserving(), false);
    assert.ok(guard.getCacheEpoch() > epBeforeDispose);

    cleanHost.setAttribute('data-ag-pulse-bar', 'true');
    assert.equal(guard.isForeignPluginNode(leaf), true, 'post-dispose standalone calls must remain live');
  } finally {
    domBus.dispose(doc);
  }
});

test('7. Dynamic provider .class and [attr] detection via G.__agPrismCompatProviders eliminates hardcoded 2-class blindspot', () => {
  const customProviders = [
    ...compat.buildGuardProvidersTable(),
    ['ctx', 'custom-future-ext', ['.custom-ext-widget', '[data-custom-ext-root="1"]'], [], []],
  ];
  const { doc, guard } = createSandboxEnv({ withDomBus: false, customProviders });

  // Custom .class provider detected dynamically without hardcoding
  const widget = doc.createElement('div', { className: 'foo custom-ext-widget bar' });
  const partialLookalike = doc.createElement('div', { className: 'my-custom-ext-widget-v2' });
  const gravityHud = doc.createElement('div', { className: '__gravitybox_hud_host__' });
  const customAttrEl = doc.createElement('div', { attrs: { 'data-custom-ext-root': '1' } });
  doc.body.appendChild(widget);
  doc.body.appendChild(partialLookalike);
  doc.body.appendChild(gravityHud);
  doc.body.appendChild(customAttrEl);

  assert.equal(guard.isForeignPluginNode(widget), true);
  assert.equal(guard.isForeignPluginNode(partialLookalike), false, 'substring lookalike class must not false-positive');
  assert.equal(guard.isForeignPluginNode(gravityHud), true);
  assert.equal(guard.isForeignPluginNode(customAttrEl), true);
  assert.equal(guard.AUTHENTIC_FOREIGN_ATTRS.includes('data-custom-ext-root'), true);
  assert.equal(guard.FOREIGN_OBSERVE_ATTRS.includes('data-custom-ext-root'), true);
  assert.equal(guard.FOREIGN_OBSERVE_ATTRS.includes('style'), false);

  // Also test className-only mock element without classList
  const classNameOnly = {
    nodeType: 1,
    tagName: 'DIV',
    className: 'custom-ext-widget',
    parentElement: doc.body,
    parentNode: doc.body,
    getAttribute: () => null,
    hasAttribute: () => false,
  };
  assert.equal(guard.isForeignPluginNode(classNameOnly), true);
});

test('8. Red-team F1-F5 regressions: syncSl reconnect drain, same-tick MO drain, unstamped ancestor stamp cleanup, isPrismOwn stale stamp clear, and body-only observer safety', async () => {
  const { doc, win, guard, domBus, mos } = createSandboxEnv({ withDomBus: true });
  try {
    // F3 (ATK-5): observeBody-only subscriber must NOT claim document-root foreign cache safety
    const unsubBody = domBus.subscribe('body-only', () => {}, {
      doc,
      win,
      observeBody: true,
      observeOptions: { childList: true, subtree: true, attributes: true, attributeFilter: [...guard.FOREIGN_OBSERVE_ATTRS] },
    });
    assert.equal(domBus.isForeignCacheObserving(), false, 'body-only observer must not blind <head>/<html> mutations');
    const headStyle = doc.createElement('style');
    doc.head.appendChild(headStyle);
    assert.equal(guard.isForeignPluginNode(headStyle), false);
    headStyle.id = 'ag-claude-style-theme-vars';
    assert.equal(guard.isForeignPluginNode(headStyle), true, '<head> mutation must stay live under body-only observer');
    unsubBody();

    // Activate full documentElement root observer
    const delivered = [];
    const unsubRoot = domBus.subscribe(
      'root-sub',
      (muts) => {
        delivered.push(...muts);
      },
      {
        doc,
        win,
        priority: 'high',
        observeOptions: {
          childList: true,
          subtree: true,
          attributes: true,
          characterData: true,
          attributeFilter: [...guard.FOREIGN_OBSERVE_ATTRS],
        },
      }
    );
    assert.equal(domBus.isForeignCacheObserving(), true);
    const rootMo1 = mos.find((m) => m.connected && m.opts?.subtree === true);
    assert.ok(rootMo1);

    // F1 (ATK-1): syncSl reconnect must drain pending records AND invalidate foreign cache epoch
    const p1 = doc.createElement('div');
    const c1 = doc.createElement('button');
    p1.appendChild(c1);
    doc.body.appendChild(p1);
    assert.equal(guard.isForeignPluginNode(c1), false);
    const epBeforeReconnect = guard.getCacheEpoch();
    p1.id = 'antigravity-quota-widget';
    rootMo1.pending.push({ type: 'attributes', target: p1, attributeName: 'id' });
    const unsubExtra = domBus.subscribe('extra-attr', () => {}, {
      doc,
      win,
      observeOptions: { childList: true, subtree: true, attributes: true, attributeFilter: ['data-extra-test-attr'] },
    });
    assert.ok(guard.getCacheEpoch() > epBeforeReconnect, 'syncSl reconnect must bump foreign cache epoch');
    assert.equal(guard.isForeignPluginNode(c1), true, 'reconnected observer must not leave stale false cache');
    await Promise.resolve();
    await Promise.resolve();
    assert.ok(
      delivered.some((r) => r.target === p1 && r.attributeName === 'id'),
      'syncSl reconnect must replay pending pre-disconnect records to subscribers'
    );
    unsubExtra();

    // F5 (ATK-2): same-tick queued MO records drained synchronously on cache read without losing delivery
    const rootMo2 = mos.find((m) => m.connected && m.opts?.subtree === true);
    const p2 = doc.createElement('div');
    const c2 = doc.createElement('span');
    p2.appendChild(c2);
    doc.body.appendChild(p2);
    assert.equal(guard.isForeignPluginNode(c2), false);
    p2.setAttribute('data-ag-pulse-bar', 'true');
    rootMo2.pending.push({ type: 'attributes', target: p2, attributeName: 'data-ag-pulse-bar' });
    assert.equal(guard.isForeignPluginNode(c2), true, 'same-tick attribute mutation must invalidate cache immediately');
    await Promise.resolve();
    await Promise.resolve();
    assert.ok(
      delivered.some((r) => r.target === p2 && r.attributeName === 'data-ag-pulse-bar'),
      'drainPendingForeignEpoch must replay drained records to subscribers on microtask'
    );

    // Pure characterData queued in pending must NOT bump cache epoch or cause parent walks
    const epBeforeCd = guard.getCacheEpoch();
    c2._resetParentReadCount();
    p2._resetParentReadCount();
    rootMo2.pending.push({ type: 'characterData', target: { nodeType: 3, parentElement: c2, parentNode: c2 } });
    assert.equal(guard.isForeignPluginNode(c2), true);
    assert.equal(guard.getCacheEpoch(), epBeforeCd, 'queued characterData must not invalidate foreign cache epoch');
    assert.equal(c2._getParentReadCount(), 0, 'characterData drain must keep O(1) cache hit');
    await Promise.resolve();
    await Promise.resolve();

    // discardMutations() cancels pending drained replay cleanly
    const delCountBefore = delivered.length;
    rootMo2.pending.push({ type: 'attributes', target: p2, attributeName: 'class' });
    domBus.drainPendingForeignEpoch();
    domBus.discardMutations();
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(delivered.length, delCountBefore, 'discardMutations must cancel queued drained replay');

    // F2 (ATK-3A & ATK-3B): unstamped parent losing foreign id & unmarked wrapper moving to host clear child Prism stamps
    const cont = doc.createElement('div', { id: 'antigravity-quota-widget' });
    const menuA = doc.createElement('div', { attrs: { role: 'menu' } });
    cont.appendChild(menuA);
    doc.body.appendChild(cont);
    guard.markPrismForeignStamp(menuA);
    assert.equal(guard.isPrismForeignStamped(cont), false);
    assert.equal(menuA.getAttribute('data-ag-ext-plugin'), '1');
    cont.removeAttribute('id');
    guard.invalidateForeignCache();
    guard.stampForeignMutation({ type: 'attributes', target: cont, attributeName: 'id' });
    assert.equal(menuA.getAttribute('data-ag-ext-plugin'), null, 'ATK-3A: unstamped parent attr loss must clear child Prism stamp');

    const extBox = doc.createElement('div', { id: 'antigravity-quota-widget' });
    const wrapper = doc.createElement('div');
    const menuB = doc.createElement('div', { attrs: { role: 'menu' } });
    wrapper.appendChild(menuB);
    extBox.appendChild(wrapper);
    doc.body.appendChild(extBox);
    guard.markPrismForeignStamp(menuB);
    const hostBox = doc.createElement('div');
    doc.body.appendChild(hostBox);
    hostBox.appendChild(wrapper);
    guard.invalidateForeignCache();
    guard.stampForeignMutation({ type: 'childList', target: hostBox, addedNodes: [wrapper], removedNodes: [] });
    assert.equal(menuB.getAttribute('data-ag-ext-plugin'), null, 'ATK-3B: moving unmarked wrapper to host must clear child Prism stamp');

    // F4 (ATK-4A): Prism-stamped node gaining data-ag-owned="1" cleans stale self-stamp while keeping intentional dual-stamped modals
    const reused = doc.createElement('div');
    doc.body.appendChild(reused);
    guard.markPrismForeignStamp(reused);
    reused.setAttribute('data-ag-owned', '1');
    assert.equal(guard.isForeignPluginNode(reused), false);
    assert.equal(reused.getAttribute('data-ag-ext-plugin'), null, 'ATK-4A: stale Prism self-stamp must clear on isPrismOwn');
    assert.equal(guard.isPrismForeignStamped(reused), false);

    const dualModal = doc.createElement('div', { attrs: { 'data-ag-owned': '1', 'data-ag-ext-plugin': '1' } });
    doc.body.appendChild(dualModal);
    assert.equal(guard.isForeignPluginNode(dualModal), false);
    assert.equal(dualModal.getAttribute('data-ag-ext-plugin'), '1', 'ATK-4B: intentional dual-stamped Prism modal stays intact');

    unsubRoot();
  } finally {
    domBus.dispose(doc);
  }
});
