import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';

const ROOT = path.resolve(import.meta.dirname, '..');
const UI_RUNTIME_FILE = path.join(ROOT, 'ui-runtime.js');
const SIDEBAR_CLIENT_FILE = path.join(ROOT, 'vendor', 'sidebar-studio', 'sidebar-client.js');

function makeMiniNode(tagName = 'DIV') {
  const attrs = new Map();
  const styles = new Map();
  const stylePrio = new Map();
  const classes = new Set();
  const children = [];
  const listeners = new Map();

  const styleObj = {
    setProperty(k, v, p = '') {
      styles.set(String(k), String(v));
      stylePrio.set(String(k), String(p || ''));
    },
    getPropertyValue(k) {
      return styles.get(String(k)) || '';
    },
    getPropertyPriority(k) {
      return stylePrio.get(String(k)) || '';
    },
    removeProperty(k) {
      styles.delete(String(k));
      stylePrio.delete(String(k));
    },
  };

  const matchSimple = (el, sel) => {
    let s = String(sel || '').trim();
    if (!s) return false;
    if (s.includes(',')) return s.split(',').some((p) => matchSimple(el, p));
    if (/\s+/.test(s)) {
      const parts = s.split(/\s+/);
      if (!matchSimple(el, parts[parts.length - 1])) return false;
      let cur = el.parentElement;
      for (let i = parts.length - 2; i >= 0; i--) {
        let ok = false;
        while (cur) {
          if (matchSimple(cur, parts[i])) {
            ok = true;
            cur = cur.parentElement;
            break;
          }
          cur = cur.parentElement;
        }
        if (!ok) return false;
      }
      return true;
    }
    const attrRe = /\[([a-zA-Z0-9_-]+)(?:="([^"]*)")?\]/g;
    const attrChecks = [...s.matchAll(attrRe)];
    s = s.replace(attrRe, '');
    const idChecks = [...s.matchAll(/#([a-zA-Z0-9_-]+)/g)];
    s = s.replace(/#[a-zA-Z0-9_-]+/g, '');
    const clsChecks = [...s.matchAll(/\.([a-zA-Z0-9_-]+)/g)];
    s = s.replace(/\.[a-zA-Z0-9_-]+/g, '').trim();
    if (s && s !== '*' && el.tagName !== s.toUpperCase()) return false;
    for (const [, id] of idChecks) if (el.id !== id) return false;
    for (const [, cls] of clsChecks) if (!el.classList.contains(cls)) return false;
    for (const [, k, v] of attrChecks) {
      if (!el.hasAttribute(k)) return false;
      if (v !== undefined && el.getAttribute(k) !== v) return false;
    }
    return true;
  };

  const node = {
    nodeType: 1,
    tagName: String(tagName || 'DIV').toUpperCase(),
    nodeName: String(tagName || 'DIV').toUpperCase(),
    children,
    childNodes: children,
    parentNode: null,
    parentElement: null,
    isConnected: true,
    hidden: false,
    textContent: '',
    shadowRoot: null,
    style: styleObj,
    get id() {
      return attrs.get('id') || '';
    },
    set id(v) {
      if (v) attrs.set('id', String(v));
      else attrs.delete('id');
    },
    get className() {
      return [...classes].join(' ');
    },
    set className(v) {
      classes.clear();
      for (const c of String(v || '').split(/\s+/).filter(Boolean)) classes.add(c);
    },
    classList: {
      add(...cs) {
        for (const c of cs) if (c) classes.add(String(c));
      },
      remove(...cs) {
        for (const c of cs) classes.delete(String(c));
      },
      contains(c) {
        return classes.has(String(c));
      },
      toggle(c, on) {
        if (on === undefined) {
          if (classes.has(c)) classes.delete(c);
          else classes.add(c);
        } else if (on) {
          classes.add(c);
        } else {
          classes.delete(c);
        }
      },
    },
    setAttribute(k, v) {
      const ks = String(k);
      attrs.set(ks, String(v));
      if (ks === 'hidden') node.hidden = true;
    },
    getAttribute(k) {
      return attrs.has(String(k)) ? attrs.get(String(k)) : null;
    },
    hasAttribute(k) {
      const ks = String(k);
      if (ks === 'hidden') return node.hidden || attrs.has('hidden');
      return attrs.has(ks);
    },
    removeAttribute(k) {
      const ks = String(k);
      attrs.delete(ks);
      if (ks === 'hidden') node.hidden = false;
    },
    appendChild(ch) {
      if (!ch) return ch;
      if (ch.parentNode && ch.parentNode.children) {
        const idx = ch.parentNode.children.indexOf(ch);
        if (idx >= 0) ch.parentNode.children.splice(idx, 1);
      }
      ch.parentNode = node;
      ch.parentElement = node.nodeType === 1 ? node : null;
      ch.isConnected = node.isConnected;
      children.push(ch);
      return ch;
    },
    insertBefore(ch, ref) {
      const idx = children.indexOf(ref);
      if (idx < 0) return node.appendChild(ch);
      ch.parentNode = node;
      ch.parentElement = node.nodeType === 1 ? node : null;
      ch.isConnected = node.isConnected;
      children.splice(idx, 0, ch);
      return ch;
    },
    removeChild(ch) {
      const idx = children.indexOf(ch);
      if (idx >= 0) children.splice(idx, 1);
      if (ch) {
        ch.parentNode = null;
        ch.parentElement = null;
        ch.isConnected = false;
      }
      return ch;
    },
    remove() {
      if (node.parentNode?.removeChild) node.parentNode.removeChild(node);
      else {
        node.parentNode = null;
        node.parentElement = null;
        node.isConnected = false;
      }
    },
    contains(other) {
      if (other === node) return true;
      return children.some((c) => c === other || c.contains?.(other));
    },
    matches(sel) {
      return matchSimple(node, sel);
    },
    closest(sel) {
      let cur = node;
      while (cur && cur.nodeType === 1) {
        if (cur.matches(sel)) return cur;
        cur = cur.parentElement;
      }
      return null;
    },
    querySelectorAll(sel) {
      const out = [];
      const walk = (n) => {
        for (const c of n.children || []) {
          if (c.matches?.(sel)) out.push(c);
          walk(c);
        }
      };
      walk(node);
      return out;
    },
    querySelector(sel) {
      return node.querySelectorAll(sel)[0] || null;
    },
    getElementById(id) {
      return node.querySelector(`#${id}`);
    },
    addEventListener(t, fn) {
      if (!listeners.has(t)) listeners.set(t, []);
      listeners.get(t).push(fn);
    },
    removeEventListener(t, fn) {
      const arr = listeners.get(t);
      if (!arr) return;
      const idx = arr.indexOf(fn);
      if (idx >= 0) arr.splice(idx, 1);
    },
    getBoundingClientRect() {
      return { left: 0, top: 0, width: 640, height: 120, right: 640, bottom: 120 };
    },
    attachShadow(init) {
      const sr = makeMiniNode('#shadow-root');
      sr.nodeType = 11;
      sr.mode = init?.mode || 'open';
      sr.host = node;
      node.shadowRoot = sr;
      return sr;
    },
  };
  return node;
}

function bootUiRuntimeFixture({ initialConfig, htmlThemeId = null, mountHomePanelModule = true } = {}) {
  const uiSrc = fs.readFileSync(UI_RUNTIME_FILE, 'utf8');
  const html = makeMiniNode('HTML');
  const head = makeMiniNode('HEAD');
  const body = makeMiniNode('BODY');
  html.appendChild(head);
  html.appendChild(body);
  if (htmlThemeId) html.setAttribute('data-ag-theme-id', htmlThemeId);

  const home = makeMiniNode('DIV');
  home.className = 'agy-home';
  const greeting = makeMiniNode('DIV');
  greeting.setAttribute('data-testid', 'home-greeting');
  home.appendChild(greeting);

  const inputBox = makeMiniNode('DIV');
  inputBox.setAttribute('data-testid', 'agent-input-box');
  const card = makeMiniNode('DIV');
  card.className = 'surface-composer-card';
  const relWrap = makeMiniNode('DIV');
  relWrap.className = 'relative w-full';
  const placeholder = makeMiniNode('P');
  placeholder.className = 'pointer-events-none';
  relWrap.appendChild(placeholder);
  card.appendChild(relWrap);
  inputBox.appendChild(card);
  home.appendChild(inputBox);
  body.appendChild(home);

  const doc = {
    documentElement: html,
    head,
    body,
    hidden: false,
    activeElement: null,
    hasFocus: () => true,
    createElement: (t) => makeMiniNode(t),
    querySelector: (s) => html.querySelector(s),
    querySelectorAll: (s) => html.querySelectorAll(s),
    getElementById: (id) => html.getElementById(id),
    addEventListener: () => {},
    removeEventListener: () => {},
  };

  const wireCalls = [];
  const homePanelCalls = { render: 0, unmount: 0, park: 0, greeting: 0 };
  const lsStore = new Map();
  const win = {
    document: doc,
    location: { pathname: '/', href: 'http://127.0.0.1:8686/', search: '', hash: '' },
    innerWidth: 1280,
    innerHeight: 800,
    addEventListener: () => {},
    removeEventListener: () => {},
    getComputedStyle: () => ({ position: 'static', display: 'block', visibility: 'visible', opacity: '1' }),
    __agPrismSetting: (raw) => {
      try {
        wireCalls.push(JSON.parse(raw));
      } catch {}
    },
  };
  if (mountHomePanelModule) {
    win.__agPrismHomeStudioPanel = {
      createHomeStudioPanelController: () => ({
        wasHero: () => false,
        getScopeKey: () => 'local',
        getUsageRecordsCount: () => 0,
        hasConnectedPanel: () => false,
        syncGreeting: () => {
          homePanelCalls.greeting += 1;
        },
        renderHomePanel: () => {
          homePanelCalls.render += 1;
        },
        unmountPanelSeat: () => {
          homePanelCalls.unmount += 1;
        },
        parkPanelSeat: () => {
          homePanelCalls.park += 1;
        },
        scheduleUsageRollupRefresh: () => {},
        flushUsageCacheNow: () => {},
        restoreGreetings: () => {},
        dispose: () => {},
      }),
    };
  }

  const mod = { exports: {} };
  const sb = {
    module: mod,
    exports: mod.exports,
    window: win,
    globalThis: win,
    document: doc,
    localStorage: {
      getItem: (k) => (lsStore.has(k) ? lsStore.get(k) : null),
      setItem: (k, v) => lsStore.set(k, String(v)),
      removeItem: (k) => lsStore.delete(k),
    },
    console,
    Date,
    Math,
    Number,
    String,
    Boolean,
    Object,
    Array,
    Map,
    Set,
    WeakMap,
    Promise,
    JSON,
    RegExp,
    Error,
    performance: { now: () => 1000 },
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
    setTimeout: () => 1,
    clearTimeout: () => {},
    setInterval: () => 1,
    clearInterval: () => {},
  };
  win.window = win;
  win.globalThis = win;
  vm.createContext(sb);
  vm.runInContext(uiSrc, sb, { filename: 'ui-runtime.js' });
  const mountFn = typeof mod.exports === 'function' ? mod.exports : win.__agCsUiMain;
  mountFn({ homeLayout: 'studio', composerRestyle: true, placeholderStyle: 'studio', ...initialConfig });

  return { win, html, card, placeholder, wireCalls, homePanelCalls };
}

test('#512 ui-runtime.js: generic isExtTheme gates isStudioHome & isCompOn for borealis and any non-classic theme', () => {
  const uiSrc = fs.readFileSync(UI_RUNTIME_FILE, 'utf8');
  assert.ok(
    uiSrc.includes("const isExtTheme = () => ga(de(), 'data-ag-theme-id') === 'borealis'"),
    'isExtTheme must preserve existing borealis fast-path signature contract'
  );
  assert.ok(uiSrc.includes("isStudioHome = () => !isExtTheme() && cfg.homeLayout === 'studio'"));
  assert.ok(uiSrc.includes('isCompOn = () => !isExtTheme() && cfg.composerRestyle !== false'));

  // 1) Cold-boot with cfg.themeId='borealis' BEFORE data-ag-theme-id is stamped on <html>
  const f1 = bootUiRuntimeFixture({ initialConfig: { themeId: 'borealis' }, mountHomePanelModule: false });
  try {
    assert.equal(
      f1.wireCalls.some((c) => c?.action === 'request-home-studio-panel'),
      false,
      'cfg.themeId=borealis must block reqHsCh() even before data-ag-theme-id mounts'
    );
    assert.equal(f1.card.getAttribute('data-ag-cs-prism-box'), null, 'External theme must suppress Classic composer prism box');
    assert.equal(f1.placeholder.getAttribute('data-ag-cs-placeholder'), null, 'External theme must suppress Classic studio placeholder');
  } finally {
    f1.win.__agPrism?.destroy?.();
  }

  // 2) Arbitrary third-party external theme via data-ag-theme-id="aurora-ext"
  const f2 = bootUiRuntimeFixture({ initialConfig: { themeId: 'classic' }, htmlThemeId: 'aurora-ext', mountHomePanelModule: true });
  try {
    assert.equal(f2.homePanelCalls.render, 0, 'Any non-classic data-ag-theme-id must block renderHomePanel()');
    assert.ok(f2.homePanelCalls.unmount >= 1, 'External theme must unmount home panel seat');
    assert.equal(f2.card.getAttribute('data-ag-cs-prism-box'), null);
    assert.equal(f2.placeholder.getAttribute('data-ag-cs-placeholder'), null);
  } finally {
    f2.win.__agPrism?.destroy?.();
  }

  // 3) Classic theme boots studio home & composer restyle normally, then yields cleanly when switched to external theme
  const f3 = bootUiRuntimeFixture({ initialConfig: { themeId: 'classic' }, mountHomePanelModule: true });
  try {
    assert.equal(f3.homePanelCalls.render, 1, 'Classic theme must render studio home panel');
    assert.equal(f3.card.getAttribute('data-ag-cs-prism-box'), '1', 'Classic theme must enable composer prism box');
    assert.ok(f3.placeholder.hasAttribute('data-ag-cs-placeholder'), 'Classic theme must stamp studio placeholder');

    const prevRender = f3.homePanelCalls.render;
    f3.win.__agPrism.refreshConfig({ themeId: 'solstice-ext' });
    assert.equal(f3.homePanelCalls.render, prevRender, 'Switching to external theme must not re-render studio home panel');
    assert.ok(f3.homePanelCalls.unmount >= 1, 'Switching to external theme must unmount existing home panel seat');
    assert.equal(f3.card.getAttribute('data-ag-cs-prism-box'), null, 'Switching to external theme must clear composer prism box');
    assert.equal(f3.placeholder.getAttribute('data-ag-cs-placeholder'), null, 'Switching to external theme must clear studio placeholder');
  } finally {
    f3.win.__agPrism?.destroy?.();
  }
});

async function bootSidebarPulseFixture({
  themeId = 'borealis',
  isLight = true,
  borealisPolarity = null,
  injectExtSkin = false,
} = {}) {
  const clientSrc = fs.readFileSync(SIDEBAR_CLIENT_FILE, 'utf8');
  const pulseEl = makeMiniNode('DIV');
  pulseEl.id = 'ag-prism-pulse-bar';
  const sr = pulseEl.attachShadow({ mode: 'open' });

  // Ch13 internal styles (unnamed base + data-pv-static)
  const baseStyle = makeMiniNode('STYLE');
  baseStyle.textContent = ':host{z-index:20}';
  sr.appendChild(baseStyle);
  const staticStyle = makeMiniNode('STYLE');
  staticStyle.setAttribute('data-pv-static', '1');
  staticStyle.textContent = '.pv-qbar{height:4px}';
  sr.appendChild(staticStyle);

  const ctxCard = makeMiniNode('SECTION');
  ctxCard.id = 'context-card';
  ctxCard.className = 'card context-card';
  ctxCard.setAttribute('hidden', '');
  sr.appendChild(ctxCard);

  const spdCard = makeMiniNode('SECTION');
  spdCard.id = 'speed-card';
  spdCard.className = 'card';
  spdCard.setAttribute('hidden', '');
  sr.appendChild(spdCard);

  let extStyle = null;
  if (injectExtSkin) {
    extStyle = makeMiniNode('STYLE');
    extStyle.id = 'ext-borealis-pulse-skin';
    extStyle.textContent = '.card{background:#101520}';
    sr.appendChild(extStyle);
  }

  const htmlEl = makeMiniNode('HTML');
  htmlEl.setAttribute('data-ag-cs-style', '1');
  if (themeId) htmlEl.setAttribute('data-ag-theme-id', themeId);
  if (borealisPolarity) htmlEl.setAttribute('data-ag-borealis-polarity', borealisPolarity);
  htmlEl.setAttribute('data-ag-cs-theme', isLight ? 'light' : 'dark');

  const bodyEl = makeMiniNode('BODY');
  if (isLight) bodyEl.classList.add('theme-light');
  const headEl = makeMiniNode('HEAD');
  const rootEl = makeMiniNode('DIV');
  rootEl.id = 'root';
  const layoutEl = makeMiniNode('DIV');
  const nativeSb = makeMiniNode('ASIDE');
  nativeSb.setAttribute('data-testid', 'conversation-list-sidebar');
  const mainEl = makeMiniNode('MAIN');
  layoutEl.appendChild(nativeSb);
  layoutEl.appendChild(mainEl);
  rootEl.appendChild(layoutEl);
  bodyEl.appendChild(rootEl);
  bodyEl.appendChild(pulseEl);
  htmlEl.appendChild(headEl);
  htmlEl.appendChild(bodyEl);

  const fakeStore = {
    getState: () => ({
      trajectorySummaries: { summaries: { 'chat-z-test': { summary: 'Z Test', lastModifiedTime: Date.now() } } },
      models: { visibleModelConfigs: [] },
    }),
    subscribe: () => () => {},
  };
  const fakeRouter = {
    state: { location: { pathname: '/c/chat-z-test' } },
    navigate: () => {},
    subscribe: () => () => {},
  };
  rootEl.__reactFiber$test = {
    tag: 10,
    memoizedProps: { value: { store: fakeStore } },
    child: { tag: 10, memoizedProps: { value: fakeRouter } },
  };

  const moInstances = [];
  class SpyMO {
    constructor(cb) {
      this.cb = cb;
      this.targets = [];
      this.disconnected = false;
      moInstances.push(this);
    }
    observe(t, o) {
      this.targets.push({ t, o });
    }
    disconnect() {
      this.disconnected = true;
    }
  }

  const doc = {
    hidden: false,
    documentElement: htmlEl,
    body: bodyEl,
    head: headEl,
    activeElement: null,
    createElement: (tag) => makeMiniNode(tag),
    createElementNS: (_ns, tag) => makeMiniNode(tag),
    importNode: (n) => n,
    getElementById: (id) => (id === 'ag-prism-pulse-bar' ? pulseEl : id === 'root' ? rootEl : htmlEl.getElementById(id)),
    querySelector: (sel) => {
      if (sel === '[data-testid="conversation-list-sidebar"]') return nativeSb;
      if (sel === 'main') return mainEl;
      return htmlEl.querySelector(sel);
    },
    querySelectorAll: (sel) => htmlEl.querySelectorAll(sel),
    addEventListener: () => {},
    removeEventListener: () => {},
  };

  const snap = {
    schemaVersion: 2,
    storeId: 'store-z-test',
    rev: 1,
    activeMode: 'chat',
    currentView: '/c/chat-z-test',
    chatDraft: { kind: 'knowledge', folderId: null, sparkProjectId: null },
    chatPolicy: {},
    knowledgeFolders: [],
    sparkProjects: [],
    assignments: { 'chat-z-test': { kind: 'knowledge' } },
    chatSidebar: {
      knowledge: { rootItems: [{ cascadeId: 'chat-z-test', title: 'Z Test', updatedAt: Date.now() }], folders: [] },
      spark: { projects: [] },
      archived: [],
    },
    navRev: 1,
    draftRev: 1,
  };

  const sandbox = {
    window: null,
    globalThis: null,
    document: doc,
    navigator: { language: 'zh-CN' },
    location: { href: 'https://127.0.0.1:8686/c/chat-z-test', pathname: '/c/chat-z-test' },
    MutationObserver: SpyMO,
    setTimeout,
    clearTimeout,
    requestAnimationFrame: (fn) => setTimeout(fn, 0),
    cancelAnimationFrame: (t) => clearTimeout(t),
    getComputedStyle: () => ({ position: 'static' }),
    __agPrismSidebarBridge: {
      isOnline: () => true,
      call: async () => ({ ok: true, snapshot: snap }),
    },
    __agPrism: { getState: () => ({ cfg: { sidebarStudio: 'on' } }) },
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInNewContext(clientSrc, sandbox, { filename: 'sidebar-client.js' });
  await new Promise((r) => setTimeout(r, 120));

  return { sandbox, htmlEl, pulseEl, sr, ctxCard, spdCard, extStyle, moInstances };
}

test('#512 sidebar-client.js: preserves light polarity & readable surface when external theme has no shadow skin, yields only when shadow skin is injected', async () => {
  const clientSrc = fs.readFileSync(SIDEBAR_CLIENT_FILE, 'utf8');
  assert.equal(/:has\(/.test(clientSrc), false, 'sidebar-client.js must contain zero :has()');

  // 1) Borealis light mode WITHOUT external shadow skin -> must NOT wash out or strip background/border
  const f1 = await bootSidebarPulseFixture({ themeId: 'borealis', isLight: true, borealisPolarity: 'light', injectExtSkin: false });
  try {
    assert.equal(f1.pulseEl.getAttribute('data-ag-chat-minimal'), '1');
    assert.equal(f1.pulseEl.style.getPropertyValue('--ag-chat-pulse-bg'), '#ffffff', 'Light mode under external theme without shadow skin must keep readable #ffffff bg');
    assert.equal(f1.pulseEl.style.getPropertyValue('--ag-chat-pulse-fg'), '#1f1f1f');
    assert.equal(f1.pulseEl.style.getPropertyValue('--ag-chat-pulse-bd'), 'rgba(15,23,42,.12)');
    const minSt = f1.sr.getElementById('ag-prism-chat-pulse-minimal-css');
    assert.ok(minSt, 'minimal shadow style must be mounted');
    assert.ok(minSt.textContent.includes('background:var(--ag-chat-pulse-bg,#1d1e22)!important'), 'must preserve background rule when external shadow skin is absent');
    assert.ok(minSt.textContent.includes('border:1px solid var(--ag-chat-pulse-bd,rgba(255,255,255,.12))!important'), 'must preserve border rule when external shadow skin is absent');

    // Dynamically inject external theme shadow skin -> observer immediately yields bg/border
    const shadowMo = f1.moInstances.find((m) => !m.disconnected && m.targets.some((t) => t.t === f1.sr));
    assert.ok(shadowMo, 'must observe pulse shadowRoot for card visibility and external skin injection');
    const dynExt = makeMiniNode('STYLE');
    dynExt.id = 'ext-borealis-pulse-skin';
    dynExt.textContent = '.card{background:#f8fafc}';
    f1.sr.appendChild(dynExt);
    shadowMo.cb([{ type: 'childList', target: f1.sr, addedNodes: [dynExt], removedNodes: [] }]);

    assert.equal(f1.pulseEl.style.getPropertyValue('--ag-chat-pulse-bg'), '', 'must clear --ag-chat-pulse-bg once external shadow skin owns shadowRoot');
    assert.equal(minSt.textContent.includes('background:var(--ag-chat-pulse-bg'), false, 'must strip conflicting background rule when external shadow skin is present');

    // Removing external shadow skin restores readable light fallback automatically
    dynExt.remove();
    shadowMo.cb([{ type: 'childList', target: f1.sr, addedNodes: [], removedNodes: [dynExt] }]);
    assert.equal(f1.pulseEl.style.getPropertyValue('--ag-chat-pulse-bg'), '#ffffff');
    assert.ok(minSt.textContent.includes('background:var(--ag-chat-pulse-bg,#1d1e22)!important'));
  } finally {
    f1.sandbox.__agPrismSidebar.destroy();
  }

  // 2) Pre-injected external shadow skin yields cleanly from initial sync
  const f2 = await bootSidebarPulseFixture({ themeId: 'aurora-ext', isLight: false, injectExtSkin: true });
  try {
    assert.equal(f2.pulseEl.style.getPropertyValue('--ag-chat-pulse-bg'), '');
    const minSt = f2.sr.getElementById('ag-prism-chat-pulse-minimal-css');
    assert.ok(minSt);
    assert.equal(minSt.textContent.includes('background:var(--ag-chat-pulse-bg'), false);
    assert.equal(minSt.textContent.includes('box-shadow:0 16px 40px'), false);
  } finally {
    f2.sandbox.__agPrismSidebar.destroy();
  }
});

test('#512 sidebar-client.js: elevates :host z-index to 9999 when popover opens and restores cleanly on close/destroy', async () => {
  const f = await bootSidebarPulseFixture({ themeId: 'borealis', isLight: true, injectExtSkin: false });
  try {
    const minSt = f.sr.getElementById('ag-prism-chat-pulse-minimal-css');
    assert.ok(
      minSt.textContent.includes(':host([data-ag-chat-minimal="1"][data-ag-chat-pulse-open="1"]),:host([data-ag-chat-minimal="1"][data-pv-open="1"]){z-index:9999!important}'),
      'shadow CSS must elevate :host z-index to 9999 on open state without :has()'
    );
    assert.equal(f.pulseEl.getAttribute('data-ag-chat-pulse-open'), null, 'closed popover must not set open marker');
    assert.equal(f.pulseEl.style.getPropertyValue('z-index'), '', 'closed popover must not pin inline z-index');

    const shadowMo = f.moInstances.find((m) => !m.disconnected && m.targets.some((t) => t.t === f.sr));
    assert.ok(shadowMo);

    // Open #context-card -> host z-index elevates to 9999!important
    f.ctxCard.removeAttribute('hidden');
    shadowMo.cb([{ type: 'attributes', target: f.ctxCard, attributeName: 'hidden' }]);
    assert.equal(f.pulseEl.getAttribute('data-ag-chat-pulse-open'), '1');
    assert.equal(f.pulseEl.style.getPropertyValue('z-index'), '9999');
    assert.equal(f.pulseEl.style.getPropertyPriority('z-index'), 'important');

    // Close #context-card -> host z-index restores cleanly
    f.ctxCard.setAttribute('hidden', '');
    shadowMo.cb([{ type: 'attributes', target: f.ctxCard, attributeName: 'hidden' }]);
    assert.equal(f.pulseEl.getAttribute('data-ag-chat-pulse-open'), null);
    assert.equal(f.pulseEl.style.getPropertyValue('z-index'), '');

    // Open #speed-card, then destroy() -> observer disconnects and z-index/attr are cleaned up
    f.spdCard.removeAttribute('hidden');
    shadowMo.cb([{ type: 'attributes', target: f.spdCard, attributeName: 'hidden' }]);
    assert.equal(f.pulseEl.getAttribute('data-ag-chat-pulse-open'), '1');
    assert.equal(f.pulseEl.style.getPropertyValue('z-index'), '9999');

    f.sandbox.__agPrismSidebar.destroy();
    assert.equal(shadowMo.disconnected, true, 'destroy() must disconnect pulse shadow observer');
    assert.equal(f.pulseEl.getAttribute('data-ag-chat-pulse-open'), null, 'destroy() must clear data-ag-chat-pulse-open');
    assert.equal(f.pulseEl.style.getPropertyValue('z-index'), '', 'destroy() must restore host z-index');
  } finally {
    f.sandbox.__agPrismSidebar?.destroy?.();
  }
});
