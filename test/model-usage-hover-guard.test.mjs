import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const require = createRequire(import.meta.url);
const upstreamLib = require(path.join(ROOT, 'vendor', 'effort-slider', 'upstream-client.js'));

class FakePointerEvent {
  constructor(type, init = {}) {
    this.type = type;
    this.kind = 'pointer';
    this._stopped = false;
    this.defaultPrevented = false;
    Object.assign(this, init);
  }
  preventDefault() { this.defaultPrevented = true; }
  stopPropagation() { this._stopped = true; }
  stopImmediatePropagation() { this._stopped = true; }
}

class FakeMouseEvent extends FakePointerEvent {
  constructor(type, init = {}) {
    super(type, init);
    this.kind = 'mouse';
  }
}

function createDomEnv() {
  const docListeners = new Map();
  const makeNode = (tag, { attrs = {}, text = '', className = '', rect = null } = {}) => {
    const attrMap = new Map(Object.entries(attrs));
    const listeners = new Map();
    const node = {
      nodeType: 1,
      tagName: tag.toUpperCase(),
      className,
      children: [],
      parentElement: null,
      parentNode: null,
      isConnected: true,
      _text: text,
      style: {
        setProperty(k, v) { node.style[k] = v; },
        removeProperty(k) { delete node.style[k]; },
      },
      classList: {
        add(c) { if (!node.className.split(/\s+/).includes(c)) node.className = (node.className + ' ' + c).trim(); },
        remove(c) { node.className = node.className.split(/\s+/).filter((x) => x && x !== c).join(' '); },
        toggle(c, on) { const has = node.classList.contains(c); const next = on === undefined ? !has : !!on; if (next) node.classList.add(c); else node.classList.remove(c); return next; },
        contains(c) { return node.className.split(/\s+/).includes(c); },
      },
      get textContent() {
        return node._text + node.children.map((c) => c.textContent).join('');
      },
      set textContent(v) { node._text = String(v); node.children = []; },
      getAttribute(k) { return attrMap.has(k) ? attrMap.get(k) : null; },
      setAttribute(k, v) { attrMap.set(k, String(v)); },
      removeAttribute(k) { attrMap.delete(k); },
      hasAttribute(k) { return attrMap.has(k); },
      getBoundingClientRect() { return rect || { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 }; },
      appendChild(c) { c.parentElement = node; c.parentNode = node; node.children.push(c); return c; },
      removeChild(c) { node.children = node.children.filter((x) => x !== c); c.parentElement = c.parentNode = null; return c; },
      remove() { if (node.parentNode) node.parentNode.removeChild(node); node.isConnected = false; },
      contains(target) {
        for (let cur = target; cur; cur = cur.parentElement) if (cur === node) return true;
        return false;
      },
      matches(sel) {
        return sel.split(',').some((part) => {
          const s = part.trim();
          if (!s) return false;
          if (s.startsWith('.')) return node.classList.contains(s.slice(1));
          const m = /^\[([^=\]]+)(?:="([^"]*)")?\]$/.exec(s);
          if (m) return m[2] === undefined ? node.hasAttribute(m[1]) : node.getAttribute(m[1]) === m[2];
          if (/^\[role\^="menuitem"\]$/.test(s)) return String(node.getAttribute('role') || '').startsWith('menuitem');
          if (/^[a-z]+$/i.test(s)) return node.tagName.toLowerCase() === s.toLowerCase();
          return false;
        });
      },
      closest(sel) {
        for (let cur = node; cur; cur = cur.parentElement) if (cur.matches?.(sel)) return cur;
        return null;
      },
      querySelectorAll(sel) {
        const out = [];
        const walk = (n) => {
          for (const c of n.children) {
            if (c.matches(sel)) out.push(c);
            walk(c);
          }
        };
        walk(node);
        return out;
      },
      querySelector(sel) { return node.querySelectorAll(sel)[0] || null; },
      addEventListener(type, fn, cap = false) {
        const key = `${type}|${cap ? 1 : 0}`;
        if (!listeners.has(key)) listeners.set(key, []);
        listeners.get(key).push(fn);
      },
      removeEventListener(type, fn, cap = false) {
        const key = `${type}|${cap ? 1 : 0}`;
        if (listeners.has(key)) listeners.set(key, listeners.get(key).filter((f) => f !== fn));
      },
      dispatchEvent(ev) {
        if (!ev.target) ev.target = node;
        const chain = [];
        for (let cur = node; cur; cur = cur.parentElement) chain.unshift(cur);
        // Document capture
        for (const fn of [...(docListeners.get(`${ev.type}|1`) || [])]) {
          if (ev._stopped) break;
          fn.call(doc, ev);
        }
        // Ancestor capture
        for (const el of chain) {
          if (ev._stopped) break;
          for (const fn of [...(el._listeners.get(`${ev.type}|1`) || [])]) {
            if (ev._stopped) break;
            fn.call(el, ev);
          }
        }
        // Target & bubble
        for (let i = chain.length - 1; i >= 0; i--) {
          if (ev._stopped) break;
          const el = chain[i];
          if (i < chain.length - 1 && !ev.bubbles) break;
          for (const fn of [...(el._listeners.get(`${ev.type}|0`) || [])]) {
            if (ev._stopped) break;
            fn.call(el, ev);
          }
        }
        return !ev.defaultPrevented;
      },
      _listeners: listeners,
    };
    return node;
  };

  const html = makeNode('html');
  const body = makeNode('body');
  html.appendChild(body);
  const doc = {
    documentElement: html,
    body,
    createElement: (tag) => makeNode(tag),
    querySelector: (sel) => html.querySelector(sel),
    querySelectorAll: (sel) => html.querySelectorAll(sel),
    getElementById: (id) => html.querySelectorAll('div').find((n) => n.getAttribute('id') === id) || null,
    addEventListener(type, fn, cap = false) {
      const key = `${type}|${cap ? 1 : 0}`;
      if (!docListeners.has(key)) docListeners.set(key, []);
      docListeners.get(key).push(fn);
    },
    removeEventListener(type, fn, cap = false) {
      const key = `${type}|${cap ? 1 : 0}`;
      if (docListeners.has(key)) docListeners.set(key, docListeners.get(key).filter((f) => f !== fn));
    },
    dispatchEvent(ev) {
      for (const fn of [...(docListeners.get(`${ev.type}|1`) || [])]) fn.call(doc, ev);
      for (const fn of [...(docListeners.get(`${ev.type}|0`) || [])]) fn.call(doc, ev);
      return true;
    },
    _docListeners: docListeners,
  };

  class MockMO {
    constructor(cb) { this.cb = cb; }
    observe() {}
    disconnect() {}
  }

  const win = {
    document: doc,
    PointerEvent: FakePointerEvent,
    MouseEvent: FakeMouseEvent,
    MutationObserver: MockMO,
    requestAnimationFrame: (cb) => setTimeout(() => cb(Date.now()), 0),
    cancelAnimationFrame: (id) => clearTimeout(id),
    getComputedStyle: () => ({}),
  };

  return { doc, win, body, makeNode };
}

test('W11-U1: View Usage hover uses 150ms intent delay, stays open inside trigger+popup+bridge, and cleanly closes on exit without sticking over model list', async () => {
  const { doc, win, body, makeNode } = createDomEnv();
  const neonHigh = { label: 'Gemini 4 Neon (High)', modelId: 'gemini-4-neon-high', value: 1532 };
  const neonMed = { label: 'Gemini 4 Neon (Medium)', modelId: 'gemini-4-neon-medium', value: 1533 };
  const selectorCtx = {
    effortIndex: new Map([['gemini-4-neon', new Map([['medium', neonMed], ['high', neonHigh]])]]),
    modelOptions: [neonMed, neonHigh],
    selectedModel: neonHigh,
  };

  const triggerBtn = makeNode('button', { attrs: { 'data-testid': 'model-selector-trigger' }, text: 'Gemini 4 Neon High' });
  body.appendChild(triggerBtn);

  const panel = makeNode('div', {
    attrs: { 'data-testid': 'model-selector-panel', role: 'menu' },
    className: 'agy-overlay',
    rect: { left: 700, top: 760, right: 1050, bottom: 1100, width: 350, height: 340 },
  });
  const modelRow = makeNode('div', {
    attrs: { role: 'menuitem', 'data-testid': 'model-selector-effort-group-row' },
    className: 'agy-overlay-item',
    rect: { left: 710, top: 780, right: 1040, bottom: 816, width: 330, height: 36 },
  });
  modelRow.appendChild(makeNode('span', { attrs: { 'data-testid': 'model-selector-effort-group', 'data-model-base': 'Gemini 4 Neon' }, text: 'Gemini 4 Neon' }));
  panel.appendChild(modelRow);

  const viewUsageRow = makeNode('div', {
    attrs: { role: 'menuitem', 'data-testid': 'model-selector-view-usage', 'aria-haspopup': 'menu', 'aria-controls': 'usage-pop-1' },
    className: 'agy-overlay-item',
    text: 'View Usage',
    rect: { left: 710, top: 1050, right: 1040, bottom: 1086, width: 330, height: 36 },
  });
  panel.appendChild(viewUsageRow);
  body.appendChild(panel);

  // Attach React fiber so upstream-client mounts on panel
  panel.__reactFiber$test = {
    memoizedProps: { value: selectorCtx },
    return: { memoizedProps: { value: { setModelConfigByLabelForConversation() {} } }, return: null },
  };

  const usagePop = makeNode('div', {
    attrs: { id: 'usage-pop-1', role: 'menu', 'data-side': 'top', 'data-nested': '' },
    className: 'agy-overlay',
    text: 'Usage Weekly limit 65% left',
    rect: { left: 742, top: 828, right: 1046, bottom: 1040, width: 304, height: 212 },
  });

  const triggerEvents = [];
  const popEvents = [];
  let popupOpen = false;
  viewUsageRow.addEventListener('pointerenter', () => {
    triggerEvents.push('enter');
    popupOpen = true;
    viewUsageRow.setAttribute('aria-expanded', 'true');
    viewUsageRow.setAttribute('data-popup-open', '');
    if (!usagePop.parentNode) {
      usagePop.isConnected = true;
      body.appendChild(usagePop);
    }
  });
  viewUsageRow.addEventListener('pointerleave', () => {
    triggerEvents.push('leave');
    popupOpen = false;
    viewUsageRow.setAttribute('aria-expanded', 'false');
    viewUsageRow.removeAttribute('data-popup-open');
    if (usagePop.parentNode) usagePop.remove();
  });
  usagePop.addEventListener('pointerleave', () => {
    popEvents.push('leave');
  });

  const agObs = upstreamLib.installAntigravityObserver({ document: doc, window: win, MutationObserver: win.MutationObserver });

  // 1) Fast pass-through (< 150ms) cancels timer and does NOT open usage popup
  viewUsageRow.dispatchEvent(new FakePointerEvent('pointerenter', { clientX: 800, clientY: 1068, pointerId: 1, pointerType: 'mouse' }));
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(popupOpen, false, 'Must hold popup before 150ms hover intent delay');
  viewUsageRow.dispatchEvent(new FakePointerEvent('pointerout', { bubbles: true, clientX: 800, clientY: 800, relatedTarget: modelRow }));
  modelRow.dispatchEvent(new FakePointerEvent('pointerenter', { clientX: 800, clientY: 800 }));
  await new Promise((r) => setTimeout(r, 140));
  assert.equal(popupOpen, false, 'Fast swipe off View Usage before 150ms must cancel popup completely');
  assert.equal(triggerEvents.length, 0);

  // 2) Dwelling >= 150ms opens usage popup in original place
  viewUsageRow.dispatchEvent(new FakePointerEvent('pointerenter', { clientX: 800, clientY: 1068, pointerId: 1, pointerType: 'mouse' }));
  await new Promise((r) => setTimeout(r, 185));
  assert.equal(popupOpen, true, 'Dwelling >= 150ms on View Usage must open popup');
  assert.equal(triggerEvents.includes('enter'), true);

  // 3) Moving across narrow gap bridge (y=1044 between pop bottom 1040 and trigger top 1050) and into popup keeps it open
  doc.dispatchEvent(new FakePointerEvent('pointermove', { clientX: 820, clientY: 1044, target: panel }));
  assert.equal(popupOpen, true, 'Moving across narrow bridge gap between trigger and popup must keep popup open');
  doc.dispatchEvent(new FakePointerEvent('pointermove', { clientX: 860, clientY: 920, target: usagePop }));
  assert.equal(popupOpen, true, 'Hovering inside Usage popup must keep popup open');

  // 4) Moving onto exposed model row above popup (y=795 < 828) immediately dismisses Usage popup without closing model panel
  modelRow.dispatchEvent(new FakePointerEvent('pointermove', { bubbles: true, clientX: 820, clientY: 795 }));
  assert.equal(popupOpen, false, 'Moving onto exposed model row outside trigger+popup must close Usage popup immediately');
  assert.equal(triggerEvents.includes('leave'), true, 'Must dispatch pointerleave to View Usage trigger');
  assert.equal(popEvents.includes('leave'), true, 'Must dispatch pointerleave to Usage popup');
  assert.equal(panel.isConnected, true, 'Parent model dropdown must remain open');

  // 5) Re-open and leave horizontally outside menu -> closes immediately and detaches doc listeners cleanly
  viewUsageRow.dispatchEvent(new FakePointerEvent('pointerenter', { clientX: 800, clientY: 1068, pointerId: 1, pointerType: 'mouse' }));
  await new Promise((r) => setTimeout(r, 185));
  assert.equal(popupOpen, true);
  doc.dispatchEvent(new FakePointerEvent('pointermove', { clientX: 400, clientY: 900, target: body }));
  assert.equal(popupOpen, false, 'Moving pointer outside menu horizontally must dismiss Usage popup');
  assert.equal((doc._docListeners.get('pointermove|1') || []).length, 0, 'Doc pointermove tracker must detach immediately after close');

  agObs.stop();
  assert.equal((doc._docListeners.get('pointermove|1') || []).length, 0, 'Teardown must leave 0 doc pointermove listeners');
});

test('W11-U1 regression: survives Base UI async open delay with pointer jitter, closes deterministically via Fiber store.setOpen on all exits, kills delayed ghost pops, and adopts externally opened usage menus', async () => {
  const { doc, win, body, makeNode } = createDomEnv();
  const neonHigh = { label: 'Gemini 4 Neon (High)', modelId: 'gemini-4-neon-high', value: 1532 };
  const neonMed = { label: 'Gemini 4 Neon (Medium)', modelId: 'gemini-4-neon-medium', value: 1533 };
  let outerClosed = 0;
  const selectorCtx = {
    effortIndex: new Map([['gemini-4-neon', new Map([['medium', neonMed], ['high', neonHigh]])]]),
    modelOptions: [neonMed, neonHigh],
    selectedModel: neonHigh,
    setIsOpen() { outerClosed += 1; },
  };

  const triggerBtn = makeNode('button', { attrs: { 'data-testid': 'model-selector-trigger' }, text: 'Gemini 4 Neon High' });
  body.appendChild(triggerBtn);

  const shell = makeNode('div', { attrs: { role: 'menu' }, className: 'agy-overlay' });
  const panel = makeNode('div', {
    attrs: { 'data-testid': 'model-selector-panel', role: 'menu' },
    className: 'agy-overlay',
    rect: { left: 756, top: 650, right: 1108, bottom: 970, width: 352, height: 320 },
  });
  const modelRow = makeNode('div', {
    attrs: { role: 'menuitem', 'data-testid': 'model-selector-effort-group-row' },
    className: 'agy-overlay-item',
    rect: { left: 760, top: 680, right: 1100, bottom: 716, width: 340, height: 36 },
  });
  modelRow.appendChild(makeNode('span', { attrs: { 'data-testid': 'model-selector-effort-group', 'data-model-base': 'Gemini 4 Neon' }, text: 'Gemini 4 Neon' }));
  panel.appendChild(modelRow);

  const viewUsageRow = makeNode('div', {
    attrs: { role: 'menuitem', 'data-testid': 'model-selector-view-usage', 'aria-haspopup': 'menu', 'aria-expanded': 'false' },
    className: 'agy-overlay-item',
    text: '查看用量明细',
    rect: { left: 756, top: 943, right: 1108, bottom: 973, width: 352, height: 30 },
  });
  panel.appendChild(viewUsageRow);
  shell.appendChild(panel);
  body.appendChild(shell);

  panel.__reactFiber$test = {
    memoizedProps: { value: selectorCtx },
    return: { memoizedProps: { value: { setModelConfigByLabelForConversation() {} } }, return: null },
  };

  const usagePop = makeNode('div', {
    attrs: { id: 'usage-async-1', role: 'menu', 'data-side': 'top', 'data-nested': '' },
    className: 'agy-overlay',
    text: 'Usage Weekly limit 65% left',
    rect: { left: 800, top: 712, right: 1104, bottom: 925, width: 304, height: 213 },
  });

  const storeSetOpenCalls = [];
  let popupOpen = false;
  let delayedOpenTimer = null;
  const openPopupNow = () => {
    popupOpen = true;
    viewUsageRow.setAttribute('aria-expanded', 'true');
    viewUsageRow.setAttribute('aria-controls', 'usage-async-1');
    shell.style.pointerEvents = 'none';
    if (!usagePop.parentNode) {
      usagePop.isConnected = true;
      // Mirror live Antigravity v2.38+ Base UI: Usage submenu portal mounts INSIDE model-selector-panel!
      panel.appendChild(usagePop);
    }
  };
  const submenuStore = {
    state: { open: false, floatingParentNodeId: ':root-menu:' },
    setOpen(open, details) {
      storeSetOpenCalls.push({ open, reason: details?.reason });
      submenuStore.state.open = !!open;
      if (open === false) {
        if (delayedOpenTimer) { clearTimeout(delayedOpenTimer); delayedOpenTimer = null; }
        popupOpen = false;
        viewUsageRow.setAttribute('aria-expanded', 'false');
        viewUsageRow.removeAttribute('aria-controls');
        if (usagePop.parentNode) usagePop.remove();
      }
    },
  };
  const sharedFiber = {
    memoizedProps: { value: { store: submenuStore } },
    return: { memoizedProps: { modelOptions: selectorCtx.modelOptions, setIsOpen: selectorCtx.setIsOpen }, return: null },
  };
  usagePop.__reactFiber$pop = sharedFiber;
  viewUsageRow.__reactFiber$trig = sharedFiber;

  // Simulate real Base UI: pointerenter starts an async 90ms open timer (NOT synchronous!),
  // and synthetic pointerleave alone does NOT close it (simulating Base UI safePolygon/stickIfOpen).
  viewUsageRow.addEventListener('pointerenter', () => {
    if (delayedOpenTimer) clearTimeout(delayedOpenTimer);
    delayedOpenTimer = setTimeout(() => {
      delayedOpenTimer = null;
      submenuStore.state.open = true;
      openPopupNow();
    }, 90);
  });

  const agObs = upstreamLib.installAntigravityObserver({ document: doc, window: win, MutationObserver: win.MutationObserver });

  // Case 1: Hover View Usage >=150ms, jitter 2px DURING Base UI's 90ms async open delay,
  // verify tracker does NOT self-destruct, move into popup, then exit left blank -> closes immediately via store.setOpen(false)
  viewUsageRow.dispatchEvent(new FakePointerEvent('pointerenter', { clientX: 900, clientY: 958, pointerId: 1, pointerType: 'mouse' }));
  await new Promise((r) => setTimeout(r, 175)); // _emitUsg fired at 150ms; Base UI still opening (+90ms = 240ms)
  assert.equal(popupOpen, false, 'Simulates Base UI async open not yet mounted 25ms after _emitUsg');
  // Pointer jitter on trigger during open grace window (previously killed tracker via rstUsg()!)
  doc.dispatchEvent(new FakePointerEvent('pointermove', { clientX: 903, clientY: 958, target: viewUsageRow }));
  assert.equal((doc._docListeners.get('pointermove|1') || []).length > 0, true, 'Doc tracker must stay alive during Base UI async open grace window');
  await new Promise((r) => setTimeout(r, 95)); // Base UI finishes opening
  assert.equal(popupOpen, true, 'Base UI async open completes cleanly');

  // Move across 18px vertical gap into popup -> stays open
  doc.dispatchEvent(new FakePointerEvent('pointermove', { clientX: 920, clientY: 934, target: panel }));
  assert.equal(popupOpen, true, 'Bridge between trigger and popup keeps popup open');
  doc.dispatchEvent(new FakePointerEvent('pointermove', { clientX: 920, clientY: 820, target: usagePop }));
  assert.equal(popupOpen, true, 'Hovering inside usage popup keeps popup open');

  // Jump outside left blank area -> must close IMMEDIATELY via Fiber store.setOpen(false), NOT hang on Base UI safePolygon!
  doc.dispatchEvent(new FakePointerEvent('pointermove', { clientX: 520, clientY: 820, target: body }));
  await Promise.resolve();
  assert.equal(popupOpen, false, 'Exiting popup to blank area must close immediately via Fiber store.setOpen(false)');
  assert.equal(storeSetOpenCalls.length, 1);
  assert.equal(storeSetOpenCalls[0].open, false);
  assert.equal(outerClosed, 0, 'Closing Usage submenu must never close parent model selector');
  assert.equal(shell.style.pointerEvents, '', 'Parent inert pointer-events lock must be released');
  assert.equal((doc._docListeners.get('pointermove|1') || []).length, 0, 'Doc listeners must detach immediately after close');

  // Case 2: Leave trigger right AFTER _emitUsg fired (during Base UI async open window) -> cancels pending open and kills any delayed ghost pop
  viewUsageRow.dispatchEvent(new FakePointerEvent('pointerenter', { clientX: 900, clientY: 958, pointerId: 1, pointerType: 'mouse' }));
  await new Promise((r) => setTimeout(r, 175)); // _emitUsg fired; Base UI async timer pending
  doc.dispatchEvent(new FakePointerEvent('pointermove', { clientX: 500, clientY: 958, target: body }));
  await new Promise((r) => setTimeout(r, 130));
  assert.equal(popupOpen, false, 'Leaving trigger during Base UI async open delay must cancel/prevent ghost popup');
  // Simulate stubborn delayed Base UI timer STILL popping open 150ms after leaving during grace window -> syncOpen immediately kills ghost!
  openPopupNow();
  agObs.rescan();
  assert.equal(popupOpen, false, 'Stubborn delayed ghost popup mounting right after leaving during grace window must be killed immediately by syncOpen');

  // Case 3: Externally opened Usage popup (with no pending ghost-kill) is adopted on rescan and closes on exit or iframe/window blur
  openPopupNow();
  agObs.rescan();
  assert.equal(popupOpen, true, 'Legitimate externally opened Usage popup must stay open until pointer exits');
  assert.equal((doc._docListeners.get('pointermove|1') || []).length > 0, true, 'syncOpen must attach doc tracker for externally opened Usage popup');
  doc.dispatchEvent(new FakeMouseEvent('mouseout', { relatedTarget: null }));
  assert.equal(popupOpen, false, 'Document mouseout with null relatedTarget (leaving window / entering iframe) must dismiss Usage popup immediately');
  assert.equal((doc._docListeners.get('pointermove|1') || []).length, 0, 'Doc listeners must detach after mouseout close');

  agObs.stop();
  assert.equal((doc._docListeners.get('pointermove|1') || []).length, 0, 'Teardown leaves 0 doc listeners');
});

test('Orchestrator L2 submenu guard: keeps native hover unblocked, stays open inside L2 & on click, kills drive-by ghost opens, and deterministically closes via Fiber store.setOpen on move to sibling rows/slider/outside without closing parent panel', async () => {
  const { doc, win, body, makeNode } = createDomEnv();
  const neonHigh = { label: 'Gemini 4 Neon (High)', modelId: 'gemini-4-neon-high', value: 1532 };
  const neonMed = { label: 'Gemini 4 Neon (Medium)', modelId: 'gemini-4-neon-medium', value: 1533 };
  const claudeMed = { label: 'Claude Opus 5.5 (Medium)', modelId: 'claude-opus-55-med', value: 1601 };
  const orchOpt = { label: 'Orchestrator', modelId: 'orchestrator', value: 9000 };
  let outerClosed = 0;
  const selectorCtx = {
    effortIndex: new Map([
      ['gemini-4-neon', new Map([['medium', neonMed], ['high', neonHigh]])],
      ['claude-opus-5-5', new Map([['medium', claudeMed]])],
    ]),
    orchPlanners: [neonMed, neonHigh, claudeMed],
    orchPick: { select() {} },
    modelOptions: [orchOpt, neonMed, neonHigh, claudeMed],
    selectedModel: orchOpt,
    setIsOpen() { outerClosed += 1; },
  };

  const triggerBtn = makeNode('button', { attrs: { 'data-testid': 'model-selector-trigger' }, text: 'Orchestrator' });
  body.appendChild(triggerBtn);

  const shell = makeNode('div', { attrs: { role: 'menu' }, className: 'agy-overlay' });
  const panel = makeNode('div', {
    attrs: { 'data-testid': 'model-selector-panel', role: 'menu' },
    className: 'agy-overlay',
    rect: { left: 759, top: 740, right: 1110, bottom: 980, width: 351, height: 240 },
  });
  const orchRow = makeNode('div', {
    attrs: { id: 'base-ui-orch-1', role: 'menuitem', 'data-testid': 'model-selector-orchestrator', 'aria-haspopup': 'menu', 'aria-expanded': 'false' },
    className: 'agy-overlay-item',
    text: 'Orchestrator Gemini 4 Neon Extra High',
    rect: { left: 759, top: 766, right: 1110, bottom: 796, width: 351, height: 30 },
  });
  const claudeRow = makeNode('div', {
    attrs: { role: 'menuitem', 'data-testid': 'model-selector-effort-group-row' },
    className: 'agy-overlay-item',
    rect: { left: 759, top: 796, right: 1110, bottom: 826, width: 351, height: 30 },
  });
  claudeRow.appendChild(makeNode('span', { attrs: { 'data-testid': 'model-selector-effort-group', 'data-model-base': 'Claude Opus 5.5' }, text: 'Claude Opus 5.5' }));
  panel.appendChild(orchRow);
  panel.appendChild(claudeRow);
  shell.appendChild(panel);
  body.appendChild(shell);

  panel.__reactFiber$test = {
    memoizedProps: { value: selectorCtx },
    return: { memoizedProps: { value: { setModelConfigByLabelForConversation() {} } }, return: null },
  };

  // Mirror exact live Antigravity v2.38+ L2 menu geometry (mounted inside panel, overlapping right side of Claude row)
  const l2Pop = makeNode('div', {
    attrs: { id: 'orch-l2-pop', role: 'menu', 'aria-labelledby': 'base-ui-orch-1', 'data-nested': '', 'data-ag-cs-orch-l2': '1' },
    className: 'agy-overlay',
    rect: { left: 906, top: 794, right: 1112, bottom: 898, width: 206, height: 104 },
  });
  const l2NeonRow = makeNode('div', {
    attrs: { role: 'menuitem', 'data-testid': 'orchestrator-picker-row', 'data-ces-orch-row': '1', 'aria-haspopup': 'menu' },
    className: 'agy-overlay-item',
    text: 'Gemini 4 Neon Medium',
    rect: { left: 910, top: 798, right: 1108, bottom: 828, width: 198, height: 30 },
  });
  l2Pop.appendChild(l2NeonRow);

  const storeCalls = [];
  let l2Open = false;
  let asyncOpenTimer = null;
  const openL2Now = () => {
    l2Open = true;
    orchRow.setAttribute('aria-expanded', 'true');
    orchRow.setAttribute('aria-controls', 'orch-l2-pop');
    orchRow.setAttribute('data-popup-open', '');
    shell.style.pointerEvents = 'none';
    panel.setAttribute('data-base-ui-inert', '');
    if (!l2Pop.parentNode) {
      l2Pop.isConnected = true;
      panel.appendChild(l2Pop);
    }
  };
  const l2Store = {
    state: { open: false, floatingParentNodeId: ':root-menu:' },
    setOpen(open, details) {
      storeCalls.push({ open, reason: details?.reason });
      l2Store.state.open = !!open;
      if (open === false) {
        if (asyncOpenTimer) { clearTimeout(asyncOpenTimer); asyncOpenTimer = null; }
        l2Open = false;
        orchRow.setAttribute('aria-expanded', 'false');
        orchRow.removeAttribute('aria-controls');
        orchRow.removeAttribute('data-popup-open');
        if (l2Pop.parentNode) l2Pop.remove();
      }
    },
  };
  const sharedL2Fiber = {
    memoizedProps: { value: { store: l2Store } },
    return: { memoizedProps: { modelOptions: selectorCtx.modelOptions, setIsOpen: selectorCtx.setIsOpen }, return: null },
  };
  l2Pop.__reactFiber$l2 = sharedL2Fiber;
  orchRow.__reactFiber$orch = sharedL2Fiber;

  // Mirror real Base UI: native pointerenter arrives unblocked and opens after brief async delay,
  // while synthetic pointerleave alone does NOT close it (simulating stuck safePolygon).
  let nativeHoverSeen = 0;
  orchRow.addEventListener('pointerenter', () => {
    nativeHoverSeen += 1;
    if (asyncOpenTimer) clearTimeout(asyncOpenTimer);
    asyncOpenTimer = setTimeout(() => {
      asyncOpenTimer = null;
      l2Store.state.open = true;
      openL2Now();
    }, 55);
  });

  const agObs = upstreamLib.installAntigravityObserver({ document: doc, window: win, MutationObserver: win.MutationObserver });

  // 1) Fast drive-by swipe off Orchestrator cancels pending Base UI open & kills delayed ghost popup
  orchRow.dispatchEvent(new FakePointerEvent('pointerenter', { clientX: 840, clientY: 780, pointerId: 1, pointerType: 'mouse' }));
  assert.equal(nativeHoverSeen, 1, 'Orchestrator native pointerenter must remain unblocked');
  await new Promise((r) => setTimeout(r, 20));
  claudeRow.dispatchEvent(new FakePointerEvent('pointermove', { bubbles: true, clientX: 820, clientY: 810 }));
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(l2Open, false, 'Fast swipe off Orchestrator onto sibling row must cancel pending L2 open');
  // Even if a stubborn delayed Base UI timer pops open right after leaving, syncOpen kills it immediately
  openL2Now();
  agObs.rescan();
  assert.equal(l2Open, false, 'Delayed ghost L2 mount right after fast swipe must be killed immediately by syncOpen');

  // 2) Dwelling on Orchestrator opens L2; moving into L2 & clicking L2 row keeps L2 open
  storeCalls.length = 0;
  orchRow.dispatchEvent(new FakePointerEvent('pointerenter', { clientX: 940, clientY: 780, pointerId: 1, pointerType: 'mouse' }));
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(l2Open, true, 'Dwelling on Orchestrator must open L2 submenu');
  doc.dispatchEvent(new FakePointerEvent('pointermove', { clientX: 960, clientY: 810, target: l2NeonRow }));
  assert.equal(l2Open, true, 'Hovering inside L2 picker row must keep L2 open');
  doc.dispatchEvent(new FakePointerEvent('pointerdown', { clientX: 960, clientY: 810, target: l2NeonRow }));
  assert.equal(l2Open, true, 'Clicking inside L2 picker row must not prematurely dismiss L2');

  // 3) Moving onto exposed sibling Claude effort-group row (left of L2) immediately closes L2 via Fiber store.setOpen(false)
  claudeRow.dispatchEvent(new FakePointerEvent('pointermove', { bubbles: true, clientX: 820, clientY: 810 }));
  await Promise.resolve();
  assert.equal(l2Open, false, 'Moving to sibling Claude row must immediately close Orchestrator L2');
  assert.equal(storeCalls.length, 1);
  assert.equal(storeCalls[0].open, false);
  assert.equal(outerClosed, 0, 'Closing Orchestrator L2 must never close parent model selector');
  assert.equal(shell.style.pointerEvents, '', 'Parent pointer-events lock must be released');
  assert.equal(panel.hasAttribute('data-base-ui-inert'), false, 'Parent data-base-ui-inert must be cleared');

  // 4) Re-open L2 and move completely outside panel -> closes immediately & detaches doc listeners
  orchRow.dispatchEvent(new FakePointerEvent('pointerenter', { clientX: 940, clientY: 780, pointerId: 1, pointerType: 'mouse' }));
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(l2Open, true);
  doc.dispatchEvent(new FakePointerEvent('pointermove', { clientX: 20, clientY: 20, target: body }));
  await Promise.resolve();
  assert.equal(l2Open, false, 'Moving outside panel to blank area must close Orchestrator L2 immediately');
  assert.equal((doc._docListeners.get('pointermove|1') || []).length, 0, 'Doc listeners must detach after close');

  // 5) Externally opened L2 adopted via rescan closes cleanly on window blur / mouseout
  openL2Now();
  agObs.rescan();
  assert.equal(l2Open, true);
  doc.dispatchEvent(new FakeMouseEvent('mouseout', { relatedTarget: null }));
  assert.equal(l2Open, false, 'Leaving window must dismiss adopted Orchestrator L2');

  agObs.stop();
  assert.equal((doc._docListeners.get('pointermove|1') || []).length, 0, 'Teardown leaves 0 doc listeners');
});

test('Agent selector submenu (主智能体): 150ms hover guard blocks drive-by highlight/open, click opens immediately, and entering slider / clicking track / hovering model row closes submenu and clears stale focus & parent activeIndex', async () => {
  const { doc, win, body, makeNode } = createDomEnv();
  doc.activeElement = null;
  const neonHigh = { label: 'Gemini 4 Neon (High)', modelId: 'gemini-4-neon-high', value: 1532 };
  const neonMed = { label: 'Gemini 4 Neon (Medium)', modelId: 'gemini-4-neon-medium', value: 1533 };
  let outerClosed = 0;
  const selectorCtx = {
    effortIndex: new Map([['gemini-4-neon', new Map([['medium', neonMed], ['high', neonHigh]])]]),
    modelOptions: [neonMed, neonHigh],
    selectedModel: neonHigh,
    setIsOpen() { outerClosed += 1; },
  };

  const triggerBtn = makeNode('button', { attrs: { 'data-testid': 'model-selector-trigger' }, text: 'Gemini 4 Neon High' });
  body.appendChild(triggerBtn);

  const shell = makeNode('div', { attrs: { role: 'menu', tabindex: '-1' }, className: 'agy-overlay' });
  const panel = makeNode('div', {
    attrs: { 'data-testid': 'model-selector-panel', role: 'menu' },
    className: 'agy-overlay',
    rect: { left: 700, top: 680, right: 1050, bottom: 1040, width: 350, height: 360 },
  });
  const modelList = makeNode('div');
  const modelRow = makeNode('div', {
    attrs: { role: 'menuitem', 'data-testid': 'model-selector-effort-group-row' },
    className: 'agy-overlay-item',
    rect: { left: 710, top: 700, right: 1040, bottom: 736, width: 330, height: 36 },
  });
  modelRow.appendChild(makeNode('span', { attrs: { 'data-testid': 'model-selector-effort-group', 'data-model-base': 'Gemini 4 Neon' }, text: 'Gemini 4 Neon' }));
  modelList.appendChild(modelRow);
  panel.appendChild(modelList);

  const viewUsageRow = makeNode('div', {
    attrs: { role: 'menuitem', 'data-testid': 'model-selector-view-usage', 'aria-haspopup': 'menu', 'aria-expanded': 'false' },
    className: 'agy-overlay-item',
    text: '查看用量',
    rect: { left: 710, top: 960, right: 1040, bottom: 990, width: 330, height: 30 },
  });
  panel.appendChild(viewUsageRow);

  const agentRow = makeNode('div', {
    attrs: { id: 'base-ui-agent-1', role: 'menuitem', 'data-testid': 'agent-selector-submenu', 'aria-haspopup': 'menu', 'aria-expanded': 'false' },
    className: 'agy-overlay-item',
    rect: { left: 710, top: 1000, right: 1040, bottom: 1030, width: 330, height: 30 },
  });
  const agentLabel = makeNode('span', { attrs: { 'data-testid': 'agent-selector-label' }, text: '主智能体' });
  agentRow.appendChild(agentLabel);
  panel.appendChild(agentRow);

  shell.appendChild(panel);
  body.appendChild(shell);

  panel.__reactFiber$test = {
    memoizedProps: { value: selectorCtx },
    return: { memoizedProps: { value: { setModelConfigByLabelForConversation() {} } }, return: null },
  };

  const agentPop = makeNode('div', {
    attrs: { id: 'agent-pop-1', role: 'menu', 'aria-labelledby': 'base-ui-agent-1', 'data-nested': '', 'data-side': 'right' },
    className: 'agy-overlay',
    rect: { left: 1054, top: 940, right: 1270, bottom: 1036, width: 216, height: 96 },
  });
  agentPop.appendChild(makeNode('span', { attrs: { 'data-testid': 'agent-selector-option' }, text: '主智能体' }));

  const parentMenuStore = {
    state: { activeIndex: null, floatingParentNodeId: null },
    set(key, val) {
      this.state[key] = val;
      if (key === 'activeIndex' && val === null) agentRow.removeAttribute('data-highlighted');
    },
  };
  let agentOpen = false;
  const subStoreCalls = [];
  const agentSubStore = {
    state: { open: false, floatingParentNodeId: ':root-menu:' },
    setOpen(open, details) {
      subStoreCalls.push({ open, reason: details?.reason });
      this.state.open = !!open;
      if (!open) {
        agentOpen = false;
        agentRow.setAttribute('aria-expanded', 'false');
        agentRow.removeAttribute('aria-controls');
        agentRow.removeAttribute('data-popup-open');
        if (agentPop.parentNode) agentPop.remove();
      }
    },
  };
  const agentFiber = {
    memoizedProps: { value: { store: agentSubStore, parentMenu: parentMenuStore } },
    return: { memoizedProps: { modelOptions: selectorCtx.modelOptions, setIsOpen: selectorCtx.setIsOpen }, return: null },
  };
  agentRow.__reactFiber$agent = agentFiber;
  agentPop.__reactFiber$agentPop = agentFiber;

  const nativeEvents = [];
  const openAgentPopup = () => {
    agentOpen = true;
    agentSubStore.state.open = true;
    agentRow.setAttribute('aria-expanded', 'true');
    agentRow.setAttribute('aria-controls', 'agent-pop-1');
    agentRow.setAttribute('data-popup-open', '');
    agentRow.setAttribute('data-highlighted', '');
    parentMenuStore.state.activeIndex = 4;
    doc.activeElement = agentRow;
    if (!agentPop.parentNode) {
      agentPop.isConnected = true;
      body.appendChild(agentPop);
    }
  };
  for (const evType of ['pointerenter', 'pointermove', 'mouseenter', 'mousemove']) {
    agentRow.addEventListener(evType, () => {
      nativeEvents.push(evType);
      if (evType === 'pointerenter') openAgentPopup();
    });
  }

  const agObs = upstreamLib.installAntigravityObserver({ document: doc, window: win, MutationObserver: win.MutationObserver });
  const section = panel.querySelector('.ces-ag-section');
  const sliderRoot = panel.querySelector('.ces-root');
  const track = panel.querySelector('.ces-track');
  assert.ok(section && sliderRoot && track, 'Slider section must mount inside model-selector-panel');
  let sliderRootFocusCalls = 0;
  sliderRoot.focus = (opts) => {
    sliderRootFocusCalls += 1;
    sliderRoot._lastFocusOpts = opts;
    if (doc.activeElement === agentRow) parentMenuStore.set('activeIndex', null);
    doc.activeElement = sliderRoot;
  };

  // 1) Fast upward swipe across 主智能体 -> 查看用量 -> .ces-ag-section (< 150ms): 0 native events reach 主智能体
  agentLabel.dispatchEvent(new FakePointerEvent('pointerenter', { clientX: 800, clientY: 1015, pointerId: 1, pointerType: 'mouse' }));
  agentLabel.dispatchEvent(new FakePointerEvent('pointermove', { bubbles: true, clientX: 800, clientY: 1010, pointerId: 1, pointerType: 'mouse' }));
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(nativeEvents.length, 0, 'Fast pass-through on 主智能体 must block native hover events before 150ms');
  assert.equal(agentOpen, false, 'Fast pass-through must not open 主智能体 submenu');
  viewUsageRow.dispatchEvent(new FakePointerEvent('pointerenter', { clientX: 800, clientY: 975, pointerId: 1, pointerType: 'mouse' }));
  section.dispatchEvent(new FakePointerEvent('pointerenter', { clientX: 800, clientY: 850, pointerId: 1, pointerType: 'mouse' }));
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(nativeEvents.length, 0, 'Timer must stay canceled after crossing into slider section');
  assert.equal(agentOpen, false);

  // 2) Dwelling >= 150ms on 主智能体 opens submenu normally, and hovering inside submenu keeps it open
  agentRow.dispatchEvent(new FakePointerEvent('pointerenter', { clientX: 800, clientY: 1015, pointerId: 1, pointerType: 'mouse' }));
  await new Promise((r) => setTimeout(r, 185));
  assert.equal(agentOpen, true, 'Dwelling >= 150ms on 主智能体 must open submenu');
  assert.equal(doc.activeElement, agentRow);
  doc.dispatchEvent(new FakePointerEvent('pointermove', { clientX: 1120, clientY: 980, target: agentPop }));
  assert.equal(agentOpen, true, 'Hovering inside 主智能体 submenu must keep it open');

  // 3) Entering .ces-ag-section closes 主智能体 submenu, moves focus onto .ces-root, and clears parent activeIndex
  section.dispatchEvent(new FakePointerEvent('pointerenter', { clientX: 800, clientY: 850, pointerId: 1, pointerType: 'mouse' }));
  assert.equal(agentOpen, false, 'Entering .ces-ag-section must dismiss 主智能体 submenu');
  assert.equal(outerClosed, 0, 'Dismissing 主智能体 submenu must never close parent model panel');
  assert.equal(doc.activeElement, sliderRoot, 'Stale focus on 主智能体 must shift onto .ces-root inside panel');
  assert.deepEqual(sliderRoot._lastFocusOpts, { preventScroll: true });
  assert.equal(parentMenuStore.state.activeIndex, null, 'Base UI parent menu activeIndex must clear');
  assert.equal(agentRow.hasAttribute('data-highlighted'), false, '主智能体 must not stay data-highlighted');

  // 4) Direct click on 主智能体 opens immediately; pressing .ces-track immediately closes & clears focus + highlight
  agentRow.dispatchEvent(new FakePointerEvent('pointerdown', { clientX: 800, clientY: 1015, pointerId: 1, pointerType: 'mouse' }));
  assert.equal(agentOpen, true, 'Direct click on 主智能体 must open immediately');
  // Simulate stale data-highlighted even without focus
  agentRow.setAttribute('data-highlighted', '');
  parentMenuStore.state.activeIndex = 4;
  doc.activeElement = agentRow;
  const beforeTrackFocus = sliderRootFocusCalls;
  track.dispatchEvent(new FakePointerEvent('pointerdown', { bubbles: true, button: 0, clientX: 780, clientY: 860, pointerId: 1, pointerType: 'mouse' }));
  assert.equal(agentOpen, false, 'Pressing .ces-track must immediately close 主智能体 submenu');
  assert.equal(doc.activeElement, sliderRoot, 'Pressing .ces-track must shift lingering focus off 主智能体');
  assert.ok(sliderRootFocusCalls > beforeTrackFocus);
  assert.equal(parentMenuStore.state.activeIndex, null);
  assert.equal(agentRow.hasAttribute('data-highlighted'), false);

  // 5) Moving from focused 主智能体 directly onto effort-group model row also clears stale focus & highlight
  openAgentPopup();
  agObs.rescan();
  modelRow.dispatchEvent(new FakePointerEvent('pointerenter', { clientX: 800, clientY: 718, pointerId: 1, pointerType: 'mouse' }));
  assert.equal(agentOpen, false, 'Hovering effort-group model row must close 主智能体 submenu');
  assert.equal(doc.activeElement, sliderRoot, 'Hovering effort-group model row must clear stale focus from 主智能体');
  assert.equal(parentMenuStore.state.activeIndex, null);
  assert.equal(agentRow.hasAttribute('data-highlighted'), false);

  agObs.stop();
  assert.equal((doc._docListeners.get('pointermove|1') || []).length, 0, 'Teardown leaves 0 doc listeners');
});
