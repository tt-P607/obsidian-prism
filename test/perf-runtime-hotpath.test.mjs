// 运行期 300Hz 纯 A 类热路径回归单测（#189/PR #193 JS 解耦、MRI Top 1/2/5/6、PR #153/#180/#188/#192）
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { readUiRuntimeSource } from './helpers/read-ui-runtime.mjs';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const domBusMod = require(path.join(ROOT, 'src', 'runtime', 'dom-bus.js'));
const rippleCore = require(path.join(ROOT, 'ripple-core.js'));
const { createHomeRippleController } = require(path.join(ROOT, 'home-ripple-host.js'));
const { createPrismRimCanvasController } = require(path.join(ROOT, 'prism-rim-canvas.js'));
require(path.join(ROOT, 'conv-aura.js'));
const { createConvAuraController } = globalThis.__agPrismConvAura;
const { createHostEnhancerController } = require(path.join(ROOT, 'host-workbench-enhancer.js'));
const hostI18nRuntime = require(path.join(ROOT, 'vendor', 'host-i18n', 'host-i18n-runtime.js'));
const { REMOVE_EXPRESSION } = require(path.join(ROOT, 'src', 'channels', 'teardown.cjs'));

function createLiteDom() {
  const matchSimple = (el, seg) => {
    let s = seg.trim();
    if (!s || el.nodeType !== 1) return false;
    const tm = /^[a-zA-Z0-9-]+/.exec(s);
    if (tm) {
      if (el.tagName !== tm[0].toUpperCase()) return false;
      s = s.slice(tm[0].length);
    }
    while (s) {
      if (s[0] === '.') {
        const m = /^\.([a-zA-Z0-9_\\[\]-]+)/.exec(s);
        if (!m) return false;
        const cls = m[1].replace(/\\/g, '');
        if (!el.classList.contains(cls)) return false;
        s = s.slice(m[0].length);
      } else if (s[0] === '#') {
        const m = /^#([a-zA-Z0-9_-]+)/.exec(s);
        if (!m || el.id !== m[1]) return false;
        s = s.slice(m[0].length);
      } else if (s[0] === '[') {
        const m = /^\[([a-zA-Z0-9_-]+)(?:=(?:"([^"]*)"|'([^']*)'|([^\]]*)))?\]/.exec(s);
        if (!m) return false;
        const [, k, v1, v2, v3] = m;
        const val = v1 ?? v2 ?? v3;
        if (val === undefined) { if (!el.hasAttribute(k)) return false; }
        else if (el.getAttribute(k) !== val) return false;
        s = s.slice(m[0].length);
      } else if (s.startsWith(':not(')) {
        const end = s.indexOf(')');
        if (end < 0) return false;
        const inner = s.slice(5, end);
        if (matchSimple(el, inner)) return false;
        s = s.slice(end + 1);
      } else {
        return false;
      }
    }
    return true;
  };
  const matchChain = (el, chain) => {
    const parts = chain.trim().split(/\s*>\s*/);
    const matchDesc = (node, part) => {
      const segs = part.trim().split(/\s+/);
      if (!matchSimple(node, segs[segs.length - 1])) return false;
      let cur = node.parentElement;
      for (let i = segs.length - 2; i >= 0; i--) {
        let ok = false;
        while (cur) { if (matchSimple(cur, segs[i])) { ok = true; cur = cur.parentElement; break; } cur = cur.parentElement; }
        if (!ok) return false;
      }
      return true;
    };
    if (!matchDesc(el, parts[parts.length - 1])) return false;
    let cur = el.parentElement;
    for (let i = parts.length - 2; i >= 0; i--) {
      if (!cur || !matchDesc(cur, parts[i])) return false;
      cur = cur.parentElement;
    }
    return true;
  };
  const matchesSel = (el, sel) => String(sel || '').split(',').some((p) => p.trim() && matchChain(el, p));
  const listenersOf = new WeakMap();
  const mkNode = (nodeType, tag = '') => {
    const attrs = new Map(), cls = new Set(), evMap = new Map();
    const styleMap = new Map();
    const n = {
      nodeType,
      tagName: tag.toUpperCase(),
      nodeValue: '',
      childNodes: [],
      parentNode: null,
      ownerDocument: null,
      hidden: false,
      clientWidth: 800,
      clientHeight: 600,
      scrollWidth: 800,
      scrollHeight: 600,
      scrollTop: 0,
      dataset: new Proxy({}, {
        get: (_, k) => attrs.get('data-' + String(k).replace(/[A-Z]/g, (m) => '-' + m.toLowerCase())),
        set: (_, k, v) => { attrs.set('data-' + String(k).replace(/[A-Z]/g, (m) => '-' + m.toLowerCase()), String(v)); return true; },
      }),
      style: new Proxy({}, {
        get: (_, k) => {
          if (k === 'setProperty') return (pk, pv) => styleMap.set(String(pk), String(pv));
          if (k === 'getPropertyValue') return (pk) => styleMap.get(String(pk)) || '';
          if (k === 'removeProperty') return (pk) => styleMap.delete(String(pk));
          return styleMap.get(String(k)) || '';
        },
        set: (_, k, v) => { styleMap.set(String(k), String(v)); return true; },
      }),
      classList: {
        add: (...cs) => { cs.forEach((c) => c && cls.add(c)); attrs.set('class', [...cls].join(' ')); },
        remove: (...cs) => { cs.forEach((c) => cls.delete(c)); attrs.set('class', [...cls].join(' ')); },
        contains: (c) => cls.has(c),
      },
      get parentElement() { return n.parentNode?.nodeType === 1 ? n.parentNode : null; },
      get children() { return n.childNodes.filter((c) => c.nodeType === 1); },
      get firstChild() { return n.childNodes[0] || null; },
      get firstElementChild() { return n.children[0] || null; },
      get lastElementChild() { const ch = n.children; return ch[ch.length - 1] || null; },
      get nextSibling() { const a = n.parentNode?.childNodes; const i = a ? a.indexOf(n) : -1; return i >= 0 ? a[i + 1] || null : null; },
      get nextElementSibling() { let c = n.nextSibling; while (c && c.nodeType !== 1) c = c.nextSibling; return c || null; },
      get previousElementSibling() { const ch = n.parentElement?.children; const i = ch ? ch.indexOf(n) : -1; return i > 0 ? ch[i - 1] : null; },
      get isConnected() { let c = n; while (c) { if (c === doc.documentElement) return true; c = c.parentNode; } return false; },
      get id() { return attrs.get('id') || ''; },
      set id(v) { attrs.set('id', String(v || '')); },
      get className() { return attrs.get('class') || ''; },
      set className(v) { cls.clear(); String(v || '').split(/\s+/).filter(Boolean).forEach((c) => cls.add(c)); attrs.set('class', [...cls].join(' ')); },
      get textContent() {
        if (n.nodeType === 3) return n.nodeValue;
        return n.childNodes.map((c) => c.textContent).join('');
      },
      set textContent(v) {
        if (n.nodeType === 3) { n.nodeValue = String(v ?? ''); return; }
        n.childNodes.length = 0;
        if (v) { const t = doc.createTextNode(String(v)); t.parentNode = n; n.childNodes.push(t); }
      },
      getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
      setAttribute: (k, v) => {
        attrs.set(k, String(v));
        if (k === 'class') { cls.clear(); String(v).split(/\s+/).filter(Boolean).forEach((c) => cls.add(c)); }
      },
      removeAttribute: (k) => { attrs.delete(k); if (k === 'class') cls.clear(); },
      hasAttribute: (k) => attrs.has(k),
      matches: (sel) => matchesSel(n, sel),
      closest: (sel) => { let c = n; while (c && c.nodeType === 1) { if (matchesSel(c, sel)) return c; c = c.parentElement; } return null; },
      contains: (other) => { let c = other; while (c) { if (c === n) return true; c = c.parentNode; } return false; },
      appendChild: (c) => {
        if (c.parentNode) { const i = c.parentNode.childNodes.indexOf(c); if (i >= 0) c.parentNode.childNodes.splice(i, 1); }
        c.parentNode = n; c.ownerDocument = doc; n.childNodes.push(c); return c;
      },
      insertBefore: (c, ref) => {
        if (c.parentNode) { const i = c.parentNode.childNodes.indexOf(c); if (i >= 0) c.parentNode.childNodes.splice(i, 1); }
        c.parentNode = n; c.ownerDocument = doc;
        const idx = ref ? n.childNodes.indexOf(ref) : -1;
        if (idx >= 0) n.childNodes.splice(idx, 0, c); else n.childNodes.push(c);
        return c;
      },
      removeChild: (c) => { const i = n.childNodes.indexOf(c); if (i >= 0) n.childNodes.splice(i, 1); c.parentNode = null; return c; },
      remove: () => { if (n.parentNode) n.parentNode.removeChild(n); },
      querySelectorAll: (sel) => {
        const out = [];
        const walk = (p) => { for (const c of p.childNodes) { if (c.nodeType === 1) { if (matchesSel(c, sel)) out.push(c); walk(c); } } };
        walk(n);
        return out;
      },
      querySelector: (sel) => n.querySelectorAll(sel)[0] || null,
      getBoundingClientRect: () => ({ left: 0, top: 0, width: n.clientWidth, height: n.clientHeight, right: n.clientWidth, bottom: n.clientHeight }),
      addEventListener: (t, fn) => { if (!evMap.has(t)) evMap.set(t, new Set()); evMap.get(t).add(fn); },
      removeEventListener: (t, fn) => { evMap.get(t)?.delete(fn); },
      dispatchEvent: (ev) => {
        const e = { target: n, preventDefault() {}, stopPropagation() {}, ...ev };
        for (const fn of [...(evMap.get(e.type) || [])]) fn(e);
      },
    };
    listenersOf.set(n, evMap);
    return n;
  };
  const docEv = new Map();
  const doc = {
    hidden: false,
    readyState: 'complete',
    activeElement: null,
    documentElement: null,
    head: null,
    body: null,
    createElement: (tag) => { const e = mkNode(1, tag); e.ownerDocument = doc; return e; },
    createTextNode: (txt) => { const t = mkNode(3, ''); t.nodeValue = String(txt ?? ''); t.ownerDocument = doc; return t; },
    getElementById: (id) => doc.documentElement.querySelector(`#${id}`),
    querySelector: (sel) => doc.documentElement.querySelector(sel),
    querySelectorAll: (sel) => doc.documentElement.querySelectorAll(sel),
    hasFocus: () => true,
    addEventListener: (t, fn) => { if (!docEv.has(t)) docEv.set(t, new Set()); docEv.get(t).add(fn); },
    removeEventListener: (t, fn) => { docEv.get(t)?.delete(fn); },
    dispatchEvent: (ev) => {
      const e = { preventDefault() {}, stopPropagation() {}, ...ev };
      for (const fn of [...(docEv.get(e.type) || [])]) fn(e);
    },
    _listeners: docEv,
  };
  doc.documentElement = mkNode(1, 'html');
  doc.documentElement.ownerDocument = doc;
  doc.head = doc.createElement('head');
  doc.body = doc.createElement('body');
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);
  return { doc, listenersOf };
}

test('1. #189/PR #193 JS 解耦：data-ag-cs-blur-p 仅在 performance/eco 挂、叶子 data-ag-cs-rz、sanitizeAlertCss 零 :has(*) 与 teardown 覆盖', () => {
  const { doc } = createLiteDom();
  const winEv = new Map();
  const moInst = [];
  class FakeMO {
    constructor(cb) { this.cb = cb; this.connected = false; moInst.push(this); }
    observe() { this.connected = true; }
    disconnect() { this.connected = false; }
    takeRecords() { return []; }
  }
  let now = 1000;
  const timers = new Map();
  let nextTid = 1;
  const rafs = [];
  const win = {
    document: doc,
    location: { href: 'vscode-file://host/workbench.html' },
    devicePixelRatio: 1,
    MutationObserver: FakeMO,
    ResizeObserver: class { observe() {} unobserve() {} disconnect() {} },
    IntersectionObserver: class { observe() {} unobserve() {} disconnect() {} },
    performance: { now: () => now },
    getComputedStyle: () => ({ getPropertyValue: () => '', backgroundColor: 'rgb(18, 18, 22)', color: 'rgb(235, 235, 240)' }),
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    requestAnimationFrame: (cb) => { rafs.push(cb); return rafs.length; },
    cancelAnimationFrame: () => {},
    setTimeout: (fn, ms) => { const id = nextTid++; timers.set(id, { fn, at: now + (ms || 0) }); return id; },
    clearTimeout: (id) => { timers.delete(id); },
    addEventListener: (t, fn) => { if (!winEv.has(t)) winEv.set(t, new Set()); winEv.get(t).add(fn); },
    removeEventListener: (t, fn) => { winEv.get(t)?.delete(fn); },
    dispatchEvent: (ev) => { for (const fn of [...(winEv.get(ev.type) || [])]) fn(ev); },
  };
  win.window = win;
  win.globalThis = win;
  win.__agPrismBootConfig = { theme: 'dark', performanceMode: 'balanced', motionLevel: 'full' };

  // 含 remark-github-blockquote-alert/alert.css 与 :has(> thead) / > * 的宿主内联 <style>（无 id）
  const rawHostStyle = doc.createElement('style');
  rawHostStyle.textContent = '/* remark-github-blockquote-alert/alert.css */ table.md-table-el:not(:has(> thead)) tr:first-child > * { font-weight: 600; }';
  doc.body.appendChild(rawHostStyle);

  const conv = doc.createElement('div');
  conv.setAttribute('data-testid', 'conversation-view');
  const tNoHead = doc.createElement('table');
  tNoHead.className = 'md-table-el';
  const tb1 = doc.createElement('tbody');
  tNoHead.appendChild(tb1);
  const tWithHead = doc.createElement('table');
  tWithHead.className = 'md-table-el';
  tWithHead.appendChild(doc.createElement('thead'));
  conv.appendChild(tNoHead);
  conv.appendChild(tWithHead);
  const footer = doc.createElement('div');
  footer.className = 'agy-composer-footer';
  const fBtn = doc.createElement('button');
  const fSpan = doc.createElement('span');
  fBtn.appendChild(fSpan);
  footer.appendChild(fBtn);
  const splitter = doc.createElement('div');
  splitter.setAttribute('data-testid', 'tiling-splitter');
  const vp = doc.createElement('div');
  vp.setAttribute('data-testid', 'autoscroll-viewport');
  const tblHost = doc.createElement('div');
  tblHost.className = 'md-table-host';
  vp.appendChild(tblHost);
  conv.appendChild(vp);
  conv.appendChild(footer);
  conv.appendChild(splitter);
  doc.body.appendChild(conv);

  const uiCode = readUiRuntimeSource();
  vm.runInNewContext(uiCode, {
    window: win, document: doc, globalThis: win, self: win, location: win.location,
    MutationObserver: FakeMO, ResizeObserver: win.ResizeObserver, IntersectionObserver: win.IntersectionObserver,
    performance: win.performance, getComputedStyle: win.getComputedStyle, matchMedia: win.matchMedia,
    requestAnimationFrame: win.requestAnimationFrame, cancelAnimationFrame: win.cancelAnimationFrame,
    setTimeout: win.setTimeout, clearTimeout: win.clearTimeout,
    setInterval: () => 1, clearInterval: () => {}, console,
  });
  assert.equal(typeof win.__agCsUiMain, 'function', 'ui-runtime 应注册 __agCsUiMain');
  win.__agCsUiMain({ theme: 'dark', performanceMode: 'balanced', motionLevel: 'full' });
  while (rafs.length) rafs.shift()(now);
  for (const [id, t] of [...timers.entries()]) { timers.delete(id); t.fn(); }
  win.__agPrism?.sync?.();
  while (rafs.length) rafs.shift()(now);

  // 1) sanitizeAlertCss 必须清零 :has(> thead) 与 > *，且表格打标精准
  const alertStyle = doc.getElementById('ag-prism-host-alert-css');
  assert.ok(alertStyle, 'syncHostTurbo 应合并生成 #ag-prism-host-alert-css 单例');
  assert.ok(!alertStyle.textContent.includes(':has('), 'sanitizeAlertCss 必须清除 :has(');
  assert.ok(!alertStyle.textContent.includes('> *'), 'sanitizeAlertCss 必须清除 > * 通配符');
  assert.ok(alertStyle.textContent.includes('[data-ag-no-thead="1"]'), '应改写为 data-ag-no-thead 属性选择器');
  assert.ok(alertStyle.textContent.includes('tr:first-child>:is(th,td)'), '应改写为精确 tr:first-child>:is(th,td)');
  assert.equal(tNoHead.getAttribute('data-ag-no-thead'), '1', '无 thead 表格应打 data-ag-no-thead="1"');
  assert.equal(tWithHead.hasAttribute('data-ag-no-thead'), false, '有 thead 表格不应打 data-ag-no-thead');

  // 2) balanced 档切窗失焦：保留 data-ag-cs-win-blur="1"，但绝不挂 data-ag-cs-blur-p（0 全页重算）
  const html = doc.documentElement;
  let winFocused = true;
  doc.hasFocus = () => winFocused;
  const flushTimers = () => { for (const [id, t] of [...timers.entries()]) { timers.delete(id); t.fn(); } };
  winFocused = false;
  win.dispatchEvent({ type: 'blur' });
  flushTimers();
  assert.equal(html.getAttribute('data-ag-cs-win-blur'), '1');
  assert.equal(html.hasAttribute('data-ag-cs-blur-p'), false, 'balanced 档失焦不得挂 data-ag-cs-blur-p');

  // 3) 切到 performance 档：失焦时立刻挂上 data-ag-cs-blur-p="1"，聚焦后立即移除
  win.__agPrism.refreshConfig({ theme: 'dark', performanceMode: 'performance', motionLevel: 'full' });
  flushTimers();
  assert.equal(html.getAttribute('data-ag-cs-blur-p'), '1', 'performance 档失焦应挂 data-ag-cs-blur-p="1"');
  winFocused = true;
  win.dispatchEvent({ type: 'focus' });
  flushTimers();
  assert.equal(html.hasAttribute('data-ag-cs-blur-p'), false, '聚焦后应清除 data-ag-cs-blur-p');

  // 4) 行为级校验：叶子 data-ag-cs-rz 生命周期 + !chg 零 rAF 短路 + teardown.cjs 清理全覆盖
  const rafsBeforeUnchanged = rafs.length;
  win.__agPrism.sync();
  assert.equal(rafs.length, rafsBeforeUnchanged, 'Unchanged bleed viewport (!chg) must skip scheduling a bleed rAF');

  doc.dispatchEvent({ type: 'pointerdown', target: splitter, pointerId: 1, buttons: 1 });
  assert.equal(html.getAttribute('data-ag-cs-resizing'), '1', 'Dragging splitter must stamp data-ag-cs-resizing on <html>');
  assert.equal(footer.getAttribute('data-ag-cs-rz'), '1', 'Resizing must stamp leaf data-ag-cs-rz on composer footer');
  assert.equal(fBtn.getAttribute('data-ag-cs-rz'), '1', 'Resizing must stamp leaf data-ag-cs-rz on footer button');
  assert.equal(fSpan.getAttribute('data-ag-cs-rz'), '1', 'Resizing must stamp leaf data-ag-cs-rz on footer button span');
  win.dispatchEvent({ type: 'pointerup', target: splitter, pointerId: 1 });
  flushTimers();
  assert.equal(html.hasAttribute('data-ag-cs-resizing'), false, 'Finishing resize must clear data-ag-cs-resizing');
  assert.equal(footer.hasAttribute('data-ag-cs-rz'), false, 'Finishing resize must clear data-ag-cs-rz');
  assert.equal(fSpan.hasAttribute('data-ag-cs-rz'), false, 'Finishing resize must clear leaf span data-ag-cs-rz');

  const rmExpr = REMOVE_EXPRESSION;
  assert.ok(rmExpr.includes('data-ag-cs-blur-p'), 'teardown 必须清理 data-ag-cs-blur-p');
  assert.ok(rmExpr.includes('data-ag-cs-rz'), 'teardown 必须清理 data-ag-cs-rz');
  assert.ok(rmExpr.includes('data-ag-no-thead'), 'teardown 必须清理 data-ag-no-thead');

  win.__agPrism.destroy();
  assert.equal(html.hasAttribute('data-ag-cs-blur-p'), false);
});

test('2. MRI Top 5 & Top 1 (host-workbench-enhancer): data-ag-overview-running 隐藏/断连精确回收 & navRail 悬停去重与 Base UI O(1) 缓存', () => {
  const { doc } = createLiteDom();
  let now = 5000;
  let railQsaCount = 0;
  const win = {
    document: doc,
    performance: { now: () => now },
    getComputedStyle: () => ({ getPropertyValue: () => '', display: 'block', visibility: 'visible', opacity: '1' }),
    addEventListener() {},
    removeEventListener() {},
  };
  const conv = doc.createElement('div');
  conv.setAttribute('data-testid', 'conversation-view');
  const ovShell = doc.createElement('div');
  ovShell.setAttribute('data-ag-cs-overview-shell', '1');
  const ovPanel = doc.createElement('div');
  ovPanel.setAttribute('data-testid', 'overview-panel');
  const spinner = doc.createElement('span');
  spinner.setAttribute('data-testid', 'status-loading-spinner');
  ovPanel.appendChild(spinner);
  ovShell.appendChild(ovPanel);
  conv.appendChild(ovShell);

  const rail = doc.createElement('div');
  rail.setAttribute('data-testid', 'conversation-navigator');
  const dot = doc.createElement('button');
  dot.setAttribute('data-testid', 'conversation-navigator-turn');
  dot.setAttribute('data-base-ui-tooltip-trigger', '');
  rail.appendChild(dot);
  for (let i = 2; i <= 4; i++) {
    const d = doc.createElement('button');
    d.setAttribute('data-testid', 'conversation-navigator-turn');
    rail.appendChild(d);
  }
  conv.appendChild(rail);
  doc.body.appendChild(conv);

  const origRailQs = rail.querySelector.bind(rail);
  rail.querySelector = (sel) => {
    if (String(sel).includes('data-base-ui-tooltip-trigger')) railQsaCount++;
    return origRailQs(sel);
  };

  const ctl = createHostEnhancerController({
    doc,
    win,
    getConfig: () => ({ language: 'en' }),
    isDarkTheme: () => true,
    isDestroyed: () => false,
    runGuardedMut: (fn) => fn(),
  });

  // 1) overview-panel 可见且有 spinner -> 挂 data-ag-overview-running="1"
  ctl.sync({ force: true });
  assert.equal(ovShell.getAttribute('data-ag-overview-running'), '1');

  // 2) overview-panel 隐藏 (hidden=true) -> 精确回收 data-ag-overview-running
  ovPanel.hidden = true;
  ctl.sync({ force: true });
  assert.equal(ovShell.hasAttribute('data-ag-overview-running'), false, 'overview-panel hidden=true 必须回收 data-ag-overview-running');

  // 3) 恢复可见后再通过 display:none 收起 -> 再次精确回收
  ovPanel.hidden = false;
  ctl.sync({ force: true });
  assert.equal(ovShell.getAttribute('data-ag-overview-running'), '1');
  ovPanel.style.display = 'none';
  ctl.sync({ force: true });
  assert.equal(ovShell.hasAttribute('data-ag-overview-running'), false, 'overview-panel display:none 必须回收 data-ag-overview-running');

  // 4) navRail 同目标 pointerenter + pointerover 60ms 内去重合并，且 O(1) 缓存命中避免重复 QSA
  railQsaCount = 0;
  rail.dispatchEvent({ type: 'pointerenter', target: rail });
  rail.dispatchEvent({ type: 'pointerover', target: rail });
  now += 30;
  rail.dispatchEvent({ type: 'pointerover', target: rail });
  assert.equal(railQsaCount, 1, '同目标 pointerenter/pointerover 60ms 内合并去重，Base UI 探测仅查 1 次');

  // 5) 移除 Base UI 属性后 O(1) 感知缓存失效并打开 legacy outline
  dot.removeAttribute('data-base-ui-tooltip-trigger');
  now += 40;
  rail.dispatchEvent({ type: 'pointerenter', target: dot });
  const pop = doc.querySelector('.ag-cs-nav-outline-popover');
  assert.ok(pop && !pop.hidden, '移除 Base UI 属性后必须立即失效缓存并打开 legacy 悬浮大纲');

  ctl.destroy();
});

test('3. MRI Top 1 (host-i18n-runtime): 重复悬停 WeakMap 去重 0 disconnect/0 QSA、静默新浮层脏门控唤醒与 rAF 批合并', () => {
  const { doc } = createLiteDom();
  let now = 10000;
  let disconnectCalls = 0, floatQsaCalls = 0;
  const timers = new Map();
  let nextTid = 1;
  const rafs = [];
  const obsList = [];
  class FakeMO {
    constructor(cb) { this.cb = cb; this.connected = false; obsList.push(this); }
    observe() { this.connected = true; }
    disconnect() { disconnectCalls++; this.connected = false; }
    takeRecords() { return []; }
  }
  const origQsa = doc.querySelectorAll.bind(doc);
  doc.querySelectorAll = (sel) => {
    if (String(sel).includes('[role="tooltip"]') && String(sel).includes('.monaco-hover')) floatQsaCalls++;
    return origQsa(sel);
  };
  const win = {
    document: doc,
    MutationObserver: FakeMO,
    addEventListener() {},
    removeEventListener() {},
  };
  const btn1 = doc.createElement('button');
  btn1.textContent = 'Save';
  const btn2 = doc.createElement('button');
  btn2.textContent = 'Copy';
  const btn3 = doc.createElement('button');
  btn3.textContent = 'Open';
  const btn4 = doc.createElement('button');
  btn4.textContent = 'Delete';
  doc.body.appendChild(btn1);
  doc.body.appendChild(btn2);
  doc.body.appendChild(btn3);
  doc.body.appendChild(btn4);

  const advance = (ms) => {
    now += ms;
    for (const [id, t] of [...timers.entries()]) {
      if (t.at <= now) { timers.delete(id); t.fn(); }
    }
  };
  const flushRaf = () => { while (rafs.length) rafs.shift()(); };

  const inst = hostI18nRuntime.mountHostI18n({
    root: win,
    doc,
    mode: 'on',
    dict: { exact: { Save: '保存', Copy: '复制', Open: '打开', Delete: '删除' }, patterns: [] },
    MutationObserver: FakeMO,
    nowFn: () => now,
    setTimeoutFn: (fn, ms) => { const id = nextTid++; timers.set(id, { fn, at: now + (ms || 0) }); return id; },
    clearTimeoutFn: (id) => { timers.delete(id); },
    rafFn: (cb) => { rafs.push(cb); return rafs.length; },
    cancelRafFn: () => {},
  });

  // 首次悬停 btn1：执行 1 次 leading target scan 并写入 hoverClean
  advance(200);
  disconnectCalls = 0; floatQsaCalls = 0;
  doc.dispatchEvent({ type: 'pointerenter', target: btn1 });
  assert.equal(disconnectCalls, 1, '首次悬停执行 1 次 leading scan');
  advance(100);
  assert.equal(floatQsaCalls, 0);

  // 重复悬停同一个已干净的 btn1（间隔 > 60ms，DOM 未变）：0 disconnect、0 QSA、0 新定时器！
  disconnectCalls = 0; floatQsaCalls = 0;
  for (let i = 0; i < 8; i++) {
    advance(200);
    doc.dispatchEvent({ type: 'pointerenter', target: btn1 });
  }
  assert.equal(disconnectCalls, 0, 'DOM 未变更时重复悬停已干净按钮必须 0 disconnectObserver');
  assert.equal(floatQsaCalls, 0, 'DOM 未变更时重复悬停必须 0 全页浮层 QSA');
  assert.equal(timers.size, 0, 'DOM 未变更重复悬停不应创建冗余 hoverScanTimer');

  // 先用 btn2 触发一次 leading 扫（更新 lastHoverTime=now），随后 10ms 内连续扫过 btn3、btn4（elapsed < 120）：rAF 批合并为 1 次扫描
  doc.dispatchEvent({ type: 'pointerenter', target: btn2 });
  disconnectCalls = 0;
  rafs.length = 0;
  advance(10);
  doc.dispatchEvent({ type: 'pointerenter', target: btn3 });
  advance(10);
  doc.dispatchEvent({ type: 'pointerenter', target: btn4 });
  assert.equal(disconnectCalls, 0, '120ms 窗口内高频悬停不应同步打断主线程');
  assert.equal(rafs.length, 1, '连续高频悬停应合并到单次 rAF');
  flushRaf();
  assert.equal(disconnectCalls, 1, 'rAF 批合并后仅执行 1 次目标扫描');

  // 静默往 body 末尾插入新 tooltip（绕过 MO）-> 脏门控自动失效并翻译
  const tip = doc.createElement('div');
  tip.setAttribute('role', 'tooltip');
  tip.textContent = 'Delete';
  doc.body.childNodes.push(tip);
  tip.parentNode = doc.body;
  advance(200);
  doc.dispatchEvent({ type: 'pointerenter', target: btn1 });
  advance(120);
  assert.equal(tip.textContent, '删除', 'body 末尾静默新浮层必须穿透脏门控并正确翻译');

  inst.destroy();
});

test('4. PR #153 & PR #180 Canvas 热路径：TANH_LUT 精度、home-ripple rectAt/!wasA、prism-rim drawRefl 梯度缓存（保 isRT）、conv-aura extPane/running 缓存', () => {
  // 4a. ripple-core TANH_LUT / fTanh 精度与边界钳位
  assert.equal(typeof rippleCore.fTanh, 'function', 'ripple-core 应导出 fTanh');
  let maxErr = 0;
  for (let i = -400; i <= 400; i++) {
    const x = i / 100;
    const err = Math.abs(rippleCore.fTanh(x) - Math.tanh(x));
    if (err > maxErr) maxErr = err;
  }
  assert.ok(maxErr < 0.002, `TANH_LUT 最大误差应 < 0.002，实测 ${maxErr}`);
  assert.equal(rippleCore.fTanh(99), 1);
  assert.equal(rippleCore.fTanh(-99), -1);

  // 4b. prism-rim-canvas drawRefl 渐变缓存（连续多帧 0 新建线性渐变）且保留 top 反射 isRT
  const { doc } = createLiteDom();
  let linearCalls = 0;
  const makeCtx = () => ({
    globalAlpha: 1, globalCompositeOperation: 'source-over', lineWidth: 1, strokeStyle: '', fillStyle: '',
    clearRect() {}, beginPath() {}, roundRect() {}, moveTo() {}, arcTo() {}, closePath() {},
    save() {}, restore() {}, clip() {}, translate() {}, fillRect() {}, stroke() {},
    createRadialGradient: () => ({ addColorStop() {} }),
    createLinearGradient: () => { linearCalls++; return { addColorStop() {} }; },
  });
  const origCreateEl = doc.createElement.bind(doc);
  doc.createElement = (tag) => {
    const el = origCreateEl(tag);
    if (tag === 'canvas') { const ctx = makeCtx(); el.getContext = () => ctx; }
    return el;
  };
  doc.documentElement.setAttribute('data-ag-cs-ambient', '1');
  doc.documentElement.setAttribute('data-ag-cs-motion', 'ultra');
  const topCard = doc.createElement('div');
  topCard.setAttribute('data-ag-cs-prism-box', '1');
  topCard.setAttribute('data-ag-cs-prism-reflect', 'top');
  topCard.getBoundingClientRect = () => ({ left: 10, top: 20, width: 320, height: 80, right: 330, bottom: 100 });
  doc.body.appendChild(topCard);

  const prevDoc = globalThis.document, prevRaf = globalThis.requestAnimationFrame, prevCancel = globalThis.cancelAnimationFrame, prevPerf = globalThis.performance;
  let now = 100;
  const rafs = [];
  globalThis.document = doc;
  globalThis.requestAnimationFrame = (cb) => { rafs.push(cb); return rafs.length; };
  globalThis.cancelAnimationFrame = () => {};
  globalThis.performance = { now: () => now };
  try {
    const ctl = createPrismRimCanvasController({
      isDestroyed: () => false, isDarkTheme: () => true, motionReduced: () => false,
      getMinFrameGapMs: () => 0, getAmbientIntensity: () => 1, getAccentTone: () => 'follow',
      canMountRealCanvas: () => true,
      setAttrIfChanged: (el, k, v) => el.setAttribute(k, v),
      runGuardedMut: (fn) => fn(),
    });
    ctl.rescanNow();
    // 第 1 帧建立缓存渐变（isRT 顶部反射同样走 drawRefl 缓存），后 4 帧全部命中 cGrad 缓存（0 新建线性渐变！）
    now += 16;
    ctl.onPointerMove({ clientX: 80, clientY: 60 });
    while (rafs.length) rafs.shift()(now);
    const gradsAfterFrame1 = linearCalls;
    assert.ok(gradsAfterFrame1 >= 1 && gradsAfterFrame1 <= 3, `首帧应建立 1..3 个缓存线性渐变，实测 ${gradsAfterFrame1}`);
    for (let f = 1; f < 5; f++) {
      now += 16;
      ctl.onPointerMove({ clientX: 80 + f * 30, clientY: 60 });
      while (rafs.length) rafs.shift()(now);
    }
    assert.equal(linearCalls, gradsAfterFrame1, `drawRefl 后续 4 帧必须命中 cGrad 缓存（0 新建渐变），实测 ${linearCalls} vs ${gradsAfterFrame1}`);
    ctl.teardown();
  } finally {
    globalThis.document = prevDoc; globalThis.requestAnimationFrame = prevRaf; globalThis.cancelAnimationFrame = prevCancel; globalThis.performance = prevPerf;
  }

  // 4c. conv-aura extPane: true 免重绑 document focusin/pointerdown
  const { doc: docA } = createLiteDom();
  let docFocusBinds = 0, docPtrBinds = 0;
  const origAdd = docA.addEventListener.bind(docA);
  docA.addEventListener = (t, fn) => {
    if (t === 'focusin') docFocusBinds++;
    if (t === 'pointerdown') docPtrBinds++;
    origAdd(t, fn);
  };
  const auraCtl = createConvAuraController({
    rippleCore,
    isDestroyed: () => false, isAllowed: () => false, isHomeRippleEnabled: () => false, isDarkTheme: () => true, motionReduced: () => false,
    setAttrIfChanged: (e, k, v) => e.setAttribute(k, v),
    extPane: true,
    doc: docA,
  });
  auraCtl.sync();
  assert.equal(docFocusBinds, 0, 'extPane=true 时 conv-aura 不得重复绑定 document focusin');
  assert.equal(docPtrBinds, 0, 'extPane=true 时 conv-aura 不得重复绑定 document pointerdown');
  auraCtl.unmount();

  // 4d. home-ripple-host rectAt 1500ms 缓存 + !wasA 跳过冗余 fl.invalidate
  const { doc: docR } = createLiteDom();
  const home = docR.createElement('div');
  home.className = 'agy-home';
  home.clientWidth = 600; home.clientHeight = 400;
  docR.body.appendChild(home);
  let gbrCount = 0, invCount = 0, waveActive = false;
  const fakeCore = {
    RIPPLE: { cellWidth: 16, cellHeight: 20 },
    parseCssColorToRgb: () => [200, 200, 210],
    createWaveField: () => ({
      active: () => waveActive,
      disturb: () => { waveActive = true; },
      advance: () => {},
    }),
    createGlyphField: () => ({
      mode: 'webgl2',
      dispose: () => {},
      invalidate: () => { invCount++; },
      draw: () => {},
      needsDraw: () => false,
      busy: () => waveActive,
      setCalmZones: () => {},
    }),
  };
  const origCr = docR.createElement.bind(docR);
  docR.createElement = (tag) => {
    const el = origCr(tag);
    if (tag === 'canvas') {
      el.getBoundingClientRect = () => { gbrCount++; return { left: 0, top: 0, width: 600, height: 400, right: 600, bottom: 400 }; };
    }
    return el;
  };
  const pDoc = globalThis.document, pPerf = globalThis.performance, pRaf = globalThis.requestAnimationFrame, pCaf = globalThis.cancelAnimationFrame;
  let rNow = 2000;
  globalThis.document = docR; globalThis.performance = { now: () => rNow }; globalThis.requestAnimationFrame = () => 1; globalThis.cancelAnimationFrame = () => {};
  try {
    const hc = createHomeRippleController({
      rippleCore: fakeCore, isDestroyed: () => false, isAllowed: () => true, isGlowAllowed: () => false,
      isConvAllowed: () => false, isDarkTheme: () => true, motionReduced: () => false,
      getAmbientIntensity: () => 1, setAttrIfChanged: (e, k, v) => e.setAttribute(k, v),
    });
    hc.sync();
    gbrCount = 0; invCount = 0;
    home.dispatchEvent({ type: 'pointerdown', button: 0, clientX: 120, clientY: 120 });
    rNow += 50;
    home.dispatchEvent({ type: 'pointerdown', button: 0, clientX: 140, clientY: 140 });
    rNow += 50;
    home.dispatchEvent({ type: 'pointerdown', button: 0, clientX: 160, clientY: 160 });
    assert.equal(gbrCount, 1, '1500ms 内连续点击应命中 rectAt 缓存仅调 1 次 getBoundingClientRect');
    assert.equal(invCount, 1, '波纹已活跃 (wasA=true) 时后续点击应跳过冗余 fl.invalidate()');
    hc.unmount();
  } finally {
    globalThis.document = pDoc; globalThis.performance = pPerf; globalThis.requestAnimationFrame = pRaf; globalThis.cancelAnimationFrame = pCaf;
  }
});

test('5. PR #180/#188/#192 dom-bus 惰性 pruneOffUnsubs / 单定时器节流 & effort-slider 零通配符 *', () => {
  const { doc } = createLiteDom();
  const winEv = new Map();
  let setTCalls = 0, clrTCalls = 0;
  const origST = globalThis.setTimeout, origCT = globalThis.clearTimeout;
  globalThis.setTimeout = (fn, ms) => { setTCalls++; return origST(fn, ms); };
  globalThis.clearTimeout = (id) => { clrTCalls++; return origCT(id); };
  const win = {
    document: doc,
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
    addEventListener: (t, fn) => { if (!winEv.has(t)) winEv.set(t, new Set()); winEv.get(t).add(fn); },
    removeEventListener: (t, fn) => { winEv.get(t)?.delete(fn); },
    dispatchEvent: (ev) => { for (const fn of [...(winEv.get(ev.type) || [])]) fn(ev); },
  };
  const bus = domBusMod.createInstance(doc, win);
  try {
    assert.equal(typeof bus.pruneOffUnsubs, 'function', 'dom-bus 应导出 pruneOffUnsubs');

    // 1) 断连节点订阅应被 pruneOffUnsubs 清理
    const el1 = doc.createElement('div');
    const el2 = doc.createElement('div');
    doc.body.appendChild(el1);
    doc.body.appendChild(el2);
    const u1 = bus.observeSize(el1, () => {});
    const u2 = bus.observeSize(el2, () => {});
    el1.remove();
    const pruned = bus.pruneOffUnsubs(false);
    assert.ok(pruned >= 1, 'pruneOffUnsubs 应清理已脱离 DOM 的订阅条目');
    u1(); u2();

    // 2) 高频 scroll 复用单定时器不触发 clearTimeout/setTimeout 风暴
    bus.subscribe('test-sub', () => {}, { doc, win });
    setTCalls = 0; clrTCalls = 0;
    for (let i = 0; i < 20; i++) win.dispatchEvent({ type: 'scroll', target: doc.body });
    assert.equal(setTCalls, 1, '高频 scroll 脉冲应复用单定时器（仅 1 次 setTimeout）');
    assert.equal(clrTCalls, 0, '高频 scroll 脉冲不应反复 clearTimeout 重建');
  } finally {
    bus.dispose();
    globalThis.setTimeout = origST;
    globalThis.clearTimeout = origCT;
  }

  // 3) upstream-client.js 内嵌 CSS 0 条 * 通配选择器（保留全部 SLIDER_CSS 规则）
  const upSrc = fs.readFileSync(path.join(ROOT, 'vendor', 'effort-slider', 'upstream-client.js'), 'utf8');
  const cssMatch = upSrc.match(/var SLIDER_CSS =\s*([\s\S]*?");\r?\n/);
  assert.ok(cssMatch, 'upstream-client.js 应保留 SLIDER_CSS 规则串');
  const sliderCss = vm.runInNewContext(`(${cssMatch[1]})`);
  assert.equal(/,\s*\*|\s\*\s*\{|\*\s*,/.test(sliderCss), false, 'upstream-client.js SLIDER_CSS 必须 0 条 * 通配选择器');

  // 4) slider-coexist.js 保留 domBus 复用与 isIgnTarget 批缓存
  const scSrc = fs.readFileSync(path.join(ROOT, 'vendor', 'effort-slider', 'slider-coexist.js'), 'utf8');
  assert.ok(scSrc.includes('__agDomBus') && scSrc.includes('isIgnTarget(t, cache)') && scSrc.includes('cache?.get(el)'), 'slider-coexist.js 应包含 domBus 复用与 isIgnTarget 缓存');

  // 5) PR #192 无损增量核验：model-overlay contain:layout style（保平滑入场动效）+ ui-runtime 读取门控与移除 mc 冗余布局触发（实时 vm 行为校验）
  const styleCss = fs.readFileSync(path.join(ROOT, 'style.css'), 'utf8');
  assert.ok(styleCss.includes('.agy-overlay[data-ag-cs-model-overlay="1"]{z-index:60!important;contain:layout style}'), 'model-overlay 应启用 contain:layout style 隔离布局/样式重算');
  assert.ok(styleCss.includes(':is(.agy-overlay:not([data-hover-card-popup]),div[role="dialog"]){animation:ag-cs-subtle-in'), 'subtle 档应保留浮层平滑入场动效');
  {
    const { doc } = createLiteDom();
    const sbr = doc.createElement('div');
    sbr.setAttribute('data-testid', 'sidebar-row');
    const mp = doc.createElement('div');
    mp.setAttribute('data-testid', 'model-selector-panel');
    doc.body.appendChild(sbr);
    doc.body.appendChild(mp);

    let rootMutCb = null;
    let sidebarReads = 0;
    let caretSyncCalls = 0;
    let crabQueries = 0;
    let modelPanelSyncs = 0;
    const origQsa = doc.querySelectorAll.bind(doc);
    doc.querySelectorAll = (sel) => {
      if (String(sel).includes('agent-input-box') && String(sel).includes('surface-composer-card')) crabQueries++;
      return origQsa(sel);
    };
    const mockBus = {
      subscribe: (id, cb) => { if (id === 'ui-runtime-root') rootMutCb = cb; return () => {}; },
      scheduleTask() {},
      cancelGroup() {},
      cancelTask() {},
      measure: (_k, fn) => fn?.(),
      mutate: (_k, fn) => fn?.(),
      isBusy: () => false,
      isStreaming: () => false,
    };
    const rafs = [];
    const timers = [];
    const win = {
      document: doc,
      location: { href: 'vscode-file://host/workbench.html' },
      performance: { now: () => 1000 },
      matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
      getComputedStyle: () => ({ getPropertyValue: () => '' }),
      requestAnimationFrame: (fn) => { rafs.push(fn); return rafs.length; },
      cancelAnimationFrame() {},
      setTimeout: (fn) => { timers.push(fn); return timers.length; },
      clearTimeout() {},
      setInterval: () => 1,
      clearInterval: () => {},
      addEventListener() {},
      removeEventListener() {},
      __agDomBus: mockBus,
      __agPrismDomBus: mockBus,
      __agPrismStreamChoreography: {
        createStreamChoreographyController: () => ({
          heroState: { wasInHome: false, wasInFormalConv: false, lastTriggerOrigin: null },
          measureSidebarSelectionSnapshot: () => { sidebarReads++; return { ok: true }; },
          syncSidebarSelectionGlide() {},
        }),
      },
      __agPrismSmoothCaret: {
        createSmoothCaretController: () => ({
          measureSnapshot: () => [],
          applyMutations: () => { caretSyncCalls++; },
          sync: () => { caretSyncCalls++; },
          teardown() {},
        }),
      },
      __agPrismModelGlyphCrystal: {
        createModelGlyphCrystalController: () => ({
          syncModelSelectorPanel: () => { modelPanelSyncs++; },
        }),
      },
    };
    win.window = win;
    win.globalThis = win;
    const sb = {
      window: win, globalThis: win, document: doc,
      performance: win.performance, matchMedia: win.matchMedia, getComputedStyle: win.getComputedStyle,
      requestAnimationFrame: win.requestAnimationFrame, cancelAnimationFrame: win.cancelAnimationFrame,
      setTimeout: win.setTimeout, clearTimeout: win.clearTimeout,
      setInterval: win.setInterval, clearInterval: win.clearInterval, console,
    };
    vm.runInNewContext(readUiRuntimeSource(), sb, { filename: 'ui-runtime.js' });
    win.__agCsUiMain({ theme: 'dark', sidebarRestyle: false, smoothCaret: true });
    assert.equal(sidebarReads, 0, 'sidebarRestyle=false must skip measureSidebarSelectionSnapshot');
    win.__agPrism.refreshConfig({ theme: 'dark', sidebarRestyle: true, smoothCaret: true });
    assert.ok(sidebarReads >= 1, 'sidebarRestyle=true must invoke measureSidebarSelectionSnapshot');

    const crabBefore = crabQueries;
    const caretBefore = caretSyncCalls;
    const mpBefore = modelPanelSyncs;
    assert.equal(typeof rootMutCb, 'function', 'ui-runtime must subscribe ui-runtime-root mutations');
    rootMutCb([{ type: 'childList', target: doc.body, addedNodes: [mp], removedNodes: [] }]);
    for (let i = 0; i < 4 && (timers.length || rafs.length); i++) {
      while (timers.length) timers.shift()?.();
      while (rafs.length) rafs.shift()?.();
    }
    assert.equal(crabQueries, crabBefore, 'model-selector-panel overlay mutation (mc) must not trigger measureCrabClearanceAll');
    assert.equal(caretSyncCalls, caretBefore, 'model-selector-panel overlay mutation (mc) must not trigger syncComposers');
    assert.ok(modelPanelSyncs > mpBefore, 'model-selector-panel overlay mutation must still sync model selector panel');
    win.__agPrism.destroy();
  }
});

test('Surgery 3: ui-runtime narrows [role="dialog"] Ch9 trigger to Host Settings dialogs and defers route-jump heavy scans via domBus.scheduleTask', () => {

  const cdp = require(path.join(ROOT, 'cdp.js'));
  const winListeners = [];
  const scheduledTasks = [];
  const bindingPayloads = [];
  const rafQueue = [];
  const timerQueue = [];
  let rootMutCb = null;

  const mkNode = (tag = 'div') => {
    const attrs = new Map();
    const el = {
      nodeType: 1,
      tagName: tag.toUpperCase(),
      id: '',
      className: '',
      textContent: '',
      children: [],
      parentElement: null,
      isConnected: true,
      style: { setProperty() {}, removeProperty() {}, getPropertyValue: () => '' },
      classList: { contains: (c) => el.className.split(/\s+/).includes(c), add() {}, remove() {} },
      setAttribute(k, v) { attrs.set(k, String(v)); if (k === 'id') el.id = String(v); },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      hasAttribute(k) { return attrs.has(k); },
      removeAttribute(k) { attrs.delete(k); },
      appendChild(c) { c.parentElement = el; el.children.push(c); return c; },
      insertBefore(c, ref) {
        c.parentElement = el;
        const idx = ref ? el.children.indexOf(ref) : -1;
        if (idx >= 0) el.children.splice(idx, 0, c);
        else el.children.unshift(c);
        return c;
      },
      removeChild(c) {
        const idx = el.children.indexOf(c);
        if (idx >= 0) el.children.splice(idx, 1);
        c.parentElement = null;
        return c;
      },
      get firstChild() { return el.children[0] || null; },
      append(...cs) { for (const c of cs) el.appendChild(c); },
      remove() { el.isConnected = false; },
      contains(x) { if (x === el) return true; return el.children.some((c) => c.contains?.(x)); },
      getBoundingClientRect: () => ({ top: 0, left: 0, right: 100, bottom: 100, width: 100, height: 100 }),
      closest(sel) {
        let cur = el;
        while (cur) {
          if (sel === '[role="dialog"]' && cur.getAttribute?.('role') === 'dialog') return cur;
          if (sel.includes('button') && cur.tagName === 'BUTTON') return cur;
          cur = cur.parentElement;
        }
        return null;
      },
      querySelector(sel) { return el.querySelectorAll(sel)[0] || null; },
      querySelectorAll(sel) {
        const out = [];
        const walk = (n) => {
          for (const ch of n.children || []) {
            if (sel === '[role="dialog"]' && ch.getAttribute?.('role') === 'dialog') out.push(ch);
            else if (/(?:^|,)h2(?:$|,)/.test(sel) && ch.tagName === 'H2') out.push(ch);
            else if (sel.includes('[data-prism-anchor="appearance"]') && ch.getAttribute?.('data-prism-anchor') === 'appearance') out.push(ch);
            else if (sel.includes('conversation-view') && ch.getAttribute?.('data-testid') === 'conversation-view') out.push(ch);
            else if (sel.includes('.agy-home') && ch.classList?.contains?.('agy-home')) out.push(ch);
            walk(ch);
          }
        };
        walk(el);
        return out;
      },
    };
    return el;
  };

  const html = mkNode('html');
  const body = mkNode('body');
  html.appendChild(body);

  const nonSettingsDlg = mkNode('div');
  nonSettingsDlg.setAttribute('role', 'dialog');
  const modalH2 = mkNode('h2');
  modalH2.textContent = 'Confirm Archive';
  const modalBtn = mkNode('button');
  nonSettingsDlg.append(modalH2, modalBtn);
  body.appendChild(nonSettingsDlg);

  const convView = mkNode('div');
  convView.setAttribute('data-testid', 'conversation-view');
  convView.setAttribute('data-cascade-id', 'cid-1');
  body.appendChild(convView);

  const doc = {
    documentElement: html,
    body,
    head: mkNode('head'),
    visibilityState: 'visible',
    hidden: false,
    hasFocus: () => true,
    createElement: (t) => mkNode(t),
    getElementById: (id) => {
      const find = (n) => {
        if (n.id === id) return n;
        for (const c of n.children || []) { const r = find(c); if (r) return r; }
        return null;
      };
      return find(html);
    },
    querySelector: (sel) => html.querySelector(sel),
    querySelectorAll: (sel) => html.querySelectorAll(sel),
    addEventListener() {},
    removeEventListener() {},
  };
  const mockBus = {
    subscribe: (id, cb) => { if (id === 'ui-runtime-root') rootMutCb = cb; return () => {}; },
    scheduleTask: (key, fn, opts) => { scheduledTasks.push({ key, fn, opts }); },
    cancelGroup() {},
    cancelTask() {},
    measure: (_k, fn) => fn?.(),
    mutate: (_k, fn) => fn?.(),
    isBusy: () => false,
    isStreaming: () => false,
  };
  const win = {
    document: doc,
    location: { href: 'http://localhost/' },
    addEventListener: (e, f) => winListeners.push([e, f]),
    removeEventListener() {},
    requestAnimationFrame: (fn) => { rafQueue.push(fn); return rafQueue.length; },
    cancelAnimationFrame() {},
    setTimeout: (fn) => { timerQueue.push(fn); return timerQueue.length; },
    clearTimeout() {},
    performance: { now: () => 10 },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    [cdp.SETTING_BINDING]: (raw) => bindingPayloads.push(JSON.parse(raw)),
    __agDomBus: mockBus,
    __agPrismDomBus: mockBus,
  };

  const uiFactory = require(path.join(ROOT, 'ui-runtime.js'));
  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;
  const prevBusA = globalThis.__agDomBus;
  const prevBusB = globalThis.__agPrismDomBus;
  const prevRaf = globalThis.requestAnimationFrame;
  const prevCaf = globalThis.cancelAnimationFrame;
  globalThis.window = win;
  globalThis.document = doc;
  globalThis.__agDomBus = mockBus;
  globalThis.__agPrismDomBus = mockBus;
  globalThis.requestAnimationFrame = win.requestAnimationFrame;
  globalThis.cancelAnimationFrame = win.cancelAnimationFrame;
  try {
    uiFactory({ ...cdp.DEFAULT_CONFIG, language: 'zh-CN' });
    assert.equal(
      bindingPayloads.some((p) => p?.action === 'request-settings-panel'),
      false,
      'Non-settings [role="dialog"] must NOT fire request-settings-panel (Ch9)'
    );

    for (const [ev, fn] of winListeners) if (ev === 'click') fn({ target: modalBtn });
    while (timerQueue.length) timerQueue.shift()?.();
    while (rafQueue.length) rafQueue.shift()?.();
    assert.equal(
      bindingPayloads.some((p) => p?.action === 'request-settings-panel'),
      false,
      'Clicking button inside non-settings [role="dialog"] must NOT fire request-settings-panel'
    );

    modalH2.textContent = '外观';
    win.__agPrism.sync();
    assert.equal(
      bindingPayloads.some((p) => p?.action === 'request-settings-panel'),
      true,
      'Host Settings [role="dialog"] with Appearance h2 must fire request-settings-panel'
    );

    scheduledTasks.length = 0;
    convView.remove();
    const homeEl = mkNode('div');
    homeEl.className = 'agy-home';
    body.appendChild(homeEl);
    assert.ok(typeof rootMutCb === 'function', 'ui-runtime must subscribe root mutation callback on domBus');
    rootMutCb([{ type: 'childList', target: body, addedNodes: [homeEl], removedNodes: [convView] }]);
    for (let i = 0; i < 6 && (timerQueue.length || rafQueue.length); i++) {
      while (timerQueue.length) timerQueue.shift()?.();
      while (rafQueue.length) rafQueue.shift()?.();
    }
    const postSyncTask = scheduledTasks.find((t) => t.key === 'ui:route-post-sync');
    assert.ok(postSyncTask, 'Non-forceFull route jump with syncCount > 0 must schedule ui:route-post-sync');
    assert.equal(postSyncTask.opts?.priority, 'background');
    postSyncTask.fn?.();
  } finally {
    try { win.__agPrism?.destroy?.(); } catch {}
    globalThis.window = prevWin;
    globalThis.document = prevDoc;
    globalThis.__agDomBus = prevBusA;
    globalThis.__agPrismDomBus = prevBusB;
    globalThis.requestAnimationFrame = prevRaf;
    globalThis.cancelAnimationFrame = prevCaf;
  }
});
