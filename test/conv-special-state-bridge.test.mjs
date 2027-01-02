import test from 'node:test';
import { readSidebarClientSource } from './helpers/read-bundle-sources.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { readUiRuntimeSource } from './helpers/read-ui-runtime.mjs';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(import.meta.dirname, '..');
const cdp = require(path.join(ROOT, 'cdp.js'));
const bridgeFactory = require(path.join(ROOT, 'src', 'runtime', 'conv-state-bridge.js'));
const partitionsHost = require(path.join(ROOT, 'vendor', 'project-partitions', 'partitions-host.js'));
const partitionsUi = require(path.join(ROOT, 'vendor', 'project-partitions', 'partitions-ui.js'));

function createBridgeDom({ themeId = '', pathname = '/' } = {}) {
  const matchSingle = (node, rawSel) => {
    const sel = rawSel.trim();
    if (!sel) return false;
    if (sel.startsWith('#')) return node.id === sel.slice(1);
    let rest = sel;
    const tagM = rest.match(/^[a-zA-Z0-9-]+/);
    if (tagM) {
      if (node.tagName !== tagM[0].toUpperCase()) return false;
      rest = rest.slice(tagM[0].length);
    }
    for (const m of rest.matchAll(/\.([a-zA-Z0-9_-]+)/g)) {
      if (!node.classList.contains(m[1])) return false;
    }
    for (const m of rest.matchAll(/\[([^\]=*~|^$]+)(?:(\*?=)"([^"]*)"(\s*i)?)?\]/g)) {
      const attr = m[1].trim();
      const op = m[2];
      const expected = m[3];
      const ci = Boolean(m[4]);
      if (!node.hasAttribute(attr)) return false;
      if (op) {
        const actual = String(node.getAttribute(attr) ?? '');
        const a = ci ? actual.toLowerCase() : actual;
        const b = ci ? expected.toLowerCase() : expected;
        if (op === '=' && a !== b) return false;
        if (op === '*=' && !a.includes(b)) return false;
      }
    }
    return true;
  };
  const matches = (node, selector) =>
    String(selector || '')
      .split(',')
      .some((part) => matchSingle(node, part));

  const docListeners = new Map();
  const winListeners = new Map();
  const storageMap = new Map();

  const makeEl = (tag) => {
    const attrs = new Map();
    const el = {
      tagName: String(tag).toUpperCase(),
      nodeType: 1,
      id: '',
      className: '',
      _text: '',
      parentElement: null,
      parentNode: null,
      children: [],
      style: {},
      classList: {
        add(c) { if (!el.className.split(/\s+/).includes(c)) el.className = `${el.className} ${c}`.trim(); },
        remove(c) { el.className = el.className.split(/\s+/).filter((x) => x !== c).join(' '); },
        contains(c) { return el.className.split(/\s+/).includes(c); },
      },
      get textContent() { return el.children.length ? el._text + el.children.map((c) => c.textContent).join('') : el._text; },
      set textContent(v) { el._text = String(v ?? ''); el.children.length = 0; },
      get firstElementChild() { return el.children[0] || null; },
      get firstChild() { return el.children[0] || null; },
      get lastElementChild() { return el.children[el.children.length - 1] || null; },
      get childElementCount() { return el.children.length; },
      getBoundingClientRect() { return { left: 0, top: 0, width: 260, height: 600, right: 260, bottom: 600 }; },
      contains(target) {
        let cur = target;
        while (cur) { if (cur === el) return true; cur = cur.parentElement; }
        return false;
      },
      insertBefore(child, ref) {
        if (!child) return child;
        if (child.parentElement) child.remove();
        child.parentElement = el;
        child.parentNode = el;
        const idx = ref ? el.children.indexOf(ref) : -1;
        if (idx >= 0) el.children.splice(idx, 0, child);
        else el.children.push(child);
        return child;
      },
      get isConnected() {
        let p = el;
        while (p) { if (p === html) return true; p = p.parentElement; }
        return false;
      },
      setAttribute(k, v) {
        const s = String(v);
        attrs.set(k, s);
        if (k === 'id') el.id = s;
        if (k === 'class') el.className = s;
      },
      getAttribute(k) {
        if (k === 'id') return el.id || attrs.get('id') || null;
        if (k === 'class') return el.className || attrs.get('class') || null;
        return attrs.has(k) ? attrs.get(k) : null;
      },
      hasAttribute(k) {
        if (k === 'id') return Boolean(el.id || attrs.has('id'));
        if (k === 'class') return Boolean(el.className || attrs.has('class'));
        return attrs.has(k);
      },
      removeAttribute(k) {
        attrs.delete(k);
        if (k === 'id') el.id = '';
        if (k === 'class') el.className = '';
      },
      appendChild(child) {
        if (!child) return child;
        if (child.parentElement) child.remove();
        child.parentElement = el;
        child.parentNode = el;
        el.children.push(child);
        return child;
      },
      removeChild(child) {
        const idx = el.children.indexOf(child);
        if (idx >= 0) { el.children.splice(idx, 1); child.parentElement = null; child.parentNode = null; }
        return child;
      },
      remove() { if (el.parentElement) el.parentElement.removeChild(el); },
      addEventListener() {},
      removeEventListener() {},
      closest(sel) {
        let cur = el;
        while (cur) { if (matches(cur, sel)) return cur; cur = cur.parentElement; }
        return null;
      },
      querySelectorAll(sel) {
        const out = [];
        const walk = (n) => {
          for (const ch of n.children) {
            if (matches(ch, sel)) out.push(ch);
            walk(ch);
          }
        };
        walk(el);
        return out;
      },
      querySelector(sel) { return el.querySelectorAll(sel)[0] || null; },
    };
    return el;
  };

  const html = makeEl('html');
  const head = makeEl('head');
  const body = makeEl('body');
  const rootEl = makeEl('div');
  rootEl.id = 'root';
  html.appendChild(head);
  html.appendChild(body);
  body.appendChild(rootEl);
  if (themeId) html.setAttribute('data-ag-theme-id', themeId);

  const doc = {
    documentElement: html,
    head,
    body,
    title: 'Antigravity',
    readyState: 'complete',
    createElement: (tag) => makeEl(tag),
    createElementNS: (_ns, tag) => makeEl(tag),
    getElementById: (id) => html.querySelector(`#${id}`),
    querySelector: (sel) => (matches(html, sel) ? html : html.querySelector(sel)),
    querySelectorAll: (sel) => (matches(html, sel) ? [html, ...html.querySelectorAll(sel)] : html.querySelectorAll(sel)),
    addEventListener: (ev, fn) => {
      if (!docListeners.has(ev)) docListeners.set(ev, new Set());
      docListeners.get(ev).add(fn);
    },
    removeEventListener: (ev, fn) => docListeners.get(ev)?.delete(fn),
  };

  const emittedEvents = [];
  const win = {
    document: doc,
    location: { pathname, protocol: 'vscode-file:', hostname: '' },
    CustomEvent: class CustomEvent { constructor(type, init = {}) { this.type = type; this.detail = init.detail; } },
    sessionStorage: {
      getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
      setItem: (k, v) => { storageMap.set(k, String(v)); },
      removeItem: (k) => { storageMap.delete(k); },
    },
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (id) => clearTimeout(id),
    addEventListener: (ev, fn) => {
      if (!winListeners.has(ev)) winListeners.set(ev, new Set());
      winListeners.get(ev).add(fn);
    },
    removeEventListener: (ev, fn) => winListeners.get(ev)?.delete(fn),
    dispatchEvent: (ev) => {
      emittedEvents.push(ev);
      for (const fn of [...(winListeners.get(ev.type) || [])]) fn(ev);
      return true;
    },
    CSS: { escape: (s) => String(s).replace(/["\\]/g, '\\$&') },
  };
  win.window = win;
  win.top = win;
  win.self = win;
  return { doc, win, html, head, body, rootEl, makeEl, storageMap, emittedEvents, winListeners };
}

function makeSidebarRow(makeEl, cid, { statusChild = null, selected = false } = {}) {
  const row = makeEl('div');
  row.setAttribute('data-testid', 'conversation-row-sidebar');
  row.setAttribute('data-cascade-id', cid);
  if (selected) row.setAttribute('data-selected', 'true');
  const slot = makeEl('div');
  slot.className = 'agy-row-status';
  if (statusChild) slot.appendChild(statusChild);
  row.appendChild(slot);
  return { row, slot };
}

test('1. Calibrated 2.43.1 Protobuf enums, all 18 RequestedInteraction cases, and CascadeRunStatus=3 CANCELING safety', () => {
  assert.equal(bridgeFactory.normRunStatus(1), 1);
  assert.equal(bridgeFactory.normRunStatus('CASCADE_RUN_STATUS_RUNNING'), 2);
  assert.equal(bridgeFactory.normRunStatus(3), 3);
  assert.equal(bridgeFactory.normRunStatus('CASCADE_RUN_STATUS_CANCELING'), 3);
  assert.equal(bridgeFactory.normRunStatus('BUSY'), 4);
  assert.equal(bridgeFactory.normStepStatus(9), 9);
  assert.equal(bridgeFactory.normStepStatus('CORTEX_STEP_STATUS_WAITING'), 9);
  assert.equal(bridgeFactory.normStepStatus('CORTEX_STEP_STATUS_ERROR'), 7);
  assert.equal(bridgeFactory.normTermReason(1), 1);
  assert.equal(bridgeFactory.normTermReason('EXECUTOR_TERMINATION_REASON_ERROR'), 1);

  // All 18 RequestedInteraction.interaction.case modes
  const expectedByCase = [
    ['askQuestion', 'question'],
    ['ask_question', 'question'],
    ['openBrowserUrl', 'takeover'],
    ['executeBrowserJavascript', 'takeover'],
    ['captureBrowserScreenshot', 'takeover'],
    ['clickBrowserPixel', 'takeover'],
    ['browserAction', 'takeover'],
    ['openBrowserSetup', 'takeover'],
    ['confirmBrowserSetup', 'takeover'],
    ['permission', 'approval'],
    ['filePermission', 'approval'],
    ['approvalInteraction', 'approval'],
    ['elicitation', 'approval'],
    ['mcp', 'approval'],
    ['deploy', 'approval'],
    ['runCommand', 'approval'],
    ['runExtensionCode', 'approval'],
    ['sendCommandInput', 'approval'],
    ['readUrlContent', 'approval'],
  ];
  for (const [k, expected] of expectedByCase) {
    const res = bridgeFactory.classifyInteraction({ requestedInteraction: { interaction: { case: k } } });
    assert.equal(res.waitingKind, expected, `case=${k} must map to ${expected}`);
  }
  // Special computer_confirm permission -> takeover
  assert.equal(
    bridgeFactory.classifyInteraction({
      requestedInteraction: {
        interaction: { case: 'permission', value: { resource: { action: 'custom', target: 'computer_confirm:click_element' } } },
      },
    }).waitingKind,
    'takeover'
  );
  // Question tool names -> question
  for (const toolName of ['ask_question', 'ask_user_question', 'request_user_input']) {
    assert.equal(bridgeFactory.classifyInteraction({ status: 9, toolName }).waitingKind, 'question');
  }

  // CascadeRunStatus=3 (CANCELING) must NEVER be misclassified as waiting, error, or idle-override
  const env = createBridgeDom();
  const store = {
    getState: () => ({
      trajectorySummaries: {
        summaries: {
          'cid-canceling': { status: 3, waitingSteps: [], latestExecutorTerminationReason: 0 },
          'cid-canceling-str': { status: 'CASCADE_RUN_STATUS_CANCELING', waitingSteps: [] },
        },
        indexes: {},
      },
    }),
  };
  const bridge = bridgeFactory.mountConvStateBridge({ root: env.win, doc: env.doc, hostStore: store });
  try {
    for (const id of ['cid-canceling', 'cid-canceling-str']) {
      const r = bridge.resolve(id);
      assert.equal(r.waiting, false, `${id} must NOT be waiting`);
      assert.equal(r.error, false, `${id} must NOT be error`);
      assert.equal(r.state, 'idle', `${id} must stay idle`);
    }
    // Ch17 isLiveAgentIdle & resolveWaitingState also never misclassify status=3
    const cancelingMgr = { peek: () => ({ getState: () => ({ status: 3, fullyIdle: false }) }) };
    assert.equal(partitionsHost.isLiveAgentIdle(cancelingMgr, 'cid-canceling'), false);
    const w3 = partitionsHost.resolveWaitingState({ status: 3, waitingSteps: [] }, null, 'cid-canceling');
    assert.equal(w3.waiting, false);
    assert.equal(w3.error, false);
  } finally {
    bridge.destroy();
  }
});

test('2. Cloud waitingSteps:[] 4-tier fusion: Fiber steps + active DOM cards (excluding readonly), persists after switch-away & suppresses fake status=2 spinner', () => {
  const env = createBridgeDom({ pathname: '/c/cloud-appr' });
  let summaries = {
    'cloud-appr': {
      cloud: true, status: 2, notFullyIdle: true, waitingSteps: [], stepCount: 0, latestExecutorTerminationReason: 0,
      lastModifiedTime: { seconds: 1700000100, nanos: 10 }, lastUserInputTime: { seconds: 1700000050, nanos: 0 },
    },
    'cloud-q': {
      cloud: true, status: 2, notFullyIdle: true, waitingSteps: [], stepCount: 0,
      lastModifiedTime: { seconds: 1700000200, nanos: 0 }, lastUserInputTime: { seconds: 1700000150, nanos: 0 },
    },
    'cloud-take': {
      cloud: true, status: 2, notFullyIdle: true, waitingSteps: [], stepCount: 0,
      lastModifiedTime: { seconds: 1700000300, nanos: 0 }, lastUserInputTime: { seconds: 1700000250, nanos: 0 },
    },
    'cloud-readonly': {
      cloud: true, status: 1, waitingSteps: [],
      lastModifiedTime: { seconds: 1700000400, nanos: 0 },
    },
    'parent-sub': {
      status: 1, waitingSteps: [],
    },
    'child-alive': {
      status: 1, killed: false, waitingSteps: [{ requestedInteraction: { interaction: { case: 'askQuestion' } } }],
    },
    'parent-killed-sub': {
      status: 1, waitingSteps: [],
    },
    'child-killed': {
      status: 1, killed: true, waitingSteps: [{ requestedInteraction: { interaction: { case: 'permission' } } }],
    },
    'bg-task': {
      status: 1, killed: false, notFullyIdle: true, hasRunningSubagents: false,
    },
    'unread-other': {
      status: 1, lastModifiedTime: { seconds: 1700000900, nanos: 0 }, annotations: { lastUserViewTime: { seconds: 1700000100, nanos: 0 } },
    },
  };
  const store = {
    getState: () => ({
      trajectorySummaries: {
        summaries,
        indexes: {
          byParent: { 'parent-sub': ['child-alive'], 'parent-killed-sub': ['child-killed'] },
        },
      },
      remoteCapacityErrors: { byConversation: {} },
    }),
  };

  // Mount conversation-view for cloud-appr with Fiber steps containing status=9 permission
  const convView = env.makeEl('div');
  convView.setAttribute('data-testid', 'conversation-view');
  convView.setAttribute('data-cascade-id', 'cloud-appr');
  convView.__reactFiber$test = {
    memoizedProps: {
      cascadeId: 'cloud-appr',
      steps: [
        { type: 'USER_INPUT', userInput: { text: 'deploy' } },
        { status: 9, requestedInteraction: { interaction: { case: 'runCommand' } }, toolName: 'run_command' },
      ],
    },
  };
  env.rootEl.appendChild(convView);

  const bridge = bridgeFactory.mountConvStateBridge({ root: env.win, doc: env.doc, hostStore: store });
  try {
    const rLive = bridge.resolve('cloud-appr');
    assert.equal(rLive.state, 'approval');
    assert.equal(rLive.waiting, true);
    assert.equal(rLive.waitingKind, 'approval');
    assert.equal(rLive.running, false, 'must suppress cloud status=2 fake spinner');

    // Switch conversation-view to cloud-q with active ask-question-header-icon (DOM card fallback)
    convView.setAttribute('data-cascade-id', 'cloud-q');
    convView.__reactFiber$test = { memoizedProps: { cascadeId: 'cloud-q', steps: [] } };
    const qIcon = env.makeEl('span');
    qIcon.setAttribute('data-testid', 'ask-question-header-icon');
    convView.appendChild(qIcon);
    bridge.scanNow();

    // cloud-appr is no longer open, yet cached state persists & STILL suppresses cloud status=2 spinner!
    const rAfterSwitch = bridge.resolve('cloud-appr');
    assert.equal(rAfterSwitch.state, 'approval');
    assert.equal(rAfterSwitch.waiting, true);
    assert.equal(rAfterSwitch.running, false);

    // cloud-q detected as question via active DOM card
    const rQ = bridge.resolve('cloud-q');
    assert.equal(rQ.state, 'question');
    assert.equal(rQ.waitingKind, 'question');
    assert.equal(rQ.running, false);

    // Switch to cloud-take with takeover card
    convView.removeChild(qIcon);
    convView.setAttribute('data-cascade-id', 'cloud-take');
    const takeCard = env.makeEl('div');
    takeCard.setAttribute('data-testid', 'interaction-takeover-card');
    convView.appendChild(takeCard);
    bridge.scanNow();
    assert.equal(bridge.resolve('cloud-take').state, 'takeover');
    assert.equal(bridge.resolve('cloud-take').running, false);

    // Switch to cloud-readonly with ask-question-header-icon INSIDE ask-question-entry-readonly -> MUST NOT be question!
    convView.removeChild(takeCard);
    convView.setAttribute('data-cascade-id', 'cloud-readonly');
    const readonlyWrap = env.makeEl('div');
    readonlyWrap.setAttribute('data-testid', 'ask-question-entry-readonly');
    const oldQIcon = env.makeEl('span');
    oldQIcon.setAttribute('data-testid', 'ask-question-header-icon');
    readonlyWrap.appendChild(oldQIcon);
    convView.appendChild(readonlyWrap);
    bridge.scanNow();
    const rReadonly = bridge.resolve('cloud-readonly');
    assert.equal(rReadonly.waiting, false, 'readonly historical question card must NOT trigger waiting');
    assert.equal(rReadonly.state, 'idle');

    // Subagent bubbling (alive child bubbles question; killed child does not bubble)
    assert.equal(bridge.resolve('parent-sub').state, 'question');
    assert.equal(bridge.resolve('parent-killed-sub').state, 'idle');

    // Background task vs running & unread (excluding active open session)
    assert.equal(bridge.resolve('bg-task').state, 'task');
    assert.equal(bridge.resolve('unread-other').state, 'unread');
  } finally {
    bridge.destroy();
  }
});

test('3. 4-way cache auto-invalidation (live clear, lastUserInputTime advance, lastModifiedTime advance, archived/killed) & 96-entry cap', () => {
  const env = createBridgeDom();
  const summaries = {
    'c-live-clear': { cloud: true, status: 2, waitingSteps: [], lastModifiedTime: { seconds: 1000, nanos: 0 }, lastUserInputTime: { seconds: 900, nanos: 0 } },
    'c-user-adv': { cloud: true, status: 2, waitingSteps: [], lastModifiedTime: { seconds: 1000, nanos: 0 }, lastUserInputTime: { seconds: 900, nanos: 0 } },
    'c-mod-adv': { cloud: true, status: 1, waitingSteps: [], lastModifiedTime: { seconds: 1000, nanos: 0 }, lastUserInputTime: { seconds: 900, nanos: 0 } },
    'c-arch': { cloud: true, status: 1, waitingSteps: [], lastModifiedTime: { seconds: 1000, nanos: 0 } },
  };
  const store = { getState: () => ({ trajectorySummaries: { summaries, indexes: {} } }) };
  const convView = env.makeEl('div');
  convView.setAttribute('data-testid', 'conversation-view');
  env.rootEl.appendChild(convView);

  const bridge = bridgeFactory.mountConvStateBridge({ root: env.win, doc: env.doc, hostStore: store });
  try {
    // Seed all 4 conversations into cache by opening each with a waiting step
    for (const cid of ['c-live-clear', 'c-user-adv', 'c-mod-adv', 'c-arch']) {
      convView.setAttribute('data-cascade-id', cid);
      convView.__reactFiber$test = {
        memoizedProps: { cascadeId: cid, steps: [{ status: 9, requestedInteraction: { interaction: { case: 'permission' } } }] },
      };
      bridge.scanNow();
      assert.equal(bridge.resolve(cid).state, 'approval');
    }
    // Navigate away from all 4
    convView.setAttribute('data-cascade-id', 'other-chat');
    convView.__reactFiber$test = { memoizedProps: { cascadeId: 'other-chat', steps: [] } };
    bridge.scanNow();
    assert.equal(bridge.getDebugState().cacheSize, 4);

    // (a) lastUserInputTime advances -> c-user-adv invalidates immediately (now falls back to status=2 running)
    summaries['c-user-adv'].lastUserInputTime = { seconds: 950, nanos: 0 };
    assert.equal(bridge.resolve('c-user-adv').waiting, false);
    assert.equal(bridge.resolve('c-user-adv').state, 'running');

    // (b) lastModifiedTime advances while closed -> c-mod-adv invalidates immediately
    summaries['c-mod-adv'].lastModifiedTime = { seconds: 1050, nanos: 0 };
    assert.equal(bridge.resolve('c-mod-adv').waiting, false);
    assert.equal(bridge.resolve('c-mod-adv').state, 'idle');

    // (c) archived -> c-arch invalidates immediately
    summaries['c-arch'].annotations = { archived: true };
    assert.equal(bridge.resolve('c-arch').waiting, false);

    // (d) return to c-live-clear with cleared steps (status=3 DONE) -> invalidates immediately
    summaries['c-live-clear'].status = 1;
    convView.setAttribute('data-cascade-id', 'c-live-clear');
    convView.__reactFiber$test = { memoizedProps: { cascadeId: 'c-live-clear', steps: [{ status: 3 }] } };
    bridge.scanNow();
    assert.equal(bridge.resolve('c-live-clear').waiting, false);
    assert.equal(bridge.resolve('c-live-clear').state, 'idle');
    assert.equal(bridge.getDebugState().cacheSize, 0);

    // (e) 96-entry cap enforcement
    for (let i = 0; i < 110; i++) {
      const id = `cap-${i}`;
      summaries[id] = { cloud: true, status: 1, waitingSteps: [], lastModifiedTime: { seconds: 2000 + i, nanos: 0 } };
      convView.setAttribute('data-cascade-id', id);
      convView.__reactFiber$test = { memoizedProps: { cascadeId: id, steps: [{ status: 9, requestedInteraction: { interaction: { case: 'permission' } } }] } };
      bridge.scanNow();
    }
    assert.ok(bridge.getDebugState().cacheSize <= 96, 'cache must stay bounded <= 96');
  } finally {
    bridge.destroy();
  }
});

test('4. Classic native sidebar missing-badge patch & lossless restore vs [TH-010] external theme zero-DOM guard', () => {
  const env = createBridgeDom({ themeId: 'classic' });
  const summaries = {
    'cloud-miss': { cloud: true, status: 2, waitingSteps: [{ requestedInteraction: { interaction: { case: 'askQuestion' } } }] },
    'local-native': { status: 1, waitingSteps: [{ requestedInteraction: { interaction: { case: 'permission' } } }] },
    'err-row': { status: 1, latestExecutorTerminationReason: 1 },
  };
  const store = { getState: () => ({ trajectorySummaries: { summaries, indexes: {} } }) };

  const fakeSpinner = env.makeEl('span');
  fakeSpinner.setAttribute('data-testid', 'status-loading-spinner');
  const missRow = makeSidebarRow(env.makeEl, 'cloud-miss', { statusChild: fakeSpinner });

  const nativeAttDot = env.makeEl('span');
  nativeAttDot.setAttribute('data-testid', 'attention-dot');
  const nativeRow = makeSidebarRow(env.makeEl, 'local-native', { statusChild: nativeAttDot });

  const idleTime = env.makeEl('span');
  idleTime.textContent = '2m';
  const errRow = makeSidebarRow(env.makeEl, 'err-row', { statusChild: idleTime });

  env.rootEl.appendChild(missRow.row);
  env.rootEl.appendChild(nativeRow.row);
  env.rootEl.appendChild(errRow.row);

  const bridge = bridgeFactory.mountConvStateBridge({ root: env.win, doc: env.doc, hostStore: store });
  try {
    // Classic mode injects style + missing badges, suppresses degraded sibling, and NEVER double-badges native attention-dot
    assert.ok(env.doc.getElementById(bridgeFactory.STYLE_ID), 'Classic mode must mount bridge style');
    assert.equal(missRow.row.getAttribute('data-ag-conv-state'), 'question');
    assert.equal(missRow.row.getAttribute('data-ag-conv-waiting-kind'), 'question');
    assert.equal(fakeSpinner.getAttribute('data-ag-cs-conv-suppressed'), '1');
    const qBadge = missRow.slot.querySelector('.ag-cs-conv-state-badge');
    assert.ok(qBadge && qBadge.getAttribute('data-state') === 'question' && qBadge.textContent === '?' && qBadge.getAttribute('data-ag-owned') === '1');

    assert.equal(nativeRow.row.getAttribute('data-ag-conv-state'), 'approval');
    assert.equal(nativeRow.slot.querySelector('.ag-cs-conv-state-badge'), null, 'must NOT double-inject badge when native attention-dot exists');

    const eBadge = errRow.slot.querySelector('.ag-cs-conv-state-badge');
    assert.ok(eBadge && eBadge.getAttribute('data-state') === 'error');
    assert.equal(idleTime.getAttribute('data-ag-cs-conv-suppressed'), '1');

    // Switching to external theme (Borealis) immediately strips Classic CSS, badges & suppression while keeping data-ag-conv-* attributes!
    env.html.setAttribute('data-ag-theme-id', 'borealis');
    bridge.scanNow();
    assert.equal(env.doc.getElementById(bridgeFactory.STYLE_ID), null, 'external theme must remove Classic CSS');
    assert.equal(env.doc.querySelectorAll('.ag-cs-conv-state-badge').length, 0, 'external theme must strip all Classic badges');
    assert.equal(fakeSpinner.getAttribute('data-ag-cs-conv-suppressed'), null, 'external theme must restore suppressed siblings');
    assert.equal(idleTime.getAttribute('data-ag-cs-conv-suppressed'), null);
    assert.equal(missRow.row.getAttribute('data-ag-conv-state'), 'question', 'external theme must still maintain data-ag-conv-state');
    assert.equal(missRow.row.getAttribute('data-ag-conv-waiting-kind'), 'question');

    // Switching back to Classic and resolving waiting state restores sibling cleanly
    env.html.setAttribute('data-ag-theme-id', 'classic');
    summaries['cloud-miss'].waitingSteps = [];
    summaries['cloud-miss'].status = 1;
    bridge.scanNow();
    assert.equal(missRow.row.getAttribute('data-ag-conv-state'), 'idle');
    assert.equal(missRow.row.getAttribute('data-ag-conv-waiting-kind'), null);
    assert.equal(missRow.slot.querySelector('.ag-cs-conv-state-badge'), null);
    assert.equal(fakeSpinner.getAttribute('data-ag-cs-conv-suppressed'), null);
  } finally {
    bridge.destroy();
  }
});

test('5. Ch17 projectPartitions renderSig/UI badges, Ch3 sidebarStudio question/error/unread rows, and Ch1 ui-runtime getLightweightActiveInfo', async () => {
  // (a) Ch17 buildPartitionsRenderSig responds to waitingKind & error changes
  const mkSigArgs = (convOverrides) => ({
    enabled: true,
    lang: 'en',
    nowLabel: 'now',
    state: { partitions: [{ id: 'p1', name: 'P1', collapsed: false }], expandedProjects: { j1: true } },
    activeCid: '',
    projects: [{ id: 'j1', name: 'Proj1' }],
    projectsByPart: new Map([['p1', [{ id: 'j1', name: 'Proj1' }]]]),
    convsByProject: new Map([['j1', [{ cascadeId: 'c1', title: 'Chat', pinned: false, unread: false, running: false, updatedAt: 1000, ...convOverrides }]]]),
    showAllConvsFor: new Set(),
    maxVisibleConvs: 8,
    formatRelativeTime: () => '1m',
  });
  const sigIdle = partitionsHost.buildPartitionsRenderSig(mkSigArgs({ waiting: false, waitingKind: '', error: false }));
  const sigAppr = partitionsHost.buildPartitionsRenderSig(mkSigArgs({ waiting: true, waitingKind: 'approval', error: false }));
  const sigQ = partitionsHost.buildPartitionsRenderSig(mkSigArgs({ waiting: true, waitingKind: 'question', error: false }));
  const sigErr = partitionsHost.buildPartitionsRenderSig(mkSigArgs({ waiting: false, waitingKind: '', error: true }));
  assert.notEqual(sigIdle, sigAppr);
  assert.notEqual(sigAppr, sigQ);
  assert.notEqual(sigIdle, sigErr);

  // (b) Ch17 partitionsUi.buildProjectBranch renders .ag-pp-wait (question/approval/takeover), .ag-pp-err, and data-ag-conv-state + external-theme yield CSS
  const env = createBridgeDom();
  const branch = partitionsUi.buildProjectBranch(env.doc, {
    proj: { id: 'j1', name: 'Proj1', projectIcon: 'cloud', remoteKind: 'cloud' },
    convs: [
      { cascadeId: 'c-q', title: 'Q', waiting: true, waitingKind: 'question', running: false, error: false, unread: false, pinned: false, updatedAt: Date.now() },
      { cascadeId: 'c-take', title: 'T', waiting: true, waitingKind: 'takeover', running: false, error: false, unread: false, pinned: false, updatedAt: Date.now() },
      { cascadeId: 'c-err', title: 'E', waiting: false, waitingKind: '', running: false, error: true, unread: false, pinned: false, updatedAt: Date.now() },
    ],
    expanded: true,
    activeCid: '',
    showAll: true,
    labels: { projectOptions: 'Opt', newConvInProject: 'New', emptyConvs: 'Empty', now: 'now', archiveConv: 'Arch', moreOptions: 'More', showMore: 'More', showLess: 'Less' },
    onToggleExpand() {},
    onProjectOptions() {},
    onNewConv() {},
    onOpenConv() {},
    onToggleShowAll() {},
  });
  const qWrap = branch.querySelector('.ag-pp-cw[data-cascade-id="c-q"]');
  const qBtn = qWrap?.querySelector('.ag-prism-part-conv-row');
  assert.equal(qWrap?.getAttribute('data-ag-conv-state'), 'question');
  assert.equal(qWrap?.getAttribute('data-ag-conv-waiting-kind'), 'question');
  assert.equal(qBtn?.getAttribute('data-ag-conv-state'), 'question');
  assert.equal(qBtn?.querySelector('.ag-pp-wait[data-kind="question"]')?.textContent, '?');

  const takeBtn = branch.querySelector('.ag-prism-part-conv-row[data-cascade-id="c-take"]');
  assert.equal(takeBtn?.getAttribute('data-ag-conv-state'), 'takeover');
  assert.ok(takeBtn?.querySelector('.ag-pp-wait[data-kind="takeover"]'));

  const errBtn = branch.querySelector('.ag-prism-part-conv-row[data-cascade-id="c-err"]');
  assert.equal(errBtn?.getAttribute('data-ag-conv-state'), 'error');
  assert.ok(errBtn?.querySelector('.ag-pp-err'));
  assert.ok(
    partitionsUi.PARTITIONS_CSS.includes('html[data-ag-theme-id]:not([data-ag-theme-id="classic"])') &&
      partitionsUi.PARTITIONS_CSS.includes('.ag-pp-wait') &&
      partitionsUi.PARTITIONS_CSS.includes('.ag-pp-err') &&
      partitionsUi.PARTITIONS_CSS.includes('display:none')
  );

  // (c) Ch17 createHostBridge reads __agPrismConvStateBridge & subscribes/unsubscribes ag-prism:conv-state-change
  let hostChangeCalls = 0;
  const mockStore = {
    getState: () => ({
      trajectorySummaries: {
        summaries: { 'c-cloud': { cloud: true, status: 2, waitingSteps: [], trajectoryMetadata: { projectId: 'j1' }, lastModifiedTime: { seconds: 1700000100 } } },
        indexes: {},
      },
    }),
  };
  env.win.__agPrismConvStateBridge = {
    __v: 1,
    resolve: (cid) => (cid === 'c-cloud' ? { cascadeId: cid, state: 'question', waiting: true, waitingKind: 'question', running: false, task: false, error: false, unread: false } : null),
  };
  const hostBridge = partitionsHost.createHostBridge({
    doc: env.doc, win: env.win, hostStore: mockStore, onHostChange: () => { hostChangeCalls += 1; },
  });
  const byProj = hostBridge.readConversationsByProject([{ id: 'j1', pathKeys: [] }], 'Untitled');
  const cloudItem = byProj.get('j1')[0];
  assert.equal(cloudItem.waiting, true);
  assert.equal(cloudItem.waitingKind, 'question');
  assert.equal(cloudItem.running, false, 'Ch17 must force running=false when bridge reports waiting');
  assert.equal(cloudItem.convState, 'question');
  env.win.dispatchEvent(new env.win.CustomEvent('ag-prism:conv-state-change', { detail: { cascadeId: 'c-cloud', state: 'idle', waitingKind: '' } }));
  assert.ok(hostChangeCalls >= 1, 'Ch17 must react to ag-prism:conv-state-change');
  const callsBeforeDispose = hostChangeCalls;
  hostBridge.dispose();
  env.win.dispatchEvent(new env.win.CustomEvent('ag-prism:conv-state-change', { detail: { cascadeId: 'c-cloud', state: 'error', waitingKind: '' } }));
  assert.equal(hostChangeCalls, callsBeforeDispose, 'Ch17 dispose() must unsubscribe ag-prism:conv-state-change');

  // (d) Ch3 sidebar-client live VM mount: sync-catalog + actual Chat sidebar DOM rendering for question / error / unread / CANCELING
  const sbSrc = readSidebarClientSource(ROOT);
  const sbEnv = createBridgeDom();
  const nav = sbEnv.makeEl('div');
  nav.setAttribute('role', 'navigation');
  nav.setAttribute('aria-label', 'Sidebar');
  const nativeList = sbEnv.makeEl('div');
  nativeList.setAttribute('data-testid', 'conversation-list-sidebar');
  nav.appendChild(nativeList);
  sbEnv.rootEl.appendChild(nav);
  sbEnv.rootEl.__reactFiber$sb = {
    tag: 10,
    memoizedProps: {
      value: {
        store: {
          getState: () => ({
            trajectorySummaries: {
              summaries: {
                'sb-q': { summary: 'Question Chat', status: 2, waitingSteps: [], lastModifiedTime: Date.now() },
                'sb-err': { summary: 'Error Chat', status: 1, latestExecutorTerminationReason: 1, lastModifiedTime: Date.now() - 10 },
                'sb-unr': { summary: 'Unread Chat', status: 1, annotations: { markedAsUnread: true }, lastModifiedTime: Date.now() - 20 },
                'sb-cancel': { summary: 'Canceling Chat', status: 3, waitingSteps: [], lastModifiedTime: Date.now() - 30 },
              },
              indexes: {},
            },
            models: { visibleModelConfigs: [] },
          }),
          subscribe: () => () => {},
        },
      },
    },
  };
  const syncedCatalogs = [];
  const chatSnap = {
    activeMode: 'chat',
    currentView: '/',
    catalogHealth: 'ready',
    capabilities: { projectPermissions: true, perCascadeIsolation: true },
    chatSidebar: {
      knowledge: {
        rootItems: [
          { cascadeId: 'sb-q', title: 'Question Chat', status: 'blocked', placement: { kind: 'knowledge' } },
          { cascadeId: 'sb-err', title: 'Error Chat', status: 'error', placement: { kind: 'knowledge' } },
          { cascadeId: 'sb-unr', title: 'Unread Chat', status: 'idle', placement: { kind: 'knowledge' } },
          { cascadeId: 'sb-cancel', title: 'Canceling Chat', status: 'idle', placement: { kind: 'knowledge' } },
        ],
        folders: [],
      },
      spark: { projects: [] },
      archived: { items: [], totalCount: 0 },
    },
  };
  const sbBridgeMap = {
    'sb-q': { cascadeId: 'sb-q', state: 'question', waiting: true, waitingKind: 'question', running: false, task: false, error: false, unread: false },
    'sb-err': { cascadeId: 'sb-err', state: 'error', waiting: false, waitingKind: '', running: false, task: false, error: true, unread: false },
    'sb-unr': { cascadeId: 'sb-unr', state: 'unread', waiting: false, waitingKind: '', running: false, task: false, error: false, unread: true },
    'sb-cancel': { cascadeId: 'sb-cancel', state: 'idle', waiting: false, waitingKind: '', running: false, task: false, error: false, unread: false },
  };
  const sbCtxObj = {
    window: null,
    globalThis: null,
    document: sbEnv.doc,
    navigator: { language: 'en' },
    location: sbEnv.win.location,
    addEventListener: sbEnv.win.addEventListener,
    removeEventListener: sbEnv.win.removeEventListener,
    dispatchEvent: sbEnv.win.dispatchEvent,
    MutationObserver: class { observe() {} disconnect() {} },
    setTimeout,
    clearTimeout,
    requestAnimationFrame: (fn) => setTimeout(fn, 0),
    cancelAnimationFrame: (id) => clearTimeout(id),
    CustomEvent: sbEnv.win.CustomEvent,
    __agPrism: { getState: () => ({ cfg: { sidebarStudio: 'on', language: 'en' } }) },
    __agPrismConvStateBridge: {
      __v: 1,
      resolve: (cid) => sbBridgeMap[cid] || null,
      get: (cid) => sbBridgeMap[cid] || null,
    },
    __agPrismSidebarBridge: {
      isOnline: () => true,
      call: async (req) => {
        if (req?.action === 'sync-catalog' && Array.isArray(req.payload?.catalog?.items)) syncedCatalogs.push(req.payload.catalog.items);
        return { ok: true, snapshot: chatSnap };
      },
    },
  };
  sbCtxObj.window = sbCtxObj;
  sbCtxObj.globalThis = sbCtxObj;
  vm.runInNewContext(sbSrc, sbCtxObj);
  await new Promise((r) => setTimeout(r, 150));
  try {
    assert.ok(syncedCatalogs.length > 0, 'Ch3 must sync catalog');
    const latestCat = new Map(syncedCatalogs[syncedCatalogs.length - 1].map((x) => [x.cascadeId, x]));
    assert.equal(latestCat.get('sb-q')?.status, 'blocked');
    assert.equal(latestCat.get('sb-q')?.waitingKind, 'question');
    assert.equal(latestCat.get('sb-err')?.status, 'error');
    assert.equal(latestCat.get('sb-unr')?.unread, true);
    assert.equal(latestCat.get('sb-cancel')?.status, 'idle', 'Ch3 must keep CANCELING=3 idle');

    const rowQ = sbEnv.doc.querySelector('.ag-prism-sb-row[data-cascade-id="sb-q"]');
    const rowErr = sbEnv.doc.querySelector('.ag-prism-sb-row[data-cascade-id="sb-err"]');
    const rowUnr = sbEnv.doc.querySelector('.ag-prism-sb-row[data-cascade-id="sb-unr"]');
    assert.equal(rowQ?.getAttribute('data-ag-conv-state'), 'question');
    assert.equal(rowQ?.getAttribute('data-ag-conv-waiting-kind'), 'question');
    assert.equal(rowQ?.querySelector('.ag-prism-sb-amber.ag-prism-sb-q')?.textContent, '?');
    assert.equal(rowErr?.getAttribute('data-ag-conv-state'), 'error');
    assert.ok(rowErr?.querySelector('.ag-prism-sb-err'));
    assert.equal(rowUnr?.getAttribute('data-ag-conv-state'), 'unread');
    assert.ok(rowUnr?.querySelector('.ag-prism-sb-unread'));
  } finally {
    sbCtxObj.__agPrismSidebar?.destroy?.();
  }

  // (e) Ch1 ui-runtime.js getLightweightActiveInfo fixes status===3 bug & honors bridge waiting/error
  const uiRuntimeSrc = readUiRuntimeSource();
  assert.equal(uiRuntimeSrc.includes('sum?.status === 3'), false, 'ui-runtime.js must NOT treat CascadeRunStatus=3 CANCELING as error');
  assert.ok(uiRuntimeSrc.includes('latestExecutorTerminationReason'), 'ui-runtime.js must check latestExecutorTerminationReason');
  assert.ok(uiRuntimeSrc.includes('__agPrismConvStateBridge'), 'ui-runtime.js must consult __agPrismConvStateBridge');
});

test('6. Ch26 compiled mount + HOST_PERF_REMOVE_EXPRESSION zero-residue teardown & source hygiene', () => {
  const bridgeSrc = fs.readFileSync(path.join(ROOT, 'src', 'runtime', 'conv-state-bridge.js'), 'utf8');
  assert.equal(bridgeSrc.charCodeAt(0) === 0xfeff, false, '0 UTF-8 BOM');
  assert.equal(bridgeSrc.includes('\r\n'), false, '0 CRLF');
  assert.equal(/innerHTML|outerHTML|insertAdjacentHTML/.test(bridgeSrc), false, '0 innerHTML sinks');
  assert.equal(bridgeSrc.includes(':has('), false, '0 :has(');
  assert.equal(/\bfetch\s*\(|XMLHttpRequest|GetCascadeTrajectory/.test(bridgeSrc), false, '0 RPC/network polling');
  assert.ok(bridgeSrc.split('\n').length <= 800, '<= 800 lines');
  assert.ok(Buffer.byteLength(bridgeSrc, 'utf8') <= 40960, '<= 40 KB');

  const env = createBridgeDom({ themeId: 'classic' });
  const spinner = env.makeEl('span');
  spinner.setAttribute('data-testid', 'status-loading-spinner');
  const row = makeSidebarRow(env.makeEl, 'c-vm-1', { statusChild: spinner });
  env.rootEl.appendChild(row.row);
  // Expose Redux store on #root Fiber for Ch26 auto-discovery
  const mockStore = {
    getState: () => ({
      trajectorySummaries: {
        summaries: { 'c-vm-1': { status: 2, waitingSteps: [{ requestedInteraction: { interaction: { case: 'permission' } } }] } },
        indexes: {},
      },
    }),
    subscribe: () => () => {},
  };
  env.rootEl.__reactContainer$vm = { current: { memoizedProps: { value: { store: mockStore } } } };

  const ctxObj = {
    window: env.win,
    document: env.doc,
    setTimeout,
    clearTimeout,
    requestAnimationFrame: (fn) => setTimeout(() => fn(Date.now()), 16),
    cancelAnimationFrame: (id) => clearTimeout(id),
    performance: { now: () => Date.now() },
    CSS: env.win.CSS,
    CustomEvent: env.win.CustomEvent,
    navigator: { userAgent: 'Chrome' },
  };
  ctxObj.globalThis = ctxObj;
  ctxObj.self = ctxObj;
  ctxObj.top = ctxObj;
  env.win.top = env.win;
  env.win.self = env.win;
  const ctx = vm.createContext(ctxObj);

  const ch26Expr = cdp.buildHostPerfChannel(cdp.DEFAULT_CONFIG, { noDiskCache: true });
  const mountRes = vm.runInContext(ch26Expr, ctx);
  assert.equal(mountRes.ok, true);
  assert.ok(env.win.__agPrismConvStateBridge && env.win.__agPrismConvStateBridge.__v === 1);
  assert.equal(row.row.getAttribute('data-ag-conv-state'), 'approval');
  assert.equal(row.row.getAttribute('data-ag-conv-waiting-kind'), 'approval');
  assert.ok(row.slot.querySelector('.ag-cs-conv-state-badge[data-state="approval"]'));
  assert.equal(spinner.getAttribute('data-ag-cs-conv-suppressed'), '1');
  assert.ok(env.doc.getElementById('ag-prism-conv-state-css'));

  // Run HOST_PERF_REMOVE_EXPRESSION -> 0 residue across globals, style, badges, suppressed attrs & data-ag-conv-* attrs
  const rmRes = vm.runInContext(cdp.HOST_PERF_REMOVE_EXPRESSION, ctx);
  assert.equal(rmRes.ok, true);
  assert.equal(env.win.__agPrismConvStateBridge, undefined);
  assert.equal(env.win.__agPrismConvStateBridgeFactory, undefined);
  assert.equal(ctxObj.__agPrismConvStateBridge, undefined);
  assert.equal(env.doc.getElementById('ag-prism-conv-state-css'), null);
  assert.equal(env.doc.querySelectorAll('.ag-cs-conv-state-badge').length, 0);
  assert.equal(spinner.getAttribute('data-ag-cs-conv-suppressed'), null);
  assert.equal(row.row.getAttribute('data-ag-conv-state'), null);
  assert.equal(row.row.getAttribute('data-ag-conv-waiting-kind'), null);
});

test('7. Audit P1 regressions: P1-1 no title false-positive, P1-2 O(1) 130-row hot path, P1-3 cloud first-frame hydration preserves cache', () => {
  // P1-1: Ch17 .ag-prism-part-conv-row & native row without .agy-row-status must NEVER misclassify titles containing trigger words
  const env1 = createBridgeDom({ themeId: 'classic' });
  const ch17Row1 = env1.makeEl('button');
  ch17Row1.className = 'ag-prism-part-conv-row agy-sidebar-row';
  ch17Row1.setAttribute('data-cascade-id', 'title-lock');
  const tSpan1 = env1.makeEl('span');
  tSpan1.className = 'ag-prism-part-conv-title';
  tSpan1.setAttribute('title', 'Fix terminal lock & permission waiting shield');
  ch17Row1.appendChild(tSpan1);

  const ch17Row2 = env1.makeEl('button');
  ch17Row2.className = 'ag-prism-part-conv-row agy-sidebar-row';
  ch17Row2.setAttribute('data-cascade-id', 'title-ask');
  const tSpan2 = env1.makeEl('span');
  tSpan2.className = 'ag-prism-part-conv-title';
  tSpan2.setAttribute('title', 'Ask question about takeover');
  ch17Row2.appendChild(tSpan2);

  const nativeNoSlot = env1.makeEl('div');
  nativeNoSlot.setAttribute('data-testid', 'conversation-row-sidebar');
  nativeNoSlot.setAttribute('data-cascade-id', 'native-noslot');
  const nTitle = env1.makeEl('span');
  nTitle.setAttribute('title', 'Ask question approval terminal lock');
  nativeNoSlot.appendChild(nTitle);

  env1.rootEl.appendChild(ch17Row1);
  env1.rootEl.appendChild(ch17Row2);
  env1.rootEl.appendChild(nativeNoSlot);

  const store1 = {
    getState: () => ({
      trajectorySummaries: {
        summaries: {
          'title-lock': { status: 1, waitingSteps: [] },
          'title-ask': { status: 2, waitingSteps: [] },
          'native-noslot': { status: 1, waitingSteps: [] },
        },
        indexes: {},
      },
    }),
  };
  const b1 = bridgeFactory.mountConvStateBridge({ root: env1.win, doc: env1.doc, hostStore: store1 });
  try {
    assert.equal(ch17Row1.getAttribute('data-ag-conv-state'), 'idle', 'Ch17 title "Fix terminal lock" must stay idle');
    assert.equal(ch17Row2.getAttribute('data-ag-conv-state'), 'running', 'Ch17 title "Ask question" must stay running');
    assert.equal(nativeNoSlot.getAttribute('data-ag-conv-state'), 'idle', 'Native row without .agy-row-status must not scan title');
    assert.equal(b1.resolve('title-lock', undefined, ch17Row1).waiting, false);
    assert.equal(b1.resolve('title-ask', undefined, ch17Row2).state, 'running');
  } finally {
    b1.destroy();
  }

  // P1-2: Missing agentMgr + 130 consecutive resolve() calls must NOT re-run 6000-node probe BFS, open-view Fiber BFS, or Redux pool scan
  const env2 = createBridgeDom();
  const summaries130 = {};
  for (let i = 0; i < 130; i++) summaries130[`c-${i}`] = { status: 1, waitingSteps: [] };
  const turnsQueries = { 'getTurns("c-0")': { data: { steps: [{ status: 3 }] } } };
  const store2 = {
    getState: () => ({
      trajectorySummaries: { summaries: summaries130, indexes: {} },
      turnsApi: { queries: turnsQueries },
    }),
  };
  const cv2 = env2.makeEl('div');
  cv2.setAttribute('data-testid', 'conversation-view');
  cv2.setAttribute('data-cascade-id', 'c-0');
  cv2.__reactFiber$p12 = { memoizedProps: { cascadeId: 'c-0', steps: [{ status: 3 }] } };
  env2.rootEl.appendChild(cv2);
  env2.rootEl.__reactContainer$p12 = { current: { memoizedProps: { value: { store: store2 } } } };

  const b2 = bridgeFactory.mountConvStateBridge({ root: env2.win, doc: env2.doc });
  try {
    const dbgBefore = b2.getDebugState();
    assert.equal(dbgBefore.probeCount, 1);
    assert.equal(dbgBefore.fiberWalkCount, 1);
    for (let i = 0; i < 130; i++) {
      assert.equal(b2.resolve(`c-${i}`).state, 'idle');
    }
    const dbgAfter = b2.getDebugState();
    assert.equal(dbgAfter.probeCount, 1, 'probeHost must respect cooldown when agentMgr is absent');
    assert.equal(dbgAfter.fiberWalkCount, 1, '130 resolve() calls must reuse open-view TTL with 0 repeated Fiber BFS');
    assert.ok(dbgAfter.poolScanCount <= 1, '130 resolve() calls with unchanged Redux pool refs must scan pool at most once');
  } finally {
    b2.destroy();
  }

  // P1-3: Reopening cloud conversation before Fiber steps hydrate (steps=null / steps=[]) must NOT wipe cached waiting state
  const env3 = createBridgeDom();
  const summaries3 = {
    'cloud-hyd': {
      cloud: true, status: 2, notFullyIdle: true, waitingSteps: [],
      lastModifiedTime: { seconds: 3000, nanos: 0 }, lastUserInputTime: { seconds: 2900, nanos: 0 },
    },
  };
  const store3 = { getState: () => ({ trajectorySummaries: { summaries: summaries3, indexes: {} } }) };
  const cv3 = env3.makeEl('div');
  cv3.setAttribute('data-testid', 'conversation-view');
  cv3.setAttribute('data-cascade-id', 'cloud-hyd');
  cv3.__reactFiber$p13 = {
    memoizedProps: {
      cascadeId: 'cloud-hyd',
      steps: [{ status: 9, requestedInteraction: { interaction: { case: 'runCommand' } }, toolName: 'run_command' }],
    },
  };
  env3.rootEl.appendChild(cv3);

  const b3 = bridgeFactory.mountConvStateBridge({ root: env3.win, doc: env3.doc, hostStore: store3 });
  try {
    assert.equal(b3.resolve('cloud-hyd').state, 'approval');
    // Switch away
    cv3.setAttribute('data-cascade-id', 'other-chat');
    cv3.__reactFiber$p13 = { memoizedProps: { cascadeId: 'other-chat', steps: [{ status: 3 }] } };
    b3.scanNow();
    assert.equal(b3.resolve('cloud-hyd').state, 'approval');

    // Reopen cloud-hyd on first frame: steps not yet hydrated (null) -> cache MUST survive!
    cv3.setAttribute('data-cascade-id', 'cloud-hyd');
    cv3.__reactFiber$p13 = { memoizedProps: { cascadeId: 'cloud-hyd', steps: null } };
    b3.scanNow();
    const midNull = b3.resolve('cloud-hyd');
    assert.equal(midNull.state, 'approval', 'unhydrated steps=null must NOT wipe cached cloud waiting state');
    assert.equal(midNull.running, false);
    assert.equal(b3.getDebugState().cacheSize, 1);

    // Still hydrating with empty steps=[] -> cache MUST still survive!
    cv3.__reactFiber$p13 = { memoizedProps: { cascadeId: 'cloud-hyd', steps: [] } };
    b3.scanNow();
    assert.equal(b3.resolve('cloud-hyd').state, 'approval', 'unhydrated steps=[] must NOT wipe cached cloud waiting state');

    // Once steps hydrate with DONE (status=3) -> cache immediately clears!
    summaries3['cloud-hyd'].status = 1;
    summaries3['cloud-hyd'].notFullyIdle = false;
    cv3.__reactFiber$p13 = { memoizedProps: { cascadeId: 'cloud-hyd', steps: [{ status: 3 }] } };
    b3.scanNow();
    assert.equal(b3.resolve('cloud-hyd').state, 'idle');
    assert.equal(b3.getDebugState().cacheSize, 0);
  } finally {
    b3.destroy();
  }
});

test('8. [TH-014] 4-item hardening: hidden-node skip + decorative aria-hidden pass-through, clearedWait shield, mounted verifiedClear, obsStatus/viewMs invalidation, BigInt & row try/catch', () => {
  const addNativeRow = (env, cid) => { const r = makeSidebarRow(env.makeEl, cid); env.rootEl.appendChild(r.row); return r; };
  // (a) inspectNativeRowDom skips [data-ag-br-status-replaced="1"] / [hidden] / display:none / visibility:hidden,
  //     NEVER skips decorative aria-hidden="true" (real 2.43.1 cloud row c785f967), and partitionsHost matches!
  const env1 = createBridgeDom({ themeId: 'classic' });
  const rowCloud = addNativeRow(env1, 'c785f967');
  const cloudDot = env1.makeEl('span');
  cloudDot.setAttribute('data-testid', 'attention-dot');
  cloudDot.setAttribute('aria-hidden', 'true');
  rowCloud.slot.appendChild(cloudDot);

  const rowReplaced = addNativeRow(env1, 'br-replaced');
  const brDot = env1.makeEl('span');
  brDot.setAttribute('data-testid', 'attention-dot');
  brDot.setAttribute('data-ag-br-status-replaced', '1');
  brDot.style = { display: 'none', getPropertyValue: (k) => (k === 'display' ? 'none' : '') };
  rowReplaced.slot.appendChild(brDot);

  const rowHidden = addNativeRow(env1, 'dom-hidden');
  const hidDot = env1.makeEl('span');
  hidDot.setAttribute('data-testid', 'attention-dot');
  hidDot.hidden = true;
  hidDot.setAttribute('hidden', '');
  rowHidden.slot.appendChild(hidDot);

  const rowVisHidden = addNativeRow(env1, 'vis-hidden');
  const vhWrap = env1.makeEl('span');
  vhWrap.style = { visibility: 'hidden' };
  const vhDot = env1.makeEl('span');
  vhDot.setAttribute('data-testid', 'attention-dot');
  vhWrap.appendChild(vhDot);
  rowVisHidden.slot.appendChild(vhWrap);

  const store1 = {
    getState: () => ({
      trajectorySummaries: {
        summaries: {
          c785f967: { status: 1, waitingSteps: [] },
          'br-replaced': { status: 1, waitingSteps: [] },
          'dom-hidden': { status: 1, waitingSteps: [] },
          'vis-hidden': { status: 1, waitingSteps: [] },
        },
        indexes: {},
      },
    }),
  };
  const b1 = bridgeFactory.mountConvStateBridge({ root: env1.win, doc: env1.doc, hostStore: store1 });
  try {
    assert.equal(b1.resolve('c785f967', undefined, rowCloud.row).state, 'approval', 'decorative aria-hidden="true" attention-dot MUST pass through');
    assert.equal(b1.resolve('br-replaced', undefined, rowReplaced.row).state, 'idle', 'Borealis data-ag-br-status-replaced="1" dot must be ignored');
    assert.equal(b1.resolve('dom-hidden', undefined, rowHidden.row).state, 'idle', '[hidden] dot must be ignored');
    assert.equal(b1.resolve('vis-hidden', undefined, rowVisHidden.row).state, 'idle', 'visibility:hidden ancestor dot must be ignored');
    assert.equal(partitionsHost.resolveWaitingState({ status: 1, waitingSteps: [] }, rowCloud.row, 'c785f967').waiting, true);
    assert.equal(partitionsHost.resolveWaitingState({ status: 1, waitingSteps: [] }, rowReplaced.row, 'br-replaced').waiting, false);
    assert.equal(partitionsHost.resolveWaitingState({ status: 1, waitingSteps: [] }, rowHidden.row, 'dom-hidden').waiting, false);
  } finally {
    b1.destroy();
  }

  // (b) Relaxed verifiedClear clears non-`-card` runCommand on mounted content + clearedWaitByCid shield blocks stale DOM relapse until timestamp advances
  const env2 = createBridgeDom({ themeId: 'borealis' });
  const rowLock = addNativeRow(env2, 'cloud-run-cmd');
  const staleDot = env2.makeEl('span');
  staleDot.setAttribute('data-testid', 'attention-dot');
  staleDot.setAttribute('aria-hidden', 'true');
  rowLock.slot.appendChild(staleDot);

  const summaries2 = {
    'cloud-run-cmd': {
      status: 2, waitingSteps: [],
      lastModifiedTime: { seconds: 1700001000n, nanos: 0n },
      lastUserInputTime: { seconds: 1700000900n, nanos: 0n },
    },
  };
  const store2 = { getState: () => ({ trajectorySummaries: { summaries: summaries2, indexes: {} } }) };
  const cv2 = env2.makeEl('div');
  cv2.setAttribute('data-testid', 'conversation-view');
  cv2.setAttribute('data-cascade-id', 'cloud-run-cmd');
  cv2.__reactFiber$t8 = {
    memoizedProps: {
      cascadeId: 'cloud-run-cmd',
      steps: [{ status: 9, requestedInteraction: { interaction: { case: 'runCommand' } }, toolName: 'runCommand' }],
    },
  };
  env2.rootEl.appendChild(cv2);

  const b2 = bridgeFactory.mountConvStateBridge({ root: env2.win, doc: env2.doc, hostStore: store2 });
  try {
    assert.equal(b2.resolve('cloud-run-cmd').state, 'approval');
    // User approves runCommand; Fiber steps unavailable (null) but real mounted step DOM exists with 0 waiting cards -> verifiedClear MUST clear!
    summaries2['cloud-run-cmd'].status = 1;
    cv2.__reactFiber$t8 = { memoizedProps: { cascadeId: 'cloud-run-cmd', steps: null } };
    const stepEl = env2.makeEl('div');
    stepEl.setAttribute('data-step-index', '0');
    cv2.appendChild(stepEl);
    b2.scanNow();
    assert.equal(b2.resolve('cloud-run-cmd').state, 'idle', 'mounted content with 0 cards must clear non-card runCommand waiting cache');
    assert.equal(b2.getDebugState().cacheSize, 0);

    // Switch away while timestamps stay unchanged & stale sidebar attention-dot lingers -> clearedWaitByCid shield prevents relapse!
    cv2.setAttribute('data-cascade-id', 'other-cid');
    b2.scanNow();
    assert.equal(b2.resolve('cloud-run-cmd', undefined, rowLock.row).state, 'idle', 'clearedWaitByCid shield must block stale DOM dot relapse');

    // When lastModifiedTime advances (BigInt!), shield automatically releases so a fresh waiting dot is detected again
    summaries2['cloud-run-cmd'].lastModifiedTime = { seconds: 1700002000n, nanos: 0n };
    assert.equal(b2.resolve('cloud-run-cmd', undefined, rowLock.row).state, 'approval', 'timestamp advance must lift clearedWaitByCid shield');
  } finally {
    b2.destroy();
  }

  // (c) obsStatus 2->1 and lastUserViewTime > observedAt + 1500 invalidate stale cache across reload
  const env3 = createBridgeDom();
  const baseObs = Date.now() - 10_000;
  env3.win.sessionStorage.setItem('ag-prism:conv-state-cache.v1', JSON.stringify([
    { cid: 'settled-2to1', state: 'approval', waitingKind: 'approval', toolName: 'runCommand', modKey: '500:0', userKey: '400:0', observedAt: baseObs, obsStatus: 2 },
    { cid: 'viewed-later', state: 'question', waitingKind: 'question', toolName: 'ask_question', modKey: '500:0', userKey: '400:0', observedAt: baseObs, obsStatus: 1 },
  ]));
  const store3 = {
    getState: () => ({
      trajectorySummaries: {
        summaries: {
          'settled-2to1': { status: 1, waitingSteps: [], lastModifiedTime: { seconds: 500n, nanos: 0n }, lastUserInputTime: { seconds: 400n, nanos: 0n } },
          'viewed-later': {
            status: 1, waitingSteps: [], lastModifiedTime: { seconds: 500n, nanos: 0n }, lastUserInputTime: { seconds: 400n, nanos: 0n },
            annotations: { lastUserViewTime: { seconds: BigInt(Math.floor((baseObs + 5000) / 1000)), nanos: 0n } },
          },
        },
        indexes: {},
      },
    }),
  };
  const b3 = bridgeFactory.mountConvStateBridge({ root: env3.win, doc: env3.doc, hostStore: store3 });
  try {
    assert.equal(b3.resolve('settled-2to1').state, 'idle', 'obsStatus 2->1 transition must invalidate stale waiting cache');
    assert.equal(b3.resolve('viewed-later').state, 'idle', 'lastUserViewTime > observedAt+1500 must invalidate stale waiting cache');
  } finally {
    b3.destroy();
  }

  // (d) scanNow per-row try/catch isolation & BigInt timestamps/counts safety
  const env4 = createBridgeDom({ themeId: 'classic' });
  const badRow = addNativeRow(env4, 'bad-row');
  const goodRow = addNativeRow(env4, 'good-bigint');
  const summaries4 = {
    'good-bigint': {
      status: 1, openCardCount: 0n, backgroundTaskCount: 2n,
      lastModifiedTime: { seconds: 1700009000n, nanos: 250000000n },
      lastUserInputTime: 1700008000n,
    },
  };
  Object.defineProperty(summaries4, 'bad-row', {
    enumerable: true,
    get() { throw new Error('simulated corrupt summary getter'); },
  });
  const store4 = {
    getState: () => ({
      trajectorySummaries: { summaries: summaries4, indexes: {} },
    }),
  };
  const b4 = bridgeFactory.mountConvStateBridge({ root: env4.win, doc: env4.doc, hostStore: store4 });
  try {
    assert.doesNotThrow(() => b4.scanNow());
    assert.equal(goodRow.row.getAttribute('data-ag-conv-state'), 'task', 'corrupt prior row must not break subsequent row scan or BigInt handling');
  } finally {
    b4.destroy();
  }
});
