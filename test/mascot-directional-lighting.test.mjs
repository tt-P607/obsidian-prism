// 桌宠 2.5D 方向性环境光照与背光剪影边缘光回归单测
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(import.meta.dirname, '..');
const rig = require(path.join(ROOT, 'dual-mascot-rig.js'));
const cdp = require(path.join(ROOT, 'cdp.js'));

const OX = 8;
const OY = 17;
const PX = 3;

function createDirectionalMockEnv({ width = 360, theme = 'dark' } = {}) {
  const byId = new Map();
  const winListeners = new Map();
  let drawLog = [];
  let rafCount = 0;

  const makeEl = (tag) => {
    const attrs = new Map();
    const listeners = new Map();
    const children = [];
    const el = {
      nodeType: 1,
      tagName: String(tag).toUpperCase(),
      id: '',
      className: '',
      textContent: '',
      clientWidth: width,
      width: 96,
      height: 84,
      dataset: {},
      parentNode: null,
      children,
      isConnected: true,
      style: {
        display: '', zIndex: '', transform: '', transition: '', cursor: '',
        pointerEvents: '', backgroundImage: '', overflow: '',
        setProperty(k, v) { this[k] = String(v); },
        removeProperty(k) { delete this[k]; },
      },
      setAttribute(k, v) {
        attrs.set(k, String(v));
        if (k === 'id') {
          if (el.id) byId.delete(el.id);
          el.id = String(v);
          byId.set(el.id, el);
        }
      },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      hasAttribute(k) { return attrs.has(k); },
      removeAttribute(k) { attrs.delete(k); },
      appendChild(ch) {
        if (ch.parentNode && ch.parentNode.children) {
          const prev = ch.parentNode.children.indexOf(ch);
          if (prev >= 0) ch.parentNode.children.splice(prev, 1);
        }
        children.push(ch);
        ch.parentNode = el;
        if (ch.id) byId.set(ch.id, ch);
        return ch;
      },
      removeChild(ch) {
        const idx = children.indexOf(ch);
        if (idx >= 0) children.splice(idx, 1);
        ch.parentNode = null;
        return ch;
      },
      remove() { if (el.parentNode) el.parentNode.removeChild(el); },
      addEventListener(t, fn) {
        if (!listeners.has(t)) listeners.set(t, new Set());
        listeners.get(t).add(fn);
      },
      removeEventListener(t, fn) { listeners.get(t)?.delete(fn); },
      dispatch(t, ev = {}) {
        const set = listeners.get(t);
        if (!set) return;
        const e = { type: t, button: 0, buttons: 1, pointerId: 1, preventDefault() {}, stopPropagation() {}, ...ev };
        for (const fn of [...set]) fn(e);
      },
      getBoundingClientRect() {
        return { left: 0, right: el.clientWidth || el.width || width, top: 0, bottom: el.height || 84, width: el.clientWidth || el.width || width, height: el.height || 84 };
      },
      getContext(kind) {
        if (kind !== '2d') return null;
        if (!el._mockCtx) {
          const stack = [];
          const ctx = {
            fillStyle: '',
            globalCompositeOperation: 'source-over',
            imageSmoothingEnabled: false,
            setTransform() {},
            clearRect() {},
            save() { stack.push({ op: ctx.globalCompositeOperation, fill: ctx.fillStyle }); },
            restore() {
              const s = stack.pop();
              if (s) { ctx.globalCompositeOperation = s.op; ctx.fillStyle = s.fill; }
            },
            translate() {},
            scale() {},
            rotate() {},
            beginPath() {},
            rect() {},
            clip() {},
            drawImage() {},
            createRadialGradient(x0, y0, r0, x1, y1, r1) {
              const stops = [];
              return {
                _kind: 'radial',
                x0, y0, r0, x1, y1, r1, stops,
                addColorStop(o, col) { stops.push([o, col]); },
              };
            },
            fillRect(x, y, w, h) {
              if (ctx.fillStyle && typeof ctx.fillStyle === 'object' && ctx.fillStyle._kind === 'radial') {
                drawLog.push({
                  canvas: el,
                  op: ctx.globalCompositeOperation,
                  x, y, w, h,
                  grad: ctx.fillStyle,
                });
              }
            },
          };
          el._mockCtx = ctx;
        }
        return el._mockCtx;
      },
    };
    return el;
  };

  const html = makeEl('html');
  html.setAttribute('data-ag-cs-theme', theme);
  html.setAttribute('data-ag-cs-accent', 'follow');
  html.setAttribute('data-ag-cs-palette', 'obsidian');
  const head = makeEl('head');
  const body = makeEl('body');
  html.appendChild(head);
  html.appendChild(body);

  const win = {
    devicePixelRatio: 1,
    addEventListener(t, fn) {
      if (!winListeners.has(t)) winListeners.set(t, new Set());
      winListeners.get(t).add(fn);
    },
    removeEventListener(t, fn) { winListeners.get(t)?.delete(fn); },
    dispatch(t, ev = {}) {
      const set = winListeners.get(t);
      if (!set) return;
      const e = { type: t, button: 0, buttons: 1, pointerId: 1, preventDefault() {}, stopPropagation() {}, ...ev };
      for (const fn of [...set]) fn(e);
    },
    requestAnimationFrame: () => { rafCount += 1; return rafCount; },
    cancelAnimationFrame() {},
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  };

  const doc = {
    hidden: false,
    documentElement: html,
    head,
    body,
    defaultView: win,
    createElement(tag) {
      const n = makeEl(tag);
      n.ownerDocument = doc;
      return n;
    },
    getElementById(id) { return byId.get(id) || null; },
    querySelector(sel) { return sel && sel.startsWith('#') ? byId.get(sel.slice(1)) || null : null; },
    addEventListener() {},
    removeEventListener() {},
  };
  html.ownerDocument = head.ownerDocument = body.ownerDocument = doc;
  const hostEl = doc.createElement('div');
  hostEl.clientWidth = width;
  body.appendChild(hostEl);

  return {
    doc, win, html, hostEl,
    clearLog() { drawLog = []; },
    getLog() { return drawLog; },
    getRafCount() { return rafCount; },
  };
}

function dragActorToDeltaX(actorEl, win, dx) {
  actorEl.dispatch('pointerdown', { clientX: 200, clientY: 50, button: 0, buttons: 1, pointerId: 7 });
  win.dispatch('pointermove', { clientX: 200 + dx, clientY: 50, buttons: 1, pointerId: 7 });
  win.dispatch('pointerup', { clientX: 200 + dx, clientY: 50, buttons: 0, pointerId: 7 });
}

function rectsOverlap(a, b) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

function maxStopAlpha(grad) {
  let maxA = 0;
  for (const [, col] of grad.stops) {
    const m = /rgba\([^,]+,[^,]+,[^,]+,\s*([\d.]+)\)/.exec(col);
    if (m) maxA = Math.max(maxA, Number(m[1]));
  }
  return maxA;
}

test('1) Prop on RIGHT (hDir > 0): illuminates ONLY right cheek/flank edge, 0 wash on center chest or left flank', () => {
  const env = createDirectionalMockEnv({ width: 360, theme: 'dark' });
  const stage = rig.mountDualMascotStage(env.hostEl, {
    camp: 'claude',
    mascot: 'r:c1',
    miniPileEnabled: false,
    reducedMotion: true,
    habitatSeed: 0,
  });
  try {
    // Push Clawd to the left of right-corner prop (habX=320) via popoverRightWidth=110 => cx ~ 210, dxH ~ -110 < -24 => hDir > 0
    stage.setState({ popoverRightWidth: 110 });
    stage.setHabitatPreview('books');
    env.clearLog();
    stage.setHabitatPreview('lamp');

    const snap = stage.getDebugState();
    const clawd = snap.actors.find((a) => a.id === 'clawd');
    assert.ok(clawd, 'Clawd must exist');
    assert.match(clawd.renderCache.tintState, /:h[1-9]\d*_[12]_amber_1$/, `Expected positive hDir (prop right), got ${clawd.renderCache.tintState}`);

    const draws = env.getLog();
    assert.ok(draws.length >= 2, `Expected directional side + rim draws, got ${draws.length}`);
    for (const d of draws) {
      assert.equal(d.op, 'source-atop', 'Side lighting must only use source-atop (no behind halo)');
      assert.ok(d.x >= (OX + 10) * PX, `Right-side light fillRect.x (${d.x}) must stay strictly on right flank >= ${(OX + 10) * PX}`);
    }
    const leftAndChestBox = { x: 0, y: 0, w: (OX + 10) * PX, h: 84 };
    for (const d of draws) {
      assert.equal(rectsOverlap(d, leftAndChestBox), false, 'Right-side light must NOT touch chest center or left flank');
    }
  } finally {
    stage.dispose();
  }
});

test('2) Prop DIRECTLY BEHIND (hDir === 0): 0 frontal chest wash, outer top/side hairline rims + restrained destination-over backlit aura', () => {
  const env = createDirectionalMockEnv({ width: 360, theme: 'dark' });
  const stage = rig.mountDualMascotStage(env.hostEl, {
    camp: 'claude',
    mascot: 'r:c1',
    miniPileEnabled: false,
    reducedMotion: true,
    habitatSeed: 0,
  });
  try {
    const actorEl = env.hostEl.children.find((n) => n.className && n.className.includes('ag-v2-mascot-actor'));
    assert.ok(actorEl, 'Clawd actor element must exist');
    // Drag Clawd all the way to the right edge so cx sits directly in front of habX=320 (abs(dxH) <= 24 => hDir === 0)
    dragActorToDeltaX(actorEl, env.win, 260);
    stage.setHabitatPreview('books');
    env.clearLog();
    stage.setHabitatPreview('lantern');
    stage.stepTick(0);

    const snap = stage.getDebugState();
    const clawd = snap.actors.find((a) => a.id === 'clawd');
    assert.ok(Math.abs(clawd.worldCx - (360 - 40)) <= 24, `Expected Clawd in front of prop (habX=320), got worldCx=${clawd.worldCx}`);
    assert.match(clawd.renderCache.tintState, /:h[1-9]\d*_0_amber_1$/, `Expected backlit hDir=0, got ${clawd.renderCache.tintState}`);

    const draws = env.getLog();
    const atopDraws = draws.filter((d) => d.op === 'source-atop');
    const haloDraws = draws.filter((d) => d.op === 'destination-over');
    assert.equal(atopDraws.length, 3, 'Backlit mode must draw top + left + right outer silhouette hairline rims');
    assert.equal(haloDraws.length, 1, 'Backlit mode must draw exactly 1 behind-silhouette destination-over aura');

    // Front chest/face interior box must receive ZERO source-atop lighting!
    const chestInterior = { x: (OX + 3) * PX, y: (OY + 2) * PX, w: 10 * PX, h: 7 * PX };
    for (const d of atopDraws) {
      assert.equal(
        rectsOverlap(d, chestInterior),
        false,
        `Backlit source-atop rim (${JSON.stringify({ x: d.x, y: d.y, w: d.w, h: d.h })}) must NOT overlap front chest interior`
      );
    }
    assert.ok(maxStopAlpha(haloDraws[0].grad) <= 0.18, `Backlit destination-over halo alpha (${maxStopAlpha(haloDraws[0].grad)}) must stay restrained <= 0.18`);
  } finally {
    stage.dispose();
  }
});

test('3) Prop on LEFT (hDir < 0): illuminates ONLY left cheek/flank edge, 0 wash on center chest or right flank', () => {
  // Narrow stage (width=50 -> habX=max(24,10)=24; stageBoundsX allows maxX=96 -> cx up to 74 => dxH = +50 > +24 => hDir < 0)
  const env = createDirectionalMockEnv({ width: 50, theme: 'dark' });
  const stage = rig.mountDualMascotStage(env.hostEl, {
    camp: 'claude',
    mascot: 'r:c1',
    miniPileEnabled: false,
    reducedMotion: true,
    habitatSeed: 0,
  });
  try {
    const actorEl = env.hostEl.children.find((n) => n.className && n.className.includes('ag-v2-mascot-actor'));
    dragActorToDeltaX(actorEl, env.win, 120);
    stage.setHabitatPreview('books');
    env.clearLog();
    stage.setHabitatPreview('lamp');
    stage.stepTick(0);

    const snap = stage.getDebugState();
    const clawd = snap.actors.find((a) => a.id === 'clawd');
    assert.match(clawd.renderCache.tintState, /:h[1-9]\d*_-[12]_amber_1$/, `Expected negative hDir (prop left), got ${clawd.renderCache.tintState}`);

    const draws = env.getLog();
    assert.ok(draws.length >= 2, `Expected left-flank directional draws, got ${draws.length}`);
    for (const d of draws) {
      assert.equal(d.op, 'source-atop', 'Left-side lighting must only use source-atop');
      assert.ok(d.x + d.w <= (OX + 6) * PX, `Left-side light right edge (${d.x + d.w}) must stay strictly on left flank <= ${(OX + 6) * PX}`);
    }
    const chestAndRightBox = { x: (OX + 6) * PX, y: 0, w: 96 - (OX + 6) * PX, h: 84 };
    for (const d of draws) {
      assert.equal(rectsOverlap(d, chestAndRightBox), false, 'Left-side light must NOT touch chest center or right flank');
    }
  } finally {
    stage.dispose();
  }
});

test('4) Zero extra rAF / 0fps idle static cache / still-life 0 lighting / Law 2 & Ch10 budgets preserved', () => {
  const env = createDirectionalMockEnv({ width: 360, theme: 'dark' });
  const stage = rig.mountDualMascotStage(env.hostEl, {
    camp: 'claude',
    mascot: 'r:c1',
    miniPileEnabled: false,
    reducedMotion: true,
    habitatSeed: 0,
  });
  try {
    stage.setHabitatPreview('lamp');
    const rafBefore = env.getRafCount();
    const drawsBefore = stage.getLayoutSnapshot().perf.canvasDraws;
    stage.stepTick(0);
    stage.stepTick(0);
    assert.equal(stage.getLayoutSnapshot().perf.canvasDraws, drawsBefore, 'Idle static frame must hit rc cache with 0 redraws');
    assert.equal(env.getRafCount(), rafBefore, 'Directional lighting must spawn 0 extra rAFs');

    env.clearLog();
    stage.setHabitatPreview('books');
    assert.equal(env.getLog().length, 0, 'Still-life prop must emit 0 directional light draws');
  } finally {
    stage.dispose();
  }

  const rigDir = path.join(ROOT, 'vendor', 'clawd-mascot', 'rig');
  const rigPartBytes = fs
    .readdirSync(rigDir)
    .filter((n) => n.endsWith('.js'))
    .reduce((sum, n) => sum + fs.statSync(path.join(rigDir, n)).size, 0);
  const rigBytes = fs.statSync(path.join(ROOT, 'dual-mascot-rig.js')).size + rigPartBytes;
  assert.ok(rigBytes <= 230380, `dual-mascot-rig.js + rig/*.js (${rigBytes} B) must remain <= 230,380 B Law 2 cap`);
  const chMascot = cdp.findChannel('mascot');
  const ch10 = chMascot.build({ ...cdp.DEFAULT_CONFIG, mascot: 'crab' }, { noDiskCache: true });
  assert.ok(
    Buffer.byteLength(ch10, 'utf8') <= chMascot.budgetBytes,
    `Compiled Ch10 mascot must remain <= ${chMascot.budgetBytes} B`
  );
});
