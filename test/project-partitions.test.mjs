import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { CANONICAL_12_LOCALES, NON_CJK_12_LOCALES, loadDockI18nPacks } from './helpers/load-dock-i18n.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const require = createRequire(import.meta.url);

const cdp = require(path.join(ROOT, 'cdp.js'));
const partitionsFactory = require(path.join(ROOT, 'vendor', 'project-partitions', 'partitions-client.js'));
const partitionsHost = require(path.join(ROOT, 'vendor', 'project-partitions', 'partitions-host.js'));
const dockWorkspace = require(path.join(ROOT, 'vendor', 'prism-dock', 'dock-tab-workspace.js'));

const CANONICAL_9_LOCALES = [...CANONICAL_12_LOCALES];
const NON_CJK_LOCALES = [...NON_CJK_12_LOCALES];
const CJK_RE = /[\u3400-\u9FFF\uF900-\uFAFF]/;

function createPartitionsMiniDom({ projects = [], summaries = {}, multiConvoLayout = null } = {}) {
  const listenersByNode = new WeakMap();
  const orderLog = [];

  const matchesSingle = (el, sel) => {
    const s = sel.trim();
    if (!s) return false;
    if (s.startsWith('#')) return el.id === s.slice(1);
    let rest = s;
    const tm = rest.match(/^[a-zA-Z0-9-]+/);
    if (tm) {
      if (el.tagName !== tm[0].toUpperCase()) return false;
      rest = rest.slice(tm[0].length);
    }
    for (const m of rest.matchAll(/\.([a-zA-Z0-9_-]+)/g)) {
      if (!el.classList.contains(m[1])) return false;
    }
    for (const m of rest.matchAll(/\[([^\]=]+)(?:="([^"]*)")?\]/g)) {
      if (!el.hasAttribute(m[1])) return false;
      if (m[2] !== undefined && el.getAttribute(m[1]) !== m[2]) return false;
    }
    return true;
  };

  const matches = (el, selList) =>
    String(selList || '')
      .split(',')
      .some((part) => {
        const tokens = part.trim().split(/\s+/).filter(Boolean);
        if (!tokens.length || !matchesSingle(el, tokens[tokens.length - 1])) return false;
        let cur = el.parentElement;
        for (let i = tokens.length - 2; i >= 0; i--) {
          let found = false;
          while (cur) {
            if (matchesSingle(cur, tokens[i])) { found = true; cur = cur.parentElement; break; }
            cur = cur.parentElement;
          }
          if (!found) return false;
        }
        return true;
      });

  const walk = (root, out = []) => {
    for (const c of root.children) { out.push(c); walk(c, out); }
    return out;
  };

  const makeEl = (tag, doc) => {
    const attrs = new Map();
    const listeners = new Map();
    const el = {
      tagName: String(tag).toUpperCase(),
      nodeType: 1,
      id: '', type: '', value: '', placeholder: '', maxLength: 0, className: '', _text: '',
      ownerDocument: doc, parentElement: null, parentNode: null, children: [],
      style: { cssText: '', setProperty(k, v) { this[k] = v; }, removeProperty(k) { delete this[k]; } },
      classList: {
        add(...cs) { const s = new Set(el.className.split(/\s+/).filter(Boolean)); cs.forEach((c) => c && s.add(c)); el.className = [...s].join(' '); },
        remove(...cs) { const d = new Set(cs); el.className = el.className.split(/\s+/).filter((x) => x && !d.has(x)).join(' '); },
        contains(c) { return el.className.split(/\s+/).includes(c); },
      },
      get isConnected() { let p = el; while (p) { if (p === doc.documentElement) return true; p = p.parentElement; } return false; },
      get firstElementChild() { return el.children[0] || null; },
      get firstChild() { return el.children[0] || null; },
      get nextElementSibling() {
        const sibs = el.parentElement?.children;
        if (!sibs) return null;
        const idx = sibs.indexOf(el);
        if (idx < 0) return null;
        for (let i = idx + 1; i < sibs.length; i++) if (sibs[i]?.nodeType === 1) return sibs[i];
        return null;
      },
      get nextSibling() {
        const sibs = el.parentElement?.children;
        if (!sibs) return null;
        const idx = sibs.indexOf(el);
        return idx >= 0 && idx + 1 < sibs.length ? sibs[idx + 1] : null;
      },
      get previousSibling() {
        const sibs = el.parentElement?.children;
        if (!sibs) return null;
        const idx = sibs.indexOf(el);
        return idx > 0 ? sibs[idx - 1] : null;
      },
      get textContent() { return el.children.length ? el._text + el.children.map((c) => c.textContent).join('') : el._text; },
      set textContent(v) { el._text = String(v ?? ''); el.children.length = 0; },
      setAttribute(k, v) { attrs.set(k, String(v)); if (k === 'id') el.id = String(v); if (k === 'class') el.className = String(v); },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      hasAttribute(k) { return attrs.has(k); },
      removeAttribute(k) { attrs.delete(k); if (k === 'id') el.id = ''; },
      appendChild(c) {
        if (el === doc.body && c.classList?.contains('ag-prism-part-popup')) orderLog.push('append-popup');
        if (c.parentElement) c.parentElement.removeChild(c);
        c.parentElement = c.parentNode = el;
        el.children.push(c);
        return c;
      },
      insertBefore(c, ref) {
        if (!ref) return el.appendChild(c);
        if (c.parentElement) c.parentElement.removeChild(c);
        const idx = el.children.indexOf(ref);
        c.parentElement = c.parentNode = el;
        if (idx < 0) el.children.push(c); else el.children.splice(idx, 0, c);
        return c;
      },
      replaceChildren(...nodes) {
        el._replaceCount = (el._replaceCount || 0) + 1;
        while (el.children.length) {
          const ch = el.children.pop();
          ch.parentElement = ch.parentNode = null;
        }
        for (const n of nodes) el.appendChild(n);
      },
      removeChild(c) { const idx = el.children.indexOf(c); if (idx >= 0) el.children.splice(idx, 1); c.parentElement = c.parentNode = null; return c; },
      remove() { if (el.parentElement) el.parentElement.removeChild(el); },
      contains(target) { let cur = target; while (cur) { if (cur === el) return true; cur = cur.parentElement; } return false; },
      matches(sel) { return matches(el, sel); },
      closest(sel) { let cur = el; while (cur) { if (matches(cur, sel)) return cur; cur = cur.parentElement; } return null; },
      querySelector(sel) { for (const n of walk(el)) if (matches(n, sel)) return n; return null; },
      querySelectorAll(sel) { return walk(el).filter((n) => matches(n, sel)); },
      getBoundingClientRect() {
        if (el.classList?.contains('ag-prism-part-menu-item') || el.classList?.contains('ag-prism-part-icon-btn')) {
          orderLog.push('read-anchor-rect');
        }
        return { left: 16, top: 40, right: 220, bottom: 70, width: 204, height: 30 };
      },
      addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type, new Set()); listeners.get(type).add(fn); },
      removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
      dispatchEvent(ev) {
        const event = ev && typeof ev === 'object' ? ev : { type: String(ev) };
        if (!event.target) event.target = el;
        event.preventDefault = event.preventDefault || (() => {});
        event.stopPropagation = event.stopPropagation || (() => { event._stopped = true; });
        let cur = el;
        while (cur) {
          const set = listenersByNode.get(cur)?.get(event.type);
          if (set) for (const fn of [...set]) fn(event);
          if (event._stopped || !event.bubbles) break;
          cur = cur.parentElement;
        }
        return true;
      },
      click() { el.dispatchEvent({ type: 'click', bubbles: true }); },
      focus() {},
      select() {},
    };
    listenersByNode.set(el, listeners);
    return el;
  };

  const docListeners = new Map();
  const doc = {
    documentElement: null, head: null, body: null,
    createElement(tag) { return makeEl(tag, doc); },
    createElementNS(_ns, tag) { return makeEl(tag, doc); },
    getElementById(id) { return walk(doc.documentElement).find((n) => n.id === id) || null; },
    querySelector(sel) { return doc.documentElement.querySelector(sel); },
    querySelectorAll(sel) { return doc.documentElement.querySelectorAll(sel); },
    addEventListener(type, fn) { if (!docListeners.has(type)) docListeners.set(type, new Set()); docListeners.get(type).add(fn); },
    removeEventListener(type, fn) { docListeners.get(type)?.delete(fn); },
    dispatchEvent(ev) { const set = docListeners.get(ev.type); if (set) for (const fn of [...set]) fn(ev); return true; },
  };
  doc.documentElement = makeEl('html', doc);
  doc.head = makeEl('head', doc);
  doc.body = makeEl('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  const rootEl = doc.createElement('div');
  rootEl.id = 'root';
  doc.body.appendChild(rootEl);

  const navCalls = [];
  const clientCalls = [];
  const clipboardWrites = [];
  const commandCalls = [];
  let storeState = { trajectorySummaries: { summaries }, ...(multiConvoLayout ? { multiConvoLayout } : {}) };
  let projectsState = [...projects];
  const storeSubs = new Set();
  const store = {
    getState: () => storeState,
    subscribe: (fn) => { storeSubs.add(fn); return () => storeSubs.delete(fn); },
    notify: () => { for (const fn of [...storeSubs]) fn(); },
  };
  const services = {
    core: {
      projectManagementService: { projectsStateProvider: { getState: () => projectsState }, onDidAnyProjectChange: () => ({ dispose() {} }) },
      commandsService: { executeCommand: (cmd) => { commandCalls.push(cmd); return true; } },
    },
    editor: { clipboardService: { writeText: (t) => { clipboardWrites.push(String(t)); return Promise.resolve(); } } },
  };
  const router = { state: { location: { pathname: '/' } }, navigate: (arg) => { navCalls.push(arg); return true; } };
  const cascadeClient = {
    async updateConversationAnnotations(cid, ann, merge) {
      clientCalls.push(['updateConversationAnnotations', cid, ann, merge]);
      const cur = storeState.trajectorySummaries?.summaries?.[cid];
      if (cur && ann && typeof ann === 'object') {
        const nextAnn = { ...(cur.annotations || {}), ...ann };
        storeState = {
          ...storeState,
          trajectorySummaries: {
            summaries: {
              ...storeState.trajectorySummaries.summaries,
              [cid]: { ...cur, ...(typeof ann.title === 'string' ? { summary: ann.title } : {}), archived: Boolean(nextAnn.archived), annotations: nextAnn },
            },
          },
        };
      }
      return {};
    },
    async deleteCascadeTrajectory(cid) {
      clientCalls.push(['deleteCascadeTrajectory', cid]);
      const next = { ...(storeState.trajectorySummaries?.summaries || {}) };
      delete next[cid];
      storeState = { ...storeState, trajectorySummaries: { summaries: next } };
      return {};
    },
    async cancelCascadeInvocation(req) {
      clientCalls.push(['cancelCascadeInvocation', req]);
      return {};
    },
  };
  rootEl.__reactContainer$test = {
    current: {
      memoizedProps: { value: { store } },
      child: {
        memoizedProps: { value: services },
        sibling: { memoizedProps: { value: router }, sibling: { memoizedProps: { value: cascadeClient } } },
      },
    },
  };

  const sidebar = doc.createElement('div');
  sidebar.setAttribute('data-testid', 'conversation-list-sidebar');
  rootEl.appendChild(sidebar);

  const virtualInner = doc.createElement('div');
  virtualInner.className = 'w-full relative';
  virtualInner.style.height = '420px';
  sidebar.appendChild(virtualInner);

  const projectsHeader = doc.createElement('div');
  projectsHeader.setAttribute('data-testid', 'section-header');
  projectsHeader.setAttribute('data-title', 'Projects');
  projectsHeader.style.transform = 'translateY(0px)';
  virtualInner.appendChild(projectsHeader);

  const nativeProjectRows = [];
  projects.forEach((p, idx) => {
    const row = doc.createElement('div');
    row.setAttribute('data-sidebar-section-drop-id', p.id);
    row.style.transform = `translateY(${(idx + 1) * 33}px)`;
    const hdr = doc.createElement('button');
    hdr.setAttribute('data-testid', 'project-header');
    hdr.textContent = p.name;
    const moreBtn = doc.createElement('button');
    moreBtn.setAttribute('aria-haspopup', 'menu');
    moreBtn.__reactFiber$test = {
      memoizedProps: {},
      return: {
        memoizedProps: { onCopyClick: () => {}, onSettingsClick: () => {}, onRevealClick: () => {}, onDeleteClick: () => {} },
      },
    };
    row.appendChild(hdr);
    row.appendChild(moreBtn);
    virtualInner.appendChild(row);
    nativeProjectRows.push(row);
  });

  const convsHeader = doc.createElement('div');
  convsHeader.setAttribute('data-testid', 'section-header');
  convsHeader.setAttribute('data-title', 'Conversations');
  convsHeader.style.transform = `translateY(${(projects.length + 1) * 33}px)`;
  virtualInner.appendChild(convsHeader);

  const lsMap = new Map();
  const localStorage = {
    getItem: (k) => (lsMap.has(k) ? lsMap.get(k) : null),
    setItem: (k, v) => { lsMap.set(k, String(v)); },
    removeItem: (k) => { lsMap.delete(k); },
  };

  const winListeners = new Map();
  const win = {
    document: doc, localStorage, innerWidth: 1280, innerHeight: 800, location: { pathname: '/' },
    requestAnimationFrame: (fn) => { fn(); return 1; }, cancelAnimationFrame: () => {},
    addEventListener(type, fn) { if (!winListeners.has(type)) winListeners.set(type, new Set()); winListeners.get(type).add(fn); },
    removeEventListener(type, fn) { winListeners.get(type)?.delete(fn); },
    dispatchEvent(ev) { const set = winListeners.get(ev.type); if (set) for (const fn of [...set]) fn(ev); },
    KeyboardEvent: class KeyboardEvent { constructor(type, init = {}) { this.type = type; this.key = init.key || ''; this.bubbles = Boolean(init.bubbles); } },
    __agPrism: { getState: () => ({ cfg: { language: 'zh-CN', projectPartitions: 'on' } }) },
  };

  return {
    win, doc, sidebar, virtualInner, projectsHeader, convsHeader, nativeProjectRows, navCalls, clientCalls, clipboardWrites, commandCalls, cascadeClient, orderLog, store,
    setProjects(next) { projectsState = [...next]; },
    setSummaries(next) { storeState = { ...storeState, trajectorySummaries: { summaries: next } }; },
    setMultiConvoLayout(next) { storeState = { ...storeState, multiConvoLayout: next }; },
  };
}

test('microkernel channel: projectPartitions defaults to off (0 B), builds with disk cache, handles liveCfg & configRefresh, and tears down cleanly', async () => {
  assert.equal(cdp.DEFAULT_CONFIG.projectPartitions, 'off');
  assert.equal(cdp.validateConfigEntry('projectPartitions', 'off'), true);
  assert.equal(cdp.validateConfigEntry('projectPartitions', 'on'), true);
  assert.equal(cdp.validateConfigEntry('projectPartitions', 'invalid'), false);
  assert.equal(cdp.reconcileConfigAliases({ projectPartitions: true }).projectPartitions, 'on');
  assert.equal(cdp.reconcileConfigAliases({ projectPartitions: false }).projectPartitions, 'off');

  const ch = cdp.findChannel('projectPartitions');
  assert.ok(ch, 'CHANNEL_REGISTRY must register projectPartitions');
  assert.equal(ch.shouldEnable({}), false);
  assert.equal(ch.shouldEnable({ projectPartitions: 'off' }), false);
  assert.equal(ch.shouldEnable({ projectPartitions: 'on' }), true);
  assert.equal(ch.shouldEnable({ projectPartitions: true }), true);
  assert.equal(cdp.buildProjectPartitionsExpression({ projectPartitions: 'off' }), '');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-part-cache-'));
  const cachePath = path.join(tmpDir, '.bundle-cache.json');
  try {
    cdp.resetBundleCacheStats();
    const expr1 = cdp.buildProjectPartitionsExpression({ projectPartitions: 'on' }, { cachePath });
    assert.ok(expr1.length > 5000, 'compiled channel expression should be non-empty');
    assert.ok(Buffer.byteLength(expr1, 'utf8') <= ch.budgetBytes, 'compiled channel expression must stay within budget');
    assert.doesNotThrow(() => new vm.Script(expr1), 'compiled channel expression must parse cleanly');
    assert.match(expr1, /__agPrismProjectPartitions/);
    assert.match(expr1, /liveCfg\.projectPartitions\s*!==\s*undefined/, 'must guard against partial hot-reload liveCfg missing projectPartitions');

    cdp.resetBundleCacheStats();
    const expr2 = cdp.buildProjectPartitionsExpression({ projectPartitions: 'on' }, { cachePath });
    assert.equal(expr2, expr1, 'cached channel expression must match cold build');
    const stats = cdp.getBundleCacheStats();
    assert.ok((stats.channelHitsByName.projectPartitions || 0) >= 1, 'should record channel cache hit');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  for (const token of [
    '__agPrismProjectPartitions',
    '__agPrismProjectPartitionsFactory',
    '__agPrismProjectPartitionsUi',
    '__agPrismProjectPartitionsHost',
    'ag-prism-project-partitions-css',
    'ag-prism-part-hide-css',
    'ag-prism-partitions-root',
    'data-ag-prism-project-partitions',
  ]) {
    assert.ok(cdp.PROJECT_PARTITIONS_REMOVE_EXPRESSION.includes(token), `PROJECT_PARTITIONS_REMOVE_EXPRESSION missing ${token}`);
    assert.ok(cdp.REMOVE_EXPRESSION.includes(token), `REMOVE_EXPRESSION missing ${token}`);
  }

  // Real VM verification of configRefresh calling sync on 'on' and destroy on 'off'
  const runRefreshCheck = (mode) => {
    const calls = [];
    const expr = cdp.buildConfigRefreshExpression({ projectPartitions: mode });
    const codeHash = cdp.resolveCurrentBundleCodeHash ? cdp.resolveCurrentBundleCodeHash() : JSON.parse(expr.match(/codeHash":"([^"]+)"/)?.[0]?.split(':')[1] || '""');
    const win = {
      __agPrism: {
        version: cdp.PLUGIN_VERSION,
        codeHash,
        refreshConfig: () => true,
        getState: () => ({ cfg: { projectPartitions: mode } }),
      },
      __agPrismProjectPartitions: {
        sync: (c) => calls.push(['sync', c.projectPartitions]),
        destroy: () => calls.push(['destroy']),
      },
    };
    const sandbox = { window: win, globalThis: win, document: { documentElement: null, querySelectorAll: () => [] } };
    vm.runInNewContext(expr, sandbox);
    return calls;
  };
  assert.deepEqual(runRefreshCheck('on'), [['sync', 'on']]);
  assert.deepEqual(runRefreshCheck('off'), [['destroy']]);

  assert.ok(cdp.CHANNEL_CACHE_NAMES.includes('projectPartitions'));
  const { PAGE_HEALTH_PROBE_EXPRESSION } = await import('../src/daemon/session-heal-channels.mjs');
  assert.ok(PAGE_HEALTH_PROBE_EXPRESSION.includes('hasProjectPartitions:'));
  assert.ok(PAGE_HEALTH_PROBE_EXPRESSION.includes('projectPartitionsCodeHash:'));
});

test('hygiene & 9 locales: pure ASCII CSS, 0 :has(, 0 backdrop-filter, 9 locales with tr and 0 standalone yue', () => {
  const css = partitionsFactory.PARTITIONS_CSS;
  assert.ok(css.length > 500);
  assert.equal(/[^\x00-\x7F]/.test(css), false, 'PARTITIONS_CSS must be pure ASCII');
  assert.equal(/:has\s*\(/.test(css), false, 'PARTITIONS_CSS must not use :has(');
  assert.equal(/backdrop-filter/i.test(css), false, 'PARTITIONS_CSS must avoid GPU backdrop-filter');
  assert.equal((css.match(/\{/g) || []).length, (css.match(/\}/g) || []).length, 'PARTITIONS_CSS braces must be balanced');

  assert.deepEqual(Object.keys(partitionsFactory.I18N).sort(), [...CANONICAL_9_LOCALES].sort());
  assert.equal(partitionsFactory.I18N.yue, undefined);
  assert.equal(partitionsFactory.resolveLang('yue'), 'zh-CN');
  assert.equal(partitionsFactory.resolveLang('zh-yue'), 'zh-CN');
  assert.equal(partitionsFactory.resolveLang('tr-TR'), 'tr');
  for (const loc of CANONICAL_9_LOCALES) {
    const dict = partitionsFactory.I18N[loc];
    for (const [k, v] of Object.entries(dict)) {
      assert.ok(typeof v === 'string' && v.length > 0, `partitions I18N[${loc}].${k} must be non-empty`);
      if (NON_CJK_LOCALES.includes(loc)) {
        assert.equal(CJK_RE.test(v), false, `partitions I18N[${loc}].${k} leaked CJK: "${v}"`);
      }
    }
  }

  const dockPacks = loadDockI18nPacks(ROOT);
  for (const key of ['wsProjectPartitions', 'modDescProjectPartitions']) {
    for (const loc of CANONICAL_12_LOCALES) {
      const val = dockPacks[loc]?.[key];
      assert.ok(typeof val === 'string' && val.trim().length > 0, `Dock[${loc}].${key} must be non-empty`);
      if (NON_CJK_12_LOCALES.has(loc)) {
        assert.equal(CJK_RE.test(val), false, `Dock[${loc}].${key} leaked CJK: "${val}"`);
      }
    }
  }
});

test('dock-tab-workspace: mounts projectPartitions toggle after sidebarNavFold and persists on/off', () => {
  const dockPacks = loadDockI18nPacks(ROOT);
  const trPack = dockPacks.tr;
  const patches = [];
  const renderedToggles = [];
  const dom = createPartitionsMiniDom();
  const makeStubEl = (tag, opts, children) => {
    const el = dom.doc.createElement(tag || 'div');
    if (opts && typeof opts === 'object') {
      for (const [k, v] of Object.entries(opts)) {
        if (k === 'text') el.textContent = String(v ?? '');
        else if (k === 'class') el.className = String(v ?? '');
        else if (k === 'on' && v && typeof v === 'object') {
          for (const [ev, fn] of Object.entries(v)) el.addEventListener(ev, fn);
        } else if (v != null && k !== 'disabled') {
          el.setAttribute(k, String(v));
        }
      }
    }
    if (Array.isArray(children)) {
      for (const ch of children) {
        if (ch && typeof ch === 'object') el.appendChild(ch);
      }
    }
    return el;
  };
  const uiKit = {
    clr(el) { el.children.length = 0; },
    mk(_c, tag, opts, children) { return makeStubEl(tag, opts, children); },
    toggleRow(_c, spec) {
      renderedToggles.push(spec);
      return makeStubEl('div', { 'data-prism-key': spec.key });
    },
    segmentRow(_c, spec) { return makeStubEl('div', { 'data-prism-key': spec.key }); },
    selectRow(_c, spec) { return makeStubEl('div', { 'data-prism-key': spec.key }); },
    resetButton() { return makeStubEl('button'); },
  };
  const ct = dom.doc.createElement('div');
  dockWorkspace.render(ct, {
    state: { config: { sidebarRestyle: true, sidebarNavFold: 'off', projectPartitions: 'off' }, activeSubtab: 'sidebar' },
    uiKit,
    t: (k) => trPack[k] || k,
    patchConfig: (p) => patches.push(p),
  });

  const navIdx = renderedToggles.findIndex((x) => x.key === 'sidebarNavFold');
  const partIdx = renderedToggles.findIndex((x) => x.key === 'projectPartitions');
  assert.ok(navIdx >= 0 && partIdx > navIdx, 'dock-tab-workspace must mount projectPartitions toggle after sidebarNavFold');
  const partSpec = renderedToggles[partIdx];
  assert.equal(partSpec.title, trPack.wsProjectPartitions);
  assert.equal(partSpec.checked, false);
  partSpec.onChange(true);
  partSpec.onChange(false);
  assert.deepEqual(patches, [{ projectPartitions: 'on' }, { projectPartitions: 'off' }]);
});

test('controller: 3-level hierarchy, CRUD, P1-1 partial catalog preservation, and Wave P3 renderSig/domBus/read-then-write', () => {
  const projects = [
    {
      id: 'proj-alpha',
      name: 'AlphaApp',
      projectResources: { resources: [{ type: { case: 'folderUri', value: 'file:///d%3A/Work/AlphaApp' } }] },
    },
    {
      id: 'proj-beta',
      name: 'BetaTool',
      projectResources: { resources: [{ type: { case: 'gitFolder', value: { folderUri: 'file:///D:/Work/BetaTool/' } } }] },
    },
  ];
  const summaries = {
    'conv-1': {
      trajectoryType: 4, summary: 'Recent main chat', lastModifiedTime: { seconds: 1700000200n },
      workspaces: [{ workspaceFolderAbsoluteUri: 'file:///D:/Work/AlphaApp' }],
    },
    'conv-2': {
      trajectoryType: 4, summary: 'Pinned older chat', annotations: { pinned: true },
      lastModifiedTime: { seconds: 1700000100n }, status: 2,
      workspaces: [{ workspaceFolderAbsoluteUri: 'file:///d%3A/Work/AlphaApp/' }],
    },
    'conv-side': {
      trajectoryType: 2, summary: 'Side question excluded', lastModifiedTime: { seconds: 1700000500n },
      workspaces: [{ workspaceFolderAbsoluteUri: 'file:///D:/Work/AlphaApp' }],
    },
    'conv-archived': {
      trajectoryType: 4, archived: true, summary: 'Archived excluded', lastModifiedTime: { seconds: 1700000600n },
      workspaces: [{ workspaceFolderAbsoluteUri: 'file:///D:/Work/AlphaApp' }],
    },
    'conv-fork': {
      trajectoryType: 4, forkParentConversationId: 'conv-1', summary: 'Fork excluded', lastModifiedTime: { seconds: 1700000700n },
      workspaces: [{ workspaceFolderAbsoluteUri: 'file:///D:/Work/AlphaApp' }],
    },
  };

  const dom = createPartitionsMiniDom({ projects, summaries });
  let domBusSubCalls = 0;
  let domBusUnsubCalls = 0;
  let rawMoCreated = 0;
  dom.win.__agPrismDomBus = {
    subscribe(id, _handler, cfg) {
      domBusSubCalls += 1;
      assert.equal(id, 'project-partitions');
      assert.equal(cfg?.observeOptions?.characterData, undefined);
      return () => { domBusUnsubCalls += 1; };
    },
  };
  dom.win.MutationObserver = class FakeMo { constructor() { rawMoCreated += 1; } observe() {} disconnect() {} };

  const origWindow = globalThis.window;
  const origDoc = globalThis.document;
  globalThis.window = dom.win;
  globalThis.document = dom.doc;
  try {
    const ctrl = partitionsFactory.mountProjectPartitions({
      root: dom.win,
      doc: dom.doc,
      config: { projectPartitions: 'on', language: 'zh-CN' },
    });

    assert.equal(domBusSubCalls, 1, 'must subscribe via __agPrismDomBus when available');
    assert.equal(rawMoCreated, 0, 'must NOT create standalone document.body MutationObserver when domBus is present');
    assert.equal(ctrl.getStatus().status, 'active');
    assert.equal(dom.doc.documentElement.getAttribute('data-ag-prism-project-partitions'), '1');
    assert.ok(dom.doc.getElementById('ag-prism-project-partitions-css'));

    assert.equal(ctrl.createPartition('   ').ok, false);
    const devRes = ctrl.createPartition('Develop');
    assert.equal(devRes.ok, true);
    assert.equal(ctrl.createPartition('develop').ok, false);
    const toolsRes = ctrl.createPartition('Tools');
    assert.equal(toolsRes.ok, true);

    assert.equal(ctrl.renamePartition(toolsRes.partition.id, 'DevTools').ok, true);
    ctrl.movePartition(toolsRes.partition.id, -1);
    assert.deepEqual(ctrl.getState().partitions.map((p) => p.name), ['DevTools', 'Develop']);

    ctrl.assignProjectToPartition('proj-alpha', devRes.partition.id);
    ctrl.toggleProjectExpanded('proj-alpha', true);
    ctrl.renderPartitions();

    const rootNode = dom.sidebar.querySelector('.ag-prism-partitions-root');
    assert.ok(rootNode);
    assert.equal(rootNode.parentElement, dom.sidebar);
    assert.equal(rootNode.querySelectorAll('.ag-prism-part-section').length, 2);

    // Wave P3 renderSig short-circuit: repeated renderPartitions with unchanged state skips replaceChildren
    const countBefore = rootNode._replaceCount || 0;
    ctrl.renderPartitions();
    ctrl.renderPartitions();
    assert.equal(rootNode._replaceCount || 0, countBefore, 'renderSig must short-circuit redundant replaceChildren rebuilds');

    const level2Rows = rootNode.querySelectorAll('.ag-prism-part-project');
    assert.equal(level2Rows.length, 1);
    assert.equal(level2Rows[0].getAttribute('data-project-id'), 'proj-alpha');

    const level3Rows = rootNode.querySelectorAll('.ag-prism-part-conv-row');
    assert.equal(level3Rows.length, 2);
    assert.equal(level3Rows[0].getAttribute('data-cascade-id'), 'conv-2');
    assert.equal(level3Rows[1].getAttribute('data-cascade-id'), 'conv-1');

    level3Rows[0].click();
    assert.equal(dom.navCalls.length, 1);
    assert.deepEqual(dom.navCalls[0], { to: '/c/$cascadeId', params: { cascadeId: 'conv-2' } });

    const hideCss = dom.doc.getElementById('ag-prism-part-hide-css');
    assert.ok(hideCss);
    assert.match(hideCss.textContent, /data-sidebar-section-drop-id="proj-alpha"/);
    assert.match(hideCss.textContent, /data-sidebar-section-id="proj-alpha"/);
    assert.match(hideCss.textContent, /height:\s*0\s*!important/);
    assert.equal(dom.virtualInner.style.height, '420px');
    assert.equal(dom.projectsHeader.style.transform, 'translateY(0px)');
    assert.equal(dom.convsHeader.style.transform, 'translateY(99px)');

    // Native project `...` menu injection + Read-then-Write submenu check
    const moreBtn = dom.nativeProjectRows[1].querySelector('button[aria-haspopup="menu"]');
    ctrl.recordProjectTriggerFromEvent(moreBtn);
    const nativeMenu = dom.doc.createElement('div');
    nativeMenu.setAttribute('role', 'menu');
    const nativeItem = dom.doc.createElement('div');
    nativeItem.setAttribute('role', 'menuitem');
    nativeItem.textContent = 'Delete project';
    nativeMenu.appendChild(nativeItem);
    dom.doc.body.appendChild(nativeMenu);

    assert.equal(ctrl.tryInjectIntoNativeMenu(nativeMenu), true);
    const partMenuItem = nativeMenu.querySelector('.ag-prism-part-menu-item');
    assert.ok(partMenuItem);
    dom.orderLog.length = 0;
    partMenuItem.click();
    assert.deepEqual(dom.orderLog.slice(0, 2), ['read-anchor-rect', 'append-popup'], 'openPartitionSubmenu must read anchor rect before appendChild');

    const submenu = dom.doc.querySelector('.ag-prism-part-popup');
    assert.ok(submenu);
    const submenuItems = submenu.querySelectorAll('.ag-prism-part-popup-item');
    assert.ok(submenuItems.length >= 2);
    submenuItems[0].click();
    assert.equal(ctrl.getState().projectToPartition['proj-beta'], toolsRes.partition.id);

    ctrl.deletePartition(toolsRes.partition.id);
    assert.equal(ctrl.getState().projectToPartition['proj-beta'], undefined);

    // P1-1: partial/shrunk host catalog must NEVER auto-delete existing projectToPartition or expandedProjects
    dom.setProjects([projects[1]]);
    ctrl.renderPartitions();
    assert.equal(ctrl.getState().projectToPartition['proj-alpha'], devRes.partition.id, 'P1-1: partial catalog must preserve existing partition mapping');
    assert.equal(ctrl.getState().expandedProjects['proj-alpha'], true, 'P1-1: partial catalog must preserve expanded state');

    // Only explicit unassign removes mapping
    ctrl.assignProjectToPartition('proj-alpha', null);
    assert.equal(ctrl.getState().projectToPartition['proj-alpha'], undefined);

    ctrl.destroy();
    assert.equal(domBusUnsubCalls, 1, 'destroy() must unsubscribe from __agPrismDomBus');
    assert.equal(ctrl.getStatus().status, 'destroyed');
    assert.equal(dom.doc.documentElement.getAttribute('data-ag-prism-project-partitions'), null);
    assert.equal(dom.doc.getElementById('ag-prism-project-partitions-css'), null);
    assert.equal(dom.doc.getElementById('ag-prism-part-hide-css'), null);
    assert.equal(dom.doc.querySelector('.ag-prism-partitions-root'), null);
    assert.equal(dom.doc.querySelector('.ag-prism-part-popup'), null);
  } finally {
    globalThis.window = origWindow;
    globalThis.document = origDoc;
  }
});

test('Wave P3 partitions-host: store.subscribe skips unchanged snapshot refs and coalesces rapid bursts', async () => {
  let summariesRef = { c1: { trajectoryType: 4, summary: 'A' } };
  let projectsRef = [{ id: 'p1', name: 'P1' }];
  let storeState = { trajectorySummaries: { summaries: summariesRef }, unrelatedSlice: 0 };
  const subs = new Set();
  const store = {
    getState: () => storeState,
    subscribe: (fn) => { subs.add(fn); return () => subs.delete(fn); },
  };
  const services = {
    core: {
      projectManagementService: {
        projectsStateProvider: { getState: () => projectsRef },
        onDidAnyProjectChange: () => ({ dispose() {} }),
      },
    },
  };
  const win = { location: { pathname: '/' } };
  let changeCalls = 0;
  const bridge = partitionsHost.createHostBridge({
    win,
    doc: null,
    hostStore: store,
    hostServices: services,
    hostRouter: { navigate: () => {} },
    onHostChange: () => { changeCalls += 1; },
  });
  bridge.probe();

  // Unrelated slice dispatch (same summaries/projects/pathname refs) -> 0 callbacks
  storeState = { trajectorySummaries: { summaries: summariesRef }, unrelatedSlice: 1 };
  for (const fn of subs) fn();
  storeState = { trajectorySummaries: { summaries: summariesRef }, unrelatedSlice: 2 };
  for (const fn of subs) fn();
  assert.equal(changeCalls, 0, 'unchanged summaries/projects/pathname references must not trigger onHostChange');

  // Burst of 5 real changes within 160ms -> leading edge fires once, trailing coalesces to 1
  for (let i = 0; i < 5; i++) {
    summariesRef = { c1: { trajectoryType: 4, summary: `B${i}` } };
    storeState = { trajectorySummaries: { summaries: summariesRef } };
    for (const fn of subs) fn();
  }
  assert.equal(changeCalls, 1, 'rapid burst should coalesce via leading+trailing 160ms throttle');
  await new Promise((r) => setTimeout(r, 210));
  assert.equal(changeCalls, 2, 'trailing edge should flush once after throttle window');
  bridge.dispose();
});

test('persistence: project-partitions.json atomic store, PROTECTED_USER_PATHS, and controller cross-port restore & migration', () => {
  const { PROTECTED_USER_PATHS } = require(path.join(ROOT, 'src', 'platform', 'install-manifest.cjs'));
  assert.ok(PROTECTED_USER_PATHS.includes('project-partitions.json'), 'project-partitions.json must be protected across upgrades');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-part-store-'));
  const filePath = path.join(tmpDir, 'project-partitions.json');
  try {
    const emptyRes = cdp.readProjectPartitionsData(filePath);
    assert.equal(emptyRes.exists, false);
    assert.equal(Object.getPrototypeOf(emptyRes.data.projectToPartition), null);
    assert.equal(Object.getPrototypeOf(emptyRes.data.expandedProjects), null);
    assert.deepEqual(JSON.parse(JSON.stringify(emptyRes.data)), { version: 1, partitions: [], projectToPartition: {}, expandedProjects: {} });

    const written = cdp.writeProjectPartitionsData(
      {
        partitions: [
          { id: 'part-1', name: '  Develop  ', collapsed: 1 },
          { id: 'part-1', name: 'Duplicate ID ignored' },
          { id: '', name: 'Empty ID ignored' },
        ],
        projectToPartition: { 'proj-alpha': 'part-1', 'proj-bad': 'nonexistent' },
        expandedProjects: { 'proj-alpha': 1, 'proj-false': false },
      },
      filePath
    );
    assert.equal(Object.getPrototypeOf(written.projectToPartition), null);
    assert.equal(Object.getPrototypeOf(written.expandedProjects), null);
    assert.deepEqual(JSON.parse(JSON.stringify(written)), {
      version: 1,
      partitions: [{ id: 'part-1', name: 'Develop', collapsed: true }],
      projectToPartition: { 'proj-alpha': 'part-1' },
      expandedProjects: { 'proj-alpha': true },
    });

    const readBack = cdp.readProjectPartitionsData(filePath);
    assert.equal(readBack.exists, true);
    assert.deepEqual(readBack.data, written);

    fs.writeFileSync(filePath, '{corrupt', 'utf8');
    assert.equal(cdp.readProjectPartitionsData(filePath).exists, false);

    const dom = createPartitionsMiniDom({ projects: [], summaries: {} });
    const bindingPayloads = [];
    dom.win[cdp.PARTITIONS_BINDING] = (raw) => bindingPayloads.push(JSON.parse(raw));
    const origW = globalThis.window;
    const origD = globalThis.document;
    globalThis.window = dom.win;
    globalThis.document = dom.doc;
    try {
      const ctrl = partitionsFactory.mountProjectPartitions({
        root: dom.win,
        doc: dom.doc,
        config: { projectPartitions: 'on', language: 'en' },
        initialState: written,
        hasPersistedState: true,
        persistBinding: cdp.PARTITIONS_BINDING,
      });
      assert.deepEqual(ctrl.getState().partitions, written.partitions);
      assert.equal(ctrl.getState().projectToPartition['proj-alpha'], 'part-1');
      assert.equal(bindingPayloads[0]?.action, 'load', 'init should request freshest disk state');

      const added = ctrl.createPartition('Tools');
      assert.equal(added.ok, true);
      const saveCall = bindingPayloads.find((p) => p.action === 'save');
      assert.ok(saveCall, 'mutations must call persistBinding save');
      assert.deepEqual(saveCall.data.partitions.map((p) => p.name), ['Develop', 'Tools']);

      dom.win.localStorage.removeItem(partitionsFactory.STORAGE_KEY);
      ctrl.applyPersistedState(written, true);
      assert.deepEqual(ctrl.getState().partitions.map((p) => p.name), ['Develop']);
      assert.ok(dom.win.localStorage.getItem(partitionsFactory.STORAGE_KEY).includes('Develop'));

      bindingPayloads.length = 0;
      ctrl.applyPersistedState(null, false);
      assert.equal(bindingPayloads.length, 1);
      assert.equal(bindingPayloads[0].action, 'save');
      assert.deepEqual(bindingPayloads[0].data.partitions.map((p) => p.name), ['Develop']);

      ctrl.destroy();
    } finally {
      globalThis.window = origW;
      globalThis.document = origD;
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('RpcDispatcher: PARTITIONS_BINDING enforces trusted context, feature gate, 64KB cap, disk save/load, and peer broadcast', async () => {
  const { RpcDispatcher } = await import('../src/daemon/rpc-dispatcher.mjs');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-part-rpc-'));
  const filePath = path.join(tmpDir, 'project-partitions.json');
  try {
    let featureEnabled = true;
    const fakeCdp = {
      SETTING_BINDING: cdp.SETTING_BINDING,
      LEGACY_SETTING_BINDING: cdp.LEGACY_SETTING_BINDING,
      PARTITIONS_BINDING: cdp.PARTITIONS_BINDING,
      readConfig: () => ({ projectPartitions: featureEnabled ? 'on' : 'off' }),
      shouldEnableProjectPartitions: (cfg) => cfg?.projectPartitions === 'on',
      readProjectPartitionsData: () => cdp.readProjectPartitionsData(filePath),
      writeProjectPartitionsData: (raw) => cdp.writeProjectPartitionsData(raw, filePath),
    };

    const makeEntry = (id, { trusted = true } = {}) => {
      const evals = [];
      const ctxMeta = { frameId: 'main-frame', isDefault: true, type: 'default', docGen: 1 };
      return {
        id,
        evals,
        sidebarHostVerified: trusted,
        sidebarDocument: 1,
        sidebarVerifiedDocument: 1,
        sidebarHostContextId: 10,
        mainFrameId: 'main-frame',
        hasFrameTree: true,
        contextFrames: new Map([
          [10, ctxMeta],
          [99, { frameId: 'child-iframe', isDefault: true, type: 'default', docGen: 1 }],
        ]),
        session: {
          closed: false,
          async send(method, params) {
            if (method === 'Runtime.evaluate') evals.push(params);
            return {};
          },
        },
      };
    };

    const entryA = makeEntry('A', { trusted: true });
    const entryB = makeEntry('B', { trusted: true });
    const entryUntrusted = makeEntry('C', { trusted: false });
    const sessions = new Map([['a', entryA], ['b', entryB], ['c', entryUntrusted]]);

    const rpc = new RpcDispatcher({
      getCdp: () => fakeCdp,
      sessionRegistry: { sessions },
      channelOrchestrator: { isRunning: () => true },
    });

    await rpc.handleBindingCall(entryA, {
      name: cdp.PARTITIONS_BINDING,
      payload: JSON.stringify({ action: 'save', data: { partitions: [{ id: 'p1', name: 'Evil' }] } }),
      executionContextId: 99,
    });
    assert.equal(fs.existsSync(filePath), false, 'iframe context must be rejected fail-closed');

    await rpc.handleBindingCall(entryA, {
      name: cdp.PARTITIONS_BINDING,
      payload: JSON.stringify({ action: 'save', pad: 'x'.repeat(70000) }),
      executionContextId: 10,
    });
    assert.equal(fs.existsSync(filePath), false, 'oversized payload must be rejected');

    featureEnabled = false;
    await rpc.handleBindingCall(entryA, {
      name: cdp.PARTITIONS_BINDING,
      payload: JSON.stringify({ action: 'save', data: { partitions: [{ id: 'p1', name: 'Disabled' }] } }),
      executionContextId: 10,
    });
    assert.equal(fs.existsSync(filePath), false, 'save must be rejected when projectPartitions is off');

    featureEnabled = true;
    const saveRes = await rpc.handleBindingCall(entryA, {
      name: cdp.PARTITIONS_BINDING,
      payload: JSON.stringify({
        action: 'save',
        data: { partitions: [{ id: 'p1', name: 'Develop', collapsed: false }], projectToPartition: { 'proj-1': 'p1' }, expandedProjects: {} },
      }),
      executionContextId: 10,
    });
    assert.equal(saveRes.ok, true);
    assert.equal(cdp.readProjectPartitionsData(filePath).data.partitions[0].name, 'Develop');
    assert.equal(entryA.evals.length, 0);
    assert.equal(entryB.evals.length, 1);
    assert.match(entryB.evals[0].expression, /applyPersistedState/);
    assert.match(entryB.evals[0].expression, /Develop/);
    assert.equal(entryUntrusted.evals.length, 0, 'untrusted peer must not receive broadcast');

    const loadRes = await rpc.handleBindingCall(entryA, {
      name: cdp.PARTITIONS_BINDING,
      payload: JSON.stringify({ action: 'load' }),
      executionContextId: 10,
    });
    assert.equal(loadRes.ok, true);
    assert.equal(loadRes.exists, true);
    assert.equal(entryA.evals.length, 1);
    assert.match(entryA.evals[0].expression, /applyPersistedState/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('inject.js P0-3 partitions-binding helper: enforces sidebarHostVerified, docGen, removeBinding, and fail-closed peer broadcast', async () => {
  const helper = require(path.join(ROOT, 'src', 'cdp', 'partitions-binding.cjs'));
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-part-inj-'));
  const filePath = path.join(tmpDir, 'project-partitions.json');
  try {
    const callsA = [];
    const callsB = [];
    const callsBad = [];
    const mkSess = (log) => ({
      closed: false,
      async send(method, params) { log.push([method, params]); return {}; },
    });
    const entryA = {
      session: mkSess(callsA),
      sidebarHostVerified: false,
      projectPartitionsBindingAdded: false,
      projectPartitionsBindingPending: null,
      mainFrameId: 'main-A',
      docGen: 2,
      contextFrames: new Map([[11, { frameId: 'main-A', isDefault: true, type: 'default', docGen: 2 }]]),
    };
    const entryB = {
      session: mkSess(callsB),
      sidebarHostVerified: true,
      mainFrameId: 'main-B',
      docGen: 3,
      contextFrames: new Map([[22, { frameId: 'main-B', isDefault: true, type: 'default', docGen: 3 }]]),
    };
    const entryStale = {
      session: mkSess(callsBad),
      sidebarHostVerified: true,
      mainFrameId: 'main-C',
      docGen: 4,
      contextFrames: new Map([[33, { frameId: 'main-C', isDefault: true, type: 'default', docGen: 3 }]]),
    };
    const attached = new Map([['a', entryA], ['b', entryB], ['c', entryStale]]);

    // Unverified host must not register binding
    assert.equal(await helper.ensurePartitionsBinding(entryA.session, entryA, { projectPartitions: 'on' }, cdp.PARTITIONS_BINDING), false);
    assert.equal(callsA.length, 0);

    // Verified host registers binding once & removes symmetrically when toggled off
    entryA.sidebarHostVerified = true;
    assert.equal(await helper.ensurePartitionsBinding(entryA.session, entryA, { projectPartitions: 'on' }, cdp.PARTITIONS_BINDING), true);
    assert.equal(callsA[0][0], 'Runtime.addBinding');
    assert.equal(await helper.ensurePartitionsBinding(entryA.session, entryA, { projectPartitions: 'off' }, cdp.PARTITIONS_BINDING), false);
    assert.equal(callsA[1][0], 'Runtime.removeBinding');
    assert.equal(entryA.projectPartitionsBindingAdded, false);

    // Save broadcasts ONLY to verified peer B with matching docGen contextId=22 (skips stale docGen peer C)
    callsA.length = 0;
    const ok = await helper.handlePartitionsBindingCall({
      session: entryA.session,
      entry: entryA,
      payload: JSON.stringify({ action: 'save', data: { partitions: [{ id: 'p1', name: 'Core' }] } }),
      executionContextId: 11,
      attached,
      isTrustedMainFrameContext: (e, cid) => e.contextFrames.has(cid),
      readConfig: () => ({ projectPartitions: 'on' }),
      readProjectPartitionsData: () => cdp.readProjectPartitionsData(filePath),
      writeProjectPartitionsData: (d) => cdp.writeProjectPartitionsData(d, filePath),
    });
    assert.equal(ok, true);
    assert.equal(callsB.length, 1);
    assert.equal(callsB[0][1].contextId, 22);
    assert.equal(callsBad.length, 0, 'peer with mismatched docGen must be skipped fail-closed');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('hardening: prototype-key injection (__proto__/constructor/prototype/valueOf), 500/128 caps, and win.cancelAnimationFrame', () => {
  const maliciousPayload = JSON.parse(
    '{"partitions":[{"id":"p1","name":"Core","collapsed":false}],"projectToPartition":{"__proto__":"p1","constructor":"p1","prototype":"p1","valueOf":"p1","safe-proj":"p1"},"expandedProjects":{"__proto__":true,"constructor":true,"prototype":true,"toString":true}}'
  );

  // 1) Backend store normalizer: null-prototype maps + forbidden keys stripped
  const storeNorm = cdp.normalizeProjectPartitionsData(maliciousPayload);
  assert.equal(Object.getPrototypeOf(storeNorm.projectToPartition), null, 'store projectToPartition must use null prototype');
  assert.equal(Object.getPrototypeOf(storeNorm.expandedProjects), null, 'store expandedProjects must use null prototype');
  assert.equal(Object.prototype.hasOwnProperty.call(storeNorm.projectToPartition, '__proto__'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(storeNorm.projectToPartition, 'constructor'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(storeNorm.projectToPartition, 'prototype'), false);
  assert.equal(storeNorm.projectToPartition['toString'], undefined, 'unassigned Object.prototype key must not collide');
  assert.equal(storeNorm.projectToPartition['valueOf'], 'p1');
  assert.equal(storeNorm.projectToPartition['safe-proj'], 'p1');
  assert.equal(Object.prototype.hasOwnProperty.call(storeNorm.expandedProjects, '__proto__'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(storeNorm.expandedProjects, 'constructor'), false);
  assert.equal(storeNorm.expandedProjects['valueOf'], undefined);
  assert.equal(storeNorm.expandedProjects['toString'], true);

  // 2) Host normalizer: null-prototype maps + forbidden keys stripped + 500 entries / 128-char key cap aligned with store
  const hostNorm = partitionsHost.normalizePartitionsState(maliciousPayload);
  assert.equal(Object.getPrototypeOf(hostNorm.projectToPartition), null, 'host projectToPartition must use null prototype');
  assert.equal(Object.getPrototypeOf(hostNorm.expandedProjects), null, 'host expandedProjects must use null prototype');
  assert.equal(Object.prototype.hasOwnProperty.call(hostNorm.projectToPartition, '__proto__'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(hostNorm.projectToPartition, 'constructor'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(hostNorm.projectToPartition, 'prototype'), false);
  assert.equal(hostNorm.projectToPartition['toString'], undefined);
  assert.equal(hostNorm.projectToPartition['valueOf'], 'p1');

  const bigP2p = {};
  const bigExp = {};
  for (let i = 0; i < 620; i++) {
    const k = `proj-${i}-${'a'.repeat(140)}`;
    bigP2p[k] = 'p1';
    bigExp[k] = true;
  }
  const capped = partitionsHost.normalizePartitionsState({
    partitions: [{ id: 'p1', name: 'Cap' }],
    projectToPartition: bigP2p,
    expandedProjects: bigExp,
  });
  const cappedP2pKeys = Object.keys(capped.projectToPartition);
  const cappedExpKeys = Object.keys(capped.expandedProjects);
  assert.equal(cappedP2pKeys.length, 500, 'host projectToPartition must cap at 500 entries');
  assert.equal(cappedExpKeys.length, 500, 'host expandedProjects must cap at 500 entries');
  assert.ok(cappedP2pKeys.every((k) => k.length <= 128), 'host projectToPartition keys must cap at 128 chars');
  assert.ok(cappedExpKeys.every((k) => k.length <= 128), 'host expandedProjects keys must cap at 128 chars');

  // 3) Controller: blocks __proto__/constructor/prototype mutations, safely handles valueOf/toString project IDs, and uses win.cancelAnimationFrame
  const projects = [
    { id: 'valueOf', name: 'ValueOfRepo', projectResources: { resources: [] } },
    { id: 'toString', name: 'ToStringRepo', projectResources: { resources: [] } },
  ];
  const dom = createPartitionsMiniDom({ projects, summaries: {} });
  let cancelledRafIds = [];
  let rafSeq = 100;
  dom.win.requestAnimationFrame = () => ++rafSeq;
  dom.win.cancelAnimationFrame = function cancelSpy(id) {
    assert.equal(this, dom.win, 'win.cancelAnimationFrame must preserve win receiver binding');
    cancelledRafIds.push(id);
  };
  const origW = globalThis.window;
  const origD = globalThis.document;
  globalThis.window = dom.win;
  globalThis.document = dom.doc;
  try {
    const ctrl = partitionsFactory.mountProjectPartitions({
      root: dom.win,
      doc: dom.doc,
      config: { projectPartitions: 'on', language: 'en' },
    });
    const part = ctrl.createPartition('SafeGroup').partition;
    ctrl.assignProjectToPartition('__proto__', part.id);
    ctrl.assignProjectToPartition('constructor', part.id);
    ctrl.assignProjectToPartition('prototype', part.id);
    ctrl.toggleProjectExpanded('__proto__', true);
    ctrl.toggleProjectExpanded('constructor', true);
    const st1 = ctrl.getState();
    assert.deepEqual(Object.keys(st1.projectToPartition), [], 'dangerous prototype keys must never be assigned');
    assert.deepEqual(Object.keys(st1.expandedProjects), [], 'dangerous prototype keys must never be expanded');

    // Unassigned valueOf/toString must NOT appear assigned/expanded; explicit assign works safely
    ctrl.renderPartitions();
    assert.equal(dom.sidebar.querySelectorAll('.ag-prism-part-project').length, 0);
    ctrl.assignProjectToPartition('valueOf', part.id);
    ctrl.renderPartitions();
    const rows = dom.sidebar.querySelectorAll('.ag-prism-part-project');
    assert.equal(rows.length, 1);
    assert.equal(rows[0].getAttribute('data-project-id'), 'valueOf');

    // Toggle schedules deferred rAF, then destroy cancels it via win.cancelAnimationFrame
    ctrl.toggleProjectExpanded('valueOf', true);
    ctrl.destroy();
    assert.ok(cancelledRafIds.length >= 1, 'destroy() must cancel pending rAF via win.cancelAnimationFrame');
  } finally {
    globalThis.window = origW;
    globalThis.document = origD;
  }
});

test('hardening: Ch17 tracksSkippedNonHost removes PARTITIONS_BINDING on skipped-non-host, keeps off=0B/0-binding, and exposes manifest partitionsBinding', async () => {
  const { recordTrackableSkipOutcome, applyAllChannelsToEntry } = await import('../src/daemon/channel-sync-engine.mjs');
  const { createManifest } = await import('../scripts/build-common.mjs');
  const { PrismDaemon } = await import('../sidecars/daemon/main.mjs');

  // 1) Registry metadata + manifest symmetry
  const spec = cdp.findChannel('projectPartitions');
  assert.equal(spec.tracksSkippedNonHost, true, 'projectPartitions must declare tracksSkippedNonHost=true');
  assert.equal(spec.fields.skippedField, 'projectPartitionsSkipped', 'projectPartitions must declare skippedField');
  const manifest = createManifest();
  assert.equal(manifest.partitionsBinding, cdp.PARTITIONS_BINDING, 'createManifest() must expose partitionsBinding');

  // 2) skipped-non-host marks projectPartitionsSkipped=true and immediately calls Runtime.removeBinding
  const sent = [];
  const entry = {
    projectPartitionsMounted: false,
    projectPartitionsSkipped: false,
    projectPartitionsBindingAdded: true,
    projectPartitionsScriptId: 'scr-17',
    lastProjectPartitionsSig: '',
    session: {
      closed: false,
      async send(method, params) {
        sent.push([method, params]);
        return {};
      },
    },
  };
  await recordTrackableSkipOutcome({ getCdp: () => cdp }, entry, spec, { ok: false, status: 'skipped-non-host' }, 'hash17');
  assert.equal(entry.projectPartitionsMounted, false);
  assert.equal(entry.projectPartitionsSkipped, true, 'skipped-non-host must mark projectPartitionsSkipped=true');
  assert.equal(entry.projectPartitionsBindingAdded, false, 'skipped-non-host must clear projectPartitionsBindingAdded');
  assert.equal(
    sent.some(([m, p]) => m === 'Runtime.removeBinding' && p?.name === cdp.PARTITIONS_BINDING),
    true,
    'skipped-non-host must immediately revoke PARTITIONS_BINDING'
  );

  // 3) Default off config must still perform 0 compile and 0 Runtime.addBinding for projectPartitions
  const daemon = new PrismDaemon({
    rootDir: ROOT,
    bundleCachePath: false,
    silent: true,
    enableAutoUpdateTimer: false,
    enableStorageGuardTimer: false,
  });
  try {
    daemon._cdp = { ...cdp, readConfig: () => ({ ...cdp.DEFAULT_CONFIG, projectPartitions: 'off' }) };
    daemon.channelOrchestrator.ensureOmniServer = async () => null;
    daemon.rebuildBundle();
    assert.equal(daemon.channelOrchestrator.getChannelExpr('projectPartitions'), '', 'projectPartitions=off must compile to empty string');
    const applySends = [];
    const offEntry = {
      sidebarDocument: 0,
      contextFrames: new Map(),
      session: {
        closed: false,
        async send(method, params) {
          applySends.push([method, params]);
          return method === 'Page.addScriptToEvaluateOnNewDocument' ? { identifier: 'id-1' } : {};
        },
        async evaluate() {
          return { status: 'ok', ok: true };
        },
      },
    };
    await applyAllChannelsToEntry(daemon.channelOrchestrator, offEntry);
    assert.equal(offEntry.projectPartitionsSkipped, false);
    assert.equal(
      applySends.some(([m, p]) => m === 'Runtime.addBinding' && p?.name === cdp.PARTITIONS_BINDING),
      false,
      'projectPartitions=off must never call Runtime.addBinding for PARTITIONS_BINDING'
    );
  } finally {
    await daemon.stop(false, { skipAutoArchive: true });
  }
});

test('223 static invariants: zero String(fn) source sniffing, zero mask-image/CSS bans, 9-locale full coverage, <= 780 lines, Ch17 <= 60000 B', () => {
  const uiSrc = fs.readFileSync(path.join(ROOT, 'vendor', 'project-partitions', 'partitions-ui.js'), 'utf8');
  const hostSrc = fs.readFileSync(path.join(ROOT, 'vendor', 'project-partitions', 'partitions-host.js'), 'utf8');
  const clientSrc = fs.readFileSync(path.join(ROOT, 'vendor', 'project-partitions', 'partitions-client.js'), 'utf8');

  assert.equal(/captureNativeArchiveHooks|Function\.prototype\.toString|\.toString\s*\(|String\s*\([^)]*(?:\bonClick\b|\bfn\b|\bfunc\b|\bcb\b|\bhandler\b)/i.test(hostSrc), false, 'partitions-host.js must not use String(fn) source sniffing');
  const tryNativeBlock = hostSrc.slice(hostSrc.indexOf('function findNativeConvMenuItem'), hostSrc.indexOf('function isConversationOpenInPane'));
  assert.equal(/String\s*\(|\.toString|new RegExp|\/\w+\//.test(tryNativeBlock), false, 'findNativeConvMenuItem/tryNative must inspect only structured it.id');
  assert.equal(/\.ag-pp-ca\b|mask-image/.test(uiSrc + clientSrc), false, 'must avoid legacy .ag-pp-ca 3-button wall and mask-image');

  const cssMatch = uiSrc.match(/const PARTITIONS_CSS\s*=\s*'([^']*)';/);
  assert.ok(cssMatch, 'PARTITIONS_CSS must be present');
  const cssText = cssMatch[1];
  assert.equal(/[^\x20-\x7E]/.test(cssText), false, 'PARTITIONS_CSS must stay 100% ASCII');
  assert.equal(/:has\(|backdrop-filter/i.test(cssText), false, 'PARTITIONS_CSS must avoid :has( and backdrop-filter');

  assert.ok(clientSrc.split('\n').length <= 780, `partitions-client.js lines ${clientSrc.split('\n').length} must be <= 780`);
  for (const [name, src] of [['ui', uiSrc], ['host', hostSrc], ['client', clientSrc]]) {
    assert.ok(src.split('\n').length <= 800, `${name} must be <= 800 lines`);
    assert.ok(Buffer.byteLength(src, 'utf8') <= 128 * 1024, `${name} must be <= 131072 bytes`);
  }

  const expr = cdp.buildProjectPartitionsExpression({ projectPartitions: 'on' }, { noDiskCache: true });
  const ch17Bytes = Buffer.byteLength(expr, 'utf8');
  const ch17Budget = cdp.CHANNEL_REGISTRY.find((c) => c.id === 'projectPartitions').budgetBytes;
  assert.ok(ch17Bytes <= ch17Budget, `Ch17 compressed size ${ch17Bytes} must be <= ${ch17Budget} B`);

  const uiMod = require(path.join(ROOT, 'vendor', 'project-partitions', 'partitions-ui.js'));
  const enKeys = Object.keys(uiMod.I18N.en || {});
  assert.ok(enKeys.length >= 50, 'I18N must include all base + conversation menu/toast keys');
  for (const loc of CANONICAL_9_LOCALES) {
    assert.ok(uiMod.I18N[loc], `missing locale ${loc}`);
    for (const k of enKeys) {
      assert.equal(typeof uiMod.I18N[loc][k], 'string', `missing ${loc}.${k}`);
      assert.ok(uiMod.I18N[loc][k].trim().length > 0, `empty ${loc}.${k}`);
      if (NON_CJK_LOCALES.includes(loc)) {
        assert.equal(CJK_RE.test(uiMod.I18N[loc][k]), false, `non-CJK locale ${loc}.${k} leaked CJK`);
      }
    }
  }
});

test('223 conversation row: 3-group context menu, conditional Stop, Pin/Unread/Copy/Split/Stop actions, and tryNative id lookup', async () => {
  const projects = [{ id: 'proj-alpha', name: 'AlphaApp', projectResources: { resources: [{ type: { case: 'folderUri', value: 'file:///D:/Work/AlphaApp' } }] } }];
  const summaries = {
    'conv-idle': {
      trajectoryType: 4, summary: 'Idle Chat', lastModifiedTime: { seconds: 1700000100n },
      workspaces: [{ workspaceFolderAbsoluteUri: 'file:///D:/Work/AlphaApp' }],
      annotations: { markedAsUnread: true, pinned: false },
    },
    'conv-run': {
      trajectoryType: 4, summary: 'Running Chat', status: 2, lastModifiedTime: { seconds: 1700000200n },
      workspaces: [{ workspaceFolderAbsoluteUri: 'file:///D:/Work/AlphaApp' }],
      annotations: { pinned: true, conversationGroupId: 'grp-1' },
    },
  };
  const dom = createPartitionsMiniDom({ projects, summaries, multiConvoLayout: { rootNode: { type: 'pane', cascadeId: 'conv-idle' } } });
  const origWindow = globalThis.window;
  const origDoc = globalThis.document;
  globalThis.window = dom.win;
  globalThis.document = dom.doc;
  try {
    const ctrl = partitionsFactory.mountProjectPartitions({ root: dom.win, doc: dom.doc, config: { projectPartitions: 'on', language: 'en' } });
    const partId = ctrl.createPartition('Work').partition.id;
    ctrl.assignProjectToPartition('proj-alpha', partId);
    ctrl.toggleProjectExpanded('proj-alpha', true);
    ctrl.renderPartitions();

    const wraps = dom.sidebar.querySelectorAll('.ag-pp-cw');
    assert.equal(wraps.length, 2);
    assert.equal(dom.sidebar.querySelectorAll('.ag-pp-ca').length, 0, 'must not render legacy hover button wall');
    for (const wrap of wraps) {
      const hoverBtns = wrap.querySelectorAll('.ag-prism-part-conv-actions button');
      assert.equal(hoverBtns.length, 2, 'native-parity conversation row must expose exactly 2 hover buttons (Archive + More)');
    }
    const idleWrap = wraps.find((w) => w.getAttribute('data-cascade-id') === 'conv-idle');
    const runWrap = wraps.find((w) => w.getAttribute('data-cascade-id') === 'conv-run');
    assert.equal(idleWrap.getAttribute('data-unread'), '1');
    assert.ok(idleWrap.querySelector('.ag-pp-ud'), 'unread dot must render on unread idle conv');
    assert.equal(runWrap.getAttribute('data-unread'), null);

    // 1. Open context menu on idle conv: 3 groups separated by 2 separators, NO Stop item
    idleWrap.dispatchEvent({ type: 'contextmenu', bubbles: true, clientX: 60, clientY: 90 });
    assert.equal(idleWrap.getAttribute('data-menu-open'), '1');
    const menu1 = dom.doc.body.querySelector('.ag-pp-cm');
    assert.ok(menu1);
    assert.equal(menu1.querySelectorAll('[role="separator"]').length, 2, '3-group menu needs 2 separators');
    const labels1 = menu1.querySelectorAll('[role="menuitem"]').map((b) => b.textContent);
    assert.deepEqual(labels1, ['Pin', 'Mark Read', 'Rename', 'Archive', 'Copy Title', 'Copy ID', 'Split Right', 'Split Down', 'Delete']);
    assert.equal(menu1.querySelector('.ag-prism-part-popup-item.is-danger')?.textContent, 'Delete');

    // Copy Title -> clipboardService + toast; Copy ID
    menu1.querySelectorAll('[role="menuitem"]')[4].click();
    assert.equal(dom.clipboardWrites.at(-1), 'Idle Chat');
    assert.equal(dom.doc.body.querySelector('.ag-prism-part-toast-msg')?.textContent, 'Title copied');

    idleWrap.dispatchEvent({ type: 'contextmenu', bubbles: true, clientX: 60, clientY: 90 });
    dom.doc.body.querySelectorAll('.ag-pp-cm [role="menuitem"]')[5].click();
    assert.equal(dom.clipboardWrites.at(-1), 'conv-idle');

    // Pin + Mark Read
    idleWrap.dispatchEvent({ type: 'contextmenu', bubbles: true, clientX: 60, clientY: 90 });
    dom.doc.body.querySelectorAll('.ag-pp-cm [role="menuitem"]')[0].click();
    await new Promise((r) => setTimeout(r, 10));
    assert.deepEqual(dom.clientCalls.at(-1), ['updateConversationAnnotations', 'conv-idle', { pinned: true }, true]);

    idleWrap.dispatchEvent({ type: 'contextmenu', bubbles: true, clientX: 60, clientY: 90 });
    dom.doc.body.querySelectorAll('.ag-pp-cm [role="menuitem"]')[1].click();
    await new Promise((r) => setTimeout(r, 10));
    assert.deepEqual(dom.clientCalls.at(-1), ['updateConversationAnnotations', 'conv-idle', { markedAsUnread: false }, true]);

    // Split Right when open -> commandsService.executeCommand('splitConvoHorizontal')
    idleWrap.dispatchEvent({ type: 'contextmenu', bubbles: true, clientX: 60, clientY: 90 });
    dom.doc.body.querySelectorAll('.ag-pp-cm [role="menuitem"]')[6].click();
    assert.equal(dom.commandCalls.at(-1), 'splitConvoHorizontal');

    // Split Down on closed conv without native row -> gentle splitErr toast
    runWrap.dispatchEvent({ type: 'contextmenu', bubbles: true, clientX: 60, clientY: 90 });
    const menu2 = dom.doc.body.querySelector('.ag-pp-cm');
    const labels2 = menu2.querySelectorAll('[role="menuitem"]').map((b) => b.textContent);
    assert.deepEqual(labels2, ['Unpin', 'Mark Unread', 'Rename', 'Archive', 'Copy Title', 'Copy ID', 'Split Right', 'Split Down', 'Stop', 'Delete']);
    menu2.querySelectorAll('[role="menuitem"]')[7].click();
    assert.equal(dom.doc.body.querySelector('.ag-prism-part-toast-msg')?.textContent, 'Open chat to split');

    // Running Stop -> cancelCascadeInvocation
    runWrap.dispatchEvent({ type: 'contextmenu', bubbles: true, clientX: 60, clientY: 90 });
    dom.doc.body.querySelectorAll('.ag-pp-cm [role="menuitem"]')[8].click();
    await new Promise((r) => setTimeout(r, 10));
    assert.deepEqual(dom.clientCalls.at(-1), ['cancelCascadeInvocation', { conversationId: 'conv-run' }]);

    // tryNative structured id lookup (zero String(fn)) works on native conv row
    const hostBridge = partitionsHost.createHostBridge({ win: dom.win, doc: dom.doc });
    const natRow = dom.doc.createElement('div');
    natRow.setAttribute('data-testid', 'conversation-row-sidebar');
    natRow.setAttribute('data-cascade-id', 'conv-native');
    let nativeHit = 0;
    natRow.__reactFiber$test = {
      memoizedProps: {
        items: () => [{ id: 'split', items: [{ id: 'split-1', onClick: () => { nativeHit += 1; } }] }],
      },
    };
    dom.sidebar.appendChild(natRow);
    assert.equal(hostBridge.splitConversation('conv-native', 'down', 'proj-alpha').ok, true);
    assert.equal(nativeHit, 1);

    hostBridge.dispose();
    ctrl.destroy();
  } finally {
    globalThis.window = origWindow;
    globalThis.document = origDoc;
  }
});

test('223 double-click inline rename handles IME/Escape/blur races without store-notify teardown', async () => {
  const projects = [{ id: 'proj-alpha', name: 'AlphaApp', projectResources: { resources: [{ type: { case: 'folderUri', value: 'file:///D:/Work/AlphaApp' } }] } }];
  const summaries = {
    'conv-1': {
      trajectoryType: 4, summary: 'Original Title', lastModifiedTime: { seconds: 1700000100n },
      workspaces: [{ workspaceFolderAbsoluteUri: 'file:///D:/Work/AlphaApp' }],
    },
  };
  const dom = createPartitionsMiniDom({ projects, summaries });
  const origWindow = globalThis.window;
  const origDoc = globalThis.document;
  globalThis.window = dom.win;
  globalThis.document = dom.doc;
  try {
    const ctrl = partitionsFactory.mountProjectPartitions({ root: dom.win, doc: dom.doc, config: { projectPartitions: 'on', language: 'en' } });
    const partId = ctrl.createPartition('Work').partition.id;
    ctrl.assignProjectToPartition('proj-alpha', partId);
    ctrl.toggleProjectExpanded('proj-alpha', true);
    ctrl.renderPartitions();

    const wrap = () => dom.sidebar.querySelector('.ag-pp-cw[data-cascade-id="conv-1"]');
    wrap().querySelector('.ag-prism-part-conv-row').dispatchEvent({ type: 'dblclick', bubbles: true });
    assert.equal(wrap().getAttribute('data-editing'), '1');
    const inp1 = wrap().querySelector('.ag-pp-ci');
    assert.ok(inp1);

    // Background store notify must not destroy active input
    dom.store.notify();
    ctrl.renderPartitions();
    assert.equal(wrap().querySelector('.ag-pp-ci'), inp1);

    // IME composing Enter must not commit
    inp1.value = 'IME Partial';
    inp1.dispatchEvent({ type: 'keydown', key: 'Enter', isComposing: true });
    assert.equal(wrap().getAttribute('data-editing'), '1');

    // Escape cancels cleanly and trailing blur must NOT fire RPC
    inp1.dispatchEvent({ type: 'keydown', key: 'Escape' });
    inp1.dispatchEvent({ type: 'blur' });
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(dom.clientCalls.length, 0);
    assert.equal(wrap().getAttribute('data-editing'), null);

    // Normal Enter commits once and trailing blur does NOT double-fire
    wrap().querySelector('.ag-prism-part-conv-row').dispatchEvent({ type: 'dblclick', bubbles: true });
    const inp2 = wrap().querySelector('.ag-pp-ci');
    inp2.value = 'Renamed Title';
    inp2.dispatchEvent({ type: 'keydown', key: 'Enter' });
    inp2.dispatchEvent({ type: 'blur' });
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(dom.clientCalls.length, 1);
    assert.deepEqual(dom.clientCalls[0], ['updateConversationAnnotations', 'conv-1', { title: 'Renamed Title' }, true]);

    ctrl.destroy();
  } finally {
    globalThis.window = origWindow;
    globalThis.document = origDoc;
  }
});

test('223 archive Undo toast rollback + auto-dismiss and Delete gentle secondary confirm dialog', async (t) => {
  const projects = [{ id: 'proj-alpha', name: 'AlphaApp', projectResources: { resources: [{ type: { case: 'folderUri', value: 'file:///D:/Work/AlphaApp' } }] } }];
  const summaries = {
    'conv-active': {
      trajectoryType: 4, summary: 'Active Thread', lastModifiedTime: { seconds: 1700000100n },
      workspaces: [{ workspaceFolderAbsoluteUri: 'file:///D:/Work/AlphaApp' }],
    },
  };
  const dom = createPartitionsMiniDom({ projects, summaries });
  dom.win.location.pathname = '/c/conv-active';
  const origWindow = globalThis.window;
  const origDoc = globalThis.document;
  globalThis.window = dom.win;
  globalThis.document = dom.doc;
  try {
    const ctrl = partitionsFactory.mountProjectPartitions({ root: dom.win, doc: dom.doc, config: { projectPartitions: 'on', language: 'en' } });
    const partId = ctrl.createPartition('Work').partition.id;
    ctrl.assignProjectToPartition('proj-alpha', partId);
    ctrl.toggleProjectExpanded('proj-alpha', true);
    ctrl.renderPartitions();

    // Archive from context menu -> RPC + nav home + Undo toast
    const waitRender = () => new Promise((r) => setTimeout(r, 30));
    dom.sidebar.querySelector('.ag-pp-cw').dispatchEvent({ type: 'contextmenu', bubbles: true, clientX: 50, clientY: 80 });
    dom.doc.body.querySelectorAll('.ag-pp-cm [role="menuitem"]')[3].click();
    await waitRender();

    assert.deepEqual(dom.clientCalls[0], ['updateConversationAnnotations', 'conv-active', { archived: true }, true]);
    assert.equal(dom.navCalls.at(-1)?.to, '/');
    assert.equal(dom.sidebar.querySelectorAll('.ag-pp-cw').length, 0, 'archived conv removed from tree');

    const toast = dom.doc.body.querySelector('.ag-prism-part-toast');
    assert.ok(toast);
    assert.match(toast.querySelector('.ag-prism-part-toast-msg').textContent, /Active Thread/);
    const undoBtn = toast.querySelector('.ag-prism-part-toast-act');
    assert.equal(undoBtn.textContent, 'Undo');

    // Click Undo -> unarchive RPC + toast removed + conv restored
    undoBtn.click();
    await waitRender();
    assert.deepEqual(dom.clientCalls[1], ['updateConversationAnnotations', 'conv-active', { archived: false }, true]);
    assert.equal(dom.doc.body.querySelector('.ag-prism-part-toast'), null);
    assert.equal(dom.sidebar.querySelectorAll('.ag-pp-cw').length, 1, 'undo must restore conversation row');

    // Verify toast auto-dismiss fade lifecycle with mock timers
    t.mock.timers.enable({ apis: ['setTimeout'] });
    dom.sidebar.querySelector('.ag-pp-cw').dispatchEvent({ type: 'contextmenu', bubbles: true, clientX: 50, clientY: 80 });
    dom.doc.body.querySelectorAll('.ag-pp-cm [role="menuitem"]')[3].click();
    for (let i = 0; i < 8; i++) await Promise.resolve();
    const toast2 = dom.doc.body.querySelector('.ag-prism-part-toast');
    assert.ok(toast2);
    t.mock.timers.tick(4800);
    assert.equal(toast2.classList.contains('is-leaving'), true);
    t.mock.timers.tick(230);
    assert.equal(dom.doc.body.querySelector('.ag-prism-part-toast'), null);
    t.mock.timers.reset();

    // Undo once more cleanly using real timer so conv is back for Delete confirm check
    await dom.cascadeClient.updateConversationAnnotations('conv-active', { archived: false }, true);
    dom.clientCalls.length = 0;
    ctrl.renderPartitions();

    // Delete -> Cancel aborts with 0 RPC
    dom.sidebar.querySelector('.ag-pp-cw').dispatchEvent({ type: 'contextmenu', bubbles: true, clientX: 50, clientY: 80 });
    const itemsA = dom.doc.body.querySelectorAll('.ag-pp-cm [role="menuitem"]');
    itemsA[itemsA.length - 1].click();
    const dlg1 = dom.doc.body.querySelector('.ag-prism-part-dialog');
    assert.ok(dlg1);
    assert.match(dlg1.querySelector('.ag-prism-part-dialog-msg').textContent, /Active Thread/);
    dlg1.querySelector('.ag-prism-part-btn').click();
    assert.equal(dom.doc.body.querySelector('.ag-prism-part-dialog'), null);
    assert.equal(dom.clientCalls.length, 0, 'Cancel must not delete');

    // Delete -> Confirm invokes deleteCascadeTrajectory + nav home
    dom.sidebar.querySelector('.ag-pp-cw').dispatchEvent({ type: 'contextmenu', bubbles: true, clientX: 50, clientY: 80 });
    const itemsB = dom.doc.body.querySelectorAll('.ag-pp-cm [role="menuitem"]');
    itemsB[itemsB.length - 1].click();
    dom.doc.body.querySelector('.ag-prism-part-btn-danger').click();
    await waitRender();
    assert.deepEqual(dom.clientCalls[0], ['deleteCascadeTrajectory', 'conv-active']);
    assert.equal(dom.sidebar.querySelectorAll('.ag-pp-cw').length, 0);

    ctrl.destroy();
  } finally {
    globalThis.window = origWindow;
    globalThis.document = origDoc;
  }
});

test('virtualizer scrollMargin sync: tracks partition height via ResizeObserver, preserves base margin across React setOptions, and restores on delete/destroy', () => {
  const projects = [
    { id: 'proj-a', name: 'Alpha', projectResources: { resources: [] } },
    { id: 'proj-b', name: 'Beta', projectResources: { resources: [] } },
  ];
  const dom = createPartitionsMiniDom({ projects, summaries: {} });

  // Build a mock TanStack Virtual instance placed deep in the hook chain (hook index 37, matching Antigravity host)
  let measureCalls = 0;
  let notifyCalls = 0;
  let clearCacheCalls = 0;
  const itemSizeCache = new Map([['header-proj-a', 0], ['header-proj-b', 33]]);
  itemSizeCache.clear = () => { clearCacheCalls += 1; };
  const origSetOptions = function setOptions(nextOpts) {
    this.options = Object.assign({}, this.options, nextOpts);
  };
  const mockVirt = {
    options: { count: 20, scrollMargin: 0, overscan: 10 },
    itemSizeCache,
    setOptions: origSetOptions,
    getMeasurements() { measureCalls += 1; return []; },
    maybeNotify() { notifyCalls += 1; },
  };
  let hookHead = { memoizedState: { current: mockVirt }, next: null };
  for (let i = 0; i < 37; i++) hookHead = { memoizedState: i, next: hookHead };
  dom.sidebar.__reactFiber$test = {
    memoizedProps: {},
    return: {
      memoizedProps: {
        items: [{ type: 'section-header', id: 'main-section-header' }, { type: 'header', id: 'header-proj-a' }],
        onToggleCollapseSection: () => {},
        scrollMargin: 0,
      },
      memoizedState: hookHead,
      return: null,
    },
  };

  // Mock ResizeObserver on dom.win
  const roInstances = [];
  class MockResizeObserver {
    constructor(cb) {
      this.cb = cb;
      this.targets = new Set();
      this.disconnected = false;
      roInstances.push(this);
    }
    observe(el) { this.targets.add(el); }
    unobserve(el) { this.targets.delete(el); }
    disconnect() { this.disconnected = true; this.targets.clear(); }
    trigger() { this.cb([]); }
  }
  dom.win.ResizeObserver = MockResizeObserver;

  // Simulate virtual canvas sibling inside conversation-list-sidebar
  const virtualCanvas = dom.sidebar.firstElementChild;
  let partHeight = 540;
  let canvasOffsetTop = 552;
  Object.defineProperty(virtualCanvas, 'offsetTop', { configurable: true, get: () => canvasOffsetTop });

  const origW = globalThis.window;
  const origD = globalThis.document;
  globalThis.window = dom.win;
  globalThis.document = dom.doc;
  try {
    assert.equal(partitionsHost.findSidebarVirtualizer(dom.sidebar), mockVirt, 'must find virtualizer even at deep hook index 37');

    const ctrl = partitionsFactory.mountProjectPartitions({
      root: dom.win,
      doc: dom.doc,
      config: { projectPartitions: 'on', language: 'en' },
    });

    // No partitions yet -> scrollMargin remains 0
    assert.equal(mockVirt.options.scrollMargin, 0);

    // Create partition -> .ag-prism-partitions-root is inserted before virtualCanvas
    const created = ctrl.createPartition('Games');
    assert.equal(created.ok, true);
    const partRoot = dom.sidebar.querySelector('.ag-prism-partitions-root');
    assert.ok(partRoot);
    const secHead = partRoot.querySelector('.ag-prism-part-sec-head');
    const secToggle = partRoot.querySelector('.ag-prism-part-sec-toggle');
    assert.ok(secHead && !secHead.classList.contains('bg-sidebar'), 'partition header must NOT carry sticky bg-sidebar backdrop');
    assert.ok(secToggle, 'partition toggle button must render');
    assert.equal(/\.ag-prism-part-sec-head\{[^}]*position:sticky/.test(partitionsFactory.PARTITIONS_CSS), false, 'partition header CSS must NOT be sticky');
    assert.match(partitionsFactory.PARTITIONS_CSS, /\.ag-prism-part-sec-head\{[^}]*padding:0 6px 0 8px/, 'partition header must align flush as peer section');
    assert.match(partitionsFactory.PARTITIONS_CSS, /\.ag-prism-part-sec-toggle\{[^}]*font-size:12\.5px;font-weight:500/, 'partition toggle must use readable 12.5px / 500 peer hierarchy');
    assert.equal(/\.ag-prism-part-sec-toggle\{[^}]*letter-spacing/.test(partitionsFactory.PARTITIONS_CSS), false, 'partition toggle must drop uppercase-like letter-spacing');
    Object.defineProperty(partRoot, 'offsetTop', { configurable: true, get: () => 0 });
    Object.defineProperty(partRoot, 'offsetHeight', { configurable: true, get: () => partHeight });

    // Trigger ResizeObserver (partHeight=540, canvasOffsetTop=552 -> measurePartitionMarginOffset yields 552)
    assert.equal(roInstances.length, 1);
    assert.equal(roInstances[0].targets.has(partRoot), true);
    roInstances[0].trigger();
    assert.equal(mockVirt.options.scrollMargin, 552, 'scrollMargin must sync to canvas.offsetTop - rootEl.offsetTop');
    assert.ok(measureCalls >= 1 && notifyCalls >= 1, 'virtualizer must recompute measurements and notify');
    assert.equal(clearCacheCalls, 0, 'must NOT clear itemSizeCache (preserves measured 0px hidden rows)');

    // Subsequent React re-render calling setOptions({ scrollMargin: 0 }) or non-zero base must preserve partition offset
    mockVirt.setOptions({ count: 20, scrollMargin: 0, overscan: 10 });
    assert.equal(mockVirt.options.scrollMargin, 552, 'wrapped setOptions must add partition offset over base 0');
    mockVirt.setOptions({ count: 20, scrollMargin: 12, overscan: 10 });
    assert.equal(mockVirt.options.scrollMargin, 564, 'wrapped setOptions must add partition offset over non-zero base');

    // Collapsed sidebar (display: none -> offsetHeight=0 even if canvas has padding-top offsetTop=8) must report 0
    partHeight = 0;
    canvasOffsetTop = 8;
    roInstances[0].trigger();
    assert.equal(mockVirt.options.scrollMargin, 12, 'collapsed partition root must contribute 0 offset');

    // Re-expand to 320px -> updates immediately
    partHeight = 320;
    canvasOffsetTop = 320;
    roInstances[0].trigger();
    assert.equal(mockVirt.options.scrollMargin, 332);

    // Deleting last partition restores original setOptions, resets scrollMargin to base, and disconnects ResizeObserver
    ctrl.deletePartition(created.partition.id);
    assert.equal(mockVirt.setOptions, origSetOptions, 'deleting all partitions must restore original setOptions');
    assert.equal(mockVirt.options.scrollMargin, 12, 'scrollMargin must reset to base margin when no partitions remain');
    assert.equal(roInstances[0].disconnected, true, 'ResizeObserver must disconnect when no partitions remain');

    // Re-create partition and verify destroy() also restores cleanly
    const created2 = ctrl.createPartition('Papers');
    assert.equal(created2.ok, true);
    const partRoot2 = dom.sidebar.querySelector('.ag-prism-partitions-root');
    Object.defineProperty(partRoot2, 'offsetTop', { configurable: true, get: () => 0 });
    Object.defineProperty(partRoot2, 'offsetHeight', { configurable: true, get: () => 240 });
    canvasOffsetTop = 240;
    roInstances[1].trigger();
    assert.equal(mockVirt.options.scrollMargin, 252);

    ctrl.destroy();
    assert.equal(mockVirt.setOptions, origSetOptions, 'destroy() must restore original setOptions');
    assert.equal(mockVirt.options.scrollMargin, 12, 'destroy() must reset scrollMargin to base margin');
    assert.equal(roInstances[1].disconnected, true, 'destroy() must disconnect ResizeObserver');
  } finally {
    globalThis.window = origW;
    globalThis.document = origD;
  }
});

test('partitions-client 0fps background sleep stops polling on hidden/win-blur, resumes on focus/visible, and removes all listeners on destroy', () => {
  const dom = createPartitionsMiniDom();
  let seq = 1;
  const activeIntervals = new Map();
  dom.win.setInterval = (fn, ms) => {
    const id = seq++;
    activeIntervals.set(id, { fn, ms });
    return id;
  };
  dom.win.clearInterval = (id) => {
    activeIntervals.delete(id);
  };
  const trackedDocEvents = new Map();
  const trackedWinEvents = new Map();
  const origDocAdd = dom.doc.addEventListener.bind(dom.doc);
  const origDocRm = dom.doc.removeEventListener.bind(dom.doc);
  dom.doc.addEventListener = (t, fn) => {
    if (!trackedDocEvents.has(t)) trackedDocEvents.set(t, new Set());
    trackedDocEvents.get(t).add(fn);
    origDocAdd(t, fn);
  };
  dom.doc.removeEventListener = (t, fn) => {
    trackedDocEvents.get(t)?.delete(fn);
    origDocRm(t, fn);
  };
  const origWinAdd = dom.win.addEventListener.bind(dom.win);
  const origWinRm = dom.win.removeEventListener.bind(dom.win);
  dom.win.addEventListener = (t, fn) => {
    if (!trackedWinEvents.has(t)) trackedWinEvents.set(t, new Set());
    trackedWinEvents.get(t).add(fn);
    origWinAdd(t, fn);
  };
  dom.win.removeEventListener = (t, fn) => {
    trackedWinEvents.get(t)?.delete(fn);
    origWinRm(t, fn);
  };
  dom.doc.hidden = false;

  const ctrl = partitionsFactory.createProjectPartitionsController({
    win: dom.win,
    doc: dom.doc,
    config: { language: 'en', projectPartitions: 'on' },
  });

  try {
    assert.equal(activeIntervals.size, 1, 'init() must start poll interval when visible & focused');
    assert.equal(trackedDocEvents.get('visibilitychange')?.size, 1);
    assert.equal(trackedWinEvents.get('focus')?.size, 1);
    assert.equal(trackedWinEvents.get('blur')?.size, 1);

    // 1) Tab hidden stops interval immediately (0fps sleep)
    dom.doc.hidden = true;
    dom.doc.dispatchEvent({ type: 'visibilitychange' });
    assert.equal(activeIntervals.size, 0, 'doc.hidden=true must clear poll interval');

    // 2) Tab visible resumes interval
    dom.doc.hidden = false;
    dom.doc.dispatchEvent({ type: 'visibilitychange' });
    assert.equal(activeIntervals.size, 1, 'visibilitychange back to visible must restart poll interval');

    // 3) Window blur attribute stops interval even on tick or blur event
    dom.doc.documentElement.setAttribute('data-ag-cs-win-blur', '1');
    dom.win.dispatchEvent({ type: 'blur' });
    assert.equal(activeIntervals.size, 0, 'win-blur must clear poll interval');

    // Focus while still blurred attribute stays paused
    dom.win.dispatchEvent({ type: 'focus' });
    assert.equal(activeIntervals.size, 0, 'focus while data-ag-cs-win-blur=1 must stay paused');

    // Clearing blur attribute + focus resumes interval
    dom.doc.documentElement.removeAttribute('data-ag-cs-win-blur');
    dom.win.dispatchEvent({ type: 'focus' });
    assert.equal(activeIntervals.size, 1, 'focus after blur cleared must restart poll interval');
  } finally {
    ctrl.destroy();
  }

  assert.equal(activeIntervals.size, 0, 'destroy() must leave 0 active intervals');
  assert.equal(trackedDocEvents.get('visibilitychange')?.size || 0, 0, 'destroy() must remove visibilitychange listener');
  assert.equal(trackedWinEvents.get('focus')?.size || 0, 0, 'destroy() must remove focus listener');
  assert.equal(trackedWinEvents.get('blur')?.size || 0, 0, 'destroy() must remove blur listener');
});

test('native-parity hover actions on conversation rows (Archive + More), project row right-click menu, and keyboard trigger activation', async () => {
  const projects = [{ id: 'proj-alpha', name: 'AlphaApp', projectResources: { resources: [{ type: { case: 'folderUri', value: 'file:///D:/Work/AlphaApp' } }] } }];
  const summaries = {
    'conv-1': {
      trajectoryType: 4, summary: 'Refactor Partitions', lastModifiedTime: { seconds: 1700000100n },
      workspaces: [{ workspaceFolderAbsoluteUri: 'file:///D:/Work/AlphaApp' }],
      annotations: { pinned: false },
    },
  };
  const dom = createPartitionsMiniDom({ projects, summaries });
  const origW = globalThis.window;
  const origD = globalThis.document;
  globalThis.window = dom.win;
  globalThis.document = dom.doc;
  try {
    const ctrl = partitionsFactory.mountProjectPartitions({ root: dom.win, doc: dom.doc, config: { projectPartitions: 'on', language: 'en' } });
    const partId = ctrl.createPartition('Core').partition.id;
    ctrl.assignProjectToPartition('proj-alpha', partId);
    ctrl.toggleProjectExpanded('proj-alpha', true);
    ctrl.renderPartitions();

    // CSS hover/meta-swap/editing-hide invariants
    const css = partitionsFactory.PARTITIONS_CSS;
    assert.match(css, /\.ag-pp-cw:is\(:hover,:focus-within,\[data-menu-open="1"\]\):not\(\[data-editing="1"\]\) \.ag-prism-part-conv-actions\{opacity:1;pointer-events:auto;\}/);
    assert.match(css, /\.ag-pp-cw:is\(:hover,:focus-within,\[data-menu-open="1"\]\):not\(\[data-editing="1"\]\) \.ag-prism-part-conv-meta\{display:none;\}/);
    assert.match(css, /\.ag-pp-cw\[data-editing="1"\] \.ag-prism-part-conv-actions\{display:none;\}/);

    // 1) Conversation hover More button opens context menu anchored to button (read-before-write)
    const convWrap = dom.sidebar.querySelector('.ag-pp-cw[data-cascade-id="conv-1"]');
    const convHoverBtns = convWrap.querySelectorAll('.ag-prism-part-conv-actions button');
    assert.equal(convHoverBtns.length, 2);
    assert.equal(convHoverBtns[0].getAttribute('aria-label'), partitionsFactory.I18N.en.archiveConv);
    assert.equal(convHoverBtns[1].getAttribute('aria-label'), partitionsFactory.I18N.en.moreOptions);

    dom.orderLog.length = 0;
    convHoverBtns[1].click();
    assert.deepEqual(dom.orderLog.slice(0, 2), ['read-anchor-rect', 'append-popup'], 'More button menu must read anchor rect before appending popup');
    assert.equal(convWrap.getAttribute('data-menu-open'), '1');
    const convMenu = dom.doc.body.querySelector('.ag-pp-cm');
    assert.ok(convMenu, 'More button must open conversation context menu');
    assert.equal(convMenu.style.left, '16px');
    assert.equal(convMenu.style.top, '75px');

    // 2) Conversation hover Archive button invokes archiveConversation + Undo toast
    convHoverBtns[0].click();
    await new Promise((r) => setTimeout(r, 25));
    assert.deepEqual(dom.clientCalls[0], ['updateConversationAnnotations', 'conv-1', { archived: true }, true]);
    const toast = dom.doc.body.querySelector('.ag-prism-part-toast');
    assert.ok(toast && toast.querySelector('.ag-prism-part-toast-act')?.textContent === 'Undo', 'Archive hover button must trigger Undo toast');
    toast.querySelector('.ag-prism-part-toast-act').click();
    await new Promise((r) => setTimeout(r, 25));
    assert.deepEqual(dom.clientCalls[1], ['updateConversationAnnotations', 'conv-1', { archived: false }, true]);

    // 3) Project row right-click contextmenu opens project options menu at pointer coordinates & keyboard fallback
    const projRow = dom.sidebar.querySelector('.ag-prism-part-proj-row');
    assert.ok(projRow);
    projRow.dispatchEvent({ type: 'contextmenu', bubbles: true, clientX: 145, clientY: 230 });
    const projMenu = dom.doc.body.querySelector('.ag-prism-part-project-menu');
    assert.ok(projMenu, 'project row right-click must open project options menu');
    assert.equal(projMenu.style.left, '145px');
    assert.equal(projMenu.style.top, '235px');
    const projMenuLabels = projMenu.querySelectorAll('[role="menuitem"]').map((b) => b.querySelector('.ag-prism-part-popup-label')?.textContent || b.textContent);
    assert.ok(projMenuLabels.includes('Copy Project Name') && projMenuLabels.includes('Partition') && projMenuLabels.includes('Delete Project'));

    projRow.dispatchEvent({ type: 'contextmenu', bubbles: true, clientX: 0, clientY: 0 });
    const kbProjMenu = dom.doc.body.querySelector('.ag-prism-part-project-menu');
    assert.ok(kbProjMenu, 'keyboard contextmenu (0,0) must fall back to project row rect');
    assert.equal(kbProjMenu.style.left, '16px');
    assert.equal(kbProjMenu.style.top, '75px');

    // 4) Keyboard activation (Enter / Space) on native project menu trigger records trigger without pointerdown
    const nativeMenuBtn = dom.sidebar.querySelector('[data-sidebar-section-drop-id="proj-alpha"] button[aria-haspopup="menu"]');
    assert.ok(nativeMenuBtn);
    for (const key of ['Enter', ' ']) {
      dom.doc.dispatchEvent({ type: 'keydown', key, target: nativeMenuBtn });
      const nativeMenu = dom.doc.createElement('div');
      nativeMenu.setAttribute('role', 'menu');
      const copyItem = dom.doc.createElement('button');
      copyItem.setAttribute('role', 'menuitem');
      copyItem.textContent = 'Copy Project Name';
      nativeMenu.appendChild(copyItem);
      const delItem = dom.doc.createElement('button');
      delItem.setAttribute('role', 'menuitem');
      delItem.textContent = 'Delete Project';
      nativeMenu.appendChild(delItem);
      dom.doc.body.appendChild(nativeMenu);
      const injected = ctrl.tryInjectIntoNativeMenu(nativeMenu);
      assert.equal(injected, true, `keydown(${JSON.stringify(key)}) must record native trigger for menu injection`);
      assert.ok(nativeMenu.querySelector('.ag-prism-part-menu-item'), `injected partition menu item must exist after keydown(${JSON.stringify(key)})`);
      nativeMenu.remove();
    }

    // 9-locale coverage for moreOptions
    for (const loc of CANONICAL_9_LOCALES) {
      const val = partitionsFactory.I18N[loc]?.moreOptions;
      assert.ok(typeof val === 'string' && val.trim().length > 0, `missing I18N[${loc}].moreOptions`);
      if (NON_CJK_LOCALES.includes(loc)) assert.equal(CJK_RE.test(val), false, `CJK leaked in I18N[${loc}].moreOptions: ${val}`);
    }

    ctrl.destroy();
  } finally {
    globalThis.window = origW;
    globalThis.document = origD;
  }
});

test('Ch17 projectPartitions: folderless projects (e.g. default-cli-project) match conversations via trajectoryMetadata.projectId / workspaceId', () => {
  const dom = createPartitionsMiniDom({
    projects: [
      { id: 'default-cli-project', name: 'CLI Project', projectResources: { resources: [] } },
      { id: 'proj-meta-ws', name: 'Workspace Meta Project', projectResources: { resources: [] } },
    ],
    summaries: {
      'conv-cli-1': {
        summary: 'Global CLI Chat',
        workspaces: [],
        lastModifiedTime: 1700000100,
        trajectoryMetadata: { projectId: 'default-cli-project' },
      },
      'conv-cli-2': {
        annotations: { title: 'Settings Audit' },
        workspaces: [],
        lastModifiedTime: 1700000200,
        trajectoryMetadata: { projectId: 'default-cli-project' },
      },
      'conv-meta-ws': {
        summary: 'Meta Workspace Chat',
        workspaces: [],
        lastModifiedTime: 1700000300,
        trajectoryMetadata: { workspaceId: 'proj-meta-ws' },
      },
      'conv-archived': {
        summary: 'Archived CLI Chat',
        archived: true,
        workspaces: [],
        lastModifiedTime: 1700000400,
        trajectoryMetadata: { projectId: 'default-cli-project' },
      },
    },
  });

  const origW = globalThis.window;
  const origD = globalThis.document;
  globalThis.window = dom.win;
  globalThis.document = dom.doc;
  try {
    const ctrl = partitionsFactory.createProjectPartitionsController({
      win: dom.win,
      doc: dom.doc,
      config: { projectPartitions: 'on', language: 'en' },
    });
    ctrl.applyPersistedState({
      version: 1,
      partitions: [{ id: 'part-personal', name: 'Personal', collapsed: false }],
      projectToPartition: {
        'default-cli-project': 'part-personal',
        'proj-meta-ws': 'part-personal',
      },
      expandedProjects: {
        'default-cli-project': true,
        'proj-meta-ws': true,
      },
    }, true);
    ctrl.renderPartitions();

    const cliNode = dom.sidebar.querySelector('.ag-prism-part-project[data-project-id="default-cli-project"]');
    assert.ok(cliNode, 'default-cli-project must render inside partition');
    const cliTitles = cliNode.querySelectorAll('.ag-prism-part-conv-title').map((n) => n.textContent);
    assert.deepEqual(cliTitles, ['Settings Audit', 'Global CLI Chat']);
    assert.equal(cliNode.querySelector('.ag-prism-part-empty'), null, 'must not show empty placeholder when matched via trajectoryMetadata.projectId');

    const wsNode = dom.sidebar.querySelector('.ag-prism-part-project[data-project-id="proj-meta-ws"]');
    assert.ok(wsNode, 'proj-meta-ws must render inside partition');
    const wsTitles = wsNode.querySelectorAll('.ag-prism-part-conv-title').map((n) => n.textContent);
    assert.deepEqual(wsTitles, ['Meta Workspace Chat']);

    ctrl.destroy();
  } finally {
    globalThis.window = origW;
    globalThis.document = origD;
  }
});

test('v2.40.0 hover-reveal migration removes stale orphan add-partition button and passes through native onPinClick', () => {
  const dom = createPartitionsMiniDom({
    projects: [{ id: 'p-1', name: 'Repo One', uri: 'file:///repo-one' }],
  });
  const origW = globalThis.window;
  const origD = globalThis.document;
  globalThis.window = dom.win;
  globalThis.document = dom.doc;
  let ctrl = null;
  try {
    // 1) Simulate pre-hydration outer span holding native add-project button, then renderPartitions inserts btn #1
    const outerBar = dom.doc.createElement('span');
    const nativeAddBtn = dom.doc.createElement('button');
    nativeAddBtn.setAttribute('data-testid', 'sidebar-add-project-button');
    outerBar.appendChild(nativeAddBtn);
    dom.projectsHeader.appendChild(outerBar);

    let pinCalls = 0;
    const moreBtn = dom.nativeProjectRows[0].querySelector('button[aria-haspopup="menu"]');
    moreBtn.__reactFiber$test.return.memoizedProps.onPinClick = () => { pinCalls += 1; };
    moreBtn.__reactFiber$test.return.memoizedProps.isPinned = false;

    ctrl = partitionsFactory.createProjectPartitionsController({
      win: dom.win,
      doc: dom.doc,
      config: { projectPartitions: 'on', language: 'zh-CN' },
    });
    ctrl.renderPartitions();
    assert.equal(dom.sidebar.querySelectorAll('.ag-prism-part-add-btn').length, 1);
    assert.equal(dom.sidebar.querySelector('.ag-prism-part-add-btn').parentElement, outerBar);

    // 2) Simulate Antigravity 2.40.0 sidebarRedesign hydration: React moves nativeAddBtn into inner section-hover-reveal,
    // leaving prism's previous .ag-prism-part-add-btn orphaned inside outerBar
    const hoverReveal = dom.doc.createElement('span');
    hoverReveal.setAttribute('data-testid', 'section-hover-reveal');
    outerBar.appendChild(hoverReveal);
    outerBar.removeChild(nativeAddBtn);
    hoverReveal.appendChild(nativeAddBtn);

    ctrl.renderPartitions();
    const btns = dom.sidebar.querySelectorAll('.ag-prism-part-add-btn');
    assert.equal(btns.length, 1, 'Orphaned pre-hydration add-partition button must be removed');
    assert.equal(btns[0].parentElement, hoverReveal, 'Sole add-partition button must live inside section-hover-reveal');
    assert.equal(btns[0].nextElementSibling, nativeAddBtn, 'Add-partition button must sit immediately before native add-project button');

    // 3) Verify native onPinClick callback passthrough in host bridge
    const cbs = partitionsHost.extractProjectCallbacksFromRow(dom.nativeProjectRows[0]);
    assert.equal(typeof cbs?.onPinClick, 'function');
    assert.equal(cbs.isPinned, false);
    cbs.onPinClick();
    assert.equal(pinCalls, 1);

    ctrl.destroy();
    assert.equal(dom.sidebar.querySelectorAll('.ag-prism-part-add-btn').length, 0);
  } finally {
    ctrl?.destroy?.();
    globalThis.window = origW;
    globalThis.document = origD;
  }
});

test('readConversationsByProject prefers direct projectId over shared workspace URI to prevent cross-project leakage', () => {
  const projects = [
    {
      id: 'proj-spec',
      name: 'Product Specs',
      projectResources: { resources: [{ type: { case: 'folderUri', value: 'file:///work/shared-specs' } }] },
    },
    {
      id: 'proj-copy',
      name: 'Global Copy',
      projectResources: {
        resources: [
          { type: { case: 'folderUri', value: 'file:///work/copywriting' } },
          { type: { case: 'folderUri', value: 'file:///work/shared-specs' } },
        ],
      },
    },
  ];
  const summaries = {
    'conv-spec-1': {
      trajectoryType: 4,
      summary: 'Spec Chat',
      lastModifiedTime: { seconds: 1700000300n },
      trajectoryMetadata: { projectId: 'proj-spec' },
      workspaces: [{ workspaceFolderAbsoluteUri: 'file:///work/shared-specs' }],
    },
    'conv-copy-1': {
      trajectoryType: 4,
      summary: 'Copy Chat',
      lastModifiedTime: { seconds: 1700000200n },
      trajectoryMetadata: { projectId: 'proj-copy' },
      workspaces: [
        { workspaceFolderAbsoluteUri: 'file:///work/copywriting' },
        { workspaceFolderAbsoluteUri: 'file:///work/shared-specs' },
      ],
    },
    'conv-legacy-uri-only': {
      trajectoryType: 4,
      summary: 'Legacy Copy Chat',
      lastModifiedTime: { seconds: 1700000100n },
      workspaces: [{ workspaceFolderAbsoluteUri: 'file:///work/copywriting' }],
    },
    'conv-stale-pid-fallback': {
      trajectoryType: 4,
      summary: 'Stale PID Fallback Chat',
      lastModifiedTime: { seconds: 1700000050n },
      trajectoryMetadata: { projectId: 'deleted-project-id' },
      workspaces: [{ workspaceFolderAbsoluteUri: 'file:///work/copywriting' }],
    },
  };

  const dom = createPartitionsMiniDom({ projects, summaries });
  const origW = globalThis.window;
  const origD = globalThis.document;
  globalThis.window = dom.win;
  globalThis.document = dom.doc;
  let ctrl = null;
  try {
    ctrl = partitionsFactory.mountProjectPartitions({
      root: dom.win,
      doc: dom.doc,
      config: { projectPartitions: 'on', language: 'en' },
    });
    const partId = ctrl.createPartition('Work').partition.id;
    ctrl.assignProjectToPartition('proj-spec', partId);
    ctrl.assignProjectToPartition('proj-copy', partId);
    ctrl.toggleProjectExpanded('proj-spec', true);
    ctrl.toggleProjectExpanded('proj-copy', true);
    ctrl.renderPartitions();

    const specNode = dom.sidebar.querySelector('.ag-prism-part-project[data-project-id="proj-spec"]');
    const copyNode = dom.sidebar.querySelector('.ag-prism-part-project[data-project-id="proj-copy"]');
    const specTitles = specNode.querySelectorAll('.ag-prism-part-conv-title').map((n) => n.textContent);
    const copyTitles = copyNode.querySelectorAll('.ag-prism-part-conv-title').map((n) => n.textContent);

    assert.deepEqual(specTitles, ['Spec Chat'], 'proj-spec must not inherit conversations owned by proj-copy');
    assert.deepEqual(
      copyTitles,
      ['Copy Chat', 'Legacy Copy Chat', 'Stale PID Fallback Chat'],
      'proj-copy must keep its direct-id chat plus URI-fallback legacy/stale-pid chats without leaking proj-spec chats'
    );
  } finally {
    ctrl?.destroy?.();
    globalThis.window = origW;
    globalThis.document = origD;
  }
});

test('readProjects excludes internal sidecar and outside-of-project entries, and renderSig tracks collapsed partition counts', () => {
  const projects = [
    { id: 'proj-real', name: 'RealApp', isWorkspaceOnly: false, projectResources: { resources: [] } },
    { id: 'sidecar-1', name: 'obsidian-prism/daemon', sidecar: { sidecarId: 'obsidian-prism/daemon' }, projectResources: { resources: [] } },
    { id: 'outside-of-project', name: 'Outside of Project' },
  ];
  const dom = createPartitionsMiniDom({ projects, summaries: {} });
  const origW = globalThis.window;
  const origD = globalThis.document;
  globalThis.window = dom.win;
  globalThis.document = dom.doc;
  let ctrl = null;
  try {
    ctrl = partitionsFactory.mountProjectPartitions({
      root: dom.win,
      doc: dom.doc,
      config: { projectPartitions: 'on', language: 'zh-CN' },
    });
    const partA = ctrl.createPartition('A').partition.id;
    ctrl.assignProjectToPartition('proj-real', partA);
    ctrl.renderPartitions();
    const secBadge = dom.sidebar.querySelector('.ag-prism-part-sec-count');
    assert.equal(secBadge?.textContent, '1');

    dom.projectsHeader.setAttribute('data-title', 'Projects');
    const h2 = dom.doc.createElement('h2');
    const btn = dom.doc.createElement('button');
    const sp = dom.doc.createElement('span');
    sp.className = 'truncate';
    sp.textContent = 'Projects';
    btn.appendChild(sp);
    h2.appendChild(btn);
    dom.projectsHeader.appendChild(h2);
    ctrl.renderPartitions();
    assert.equal(dom.projectsHeader.querySelector('.ag-pp-nat-count')?.textContent, '0', 'unassigned badge must exclude sidecar and outside-of-project entries');

    const pMap1 = new Map([[partA, [{ id: 'proj-real', name: 'RealApp' }]]]);
    const pMap2 = new Map([[partA, []]]);
    const baseArgs = { enabled: true, lang: 'zh-CN', nowLabel: 'now', state: { partitions: [{ id: partA, name: 'A', collapsed: true }], expandedProjects: {} }, activeCid: '', projects: [{ id: 'proj-real' }], convsByProject: new Map(), showAllConvsFor: new Set(), maxVisibleConvs: 8, formatRelativeTime: () => '' };
    assert.notEqual(
      partitionsHost.buildPartitionsRenderSig({ ...baseArgs, projectsByPart: pMap1 }),
      partitionsHost.buildPartitionsRenderSig({ ...baseArgs, projectsByPart: pMap2 })
    );
  } finally {
    ctrl?.destroy?.();
    globalThis.window = origW;
    globalThis.document = origD;
  }
});

test('PR #519: single outer partition guide line sits before collapsed padding:0 override with clean inner indentation', () => {
  const uiSrc = fs.readFileSync(path.join(ROOT, 'vendor', 'project-partitions', 'partitions-ui.js'), 'utf8');
  const cssMatch = uiSrc.match(/const PARTITIONS_CSS = '([^']*)';/);
  assert.ok(cssMatch, 'PARTITIONS_CSS must exist in partitions-ui.js');
  const css = cssMatch[1];

  const outerRule = '.ag-prism-part-section>.ag-prism-part-grid>.ag-prism-part-grid-inner{margin-left:15px;padding-left:4px;border-left:1px solid color-mix(in srgb,var(--foreground,#94a3b8) 11%,transparent);}';
  const collapsedRule = '.ag-prism-part-grid[data-collapsed="1"]>.ag-prism-part-grid-inner{padding:0;}';
  const outerIdx = css.indexOf(outerRule);
  const collapsedIdx = css.indexOf(collapsedRule);
  assert.ok(outerIdx > -1, 'outer partition guide line rule must be present');
  assert.ok(collapsedIdx > outerIdx, 'collapsed padding:0 rule must follow outer guide rule so folded sections leave zero residual height');
  assert.ok(css.includes('.ag-prism-part-proj-btn{width:100%;min-height:28px;height:28px;padding:4px 50px 4px 5px;'));

  const convListRule = (css.match(/\.ag-prism-part-conv-list\{[^}]*\}/) || [])[0] || '';
  assert.equal(convListRule, '.ag-prism-part-conv-list{margin-left:7px;padding:1px 0 2px;gap:1px;}');
  assert.equal(convListRule.includes('border-left'), false, 'inner conversation list must not render a second vertical guide line');
  assert.ok(css.includes('.ag-prism-part-conv-row{position:relative;width:100%;min-height:29px;padding:5px 8px 5px 11px;'));
  assert.ok(css.includes('.ag-pp-ce{flex:1 1 auto;min-width:0;min-height:29px;padding:3px 8px 3px 11px;}'));
  assert.ok(css.includes('.ag-prism-part-empty-conv{padding-left:11px;}'));
  assert.ok(css.includes('.ag-prism-part-more-convs{padding:3px 8px 3px 11px;'));
  assert.equal(/:has\(/.test(css), false, 'PARTITIONS_CSS must contain zero :has()');
  assert.equal(/[^\x00-\x7F]/.test(css), false, 'PARTITIONS_CSS must remain pure ASCII');
});

test('[TH-001][TH-003] project-partitions extracts cloud/remote_control/ssh metadata, renders dual-state open/closed SVGs, and overrides stale notFullyIdle via agentMgr', () => {
  const cloudProj = {
    id: 'proj-cloud',
    name: 'CloudRepo',
    backendType: 2,
    locationId: 'loc-cloud-1',
    projectResources: { resources: [{ type: { case: 'remoteResource', value: { type: 'github/repo', uri: 'https://github.com/org/repo' } } }] },
  };
  const rcProj = { id: 'proj-rc', name: 'RemoteBox', backendType: 4, locationId: 'loc-rc-1' };
  const sshProj = { id: 'proj-ssh', name: 'SshBox', projectResources: { resources: [{ type: { case: 'folderUri', value: 'vscode-remote://ssh-remote+devbox/home/dev/app' } }] } };
  const localProj = { id: 'proj-loc', name: 'LocalApp', projectResources: { resources: [{ type: { case: 'folderUri', value: 'file:///D:/Work/LocalApp' } }] } };
  const pms = {
    cloudProjectIds: new Set(['proj-cloud']),
    remoteControlProjectIds: new Set(['proj-rc']),
    enterpriseProjectIds: new Set(),
  };

  assert.deepEqual(partitionsHost.resolveProjectRemoteMeta(cloudProj, pms), {
    projectIcon: 'cloud', locationId: 'loc-cloud-1', remoteKind: 'cloud', remoteProvider: 'github',
  });
  assert.deepEqual(partitionsHost.resolveProjectRemoteMeta(rcProj, pms), {
    projectIcon: 'remote_control', locationId: 'loc-rc-1', remoteKind: 'remote_control', remoteProvider: '',
  });
  assert.deepEqual(partitionsHost.resolveProjectRemoteMeta(sshProj, pms), {
    projectIcon: 'folder', locationId: '', remoteKind: 'ssh', remoteProvider: '',
  });
  assert.deepEqual(partitionsHost.resolveProjectRemoteMeta(localProj, pms), {
    projectIcon: 'folder', locationId: '', remoteKind: '', remoteProvider: '',
  });

  // [TH-003] agentMgr.peek(cid).getState().status === 1 overrides stale notFullyIdle: true
  const agentMgr = {
    peek: (cid) => ({
      getState: () => (cid === 'conv-cloud-done' ? { status: 1, fullyIdle: true } : { status: 2, fullyIdle: false }),
    }),
  };
  assert.equal(partitionsHost.isLiveAgentIdle(agentMgr, 'conv-cloud-done'), true);
  assert.equal(partitionsHost.isLiveAgentIdle(agentMgr, 'conv-cloud-run'), false);
  const summaries = {
    'conv-cloud-done': { trajectoryType: 4, summary: 'Finished Cloud', cloud: true, notFullyIdle: true, status: 1, trajectoryMetadata: { projectId: 'proj-cloud' }, lastModifiedTime: { seconds: 1700000100n } },
    'conv-cloud-run': { trajectoryType: 4, summary: 'Active Cloud', cloud: true, notFullyIdle: true, status: 2, trajectoryMetadata: { projectId: 'proj-cloud' }, lastModifiedTime: { seconds: 1700000200n } },
  };
  const dom = createPartitionsMiniDom({ projects: [cloudProj, rcProj, sshProj, localProj], summaries });
  // Attach cloudProjectIds / remoteControlProjectIds and agentMgr onto the mock Fiber
  const rootFiber = dom.doc.getElementById('root').__reactContainer$test.current;
  rootFiber.child.memoizedProps.value.core.projectManagementService.cloudProjectIds = pms.cloudProjectIds;
  rootFiber.child.memoizedProps.value.core.projectManagementService.remoteControlProjectIds = pms.remoteControlProjectIds;
  rootFiber.child.child = { memoizedProps: { value: agentMgr } };

  const origW = globalThis.window, origD = globalThis.document;
  globalThis.window = dom.win;
  globalThis.document = dom.doc;
  let ctrl = null;
  try {
    ctrl = partitionsFactory.mountProjectPartitions({ root: dom.win, doc: dom.doc, config: { projectPartitions: 'on', language: 'en' } });
    const partId = ctrl.createPartition('Remote').partition.id;
    for (const pid of ['proj-cloud', 'proj-rc', 'proj-ssh', 'proj-loc']) ctrl.assignProjectToPartition(pid, partId);
    ctrl.renderPartitions();

    const getProjPaths = (pid) => {
      const box = dom.sidebar.querySelector(`.ag-prism-part-project[data-project-id="${pid}"]`);
      const btn = box?.querySelector('.ag-prism-part-proj-btn');
      const iconWrap = box?.querySelector('.ag-prism-part-proj-icon');
      const paths = [...(iconWrap?.querySelectorAll('path') || [])].map((p) => p.getAttribute('d')).join('|');
      return { box, btn, iconWrap, paths };
    };

    const cloudClosed = getProjPaths('proj-cloud');
    assert.equal(cloudClosed.btn.getAttribute('data-project-icon'), 'cloud');
    assert.equal(cloudClosed.btn.getAttribute('data-ag-remote-kind'), 'cloud');
    assert.equal(cloudClosed.btn.getAttribute('data-ag-remote-provider'), 'github');
    assert.equal(cloudClosed.btn.getAttribute('data-location-id'), 'loc-cloud-1');
    assert.equal(cloudClosed.iconWrap.getAttribute('data-ag-icon-state'), 'closed');

    const rcClosed = getProjPaths('proj-rc');
    assert.equal(rcClosed.btn.getAttribute('data-ag-remote-kind'), 'remote_control');
    const sshClosed = getProjPaths('proj-ssh');
    assert.equal(sshClosed.btn.getAttribute('data-ag-remote-kind'), 'ssh');

    // Expand all three remote projects -> unmistakable open SVG paths distinct from closed silhouettes!
    for (const pid of ['proj-cloud', 'proj-rc', 'proj-ssh']) ctrl.toggleProjectExpanded(pid, true);
    ctrl.renderPartitions();

    const cloudOpen = getProjPaths('proj-cloud');
    const rcOpen = getProjPaths('proj-rc');
    const sshOpen = getProjPaths('proj-ssh');
    assert.equal(cloudOpen.iconWrap.getAttribute('data-ag-icon-state'), 'open');
    assert.notEqual(cloudOpen.paths, cloudClosed.paths, 'Cloud expanded icon MUST differ from collapsed silhouette');
    assert.notEqual(rcOpen.paths, rcClosed.paths, 'Remote-control expanded icon MUST differ from collapsed silhouette');
    assert.notEqual(sshOpen.paths, sshClosed.paths, 'SSH expanded icon MUST differ from collapsed silhouette');

    // Verify [TH-003] conv-cloud-done has NO running spinner while conv-cloud-run stays running
    const doneRow = dom.sidebar.querySelector('.ag-prism-part-conv-row[data-cascade-id="conv-cloud-done"]');
    const runRow = dom.sidebar.querySelector('.ag-prism-part-conv-row[data-cascade-id="conv-cloud-run"]');
    assert.ok(doneRow && runRow, 'Both cloud conversations must render under CloudRepo');
    assert.equal(doneRow.getAttribute('data-ag-cs-row-running'), null, 'Stale notFullyIdle cloud chat must clear spinner when agentMgr reports IDLE');
    assert.equal(doneRow.querySelector('.ag-prism-part-spinner'), null, 'Stale notFullyIdle cloud chat must render 0 spinner dots');
    assert.equal(runRow.getAttribute('data-ag-cs-row-running'), '1', 'Actually running cloud chat must retain running state');
    assert.ok(runRow.querySelector('.ag-prism-part-spinner'), 'Actually running cloud chat must render spinner dots');
  } finally {
    ctrl?.destroy?.();
    globalThis.window = origW;
    globalThis.document = origD;
  }
});

test('Battle A PR #539: scrollMargin handles below-pinned/virtual/external-pill offsets, guarded trailing sync & off-screen expand inheritance', async () => {
  const dom = createPartitionsMiniDom({ projects: [{ id: 'proj-off', name: 'OffscreenProj', path: '/off' }], summaries: {} });
  const { doc, win, sidebar } = dom;
  const rootEl = doc.createElement('div');
  rootEl.className = 'ag-prism-partitions-root';
  rootEl.offsetHeight = 120;
  rootEl.offsetTop = 20;

  // 1) below-pinned trailing mount (!canvas) -> 0
  sidebar.appendChild(rootEl);
  assert.equal(partitionsHost.measurePartitionMarginOffset(sidebar, rootEl), 0, 'below-pinned trailing mount with no canvas returns 0');

  // 2) virtual-after-projects mount -> Math.round(boxH)
  rootEl.setAttribute('data-ag-part-anchor', 'virtual-after-projects');
  assert.equal(partitionsHost.measurePartitionMarginOffset(sidebar, rootEl), 120, 'virtual-after-projects returns rounded boxH');

  // 3) before-canvas skips external theme-pack owned pill sibling and returns canvas.offsetTop - rootEl.offsetTop
  rootEl.removeAttribute('data-ag-part-anchor');
  const extPill = doc.createElement('div');
  extPill.setAttribute('data-ag-prism-theme-pack-owned', '1');
  extPill.offsetTop = 140;
  const canvas = doc.createElement('div');
  canvas.offsetTop = 176;
  sidebar.appendChild(extPill);
  sidebar.appendChild(canvas);
  assert.equal(partitionsHost.measurePartitionMarginOffset(sidebar, rootEl), 156, 'must skip external theme-pack pill sibling to measure true canvas offset');

  // 4) isTransitionGuarded() schedules trailing pendingMarginTm resync once guard clears
  let guarded = true, marginSets = 0;
  const virt = {
    options: { scrollMargin: 10 },
    setOptions(next) { this.options = next; marginSets += 1; },
    getMeasurements() {},
    maybeNotify() {},
  };
  sidebar.__reactFiber$t = {
    return: {
      memoizedProps: { items: [], scrollMargin: 10 },
      memoizedState: { memoizedState: { current: virt }, next: null },
    },
  };
  const origW = globalThis.window, origD = globalThis.document;
  globalThis.window = win;
  globalThis.document = doc;
  win.__agPrismDomBus = { isTransitionGuarded: () => guarded };
  const store = {
    getState: () => ({ sidebar: { collapsedProjects: new Set(['other-proj']), expandedProjects: { 'proj-off': true } }, trajectorySummaries: { summaries: {} } }),
    subscribe: () => () => {},
  };
  const services = { core: { projectManagementService: { projectsStateProvider: { getState: () => [{ id: 'proj-off', name: 'OffscreenProj', path: '/off' }] } } } };
  const bridge = partitionsHost.createHostBridge({ win, doc, hostStore: store, hostServices: services });
  let ctrl = null;
  try {
    assert.equal(bridge.syncScrollMargin(sidebar, rootEl), 0, 'guarded call defers immediately');
    assert.equal(marginSets, 0);
    guarded = false;
    await new Promise((r) => setTimeout(r, 170));
    assert.ok(marginSets >= 1, 'trailing pendingMarginTm must resync scrollMargin after transition guard clears');
    assert.equal(virt.options.scrollMargin, 166, 'base(10) + measured offset(156) applied after guard ends');

    // 5) Off-screen virtualized project (no DOM project-header) inherits expanded state from Redux via isNativeProjectExpanded
    const sbRow = sidebar.querySelector('[data-sidebar-section-drop-id="proj-off"]');
    if (sbRow) sbRow.remove();
    assert.equal(bridge.isNativeProjectExpanded('proj-off'), true, 'collapsedProjects Set without proj-off means expanded');
    ctrl = partitionsFactory.mountProjectPartitions({ root: win, doc, hostStore: store, hostServices: services, config: { projectPartitions: 'on', language: 'en' } });
    const partId = ctrl.createPartition('Work').partition.id;
    ctrl.assignProjectToPartition('proj-off', partId);
    ctrl.renderPartitions();
    const projBox = sidebar.querySelector('.ag-prism-part-project[data-project-id="proj-off"] .ag-prism-part-proj-icon');
    assert.equal(projBox?.getAttribute('data-ag-icon-state'), 'open', 'assignProjectToPartition must inherit off-screen expanded state');
  } finally {
    ctrl?.destroy?.();
    bridge.dispose();
    delete win.__agPrismDomBus;
    globalThis.window = origW;
    globalThis.document = origD;
  }
});

test('Ch17 project menu Show in File Explorer routes local projects through __agPrismOmni.revealInFolder and falls back to native onRevealClick only for remote/no-omni', () => {
  const localProj = {
    id: 'proj-local-rev',
    name: 'LocalRepo',
    projectResources: { resources: [{ type: { case: 'folderUri', value: 'file:///D:/Work/LocalRepo' } }] },
  };
  const cloudProj = {
    id: 'proj-cloud-rev',
    name: 'CloudRepo',
    backendType: 2,
    projectResources: { resources: [{ type: { case: 'remoteResource', value: { type: 'github/repo', uri: 'https://github.com/org/repo' } } }] },
  };
  const dom = createPartitionsMiniDom({ projects: [localProj, cloudProj] });
  const nativeReveals = [];
  const omniReveals = [];

  for (const [idx, pid] of [[0, 'proj-local-rev'], [1, 'proj-cloud-rev']]) {
    const row = dom.nativeProjectRows[idx];
    const moreBtn = row.querySelector('button[aria-haspopup="menu"]');
    moreBtn.__reactFiber$test.return.memoizedProps.onRevealClick = () => { nativeReveals.push(pid); };
  }

  dom.win.__agPrismOmni = { revealInFolder: (p, uri) => { omniReveals.push([p, uri]); return true; } };
  const ctrl = partitionsFactory.mountProjectPartitions({
    root: dom.win, doc: dom.doc, hostStore: dom.hostStore, hostServices: dom.hostServices,
    config: { projectPartitions: 'on', language: 'en' },
  });
  try {
    const partId = ctrl.createPartition('Workspace').partition.id;
    ctrl.assignProjectToPartition('proj-local-rev', partId);
    ctrl.assignProjectToPartition('proj-cloud-rev', partId);
    ctrl.renderPartitions();

    // 1) Local project clicks Reveal -> goes through omni.revealInFolder, 0 native onRevealClick calls
    const localMore = dom.sidebar.querySelector('.ag-prism-part-project[data-project-id="proj-local-rev"] .ag-prism-part-proj-actions button');
    localMore.click();
    const localItems = Array.from(dom.doc.body.querySelectorAll('.ag-prism-part-project-menu .ag-prism-part-popup-item'));
    const localRevealBtn = localItems.find((b) => b.textContent.includes(partitionsFactory.I18N.en.revealInExplorer));
    assert.ok(localRevealBtn, 'local project menu must include Show in File Explorer');
    localRevealBtn.click();
    assert.deepEqual(omniReveals, [['file:///D:/Work/LocalRepo', 'file:///D:/Work/LocalRepo']]);
    assert.deepEqual(nativeReveals, [], 'local project reveal must bypass host onRevealClick bomb');

    // 2) Cloud/remote project falls back to native callback (no local directory URI)
    const cloudMore = dom.sidebar.querySelector('.ag-prism-part-project[data-project-id="proj-cloud-rev"] .ag-prism-part-proj-actions button');
    cloudMore.click();
    const cloudItems = Array.from(dom.doc.body.querySelectorAll('.ag-prism-part-project-menu .ag-prism-part-popup-item'));
    const cloudRevealBtn = cloudItems.find((b) => b.textContent.includes(partitionsFactory.I18N.en.revealInExplorer));
    assert.ok(cloudRevealBtn);
    cloudRevealBtn.click();
    assert.deepEqual(nativeReveals, ['proj-cloud-rev']);
    assert.equal(omniReveals.length, 1);

    // 3) Without __agPrismOmni, local project safely falls back to native onRevealClick
    delete dom.win.__agPrismOmni;
    localMore.click();
    const fallbackItems = Array.from(dom.doc.body.querySelectorAll('.ag-prism-part-project-menu .ag-prism-part-popup-item'));
    fallbackItems.find((b) => b.textContent.includes(partitionsFactory.I18N.en.revealInExplorer)).click();
    assert.deepEqual(nativeReveals, ['proj-cloud-rev', 'proj-local-rev']);
  } finally {
    ctrl.destroy();
    delete dom.win.__agPrismOmni;
  }
});

test('readProjects preserves user automation sidecar projects while excluding hidden internal plugin sidecars', () => {
  const projects = [
    { id: 'proj-normal', name: 'NormalApp', projectResources: { resources: [] } },
    {
      id: 'auto-folder',
      name: 'daily-students-git-sync',
      sidecar: { $typeName: 'exa.project_pb.SidecarProjectConfig', sidecarId: 'daily-students-git-sync' },
      projectResources: { resources: [{ type: { case: 'folderUri', value: 'file:///workspace/students' } }] },
    },
    {
      id: 'auto-git',
      name: 'weekly-frontend-libs-check',
      sidecar: { $typeName: 'exa.project_pb.SidecarProjectConfig', sidecarId: 'weekly-frontend-libs-check' },
      projectResources: { resources: [{ type: { case: 'gitFolder', value: { folderUri: 'file:///workspace/hub' } } }] },
    },
    {
      id: 'auto-folderless',
      name: 'daily-brief',
      sidecar: { $typeName: 'exa.project_pb.SidecarProjectConfig', sidecarId: 'daily-brief' },
      projectResources: { resources: [] },
    },
    {
      id: 'sidecar-daemon',
      name: 'obsidian-prism/daemon',
      sidecar: { $typeName: 'exa.project_pb.SidecarProjectConfig', sidecarId: 'obsidian-prism/daemon' },
      projectResources: { resources: [] },
    },
    {
      id: 'sidecar-swarm',
      name: 'swarm/swarm_board',
      sidecar: { $typeName: 'exa.project_pb.SidecarProjectConfig', sidecarId: 'swarm/swarm_board' },
      projectResources: { resources: [] },
    },
    { id: 'outside-of-project', name: 'Outside of Project' },
  ];
  const dom = createPartitionsMiniDom({ projects, summaries: {} });
  const origW = globalThis.window;
  const origD = globalThis.document;
  globalThis.window = dom.win;
  globalThis.document = dom.doc;
  let ctrl = null;
  try {
    // 1) When native sidebar fiber items are available, nativeOrder is authoritative
    const origFiber = dom.sidebar.__reactFiber$test;
    dom.sidebar.__reactFiber$test = {
      memoizedProps: {
        onToggleCollapseSection: () => {},
        items: [
          { type: 'header', id: 'header-proj-normal' },
          { type: 'header', id: 'header-auto-folder' },
          { type: 'header', id: 'header-auto-git' },
          { type: 'header', id: 'header-auto-folderless' },
        ],
      },
      return: origFiber || null,
    };

    ctrl = partitionsFactory.mountProjectPartitions({
      root: dom.win,
      doc: dom.doc,
      config: { projectPartitions: 'on', language: 'zh-CN' },
    });
    const partAuto = ctrl.createPartition('AutoTasks').partition.id;
    ctrl.assignProjectToPartition('auto-folder', partAuto);
    ctrl.assignProjectToPartition('auto-git', partAuto);
    ctrl.assignProjectToPartition('auto-folderless', partAuto);
    ctrl.renderPartitions();

    const renderedIds = [...dom.sidebar.querySelectorAll('.ag-prism-part-project')].map((n) => n.getAttribute('data-project-id'));
    assert.deepEqual(renderedIds, ['auto-folder', 'auto-git', 'auto-folderless'], 'all native-visible automation sidecars must render in partition');
    assert.equal(dom.sidebar.querySelector('.ag-prism-part-sec-count')?.textContent, '3');

    // 2) Fallback when nativeOrder is empty (e.g. native Projects collapsed): resource-backed & non-slash automations remain kept, plugin/slash sidecars stay excluded
    dom.sidebar.__reactFiber$test = origFiber;
    const bridge = partitionsHost.createHostBridge({ win: dom.win, doc: dom.doc });
    const fallbackIds = bridge.readProjects().projects.map((p) => p.id);
    assert.ok(fallbackIds.includes('proj-normal'));
    assert.ok(fallbackIds.includes('auto-folder'), 'resource-backed automation sidecar must survive empty nativeOrder fallback');
    assert.ok(fallbackIds.includes('auto-git'), 'gitFolder automation sidecar must survive empty nativeOrder fallback');
    assert.ok(fallbackIds.includes('auto-folderless'), 'non-slash automation sidecar must survive empty nativeOrder fallback');
    assert.equal(fallbackIds.includes('sidecar-daemon'), false, 'plugin sidecar obsidian-prism/daemon must stay excluded');
    assert.equal(fallbackIds.includes('sidecar-swarm'), false, 'plugin sidecar swarm/swarm_board must stay excluded');
    assert.equal(fallbackIds.includes('outside-of-project'), false, 'outside-of-project must stay excluded');
    bridge.dispose();
  } finally {
    ctrl?.destroy?.();
    globalThis.window = origW;
    globalThis.document = origD;
  }
});

test('virtualized-out project options menu resolves Pin, Settings, Reveal, and confirmed Delete fallbacks with safety guards', async () => {
  const projects = [
    {
      id: 'proj-old',
      name: 'OldProj',
      projectResources: { resources: [{ type: { case: 'folderUri', value: 'file:///D:/Work/OldProj' } }] },
    },
    { id: 'proj-cloud', name: 'CloudProj', backendType: 2, projectResources: { resources: [] } },
    { id: 'proj-ws', name: 'WsOnly', isWorkspaceOnly: true, projectResources: { resources: [] } },
    { id: 'proj-ph', name: 'Placeholder', isPlaceholder: true, projectResources: { resources: [] } },
    { id: 'default-cli-project', name: 'CLI', projectResources: { resources: [] } },
  ];
  const dom = createPartitionsMiniDom({ projects });
  const origW = globalThis.window;
  const origD = globalThis.document;
  globalThis.window = dom.win;
  globalThis.document = dom.doc;

  for (const r of dom.nativeProjectRows) r.remove();

  const pinCalls = [];
  const enrichCalls = [];
  const revealCalls = [];
  const deleteCalls = [];
  let isPinned = false;

  dom.win.electronNative = { revealInFilePicker: (uri) => revealCalls.push(uri) };
  const rootFiber = dom.doc.getElementById('root').__reactContainer$test.current;
  const services = rootFiber.child.memoizedProps.value;
  const router = rootFiber.child.sibling.memoizedProps.value;
  const pms = services.core.projectManagementService;
  pms.enrichProject = (id) => enrichCalls.push(id);
  pms.deleteProject = (id) => { deleteCalls.push(id); return Promise.resolve(); };
  dom.sidebar.__reactFiber$test = {
    memoizedProps: {
      onToggleCollapseSection() {},
      items: [{ type: 'header', id: 'header-proj-old' }],
      customHeaderRenderer(item) {
        if (item?.id !== 'header-proj-old') return null;
        return { props: { isPinned, onTogglePin: (id) => { pinCalls.push(id); isPinned = !isPinned; } } };
      },
    },
  };

  let ctrl = null;
  try {
    ctrl = partitionsFactory.mountProjectPartitions({ root: dom.win, doc: dom.doc, config: { projectPartitions: 'on', language: 'en' } });
    const partId = ctrl.createPartition('Archive').partition.id;
    ctrl.assignProjectToPartition('proj-old', partId);
    ctrl.renderPartitions();

    const getMenuLabels = () => [...dom.doc.querySelectorAll('.ag-prism-part-project-menu .ag-prism-part-popup-label')].map((n) => n.textContent);
    const clickMenuItem = (label) => {
      const item = [...dom.doc.querySelectorAll('.ag-prism-part-project-menu .ag-prism-part-popup-item')].find(
        (b) => b.querySelector('.ag-prism-part-popup-label')?.textContent === label
      );
      assert.ok(item, `Expected menu item "${label}"`);
      item.click();
    };

    const optBtn = dom.sidebar.querySelector('.ag-prism-part-project[data-project-id="proj-old"] .ag-prism-part-proj-actions button');
    assert.ok(optBtn);

    optBtn.click();
    assert.deepEqual(getMenuLabels(), ['Copy Project Name', 'Pin', 'Project Settings', 'Show in File Explorer', 'Partition', 'Delete Project']);

    clickMenuItem('Pin');
    assert.deepEqual(pinCalls, ['proj-old']);
    optBtn.click();
    assert.ok(getMenuLabels().includes('Unpin'), 'Menu must reflect toggled pinned state');

    clickMenuItem('Project Settings');
    assert.deepEqual(enrichCalls, ['proj-old']);
    assert.equal(dom.navCalls.length, 1);
    assert.equal(dom.navCalls[0].unsafeRelative, 'path');
    assert.deepEqual(dom.navCalls[0].search({ foo: 1 }), { foo: 1, settingsOpen: true, settingsProjectId: 'proj-old' });

    optBtn.click();
    clickMenuItem('Show in File Explorer');
    assert.deepEqual(revealCalls, ['file:///D:/Work/OldProj']);

    optBtn.click();
    clickMenuItem('Delete Project');
    assert.deepEqual(deleteCalls, [], 'Delete Project must open confirmation dialog first');
    const confirmBtn = dom.doc.querySelector('.ag-prism-part-dialog-backdrop .ag-prism-part-btn-danger');
    assert.ok(confirmBtn);
    confirmBtn.click();
    await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual(deleteCalls, ['proj-old']);
    assert.equal(ctrl.getState().projectToPartition['proj-old'], undefined, 'Deleted project must be cleared from partition map');

    const hb = partitionsHost.createHostBridge({
      win: dom.win, doc: dom.doc, hostStore: dom.store, hostServices: services, hostRouter: router,
    });
    const byId = new Map(hb.readProjects().projects.map((p) => [p.id, p]));
    const cloudCbs = hb.getNativeProjectCallbacks('proj-cloud', byId.get('proj-cloud'));
    assert.equal(cloudCbs?.onRevealClick, null);
    const wsCbs = hb.getNativeProjectCallbacks('proj-ws', byId.get('proj-ws'));
    assert.equal(wsCbs?.onSettingsClick, null);
    assert.equal(hb.getNativeProjectCallbacks('proj-ph', byId.get('proj-ph')), null);
    assert.equal(hb.getNativeProjectCallbacks('default-cli-project', byId.get('default-cli-project')), null);
    hb.dispose();
  } finally {
    ctrl?.destroy?.();
    globalThis.window = origW;
    globalThis.document = origD;
  }
});

test('syncHiddenShowMore hides show-more rows only for partitioned projects and clears shift/hidden attrs on unassign or teardown', () => {
  const uiMod = require(path.join(ROOT, 'vendor', 'project-partitions', 'partitions-ui.js'));
  const hostMod = require(path.join(ROOT, 'vendor', 'project-partitions', 'partitions-host.js'));
  assert.ok(uiMod.PARTITIONS_CSS.includes('[data-ag-pp-hidden-more="1"]'), 'PARTITIONS_CSS must collapse data-ag-pp-hidden-more rows');

  const mkRow = (attrs = {}) => {
    const map = new Map(Object.entries(attrs).map(([k, v]) => [k, String(v)]));
    return {
      getAttribute: (k) => (map.has(k) ? map.get(k) : null),
      hasAttribute: (k) => map.has(k),
      setAttribute: (k, v) => map.set(k, String(v)),
      removeAttribute: (k) => map.delete(k),
    };
  };

  const rAssignedGroup = mkRow({ 'data-index': '0', 'data-ag-pp-shift-item': '1' });
  const rAssignedIdFallback = mkRow({ 'data-index': '1', 'data-ag-pp-shift-item': '1' });
  const rUnassigned = mkRow({ 'data-index': '2', 'data-ag-pp-shift-item': '1' });
  const rStandalone = mkRow({ 'data-index': '3' });
  const rOwned = mkRow({ 'data-index': '0', 'data-ag-owned': '1' });
  const rows = [rAssignedGroup, rAssignedIdFallback, rUnassigned, rStandalone, rOwned];

  const items = [
    { type: 'show-more', id: 'show-more-p1', groupId: 'p1', label: 'Show 40 more' },
    { type: 'show-more', id: 'show-more-p2', label: 'Show 2 more' },
    { type: 'show-more', id: 'show-more-p3', groupId: 'p3', label: 'Show 5 more' },
    { type: 'show-more', id: 'show-more-standalone', groupId: 'standalone', label: 'Show 8 more' },
  ];
  const cv = mkRow({ 'data-ag-pp-virtual-host': '1' });
  cv.children = rows;
  const listEl = {
    children: [cv],
    __reactFiber$test: { memoizedProps: { items, onToggleCollapseSection() {} }, return: null },
  };
  const docRef = {
    querySelectorAll: (sel) => (sel === '[data-ag-pp-hidden-more]' ? rows.filter((r) => r.hasAttribute('data-ag-pp-hidden-more')) : []),
  };

  hostMod.syncHiddenShowMore(listEl, { p1: 'part-a', p2: 'part-b' }, docRef);
  assert.equal(rAssignedGroup.getAttribute('data-ag-pp-hidden-more'), '1');
  assert.equal(rAssignedGroup.hasAttribute('data-ag-pp-shift-item'), false);
  assert.equal(rAssignedIdFallback.getAttribute('data-ag-pp-hidden-more'), '1');
  assert.equal(rAssignedIdFallback.hasAttribute('data-ag-pp-shift-item'), false);
  assert.equal(rUnassigned.hasAttribute('data-ag-pp-hidden-more'), false);
  assert.equal(rUnassigned.getAttribute('data-ag-pp-shift-item'), '1');
  assert.equal(rStandalone.hasAttribute('data-ag-pp-hidden-more'), false);
  assert.equal(rOwned.hasAttribute('data-ag-pp-hidden-more'), false);

  hostMod.syncHiddenShowMore(listEl, { p2: 'part-b' }, docRef);
  assert.equal(rAssignedGroup.hasAttribute('data-ag-pp-hidden-more'), false);
  assert.equal(rAssignedIdFallback.getAttribute('data-ag-pp-hidden-more'), '1');

  hostMod.syncHiddenShowMore(null, null, docRef);
  assert.equal(rAssignedIdFallback.hasAttribute('data-ag-pp-hidden-more'), false);
});

test('measurePartitionMarginOffset clamps virtual-after-projects scrollMargin to clientHeight - anchorY so top pinned/Projects header never unmounts on tall expansion', () => {
  const dom = createPartitionsMiniDom({ projects: [], summaries: {} });
  const listEl = dom.sidebar;
  const virtualCanvas = listEl.firstElementChild;
  const rootEl = dom.doc.createElement('div');
  rootEl.className = 'ag-prism-partitions-root';
  rootEl.setAttribute('data-ag-part-anchor', 'virtual-after-projects');
  rootEl.style.top = '346px';
  Object.defineProperty(rootEl, 'offsetTop', { configurable: true, get: () => 346 });
  let boxH = 947;
  Object.defineProperty(rootEl, 'offsetHeight', { configurable: true, get: () => boxH });
  virtualCanvas.appendChild(rootEl);

  // Without viewport height (headless default clientHeight=0), falls back to raw boxH
  assert.equal(partitionsHost.measurePartitionMarginOffset(listEl, rootEl), 947);

  // With realistic sidebar viewport (clientHeight=732, anchorY=346 -> 9 pinned rows + Projects header):
  // tall expansion (boxH=947) clamps to 732 - 346 = 386 so scrollTop=0 keeps index 11 main-section-header in range
  let viewH = 732;
  Object.defineProperty(listEl, 'clientHeight', { configurable: true, get: () => viewH });
  assert.equal(partitionsHost.measurePartitionMarginOffset(listEl, rootEl), 386);

  // Compact expansion (boxH=240 <= 386) preserves full boxH
  boxH = 240;
  assert.equal(partitionsHost.measurePartitionMarginOffset(listEl, rootEl), 240);

  // Very tall pinned list (anchorY=800 >= clientHeight=732) clamps safely to 0
  rootEl.style.top = '800px';
  boxH = 500;
  assert.equal(partitionsHost.measurePartitionMarginOffset(listEl, rootEl), 0);
});

test('Ch17 enforces the actual expression budget including 500 user mappings', () => {
  const { createAddonChannelBuilders } = require('../src/channels/builders-addons.cjs');
  let state = { version: 1, partitions: [{ id: 'p1', name: 'LocalMarker', collapsed: false }], projectToPartition: {}, expandedProjects: {} };
  let compiled;
  const api = createAddonChannelBuilders({
    rootDir: ROOT, readConfig: () => ({}), readProjectPartitionsData: () => ({ exists: true, data: state }),
    bundleCache: { getChannelMemCache: () => compiled, resolveChannelAssetsWithDiskCache(d) { return compiled = { ...d.compileFn(), sig: d.sig }; } },
  });
  const build = () => api.buildProjectPartitionsExpression({ projectPartitions: 'on' }, { noDiskCache: true });
  assert.match(build(), /LocalMarker/);
  for (let i = 0; i < 500; i++) {
    const id = '10000000-0000-4000-8000-' + String(i).padStart(12, '0');
    state.projectToPartition[id] = 'p1';
    state.expandedProjects[id] = true;
  }
  const large = build();
  assert.doesNotMatch(large, /LocalMarker/);
  assert.ok(Buffer.byteLength(large) <= cdp.CHANNEL_REGISTRY.find(c => c.id === 'projectPartitions').budgetBytes);
  assert.match(large, /use strict/);
  new vm.Script(large);
});

test('Ch17 locateActiveConversation: mounts top-bar button beside sidebar-search-button, locates 10th conv in collapsed partition, native conv/project, ?project=, and empty', async () => {
  const projects = [
    { id: 'proj-part', name: 'PartitionProj' },
    { id: 'proj-nat', name: 'NativeProj' },
  ];
  const summaries = {};
  for (let i = 1; i <= 10; i++) {
    summaries[`cid-p-${i}`] = { summary: `Part Conv ${i}`, trajectoryMetadata: { projectId: 'proj-part' }, lastModifiedTime: 1000 + i };
  }
  summaries['cid-n-1'] = { summary: 'Native Conv 1', trajectoryMetadata: { projectId: 'proj-nat' }, lastModifiedTime: 2000 };
  const dom = createPartitionsMiniDom({ projects, summaries });
  const origW = globalThis.window, origD = globalThis.document;
  globalThis.window = dom.win; globalThis.document = dom.doc;
  let ctrl = null;
  try {
    const toolbar = dom.doc.createElement('div');
    const searchBtn = dom.doc.createElement('button');
    searchBtn.className = 'agy-button agy-button-icon-lg h-7 w-7 hover:bg-secondary';
    searchBtn.setAttribute('data-testid', 'sidebar-search-button');
    const tailBtn = dom.doc.createElement('button');
    toolbar.appendChild(searchBtn);
    toolbar.appendChild(tailBtn);
    dom.doc.body.appendChild(toolbar);

    const origCreate = dom.doc.createElement;
    const scrolled = [];
    dom.doc.createElement = (tag) => {
      const n = origCreate(tag);
      n.scrollIntoView = (opt) => scrolled.push({ el: n, opt });
      return n;
    };

    ctrl = partitionsFactory.mountProjectPartitions({ root: dom.win, doc: dom.doc, config: { projectPartitions: 'on', language: 'en' } });
    const locBtn = toolbar.querySelector('.ag-prism-part-locate-btn');
    assert.ok(locBtn, 'Locate button must mount inside top toolbar');
    assert.equal(toolbar.children[0], searchBtn);
    assert.equal(toolbar.children[1], locBtn);
    assert.equal(toolbar.children[2], tailBtn);
    assert.equal(locBtn.title, 'Locate active chat');
    assert.equal(locBtn.className.includes('hover:bg-secondary'), true, 'Locate button must mirror searchBtn classes');
    assert.equal(locBtn.getAttribute('style'), 'app-region:no-drag');
    assert.equal(locBtn.querySelector('svg')?.getAttribute('width'), '18');

    // Re-render must keep single ordered button
    ctrl.renderPartitions();
    assert.equal(toolbar.querySelectorAll('.ag-prism-part-locate-btn').length, 1);
    assert.equal(toolbar.children[1], locBtn);

    // 1) Collapsed partition + collapsed project + 10th conversation (> 8 visible limit)
    const partId = ctrl.createPartition('Work').partition.id;
    ctrl.assignProjectToPartition('proj-part', partId);
    ctrl.togglePartitionCollapsed(partId);
    ctrl.toggleProjectExpanded('proj-part', false);

    const activeRow = dom.doc.createElement('div');
    activeRow.setAttribute('data-testid', 'conversation-row-sidebar');
    activeRow.setAttribute('data-selected', 'true');
    activeRow.setAttribute('data-cascade-id', 'cid-p-1');
    dom.sidebar.appendChild(activeRow);

    locBtn.click();
    const st = ctrl.getState();
    assert.equal(st.partitions[0].collapsed, false, 'Clicking locate must expand collapsed partition');
    assert.equal(st.expandedProjects['proj-part'], true, 'Clicking locate must expand collapsed project');
    const targetRow = dom.sidebar.querySelector('.ag-prism-part-conv-row[data-cascade-id="cid-p-1"]');
    assert.ok(targetRow, '10th conversation row must be revealed beyond MAX_VISIBLE_CONVS');
    assert.equal(targetRow.classList.contains('ag-pp-locate-flash'), true, 'Target row must receive flash class');
    assert.equal(scrolled.some((s) => s.el === targetRow && s.opt?.block === 'center'), true, 'Target row must scrollIntoView center');

    // 2) 3-level cascading native collapse (even with project-header in DOM, must not cancel before cid-n-1 row)
    activeRow.setAttribute('data-cascade-id', 'cid-n-1');
    dom.doc.body.appendChild(activeRow);
    let secToggled = null, projToggled = null, paged = null;
    const natScrolls = [];
    const natRow = dom.doc.createElement('div');
    natRow.setAttribute('data-testid', 'conversation-row-sidebar');
    natRow.setAttribute('data-cascade-id', 'cid-n-1');
    natRow.scrollIntoView = (opt) => scrolled.push({ el: natRow, opt });
    const items = [
      { type: 'section-header', sectionId: 'main-section-header', id: 'main-section-header', isCollapsed: true },
    ];
    dom.sidebar.__reactFiber$test = {
      memoizedProps: {
        items,
        onToggleSectionHeader: (id) => {
          secToggled = id;
          items[0].isCollapsed = false;
          items.push({ type: 'header', id: 'header-proj-nat', isCollapsed: true });
        },
        customHeaderRenderer: (hdr) => ({
          props: {
            rawId: hdr.id.replace(/^header-/, ''),
            onToggleCollapse: (id) => {
              if (id) projToggled = `custom:${id}`;
            },
          },
        }),
        onToggleCollapseSection: (id) => {
          projToggled = id;
          items[1].isCollapsed = false;
          items.push({ type: 'show-more', id: 'show-more-proj-nat', groupId: 'proj-nat' });
        },
        onTogglePagination: (id) => {
          paged = id;
          items.splice(2, 1, { type: 'row', cascadeId: 'cid-n-1', id: 'cid-n-1' });
        },
      },
      memoizedState: {
        memoizedState: {
          current: {
            setOptions() {},
            getMeasurements() { return []; },
            maybeNotify() {},
            options: { scrollMargin: 0 },
            scrollToIndex: (idx, opt) => {
              natScrolls.push({ idx, opt });
              if (idx === 2 && !natRow.isConnected) dom.sidebar.appendChild(natRow);
            },
          },
        },
        next: null,
      },
      return: null,
    };

    const natRes = ctrl.locateActiveConversation();
    assert.equal(natRes.ok, true);
    assert.equal(natRes.target, 'native');
    await new Promise((r) => setTimeout(r, 360));
    assert.equal(secToggled, 'main-section-header');
    assert.equal(projToggled, 'proj-nat');
    assert.equal(paged, 'proj-nat');
    assert.equal(natScrolls.some((s) => s.idx === 2 && s.opt?.align === 'center'), true);
    assert.equal(natScrolls.filter((s) => s.idx === 2).length, 1);
    assert.equal(natRow.classList.contains('ag-pp-locate-flash'), true);

    // 2b) customHeaderRenderer(hdr).props.onToggleCollapse(id) fallback must pass rawId when onToggleCollapseSection is non-callable
    dom.sidebar.__reactFiber$test.memoizedProps.onToggleCollapseSection = null;
    let customArg = null;
    dom.sidebar.__reactFiber$test.memoizedProps.customHeaderRenderer = (hdr) => ({
      props: {
        rawId: hdr.id.replace(/^header-/, ''),
        onToggleCollapse: (id) => {
          assert.equal(id, 'proj-nat', 'customHeaderRenderer fallback must receive rawId');
          customArg = id;
          items[1].isCollapsed = false;
        },
      },
    });
    items[1].isCollapsed = true;
    natRow.remove();
    const natRes2b = ctrl.locateActiveConversation();
    assert.equal(natRes2b.ok, true);
    await new Promise((r) => setTimeout(r, 220));
    assert.equal(customArg, 'proj-nat');
    assert.equal(natRow.classList.contains('ag-pp-locate-flash'), true);

    // 3) ?project=proj-part with no active conversation expands collapsed partition AND project folder
    activeRow.remove();
    natRow.remove();
    ctrl.togglePartitionCollapsed(partId);
    ctrl.toggleProjectExpanded('proj-part', false);
    dom.win.location.search = '?project=proj-part';
    const projRes = ctrl.locateActiveConversation();
    assert.equal(projRes.ok, true);
    assert.equal(projRes.target, 'partition');
    const st3 = ctrl.getState();
    assert.equal(st3.partitions[0].collapsed, false, '?project= must expand collapsed partition');
    assert.equal(st3.expandedProjects['proj-part'], true, '?project= must expand collapsed project');
    const projBtn = dom.sidebar.querySelector('.ag-prism-part-project[data-project-id="proj-part"] .ag-prism-part-proj-btn');
    assert.equal(projBtn.classList.contains('ag-pp-locate-flash'), true);

    // 4) Bare / with neither active conversation nor ?project= shows empty toast
    dom.win.location.search = '';
    const emptyRes = ctrl.locateActiveConversation();
    assert.deepEqual(emptyRes, { ok: false, reason: 'empty' });
    assert.equal(dom.doc.querySelector('.ag-prism-part-toast-msg')?.textContent, 'No active chat');

    // Destroy cleans up top-bar button
    ctrl.destroy();
    ctrl = null;
    assert.equal(toolbar.querySelector('.ag-prism-part-locate-btn'), null, 'destroy() must remove locate button');
  } finally {
    ctrl?.destroy?.();
    globalThis.window = origW;
    globalThis.document = origD;
  }
});

test('Ch17 locateActiveConversation hardening: P1-1 collapsed-sidebar max-1-retry guard, P1-2 section-only Projects expand + cancel cleanup, P2-3 3-way header match, and teardown hygiene', async () => {
  const projects = [
    { id: 'proj-part', name: 'PartitionProj' },
    { id: 'raw-proj-id', name: 'RawIdProj' },
    { id: 'grp-proj-id', name: 'GroupIdProj' },
  ];
  const summaries = {
    'cid-p-1': { summary: 'Part Conv 1', trajectoryMetadata: { projectId: 'proj-part' }, lastModifiedTime: 1001 },
  };
  const dom = createPartitionsMiniDom({ projects, summaries });
  const origW = globalThis.window, origD = globalThis.document;
  globalThis.window = dom.win; globalThis.document = dom.doc;
  let ctrl = null;
  let ctrl2 = null;
  try {
    const origCreate = dom.doc.createElement;
    const scrolled = [];
    dom.doc.createElement = (tag) => {
      const n = origCreate(tag);
      n.scrollIntoView = (opt) => scrolled.push({ el: n, opt });
      return n;
    };

    ctrl = partitionsFactory.mountProjectPartitions({ root: dom.win, doc: dom.doc, config: { projectPartitions: 'on', language: 'en' } });
    const partId = ctrl.createPartition('Work').partition.id;
    ctrl.assignProjectToPartition('proj-part', partId);

    const activeRow = dom.doc.createElement('div');
    activeRow.setAttribute('data-testid', 'conversation-row-sidebar');
    activeRow.setAttribute('data-selected', 'true');
    activeRow.setAttribute('data-cascade-id', 'cid-p-1');
    dom.sidebar.appendChild(activeRow);

    // [P1-1a] Collapsed sidebar where toggle fails to expand must click at most ONCE (no 180ms infinite loop)
    let toggleClicks = 0;
    let shouldUncollapseOnClick = false;
    const togBtn = dom.doc.createElement('button');
    togBtn.setAttribute('data-testid', 'sidebar-toggle');
    togBtn.click = () => {
      toggleClicks += 1;
      if (shouldUncollapseOnClick) dom.doc.documentElement.removeAttribute('data-ag-cs-sidebar-collapsed');
    };
    dom.doc.body.appendChild(togBtn);
    dom.doc.documentElement.setAttribute('data-ag-cs-sidebar-collapsed', '1');

    const firstOpen = ctrl.locateActiveConversation({ type: 'click' }); // non-boolean truthy arg must NOT act as retry
    assert.deepEqual(firstOpen, { ok: true, openingSidebar: true });
    assert.equal(toggleClicks, 1);
    await new Promise((r) => setTimeout(r, 420));
    assert.equal(toggleClicks, 1, 'P1-1: collapsed sidebar must not re-click sidebar-toggle in an infinite 180ms loop');
    assert.equal(dom.doc.querySelector('.ag-prism-part-toast-msg')?.textContent, 'No active chat');

    // [P1-1b] When sidebar-toggle DOES expand the sidebar, the single retry locates the conversation cleanly
    shouldUncollapseOnClick = true;
    const secondOpen = ctrl.locateActiveConversation();
    assert.deepEqual(secondOpen, { ok: true, openingSidebar: true });
    assert.equal(toggleClicks, 2);
    await new Promise((r) => setTimeout(r, 240));
    const locatedRow = dom.sidebar.querySelector('.ag-prism-part-conv-row[data-cascade-id="cid-p-1"]');
    assert.equal(locatedRow?.classList.contains('ag-pp-locate-flash'), true, 'P1-1: single retry must locate once sidebar opens');

    // [P1-2a] Expanding collapsed native Projects for a partitioned project must NOT pass proj.id or race scrollToIndex
    const partRoot = dom.sidebar.querySelector('.ag-prism-partitions-root');
    partRoot.setAttribute('data-ag-projects-collapsed', '1');
    let secToggled = null;
    let projToggled = null;
    const natScrolls = [];
    const fiberItems = [
      { type: 'section-header', sectionId: 'main-section-header', id: 'main-section-header', isCollapsed: true },
      { type: 'header', id: 'header-proj-part', isCollapsed: true },
    ];
    dom.sidebar.__reactFiber$test = {
      memoizedProps: {
        items: fiberItems,
        onToggleSectionHeader: (id) => { secToggled = id; fiberItems[0].isCollapsed = false; },
        onToggleCollapseSection: (id) => { projToggled = id; },
      },
      memoizedState: {
        memoizedState: {
          current: {
            setOptions() {},
            getMeasurements() { return []; },
            maybeNotify() {},
            options: { scrollMargin: 0 },
            scrollToIndex: (idx, opt) => natScrolls.push({ idx, opt }),
          },
        },
        next: null,
      },
      return: null,
    };
    const partLocRes = ctrl.locateActiveConversation();
    assert.equal(partLocRes.ok, true);
    assert.equal(partLocRes.target, 'partition');
    assert.equal(secToggled, 'main-section-header', 'P1-2: must expand native Projects section-header');
    assert.equal(projToggled, null, 'P1-2: must NOT toggle native header of partitioned project');
    assert.equal(natScrolls.length, 0, 'P1-2: must NOT invoke virtualizer.scrollToIndex to race with partition scrollIntoView');

    // [P1-2b] Client must store cancel returned by host.locateNativeTarget during Projects expand and invoke it on destroy()
    let spyCancelCalls = 0;
    const spyLocateCalls = [];
    const origCreateBridge = partitionsHost.createHostBridge;
    ctrl.destroy();
    ctrl = null;
    partitionsHost.createHostBridge = (...args) => {
      const realBridge = origCreateBridge(...args);
      return {
        ...realBridge,
        locateNativeTarget(listEl, cidArg, pidArg, onFoundArg, optsArg) {
          spyLocateCalls.push({ cidArg, pidArg, onFoundArg, optsArg });
          return { found: true, cancel: () => { spyCancelCalls += 1; } };
        },
      };
    };
    try {
      ctrl2 = partitionsFactory.mountProjectPartitions({ root: dom.win, doc: dom.doc, config: { projectPartitions: 'on', language: 'en' } });
    } finally {
      partitionsHost.createHostBridge = origCreateBridge;
    }
    const partId2 = ctrl2.createPartition('Work2').partition.id;
    ctrl2.assignProjectToPartition('proj-part', partId2);
    dom.sidebar.querySelector('.ag-prism-partitions-root').setAttribute('data-ag-projects-collapsed', '1');
    const spyRes = ctrl2.locateActiveConversation();
    assert.equal(spyRes.ok, true);
    assert.equal(spyLocateCalls.length, 1);
    assert.equal(spyLocateCalls[0].cidArg, '', 'P1-2: section-only expand must pass empty cascadeId');
    assert.equal(spyLocateCalls[0].pidArg, '', 'P1-2: section-only expand must pass empty projectId');
    assert.equal(spyLocateCalls[0].optsArg?.sectionId, 'main-section-header');
    ctrl2.destroy();
    ctrl2 = null;
    assert.equal(spyCancelCalls, 1, 'P1-2: destroy() must invoke stored locateCancel callback');

    // [P2-3] partitions-host locateNativeTarget matches header by id==='header-'+projectId, id===projectId, AND groupId===projectId
    activeRow.remove();
    const p23Scrolls = [];
    const p23Items = [
      { type: 'section-header', sectionId: 'main-section-header', id: 'main-section-header', isCollapsed: false },
      { type: 'header', id: 'raw-proj-id', isCollapsed: false },
      { type: 'header', id: 'custom-hdr-2', groupId: 'grp-proj-id', isCollapsed: false },
    ];
    dom.sidebar.__reactFiber$test = {
      memoizedProps: { items: p23Items, onToggleCollapseSection: () => {} },
      memoizedState: {
        memoizedState: {
          current: {
            setOptions() {},
            getMeasurements() { return []; },
            maybeNotify() {},
            options: { scrollMargin: 0 },
            scrollToIndex: (idx, opt) => p23Scrolls.push({ idx, opt }),
          },
        },
        next: null,
      },
      return: null,
    };
    const hostInst = partitionsHost.createHostBridge({ win: dom.win, doc: dom.doc });
    const rRaw = hostInst.locateNativeTarget(dom.sidebar, '', 'raw-proj-id', null);
    rRaw.cancel();
    const rGrp = hostInst.locateNativeTarget(dom.sidebar, '', 'grp-proj-id', null);
    rGrp.cancel();
    assert.equal(rRaw.found, true, 'P2-3: must match header where it.id === projectId');
    assert.equal(rGrp.found, true, 'P2-3: must match header where it.groupId === projectId');
    assert.deepEqual(p23Scrolls.map((x) => x.idx), [1, 2], 'P2-3: must scrollToIndex for both raw id and groupId header matches');

    // Teardown hygiene: sidebar filter CSS (#618) & locate button (#616) registered across teardown expressions
    const teardowns = require(path.join(ROOT, 'src', 'channels', 'channel-teardowns.cjs'));
    const fullTeardown = require(path.join(ROOT, 'src', 'channels', 'teardown.cjs'));
    assert.ok(teardowns.SIDEBAR_REMOVE_EXPRESSION.includes('ag-prism-chat-row-filter-css'), 'SIDEBAR_REMOVE_EXPRESSION must remove ag-prism-chat-row-filter-css');
    assert.ok(fullTeardown.REMOVE_EXPRESSION.includes('ag-prism-chat-row-filter-css'), 'global REMOVE_EXPRESSION must remove ag-prism-chat-row-filter-css');
    assert.ok(fullTeardown.REMOVE_EXPRESSION.includes('ag-prism-part-locate-btn'), 'global REMOVE_EXPRESSION must remove .ag-prism-part-locate-btn');

    // [Codex P1 #1] Async multi-commit native expansion (section -> header -> show-more -> row across separate React commits)
    const asyncEvents = [];
    const asyncItems = [
      { type: 'section-header', sectionId: 'main-section-header', id: 'main-section-header', isCollapsed: true },
    ];
    const asyncRow = dom.doc.createElement('div');
    asyncRow.setAttribute('data-testid', 'conversation-row-sidebar');
    asyncRow.setAttribute('data-cascade-id', 'cid-async-1');
    dom.sidebar.__reactFiber$test = {
      memoizedProps: {
        items: asyncItems,
        onToggleSectionHeader: (id) => {
          asyncEvents.push(`section:${id}`);
          setTimeout(() => {
            asyncItems[0].isCollapsed = false;
            asyncItems.push({ type: 'header', id: 'header-raw-proj-id', isCollapsed: true });
          }, 25);
        },
        onToggleCollapseSection: (id) => {
          asyncEvents.push(`project:${id}`);
          setTimeout(() => {
            asyncItems[1].isCollapsed = false;
            asyncItems.push({ type: 'show-more', id: 'show-more-raw-proj-id', groupId: 'raw-proj-id' });
          }, 25);
        },
        onTogglePagination: (id) => {
          asyncEvents.push(`page:${id}`);
          setTimeout(() => {
            asyncItems.splice(2, 1, { type: 'row', cascadeId: 'cid-async-1', id: 'cid-async-1' });
          }, 25);
        },
      },
      memoizedState: {
        memoizedState: {
          current: {
            setOptions() {},
            getMeasurements() { return []; },
            maybeNotify() {},
            options: { scrollMargin: 0 },
            scrollToIndex: (idx) => {
              asyncEvents.push(`scroll:${idx}`);
              if (idx === 2 && !asyncRow.isConnected) setTimeout(() => dom.sidebar.appendChild(asyncRow), 15);
            },
          },
        },
        next: null,
      },
      return: null,
    };
    let foundAsyncEl = null;
    const asyncRes = hostInst.locateNativeTarget(dom.sidebar, 'cid-async-1', 'raw-proj-id', (el) => { foundAsyncEl = el; });
    assert.equal(asyncRes.found, true);
    await new Promise((r) => setTimeout(r, 560));
    asyncRes.cancel();
    assert.ok(asyncEvents.includes('section:main-section-header'), 'must expand section-header');
    assert.ok(asyncEvents.includes('project:raw-proj-id'), 'must continue retrying to expand collapsed project header on later commit');
    assert.ok(asyncEvents.includes('page:raw-proj-id'), 'must continue retrying to expand show-more pagination on later commit');
    assert.ok(asyncEvents.includes('scroll:2'), 'must scroll to revealed conversation row');
    assert.equal(foundAsyncEl, asyncRow, 'must invoke onFound only after target conversation DOM mounts');
  } finally {
    ctrl?.destroy?.();
    ctrl2?.destroy?.();
    globalThis.window = origW;
    globalThis.document = origD;
  }
});
