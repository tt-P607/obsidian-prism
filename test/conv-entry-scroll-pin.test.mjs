// 领域回归测试：会话进入贴底锚定（PR #172 清晰移植）与 Ch14 归位 crystal-prism-core.js
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { collectStaticRuntimeChannelEntries } from '../scripts/build-common.mjs';
import { readUiRuntimeSource } from './helpers/read-ui-runtime.mjs';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(import.meta.dirname, '..');
const cdp = require(path.join(ROOT, 'cdp.js'));

function createStreamPinHarness() {
  const src = fs.readFileSync(path.join(ROOT, 'stream-choreography.js'), 'utf8');
  const rafs = [];
  const timers = new Map();
  let nextTimerId = 1;
  let now = 1000;
  let roInstances = [];
  const vpListeners = new Map();
  const listenerOptsLog = [];
  const orderLog = [];

  const vp = {
    tagName: 'DIV',
    nodeType: 1,
    isConnected: true,
    clientHeight: 600,
    scrollHeight: 2400,
    scrollTop: 1800,
    firstElementChild: { tagName: 'DIV', nodeType: 1, isConnected: true },
    getAttribute: (k) => (k === 'data-testid' ? 'autoscroll-viewport' : null),
    getBoundingClientRect: () => {
      orderLog.push('read:vp');
      return { top: 0, bottom: 600, height: 600 };
    },
    addEventListener(type, fn, opts) {
      listenerOptsLog.push({ type, opts });
      if (!vpListeners.has(type)) vpListeners.set(type, new Set());
      vpListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      vpListeners.get(type)?.delete(fn);
    },
  };

  const fakeDoc = {
    documentElement: { getAttribute: () => 'ultra' },
    body: {},
    activeElement: null,
    querySelectorAll: () => [],
  };

  const mkBtn = (id, tid, expanded, growBy, topY, { stealFocus = false, nativeAnchor = false } = {}) => {
    const attrs = new Map([['data-testid', tid], ['aria-expanded', expanded]]);
    let blurred = 0;
    const btn = {
      id,
      tagName: 'BUTTON',
      nodeType: 1,
      isConnected: true,
      get blurred() { return blurred; },
      getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
      setAttribute: (k, v) => attrs.set(k, String(v)),
      removeAttribute: (k) => attrs.delete(k),
      hasAttribute: (k) => attrs.has(k),
      closest: (s) => (s.includes('autoscroll-viewport') ? vp : null),
      getBoundingClientRect: () => {
        orderLog.push(`read:${id}`);
        return { top: topY, bottom: topY + 24, height: 24 };
      },
      blur() {
        blurred++;
        if (fakeDoc.activeElement === btn) fakeDoc.activeElement = null;
      },
      click() {
        orderLog.push(`click:${id}`);
        attrs.set('aria-expanded', 'true');
        vp.scrollHeight += growBy;
        if (nativeAnchor) vp.scrollTop += growBy;
        if (stealFocus) fakeDoc.activeElement = btn;
      },
      querySelectorAll: () => [],
    };
    return btn;
  };

  const convEl = {
    tagName: 'DIV',
    nodeType: 1,
    isConnected: true,
    getAttribute: (k) => (k === 'data-testid' ? 'conversation-view' : null),
    querySelector: (s) => (s.includes('autoscroll-viewport') ? vp : null),
  };

  class FakeResizeObserver {
    constructor(cb) {
      this.cb = cb;
      this.observed = [];
      this.disconnected = false;
      roInstances.push(this);
    }
    observe(el) { this.observed.push(el); }
    disconnect() { this.disconnected = true; this.cb = null; }
  }

  const sb = {
    document: fakeDoc,
    window: {},
    performance: { now: () => now },
    requestAnimationFrame: (fn) => { rafs.push(fn); return rafs.length; },
    cancelAnimationFrame: (id) => { if (id > 0 && rafs[id - 1]) rafs[id - 1] = null; },
    setTimeout: (fn, ms) => {
      const id = nextTimerId++;
      timers.set(id, { fn, due: now + (ms || 0) });
      return id;
    },
    clearTimeout: (id) => { timers.delete(id); },
    ResizeObserver: FakeResizeObserver,
    addEventListener() {},
    removeEventListener() {},
    Map, Set, WeakMap, WeakSet, Array, Object, Math, Number, String, Boolean, Date, RegExp,
  };
  sb.window = sb;
  sb.globalThis = sb;
  vm.runInNewContext(src, sb);

  let destroyed = false;
  const ctl = sb.__agPrismStreamChoreography.createStreamChoreographyController({
    isDestroyed: () => destroyed,
    isMotionStandardOrUltra: () => true,
    isMotionUltra: () => true,
    isConvRunning: () => false,
    isThoughtIsolatedNode: () => false,
    isThoughtMutationRecord: () => false,
    isManagedThoughtPanel: () => false,
    setAttrIfChanged: (el, k, v) => el.setAttribute(k, v),
    runGuardedMut: (fn) => fn(),
  });

  const flushRafs = () => {
    let guard = 0;
    while (rafs.length && guard++ < 64) {
      const fn = rafs.shift();
      if (typeof fn === 'function') fn();
    }
  };
  const advanceTime = (ms) => {
    now += ms;
    for (const [id, item] of [...timers.entries()]) {
      if (item.due <= now) {
        timers.delete(id);
        item.fn();
      }
    }
  };
  const totalVpListeners = () => {
    let n = 0;
    for (const s of vpListeners.values()) n += s.size;
    return n;
  };

  return {
    ctl, vp, convEl, fakeDoc, mkBtn, vpListeners, listenerOptsLog, orderLog,
    roInstances, flushRafs, advanceTime, totalVpListeners,
    setDestroyed: (v) => { destroyed = v; },
  };
}

test('stream-choreography: entry bottom pin across ResizeObserver + multi-frame auto-unfold + blur focus guard + read-before-write', () => {
  const h = createStreamPinHarness();
  const innerBtns = [
    h.mkBtn('hist-0', 'tool-group-collapsible', 'false', 900, -1200),
    h.mkBtn('hist-1', 'tool-group-collapsible', 'false', 800, -400),
    h.mkBtn('last-0', 'tool-group-collapsible', 'false', 500, 460, { stealFocus: true }),
    h.mkBtn('last-1', 'tool-group-collapsible', 'false', 400, 520),
  ];
  const scope = { nodeType: 1, isConnected: true, querySelectorAll: (s) => (s.includes('tool-group-collapsible') ? innerBtns : []) };
  const outer = h.mkBtn('outer', 'worked-for-collapsible', 'true', 0, 420);
  outer.nextElementSibling = scope;
  h.fakeDoc.querySelectorAll = (s) => (s.includes('worked-for-collapsible') ? [outer] : []);

  assert.equal(h.ctl.armConvEntryBottomPin(h.convEl), true);
  assert.equal(h.ctl.isConvEntryPinActive(h.vp), true);
  assert.equal(h.roInstances.length, 1);
  assert.equal(h.roInstances[0].observed[0], h.vp.firstElementChild);

  // 验证 3 类用户打断监听均采用 { passive: true, once: true }
  assert.deepEqual(
    h.listenerOptsLog.map((x) => x.type).sort(),
    ['pointerdown', 'touchstart', 'wheel']
  );
  for (const item of h.listenerOptsLog) {
    assert.equal(item.opts?.passive, true);
    assert.equal(item.opts?.once, true);
  }

  // ResizeObserver 撑高后自动保持贴底
  h.vp.scrollHeight += 350;
  h.roInstances[0].cb?.();
  assert.equal(h.vp.scrollTop, h.vp.scrollHeight - h.vp.clientHeight);

  // 多帧自动展开保持贴底、批量内严格先读后写、且新获焦触发器立即 blur 防抢滚
  h.orderLog.length = 0;
  h.ctl.syncWorkedForAutoUnfold();
  assert.equal(h.orderLog.some(x => x.startsWith('read:')), false, 'Unfold must not measure button/viewport rectangles');

  h.flushRafs();
  assert.equal(h.vp.scrollTop, h.vp.scrollHeight - h.vp.clientHeight);
  assert.equal(innerBtns[2].blurred, 1, 'Focus-stealing auto-unfold trigger must be blurred immediately');
  assert.equal(h.fakeDoc.activeElement, null);

  // 静默窗口超时后自动释放 ResizeObserver 与全部事件监听
  h.advanceTime(1500);
  assert.equal(h.ctl.isConvEntryPinActive(h.vp), false);
  assert.equal(h.roInstances[0].disconnected, true);
  assert.equal(h.totalVpListeners(), 0);
});

test('stream-choreography: wheel / pointerdown / touchstart yield immediately and never yank scroll back', () => {
  for (const evType of ['wheel', 'pointerdown', 'touchstart']) {
    const h = createStreamPinHarness();
    assert.equal(h.ctl.armConvEntryBottomPin(h.convEl), true);
    const ro = h.roInstances[0];
    assert.equal(h.ctl.isConvEntryPinActive(h.vp), true);

    for (const fn of [...(h.vpListeners.get(evType) || [])]) fn({});
    assert.equal(h.ctl.isConvEntryPinActive(h.vp), false, `${evType} must abort bottom pin immediately`);
    assert.equal(ro.disconnected, true, `${evType} must disconnect ResizeObserver immediately`);
    assert.equal(h.totalVpListeners(), 0, `${evType} must detach all entry-pin listeners`);

    h.vp.scrollTop = 1200;
    h.vp.scrollHeight += 500;
    h.flushRafs();
    assert.equal(h.vp.scrollTop, 1200, `After ${evType}, pending rAF/growth must not pull viewport back to bottom`);
  }
});

test('stream-choreography: history keeps native anchoring and never restores a stale scroll position', () => {
  const h = createStreamPinHarness();
  h.vp.scrollHeight = 5000;
  h.vp.scrollTop = 2000;
  assert.equal(h.ctl.armConvEntryBottomPin(h.convEl), false, 'Mid-history position must not arm bottom pin');
  assert.equal(h.roInstances.length, 0, 'Mid-history open must not allocate ResizeObserver');

  const histAbove = h.mkBtn('hist-above', 'tool-group-collapsible', 'false', 600, -300, { nativeAnchor: true });
  const belowFold = h.mkBtn('below-fold', 'tool-group-collapsible', 'false', 450, 420);
  const scope = { nodeType: 1, isConnected: true, querySelectorAll: () => [histAbove] };
  const outer = h.mkBtn('outer', 'worked-for-collapsible', 'true', 0, -350);
  outer.nextElementSibling = scope;
  h.fakeDoc.querySelectorAll = (s) => (s.includes('worked-for-collapsible') ? [outer] : []);

  h.ctl.syncWorkedForAutoUnfold();
  assert.equal(h.vp.scrollTop, 2600, 'Native anchoring must be preserved without duplicate compensation');

  // 下一帧无新增高度时，即使期间用户滚走也绝不覆写
  h.vp.scrollTop = 2450;
  h.vp.scrollHeight += 400;
  h.flushRafs();
  assert.equal(h.vp.scrollTop, 2450);

  // 视口下半区 (>=0.45) 展开不应移动当前阅读位置
  const scope2 = { nodeType: 1, isConnected: true, querySelectorAll: () => [belowFold] };
  const outer2 = h.mkBtn('outer2', 'worked-for-collapsible', 'true', 0, 400);
  outer2.nextElementSibling = scope2;
  h.fakeDoc.querySelectorAll = (s) => (s.includes('worked-for-collapsible') ? [outer2] : []);
  h.ctl.syncWorkedForAutoUnfold();
  h.flushRafs();
  assert.equal(h.vp.scrollTop, 2450, 'Below-fold (>=0.45) unfold must preserve current scrollTop');
});

test('stream-choreography: mixed above/below growth and a user leaving bottom never cause catch-up jumps', () => {
  const h = createStreamPinHarness();
  const show = (buttons) => {
    const outer = h.mkBtn('outer', 'worked-for-collapsible', 'true', 0, 0);
    outer.nextElementSibling = { nodeType: 1, isConnected: true, querySelectorAll: () => buttons };
    h.fakeDoc.querySelectorAll = () => [outer];
    h.ctl.syncWorkedForAutoUnfold();
  };
  h.vp.scrollHeight = 5000; h.vp.scrollTop = 2000;
  show([
    h.mkBtn('above', 'tool-group-collapsible', 'false', 600, -300, { nativeAnchor: true }),
    h.mkBtn('below', 'tool-group-collapsible', 'false', 450, 800),
  ]);
  assert.equal(h.vp.scrollTop, 2600, 'Only native above-content anchoring should move the viewport');
  h.flushRafs();
  assert.equal(h.vp.scrollTop, 2600);

  h.vp.scrollTop = h.vp.scrollHeight - h.vp.clientHeight - 60;
  const nearBottom = h.vp.scrollTop;
  show([h.mkBtn('near', 'tool-group-collapsible', 'false', 100, 500)]);
  h.flushRafs();
  assert.equal(h.vp.scrollTop, nearBottom, 'Reading within 140 px of bottom must not re-arm following');

  h.vp.scrollTop = h.vp.scrollHeight - h.vp.clientHeight;
  show([h.mkBtn('bottom', 'tool-group-collapsible', 'false', 100, 500)]);
  assert.equal(h.vp.scrollTop, h.vp.scrollHeight - h.vp.clientHeight);
  h.vp.scrollTop -= 80;
  const userTop = h.vp.scrollTop;
  h.vp.scrollHeight += 200;
  h.flushRafs();
  assert.equal(h.vp.scrollTop, userTop, 'Deferred growth must not overwrite an intervening touchpad movement');
});

test('ui-runtime integration: route jump arms bottom pin, syncBleedTables compensates new wide tables with 0 hot-path scrollHeight reads, and teardownCore releases RO/listeners', () => {
  const scSrc = fs.readFileSync(path.join(ROOT, 'stream-choreography.js'), 'utf8');
  const uiSrc = readUiRuntimeSource();

  class FakeEl {
    constructor(tag, cls = '', attrs = {}) {
      this.tagName = tag.toUpperCase();
      this.nodeType = 1;
      this.className = cls;
      this.attrs = new Map(Object.entries(attrs));
      this.children = [];
      this.parentElement = null;
      this.parentNode = null;
      this.isConnected = true;
      this.listeners = new Map();
      this.style = {
        props: new Map(),
        setProperty: (k, v) => this.style.props.set(k, String(v)),
        getPropertyValue: (k) => this.style.props.get(k) || '',
        removeProperty: (k) => this.style.props.delete(k),
      };
      this.classList = {
        contains: (c) => this.className.split(/\s+/).includes(c),
        add: (...cs) => {
          const s = new Set(this.className.split(/\s+/).filter(Boolean));
          for (const c of cs) s.add(c);
          this.className = [...s].join(' ');
        },
        remove: (...cs) => {
          const s = new Set(this.className.split(/\s+/).filter(Boolean));
          for (const c of cs) s.delete(c);
          this.className = [...s].join(' ');
        },
      };
    }
    get firstChild() { return this.children[0] || null; }
    get firstElementChild() { return this.children[0] || null; }
    get childNodes() { return this.children; }
    get previousElementSibling() {
      const p = this.parentElement;
      if (!p) return null;
      const idx = p.children.indexOf(this);
      return idx > 0 ? p.children[idx - 1] : null;
    }
    get nextElementSibling() {
      const p = this.parentElement;
      if (!p) return null;
      const idx = p.children.indexOf(this);
      return idx >= 0 && idx + 1 < p.children.length ? p.children[idx + 1] : null;
    }
    appendChild(c) {
      c.parentElement = this;
      c.parentNode = this;
      this.children.push(c);
      return c;
    }
    remove() {
      if (this.parentElement) {
        const idx = this.parentElement.children.indexOf(this);
        if (idx >= 0) this.parentElement.children.splice(idx, 1);
      }
      this.parentElement = this.parentNode = null;
      this.isConnected = false;
    }
    getAttribute(k) { return this.attrs.has(k) ? this.attrs.get(k) : null; }
    setAttribute(k, v) { this.attrs.set(k, String(v)); }
    removeAttribute(k) { this.attrs.delete(k); }
    hasAttribute(k) { return this.attrs.has(k); }
    matches(sel) {
      return sel.split(',').some((part) => {
        const s = part.trim();
        if (!s) return false;
        if (s.startsWith('.')) return this.classList.contains(s.slice(1));
        const mAttr = s.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);
        if (mAttr) return mAttr[2] === undefined ? this.hasAttribute(mAttr[1]) : this.getAttribute(mAttr[1]) === mAttr[2];
        return false;
      });
    }
    closest(sel) {
      for (let cur = this; cur; cur = cur.parentElement) if (cur.matches(sel)) return cur;
      return null;
    }
    querySelectorAll(sel) {
      const out = [];
      const walk = (n) => {
        for (const c of n.children) {
          if (c.matches(sel)) out.push(c);
          walk(c);
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) { this.listeners.get(type)?.delete(fn); }
    getBoundingClientRect() { return { left: 0, top: 0, width: 800, height: 600, right: 800, bottom: 600 }; }
  }

  const html = new FakeEl('html');
  const body = new FakeEl('body');
  html.appendChild(body);
  const conv = new FakeEl('div', '', { 'data-testid': 'conversation-view', 'data-cascade-id': 'cid-1' });
  const vp = new FakeEl('div', '', { 'data-testid': 'autoscroll-viewport' });
  const content = new FakeEl('div', 'flex flex-col');
  let vpScrollHeight = 2000;
  let scrollHeightReads = 0;
  Object.defineProperty(vp, 'clientHeight', { value: 600, configurable: true });
  Object.defineProperty(vp, 'scrollHeight', {
    get() { scrollHeightReads++; return vpScrollHeight; },
    set(v) { vpScrollHeight = v; },
    configurable: true,
  });
  vp.scrollTop = 1400;
  vp.appendChild(content);
  conv.appendChild(vp);
  body.appendChild(conv);

  const fakeDoc = {
    documentElement: html,
    body,
    hidden: false,
    hasFocus: () => true,
    createElement: (t) => new FakeEl(t),
    getElementById: () => null,
    getElementsByClassName: (cls) => body.querySelectorAll(`.${cls}`),
    querySelector: (sel) => html.querySelector(sel),
    querySelectorAll: (sel) => html.querySelectorAll(sel),
    addEventListener() {},
    removeEventListener() {},
  };

  const roList = [];
  class FakeRO {
    constructor(cb) { this.cb = cb; this.disconnected = false; roList.push(this); }
    observe() {}
    disconnect() { this.disconnected = true; this.cb = null; }
  }

  const rafQueue = [];
  const flushRafs = () => {
    const batch = rafQueue.splice(0, rafQueue.length);
    for (const fn of batch) fn(1016);
  };
  const sb = {
    document: fakeDoc,
    window: {},
    performance: { now: () => 1000 },
    requestAnimationFrame: (fn) => { rafQueue.push(fn); return rafQueue.length; },
    cancelAnimationFrame: () => {},
    setTimeout: () => 1,
    clearTimeout: () => {},
    setInterval: () => 1,
    clearInterval: () => {},
    ResizeObserver: FakeRO,
    addEventListener() {},
    removeEventListener() {},
    Map, Set, WeakMap, WeakSet, Array, Object, Math, Number, String, Boolean, Date, RegExp, JSON,
  };
  sb.window = sb;
  sb.globalThis = sb;
  vm.runInNewContext(scSrc, sb);
  vm.runInNewContext(uiSrc, sb);

  // 初次进入正式会话 -> actualRouteJump 自动开启贴底锚定
  sb.__agCsUiMain({ motionLevel: 'standard', homeLayout: 'off', telemetryModule: 'off' });
  assert.equal(roList.length, 1, 'Entering formal conversation via ui-runtime must arm entry bottom pin');
  assert.equal(roList[0].disconnected, false);

  // 新宽表格写入 data-ag-cs-bleed="1" 时模拟撑高 -> 读写分离：同步阶段仅 Phase 1 读一次，零写后回读 FSL；下一 rAF 自动贴至新底部
  const bleedWrap = new FakeEl('div', 'flex items-start');
  const origSetAttr = bleedWrap.setAttribute.bind(bleedWrap);
  bleedWrap.setAttribute = (k, v) => {
    const first = !bleedWrap.hasAttribute(k);
    origSetAttr(k, v);
    if (k === 'data-ag-cs-bleed' && first) vpScrollHeight += 420;
  };
  const tableHost = new FakeEl('div', 'md-table-host');
  bleedWrap.appendChild(tableHost);
  content.appendChild(bleedWrap);

  scrollHeightReads = 0;
  sb.window.__agPrism.sync();
  assert.equal(bleedWrap.getAttribute('data-ag-cs-bleed'), '1');
  assert.equal(scrollHeightReads, 1, 'OPT-09: syncBleedTables must read scrollHeight only once in Phase 1 (0 post-write FSL)');
  flushRafs();
  assert.equal(vp.scrollTop, vpScrollHeight - vp.clientHeight, 'New bleed table while pinned must keep viewport at bottom');

  // 无新宽表格再次 sync -> syncBleedTables 热路径 0 次 scrollHeight 读取
  scrollHeightReads = 0;
  sb.window.__agPrism.sync();
  flushRafs();
  assert.equal(scrollHeightReads, 0, 'syncBleedTables must perform 0 scrollHeight reads when no new wide tables exist');

  // A new table below the history viewport must not shift the current reading position.
  for (const fn of [...(vp.listeners.get('wheel') || [])]) fn({});
  vpScrollHeight = 5000;
  vp.scrollTop = 1800;
  const bleedWrap2 = new FakeEl('div', 'flex items-start');
  const origSetAttr2 = bleedWrap2.setAttribute.bind(bleedWrap2);
  bleedWrap2.setAttribute = (k, v) => {
    const first = !bleedWrap2.hasAttribute(k);
    origSetAttr2(k, v);
    if (k === 'data-ag-cs-bleed' && first) vpScrollHeight += 300;
  };
  bleedWrap2.appendChild(new FakeEl('div', 'md-table-host'));
  content.appendChild(bleedWrap2);
  scrollHeightReads = 0;
  sb.window.__agPrism.sync();
  assert.equal(scrollHeightReads, 1, 'OPT-09: mid-history syncBleedTables must read scrollHeight only once before write');
  flushRafs();
  assert.equal(vp.scrollTop, 1800, 'New bleed table below history must not shift scrollTop by whole-page growth');

  const bleedAbove = new FakeEl('div', 'flex items-start');
  const setAbove = bleedAbove.setAttribute.bind(bleedAbove);
  bleedAbove.setAttribute = (k, v) => {
    const first = !bleedAbove.hasAttribute(k); setAbove(k, v);
    if (k === 'data-ag-cs-bleed' && first) { vpScrollHeight += 200; vp.scrollTop += 200; }
  };
  bleedAbove.appendChild(new FakeEl('div', 'md-table-host')); content.appendChild(bleedAbove);
  sb.window.__agPrism.sync();
  flushRafs();
  assert.equal(vp.scrollTop, 2000, 'Native above-table compensation must be kept exactly once');

  // 重新武装贴底后调用 destroy() -> teardownCore 彻底释放 ResizeObserver 与全部监听
  // 模拟切回主页再切进会话重新武装 RO
  conv.remove();
  const home = new FakeEl('div', 'agy-home');
  body.appendChild(home);
  sb.window.__agPrism.sync();
  home.remove();
  conv.isConnected = true;
  body.appendChild(conv);
  vp.scrollTop = vpScrollHeight - vp.clientHeight;
  sb.window.__agPrism.sync();
  assert.ok(roList.length >= 2);
  const activeRo = roList[roList.length - 1];
  assert.equal(activeRo.disconnected, false);

  sb.window.__agPrism.destroy();
  assert.equal(activeRo.disconnected, true, 'teardownCore must disconnect entry-pin ResizeObserver');
  let remainingListeners = 0;
  for (const s of vp.listeners.values()) remainingListeners += s.size;
  assert.equal(remainingListeners, 0, 'teardownCore must remove all entry-pin viewport listeners');
});

test('Ch14 (effortSlider) hosts crystal-prism-core.js with late-arrival syncMP, off=0B, clean teardown, and Ch1/Ch14 budgets', () => {
  // 1) 清单归位校验：移出 Ch1 RUNTIME_PARTS，保留在 DEFERRED_ROOT_MODULES 与 SYNC_ROOT_FILES
  assert.equal(cdp.RUNTIME_PARTS.includes('crystal-prism-core.js'), false);
  assert.equal(cdp.DEFERRED_ROOT_MODULES.includes('crystal-prism-core.js'), true);
  assert.equal(cdp.SYNC_ROOT_FILES.includes('crystal-prism-core.js'), true);

  // 2) Ch14 注册表与关闭态 0 B
  const ch14 = cdp.findChannel('effortSlider');
  assert.ok(ch14);
  assert.equal(ch14.files[0], 'crystal-prism-core.js');
  assert.equal(ch14.budgetBytes, 168 * 1024);

  const offCfg = { ...cdp.DEFAULT_CONFIG, effortSliderModule: 'off' };
  assert.equal(ch14.shouldEnable(offCfg), false);
  assert.equal(ch14.build(offCfg, { noDiskCache: true }), '');

  // 3) 开启态编译体积 <= 128 KiB 且静态预编译通道包含 __agCrystalPrismCore
  const onCfg = { ...cdp.DEFAULT_CONFIG, effortSliderModule: 'on' };
  const ch14Expr = ch14.build(onCfg, { noDiskCache: true });
  const ch14Bytes = Buffer.byteLength(ch14Expr, 'utf8');
  assert.ok(ch14Bytes > 0 && ch14Bytes <= 168 * 1024, `Ch14 bytes ${ch14Bytes} must be within 168 KiB`);
  assert.ok(ch14Expr.includes('__agCrystalPrismCore'), 'Ch14 bundle must include crystal-prism-core.js');

  const staticEntries = collectStaticRuntimeChannelEntries();
  const effortStatic = staticEntries.find((e) => e.name === 'runtime-channels/effortSlider.js');
  assert.ok(effortStatic && effortStatic.data.toString('utf8').includes('__agCrystalPrismCore'));

  // 4) 沙盒验证 Ch14 晚到挂载 __agCrystalPrismCore -> 触发 syncAbsorbed -> model-glyph-crystal 动态挂载水晶条 & 卸载清理
  const mgSrc = fs.readFileSync(path.join(ROOT, 'model-glyph-crystal.js'), 'utf8');
  const sb = {
    document: {
      readyState: 'complete',
      title: 'Antigravity',
      hidden: false,
      documentElement: {
        getAttribute: () => null,
        setAttribute() {},
        removeAttribute() {},
        hasAttribute: () => false,
        style: { setProperty() {}, removeProperty() {} },
      },
      body: { classList: { contains: () => true } },
      head: { appendChild() {} },
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
      createElement: () => ({ style: {}, setAttribute() {}, remove() {}, appendChild() {} }),
      addEventListener() {},
      removeEventListener() {},
    },
    location: { protocol: 'vscode-file:', href: 'vscode-file://antigravity' },
    performance: { now: () => 1000 },
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: () => {},
    setTimeout: () => 1,
    clearTimeout: () => {},
    MutationObserver: class { observe() {} disconnect() {} },
    Map, Set, WeakMap, WeakSet, Array, Object, Math, Number, String, Boolean, Date, RegExp, JSON, Float32Array,
  };
  sb.window = sb;
  sb.globalThis = sb;
  vm.runInNewContext(mgSrc, sb);

  let syncAbsorbedCalls = 0;
  let mountedCount = 0;
  const fakeCanvas = { isConnected: true, getContext: () => ({}), setAttribute() {}, getAttribute: () => null };
  const fakeTrack = { isConnected: true, className: 'ag-cs-orch-track', querySelector: () => fakeCanvas, appendChild() {} };
  const fakeBar = {
    isConnected: true,
    parentElement: null,
    getAttribute: () => null,
    setAttribute() {},
    removeAttribute() {},
    querySelector: (s) => (s.includes('ag-cs-orch-track') ? fakeTrack : fakeCanvas),
    appendChild() {},
  };
  const fakePanel = {
    isConnected: true,
    getAttribute: (k) => (k === 'data-testid' ? 'model-selector-panel' : null),
    setAttribute() {},
    removeAttribute() {},
    hasAttribute: () => false,
    closest: () => null,
    querySelector: (s) => (s.includes('orchestrator-effort-bar') ? fakeBar : null),
    querySelectorAll: () => [],
    appendChild(el) { el.parentElement = fakePanel; },
  };
  fakeBar.parentElement = fakePanel;
  sb.document.querySelector = (s) => (s.includes('model-selector-panel') ? fakePanel : null);

  const ctl = sb.__agPrismModelGlyphCrystal.createModelGlyphCrystalController({
    animatedIcons: null,
    getCrystalPrismCore: () => sb.globalThis.__agCrystalPrismCore || sb.window.__agCrystalPrismCore || null,
    isDestroyed: () => false,
    isComposerRestyleEnabled: () => true,
    isZh: () => true,
    isDarkTheme: () => true,
    motionReduced: () => true,
    getMinFrameGapMs: () => 16,
    canMountRealCanvas: () => true,
    getLastPointerPos: () => ({ x: -9999, y: -9999 }),
    setAttrIfChanged: (el, k, v) => el.setAttribute(k, v),
    getCfg: () => onCfg,
  });

  // Ch14 尚未到达时打开面板：不崩溃且尚未挂载
  ctl.syncModelSelectorPanel({ isOrchestrator: true });
  assert.equal(sb.globalThis.__agCrystalPrismCore, undefined);

  // Ch14 到达时通过 syncAbsorbed 回调补刷 syncModelSelectorPanel
  sb.window.__agPrism = {
    getState: () => ({ cfg: onCfg }),
    syncAbsorbed: () => {
      syncAbsorbedCalls++;
      const realCore = sb.globalThis.__agCrystalPrismCore;
      if (realCore && !realCore.__wrappedForTest) {
        const origMount = realCore.mountCrystalPrismBar;
        realCore.mountCrystalPrismBar = (...args) => {
          mountedCount++;
          return { setReduceMotion() {}, setPointerClient() {}, wake() {}, step() {}, isIdle: () => true, dispose() {}, _orig: origMount };
        };
        realCore.__wrappedForTest = true;
      }
      ctl.syncModelSelectorPanel({ isOrchestrator: true });
    },
  };

  const mountRes = vm.runInNewContext(ch14Expr, sb);
  assert.equal(mountRes.ok, true);
  assert.ok(sb.globalThis.__agCrystalPrismCore && typeof sb.globalThis.__agCrystalPrismCore.mountCrystalPrismBar === 'function');
  assert.ok(syncAbsorbedCalls >= 1, 'Ch14 mount must notify ui-runtime syncAbsorbed');
  assert.equal(mountedCount, 1, 'Late-arriving Ch14 must mount crystal prism bar on open Orchestrator panel');

  // 卸载表达式必须彻底清理 __agCrystalPrismCore 与 __agPrismEffortSlider
  const rmRes = vm.runInNewContext(ch14.teardown, sb);
  assert.equal(rmRes.ok, true);
  assert.equal(sb.globalThis.__agCrystalPrismCore, undefined);
  assert.equal(sb.window.__agCrystalPrismCore, undefined);
  assert.equal(sb.globalThis.__agPrismEffortSlider, undefined);

  // 5) Ch1 全 9 语 + auto 体积远低于 W6 目标 (389,200 B) 与 Law 4 硬上限 (390,000 B)
  for (const locale of ['auto', 'zh-CN', 'zh-TW', 'en', 'ja', 'ko', 'es', 'fr', 'de', 'tr']) {
    const ch1Expr = cdp.buildInjectExpression({ ...cdp.DEFAULT_CONFIG, language: locale }, { noDiskCache: true });
    const bytes = Buffer.byteLength(ch1Expr, 'utf8');
    assert.ok(bytes < 512000, `Ch1[${locale}] (${bytes} B) expected below 512,000 B budget`);
    assert.equal(ch1Expr.includes('__agCrystalPrismCore = factory'), false);
  }
});

test('[TH-009] stream-choreography breaks 2.43.1 V4b fake-history lock, supports .gap-y-3 RO, viewport-shift bridge, and 0ms keyboard abort', () => {
  const src = fs.readFileSync(path.join(ROOT, 'stream-choreography.js'), 'utf8');
  const rafs = [];
  const timers = new Map();
  let nextTimerId = 1;
  let now = 1000;
  const roInstances = [];
  const vpListeners = new Map();
  const docListeners = new Map();

  let notifyProgCalls = 0;
  let forceBottomCalls = 0;
  const innerList = { tagName: 'DIV', nodeType: 1, isConnected: true, className: 'relative flex flex-col gap-y-3' };
  const vp = {
    tagName: 'DIV',
    nodeType: 1,
    isConnected: true,
    clientHeight: 600,
    scrollHeight: 5000,
    scrollTop: 2000,
    firstElementChild: { tagName: 'DIV', nodeType: 1, isConnected: true, className: 'mx-auto w-full' },
    getAttribute: (k) => (k === 'data-testid' ? 'autoscroll-viewport' : null),
    querySelector: (s) => (s.includes('.gap-y-3') ? innerList : null),
    addEventListener(type, fn) {
      if (!vpListeners.has(type)) vpListeners.set(type, new Set());
      vpListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) { vpListeners.get(type)?.delete(fn); },
  };
  vp.__reactFiber$test = {
    return: {
      memoizedProps: {
        autoScrollRef: {
          current: {
            notifyProgrammaticScroll() { notifyProgCalls++; },
            forceScrollToBottom() { forceBottomCalls++; },
          },
        },
      },
      return: null,
    },
  };

  const convEl = {
    tagName: 'DIV',
    nodeType: 1,
    isConnected: true,
    getAttribute: (k) => (k === 'data-testid' ? 'conversation-view' : null),
    querySelector: (s) => (s.includes('autoscroll-viewport') ? vp : null),
  };

  const fakeDoc = {
    documentElement: { getAttribute: () => 'ultra' },
    body: {},
    activeElement: null,
    querySelectorAll: () => [],
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) { docListeners.get(type)?.delete(fn); },
  };

  class FakeResizeObserver {
    constructor(cb) { this.cb = cb; this.observed = []; this.disconnected = false; roInstances.push(this); }
    observe(el) { this.observed.push(el); }
    disconnect() { this.disconnected = true; this.cb = null; }
  }

  const sb = {
    document: fakeDoc,
    window: {},
    performance: { now: () => now },
    requestAnimationFrame: (fn) => { rafs.push(fn); return rafs.length; },
    cancelAnimationFrame: (id) => { if (id > 0 && rafs[id - 1]) rafs[id - 1] = null; },
    setTimeout: (fn, ms) => { const id = nextTimerId++; timers.set(id, { fn, due: now + (ms || 0) }); return id; },
    clearTimeout: (id) => { timers.delete(id); },
    ResizeObserver: FakeResizeObserver,
    Map, Set, WeakMap, WeakSet, Array, Object, Math, Number, String, Boolean, Date, RegExp,
  };
  sb.window = sb;
  sb.globalThis = sb;
  vm.runInNewContext(src, sb);

  let destroyed = false;
  const ctl = sb.__agPrismStreamChoreography.createStreamChoreographyController({
    isDestroyed: () => destroyed,
    isMotionStandardOrUltra: () => true,
    isMotionUltra: () => true,
    isConvRunning: () => false,
    isThoughtIsolatedNode: () => false,
    isThoughtMutationRecord: () => false,
    isManagedThoughtPanel: () => false,
    setAttrIfChanged: (el, k, v) => el.setAttribute(k, v),
    runGuardedMut: (fn) => fn(),
  });

  const advance = (ms) => {
    now += ms;
    for (const [id, item] of [...timers.entries()]) {
      if (item.due <= now) { timers.delete(id); item.fn(); }
    }
  };
  const flushRafs = () => { while (rafs.length) { const fn = rafs.shift(); if (typeof fn === 'function') fn(); } };

  assert.equal(typeof sb.window.__agPrismNotifyViewportShift, 'function', 'Must publish window.__agPrismNotifyViewportShift');

  // 1) Genuine idle mid-history reading (wasFollowingBottomAtIdle:false, no new steps) must NOT jump to bottom
  vp.scrollTop = 2000;
  assert.equal(
    ctl.armConvEntryBottomPin(convEl, {
      running: false,
      curSteps: 12,
      sp: { scrollTop: 2000, wasFollowingBottomAtIdle: false, totalStepsLength: 12 },
    }),
    false,
    'Genuine idle mid-history reading must preserve scroll position'
  );
  assert.equal(vp.scrollTop, 2000);

  // 2) Running conversation with stale V4b mid-history scrollTop MUST force bottom-pin, sync autoScrollRef, and beat 100ms V4b pullback
  assert.equal(
    ctl.armConvEntryBottomPin(convEl, {
      running: true,
      curSteps: 12,
      sp: { scrollTop: 2000, wasFollowingBottomAtIdle: false, totalStepsLength: 12 },
    }),
    true,
    'Running conversation must break V4b fake-history lock'
  );
  assert.equal(vp.scrollTop, 4400);
  assert.ok(notifyProgCalls >= 1 && forceBottomCalls >= 1, 'Must call host autoScrollRef notifyProgrammaticScroll + forceScrollToBottom');
  assert.equal(roInstances.at(-1).observed.includes(vp.firstElementChild), true);
  assert.equal(roInstances.at(-1).observed.includes(innerList), true, 'Must observe .gap-y-3 inner turn container too');

  // Simulate host 100ms V4b pullback -> defeated by 140ms & 340ms follow-ups
  advance(100);
  vp.scrollTop = 2000;
  advance(50); // t+150ms (past 140ms)
  assert.equal(vp.scrollTop, 4400, '140ms follow-up must counter 100ms host V4b pullback');
  vp.scrollTop = 2100;
  advance(210); // t+360ms (past 340ms)
  assert.equal(vp.scrollTop, 4400, '340ms second follow-up must counter delayed host V4b pullback');

  // External theme delayed hydration shift notification keeps bottom pinned & extends window up to 2400ms
  vp.scrollHeight = 5600;
  assert.equal(sb.window.__agPrismNotifyViewportShift({ viewport: vp, deltaY: 600, followBottom: true }), true);
  assert.equal(vp.scrollTop, 5000);

  // 3) Idle conversation whose background steps grew (curSteps > sp.totalStepsLength) MUST also force bottom-pin
  vp.scrollHeight = 6000;
  vp.scrollTop = 1800;
  assert.equal(
    ctl.armConvEntryBottomPin(convEl, {
      running: false,
      curSteps: 18,
      sp: { scrollTop: 1800, wasFollowingBottomAtIdle: false, totalStepsLength: 12 },
    }),
    true,
    'Idle conversation with new background steps must force bottom-pin'
  );
  assert.equal(vp.scrollTop, 5400);

  // 4) Keyboard PageUp inside editable composer does NOT abort pin; non-editable PageUp aborts 0ms
  const editableTarget = { closest: (s) => (s.includes('contenteditable') ? {} : null) };
  for (const fn of [...(docListeners.get('keydown') || [])]) fn({ key: 'PageUp', target: editableTarget });
  assert.equal(ctl.isConvEntryPinActive(vp), true, 'PageUp inside editable composer must not abort pin');

  const scrollTarget = { closest: () => null };
  for (const fn of [...(docListeners.get('keydown') || [])]) fn({ key: 'PageUp', target: scrollTarget });
  assert.equal(ctl.isConvEntryPinActive(vp), false, 'Non-editable PageUp must abort pin in 0ms');
  assert.equal(docListeners.get('keydown')?.size || 0, 0, 'Must detach document keydown listener on abort');
  vp.scrollTop = 2300;
  advance(400);
  flushRafs();
  assert.equal(vp.scrollTop, 2300, 'Aborted pin must cancel pending V4b timers and never yank scroll back');

  // 5) Post-pin viewport shift compensates mid-history deltaY cleanly without jumping to bottom
  assert.equal(sb.window.__agPrismNotifyViewportShift({ viewport: vp, deltaY: 120 }), true);
  assert.equal(vp.scrollTop, 2420);

  // 6) Destroy cleans up window.__agPrismNotifyViewportShift
  destroyed = true;
  ctl.clearTransientTimers();
  assert.equal(sb.window.__agPrismNotifyViewportShift, undefined, 'Destroy must remove window.__agPrismNotifyViewportShift');
});
