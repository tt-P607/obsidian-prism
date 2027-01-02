import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { readPeriodicSource } from './helpers/read-periodic-sources.mjs';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(import.meta.dirname, '..');
const PP_DIR = path.join(ROOT, 'vendor', 'periodic-picker');
const ES_DIR = path.join(ROOT, 'vendor', 'effort-slider');

const catalog = require(path.join(PP_DIR, 'model-catalog.js'));
const hostBridge = require(path.join(PP_DIR, 'host-bridge.js'));
const i18n9 = require(path.join(PP_DIR, 'periodic-i18n-9loc.js'));
const view2d = require(path.join(PP_DIR, 'periodic-2d-view.js'));
const effortSlider = require(path.join(ES_DIR, 'upstream-client.js'));
const sliderCoexist = require(path.join(ES_DIR, 'slider-coexist.js'));

function createMiniDomForPicker() {
  const attrsMap = new WeakMap();
  const listenersMap = new WeakMap();
  const makeNode = (tag) => {
    const attrs = Object.create(null);
    const listeners = new Map();
    const node = {
      nodeType: 1,
      tagName: String(tag || 'div').toUpperCase(),
      className: '',
      id: '',
      textContent: '',
      hidden: false,
      style: {
        _vars: Object.create(null),
        setProperty(k, v) { this._vars[k] = String(v); },
        removeProperty(k) { delete this._vars[k]; },
        getPropertyValue(k) { return this._vars[k] || ''; },
      },
      children: [],
      parentNode: null,
      classList: {
        add(c) { const s = new Set(String(node.className || '').split(/\s+/).filter(Boolean)); s.add(c); node.className = [...s].join(' '); },
        remove(c) { const s = new Set(String(node.className || '').split(/\s+/).filter(Boolean)); s.delete(c); node.className = [...s].join(' '); },
        contains(c) { return String(node.className || '').split(/\s+/).includes(c); },
      },
      get firstChild() { return this.children[0] || null; },
      get nextSibling() {
        if (!this.parentNode) return null;
        const idx = this.parentNode.children.indexOf(this);
        return idx >= 0 ? this.parentNode.children[idx + 1] || null : null;
      },
      setAttribute(k, v) { attrs[k] = String(v); if (k === 'id') this.id = String(v); },
      getAttribute(k) { return Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null; },
      hasAttribute(k) { return Object.prototype.hasOwnProperty.call(attrs, k); },
      removeAttribute(k) { delete attrs[k]; },
      appendChild(c) {
        if (c.parentNode) c.remove();
        c.parentNode = this;
        this.children.push(c);
        return c;
      },
      insertBefore(c, ref) {
        if (c.parentNode) c.remove();
        c.parentNode = this;
        const idx = this.children.indexOf(ref);
        if (idx >= 0) this.children.splice(idx, 0, c);
        else this.children.push(c);
        return c;
      },
      removeChild(c) {
        const idx = this.children.indexOf(c);
        if (idx >= 0) { this.children.splice(idx, 1); c.parentNode = null; }
        return c;
      },
      remove() { if (this.parentNode) this.parentNode.removeChild(this); },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      removeEventListener(type, fn) {
        const arr = listeners.get(type);
        if (!arr) return;
        const idx = arr.indexOf(fn);
        if (idx >= 0) arr.splice(idx, 1);
      },
      dispatchEvent(ev) {
        const arr = listeners.get(ev.type) || [];
        for (const fn of [...arr]) fn(ev);
        return true;
      },
      matches(sel) {
        for (const part of String(sel || '').split(',').map((s) => s.trim()).filter(Boolean)) {
          if (part.startsWith('#') && this.id === part.slice(1)) return true;
          if (part.startsWith('.') && this.classList.contains(part.slice(1))) return true;
          const am = /^\[([a-zA-Z0-9_-]+)(?:="([^"]*)")?\]$/.exec(part);
          if (am) {
            if (am[2] === undefined ? this.hasAttribute(am[1]) : this.getAttribute(am[1]) === am[2]) return true;
          }
        }
        return false;
      },
      closest(sel) {
        let cur = this;
        while (cur) { if (cur.matches(sel)) return cur; cur = cur.parentNode; }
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
        walk(this);
        return out;
      },
      querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
      getBoundingClientRect() { return { left: 20, top: 20, right: 200, bottom: 52, width: 180, height: 32 }; },
      contains(target) {
        let cur = target;
        while (cur) { if (cur === this) return true; cur = cur.parentNode; }
        return false;
      },
    };
    attrsMap.set(node, attrs);
    listenersMap.set(node, listeners);
    return node;
  };

  const docEl = makeNode('html');
  docEl.setAttribute('data-ag-cs-lang', 'en');
  const head = makeNode('head');
  const body = makeNode('body');
  docEl.appendChild(head);
  docEl.appendChild(body);
  const doc = {
    documentElement: docEl,
    head,
    body,
    createElement: makeNode,
    createElementNS: (_ns, tag) => makeNode(tag),
    getElementById: (id) => docEl.querySelector(`#${id}`),
    querySelector: (sel) => docEl.querySelector(sel),
    querySelectorAll: (sel) => docEl.querySelectorAll(sel),
    addEventListener: (t, fn) => docEl.addEventListener(t, fn),
    removeEventListener: (t, fn) => docEl.removeEventListener(t, fn),
  };
  const lsData = new Map();
  const win = {
    document: doc,
    innerWidth: 1280,
    innerHeight: 800,
    navigator: { language: 'en-US' },
    localStorage: {
      getItem: (k) => (lsData.has(k) ? lsData.get(k) : null),
      setItem: (k, v) => lsData.set(k, String(v)),
      removeItem: (k) => lsData.delete(k),
    },
    addEventListener() {},
    removeEventListener() {},
    setTimeout: (fn) => { fn(); return 1; },
    clearTimeout() {},
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
  };
  doc.defaultView = win;
  win.window = win;
  win.globalThis = win;
  return { win, doc, body, makeNode };
}

test('Ultra effort tier ordering (xhigh < ultra < max), parsing, 9/11-locale labels, and shared effort memory', () => {
  // 1) Ordering & labels in model-catalog and host-bridge
  assert.deepEqual(catalog.EFFORT_ORDER, ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'ultra', 'max']);
  assert.deepEqual(hostBridge.EFFORT_ORDER, ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'ultra', 'max']);
  assert.equal(catalog.EFFORT_LABELS.ultra, 'Ultra');
  assert.deepEqual(catalog.EFFORT_LABELS_ZH, { off: '无', minimal: '极低', low: '低', medium: '中', high: '高', xhigh: '极高', ultra: '极致', max: '最大' });
  assert.deepEqual(catalog.EFFORT_LABELS_ZH_TW, { off: '無', minimal: '極低', low: '低', medium: '中', high: '高', xhigh: '極高', ultra: '極致', max: '最大' });
  assert.equal(hostBridge.EFFORT_LABELS.ultra, 'Ultra');
  assert.equal(hostBridge.normalizeEffortToken('ultra'), 'ultra');
  assert.equal(hostBridge.normalizeEffortToken('极致'), 'ultra');
  assert.equal(hostBridge.normalizeEffortToken('極致思考'), 'ultra');
  assert.equal(hostBridge.normalizeEffortToken('无'), 'off');
  assert.equal(hostBridge.normalizeEffortToken('無'), 'off');
  assert.equal(catalog.parseElementModelLabel('Gemini 4 Carbon (无)').effort, 'off');

  // 2) Parsing parenthesized & family-prefixed bare Ultra
  for (const [label, expectedBase] of [
    ['Gemini Carbon (Ultra)', 'Gemini Carbon'],
    ['Gemini Carbon Ultra', 'Gemini Carbon'],
    ['Gemini 4 Carbon (Ultra)', 'Gemini 4 Carbon'],
    ['Gemini 4 Carbon Ultra', 'Gemini 4 Carbon'],
    ['Gemini 4 Carbon (极致)', 'Gemini 4 Carbon'],
    ['Gemini 4 Carbon 极致思考', 'Gemini 4 Carbon'],
    ['gemini-4-carbon-ultra', 'gemini-4-carbon'],
  ]) {
    const p = catalog.parseElementModelLabel(label);
    assert.ok(p, `Expected element parse for "${label}"`);
    assert.equal(p.slotZ, 6);
    assert.equal(p.symbol, 'C');
    assert.equal(p.effort, 'ultra');
    assert.equal(p.effortLabel, 'Ultra');
    assert.equal(p.baseName, expectedBase);
    assert.equal(p.variantSuffix, '');
  }

  // 3) All 6 tiers ordered low < medium < high < xhigh < ultra < max
  const grouped = catalog.matchGoogleElementModels([
    { label: 'Gemini 4 Carbon (Max)', value: 'c-max' },
    { label: 'Gemini 4 Carbon (Ultra)', value: 'c-ultra' },
    { label: 'Gemini 4 Carbon (Low)', value: 'c-low' },
    { label: 'Gemini 4 Carbon (XHigh)', value: 'c-xhigh' },
    { label: 'Gemini 4 Carbon (High)', value: 'c-high' },
    { label: 'Gemini 4 Carbon (Medium)', value: 'c-med' },
  ]);
  assert.deepEqual(
    grouped.byZ.get(6).levels.map((l) => l.effort),
    ['low', 'medium', 'high', 'xhigh', 'ultra', 'max']
  );

  // 4) 12-locale 3D i18n + 12-locale 2D i18n include ultra, ru, and official Antigravity 2.43+ zh-CN/zh-TW labels (0 CJK in non-CJK locales)
  assert.deepEqual(i18n9.getPack('zh-CN').eff, { off: '无', minimal: '极低', low: '低', medium: '中', high: '高', xhigh: '极高', ultra: '极致', max: '最大' });
  assert.deepEqual(i18n9.getPack('zh-TW').eff, { off: '無', minimal: '極低', low: '低', medium: '中', high: '高', xhigh: '極高', ultra: '極致', max: '最大' });
  assert.deepEqual(view2d.getI18nPack('zh-CN').effLabels, { off: '无', minimal: '极低', low: '低', medium: '中', high: '高', xhigh: '极高', ultra: '极致', max: '最大' });
  assert.deepEqual(view2d.getI18nPack('zh-TW').effLabels, { off: '無', minimal: '極低', low: '低', medium: '中', high: '高', xhigh: '極高', ultra: '極致', max: '最大' });
  assert.equal(view2d.getI18nPack('zh-CN').thinkAria, '推理等级');
  assert.equal(view2d.getI18nPack('zh-TW').thinkAria, '推理等級');
  const picker3dSrc = readPeriodicSource('periodic-picker.js');
  assert.ok(picker3dSrc.includes('|推理等级|推理等级|编排状态|'), '3D periodic-picker zh-CN effortTitle must align to 推理等级');
  assert.ok(picker3dSrc.includes('|推理等級|推理等級|編排狀態|'), '3D periodic-picker zh-TW effortTitle must align to 推理等級');
  const CJK_RE = /[\u3400-\u9FFF\uF900-\uFAFF]/;
  for (const loc of ['zh-CN', 'zh-TW', 'en', 'ja', 'ko', 'es', 'fr', 'de', 'tr', 'vi', 'pt-BR', 'ru']) {
    const pk3 = i18n9.getPack(loc);
    const pk2 = view2d.getI18nPack(loc);
    assert.ok(pk3.eff.ultra, `3D i18n pack ${loc} must define eff.ultra`);
    assert.ok(pk2.effLabels.ultra, `2D i18n pack ${loc} must define effLabels.ultra`);
    if (loc !== 'zh-CN' && loc !== 'zh-TW' && loc !== 'ja') {
      assert.equal(CJK_RE.test(pk3.eff.ultra), false, `3D ${loc} eff.ultra must contain 0 CJK`);
      assert.equal(CJK_RE.test(pk2.effLabels.ultra), false, `2D ${loc} effLabels.ultra must contain 0 CJK`);
    }
    const sliced = i18n9.sliceRuntimeScript(loc);
    const sb = { globalThis: null }; sb.globalThis = sb;
    vm.runInNewContext(sliced, sb);
    if (loc !== 'en') {
      assert.equal(sb.__agPeriodicI18n9Loc.getPack(loc).eff.ultra, pk3.eff.ultra, `sliceRuntimeScript(${loc}) must preserve eff.ultra`);
    }
  }

  // 5) Shared effort memory persists 'ultra' into localStorage + effortMemoryMap
  const env = createMiniDomForPicker();
  const savedBatches = [];
  env.win.__agPrism = { saveSettingsBatch: (b) => savedBatches.push(b) };
  assert.equal(hostBridge.writeSharedEffortMemory(env.win, env.doc, 'Gemini 4 Carbon', 'ultra', false), true);
  assert.equal(hostBridge.getRememberedEffort(env.win, env.doc, 'Gemini 4 Carbon', false), 'ultra');
  assert.equal(savedBatches.length, 1);
  assert.equal(savedBatches[0].effortMemoryMap['Gemini 4 Carbon'], 'ultra');
});

test('Anti-empty-prefix guard: bare Ultra after brand/version only is NEVER stripped as effort', () => {
  const legacyUltraNames = [
    'Gemini Ultra',
    'Gemini 1.0 Ultra',
    'Google Gemini 1.5 Ultra',
    'Gemini 4 Ultra',
    'Google Ultra',
  ];

  const memEnv = createMiniDomForPicker();
  for (const label of legacyUltraNames) {
    const stripped = catalog.stripEffortSuffixFromLabel(label);
    assert.equal(stripped.effort, '', `catalog must not strip Ultra from "${label}"`);
    assert.equal(stripped.baseName, label);
    assert.equal(catalog.parseElementModelLabel(label), null, `parseElementModelLabel must reject "${label}"`);
    assert.equal(hostBridge.writeSharedEffortMemory(memEnv.win, memEnv.doc, label, 'high', false), true);
    const stored = JSON.parse(memEnv.win.localStorage.getItem('ag.prism.effortMemory.v1'));
    assert.equal(stored.models[label], 'high', `hostBridge must store "${label}" intact without stripping Ultra`);
    assert.equal(effortSlider.normalizeEffortIndex(null, [{ label }]).size, 0, `effortSlider must NOT strip Ultra from "${label}"`);
    assert.equal(sliderCoexist.parseLocalizedModelLabel(label).effort, '', `sliderCoexist must not strip Ultra from "${label}"`);
  }

  // Explicit parenthesized (Ultra) and concrete family/element bare Ultra DO parse as ultra
  for (const [label, expectedBase] of [
    ['Gemini (Ultra)', 'Gemini'],
    ['Gemini Carbon Ultra', 'Gemini Carbon'],
    ['Gemini 4 Carbon Ultra', 'Gemini 4 Carbon'],
    ['Gemini Carbon (Ultra)', 'Gemini Carbon'],
  ]) {
    const idx = effortSlider.normalizeEffortIndex(null, [{ label, value: label }]);
    assert.equal(idx.has(expectedBase), true, `effortSlider must group "${label}" under "${expectedBase}"`);
    assert.equal(idx.get(expectedBase).has('ultra'), true, `effortSlider must parse "${label}" as ultra`);
  }
  assert.equal(sliderCoexist.parseLocalizedModelLabel('Gemini Carbon Ultra').effort, 'ultra');
  assert.equal(sliderCoexist.parseLocalizedModelLabel('Gemini Carbon (Ultra)').effort, 'ultra');
});

test('90-element left-to-right generalization + arbitrary canary suffixes + strict non-element exclusion', () => {
  // Every one of the 90 periodic table elements parses cleanly with effort Ultra
  for (const el of catalog.ELEMENTS_90) {
    const p = catalog.parseElementModelLabel(`Gemini 4 ${el.name} (Ultra)`);
    assert.ok(p, `Must generalize element ${el.z} ${el.name}`);
    assert.equal(p.slotZ, el.z);
    assert.equal(p.symbol, el.symbol);
    assert.equal(p.effort, 'ultra');
    assert.equal(p.variantSuffix, '');
  }

  // Arbitrary trailing canary suffixes
  const canaryCases = [
    ['Gemini Neon-S', 10, 'Ne', 'S', 'medium', false],
    ['Gemini Neon-S (High)', 10, 'Ne', 'S', 'high', true],
    ['Gemini Neon-S Ultra', 10, 'Ne', 'S', 'ultra', true],
    ['Gemini Neon V2 (High)', 10, 'Ne', 'V2', 'high', true],
    ['Gemini 4 Silicon (Ultra)', 14, 'Si', '', 'ultra', true],
    ['Gemini 5 Krypton Preview (XHigh)', 36, 'Kr', 'Preview', 'xhigh', true],
    ['Gemini Xenon-Beta', 54, 'Xe', 'Beta', 'medium', false],
  ];
  for (const [label, slotZ, sym, suf, eff, hasExp] of canaryCases) {
    const p = catalog.parseElementModelLabel(label);
    assert.ok(p, `Expected parse for "${label}"`);
    assert.equal(p.slotZ, slotZ);
    assert.equal(p.symbol, sym);
    assert.equal(p.variantSuffix, suf);
    assert.equal(p.effort, eff);
    assert.equal(p.hasExplicitEffort, hasExp);
  }

  // Strict non-element family exclusions remain intact
  for (const excluded of [
    'Orchestrator',
    'Orchestrator (Neon-S)',
    'Gemini 3.8 Flash',
    'Gemini Flash Silicon',
    'Nano Banana Pro',
    'Gemini Banana',
    'Gemini Image 2',
    'Gemini Imagen 4',
    'Claude Opus 5.5',
    'GPT-OSS 120B',
    'Codex',
  ]) {
    assert.equal(catalog.parseElementModelLabel(excluded), null, `Must exclude "${excluded}"`);
  }
});

test('Main family & canary sub-variant coexistence: ZERO silent drops across Periodic Picker (catalog + 2D UI) and Effort Slider', () => {
  // A) Suffixed-only canary (no unsuffixed Neon) -> directly binds 10Ne main keycap, 0 duplicate in Aux
  const canaryOnlyOpts = [
    { label: 'Gemini Neon-S (High)', value: 'ne-s-high', modelId: 'gemini-neon-s-high' },
    { label: 'Gemini Neon-S (Ultra)', value: 'ne-s-ultra', modelId: 'gemini-neon-s-ultra' },
  ];
  const onlyEls = catalog.matchGoogleElementModels(canaryOnlyOpts);
  const onlyAux = catalog.matchHostAuxModels(canaryOnlyOpts, null, null, { zh: false });
  assert.equal(onlyEls.byZ.has(10), true);
  assert.equal(onlyEls.byZ.get(10).variantSuffix, 'S');
  assert.deepEqual(onlyEls.byZ.get(10).levels.map((l) => l.effort), ['high', 'ultra']);
  assert.equal(onlyEls.overflowOptions.length, 0);
  assert.equal(onlyAux.allAuxModels.length, 0, 'Suffixed-only element bound to main keycap must not duplicate in Aux');

  // B) Coexistence (unsuffixed main + suffixed canaries) -> unsuffixed claims 10Ne; overflow variants route to Aux Macro Pad with ALL tiers preserved
  const neonHigh = { label: 'Gemini Neon (High)', value: 'ne-high', modelId: 'gemini-neon-high' };
  const neonXHigh = { label: 'Gemini Neon (XHigh)', value: 'ne-xhigh', modelId: 'gemini-neon-xhigh' };
  const neonSHigh = { label: 'Gemini Neon-S (High)', value: 'ne-s-high', modelId: 'gemini-neon-s-high' };
  const neonSUltra = { label: 'Gemini Neon-S (Ultra)', value: 'ne-s-ultra', modelId: 'gemini-neon-s-ultra' };
  const neonV2Med = { label: 'Gemini Neon V2 (Medium)', value: 'ne-v2-med', modelId: 'gemini-neon-v2-med' };
  const coexOpts = [neonHigh, neonXHigh, neonSHigh, neonSUltra, neonV2Med];

  const coexEls = catalog.matchGoogleElementModels(coexOpts);
  const coexAux = catalog.matchHostAuxModels(coexOpts, null, null, { zh: false });
  assert.equal(coexEls.byZ.get(10).baseName, 'Gemini Neon');
  assert.equal(coexEls.byZ.get(10).variantSuffix, '');
  assert.deepEqual(coexEls.byZ.get(10).levels.map((l) => l.effort), ['high', 'xhigh']);
  assert.equal(coexEls.overflowOptions.length, 3);

  const auxNeS = coexAux.allAuxModels.find((s) => s.id === 'el-var:10:s');
  const auxNeV2 = coexAux.allAuxModels.find((s) => s.id === 'el-var:10:v2');
  assert.ok(auxNeS, 'Overflow Gemini Neon-S must appear in Aux Macro Pad (never silently dropped)');
  assert.equal(auxNeS.shortLabel, 'Ne-S');
  assert.equal(auxNeS.badgeCode, 'Ne-S');
  assert.deepEqual(auxNeS.levels.map((l) => l.effort), ['high', 'ultra']);
  assert.ok(auxNeV2, 'Overflow Gemini Neon V2 must also appear in Aux Macro Pad');
  assert.equal(auxNeV2.shortLabel, 'Ne-V2');
  assert.deepEqual(auxNeV2.levels.map((l) => l.effort), ['medium']);

  // C) 2D Periodic Picker live selection sync when overflow canary Gemini Neon-S (Ultra) is active alongside Gemini Neon
  const env = createMiniDomForPicker();
  const triggerBtn = env.makeNode('button');
  triggerBtn.setAttribute('data-testid', 'model-selector-trigger');
  triggerBtn.textContent = 'Gemini Neon-S (Ultra)';
  env.body.appendChild(triggerBtn);
  const committed = [];
  env.win.__agPeriodicMockHost = {
    conversationId: 'conv-canary',
    selectedModel: neonSUltra,
    modelOptions: coexOpts,
    setModelConfigByLabelForConversation: (lbl, cid) => committed.push({ lbl, cid }),
    setIsOpen() {},
  };
  for (const modName of [
    'model-catalog.js',
    'host-bridge.js',
    'orch-live-badge.js',
    'periodic-2d-style.js',
    'periodic-2d-view.js',
    'periodic-2d-sync.js',
    'periodic-2d-picker.js',
  ]) {
    vm.runInNewContext(fs.readFileSync(path.join(PP_DIR, modName), 'utf8'), env.win, { filename: modName });
  }
  const ctrl = env.win.__agPrismPeriodicPickerFactory.mountPeriodicPicker({ root: env.win, doc: env.doc, mode: 'standard' });
  try {
    assert.equal(ctrl.open(triggerBtn), true);
    const rootEl = env.doc.getElementById('ag-prism-periodic-picker-root');
    const auxBtn = rootEl.querySelector('[data-aux-id="el-var:10:s"]');
    const neCell = rootEl.querySelector('[data-z="10"]');
    assert.ok(auxBtn, '2D Aux rail must render Ne-S overflow button');
    assert.equal(auxBtn.textContent, 'Ne-S');
    assert.equal(auxBtn.getAttribute('aria-pressed'), 'true', 'Active Gemini Neon-S must select Ne-S Aux slot, not main 10Ne');
    assert.equal(neCell.getAttribute('aria-pressed'), 'false', 'Main 10Ne cell must remain unselected when overflow Ne-S is active');
    const ultraBtn = rootEl.querySelector('[data-ag-pp-effort="ultra"]');
    const highBtn = rootEl.querySelector('[data-ag-pp-effort="high"]');
    assert.ok(ultraBtn && highBtn, 'Ne-S Aux slot must expose both High and Ultra effort buttons');
    assert.equal(ultraBtn.getAttribute('aria-checked'), 'true');
    highBtn.dispatchEvent({ type: 'click', stopPropagation() {} });
    assert.deepEqual(committed, [{ lbl: 'Gemini Neon-S (High)', cid: 'conv-canary' }]);
  } finally {
    ctrl.destroy();
  }

  // D) Effort Slider splits Gemini Neon vs Gemini Neon-S into 2 independent slider groups, and merges Carbon 4-tier (Low..Ultra)
  const carbonLow = { label: 'Gemini Carbon (Low)', value: 'c-low' };
  const carbonMed = { label: 'Gemini Carbon (Medium)', value: 'c-med' };
  const carbonHigh = { label: 'Gemini Carbon (High)', value: 'c-high' };
  const carbonUltra = { label: 'Gemini Carbon (Ultra)', value: 'c-ultra' };
  const sliderOpts = [neonHigh, neonXHigh, neonSHigh, neonSUltra, carbonLow, carbonMed, carbonHigh, carbonUltra];
  const effIdx = effortSlider.normalizeEffortIndex(null, sliderOpts);
  assert.deepEqual([...effIdx.keys()], ['Gemini Neon', 'Gemini Neon-S', 'Gemini Carbon']);

  const ctx = { effortIndex: effIdx, modelOptions: sliderOpts, selectedModel: carbonUltra };
  const profNeon = effortSlider.resolveModelEffortProfile(ctx, neonHigh);
  const profNeonS = effortSlider.resolveModelEffortProfile(ctx, neonSUltra);
  const profCarbon = effortSlider.resolveModelEffortProfile(ctx, carbonUltra);
  assert.equal(profNeon.baseName, 'Gemini Neon');
  assert.deepEqual(profNeon.levels.map((l) => l.effort), ['high', 'xhigh']);
  assert.equal(profNeonS.baseName, 'Gemini Neon-S');
  assert.deepEqual(profNeonS.levels.map((l) => l.effort), ['high', 'ultra']);
  assert.equal(profCarbon.baseName, 'Gemini Carbon');
  assert.deepEqual(profCarbon.levels.map((l) => l.effort), ['low', 'medium', 'high', 'ultra']);
  assert.deepEqual(profCarbon.levels.map((l) => l.label), ['Low', 'Medium', 'High', 'Ultra']);
  assert.equal(profCarbon.currentEffort, 'ultra');
  assert.equal(profCarbon.currentLabel, 'Ultra');
});

test('periodic-picker-stub cold-boot generalizes all 90 elements, Neon-S, Carbon (Ultra), and blocks legacy Gemini 1.0 Ultra false badges', () => {
  const stubPath = path.join(PP_DIR, 'periodic-picker-stub.js');
  const stubSrc = fs.readFileSync(stubPath, 'utf8');
  assert.ok(Buffer.byteLength(stubSrc, 'utf8') < 4096, `Stub must stay < 4096 B (got ${Buffer.byteLength(stubSrc, 'utf8')} B)`);
  assert.equal(/[^\x00-\x7f]/.test(stubSrc), false, 'Stub must remain pure ASCII');
  assert.equal(/innerHTML|outerHTML|insertAdjacentHTML/.test(stubSrc), false, 'Stub must contain 0 innerHTML');

  const env = createMiniDomForPicker();
  vm.runInNewContext(stubSrc, env.win, { filename: 'periodic-picker-stub.js' });

  const checkStubBadge = (label, expectedZ, expectedSym) => {
    const btn = env.makeNode('button');
    btn.setAttribute('data-testid', 'model-selector-trigger');
    btn.setAttribute('aria-label', `Select model, current: ${label}`);
    btn.textContent = label;
    env.body.appendChild(btn);
    const stub = env.win.__agPrismPeriodicStubFactory.mountPeriodicPickerStub({ root: env.win, doc: env.doc });
    const badge = btn.querySelector('.ag-pp-mini-keycap');
    const gotZ = badge ? (badge.getAttribute('data-z') || '') : null;
    const gotSym = badge ? badge.getAttribute('data-symbol') : null;
    stub.destroy();
    btn.remove();
    assert.equal(gotZ, expectedZ, `Stub data-z mismatch for "${label}"`);
    assert.equal(gotSym, expectedSym, `Stub data-symbol mismatch for "${label}"`);
  };

  // Spot-check all 90 elements from Hydrogen (1H) through Oganesson (118Og)
  for (const el of catalog.ELEMENTS_90) {
    checkStubBadge(`Gemini 4 ${el.name} (Ultra)`, String(el.z), el.symbol);
  }
  checkStubBadge('Gemini Neon-S (Ultra)', '10', 'Ne');
  checkStubBadge('Gemini Carbon (Ultra)', '6', 'C');
  checkStubBadge('Gemini 4 Silicon (Ultra)', '14', 'Si');
  checkStubBadge('Gemini 5 Krypton Preview (XHigh)', '36', 'Kr');
  checkStubBadge('Gemini Xenon-Beta', '54', 'Xe');
  checkStubBadge('Orchestrator Gemini 4 Silicon', '', '0\u00b714Si');
  // Legacy Gemini 1.0 Ultra must NOT falsely render any element badge
  checkStubBadge('Gemini 1.0 Ultra', null, null);
});

test('PR #563: bare Chinese "无"/"無" off-effort suffix is recognized across catalog, host-bridge fallback, slider-coexist, and upstream-client', () => {
  for (const [label, expectedBase] of [
    ['Gemini 4 Helium 无', 'Gemini 4 Helium'],
    ['Gemini 4 Helium 無', 'Gemini 4 Helium'],
    ['当前：Gemini 4 Neon 无', 'Gemini 4 Neon'],
    ['目前：Gemini 4 Neon 無', 'Gemini 4 Neon'],
  ]) {
    const stripped = catalog.stripEffortSuffixFromLabel(label);
    assert.equal(stripped.baseName, expectedBase, `model-catalog stripEffortSuffixFromLabel("${label}")`);
    assert.equal(stripped.effort, 'off', `model-catalog effort for "${label}"`);
    assert.equal(stripped.hasExplicitEffort, true, `model-catalog hasExplicitEffort for "${label}"`);

    // Exercise host-bridge.js standalone fallback regex (without __agPrismPeriodicCatalog attached)
    const memStore = new Map();
    const fakeRt = {
      localStorage: {
        getItem: (k) => (memStore.has(k) ? memStore.get(k) : null),
        setItem: (k, v) => { memStore.set(k, String(v)); },
      },
    };
    assert.equal(
      hostBridge.writeSharedEffortMemory(fakeRt, null, label, 'off', false, { effortMemory: 'on' }),
      true,
      `host-bridge fallback writeSharedEffortMemory("${label}")`
    );
    const saved = hostBridge.readSharedEffortMemory(fakeRt, null, { effortMemory: 'on' });
    assert.equal(
      saved.models[expectedBase],
      'off',
      `host-bridge fallback must strip bare "${label}" to base "${expectedBase}" (got keys: ${Object.keys(saved.models).join(', ')})`
    );

    const coexistParsed = sliderCoexist.parseLocalizedModelLabel(label);
    assert.equal(coexistParsed.base, expectedBase, `slider-coexist base for "${label}"`);
    assert.equal(coexistParsed.effort, 'off', `slider-coexist effort for "${label}"`);
  }

  // upstream-client.js _AG_BARE_EFF_RE groups bare 无 / 無 with parenthesized/English siblings into the same effort profile
  const idx = effortSlider.normalizeEffortIndex(null, [
    { label: 'Gemini 4 Helium 无', value: 'he-off' },
    { label: 'Gemini 4 Helium 高', value: 'he-high' },
    { label: 'Gemini 4 Neon 無', value: 'ne-off' },
    { label: 'Gemini 4 Neon 極高', value: 'ne-xhigh' },
  ]);
  assert.equal(idx.get('Gemini 4 Helium')?.has('off'), true, 'upstream-client must parse bare "无" as off');
  assert.equal(idx.get('Gemini 4 Helium')?.has('high'), true);
  assert.equal(idx.get('Gemini 4 Neon')?.has('off'), true, 'upstream-client must parse bare "無" as off');
  assert.equal(idx.get('Gemini 4 Neon')?.has('xhigh'), true);
});
