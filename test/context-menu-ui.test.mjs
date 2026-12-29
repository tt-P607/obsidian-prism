import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { createSettingsMiniDom, assertCssHygiene, assertFileHygiene } from './helpers/mini-dom.mjs';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(import.meta.dirname, '..');

const STYLES_PATH = path.join(ROOT, 'vendor', 'context-menu', 'context-menu-styles.js');
const TURN_BAR_PATH = path.join(ROOT, 'vendor', 'context-menu', 'context-menu-turn-bar.js');
const BTW_PATH = path.join(ROOT, 'context-menu-btw.js');
const I18N_PATH = path.join(ROOT, 'vendor', 'context-menu', 'context-menu-i18n.js');
const SHARE_PATH = path.join(ROOT, 'vendor', 'context-menu', 'context-menu-share-card.js');
const ZONES_PATH = path.join(ROOT, 'vendor', 'context-menu', 'context-menu-zones.js');
const OMNI_PATH = path.join(ROOT, 'vendor', 'omni-viewer', 'omni-client.js');
const VTABS_PATH = path.join(ROOT, 'vendor', 'side-panel-vtabs', 'vtabs-collapsed-ux.js');

const stylesMod = require(STYLES_PATH);

function createCtxUiEnv({ lang = 'zh-CN', innerWidth = 1280, innerHeight = 800 } = {}) {
  const { doc } = createSettingsMiniDom();
  doc.documentElement.lang = lang;
  doc.documentElement.setAttribute('lang', lang);
  doc.documentElement.setAttribute('data-ag-cs-style', 'dark');

  const winListeners = [];
  const docListeners = [];
  const origCreate = doc.createElement.bind(doc);

  const enhance = (el) => {
    const origSetAttr = el.setAttribute.bind(el);
    el.setAttribute = (k, v) => {
      origSetAttr(k, v);
      if (k === 'class' && !el._isSvg) el.className = String(v);
    };
    const origQsa = el.querySelectorAll.bind(el);
    el.querySelectorAll = (sel) => {
      if (sel.includes(':not(')) {
        const m = sel.match(/^(.+):not\(\[([^\]=]+)="([^"]*)"\]\)$/);
        if (m) return origQsa(m[1]).filter((n) => n.getAttribute(m[2]) !== m[3]);
      }
      return origQsa(sel);
    };
    if (!el.insertBefore) {
      el.insertBefore = (node, ref) => {
        if (!ref) return el.appendChild(node);
        const idx = el.children.indexOf(ref);
        if (idx < 0) return el.appendChild(node);
        node.parentElement = el;
        node.parentNode = el;
        el.children.splice(idx, 0, node);
        return node;
      };
    }
    if (!el.matches) el.matches = (sel) => el.closest(sel) === el;
    if (!el.contains) {
      el.contains = (other) => {
        for (let cur = other; cur; cur = cur.parentElement || cur.parentNode) {
          if (cur === el) return true;
        }
        return false;
      };
    }
    if (!el.getBoundingClientRect) {
      el.getBoundingClientRect = () => el._rect || { left: 160, top: 360, right: 200, bottom: 386, width: 240, height: 190 };
    }
    if (!('isConnected' in el)) {
      Object.defineProperty(el, 'isConnected', {
        get() {
          for (let cur = el; cur; cur = cur.parentElement || cur.parentNode) {
            if (cur === doc.documentElement || cur === doc.body || cur === doc.head) return true;
          }
          return false;
        },
        configurable: true,
      });
    }
    el.ownerDocument = doc;
    return el;
  };

  doc.createElement = (tag) => enhance(origCreate(tag));
  doc.createElementNS = (ns, tag) => {
    const el = enhance(origCreate(tag));
    if (ns === 'http://www.w3.org/2000/svg') {
      el._isSvg = true;
      // Mirror Chromium SVGElement.prototype.className (read-only SVGAnimatedString getter)
      Object.defineProperty(el, 'className', { get() { return el.getAttribute('class') || ''; }, configurable: true });
    }
    return el;
  };
  enhance(doc.documentElement);
  enhance(doc.head);
  enhance(doc.body);

  const origDocAdd = doc.addEventListener ? doc.addEventListener.bind(doc) : null;
  const origDocRem = doc.removeEventListener ? doc.removeEventListener.bind(doc) : null;
  doc.addEventListener = (type, fn, opts) => { docListeners.push({ type, fn, opts }); return origDocAdd?.(type, fn, opts); };
  doc.removeEventListener = (type, fn, opts) => {
    const idx = docListeners.findIndex((r) => r.type === type && r.fn === fn);
    if (idx >= 0) docListeners.splice(idx, 1);
    return origDocRem?.(type, fn, opts);
  };

  let selectionText = '';
  const clipboardWrites = [];
  const win = {
    document: doc,
    innerWidth,
    innerHeight,
    location: { pathname: '/c/cid-m4-test' },
    navigator: {
      language: lang,
      clipboard: {
        async writeText(t) { clipboardWrites.push(String(t)); },
        async readText() { return 'pasted plain text'; },
      },
    },
    getSelection: () => ({ isCollapsed: !selectionText, toString: () => selectionText }),
    CustomEvent: class CustomEvent { constructor(type, init = {}) { this.type = type; this.detail = init.detail; } },
    Event: class Event { constructor(type, init = {}) { this.type = type; Object.assign(this, init); } },
    setTimeout,
    clearTimeout,
    addEventListener(type, fn, opts) { winListeners.push({ type, fn, opts }); },
    removeEventListener(type, fn) {
      const idx = winListeners.findIndex((r) => r.type === type && r.fn === fn);
      if (idx >= 0) winListeners.splice(idx, 1);
    },
    dispatchEvent(ev) {
      for (const rec of [...winListeners]) {
        if (rec.type === ev.type) rec.fn(ev);
      }
    },
  };
  doc.defaultView = win;
  doc.getSelection = win.getSelection;

  // Load full Ch16 runtime stack in the exact channel bundle order inside an isolated VM
  const sandbox = {
    console, setTimeout, clearTimeout, URL, Blob,
    window: win, document: doc, navigator: win.navigator,
    CustomEvent: win.CustomEvent, Event: win.Event,
  };
  sandbox.globalThis = sandbox;
  win.window = win;

  for (const p of [I18N_PATH, STYLES_PATH, SHARE_PATH, ZONES_PATH, TURN_BAR_PATH, BTW_PATH]) {
    vm.runInNewContext(fs.readFileSync(p, 'utf8'), sandbox, { filename: path.basename(p) });
  }

  return {
    doc, win, sandbox, winListeners, docListeners, clipboardWrites,
    mk: (t) => doc.createElement(t),
    setSelection: (txt) => { selectionText = String(txt || ''); },
    ctl: win.__agPrismContextMenu,
    turnBar: win.__agPrismContextMenuTurnBar,
  };
}

test('1. M4 CSS & file hygiene: pure ASCII, 0 :has, 16px Gemini Web tokens, 0 cold-blue/TTS, strict size caps', () => {
  const css = stylesMod.CONTEXT_MENU_CSS;
  assertCssHygiene(css, 'CONTEXT_MENU_CSS');
  assertFileHygiene([STYLES_PATH, TURN_BAR_PATH, BTW_PATH]);

  assert.ok(css.includes('border-radius:12px !important'), 'Must enforce compact 12px outer radius');
  assert.ok(css.includes('min-height:28px !important'), 'Must enforce 28px compact row height');
  assert.ok(css.includes('var(--ag-prism-bg-popover)'), 'Must consume --ag-prism-bg-popover token');
  assert.ok(css.includes('.ag-cs-ctx-rail'), 'Must define top quick-action icon rail');
  assert.ok(css.includes('.ag-cs-turn-diff-btn'), 'Must style per-turn [Turn Diff] button');
  assert.ok(css.includes('.ag-cs-turn-more-btn'), 'Must style per-turn [...] button');
  assert.equal(css.includes('.is-primary'), false, 'Must abolish blue-box .is-primary highlight');
  assert.equal(/rgba\(\s*164\s*,\s*196\s*,\s*255/i.test(css), false, 'Must have 0 hardcoded cold-blue tint');
  assert.equal(/#b6ceff|#dce6ff/i.test(css), false, 'Must have 0 hardcoded cold-blue hex');

  const caps = [
    [STYLES_PATH, 800, 40960],
    [TURN_BAR_PATH, 800, 40960],
    [BTW_PATH, 550, 30720],
  ];
  for (const [abs, maxLines, maxBytes] of caps) {
    const buf = fs.readFileSync(abs);
    const src = buf.toString('utf8');
    const lines = src.split('\n').length - 1;
    assert.ok(lines <= maxLines, `${path.basename(abs)} exceeds ${maxLines} lines (${lines})`);
    assert.ok(buf.length <= maxBytes, `${path.basename(abs)} exceeds ${maxBytes} B (${buf.length})`);
    assert.equal(/\.\s*(?:innerHTML|outerHTML)\s*[+]?=(?!=)|\.\s*insertAdjacentHTML\s*\(|\bDOMParser\b/.test(src), false, `${path.basename(abs)} must have 0 HTML sink`);
    assert.equal(/\bspeechSynthesis\b|\bspeakText\b/.test(src), false, `${path.basename(abs)} must have 0 TTS code`);
  }
});

test('2. Unified Ch16 binds capture contextmenu on window, silent Shift passthrough, <=7 rows, prism-reflect bottom & submenu', () => {
  const env = createCtxUiEnv({ lang: 'zh-CN' });
  const { doc, win, mk, ctl, winListeners } = env;

  // Must bind contextmenu on window with capture: true
  const ctxRec = winListeners.find((r) => r.type === 'contextmenu');
  assert.ok(ctxRec && ctxRec.opts && ctxRec.opts.capture === true, 'Must register contextmenu on window with { capture: true }');
  assert.equal(ctl.isActive(), true);

  const conv = mk('div');
  conv.setAttribute('data-testid', 'conversation-view');
  conv.setAttribute('data-cascade-id', 'cid-m4-test');
  const msg = mk('div');
  msg.setAttribute('data-testid', 'assistant-message');
  msg.setAttribute('data-step-index', '3');
  msg.textContent = 'Refactor completed cleanly.';
  conv.appendChild(msg);
  doc.body.appendChild(conv);

  // Silent Shift+Right-Click passthrough: 0 preventDefault, 0 menu
  let prevented = 0, stoppedImm = 0;
  ctxRec.fn({
    target: msg, clientX: 200, clientY: 220, shiftKey: true, defaultPrevented: false,
    preventDefault() { prevented++; },
    stopImmediatePropagation() { stoppedImm++; },
    stopPropagation() {},
  });
  assert.equal(prevented, 0, 'Shift+Right-Click must pass through silently without preventDefault');
  assert.equal(ctl.isOpen(), false);

  // Browser hole (iframe) must also pass through untouched
  const iframe = mk('iframe');
  doc.body.appendChild(iframe);
  ctxRec.fn({
    target: iframe, clientX: 100, clientY: 100, shiftKey: false, defaultPrevented: false,
    preventDefault() { prevented++; },
    stopImmediatePropagation() { stoppedImm++; },
    stopPropagation() {},
  });
  assert.equal(prevented, 0, 'iframe browser-hole must pass through untouched');
  assert.equal(ctl.isOpen(), false);

  // Normal Right-Click on conversation bubble opens 16px menu with capture stopImmediatePropagation
  ctxRec.fn({
    target: msg, clientX: 240, clientY: 200, shiftKey: false, defaultPrevented: false,
    preventDefault() { prevented++; },
    stopImmediatePropagation() { stoppedImm++; },
    stopPropagation() {},
  });
  assert.equal(prevented, 1);
  assert.equal(stoppedImm, 1);
  assert.equal(ctl.isOpen(), true);

  const menu = doc.querySelector('.ag-cs-ctx-menu');
  assert.ok(menu, 'Menu must mount in portal');
  assert.equal(menu.getAttribute('data-ag-cs-prism-box'), '1');
  assert.equal(menu.getAttribute('data-ag-cs-prism-reflect'), 'bottom');
  assert.equal(menu.getAttribute('data-ag-no-i18n'), '1');
  assert.equal(menu.querySelectorAll('footer, hr').length, 0, '0 <footer> Shift hint and 0 <hr>');
  assert.equal(/Shift\s*\+/i.test(menu.textContent || ''), false, 'Must have 0 Shift+Right-Click footer copy');

  const rail = menu.querySelector('.ag-cs-ctx-rail');
  const railBtns = menu.querySelectorAll('.ag-cs-ctx-rail-btn');
  const railLbls = menu.querySelectorAll('.ag-cs-ctx-rail-lbl');
  const mainItems = menu.querySelectorAll('.ag-cs-ctx-item');
  assert.ok(railBtns.length >= 1 && railBtns.length <= 4, `rail buttons=${railBtns.length}`);
  assert.equal(rail?.getAttribute('data-count'), String(railBtns.length), 'rail must expose data-count matching action count');
  assert.equal(railLbls.length, railBtns.length, 'Every quick-action rail button must render a visible .ag-cs-ctx-rail-lbl');
  assert.ok(railLbls[0].textContent.trim().length > 0, 'Rail button label text must be non-empty');
  assert.ok(mainItems.length >= 1 && mainItems.length <= 6, `main items=${mainItems.length}`);
  assert.ok((railBtns.length ? 1 : 0) + mainItems.length <= 7, 'Total rows must stay <= 7');

  // A2: forkSubmenu retired & shareCard flattened (0 nested submenu on shareCard; exportMarkdown is direct top-level item)
  assert.equal(menu.querySelector('[data-ctx-action="forkSubmenu"]'), null, 'Conversation menu must retire forkSubmenu');
  const shareBtn = menu.querySelector('[data-ctx-action="shareCard"]');
  const exportMdBtn = menu.querySelector('[data-ctx-action="exportMarkdown"]');
  assert.ok(shareBtn, 'Conversation menu without selection must include flat shareCard');
  assert.ok(exportMdBtn, 'Conversation menu without selection must include flat exportMarkdown');
  assert.equal(shareBtn.getAttribute('aria-haspopup'), null, 'Flattened shareCard must not be a submenu trigger');
  assert.equal(doc.querySelector('.ag-cs-ctx-submenu'), null, 'Flattened shareCard must not open nested submenu');

  // Verify submenu machinery still mounts .ag-cs-ctx-submenu with prism-reflect="bottom" for explicit submenu specs
  ctl.openAt(240, 200, {
    target: msg,
    spec: {
      zone: 'conversation', kind: 'message-bubble', lang: 'zh-CN',
      quickActions: [],
      items: [{ id: 'moreSub', label: 'More', submenu: [{ id: 'subA', label: 'A', run() {} }, { id: 'subB', label: 'B', run() {} }] }],
    },
  });
  const subTrig = doc.querySelector('[data-ctx-action="moreSub"]');
  assert.ok(subTrig);
  subTrig.click();
  const sub = doc.querySelector('.ag-cs-ctx-submenu');
  assert.ok(sub, 'Clicking explicit submenu row must open .ag-cs-ctx-submenu');
  assert.equal(sub.getAttribute('data-ag-cs-prism-box'), '1');
  assert.equal(sub.getAttribute('data-ag-cs-prism-reflect'), 'bottom');
  assert.equal(sub.querySelectorAll('[role="menuitem"]').length, 2, 'Submenu must expose 2 actions');

  // sync({ enabled: false }) deactivates cleanly and detaches window listener
  ctl.sync({ enabled: false });
  assert.equal(ctl.isActive(), false);
  assert.equal(ctl.isOpen(), false);
  assert.equal(winListeners.filter((r) => r.type === 'contextmenu').length, 0);

  ctl.destroy();
  assert.equal(doc.getElementById('ag-prism-overlay-portal'), null, 'destroy() must remove empty portal');
});

test('3. Per-turn footer bar: conditional [Turn Diff] only when files modified + upward [...] 16px menu (0 TTS)', async () => {
  const env = createCtxUiEnv({ lang: 'zh-CN' });
  const { doc, win, mk, ctl, clipboardWrites } = env;

  const conv = mk('div');
  conv.setAttribute('data-testid', 'conversation-view');

  // Turn A: pure Q&A (no file edits) with real Antigravity flex-col outer + inner horizontal row + timestamp span
  const turnA = mk('div');
  turnA.setAttribute('data-testid', 'conversation-turn');
  const respA = mk('div');
  respA.setAttribute('data-testid', 'assistant-message');
  respA.textContent = 'Pure explanation answer.';
  const barA = mk('div');
  barA.setAttribute('data-testid', 'cascade-system-message-toolbar');
  barA.setAttribute('class', 'flex flex-col px-2');
  const barARow = mk('div');
  barARow.setAttribute('class', '-mx-1 flex flex-wrap items-center gap-x-1 pt-3');
  const barANative = mk('div');
  barANative.setAttribute('class', 'flex shrink-0 items-center');
  const barATs = mk('span');
  barATs.textContent = '8m ago';
  barARow.appendChild(barANative);
  barARow.appendChild(barATs);
  barA.appendChild(barARow);
  turnA.appendChild(respA);
  turnA.appendChild(barA);

  // Turn B: has code edit via host-ls-bridge.readTurnMeta().steps
  const turnB = mk('div');
  turnB.setAttribute('data-testid', 'conversation-turn');
  const respB = mk('div');
  respB.setAttribute('data-testid', 'assistant-message');
  respB.textContent = 'Updated src/app.js cleanly.';
  const barB = mk('div');
  barB.setAttribute('data-testid', 'cascade-system-message-toolbar');
  turnB.appendChild(respB);
  turnB.appendChild(barB);

  // Turn C: has diff chip in DOM fallback
  const turnC = mk('div');
  turnC.setAttribute('data-testid', 'conversation-turn');
  const diffChipC = mk('div');
  diffChipC.setAttribute('data-ag-diff-chip', '1');
  let chipCClicked = 0;
  diffChipC.click = () => { chipCClicked++; };
  const barC = mk('div');
  barC.setAttribute('data-testid', 'cascade-system-message-toolbar');
  turnC.appendChild(diffChipC);
  turnC.appendChild(barC);

  conv.appendChild(turnA);
  conv.appendChild(turnB);
  conv.appendChild(turnC);
  doc.body.appendChild(conv);

  let lsTurnDiffCalls = 0;
  win.__agPrismHostLsBridge = {
    readTurnMeta(el) {
      if (el === barB) return { cascadeId: 'cid-b', stepIndex: 7, steps: [{ toolName: 'replace_file_content', diffStats: { additions: 4, deletions: 1 } }] };
      if (el === barA) return { cascadeId: 'cid-a', stepIndex: 2, steps: [{ toolName: 'grep_search' }] };
      return null;
    },
    async callLs(method) {
      if (method === 'getTurnDiff') { lsTurnDiffCalls++; return { ok: true }; }
      return null;
    },
  };

  ctl.sync({ enabled: true });

  // Turn A: strictly NO [Turn Diff], ONLY [...] mounted inline inside inner flex row before timestamp span
  assert.equal(barA.querySelector('[data-ag-turn-act="turn-diff"]'), null, 'Pure Q&A turn must NOT show [Turn Diff]');
  const moreBtnA = barA.querySelector('[data-ag-turn-act="more"]');
  assert.ok(moreBtnA, 'Pure Q&A turn must mount [...]');
  assert.equal(moreBtnA.parentNode, barARow, '[...] must mount inline inside inner horizontal flex row (not wrapped onto second row)');
  assert.equal(barARow.children.indexOf(moreBtnA) < barARow.children.indexOf(barATs), true, '[...] must sit before timestamp span on same baseline');

  // Turn B & Turn C: BOTH [Turn Diff] and [...]
  const diffBtnB = barB.querySelector('[data-ag-turn-act="turn-diff"]');
  const moreBtnB = barB.querySelector('[data-ag-turn-act="more"]');
  assert.ok(diffBtnB && moreBtnB, 'Turn with LS file edits must mount both [Turn Diff] and [...]');
  assert.equal(barB.children.indexOf(diffBtnB) < barB.children.indexOf(moreBtnB), true, '[Turn Diff] must precede [...]');

  const diffBtnC = barC.querySelector('[data-ag-turn-act="turn-diff"]');
  assert.ok(diffBtnC, 'Turn with DOM diff chip must mount [Turn Diff]');
  diffBtnC.click();
  assert.equal(chipCClicked, 1, 'Clicking [Turn Diff] must trigger collapsed diff chips');

  diffBtnB.click();
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(lsTurnDiffCalls, 1, 'Clicking [Turn Diff] on LS-backed turn must call getTurnDiff');

  // Clicking [...] opens upward 16px menu with shareCard / exportMarkdown / btwTurn (0 slashCommands, 0 TTS)
  moreBtnB.click();
  const upMenu = doc.querySelector('[data-ag-turn-menu="1"]');
  assert.ok(upMenu, 'Clicking [...] must open upward turn menu');
  assert.equal(upMenu.getAttribute('data-ag-ctx-dir'), 'up');
  assert.equal(upMenu.getAttribute('data-ag-cs-prism-box'), '1');
  assert.equal(upMenu.getAttribute('data-ag-cs-prism-reflect'), 'bottom');
  const actionIds = upMenu.querySelectorAll('[data-ctx-action]').map((b) => b.getAttribute('data-ctx-action'));
  assert.deepEqual(actionIds, ['shareCard', 'exportMarkdown', 'btwTurn']);

  // Export Markdown writes cleaned Markdown to clipboard
  upMenu.querySelector('[data-ctx-action="exportMarkdown"]').click();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(clipboardWrites.length, 1);
  assert.ok(clipboardWrites[0].includes('Updated src/app.js cleanly.'));

  // Live locale update updates already-mounted [Turn Diff] button text
  ctl.sync({ lang: 'en' });
  assert.equal(diffBtnB.querySelector('span').textContent, 'Turn Diff');

  // Disabling Codex Suite removes turn bar buttons while keeping context menu active
  ctl.sync({ turnBarEnabled: false });
  assert.equal(doc.querySelectorAll('[data-ag-turn-act]').length, 0, 'turnBarEnabled:false must remove turn bar buttons');
  assert.equal(ctl.isActive(), true, 'Right-click context menu must remain active when turn bar is disabled');

  ctl.destroy();
  assert.equal(doc.querySelectorAll('[data-ag-turn-act]').length, 0, 'destroy() must remove all turn bar buttons');
});

test('4. Legacy Ch2 omni-client and Ch18 vtabs yield cleanly when Ch16 __agPrismContextMenu.isActive() is true', () => {
  const omniSrc = fs.readFileSync(OMNI_PATH, 'utf8');
  const vtabsSrc = fs.readFileSync(VTABS_PATH, 'utf8');
  assert.ok(
    /function openContextMenuAt\([\s\S]{0,160}__agPrismContextMenu\?\.isActive\?\.\(\)/.test(omniSrc),
    'omni-client.js#openContextMenuAt must yield when __agPrismContextMenu.isActive() is true'
  );
  assert.ok(
    /function onStripContextMenu\([\s\S]{0,160}__agPrismContextMenu\?\.isActive\?\.\(\)/.test(vtabsSrc),
    'vtabs-collapsed-ux.js#onStripContextMenu must yield when __agPrismContextMenu.isActive() is true'
  );
});

test('5. Wave 4-B: turn-bar reads rect before appendChild, uses __agDomBus incremental sync, gates hidden visibility, and host-ls-bridge caches fiber keys O(1)', async () => {
  const env = createCtxUiEnv({ lang: 'en' });
  const { doc, win, mk } = env;
  const turnBarMod = require(TURN_BAR_PATH);

  const busSubs = [];
  let busHandler = null;
  let busUnsubbed = 0;
  win.__agDomBus = {
    subscribe(id, cb, opts) {
      busSubs.push({ id, opts });
      busHandler = cb;
      return () => { busUnsubbed++; };
    },
  };

  const conv = mk('div');
  conv.setAttribute('data-testid', 'conversation-view');
  const bars = [];
  for (let i = 0; i < 6; i++) {
    const turn = mk('div');
    turn.setAttribute('data-testid', 'conversation-turn');
    const bar = mk('div');
    bar.setAttribute('data-testid', 'cascade-system-message-toolbar');
    turn.appendChild(bar);
    conv.appendChild(turn);
    bars.push(bar);
  }
  doc.body.appendChild(conv);

  const visBefore = env.docListeners.filter((r) => r.type === 'visibilitychange').length;
  const tb = turnBarMod.createTurnBarController({ doc, win });
  try {
    assert.equal(busSubs.length, 1);
    assert.equal(busSubs[0].id, 'ctx-turn-bar');
    assert.equal(busSubs[0].opts.priority, 'low');
    assert.equal(busSubs[0].opts.throttleMs, 200);
    assert.equal(busSubs[0].opts.ignoreEditor, true);

    // 1) openUpwardMenu reads triggerBtn.getBoundingClientRect BEFORE portal.appendChild(menu)
    const opOrder = [];
    const portal = mk('div');
    portal.id = 'ag-prism-overlay-portal';
    portal.setAttribute('id', 'ag-prism-overlay-portal');
    doc.body.appendChild(portal);
    const origAppend = portal.appendChild.bind(portal);
    portal.appendChild = (ch) => { opOrder.push('write:appendMenu'); return origAppend(ch); };
    const moreBtn0 = bars[0].querySelector('[data-ag-turn-act="more"]');
    moreBtn0.getBoundingClientRect = () => {
      opOrder.push('read:triggerRect');
      return { left: 100, top: 300, right: 126, bottom: 326, width: 26, height: 26 };
    };
    tb.openUpwardMenu(bars[0], moreBtn0);
    assert.ok(opOrder.indexOf('read:triggerRect') >= 0 && opOrder.indexOf('write:appendMenu') > opOrder.indexOf('read:triggerRect'), `Expected read before write, got ${JSON.stringify(opOrder)}`);
    tb.closeMenu();

    // 2) Incremental mutation syncs ONLY the affected turn's toolbar (0 full doc.querySelectorAll(TOOLBAR_SEL))
    let fullToolbarScans = 0;
    const origDocQsa = doc.querySelectorAll.bind(doc);
    doc.querySelectorAll = (sel) => {
      if (sel === turnBarMod.TOOLBAR_SEL) fullToolbarScans++;
      return origDocQsa(sel);
    };
    const newTurn = mk('div');
    newTurn.setAttribute('data-testid', 'conversation-turn');
    const newChip = mk('div');
    newChip.setAttribute('data-ag-diff-chip', '1');
    const newBar = mk('div');
    newBar.setAttribute('data-testid', 'cascade-system-message-toolbar');
    newTurn.appendChild(newChip);
    newTurn.appendChild(newBar);
    conv.appendChild(newTurn);
    busHandler([{ type: 'childList', target: conv, addedNodes: [newTurn], removedNodes: [] }]);
    await new Promise((r) => setTimeout(r, 180));
    assert.equal(fullToolbarScans, 0, 'Incremental turn-bar mutation must NOT trigger full doc.querySelectorAll(TOOLBAR_SEL)');
    assert.ok(newBar.querySelector('[data-ag-turn-act="turn-diff"]'), 'Newly added turn toolbar must still mount [Turn Diff]');
    assert.ok(newBar.querySelector('[data-ag-turn-act="more"]'), 'Newly added turn toolbar must still mount [...]');

    // 3) doc.hidden === true suspends scheduleSync and coalesces 1 flush on visibilitychange
    const hiddenTurn = mk('div');
    hiddenTurn.setAttribute('data-testid', 'conversation-turn');
    const hiddenBar = mk('div');
    hiddenBar.setAttribute('data-testid', 'cascade-system-message-toolbar');
    hiddenTurn.appendChild(hiddenBar);
    conv.appendChild(hiddenTurn);
    doc.hidden = true;
    busHandler([{ type: 'childList', target: conv, addedNodes: [hiddenTurn], removedNodes: [] }]);
    await new Promise((r) => setTimeout(r, 180));
    assert.equal(hiddenBar.querySelector('[data-ag-turn-act="more"]'), null, 'Must suspend turn-bar sync while doc.hidden === true');
    doc.hidden = false;
    const visRecs = env.docListeners.filter((r) => r.type === 'visibilitychange');
    assert.equal(visRecs.length, visBefore + 1, 'Must register visibilitychange listener');
    for (const r of visRecs) r.fn({ type: 'visibilitychange' });
    assert.ok(hiddenBar.querySelector('[data-ag-turn-act="more"]'), 'Becoming visible must coalesce 1 flush for pending dirty toolbars');
    assert.equal(fullToolbarScans, 0, 'Visibility flush must stay incremental');
  } finally {
    tb.destroy();
  }
  assert.equal(busUnsubbed, 1, 'destroy() must unsubscribe __agDomBus');
  assert.equal(env.docListeners.filter((r) => r.type === 'visibilitychange').length, visBefore, 'destroy() must remove visibilitychange listener');

  // 4) host-ls-bridge findFiber caches __reactFiber$ key for O(1) lookup without repeated Object.keys
  let keysCalls = 0;
  const origKeys = Object.keys;
  const sb = {
    window: null,
    globalThis: null,
    Set,
    Object: new Proxy(Object, {
      get(t, p) {
        if (p === 'keys') return (o) => { keysCalls++; return origKeys(o); };
        return Reflect.get(t, p);
      },
    }),
    Number,
    Array,
    Boolean,
    String,
    Date,
  };
  sb.window = sb;
  sb.globalThis = sb;
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'src', 'runtime', 'host-ls-bridge.js'), 'utf8'), sb);
  const bridge = sb.__agPrismHostLsBridge;
  const makeFiberEl = (cid) => ({ '__reactFiber$xyz': { memoizedProps: { cascadeId: cid, steps: [] } }, extra1: 1, extra2: 2 });
  const el1 = makeFiberEl('cid-1');
  const el2 = makeFiberEl('cid-2');
  const el3 = makeFiberEl('cid-3');
  assert.equal(bridge.readTurnMeta(el1)?.cascadeId, 'cid-1');
  const afterFirst = keysCalls;
  assert.equal(bridge.readTurnMeta(el2)?.cascadeId, 'cid-2');
  assert.equal(bridge.readTurnMeta(el3)?.cascadeId, 'cid-3');
  assert.equal(keysCalls, afterFirst, 'Subsequent findFiber calls must hit cachedFiberKey in O(1) with 0 Object.keys calls');
});

test('diff-chip openInSidebar uses mode:"workbench" for omni.openFile and bypasses inline-diff interception via data-ag-bypass-inline-diff', () => {
  const actions = require(path.join(ROOT, 'vendor', 'context-menu', 'context-menu-actions.js'));
  const { createInlineDiffClient } = require(path.join(ROOT, 'vendor', 'inline-diff', 'inline-diff-client.js'));
  const { doc } = createSettingsMiniDom();
  const winListeners = [];
  const openFileCalls = [];
  const win = {
    document: doc,
    addEventListener: (t, fn, o) => winListeners.push({ t, fn, o }),
    removeEventListener: () => {},
    __agPrismInlineDiffCall: () => {},
    __agPrismHostLsBridge: { readStepMeta: () => ({ cascadeId: 'c1', stepIndex: 1, uri: '' }), callLs: async () => ({ lines: ['+ok'] }) },
  };
  const col = doc.createElement('div');
  col.className = 'flex flex-col';
  col.insertBefore = (n) => col.appendChild(n);
  const row = doc.createElement('div');
  row.className = 'group flex w-full';
  row.setAttribute('data-ag-tool-row', '1');
  const chip = doc.createElement('button');
  chip.setAttribute('data-ag-diff-chip', '1');
  const badge = doc.createElement('span');
  badge.setAttribute('data-testid', 'diff-line-count');
  badge.textContent = '+1 -0';
  chip.appendChild(badge);
  row.appendChild(chip);
  col.appendChild(row);
  doc.body.appendChild(col);

  let nativeOpens = 0;
  chip.click = () => {
    let stopped = false;
    const ev = { target: chip, preventDefault() {}, stopPropagation() { stopped = true; }, stopImmediatePropagation() { stopped = true; } };
    for (const l of winListeners) if (l.t === 'click') l.fn(ev);
    if (!stopped) nativeOpens += 1;
  };

  const idc = createInlineDiffClient({ win, doc });
  try {
    // 1) Primary path: omni.openFile receives { mode: 'workbench' }
    const omni = { openFile: (p, opts) => { openFileCalls.push({ p, opts }); return true; } };
    const m1 = actions.buildDiffChipFlatMenu(
      { zone: 'conversation', kind: 'diff-chip', target: chip, node: chip, uri: '/tmp/a.js', rawUri: '', isExpanded: false },
      { doc, win, env: { omni }, t: (k) => k, quoteToComposer: () => {}, openTurnAllDiffs: () => {} }
    );
    m1.find((i) => i.id === 'openInSidebar').run();
    assert.deepEqual(openFileCalls, [{ p: '/tmp/a.js', opts: { mode: 'workbench' } }]);

    // 2) Fallback path (no rawRef, zero global coupling): bypasses inline-diff interception and cleans attribute afterward
    const m2 = actions.buildDiffChipFlatMenu(
      { zone: 'conversation', kind: 'diff-chip', target: chip, node: chip, uri: '', rawUri: '', isExpanded: false },
      { doc, win, env: {}, t: (k) => k, quoteToComposer: () => {}, openTurnAllDiffs: () => {} }
    );
    m2.find((i) => i.id === 'openInSidebar').run();
    assert.equal(nativeOpens, 1, 'openInSidebar fallback must invoke host native click');
    assert.equal(idc.getDebugState().inlineDiffToggleCount, 0, 'openInSidebar fallback must not toggle inline-diff');
    assert.equal(chip.hasAttribute('data-ag-bypass-inline-diff'), false, 'temporary bypass attribute must be cleaned after click');
  } finally {
    idc.destroy();
  }
});

test('foldStaticCssConstTokens preserves descendant space before :is/:where/:not/:: in static and interpolated CSS arrays', () => {
  const { tokenizeJs } = require(path.join(ROOT, 'src', 'compiler', 'js-tokenizer.cjs'));
  const { serializeTokens } = require(path.join(ROOT, 'src', 'compiler', 'js-serializer.cjs'));
  const { foldStaticCssConstTokens } = require(path.join(ROOT, 'src', 'compiler', 'part-preprocess.cjs'));

  const staticSrc = [
    'const TEST_CSS = [',
    "  'html[data-ag-cs-style]{',",
    "  '& :is(.ag-cs-ctx-menu,.ag-cs-ctx-submenu){position:fixed;min-width:176px;}',",
    "  '& [data-row] :not(.hidden) ::before{content:\"a : b\";color: red;}',",
    "  '}',",
    "].join('');",
  ].join('\n');
  const foldedStatic = serializeTokens(foldStaticCssConstTokens(tokenizeJs(staticSrc)));
  assert.match(foldedStatic, /& :is\(\.ag-cs-ctx-menu,\.ag-cs-ctx-submenu\)\{position:fixed;min-width:176px\}/);
  assert.doesNotMatch(foldedStatic, /&:is\(\.ag-cs-ctx-menu/);
  assert.match(foldedStatic, /\[data-row\] :not\(\.hidden\) ::before\{content:\\"a : b\\";color:red\}/);

  const interpSrc = [
    'const X = ".extra";',
    'const MIX_CSS = [',
    "  'html[data-a] :is(.b,.c){color: #ffffff;}',",
    "  '& .row ' + X + ' :where(.k){border: 1px solid ',",
    '  X,',
    "  ' !important;}',",
    "].join('');",
  ].join('\n');
  const foldedInterp = serializeTokens(foldStaticCssConstTokens(tokenizeJs(interpSrc)));
  assert.match(foldedInterp, /html\[data-a\] :is\(\.b,\.c\)\{color:#fff\}/);
  assert.doesNotMatch(foldedInterp, /html\[data-a\]:is\(/);
  const evalInterp = vm.runInNewContext(`${foldedInterp}; MIX_CSS;`, {});
  assert.equal(evalInterp, 'html[data-a] :is(.b,.c){color:#fff}& .row .extra :where(.k){border: 1px solid .extra !important}');
});

test('compiled Ch16 contextMenu & Ch27/Ch29 bundles mount intact descendant :is() CSS rules in VM', () => {
  const cdp = require(path.join(ROOT, 'cdp.js'));
  const cfg = cdp.DEFAULT_CONFIG;
  const runCompiled = (expr) => {
    const styles = new Map();
    const makeEl = (tag) => ({
      tagName: String(tag).toUpperCase(),
      id: '',
      textContent: '',
      style: { cssText: '' },
      children: [],
      classList: { contains: (c) => c === 'theme-standalone', add() {}, remove() {}, toggle() {} },
      setAttribute(k, v) { if (k === 'id') this.id = String(v); },
      getAttribute() { return ''; },
      removeAttribute() {},
      appendChild(c) { this.children.push(c); if (c.tagName === 'STYLE') styles.set(c.id || styles.size, c); return c; },
      addEventListener() {},
      removeEventListener() {},
      querySelector() { return null; },
      querySelectorAll() { return []; },
    });
    const head = makeEl('head'), body = makeEl('body'), de = makeEl('html');
    const doc = {
      head, body, documentElement: de, hidden: false,
      createElement: makeEl,
      getElementById(id) { return styles.get(id) || null; },
      querySelector() { return null; },
      querySelectorAll() { return []; },
      addEventListener() {},
      removeEventListener() {},
    };
    const sb = {
      window: null, globalThis: null, self: null, top: null, document: doc,
      console, setTimeout: () => 0, clearTimeout: () => {},
      requestAnimationFrame: () => 0, cancelAnimationFrame: () => {},
      URL, Map, Set, WeakMap, WeakSet,
      MutationObserver: class { observe() {} disconnect() {} },
      navigator: { language: 'en' },
      location: { href: 'http://localhost/', pathname: '/' },
      addEventListener() {},
      removeEventListener() {},
      __agPrism: { getState: () => ({ cfg }) },
    };
    sb.window = sb; sb.globalThis = sb; sb.self = sb; sb.top = sb;
    vm.runInNewContext(expr, sb);
    return { sb, styles };
  };

  const ch16 = runCompiled(cdp.buildContextMenuChannelExpression(cfg));
  const ctxCss = ch16.styles.get('ag-prism-ctx-menu-css')?.textContent || ch16.sb.__agPrismContextMenuCss || '';
  assert.ok(ctxCss.includes('html[data-ag-cs-style]{& :is(.ag-cs-ctx-menu,.ag-cs-ctx-submenu){position:fixed'), 'Ch16 must keep descendant & :is(.ag-cs-ctx-menu) rule');
  assert.ok(ctxCss.includes('& :is(.ag-cs-ctx-menu,.ag-cs-ctx-submenu)>.ag-cs-ctx-item'), 'Ch16 must keep descendant menuitem rule');
  assert.equal(ctxCss.includes('&:is(.ag-cs-ctx-menu'), false, 'Ch16 must never collapse & :is( into &:is(');

  const ch29 = runCompiled(cdp.buildNativeSkinChannel({ ...cfg, nativeSkin: { enabled: true } }));
  const nsCss = [...ch29.styles.values()].map((s) => s.textContent).join('\n');
  assert.ok(nsCss.includes('] :is('), 'Ch29 nativeSkin must preserve descendant ] :is( selectors');

  const ch27 = runCompiled(cdp.buildCodexFlowChannel({ ...cfg, codexFlow: 'on' }));
  const cfCss = [...ch27.styles.values()].map((s) => s.textContent).join('\n');
  assert.ok(cfCss.includes('& :is('), 'Ch27 codexFlow must preserve descendant & :is( selectors');
});

test('A1/A2/A3 regression: selection-pill suppression, selection vs plain menu split, flattened shareCard & unified terminology', () => {
  const cdp = require(path.join(ROOT, 'cdp.js'));
  const zones = require(ZONES_PATH);
  const i18nMod = require(I18N_PATH);
  const cfI18n = require(path.join(ROOT, 'vendor', 'codex-flow', 'codex-flow-i18n.js'));
  const env = createCtxUiEnv({ lang: 'zh-CN' });
  const { doc, win, mk, ctl, setSelection } = env;

  const conv = mk('div');
  conv.setAttribute('data-testid', 'conversation-view');
  const msg = mk('div');
  msg.setAttribute('data-testid', 'planner-response-text');
  msg.textContent = 'Selected assistant paragraph for A1/A2 verification.';
  conv.appendChild(msg);

  // Simulate Antigravity 2.43.1 native selection pill wrapped in .selection-quote-popup
  const pillShell = mk('div');
  pillShell.className = 'absolute select-none z-50 selection-popup selection-quote-popup';
  const pill = mk('div');
  pill.className = 'agy-selection-pill surface-glass';
  const qBtn = mk('button');
  qBtn.setAttribute('data-testid', 'selection-quote-button');
  pill.appendChild(qBtn);
  pillShell.appendChild(pill);
  conv.appendChild(pillShell);
  doc.body.appendChild(conv);

  try {
    // A1: Opening menu on selection sets data-ag-cs-ctx-open="1" & data-ag-cs-pill-suppressed="1" without removing pill or clearing selection
    setSelection('Selected assistant');
    const menuSel = ctl.openAt(260, 220, { target: msg, selectedText: 'Selected assistant' });
    assert.ok(menuSel, 'Selection context menu must open');
    assert.equal(doc.documentElement.getAttribute('data-ag-cs-ctx-open'), '1');
    assert.equal(pillShell.getAttribute('data-ag-cs-pill-suppressed'), '1');
    assert.equal(pill.isConnected, true, 'Native .agy-selection-pill DOM node must never be removed');
    assert.equal(win.getSelection().toString(), 'Selected assistant', 'Current text selection must remain intact');

    // A2 (with selection): rail=[copy], items ONLY [quote, askBtw] (0 openTurnDiff / shareCard / exportMarkdown)
    const selItemIds = [...menuSel.querySelectorAll('.ag-cs-ctx-item')].map((b) => b.getAttribute('data-ctx-action'));
    assert.deepEqual(selItemIds, ['quote', 'askBtw']);
    assert.equal(menuSel.querySelector('.ag-cs-ctx-rail-btn')?.getAttribute('data-ctx-action'), 'copy');

    // Closing restores attrs cleanly
    ctl.close(true);
    assert.equal(doc.documentElement.getAttribute('data-ag-cs-ctx-open'), null);
    assert.equal(pillShell.getAttribute('data-ag-cs-pill-suppressed'), null);

    // A2 (plain bubble, no selection): rail=[copy], flat items=[quote, askBtw, openTurnDiff, shareCard, exportMarkdown] (0 submenu)
    const plainSpec = zones.buildMenuSpec(
      { zone: 'conversation', kind: 'message-bubble', selectedText: '', messageText: msg.textContent, target: msg, turns: [{ role: 'assistant', text: msg.textContent }] },
      { doc, win, cfg: { language: 'zh-CN' } }
    );
    assert.deepEqual(plainSpec.quickActions.map((q) => q.id), ['copy']);
    assert.deepEqual(plainSpec.items.map((i) => i.id), ['cmdCompact', 'quote', 'askBtw', 'openTurnDiff', 'shareCard', 'exportMarkdown']);
    assert.equal(plainSpec.items.some((i) => Array.isArray(i.submenu)), false, 'Plain message-bubble menu must have 0 nested submenus');
    assert.ok(stylesMod.ICONS.share && stylesMod.ICONS.markdown, 'share & markdown icons must exist in context-menu-styles');

    // A1 CSS & teardown contract (0 :has() + symmetric cleanup)
    assert.ok(stylesMod.CONTEXT_MENU_CSS.includes('&[data-ag-cs-ctx-open="1"] :is(.agy-selection-pill,.selection-quote-popup,[data-ag-cs-pill-suppressed="1"])'));
    assert.equal(stylesMod.CONTEXT_MENU_CSS.includes(':has('), false);
    assert.ok(cdp.REMOVE_EXPRESSION.includes('data-ag-cs-ctx-open'));
    assert.ok(cdp.REMOVE_EXPRESSION.includes('data-ag-cs-pill-suppressed'));

    // A3 terminology unification across zh-CN / zh-TW (0 legacy terms)
    assert.equal(i18nMod.t('zh-CN', 'quoteReply'), '引用');
    assert.equal(i18nMod.t('zh-CN', 'railAskBtw'), '侧边提问');
    assert.equal(i18nMod.t('zh-CN', 'btwSel'), '侧边提问');
    assert.equal(i18nMod.t('zh-CN', 'btwTurn'), '本轮侧边提问');
    assert.equal(i18nMod.t('zh-CN', 'btwPlain'), '打开侧边提问');
    assert.equal(i18nMod.t('zh-TW', 'quoteReply'), '引用');
    assert.equal(i18nMod.t('zh-TW', 'railAskBtw'), '側邊提問');
    assert.equal(cfI18n.t('zh-CN', 'quoteAsk'), '引用');
    assert.equal(cfI18n.t('zh-TW', 'quoteAsk'), '引用');
    const legacyRe = /引用追[问問]|侧边追问|側邊追問|旁路提[问問]/;
    for (const rel of ['vendor/context-menu/context-menu-i18n.js', 'vendor/codex-flow/codex-flow-i18n.js', 'vendor/host-i18n/zh-CN.json', 'vendor/host-i18n/zh-TW.json']) {
      assert.equal(legacyRe.test(fs.readFileSync(path.join(ROOT, rel), 'utf8')), false, `${rel} must contain 0 legacy terminology`);
    }
  } finally {
    ctl.destroy();
  }
});
