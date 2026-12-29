// Sidebar Conversation Drag-to-Reorder Tests (Flow CSS order + AGY 2.42.0 Virtual translateY + 5 Contract Markers + Persistence + Ch31 Channel)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { createSettingsMiniDom } from './helpers/mini-dom.mjs';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(import.meta.dirname, '..');
const CLIENT_PATH = path.join(ROOT, 'vendor', 'conv-reorder', 'conv-reorder-client.js');

function createStorage() {
  const map = new Map();
  return {
    map,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
  };
}

function attachEventBus(target) {
  const map = new Map();
  target.addEventListener = (type, fn) => {
    if (!map.has(type)) map.set(type, []);
    map.get(type).push(fn);
  };
  target.removeEventListener = (type, fn) => {
    const arr = map.get(type);
    if (!arr) return;
    const i = arr.indexOf(fn);
    if (i >= 0) arr.splice(i, 1);
  };
  target.dispatchEvent = (ev) => {
    const arr = [...(map.get(ev?.type) || [])];
    for (const fn of arr) fn(ev);
    return true;
  };
  return target;
}

function createHarness({ nowRef = { t: 1_700_000_000_000 }, storage = createStorage() } = {}) {
  const { doc, win } = createSettingsMiniDom();
  attachEventBus(doc);
  const rafQueue = [];
  let rafSeq = 0;

  // Patch mini-dom elements with closest/matches/getBoundingClientRect/contains helpers if missing
  const origCE = doc.createElement.bind(doc);
  const patchEl = (el) => {
    if (!el || el.__convPatched) return el;
    el.__convPatched = true;
    const origAp = el.appendChild?.bind(el);
    if (origAp) {
      el.appendChild = (ch) => {
        const r = origAp(ch);
        if (ch) { ch.parentNode = el; ch.parentElement = el; }
        return r;
      };
    }
    if (!el.getBoundingClientRect) {
      el.getBoundingClientRect = () => el.__rect || { left: 0, top: 0, width: 240, height: 36, right: 240, bottom: 36 };
    }
    if (!el.contains) {
      el.contains = (node) => {
        let p = node;
        while (p) { if (p === el) return true; p = p.parentNode || p.parentElement; }
        return false;
      };
    }
    return el;
  };
  doc.createElement = (tag) => patchEl(origCE(tag));
  patchEl(doc.documentElement);
  patchEl(doc.head);
  patchEl(doc.body);

  const sandbox = {
    ...win,
    document: doc,
    localStorage: storage,
    console,
    Date,
    Math,
    JSON,
    Map,
    Set,
    WeakMap,
    Array,
    Object,
    String,
    Number,
    Boolean,
    RegExp,
    Error,
    requestAnimationFrame: (fn) => {
      const id = ++rafSeq;
      rafQueue.push({ id, fn });
      return id;
    },
    cancelAnimationFrame: (id) => {
      const idx = rafQueue.findIndex((x) => x.id === id);
      if (idx >= 0) rafQueue.splice(idx, 1);
    },
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.self = sandbox;
  sandbox.top = sandbox;
  attachEventBus(sandbox);
  const ctx = vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(CLIENT_PATH, 'utf8'), ctx, { filename: 'conv-reorder-client.js' });

  const flushRaf = (limit = 10) => {
    let n = 0;
    while (rafQueue.length && n < limit) {
      const item = rafQueue.shift();
      item.fn();
      n += 1;
    }
  };
  const mount = (extra = {}) =>
    sandbox.__agPrismConvReorderFactory.mountConvReorder({
      window: sandbox,
      document: doc,
      storage,
      now: () => nowRef.t,
      ...extra,
    });

  return { doc, win: sandbox, ctx, storage, nowRef, flushRaf, mount };
}

function makeConvWrapper(doc, { cid, title, top, height = 36, virtual = false, extraAttrs = {} }) {
  const wrap = doc.createElement('div');
  wrap.className = 'w-full h-full';
  if (virtual) wrap.style.transform = `translateY(${top}px)`;
  for (const [k, v] of Object.entries(extraAttrs)) wrap.setAttribute(k, v);
  wrap.__rect = { left: 8, top, width: 224, height, right: 232, bottom: top + height };
  wrap.getBoundingClientRect = () => {
    if (virtual) {
      const m = String(wrap.style.transform || '').match(/translateY\(\s*(-?\d+(?:\.\d+)?)px\s*\)/i);
      const y = m ? Number(m[1]) : top;
      return { left: 8, top: y, width: 224, height, right: 232, bottom: y + height };
    }
    return wrap.__rect;
  };
  const row = doc.createElement(extraAttrs.__rowTag || 'div');
  row.setAttribute('data-testid', 'conversation-row-sidebar');
  row.setAttribute('data-cascade-id', cid);
  row.textContent = title;
  wrap.appendChild(row);
  return { wrap, row };
}

test('1. Flow container CSS order mode reorders visually with 0 DOM moves, enforces 5px drag threshold, and keeps new conversations at top', () => {
  const { doc, win, flushRaf, mount } = createHarness();
  const sidebar = doc.createElement('div');
  sidebar.setAttribute('data-testid', 'conversation-list-sidebar');
  sidebar.__rect = { left: 0, top: 0, width: 240, height: 400, right: 240, bottom: 400 };
  const projGroup = doc.createElement('div');
  projGroup.setAttribute('data-project-id', 'proj-alpha');
  const hdr = doc.createElement('div');
  hdr.setAttribute('data-testid', 'project-header');
  hdr.textContent = 'Alpha';
  projGroup.appendChild(hdr);

  const a = makeConvWrapper(doc, { cid: 'uuid-a', title: 'Conv A', top: 40 });
  const b = makeConvWrapper(doc, { cid: 'uuid-b', title: 'Conv B', top: 80 });
  const c = makeConvWrapper(doc, { cid: 'uuid-c', title: 'Conv C', top: 120, extraAttrs: { __rowTag: 'button' } });
  projGroup.appendChild(a.wrap);
  projGroup.appendChild(b.wrap);
  projGroup.appendChild(c.wrap);
  sidebar.appendChild(projGroup);
  doc.body.appendChild(sidebar);

  const ctrl = mount();

  // Sub-threshold movement (3px <= 5px) must NOT start drag
  doc.dispatchEvent({ type: 'pointerdown', button: 0, clientX: 40, clientY: 138, target: c.row });
  win.dispatchEvent({ type: 'pointermove', clientX: 42, clientY: 136, preventDefault() {} });
  flushRaf();
  assert.equal(ctrl.getDebugState().activeDrag, false, 'Movement <= 5px must not activate drag');
  win.dispatchEvent({ type: 'pointerup', clientX: 42, clientY: 136 });
  assert.equal(c.wrap.style.order || '', '', 'Aborted sub-threshold gesture must leave order untouched');

  // Real drag: drag C above A (upper half of A: top=40..76 -> clientY=48)
  const delBtn = doc.createElement('button');
  delBtn.setAttribute('data-testid', 'delete-conversation-btn');
  c.row.appendChild(delBtn);
  // Drag starting on nested action button inside row must NOT activate reorder drag
  doc.dispatchEvent({ type: 'pointerdown', button: 0, clientX: 200, clientY: 138, target: delBtn });
  win.dispatchEvent({ type: 'pointermove', clientX: 200, clientY: 48, preventDefault() {} });
  flushRaf();
  assert.equal(ctrl.getDebugState().activeDrag, false, 'Pointerdown on nested delete button must not start drag');
  win.dispatchEvent({ type: 'pointerup', clientX: 200, clientY: 48 });

  doc.dispatchEvent({ type: 'pointerdown', button: 0, clientX: 40, clientY: 138, target: c.row });
  win.dispatchEvent({ type: 'pointermove', clientX: 40, clientY: 48, preventDefault() {} });
  flushRaf();
  win.dispatchEvent({ type: 'pointerup', clientX: 40, clientY: 48 });

  // Assert ZERO physical DOM moves (React reconciliation safe!)
  assert.deepEqual([...projGroup.children], [hdr, a.wrap, b.wrap, c.wrap], 'Physical DOM children order must never be mutated');
  assert.equal(projGroup.getAttribute('data-ag-conv-flow-container'), '1', 'Flow container must be marked');
  assert.equal(hdr.style.order, '0', 'Non-conversation header keeps slot 0');
  assert.equal(c.wrap.style.order, '1', 'Dragged C moves visually to slot 1');
  assert.equal(a.wrap.style.order, '2', 'A shifts visually to slot 2');
  assert.equal(b.wrap.style.order, '3', 'B shifts visually to slot 3');
  assert.deepEqual([...ctrl.getOrder('flow:proj-alpha')], ['uuid-c', 'uuid-a', 'uuid-b']);

  // Brand-new conversation D inserted by React at native top stays at top while preserving [C, A, B]
  const d = makeConvWrapper(doc, { cid: 'uuid-d', title: 'Brand New D', top: 40 });
  projGroup.children.splice(1, 0, d.wrap);
  projGroup.childNodes = projGroup.children;
  d.wrap.parentNode = projGroup;
  d.wrap.parentElement = projGroup;
  ctrl.applyNow();
  assert.equal(d.wrap.style.order, '1', 'New conversation D must stay in native slot 1');
  assert.equal(c.wrap.style.order, '2', 'Saved order C follows at slot 2');
  assert.equal(a.wrap.style.order, '3', 'Saved order A follows at slot 3');
  assert.equal(b.wrap.style.order, '4', 'Saved order B follows at slot 4');

  ctrl.destroy();
  assert.equal(c.wrap.style.order, '', 'destroy() must restore inline CSS order');
  assert.equal(projGroup.getAttribute('data-ag-conv-flow-container'), null, 'destroy() must remove flow container attribute');
});

test('2. AGY 2.42.0 Virtual Canvas translateY mode remaps same-group coordinates without moving DOM nodes or clobbering headers/Ch17', () => {
  const { doc, win, flushRaf, mount } = createHarness();
  const sidebar = doc.createElement('div');
  sidebar.setAttribute('data-testid', 'conversation-list-sidebar');
  sidebar.__rect = { left: 0, top: 0, width: 240, height: 400, right: 240, bottom: 400 };
  const canvas = doc.createElement('div');

  const mkHdr = (top, attrs, text) => {
    const el = doc.createElement('div');
    el.style.transform = `translateY(${top}px)`;
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    el.textContent = text;
    return el;
  };

  const pinHdr = mkHdr(0, { 'data-testid': 'pinned-section-header', 'data-sidebar-section-drop-id': 'pinned' }, 'Pinned');
  const pinRow = makeConvWrapper(doc, { cid: 'pin-1', title: 'Pinned 1', top: 30, virtual: true, extraAttrs: { 'data-pinned': 'true' } });
  const projHdr = mkHdr(100, { 'data-testid': 'project-header', 'data-sidebar-section-drop-id': 'proj-1' }, 'Obsidian Prism');
  const r1 = makeConvWrapper(doc, { cid: 'v-1', title: 'Task 1', top: 136, virtual: true });
  const r2 = makeConvWrapper(doc, { cid: 'v-2', title: 'Task 2', top: 172, virtual: true });
  const r3 = makeConvWrapper(doc, { cid: 'v-3', title: 'Task 3', top: 208, virtual: true });
  const nextProjHdr = mkHdr(244, { 'data-testid': 'project-header', 'data-sidebar-section-drop-id': 'proj-2' }, 'Borealis');

  // Simulate Ch17 projectPartitions shift attribute + margin-top on virtual item
  r1.wrap.setAttribute('data-ag-pp-shift-item', '1');
  r1.wrap.style.marginTop = 'var(--ag-pp-shift-y, 0px)';

  for (const n of [pinHdr, pinRow.wrap, projHdr, r1.wrap, r2.wrap, r3.wrap, nextProjHdr]) canvas.appendChild(n);
  sidebar.appendChild(canvas);
  doc.body.appendChild(sidebar);

  const ctrl = mount();

  // Dragging project-header must be ignored (reserved for Ch17 projectPartitions)
  doc.dispatchEvent({ type: 'pointerdown', button: 0, clientX: 40, clientY: 110, target: projHdr });
  win.dispatchEvent({ type: 'pointermove', clientX: 40, clientY: 180, preventDefault() {} });
  flushRaf();
  assert.equal(ctrl.getDebugState().activeDrag, false, 'Project header drag must yield to Ch17 projectPartitions');
  win.dispatchEvent({ type: 'pointerup', clientX: 40, clientY: 180 });

  // Drag v-3 (208px) before v-1 (136px -> upper half clientY=144)
  doc.dispatchEvent({ type: 'pointerdown', button: 0, clientX: 40, clientY: 224, target: r3.row });
  win.dispatchEvent({ type: 'pointermove', clientX: 40, clientY: 144, preventDefault() {} });
  flushRaf();
  win.dispatchEvent({ type: 'pointerup', clientX: 40, clientY: 144 });

  assert.deepEqual([...canvas.children], [pinHdr, pinRow.wrap, projHdr, r1.wrap, r2.wrap, r3.wrap, nextProjHdr], 'Virtual canvas physical DOM order must stay untouched');
  assert.equal(r3.wrap.style.transform, 'translateY(136px)', 'v-3 remaps to first slot 136px');
  assert.equal(r1.wrap.style.transform, 'translateY(172px)', 'v-1 remaps to second slot 172px');
  assert.equal(r2.wrap.style.transform, 'translateY(208px)', 'v-2 remaps to third slot 208px');
  assert.equal(pinRow.wrap.style.transform, 'translateY(30px)', 'Pinned row outside group stays untouched');
  assert.equal(projHdr.style.transform, 'translateY(100px)', 'Project header stays untouched');
  assert.equal(nextProjHdr.style.transform, 'translateY(244px)', 'Next project header stays untouched');
  assert.equal(r1.wrap.style.marginTop, 'var(--ag-pp-shift-y, 0px)', 'Ch17 margin-top shift must remain intact');

  // Simulate React updating native virtual coordinates (e.g. expanding a section above shifts +200px)
  projHdr.style.transform = 'translateY(300px)';
  r1.wrap.style.transform = 'translateY(336px)';
  r2.wrap.style.transform = 'translateY(372px)';
  r3.wrap.style.transform = 'translateY(408px)';
  nextProjHdr.style.transform = 'translateY(444px)';
  ctrl.applyNow();
  assert.equal(r3.wrap.style.transform, 'translateY(336px)', 'After React native Y update, v-3 tracks new slot 336px');
  assert.equal(r1.wrap.style.transform, 'translateY(372px)', 'After React native Y update, v-1 tracks new slot 372px');
  assert.equal(r2.wrap.style.transform, 'translateY(408px)', 'After React native Y update, v-2 tracks new slot 408px');

  ctrl.destroy();
  assert.equal(r1.wrap.style.transform, 'translateY(336px)', 'destroy() restores native React translateY');
  assert.equal(r2.wrap.style.transform, 'translateY(372px)');
  assert.equal(r3.wrap.style.transform, 'translateY(408px)');
});

test('3. All 5 cross-theme contract DOM markers mount during drag and clean up 100% on Escape cancel rollback', () => {
  const { doc, win, flushRaf, mount } = createHarness();
  const sidebar = doc.createElement('div');
  sidebar.setAttribute('data-testid', 'conversation-list-sidebar');
  sidebar.__rect = { left: 0, top: 0, width: 240, height: 300, right: 240, bottom: 300 };
  const group = doc.createElement('div');
  group.setAttribute('data-project-id', 'proj-skin');
  const a = makeConvWrapper(doc, { cid: 's-1', title: 'First Chat', top: 20 });
  const b = makeConvWrapper(doc, { cid: 's-2', title: 'Second Chat', top: 60 });
  const c = makeConvWrapper(doc, { cid: 's-3', title: 'Third Chat', top: 100 });
  group.appendChild(a.wrap);
  group.appendChild(b.wrap);
  group.appendChild(c.wrap);
  sidebar.appendChild(group);
  doc.body.appendChild(sidebar);

  const ctrl = mount();

  // Start dragging s-1 over upper half of s-2 (top=60..96 -> clientY=66 => drop-before)
  doc.dispatchEvent({ type: 'pointerdown', button: 0, clientX: 40, clientY: 36, target: a.row });
  win.dispatchEvent({ type: 'pointermove', clientX: 40, clientY: 66, preventDefault() {} });
  flushRaf();

  // Verify ALL 5 required contract DOM markers simultaneously
  assert.equal(a.wrap.getAttribute('data-ag-conv-dragging'), '1', 'Marker 1a: [data-ag-conv-dragging="1"] on source row');
  assert.ok(a.wrap.classList.contains('ag-conv-dragging'), 'Marker 1b: .ag-conv-dragging class on source row');
  const ghost = doc.body.querySelector('.ag-conv-drag-ghost');
  assert.ok(ghost && ghost.textContent.includes('First Chat'), 'Marker 2: .ag-conv-drag-ghost floating card');
  const line = doc.body.querySelector('.ag-conv-drop-line');
  assert.ok(line && line.style.left === '0px' && line.style.top === '0px' && /^translate3d\([^,]+,\s*60px,\s*0\)/.test(line.style.transform || '') && line.style.opacity === '1' && line.style.visibility === 'visible', 'Marker 3: .ag-conv-drop-line moves via translate3d at target top');
  assert.equal(b.wrap.getAttribute('data-ag-conv-drop-before'), '1', 'Marker 4a: [data-ag-conv-drop-before="1"] on target row');
  assert.equal(b.wrap.getAttribute('data-ag-conv-drop-after'), null, 'Before and after markers must be mutually exclusive');
  assert.equal(group.getAttribute('data-ag-conv-drop-target'), '1', 'Marker 5: [data-ag-conv-drop-target="1"] on target group');

  // Move to lower half of s-3 (top=100..136 -> clientY=130 => drop-after)
  win.dispatchEvent({ type: 'pointermove', clientX: 40, clientY: 130, preventDefault() {} });
  flushRaf();
  assert.equal(b.wrap.getAttribute('data-ag-conv-drop-before'), null, 'Previous target row marker cleared');
  assert.equal(c.wrap.getAttribute('data-ag-conv-drop-after'), '1', 'Marker 4b: [data-ag-conv-drop-after="1"] on lower half');
  const line2 = doc.body.querySelector('.ag-conv-drop-line');
  assert.ok(line2 && line2.style.left === '0px' && line2.style.top === '0px' && /^translate3d\([^,]+,\s*136px,\s*0\)/.test(line2.style.transform || ''), 'Drop line moves to bottom edge via translate3d');

  // Press Escape -> cancel drag, strip ALL 5 markers, keep original order untouched
  let prevented = false;
  doc.dispatchEvent({ type: 'keydown', key: 'Escape', preventDefault() { prevented = true; } });
  assert.equal(prevented, true, 'Escape must call preventDefault while dragging');
  assert.equal(ctrl.getDebugState().activeDrag, false);
  assert.equal(a.wrap.getAttribute('data-ag-conv-dragging'), null);
  assert.equal(a.wrap.classList.contains('ag-conv-dragging'), false);
  assert.equal(doc.body.querySelector('.ag-conv-drag-ghost'), null);
  assert.equal(doc.body.querySelector('.ag-conv-drop-line'), null);
  assert.equal(c.wrap.getAttribute('data-ag-conv-drop-after'), null);
  assert.equal(group.getAttribute('data-ag-conv-drop-target'), null);
  assert.deepEqual([...ctrl.getOrder('flow:proj-skin')], [], 'Escape cancel must leave persisted order unchanged');

  ctrl.destroy();
});

test('4. Keyboard Alt+ArrowUp/Down reorder, edge auto-scroll, persistence across remount, capacity caps, and stale UUID eviction', () => {
  const storage = createStorage();
  const nowRef = { t: 1_700_000_000_000 };
  const h1 = createHarness({ nowRef, storage });
  const sidebar = h1.doc.createElement('div');
  sidebar.setAttribute('data-testid', 'conversation-list-sidebar');
  sidebar.scrollTop = 50;
  sidebar.__rect = { left: 0, top: 0, width: 240, height: 200, right: 240, bottom: 200 };
  const group = h1.doc.createElement('div');
  group.setAttribute('data-project-id', 'proj-kb');
  const a = makeConvWrapper(h1.doc, { cid: 'k-1', title: 'Alpha', top: 10 });
  const b = makeConvWrapper(h1.doc, { cid: 'k-2', title: 'Beta', top: 50 });
  const c = makeConvWrapper(h1.doc, { cid: 'k-3', title: 'Gamma', top: 90 });
  group.appendChild(a.wrap);
  group.appendChild(b.wrap);
  group.appendChild(c.wrap);
  sidebar.appendChild(group);
  h1.doc.body.appendChild(sidebar);

  const ctrl1 = h1.mount();

  // Plain Alt+ArrowUp (without Shift) must be ignored so host Alt+ArrowUp/Down stays conflict-free (#526)
  let plainPrevented = false;
  h1.doc.dispatchEvent({ type: 'keydown', key: 'ArrowUp', altKey: true, shiftKey: false, target: c.row, preventDefault() { plainPrevented = true; } });
  assert.equal(plainPrevented, false, 'Plain Alt+ArrowUp without Shift must not be intercepted');
  assert.deepEqual([...ctrl1.getOrder('flow:proj-kb')], [], 'Plain Alt+ArrowUp must not reorder rows');

  // Keyboard Alt+Shift+ArrowUp on Gamma moves it above Beta -> [k-1, k-3, k-2] and stops propagation
  let shiftPrevented = false, shiftStopped = false, shiftImmStopped = false;
  h1.doc.dispatchEvent({
    type: 'keydown', key: 'ArrowUp', altKey: true, shiftKey: true, target: c.row,
    preventDefault() { shiftPrevented = true; },
    stopPropagation() { shiftStopped = true; },
    stopImmediatePropagation() { shiftImmStopped = true; },
  });
  assert.equal(shiftPrevented, true);
  assert.equal(shiftStopped, true);
  assert.equal(shiftImmStopped, true);
  assert.deepEqual([...ctrl1.getOrder('flow:proj-kb')], ['k-1', 'k-3', 'k-2']);
  assert.ok(h1.doc.body.querySelector('.ag-conv-sr-live')?.textContent?.includes('Gamma'), 'Keyboard reorder updates polite live region');

  // Edge auto-scroll near bottom edge (bottom=200, zone=36 -> clientY=192)
  h1.doc.dispatchEvent({ type: 'pointerdown', button: 0, clientX: 40, clientY: 20, target: a.row });
  h1.win.dispatchEvent({ type: 'pointermove', clientX: 40, clientY: 192, preventDefault() {} });
  h1.flushRaf(3);
  assert.ok(sidebar.scrollTop > 50, `Expected edge auto-scroll to increase scrollTop > 50, got ${sidebar.scrollTop}`);
  h1.doc.dispatchEvent({ type: 'keydown', key: 'Escape', preventDefault() {} });
  ctrl1.destroy();

  // Inject a stale deleted UUID into persisted flow group AND an expired >30d UUID into a virtual group
  const raw = JSON.parse(storage.getItem('ag_prism_conv_order_v1'));
  raw.groups['flow:proj-kb'].ids = ['deleted-uuid-1', 'k-3', 'k-1', 'k-2'];
  raw.groups['proj:old-virtual'] = {
    ids: ['old-expired', 'still-fresh-1', 'still-fresh-2'],
    seen: { 'old-expired': nowRef.t - 40 * 86400 * 1000, 'still-fresh-1': nowRef.t, 'still-fresh-2': nowRef.t },
    updatedAt: nowRef.t,
  };
  storage.setItem('ag_prism_conv_order_v1', JSON.stringify(raw));

  // Remount fresh harness with same storage -> restores [k-3, k-1, k-2], automatically prunes deleted-uuid-1 & old-expired!
  const h2 = createHarness({ nowRef, storage });
  const sb2 = h2.doc.createElement('div');
  sb2.setAttribute('data-testid', 'conversation-list-sidebar');
  const g2 = h2.doc.createElement('div');
  g2.setAttribute('data-project-id', 'proj-kb');
  const a2 = makeConvWrapper(h2.doc, { cid: 'k-1', title: 'Alpha', top: 10 });
  const b2 = makeConvWrapper(h2.doc, { cid: 'k-2', title: 'Beta', top: 50 });
  const c2 = makeConvWrapper(h2.doc, { cid: 'k-3', title: 'Gamma', top: 90 });
  g2.appendChild(a2.wrap);
  g2.appendChild(b2.wrap);
  g2.appendChild(c2.wrap);
  sb2.appendChild(g2);
  h2.doc.body.appendChild(sb2);

  const ctrl2 = h2.mount();
  assert.deepEqual([...ctrl2.getOrder('flow:proj-kb')], ['k-3', 'k-1', 'k-2'], 'Remount restores order and prunes deleted flow UUID');
  assert.deepEqual([...ctrl2.getOrder('proj:old-virtual')], ['still-fresh-1', 'still-fresh-2'], 'Expired >30d virtual UUID pruned on load');
  assert.equal(c2.wrap.style.order, '0');
  assert.equal(a2.wrap.style.order, '1');
  assert.equal(b2.wrap.style.order, '2');
  ctrl2.destroy();

  // Capacity cap: > 64 groups in storage must be trimmed to <= 64 on load
  const bloated = { v: 1, groups: {} };
  for (let i = 0; i < 80; i += 1) {
    bloated.groups[`proj:g${i}`] = { ids: [`a-${i}`, `b-${i}`], seen: { [`a-${i}`]: nowRef.t, [`b-${i}`]: nowRef.t }, updatedAt: nowRef.t - i * 1000 };
  }
  storage.setItem('ag_prism_conv_order_v1', JSON.stringify(bloated));
  const h3 = createHarness({ nowRef, storage });
  const ctrl3 = h3.mount();
  assert.equal(ctrl3.getStatus().groups, 64, 'Group storage must be capped at MAX_GROUPS=64');
  ctrl3.destroy();
});

test('5. Ch31 convReorder builder, 0 B off-state, <= 24 KB budget, ADDON_CHANNEL_SPECS, Law 2 hygiene & lossless teardown', () => {
  const src = fs.readFileSync(CLIENT_PATH, 'utf8');
  assert.ok(Buffer.byteLength(src, 'utf8') <= 40960, 'conv-reorder-client.js must remain <= 40,960 B (Law 2)');
  assert.ok(src.split('\n').length <= 700, 'conv-reorder-client.js must remain <= 700 lines (Law 2)');
  assert.equal(/\binnerHTML\b/.test(src), false, 'conv-reorder-client.js must have 0 innerHTML usage');
  assert.equal(/:has\(/.test(src), false, 'conv-reorder-client.js must have 0 :has() selectors');

  const { ADDON_CHANNEL_SPECS } = require(path.join(ROOT, 'src', 'channels', 'channel-specs-addons.cjs'));
  const spec = ADDON_CHANNEL_SPECS.find((s) => s.id === 'convReorder');
  assert.ok(spec && spec.channelNumber === 31 && spec.budgetBytes === 24 * 1024);

  const { createAddonChannelBuilders } = require(path.join(ROOT, 'src', 'channels', 'builders-addons.cjs'));
  const { CONV_REORDER_REMOVE_EXPRESSION, CHANNEL_TEARDOWN_MAP } = require(path.join(ROOT, 'src', 'channels', 'channel-teardowns.cjs'));
  assert.equal(CHANNEL_TEARDOWN_MAP.convReorder, CONV_REORDER_REMOVE_EXPRESSION);

  const mem = new Map();
  const bundleCache = {
    getChannelMemCache: (k) => mem.get(k) || null,
    resolveChannelAssetsWithDiskCache: ({ channelName, compileFn }) => {
      const res = compileFn();
      mem.set(channelName, res);
      return res;
    },
  };
  const builders = createAddonChannelBuilders({
    rootDir: ROOT,
    readConfig: () => ({ convReorder: 'on' }),
    bundleCache,
  });

  // Off-state strictly 0 B
  assert.equal(builders.shouldEnableConvReorder({ convReorder: 'off' }), false);
  assert.equal(builders.buildConvReorderExpression({ convReorder: 'off' }), '');

  // Enabled builds canonical /*#h:...*/ expression <= 24 KB and mounts/tears down cleanly in VM
  const expr = builders.buildConvReorderExpression({ convReorder: 'on' }, { noDiskCache: true });
  const bytes = Buffer.byteLength(expr, 'utf8');
  assert.match(expr, /^\/\*#h:[A-Za-z0-9._-]+\*\//, 'Compiled expression must carry canonical hash tag');
  assert.ok(bytes > 0 && bytes <= spec.budgetBytes, `Compiled Ch31 (${bytes} B) must remain <= ${spec.budgetBytes} B`);

  const { doc, win } = createSettingsMiniDom();
  doc.title = 'Antigravity';
  const sb = { ...win, document: doc, console, Date, Math, JSON, Map, Set, WeakMap, Array, Object, String, Number, Boolean, RegExp, Error };
  sb.window = sb; sb.globalThis = sb; sb.self = sb; sb.top = sb;
  const ctx = vm.createContext(sb);
  const res = vm.runInContext(expr, ctx);
  assert.equal(res?.ok, true, `Ch31 mount must succeed, got ${JSON.stringify(res)}`);
  assert.equal(res?.status, 'mounted');
  assert.ok(sb.__agPrismConvReorder, 'window.__agPrismConvReorder must be mounted');
  assert.ok(doc.getElementById('ag-prism-conv-reorder-css'), 'Style tag must be injected');

  // Re-evaluating same hash reuses cleanly
  const res2 = vm.runInContext(expr, ctx);
  assert.equal(res2?.reused, true, 'Same codeHash must reuse mounted controller');

  // Teardown removes everything cleanly (0 residue)
  const td = vm.runInContext(CONV_REORDER_REMOVE_EXPRESSION, ctx);
  assert.equal(td?.ok, true);
  assert.equal(sb.__agPrismConvReorder, undefined);
  assert.equal(sb.__agPrismConvReorderFactory, undefined);
  assert.equal(doc.getElementById('ag-prism-conv-reorder-css'), null);
});

test('Ch31 convReorder & Ch17 projectPartitions cancel deferred DOMContentLoaded mount on teardown (no resurrection)', () => {
  const { createAddonChannelBuilders } = require(path.join(ROOT, 'src', 'channels', 'builders-addons.cjs'));
  const { CONV_REORDER_REMOVE_EXPRESSION, PROJECT_PARTITIONS_REMOVE_EXPRESSION } = require(path.join(ROOT, 'src', 'channels', 'channel-teardowns.cjs'));
  const bundleCache = {
    getChannelMemCache: () => null,
    resolveChannelAssetsWithDiskCache: ({ compileFn }) => compileFn(),
  };
  const builders = createAddonChannelBuilders({
    rootDir: ROOT,
    readConfig: () => ({ convReorder: 'on', projectPartitions: 'on', language: 'en' }),
    bundleCache,
  });

  for (const tc of [
    {
      name: 'convReorder',
      expr: builders.buildConvReorderExpression({ convReorder: 'on' }, { noDiskCache: true }),
      removeExpr: CONV_REORDER_REMOVE_EXPRESSION,
      globalKey: '__agPrismConvReorder',
      pendingKey: '__agPrismConvReorderPending',
      cssId: 'ag-prism-conv-reorder-css',
    },
    {
      name: 'projectPartitions',
      expr: builders.buildProjectPartitionsExpression({ projectPartitions: 'on', language: 'en' }, { noDiskCache: true }),
      removeExpr: PROJECT_PARTITIONS_REMOVE_EXPRESSION,
      globalKey: '__agPrismProjectPartitions',
      pendingKey: '__agPrismProjectPartitionsPending',
      cssId: 'ag-prism-project-partitions-css',
    },
  ]) {
    const { doc, win } = createSettingsMiniDom();
    doc.readyState = 'loading';
    doc.title = 'Antigravity';
    const listeners = [];
    const removed = [];
    doc.addEventListener = (ev, fn) => { if (ev === 'DOMContentLoaded') listeners.push(fn); };
    doc.removeEventListener = (ev, fn) => { if (ev === 'DOMContentLoaded') removed.push(fn); };
    const sb = { ...win, location: { href: 'http://127.0.0.1:43210/' }, document: doc, console, Date, Math, JSON, Map, Set, WeakMap, Array, Object, String, Number, Boolean, RegExp, Error };
    sb.window = sb; sb.globalThis = sb; sb.self = sb; sb.top = sb;
    const ctx = vm.createContext(sb);

    const def = vm.runInContext(tc.expr, ctx);
    assert.equal(def?.status, 'deferred', `${tc.name} must defer on loading doc without marker`);
    assert.equal(listeners.length, 1, `${tc.name} must register DOMContentLoaded handler`);
    assert.equal(typeof sb[tc.pendingKey], 'function', `${tc.name} must expose pending cancel handle`);

    const td = vm.runInContext(tc.removeExpr, ctx);
    assert.equal(td?.ok, true, `${tc.name} teardown must succeed`);
    assert.equal(removed.length, 1, `${tc.name} teardown must removeEventListener`);
    assert.equal(removed[0], listeners[0], `${tc.name} must detach exact registered handler`);
    assert.equal(sb[tc.pendingKey], undefined, `${tc.name} pending handle must be deleted`);

    // Add host marker before firing stale queued DOMContentLoaded callback — it still must NOT resurrect the channel
    doc.body.classList.add('theme-standalone');
    for (const fn of listeners) fn();
    assert.equal(sb[tc.globalKey], undefined, `${tc.name} must NOT resurrect after teardown`);
    assert.equal(doc.getElementById(tc.cssId), null, `${tc.name} CSS must NOT be re-injected after teardown`);
  }

  // Also ensure re-mount cleanup clears inline style.order on managed rows
  const { doc: d2, win: w2 } = createSettingsMiniDom();
  d2.title = 'Antigravity';
  const row = d2.createElement('div');
  row.setAttribute('data-ag-conv-reordered', '1');
  row.style.order = '3';
  d2.body.appendChild(row);
  const sb2 = { ...w2, document: d2, console, Date, Math, JSON, Map, Set, WeakMap, Array, Object, String, Number, Boolean, RegExp, Error };
  sb2.window = sb2; sb2.globalThis = sb2; sb2.self = sb2; sb2.top = sb2;
  const ctx2 = vm.createContext(sb2);
  vm.runInContext(builders.buildConvReorderExpression({ convReorder: 'on' }, { noDiskCache: true }), ctx2);
  assert.equal(row.style.order, '', 'Ch31 mount clr() must reset stale inline style.order');
  assert.equal(row.hasAttribute('data-ag-conv-reordered'), false, 'Ch31 mount clr() must remove stale attribute');
});

test('6. Issue #526: virtual out-of-viewport drag commits via orderedSnapshot & variable-height rows accumulate non-overlapping translateY', () => {
  const { doc, win, flushRaf, mount } = createHarness();
  const sidebar = doc.createElement('div');
  sidebar.setAttribute('data-testid', 'conversation-list-sidebar');
  sidebar.__rect = { left: 0, top: 0, width: 240, height: 320, right: 240, bottom: 320 };
  const canvas = doc.createElement('div');

  const projHdr = doc.createElement('div');
  projHdr.style.transform = 'translateY(60px)';
  projHdr.setAttribute('data-testid', 'project-header');
  projHdr.setAttribute('data-sidebar-section-drop-id', 'proj-var');

  // Variable heights: v-tall (35px) at y=100, v-s1 (24px) at y=135, v-s2 (24px) at y=159 (total bottom=183)
  const mkVarRow = (cid, title, y, h) => {
    const r = makeConvWrapper(doc, { cid, title, top: y, height: h, virtual: true });
    r.wrap.offsetHeight = h;
    r.wrap.__rect = { left: 0, top: y, width: 240, height: h, right: 240, bottom: y + h };
    return r;
  };
  const rTall = mkVarRow('v-tall', 'Two-Line Tall Row', 100, 35);
  const rShort1 = mkVarRow('v-s1', 'Compact Row 1', 135, 24);
  const rShort2 = mkVarRow('v-s2', 'Compact Row 2', 159, 24);
  for (const n of [projHdr, rTall.wrap, rShort1.wrap, rShort2.wrap]) canvas.appendChild(n);
  sidebar.appendChild(canvas);
  doc.body.appendChild(sidebar);

  const ctrl = mount();

  // Part A: Reorder [v-tall(35), v-s1(24), v-s2(24)] -> [v-s1(24), v-tall(35), v-s2(24)]
  assert.equal(ctrl.reorderById('proj:proj-var', 'v-s1', 'v-tall', true), true);
  assert.deepEqual([...ctrl.getOrder('proj:proj-var')], ['v-s1', 'v-tall', 'v-s2']);
  assert.equal(rShort1.wrap.style.transform, 'translateY(100px)', 'First reordered 24px row sits at 100px');
  assert.equal(rTall.wrap.style.transform, 'translateY(124px)', 'Second reordered 35px row starts at 100+24=124px (0px overlap)');
  assert.equal(rShort2.wrap.style.transform, 'translateY(159px)', 'Third reordered 24px row starts at 124+35=159px (conserves bottom=183px)');

  // Part B: Start dragging v-s1, then virtually unmount v-s1 mid-drag before dropping after v-s2!
  doc.dispatchEvent({ type: 'pointerdown', button: 0, clientX: 40, clientY: 110, target: rShort1.row });
  win.dispatchEvent({ type: 'pointermove', clientX: 40, clientY: 176, preventDefault() {} });
  flushRaf();
  assert.equal(ctrl.getDebugState().activeDrag, true);

  // Virtualizer unmounts the dragged source row while scrolled down
  canvas.removeChild(rShort1.wrap);
  win.dispatchEvent({ type: 'pointerup', clientX: 40, clientY: 176 });

  assert.deepEqual([...ctrl.getOrder('proj:proj-var')], ['v-tall', 'v-s2', 'v-s1'], 'Mid-drag unmounted virtual row must still commit via orderedSnapshot');
  ctrl.destroy();
});

test('7. Battle A: Fiber/measurementsCache authoritative nativeY, data-sidebar-section-id grouping, virtual zero-reflow DnD, global lock & dual-owned guard', () => {
  const { win, doc, flushRaf, mount } = createHarness();
  const lockCalls = [];
  const routerCalls = [];
  win.__agPrismDomBus = { setDragResizing: (v) => lockCalls.push(v) };
  win.__agBorealisBusRouter = { setDragResizing: (v) => routerCalls.push(v) };
  const sidebar = doc.createElement('div');
  sidebar.setAttribute('data-testid', 'conversation-list-sidebar');
  let rectCalls = 0, qaCalls = 0;
  sidebar.__rect = { left: 0, top: 0, width: 240, height: 320, right: 240, bottom: 320 };
  const origRect = sidebar.getBoundingClientRect.bind(sidebar);
  sidebar.getBoundingClientRect = () => { rectCalls += 1; return origRect(); };
  const origQa = sidebar.querySelectorAll.bind(sidebar);
  sidebar.querySelectorAll = (sel) => { qaCalls += 1; return origQa(sel); };

  const canvas = doc.createElement('div');
  canvas.__reactFiber$t = {
    return: {
      memoizedState: {
        memoizedState: {
          measurementsCache: [{ start: 100 }, { start: 132 }, { start: 164 }],
        },
        next: null,
      },
    },
  };

  // No project-header mounted (scrolled out of virtual viewport); rows carry 2.43.1 data-sidebar-section-id
  const mkVirt = (cid, title, domY, fiberY, dataIdx, secId) => {
    const r = makeConvWrapper(doc, { cid, title, top: domY, height: 32, virtual: true });
    r.wrap.offsetHeight = 32;
    r.wrap.setAttribute('data-index', String(dataIdx));
    r.wrap.setAttribute('data-sidebar-section-id', secId);
    if (fiberY !== null) r.wrap.__reactFiber$t = { memoizedProps: { style: { transform: `translateY(${fiberY}px)` } } };
    const rOrig = r.wrap.getBoundingClientRect.bind(r.wrap);
    r.wrap.getBoundingClientRect = () => { rectCalls += 1; return rOrig(); };
    r.wrap.__rect = { left: 0, top: fiberY ?? domY, width: 240, height: 32, right: 240, bottom: (fiberY ?? domY) + 32 };
    return r;
  };
  // Stale/colliding DOM style.transform on row B (reads 100px, Fiber says 132px); row C has no Fiber and uses measurementsCache[2]=164
  const rA = mkVirt('s-a', 'Alpha', 100, 100, 0, 'proj-243');
  const rB = mkVirt('s-b', 'Beta', 100, 132, 1, 'proj-243');
  const rC = mkVirt('s-c', 'Gamma', 100, null, 2, 'proj-243');
  // Foreign theme-pack owned pill must be ignored
  const extPill = doc.createElement('div');
  extPill.setAttribute('data-ag-prism-theme-pack-owned', '1');
  extPill.style.transform = 'translateY(112px)';
  for (const n of [rA.wrap, rB.wrap, rC.wrap, extPill]) canvas.appendChild(n);
  sidebar.appendChild(canvas);
  doc.body.appendChild(sidebar);

  const ctrl = mount();
  assert.equal(ctrl.reorderById('proj:proj-243', 's-c', 's-a', true), true, 'data-sidebar-section-id must group without mounted project-header');
  assert.deepEqual([...ctrl.getOrder('proj:proj-243')], ['s-c', 's-a', 's-b']);
  const ys = [rA.wrap.style.transform, rB.wrap.style.transform, rC.wrap.style.transform].sort();
  assert.deepEqual(ys, ['translateY(100px)', 'translateY(132px)', 'translateY(164px)'], 'Fiber & measurementsCache nativeY must yield 3 collision-free slots');

  // Monotonic guard repairs colliding DOM fallback rows without Fiber/cache
  const sb2 = doc.createElement('div');
  sb2.setAttribute('data-testid', 'conversation-list-sidebar');
  const cv2 = doc.createElement('div');
  const d1 = makeConvWrapper(doc, { cid: 'd-1', title: 'D1', top: 40, height: 30, virtual: true });
  const d2 = makeConvWrapper(doc, { cid: 'd-2', title: 'D2', top: 40, height: 30, virtual: true });
  d1.wrap.offsetHeight = 30; d2.wrap.offsetHeight = 30;
  d1.wrap.setAttribute('data-sidebar-section-id', 'proj-dup');
  d2.wrap.setAttribute('data-sidebar-section-id', 'proj-dup');
  cv2.appendChild(d1.wrap); cv2.appendChild(d2.wrap);
  sb2.appendChild(cv2);
  sidebar.remove();
  doc.body.appendChild(sb2);
  ctrl.applyNow();
  assert.equal(ctrl.reorderById('proj:proj-dup', 'd-2', 'd-1', true), true);
  assert.notEqual(d1.wrap.style.transform, d2.wrap.style.transform, 'Monotonic slotYs guard must repair colliding fallback nativeY');

  // Switch back to main sidebar for zero-reflow DnD + pointer capture + global drag lock + R-04 checks
  sb2.remove();
  doc.body.appendChild(sidebar);
  ctrl.applyNow();
  let captured = null, released = null;
  rA.row.setPointerCapture = (id) => { captured = id; };
  rA.row.releasePointerCapture = (id) => { released = id; };

  doc.dispatchEvent({ type: 'pointerdown', button: 0, pointerId: 7, clientX: 40, clientY: 112, target: rA.row });
  win.dispatchEvent({ type: 'pointermove', pointerId: 7, clientX: 40, clientY: 140, preventDefault() {} });
  flushRaf();
  assert.equal(captured, 7, 'Must call setPointerCapture on drag activation');
  assert.equal(doc.documentElement.getAttribute('data-ag-cs-resizing'), '1');
  assert.equal(doc.documentElement.getAttribute('data-ag-cs-drag-sorting'), '1');
  assert.deepEqual(lockCalls, [true]);
  assert.deepEqual(routerCalls, [true]);
  assert.equal(canvas.getAttribute('data-ag-conv-drop-target'), null, 'R-04: virtual mode must not paint drop-target ring across entire canvas');
  const firstLine = doc.body.querySelector('.ag-conv-drop-line');
  const firstGhost = doc.body.querySelector('.ag-conv-drag-ghost');
  assert.ok(firstLine && firstGhost);
  assert.equal(firstLine.getAttribute('data-ag-prism-theme-pack-owned'), '1');
  assert.equal(firstGhost.getAttribute('data-ag-prism-theme-pack-owned'), '1');
  assert.equal(firstLine.getAttribute('data-ag-owned'), '1');
  assert.equal(firstGhost.getAttribute('data-ag-owned'), '1');

  // Steady-state pointermove frames must do 0 getBoundingClientRect / querySelectorAll and keep drop line mounted
  rectCalls = 0; qaCalls = 0;
  win.dispatchEvent({ type: 'pointermove', pointerId: 7, clientX: 40, clientY: 280, preventDefault() {} });
  flushRaf();
  assert.equal(rectCalls, 0, 'Steady-state pointermove rAF must perform 0 getBoundingClientRect calls');
  assert.equal(qaCalls, 0, 'Steady-state pointermove rAF must perform 0 querySelectorAll calls');
  assert.equal(doc.body.querySelector('.ag-conv-drop-line'), firstLine, 'Drop line stays mounted when hidden during drag');
  assert.equal(firstLine.style.opacity, '0');
  assert.equal(firstLine.style.visibility, 'hidden');

  win.dispatchEvent({ type: 'pointerup', pointerId: 7, clientX: 40, clientY: 280 });
  assert.equal(released, 7, 'Must release pointer capture cleanly on pointerup');
  assert.equal(doc.documentElement.getAttribute('data-ag-cs-resizing'), null);
  assert.equal(doc.documentElement.getAttribute('data-ag-cs-drag-sorting'), null);
  assert.deepEqual(lockCalls, [true, false]);
  assert.deepEqual(routerCalls, [true, false]);

  // R-04: click suppression ignores clicks outside sidebar, suppresses clicks inside sidebar
  let outsidePrevented = false;
  win.dispatchEvent({ type: 'click', target: doc.body, preventDefault() { outsidePrevented = true; }, stopPropagation() {} });
  assert.equal(outsidePrevented, false, 'R-04: click suppression must not swallow clicks outside sidebar');
  let insidePrevented = false;
  win.dispatchEvent({ type: 'click', target: rA.row, preventDefault() { insidePrevented = true; }, stopPropagation() {} });
  assert.equal(insidePrevented, true, 'R-04: click suppression still blocks trailing click inside sidebar');

  ctrl.destroy();
});
