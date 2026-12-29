// Ch20 Prism Dock + Ch10.5 Mascot Codex Single-Surface Specimen Card & Swiss Status Header regression tests
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { createSettingsMiniDom, assertCssHygiene, assertFileHygiene } from './helpers/mini-dom.mjs';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(import.meta.dirname, '..');
const DOCK_DIR = path.join(ROOT, 'vendor', 'prism-dock');
const RUNTIME_DIR = path.join(ROOT, 'src', 'runtime');
const cdp = require(path.join(ROOT, 'cdp.js'));

const DOM_SINK_RE = /\b(?:innerHTML|outerHTML|insertAdjacentHTML)\b/;
const TRADEMARK_RE = /\b(?:Claude|Gemini|GPT|DeepSeek)\b/i;

function findUniversalSelectors(css) {
  const clean = String(css || '').replace(/\/\*[\s\S]*?\*\//g, '');
  const hits = [];
  let depth = 0;
  let buf = '';
  for (const ch of clean) {
    if (ch === '{') {
      if (depth === 0) {
        const header = buf.trim();
        if (header && !header.startsWith('@') && header.replace(/\[[^\]]*\]/g, '').includes('*')) {
          hits.push(header);
        }
      }
      depth += 1;
      buf = '';
    } else if (ch === '}') {
      depth = Math.max(0, depth - 1);
      buf = '';
    } else if (depth === 0) {
      buf += ch;
    }
  }
  return hits;
}

function createMascotDockEnv({ withCanvas2d = false, withCodexChannel = true, extraGlobals = {} } = {}) {
  const { doc } = createSettingsMiniDom();
  const origCreate = doc.createElement.bind(doc);
  const canvasCalls = [];

  const patchEl = (node) => {
    if (!node || node.__agCodexTestPatched) return node;
    node.__agCodexTestPatched = true;
    node.replaceChildren = (...next) => {
      while (node.children.length) node.removeChild(node.children[0]);
      for (const ch of next) {
        if (typeof ch === 'string') node.appendChild(doc.createTextNode(ch));
        else if (ch) node.appendChild(ch);
      }
    };
    const styleProps = new Map();
    node.style = {
      cssText: '',
      setProperty(k, v) { styleProps.set(String(k), String(v ?? '')); node.style[k] = String(v ?? ''); },
      removeProperty(k) { styleProps.delete(String(k)); delete node.style[k]; },
      getPropertyValue(k) { return styleProps.get(String(k)) || node.style[k] || ''; },
    };
    if (withCanvas2d && node.tagName === 'CANVAS') {
      const draws = [];
      node.__draws = draws;
      node.getContext = (mode) => {
        if (mode !== '2d') return null;
        return {
          fillStyle: '',
          imageSmoothingEnabled: true,
          clearRect(x, y, w, h) { draws.push({ op: 'clear', x, y, w, h }); },
          fillRect(x, y, w, h) {
            draws.push({ op: 'fill', fillStyle: this.fillStyle, x, y, w, h });
            canvasCalls.push({ node, x, y, w, h });
          },
        };
      };
    }
    node.attachShadow = ({ mode = 'open' } = {}) => {
      const sr = patchEl(origCreate('shadow-root'));
      sr.nodeType = 11;
      sr.mode = mode;
      sr.host = node;
      node.shadowRoot = sr;
      return sr;
    };
    return node;
  };

  doc.createElement = (tag) => patchEl(origCreate(tag));
  doc.createTextNode = (text) => ({
    nodeType: 3,
    tagName: '#TEXT',
    textContent: String(text ?? ''),
    children: [],
    parentElement: null,
    parentNode: null,
    classList: { contains: () => false },
    hasAttribute: () => false,
    getAttribute: () => null,
  });
  patchEl(doc.documentElement);
  patchEl(doc.head);
  patchEl(doc.body);

  const winBus = new Map();
  let rafCount = 0;
  const sandbox = {
    document: doc,
    console,
    setTimeout,
    clearTimeout,
    requestAnimationFrame: () => { rafCount += 1; return rafCount; },
    cancelAnimationFrame: () => {},
    addEventListener(t, fn) { if (!winBus.has(t)) winBus.set(t, new Set()); winBus.get(t).add(fn); },
    removeEventListener(t, fn) { winBus.get(t)?.delete(fn); },
    dispatchEvent(ev) { for (const fn of [...(winBus.get(ev?.type) || [])]) fn(ev); },
    ...extraGlobals,
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  const vmCtx = vm.createContext(sandbox);

  if (withCodexChannel) {
    for (const name of ['mascot-bond-i18n.js', 'mascot-codex-theme.js', 'mascot-codex-ui.js']) {
      const fp = path.join(RUNTIME_DIR, name);
      vm.runInContext(fs.readFileSync(fp, 'utf8'), vmCtx, { filename: fp });
    }
  }

  for (const name of [
    'dock-i18n-cjk.js', 'dock-i18n-latin.js',
    'dock-i18n-v2-cjk.js', 'dock-i18n-v2-latin.js', 'dock-i18n-v2-vi.js', 'dock-i18n-v2-pt-br.js',
    'dock-i18n-v3-cjk.js', 'dock-i18n-v3-latin.js',
    'dock-bridges.js', 'dock-store.js', 'dock-ui-kit.js', 'dock-specimen.js', 'dock-tab-mascot.js',
  ]) {
    const fp = path.join(DOCK_DIR, name);
    vm.runInContext(fs.readFileSync(fp, 'utf8'), vmCtx, { filename: fp });
  }

  return { doc, sandbox, canvasCalls, getRafCount: () => rafCount };
}

test('1. Decoupled Ch10.5/Ch20 Swiss v3 hygiene, font-variation-settings reset, >=5-char CSS vars, and all-locale budgets', () => {
  const tokensPath = path.join(DOCK_DIR, 'dock-tokens.css');
  const mascotPath = path.join(DOCK_DIR, 'dock-tab-mascot.js');
  const themePath = path.join(RUNTIME_DIR, 'mascot-codex-theme.js');
  assertFileHygiene([tokensPath, mascotPath, themePath]);

  const tokensCss = fs.readFileSync(tokensPath, 'utf8');
  const mascotBuf = fs.readFileSync(mascotPath);
  const mascotJs = mascotBuf.toString('utf8');
  assert.ok(mascotBuf.length <= 40960, `dock-tab-mascot.js ${mascotBuf.length} B must be <= 40,960 B`);
  assert.ok(mascotJs.split('\n').length <= 800, 'dock-tab-mascot.js must stay <= 800 lines');
  assert.equal(DOM_SINK_RE.test(mascotJs), false, 'dock-tab-mascot.js must contain 0 innerHTML sinks');
  assertCssHygiene(tokensCss, 'dock-tokens.css');
  assert.match(tokensCss, /:host\s*\{[^}]*font-variation-settings:\s*normal/, 'dock-tokens.css :host must reset host variable-font width squish');

  const themeMod = require(themePath);
  const codexCss = themeMod.CODEX_CSS;
  assertCssHygiene(codexCss, 'mascot-codex-theme.js CODEX_CSS');
  assert.deepEqual(findUniversalSelectors(codexCss), [], 'CODEX_CSS must contain 0 * universal selectors');
  const cssVars = [...new Set([...codexCss.matchAll(/--([A-Za-z0-9_-]+)/g)].map((m) => m[1]))];
  assert.deepEqual(cssVars.filter((v) => v.startsWith('_')), [], 'CODEX_CSS must contain 0 --_* variables');
  assert.deepEqual(cssVars.filter((v) => v.length < 5), [], 'every --* variable in CODEX_CSS must have >= 5 chars after --');

  for (const selector of [
    '.prism-codex-card', '.dock-group .prism-codex-card', '.prism-codex-head', '.prism-codex-pct',
    '.prism-codex-track', '.prism-codex-track-fill', '.prism-codex-sep', '.prism-codex-pets',
    '.prism-codex-pet-btn', '.prism-codex-pet-cv', '.prism-codex-live-dot',
    '.dock-modal-card[data-ag-codex-shell="1"]',
  ]) {
    assert.ok(codexCss.includes(selector), `CODEX_CSS must define ${selector}`);
  }
  assert.match(codexCss, /\.prism-codex-card[^{]*\{[^}]*background:\s*transparent/, '.prism-codex-card must be single-surface transparent');
  assert.match(codexCss, /\.dock-modal-card\[data-ag-codex-shell="1"\][^}]*min\(660px,calc\(100vw - 32px\)\)/);
  assert.ok(codexCss.includes('font-variation-settings:normal'), 'CODEX_CSS must reset font-variation-settings');

  // Verify ALL 11 locales + auto stay within Ch20 budget (294,912 B) and Ch10.5 stays within 65,536 B
  for (const lang of ['en', 'zh-CN', 'zh-TW', 'ja', 'ko', 'es', 'fr', 'de', 'tr', 'vi', 'pt-BR', 'auto']) {
    const expr = cdp.buildPrismDockExpression({ ...cdp.DEFAULT_CONFIG, language: lang }, { noDiskCache: true });
    const bytes = Buffer.byteLength(expr, 'utf8');
    assert.ok(bytes > 0 && bytes <= 294912, `Ch20 (${lang}) compiled payload ${bytes} B must stay <= 294,912 B`);
    assert.ok(expr.includes('__agPrismDock'), `Ch20 (${lang}) compiled payload must mount __agPrismDock`);
  }
  const ch105 = cdp.buildMascotBondChannelExpression({ ...cdp.DEFAULT_CONFIG, mascot: 'crab' }, { noDiskCache: true });
  const ch105Bytes = Buffer.byteLength(ch105, 'utf8');
  assert.ok(ch105Bytes > 0 && ch105Bytes <= 65536, `Ch10.5 compiled payload ${ch105Bytes} B must stay <= 65,536 B`);
});

test('2. Resting fallback (Ch10.5 off) & active Ch10.5 2x2 specimen card, styleRoot/selectedPet routing, and 0fps canvas art', () => {
  const savedSnap = {
    v: 1,
    pets: { clawd: { xp: 380 }, cat: { xp: 95 }, dragon: { xp: 30 }, whale: { xp: 0 } },
    codex: { poke: { n: 3, p: ['clawd'] }, pet: { n: 2, p: ['cat'] }, feed_donut: { n: 1, p: ['clawd', 'cat'] } },
  };
  const lsMock = { getItem: (k) => (k === 'ag-prism:mascot-bond-v1' ? JSON.stringify(savedSnap) : null) };

  // Part A: Resting mode (Ch10.5 unloaded) -> slim fallback card + readBond localStorage + info toast on CTA
  {
    const toasts = [];
    const { doc, sandbox } = createMascotDockEnv({
      withCanvas2d: false,
      withCodexChannel: false,
      extraGlobals: { localStorage: lsMock },
    });
    const bridges = sandbox.__agPrismDockBridges;
    const state = { lang: 'zh-CN', config: { language: 'zh-CN', mascot: 'off' } };
    const ctx = {
      doc, win: sandbox, lang: 'zh-CN', state,
      uiKit: sandbox.__agPrismDockUiKit, bridges, specimen: sandbox.__agPrismDockSpecimen,
      el: bridges.createEl(doc), t: bridges.createTranslator(state, { doc, win: sandbox }),
      toast: (msg, tone) => toasts.push({ msg, tone }),
    };
    const info = sandbox.__agPrismDockModules.mascot.readBond(ctx);
    assert.deepEqual({ ...info }, { lv: 5, done: 3, total: 18 });
    const host = doc.createElement('div');
    sandbox.__agPrismDockModules.mascot.render(host, ctx);
    const sumEl = host.querySelector('[data-testid="prism-mascot-codex-summary"]');
    const openBtn = host.querySelector('[data-testid="prism-mascot-codex-open"]');
    assert.ok(sumEl.textContent.includes('Lv.5') && sumEl.textContent.includes('3/18'));
    assert.equal(openBtn.classList.contains('btn-primary'), true);
    openBtn.click();
    assert.equal(toasts.length, 1);
    assert.equal(toasts[0].tone, 'info');
  }

  // Part B: Mock DOM without canvas.getContext with Ch10.5 loaded -> strict Mock DOM safety
  {
    const { doc, sandbox } = createMascotDockEnv({
      withCanvas2d: false,
      withCodexChannel: true,
      extraGlobals: { localStorage: lsMock },
    });
    const bridges = sandbox.__agPrismDockBridges;
    const state = { lang: 'zh-CN', config: { language: 'zh-CN', mascot: 'crab' } };
    const host = doc.createElement('div');
    sandbox.__agPrismDockModules.mascot.render(host, {
      doc, win: sandbox, lang: 'zh-CN', state,
      uiKit: sandbox.__agPrismDockUiKit, bridges, specimen: sandbox.__agPrismDockSpecimen,
      el: bridges.createEl(doc), t: bridges.createTranslator(state, { doc, win: sandbox }),
    });
    assert.equal(host.querySelectorAll('.prism-codex-pet-cv').length, 4, 'Mock DOM without getContext must still render 4 canvases cleanly');
  }

  // Part C: Full 2D canvas + Ch10.5 loaded -> single-surface 2x2 specimen card, 0 rAF, pixel art & modal routing
  const codexOpens = [];
  const artCalls = [];
  const cleanups = [];
  const { doc, sandbox, getRafCount } = createMascotDockEnv({
    withCanvas2d: true,
    withCodexChannel: true,
    extraGlobals: { localStorage: lsMock },
  });
  const realCodexUi = sandbox.__agPrismMascotCodexUi;
  const origOpenCodex = realCodexUi.openCodex.bind(realCodexUi);
  sandbox.__agPrismMascotCodexUi = {
    ...realCodexUi,
    openCodex: (o) => { codexOpens.push(o); return { ok: true }; },
  };
  const bridges = sandbox.__agPrismDockBridges;
  const mascotMod = sandbox.__agPrismDockModules.mascot;
  const dockHost = doc.createElement('div');
  const shadow = dockHost.attachShadow({ mode: 'open' });
  const tabContainer = doc.createElement('div');
  shadow.appendChild(tabContainer);

  const makeCtx = (lang = 'zh-CN', mascot = 'crab') => {
    const state = { lang, config: { language: lang, mascot } };
    return {
      doc, win: sandbox, shadow, lang, state,
      uiKit: sandbox.__agPrismDockUiKit, bridges, specimen: sandbox.__agPrismDockSpecimen,
      el: bridges.createEl(doc), t: bridges.createTranslator(state, { doc, win: sandbox }),
      openModal: () => ({ close() {} }),
      toast: () => {},
      onTabCleanup: (fn) => cleanups.push(fn),
      patchConfig: (p) => { Object.assign(state.config, p); return Promise.resolve({ ok: true }); },
    };
  };

  mascotMod.render(tabContainer, makeCtx('zh-CN', 'off'));
  assert.equal(getRafCount(), 0, 'Codex specimen card must stay strictly 0fps (0 rAF)');
  assert.ok(shadow.querySelector(`#${realCodexUi.STYLE_ID}`), 'mountDockSummaryCard must inject CODEX_CSS into ShadowRoot');

  const cardSec = tabContainer.querySelector('[data-testid="prism-mascot-codex-card"]');
  assert.ok(cardSec && cardSec.getAttribute('data-dock-section') === 'mascot-codex');
  const innerCard = cardSec.querySelector('.prism-codex-card');
  assert.equal(innerCard.classList.contains('ctrl-row'), false, 'Single-surface card must remove legacy nested ctrl-row box');

  const sumEl = cardSec.querySelector('[data-testid="prism-mascot-codex-summary"]');
  const pctEl = cardSec.querySelector('[data-testid="prism-mascot-codex-pct"]');
  const fillEl = cardSec.querySelector('[data-testid="prism-mascot-codex-progress-fill"]');
  const openBtn = cardSec.querySelector('[data-testid="prism-mascot-codex-open"]');
  assert.ok(sumEl.textContent.includes('Lv.5') && sumEl.textContent.includes('3/18'));
  assert.equal(pctEl.textContent, '17%');
  assert.equal(fillEl.style.width, '17%');
  assert.equal(openBtn.classList.contains('btn-primary'), true, 'Open Codex CTA must use high-visibility btn-primary');

  const expectedZh = [
    ['c', 'clawd', '火蟹', 'Lv.5'],
    ['k', 'cat', '暗影猫', 'Lv.3'],
    ['d', 'dragon', '星尘龙', 'Lv.2'],
    ['w', 'whale', '深海鲸', 'Lv.1'],
  ];
  for (const [key, kind, label, lvText] of expectedZh) {
    const btn = cardSec.querySelector(`[data-testid="prism-mascot-codex-pet-${key}"]`);
    assert.ok(btn, `Pet capsule ${key} must render`);
    assert.equal(btn.getAttribute('data-codex-pet'), kind);
    assert.ok(btn.textContent.includes(label), `Capsule ${key} must show ${label}`);
    assert.ok(btn.textContent.includes(lvText), `Capsule ${key} must show ${lvText}`);
    assert.equal(TRADEMARK_RE.test(btn.textContent), false);
    const dot = btn.querySelector('.prism-codex-live-dot');
    assert.equal(dot.classList.contains('is-on'), false, 'Resting mascot=off must keep active dots off');
    const cv = btn.querySelector('.prism-codex-pet-cv');
    assert.equal(cv.width, 22);
    assert.equal(cv.height, 16);
    assert.ok(cv.__draws.filter((d) => d.op === 'fill').length >= 4, `Static pixel fallback must paint ${kind} without clipping`);
    for (const d of cv.__draws.filter((x) => x.op === 'fill')) {
      assert.ok(d.x >= 0 && d.x + d.w <= 22 && d.y >= 0 && d.y + d.h <= 16, `Fallback sprite ${kind} must stay inside 22x16`);
    }
  }

  openBtn.click();
  assert.equal(codexOpens.length, 1);
  assert.equal(codexOpens[0].styleRoot, shadow);
  assert.equal(codexOpens[0].selectedPet, undefined);

  for (const [key, kind] of [['c', 'clawd'], ['k', 'cat'], ['d', 'dragon'], ['w', 'whale']]) {
    cardSec.querySelector(`[data-testid="prism-mascot-codex-pet-${key}"]`).click();
    assert.equal(codexOpens.at(-1).styleRoot, shadow);
    assert.equal(codexOpens.at(-1).selectedPet, kind);
  }

  // Prefer __agPrismMascotArt.drawMainActor when loaded (Lv.5 -> 'happy', Lv.<5 -> 'idle', ox=3, oy=4, px=1, noShadow:true)
  sandbox.__agPrismMascotArt = {
    drawMainActor(ctx, kind, pose, tick, ox, oy, px, opts) {
      artCalls.push({ kind, pose, tick, ox, oy, px, noShadow: !!opts?.noShadow });
      ctx.fillRect(ox, oy, 4, 4);
      return 3;
    },
  };
  mascotMod.render(tabContainer, makeCtx('en', 'crab'));
  assert.equal(artCalls.length, 4);
  assert.deepEqual(
    artCalls.map((c) => [c.kind, c.pose, c.tick, c.ox, c.oy, c.px, c.noShadow]),
    [
      ['clawd', 'happy', 0, 3, 4, 1, true],
      ['cat', 'idle', 0, 3, 4, 1, true],
      ['dragon', 'idle', 0, 3, 4, 1, true],
      ['whale', 'idle', 0, 3, 4, 1, true],
    ]
  );
  for (const loc of ['en', 'ja', 'ko', 'es', 'fr', 'de', 'tr', 'vi', 'pt-BR']) {
    mascotMod.render(tabContainer, makeCtx(loc, 'crab'));
    assert.equal(TRADEMARK_RE.test(tabContainer.querySelector('[data-testid="prism-mascot-codex-card"]').textContent), false, `0 trademarks in ${loc}`);
  }

  // Tab cleanup disposes Dock specimen card and releases ref-counted CODEX_CSS in ShadowRoot
  for (const fn of cleanups) fn();
  assert.equal(shadow.querySelector(`#${realCodexUi.STYLE_ID}`), null, 'Tab cleanup must release CODEX_CSS from ShadowRoot');
  assert.equal(typeof origOpenCodex, 'function');
});

test('3. Swiss top status header reflects actual preset / custom r:* roster and live-syncs with pet dots & bond events', () => {
  const { doc, sandbox } = createMascotDockEnv({
    withCanvas2d: true,
    withCodexChannel: true,
    extraGlobals: {
      localStorage: {
        getItem: (k) => (k === 'ag-prism:mascot-bond-v1'
          ? JSON.stringify({ v: 1, pets: { clawd: { xp: 40 } }, codex: { poke: { n: 1, p: ['clawd'] } } })
          : null),
      },
    },
  });
  const bridges = sandbox.__agPrismDockBridges;
  const mascotMod = sandbox.__agPrismDockModules.mascot;
  const packs = sandbox.__agPrismDockI18n.packs['zh-CN'];
  const cleanups = [];

  const renderFor = (mascotVal) => {
    const state = { lang: 'zh-CN', config: { language: 'zh-CN', mascot: mascotVal } };
    const host = doc.createElement('div');
    const ctx = {
      doc, win: sandbox, lang: 'zh-CN', state,
      uiKit: sandbox.__agPrismDockUiKit, bridges, specimen: sandbox.__agPrismDockSpecimen,
      el: bridges.createEl(doc), t: bridges.createTranslator(state, { doc, win: sandbox }),
      patchConfig: (p) => { Object.assign(state.config, p); return Promise.resolve({ ok: true }); },
      onTabCleanup: (fn) => cleanups.push(fn),
    };
    mascotMod.render(host, ctx);
    return { host, state };
  };

  const getPetDot = (h, k) => h.querySelector(`[data-testid="prism-mascot-codex-pet-${k}"]`)?.querySelector('.prism-codex-live-dot');
  const getPetFill = (h, k) => h.querySelector(`[data-testid="prism-mascot-codex-pet-${k}"]`)?.querySelector('.prism-codex-pet-fill');

  // Verify initial status header across all presets + custom r:*
  {
    const { host } = renderFor('quad');
    const bar = host.querySelector('[data-testid="prism-mascot-status-bar"]');
    assert.ok(bar, 'Swiss status bar must render');
    assert.ok(bar.textContent.includes(packs.masQuad), `quad must show "${packs.masQuad}", got "${bar.textContent}"`);
    assert.equal(bar.textContent.includes(packs.masCrab), false, 'quad must NEVER hardcode masCrab');
    assert.equal(bar.querySelector('.swiss-signal-dot').classList.contains('is-off'), false);
    for (const k of ['c', 'k', 'd', 'w']) {
      assert.equal(getPetDot(host, k).classList.contains('is-on'), true);
    }
  }
  {
    const { host } = renderFor('minis');
    assert.ok(host.querySelector('[data-testid="prism-mascot-status-bar"]').textContent.includes(packs.masMinis));
  }
  {
    const { host } = renderFor('quad-minis');
    assert.ok(host.querySelector('[data-testid="prism-mascot-status-bar"]').textContent.includes(packs.masQuadMinis));
  }
  {
    const { host } = renderFor('r:c1,d1');
    const txt = host.querySelector('[data-testid="prism-mascot-status-bar"]').textContent;
    assert.ok(txt.includes('火蟹 + 星尘龙'), `custom r:c1,d1 must join active role names with " + ", got "${txt}"`);
    assert.equal(getPetDot(host, 'c').classList.contains('is-on'), true);
    assert.equal(getPetDot(host, 'k').classList.contains('is-on'), false);
    assert.equal(getPetDot(host, 'd').classList.contains('is-on'), true);
    assert.equal(getPetDot(host, 'w').classList.contains('is-on'), false);
  }

  // Live updates on preset radio click (syR) AND ag-prism:mascot-bond-updated (onBondEv)
  const { host } = renderFor('crab');
  const bar = host.querySelector('[data-testid="prism-mascot-status-bar"]');
  assert.ok(bar.textContent.includes(packs.masCrab));
  assert.ok(bar.textContent.includes('Lv.2 \u00b7 1/18'));
  assert.equal(getPetDot(host, 'c').classList.contains('is-on'), true);
  assert.equal(getPetDot(host, 'd').classList.contains('is-on'), false);

  host.querySelector('[data-mascot-preset="quad"]').click();
  assert.ok(bar.textContent.includes(packs.masQuad));
  assert.equal(getPetDot(host, 'd').classList.contains('is-on'), true);
  assert.equal(getPetDot(host, 'w').classList.contains('is-on'), true);

  host.querySelector('[data-mascot-preset="off"]').click();
  assert.ok(bar.textContent.includes(packs.masOff));
  assert.equal(bar.querySelector('.swiss-signal-dot').classList.contains('is-off'), true);
  for (const k of ['c', 'k', 'd', 'w']) {
    assert.equal(getPetDot(host, k).classList.contains('is-on'), false);
  }

  const nextCodex = {};
  for (let i = 0; i < 9; i++) nextCodex[`e${i}`] = { n: 1, p: ['whale'] };
  sandbox.dispatchEvent({
    type: 'ag-prism:mascot-bond-updated',
    detail: {
      snapshot: {
        v: 1,
        pets: { clawd: { xp: 40 }, cat: { xp: 100 }, dragon: { xp: 210 }, whale: { xp: 400 } },
        codex: nextCodex,
      },
    },
  });

  assert.ok(bar.textContent.includes(packs.masOff), 'onBondEv must preserve latest curRaw preset label');
  assert.ok(bar.textContent.includes('Lv.5 \u00b7 9/18'), `status bar meta must update to Lv.5 · 9/18, got "${bar.textContent}"`);
  assert.ok(host.querySelector('[data-testid="prism-mascot-codex-summary"]').textContent.includes('Lv.5'));
  assert.equal(host.querySelector('[data-testid="prism-mascot-codex-pct"]').textContent, '50%');
  assert.equal(host.querySelector('[data-testid="prism-mascot-codex-progress-fill"]').style.width, '50%');
  assert.ok(host.querySelector('[data-testid="prism-mascot-codex-pet-k"]').textContent.includes('Lv.3'));
  assert.ok(host.querySelector('[data-testid="prism-mascot-codex-pet-d"]').textContent.includes('Lv.4'));
  assert.ok(host.querySelector('[data-testid="prism-mascot-codex-pet-w"]').textContent.includes('Lv.5'));
  assert.equal(getPetFill(host, 'w').style.width, '100%');

  for (const fn of cleanups) fn();
});
