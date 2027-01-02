import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { readUiRuntimeSource } from './helpers/read-ui-runtime.mjs';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

const motionEngine = require(path.join(ROOT_DIR, 'motion-engine.js'));
const animatedIcons = require(path.join(ROOT_DIR, 'animated-icons.js'));

const REQUIRED_ICONS_WITH_PARTS = [
  ['panel-left', ['.ai-part-rail']],
  ['panel-right', ['.ai-part-rail']],
  ['sparkles-pen', ['.ai-part-pen', '.ai-part-spark']],
  ['search', ['.ai-part-lens']],
  ['pin', ['.ai-part-pin']],
  ['clock-history', ['.ai-part-hand']],
  ['folder-workspace', ['.ai-part-flap']],
  ['settings-gear', ['.ai-part-gear']],
  ['trash-sweep', ['.ai-part-lid', '.ai-part-bin']],
  ['copy-check', ['.ai-part-copy', '.ai-part-check']],
  ['plus-spin', ['.ai-part-plus']],
  ['arrow-up-launch', ['.ai-part-arrow']],
  ['chevron-right', ['.ai-part-chevron']],
  ['chevron-down', ['.ai-part-chevron']],
  ['more-horizontal', ['.ai-part-d1', '.ai-part-d2', '.ai-part-d3']],
  ['radar-pulse', ['.ai-part-wave', '.ai-part-core']],
  ['sliders-tune', ['.ai-part-k1', '.ai-part-k2', '.ai-part-k3']],
  ['sun-moon', ['.ai-part-celestial', '.ai-part-rays']],
  ['layers-stack', ['.ai-part-top', '.ai-part-mid', '.ai-part-bot']],
  ['zap-bolt', ['.ai-part-bolt']],
  ['alert-triangle', ['.ai-part-triangle', '.ai-part-mark']],
  ['x-close', ['.ai-part-cross']],
];

function createMockElement(tagName = 'div', attrs = {}) {
  const attrMap = new Map(Object.entries(attrs));
  const children = [];
  const listeners = new Map();
  const animateCalls = [];

  const el = {
    tagName: tagName.toUpperCase(),
    style: {},
    children,
    parentElement: null,
    animateCalls,
    setAttribute(k, v) {
      attrMap.set(k, String(v));
    },
    getAttribute(k) {
      return attrMap.has(k) ? attrMap.get(k) : null;
    },
    appendChild(child) {
      child.parentElement = el;
      children.push(child);
      return child;
    },
    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === el) return true;
        cur = cur.parentElement;
      }
      return false;
    },
    matches(selector) {
      if (selector === ':focus-visible') return true;
      for (const token of selector.split(',').map((s) => s.trim())) {
        if (token === tagName.toLowerCase()) return true;
        if (token === '[data-anim-icon]' && attrMap.has('data-anim-icon')) return true;
        if (token.startsWith('.')) {
          const cls = (attrMap.get('class') || '').split(/\s+/);
          if (cls.includes(token.slice(1))) return true;
        }
      }
      return false;
    },
    closest(selector) {
      let cur = el;
      while (cur) {
        if (typeof cur.matches === 'function' && cur.matches(selector)) return cur;
        cur = cur.parentElement;
      }
      return null;
    },
    querySelectorAll(selector) {
      const out = [];
      function walk(node) {
        for (const ch of node.children) {
          if (ch.matches(selector)) out.push(ch);
          walk(ch);
        }
      }
      walk(el);
      return out;
    },
    querySelector(selector) {
      return el.querySelectorAll(selector)[0] || null;
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      if (listeners.has(type)) listeners.get(type).delete(fn);
    },
    dispatch(type, eventInit = {}) {
      const set = listeners.get(type);
      if (!set) return;
      for (const fn of set) fn({ type, target: el, ...eventInit });
    },
    listenerCount(type) {
      return listeners.has(type) ? listeners.get(type).size : 0;
    },
    animate(keyframes, options) {
      let cancelled = false;
      const anim = {
        keyframes,
        options,
        get cancelled() {
          return cancelled;
        },
        finished: Promise.resolve(),
        cancel() {
          cancelled = true;
        },
        commitStyles() {},
      };
      animateCalls.push(anim);
      return anim;
    },
  };
  return el;
}

test('UMD 双端导出与 < 35KB 零依赖体积契约', () => {
  assert.equal(globalThis.__agMotionEngine, motionEngine);
  assert.equal(globalThis.__agAnimatedIcons, animatedIcons);

  const engineBytes = fs.statSync(path.join(ROOT_DIR, 'motion-engine.js')).size;
  const iconsSrc = fs.readFileSync(path.join(ROOT_DIR, 'animated-icons.js'), 'utf8');
  const hostCtlIdx = iconsSrc.indexOf('const EXT_ZH_UI_SEL');
  assert.ok(hostCtlIdx > 0, 'animated-icons.js must expose host icon controller section');
  const iconCoreBytes = Buffer.byteLength(iconsSrc.slice(0, hostCtlIdx), 'utf8');
  const iconsBytes = fs.statSync(path.join(ROOT_DIR, 'animated-icons.js')).size;
  const totalCoreBytes = engineBytes + iconCoreBytes;
  const totalBytes = engineBytes + iconsBytes;

  assert.ok(
    totalCoreBytes < 35 * 1024,
    `Expected core SVG icons + motion engine < 35840 bytes, got ${totalCoreBytes} bytes (${engineBytes} + ${iconCoreBytes})`
  );
  assert.ok(
    totalBytes < 48 * 1024 && iconsBytes <= 40 * 1024,
    `Expected combined motion-engine + animated-icons < 49152 bytes (animated-icons <= 40KB), got ${totalBytes} bytes (${engineBytes} + ${iconsBytes})`
  );
});

test('springLinear 二阶阻尼谐振子物理收敛性（欠阻尼过冲 / 过阻尼无超调 / 精确锚点）', () => {
  const std = motionEngine.springLinear({ stiffness: 380, damping: 26, mass: 1 });
  assert.match(std.easing, /^linear\(0, .*, 1\)$/);
  assert.equal(std.samples[0], 0);
  assert.equal(std.samples[std.samples.length - 1], 1);
  assert.ok(std.durationMs >= 180 && std.durationMs <= 1200, `Unexpected durationMs: ${std.durationMs}`);
  assert.ok(Math.abs(1 - std.solveAt(std.durationMs / 1000)) <= 0.002);

  const bouncy = motionEngine.springLinear({ stiffness: 420, damping: 12, mass: 1 });
  const maxSample = Math.max(...bouncy.samples);
  assert.ok(maxSample > 1.05, `Expected underdamped overshoot > 1.05, got ${maxSample}`);
  assert.equal(bouncy.samples[bouncy.samples.length - 1], 1);

  const overdamped = motionEngine.springLinear({ stiffness: 200, damping: 90, mass: 1 });
  const maxOver = Math.max(...overdamped.samples);
  assert.ok(maxOver <= 1.0001, `Expected overdamped no overshoot, got ${maxOver}`);
});

test('spring / stagger / glideIndicator / drawStroke 与 prefers-reduced-motion 保护', () => {
  const box = createMockElement('div');
  const h1 = motionEngine.spring(box, [{ opacity: 0 }, { opacity: 1 }], { stiffness: 400, damping: 28 });
  assert.equal(box.animateCalls.length, 1);
  assert.equal(box.animateCalls[0].cancelled, false);

  const h2 = motionEngine.spring(box, [{ opacity: 0.5 }, { opacity: 1 }], { stiffness: 400, damping: 28 });
  assert.equal(box.animateCalls.length, 2);
  assert.equal(box.animateCalls[0].cancelled, true);
  assert.ok(h1 && h2);

  const quietEl = createMockElement('div');
  motionEngine.spring(
    quietEl,
    [{ transform: 'translateY(12px)', opacity: 0 }, { transform: 'translateY(0px)', opacity: 1 }],
    { fill: 'forwards', reducedMotion: true }
  );
  assert.equal(quietEl.animateCalls.length, 0);
  assert.equal(quietEl.style.opacity, '1');

  const items = [createMockElement('li'), createMockElement('li'), createMockElement('li')];
  const group = motionEngine.stagger(items, [{ opacity: 0 }, { opacity: 1 }], { delayStep: 30 });
  assert.equal(group.length, 3);
  assert.equal(items[0].animateCalls[0].options.delay, 0);
  assert.equal(items[1].animateCalls[0].options.delay, 30);
  assert.equal(items[2].animateCalls[0].options.delay, 60);

  const pill = createMockElement('div');
  motionEngine.glideIndicator(
    pill,
    { left: 12, top: 100, width: 200, height: 32 },
    { left: 12, top: 140, width: 200, height: 32 }
  );
  assert.equal(pill.animateCalls.length, 1);
  assert.match(pill.animateCalls[0].keyframes[0].transform, /translate3d\(0\.00px, -40\.00px, 0\)/);

  const checkPath = createMockElement('path', { 'data-path-length': '22' });
  motionEngine.drawStroke(checkPath);
  assert.equal(checkPath.style.strokeDasharray, '23');
  assert.equal(checkPath.animateCalls.length, 1);
});

test('renderGoogleSparkOrbitSvg 正统四色高斯柔光单体星：亮暗四色饱满且零固定 ID 冲突', () => {
  const svgColor = animatedIcons.renderGoogleSparkOrbitSvg({ size: 18, tier: 'auto', monochrome: false });
  assert.match(svgColor, /^<svg\b[^>]*viewBox="0 0 24 24"[^>]*>.*<\/svg>$/);
  assert.ok(!svgColor.includes('<linearGradient'), 'Must not contain <linearGradient>');
  assert.ok(!svgColor.includes('<radialGradient'), 'Must not contain <radialGradient>');
  assert.ok(!/\bid="/i.test(svgColor), 'Must not contain any fixed id="..." attribute');
  assert.ok(!svgColor.includes('21.751'), 'Legacy boomerang arch path must be completely eliminated');

  assert.ok(svgColor.includes('#4285F4'), 'Missing Google Cobalt Blue');
  assert.ok(svgColor.includes('#EA4335'), 'Missing Google Coral Red');
  assert.ok(svgColor.includes('#FBBC04'), 'Missing Google Amber Yellow');
  assert.ok(svgColor.includes('#34A853'), 'Missing Google Emerald Green');
  assert.ok(svgColor.includes('clip-path:path('), 'Missing single-silhouette clip-path mesh blur');
  assert.ok(svgColor.includes('data-monochrome="false"'));

  const svgMono = animatedIcons.renderGoogleSparkOrbitSvg({ size: 16, monochrome: true });
  assert.ok(!svgMono.includes('#4285F4'));
  assert.ok(svgMono.includes('currentColor'));
  assert.ok(svgMono.includes('data-monochrome="true"'));

  const svgXhigh = animatedIcons.renderGoogleSparkOrbitSvg({ tier: 'xhigh' });
  assert.ok(svgXhigh.includes('ai-part-orbit-outer'));
  const dataUri = animatedIcons.renderGoogleSparkOrbitDataUri({ size: 32 });
  assert.match(dataUri, /^data:image\/svg\+xml,/);
});

test('全部 22 枚微动态图标 SVG 合法性、24x24 描边规范与 .ai-part-* 子节点完整性', () => {
  assert.equal(animatedIcons.ICON_NAMES.length, 22, `Expected all 22 icons, got ${animatedIcons.ICON_NAMES.length}`);
  // panel-right 必须是 panel-left 的镜像：同一外框 + 右轨 M14.8 4v16（左轨 M9.2 4v16）
  const rightSvg = animatedIcons.renderIcon('panel-right', { size: 15 });
  assert.ok(rightSvg.includes('M14.8 4v16'), 'panel-right must draw the right-side rail M14.8 4v16');
  assert.ok(rightSvg.includes('<rect class="ai-part-frame" x="3" y="4" width="18" height="16" rx="3"/>'), 'panel-right must reuse the exact panel-left frame');
  assert.ok(animatedIcons.renderIcon('panel-left', { size: 15 }).includes('M9.2 4v16'), 'panel-left rail must stay M9.2 4v16');
  const rightSpec = animatedIcons.ICON_SPECS['panel-right'];
  assert.equal(rightSpec.hover[0].origin, '14.8px 12px');
  assert.deepEqual(rightSpec.states.collapse[0].keyframes.map((k) => k.transform), ['translateX(0px)', 'translateX(2.2px)', 'translateX(0px)']);
  assert.deepEqual(rightSpec.states.expand[0].keyframes.map((k) => k.transform), ['translateX(2px)', 'translateX(-2.2px)', 'translateX(0px)']);

  for (const [iconName, requiredSelectors] of REQUIRED_ICONS_WITH_PARTS) {
    const svg = animatedIcons.renderIcon(iconName, { size: 15 });
    assert.ok(svg.length > 60, `Icon "${iconName}" rendered empty or invalid SVG`);
    assert.match(svg, /^<svg\b[^>]*data-anim-icon="[^"]+"[^>]*>.*<\/svg>$/);
    assert.ok(svg.includes('viewBox="0 0 24 24"'), `${iconName} missing 24x24 viewBox`);
    assert.ok(svg.includes('stroke-width="1.8"'), `${iconName} missing stroke-width="1.8"`);
    assert.ok(svg.includes('stroke-linecap="round"'), `${iconName} missing stroke-linecap="round"`);
    assert.ok(svg.includes('stroke-linejoin="round"'), `${iconName} missing stroke-linejoin="round"`);
    assert.ok(!/\bid="/i.test(svg), `${iconName} must not contain fixed id attribute`);
    assert.ok(animatedIcons.ICON_SPECS[iconName], `${iconName} missing entry in ICON_SPECS`);

    for (const partSel of requiredSelectors) {
      const clsName = partSel.replace(/^\./, '');
      const re = new RegExp(`class="[^"]*\\b${clsName}\\b[^"]*"`);
      assert.match(svg, re, `Icon "${iconName}" missing sub-part class "${clsName}"`);
    }
  }
});

test('bindMicroInteractions 幂等事件委托与 triggerIcon(copyBtn, "check") 状态切换', () => {
  const root = createMockElement('div');
  const b1 = motionEngine.bindMicroInteractions(root, { cooldownMs: 120 });
  const b2 = motionEngine.bindMicroInteractions(root, { cooldownMs: 120 });
  assert.equal(b1, b2, 'bindMicroInteractions must be idempotent on same root');
  assert.equal(root.listenerCount('pointerover'), 1);

  const btn = createMockElement('button');
  const svg = createMockElement('svg', { 'data-anim-icon': 'copy-check', class: 'ag-anim-icon' });
  const copyGroup = createMockElement('g', { class: 'ai-part-copy' });
  const copyFront = createMockElement('rect', { class: 'ai-part-copy-front' });
  const copyBack = createMockElement('path', { class: 'ai-part-copy-back' });
  const checkPath = createMockElement('path', { class: 'ai-part-check', 'data-path-length': '22' });
  copyGroup.appendChild(copyBack);
  copyGroup.appendChild(copyFront);
  svg.appendChild(copyGroup);
  svg.appendChild(checkPath);
  btn.appendChild(svg);
  root.appendChild(btn);

  root.dispatch('pointerover', { target: btn, relatedTarget: root });
  assert.equal(copyFront.animateCalls.length, 1);
  assert.equal(copyBack.animateCalls.length, 1);

  root.dispatch('pointerover', { target: btn, relatedTarget: root });
  assert.equal(copyFront.animateCalls.length, 1);

  const res = motionEngine.triggerIcon(btn, 'check');
  assert.equal(res.iconName, 'copy-check');
  assert.equal(svg.getAttribute('data-icon-state'), 'check');
  assert.equal(copyGroup.style.opacity, '0');
  assert.equal(checkPath.style.opacity, '1');
  assert.ok(checkPath.animateCalls.length >= 1, 'Expected stroke/scale animation on .ai-part-check');

  b1.unbind();
  assert.equal(root.listenerCount('pointerover'), 0);
});

test('syncHostAnimatedIcons: 粘贴附件删除按钮 (×) 不得被误判为 plus-spin (+)，新增附件按钮保持识别', () => {
  const vm = require('node:vm');
  const cdp = require(path.join(ROOT_DIR, 'cdp.js'));
  const uiSrc = readUiRuntimeSource();

  const makeEl = (tag, attrsObj = {}) => {
    const attrs = new Map(Object.entries(attrsObj));
    const el = {
      nodeType: 1,
      tagName: tag.toUpperCase(),
      nodeName: tag.toUpperCase(),
      className: attrsObj.class || '',
      style: { setProperty() {}, removeProperty() {}, getPropertyValue: () => '' },
      classList: {
        add(...cs) { el.className = [...new Set([...el.className.split(/\s+/).filter(Boolean), ...cs])].join(' '); },
        remove(...cs) { el.className = el.className.split(/\s+/).filter((c) => c && !cs.includes(c)).join(' '); },
        contains: (c) => el.className.split(/\s+/).includes(c),
        toggle: () => false,
      },
      childNodes: [],
      children: [],
      isConnected: true,
      hidden: false,
      parentNode: null,
      parentElement: null,
      getAttribute(k) { return k === 'class' ? (el.className || null) : (attrs.has(k) ? attrs.get(k) : null); },
      setAttribute(k, v) { const sv = String(v); attrs.set(k, sv); if (k === 'class') el.className = sv; },
      hasAttribute(k) { return k === 'class' ? Boolean(el.className) : attrs.has(k); },
      removeAttribute(k) { attrs.delete(k); if (k === 'class') el.className = ''; },
      appendChild(c) { c.parentNode = c.parentElement = el; el.childNodes.push(c); if (c.nodeType === 1) el.children.push(c); return c; },
      insertBefore(c, ref) {
        c.parentNode = c.parentElement = el;
        const i = el.childNodes.indexOf(ref);
        if (i >= 0) el.childNodes.splice(i, 0, c); else el.childNodes.push(c);
        if (c.nodeType === 1) {
          const j = el.children.indexOf(ref);
          if (j >= 0) el.children.splice(j, 0, c); else el.children.push(c);
        }
        return c;
      },
      remove() {
        el.isConnected = false;
        if (el.parentElement) {
          el.parentElement.childNodes = el.parentElement.childNodes.filter((n) => n !== el);
          el.parentElement.children = el.parentElement.children.filter((n) => n !== el);
        }
      },
      insertAdjacentHTML(_pos, html) {
        const iconM = /data-anim-icon="([^"]+)"/.exec(html);
        const span = makeEl('svg', { class: 'ag-anim-icon', 'data-anim-icon': iconM ? iconM[1] : '' });
        el.appendChild(span);
      },
      matches(sel) {
        return String(sel).split(',').map((s) => s.trim()).some((tok) => {
          if (tok === 'button') return el.tagName === 'BUTTON';
          if (tok === 'svg') return el.tagName === 'SVG';
          if (tok === '[role="button"]') return el.getAttribute('role') === 'button';
          if (tok.startsWith('.')) return el.classList.contains(tok.slice(1));
          const am = /^\[([a-zA-Z0-9_-]+)(?:="([^"]*)")?\]$/.exec(tok);
          if (am) return am[2] === undefined ? el.hasAttribute(am[1]) : el.getAttribute(am[1]) === am[2];
          return false;
        });
      },
      closest(sel) {
        for (let c = el; c && c.nodeType === 1; c = c.parentElement) if (c.matches(sel)) return c;
        return null;
      },
      querySelector(sel) { return el.querySelectorAll(sel)[0] || null; },
      querySelectorAll(sel) {
        const out = [];
        const walk = (n) => { for (const c of n.children) { if (c.matches(sel)) out.push(c); walk(c); } };
        walk(el);
        return out;
      },
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 24, height: 24 }),
    };
    return el;
  };

  const html = makeEl('html');
  const body = makeEl('body');
  const inputBox = makeEl('div', { 'data-testid': 'agent-input-box' });
  const previewWrap = makeEl('div');

  const removeAttachBtn = makeEl('button', { 'aria-label': 'Remove attachment', 'data-tooltip-id': 'remove-attachment' });
  removeAttachBtn.appendChild(makeEl('svg', { class: 'lucide lucide-x' }));

  const deleteZhBtn = makeEl('button', { title: '移除附件' });
  deleteZhBtn.appendChild(makeEl('svg', { class: 'w-3 h-3' }));

  const closeUploadBtn = makeEl('button', { 'aria-label': 'Delete uploaded context' });
  closeUploadBtn.appendChild(makeEl('svg', { class: 'w-3 h-3' }));

  const addAttachBtn = makeEl('button', { 'aria-label': 'Add context' });
  addAttachBtn.appendChild(makeEl('svg', { class: 'w-4 h-4' }));

  previewWrap.appendChild(removeAttachBtn);
  previewWrap.appendChild(deleteZhBtn);
  previewWrap.appendChild(closeUploadBtn);
  previewWrap.appendChild(addAttachBtn);
  inputBox.appendChild(previewWrap);
  body.appendChild(inputBox);
  html.appendChild(body);

  const doc = {
    nodeType: 9,
    documentElement: html,
    head: makeEl('head'),
    body,
    hidden: false,
    readyState: 'complete',
    activeElement: null,
    hasFocus: () => true,
    createElement: (t) => makeEl(t),
    createElementNS: (_ns, t) => makeEl(t),
    getElementById: () => null,
    querySelector: (s) => html.querySelector(s),
    querySelectorAll: (s) => html.querySelectorAll(s),
    addEventListener() {},
    removeEventListener() {},
  };
  const win = {
    document: doc,
    location: { href: 'vscode-file://vscode-app/index.html', pathname: '/' },
    navigator: { language: 'zh-CN' },
    devicePixelRatio: 1,
    innerWidth: 1280,
    innerHeight: 800,
    performance: { now: () => 1000 },
    setTimeout: () => 1,
    clearTimeout() {},
    setInterval: () => 1,
    clearInterval() {},
    requestAnimationFrame: () => 1,
    cancelAnimationFrame() {},
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    getComputedStyle: () => ({ display: 'block', visibility: 'visible', position: 'static', getPropertyValue: () => '' }),
    MutationObserver: class { observe() {} disconnect() {} takeRecords() { return []; } },
    IntersectionObserver: class { observe() {} unobserve() {} disconnect() {} },
    ResizeObserver: class { observe() {} unobserve() {} disconnect() {} },
    addEventListener() {},
    removeEventListener() {},
    __agAnimatedIcons: { renderIcon: (name) => `<svg class="ag-anim-icon" data-anim-icon="${name}"></svg>` },
    Map, Set, WeakMap, WeakSet, Array, Object, Math, Number, String, Boolean, Promise, RegExp, JSON, Error,
  };
  win.window = win.globalThis = win.self = win;
  vm.runInNewContext(fs.readFileSync(path.join(ROOT_DIR, 'animated-icons.js'), 'utf8'), win);
  win.__agAnimatedIcons = {
    ...win.__agAnimatedIcons,
    renderIcon: (name) => `<svg class="ag-anim-icon" data-anim-icon="${name}"></svg>`,
  };
  vm.runInNewContext(uiSrc, win);
  win.__agCsUiMain({ ...cdp.DEFAULT_CONFIG, motionLevel: 'standard', smoothCaret: false, mascot: 'off' });
  try {
    win.__agPrism.sync();
    assert.equal(removeAttachBtn.getAttribute('data-ag-cs-icon-injected'), null, 'Remove attachment button must keep host × icon');
    assert.equal(deleteZhBtn.getAttribute('data-ag-cs-icon-injected'), null, '移除附件 button must keep host × icon');
    assert.equal(closeUploadBtn.getAttribute('data-ag-cs-icon-injected'), null, 'Delete uploaded context button must keep host × icon');
    assert.equal(addAttachBtn.getAttribute('data-ag-cs-icon-injected'), 'plus-spin', 'Genuine Add context button must still use plus-spin');
  } finally {
    win.__agPrism.destroy();
  }
});
