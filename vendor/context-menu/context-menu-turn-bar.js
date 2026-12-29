// Obsidian Prism -- Ch16 Per-Turn Footer Bar ([Turn Diff] / [...]) (vendor/context-menu/context-menu-turn-bar.js)
// Zero polling (MutationObserver + rAF), conditional [Turn Diff] only when turn modified files, upward 16px [...] menu.
(function (root) {
  'use strict';
  const G = root || (typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : null);
  if (!G) return;

  const TOOLBAR_SEL = '[data-testid="cascade-system-message-toolbar"]';
  const TURN_SCOPE_SEL = '[data-testid="conversation-turn"], [data-turn-index], [data-ag-cf-turn="1"], [data-message-id]';
  const PORTAL_ID = 'ag-prism-overlay-portal', SVG_NS = 'http://www.w3.org/2000/svg', CTX_OPEN = 'data-ag-cs-ctx-open', PILL_SUPP = 'data-ag-cs-pill-suppressed';
  const PILL_SEL = '.agy-selection-pill,.selection-quote-popup,[data-testid="selection-quote-button"],[data-testid="selection-btw-button"]';
  const PILL_SHELL_SEL = '.selection-quote-popup,.selection-popup,.agy-selection-pill';
  const NO_TR = 'translate:no,data-no-translate:true,data-ag-localization-skip:true,data-agy-no-translate:true,data-antigravity-zh-skip:1,data-ag-no-i18n:1,data-agi18n-ignore:true,data-ag-owned:1'.split(',').map((s) => s.split(':'));
  const FILE_EDIT_TOOL_RE = /(?:edit|write|create|replace|code_?action|patch|apply_diff|multi_replace|delete_file)/i;
  const ICONS = {
    turnDiff: ['M7 16V4m0 0L3 8m4-4l4 4', 'M17 8v12m0 0l4-4m-4 4l-4-4'], more: [],
    share: ['M4 12v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7', 'M16 6l-4-4-4 4', 'M12 2v13'],
    md: ['M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z', 'M14 2v6h6', 'M8 13h8', 'M8 17h5'],
    btw: ['M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z'],
  };
  const isFn = (v) => typeof v === 'function', isObj = (v) => Boolean(v && typeof v === 'object');
  const stopEv = (e) => { e?.preventDefault?.(); e?.stopPropagation?.(); };
  const ga = (e, k) => e?.getAttribute?.(k);
  const sa = (e, k, v) => e?.setAttribute?.(k, String(v));
  const markOwned = (el) => { if (isFn(el?.setAttribute)) for (const p of NO_TR) el.setAttribute(p[0], p[1]); return el; };

  function mkSvg(doc, name, sz = 14) {
    if (!isFn(doc?.createElementNS)) return doc.createElement('span');
    const mkN = (t, a) => { const n = doc.createElementNS(SVG_NS, t); for (const k in a) n.setAttribute(k, String(a[k])); return n; };
    const svg = mkN('svg', { width: sz, height: sz, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.65', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' });
    if (name === 'more') { for (const cx of [5, 12, 19]) svg.appendChild(mkN('circle', { cx, cy: 12, r: 1.6, fill: 'currentColor', stroke: 'none' })); return svg; }
    for (const d of ICONS[name] || []) svg.appendChild(mkN('path', { d }));
    return svg;
  }

  function stepHasFileEdit(step) {
    if (!isObj(step)) return false;
    const v = isObj(step.value) ? step.value : step;
    if (step.codeAction || v.codeAction || step.fileDiff || v.fileDiff || step.unifiedDiff || v.unifiedDiff) return true;
    const ds = step.diffStats || v.diffStats || step.stats || v.stats;
    if (isObj(ds) && ((Number(ds.additions ?? ds.linesAdded) || 0) > 0 || (Number(ds.deletions ?? ds.linesRemoved) || 0) > 0)) return true;
    if ((Array.isArray(step.modifiedFiles) && step.modifiedFiles.length) || (Array.isArray(v.modifiedFiles) && v.modifiedFiles.length)) return true;
    return FILE_EDIT_TOOL_RE.test(String(step.type || step.case || step.toolName || v.toolName || v.name || ''));
  }

  function hasTurnFileChanges(toolbarEl, win) {
    if (!toolbarEl) return false;
    const meta = (win?.__agPrismHostLsBridge || G.__agPrismHostLsBridge)?.readTurnMeta?.(toolbarEl) || null;
    if (Array.isArray(meta?.steps) && meta.steps.some(stepHasFileEdit)) return true;
    const turnRoot = toolbarEl.closest?.(TURN_SCOPE_SEL) || toolbarEl.parentElement;
    return Boolean(turnRoot?.querySelector?.('[data-testid="diff-line-count"],[data-ag-diff-chip="1"],[data-testid="changed-files-card"],[data-ag-diff-uri]'));
  }

  function extractTurnSnapshots(toolbarEl, doc) {
    const scope = toolbarEl?.closest?.('[data-testid="conversation-view"]') || doc, turnEl = toolbarEl?.closest?.(TURN_SCOPE_SEL) || toolbarEl?.parentElement, turns = [];
    let ci = -1;
    for (const n of scope?.querySelectorAll?.('[data-testid="user-message-bubble"],[data-testid="user-message"],[data-testid="planner-response-text"],[data-testid="agent-response"],[data-testid="assistant-message"]') || []) {
      const text = String(n.textContent || '').trim();
      if (!text) continue;
      const idx = turns.length;
      turns.push({ role: String(ga(n, 'data-testid') || '').includes('user') ? 'user' : 'assistant', text, el: n });
      if (turnEl && (turnEl === n || turnEl.contains?.(n) || n.contains?.(toolbarEl))) ci = idx;
    }
    if (!turns.length && turnEl) { const txt = String(turnEl.textContent || '').trim(); if (txt) { turns.push({ role: 'assistant', text: txt, el: turnEl }); ci = 0; } }
    return { turns, currentIdx: ci >= 0 ? ci : Math.max(0, turns.length - 1) };
  }

  function createTurnBarController(opts = {}) {
    const win = opts.win || opts.window || (typeof window !== 'undefined' ? window : G);
    const doc = opts.doc || opts.document || win?.document || (typeof document !== 'undefined' ? document : null);
    const i18n = opts.i18n || win?.__agPrismContextMenuI18n || G.__agPrismContextMenuI18n || null;
    const share = opts.share || win?.__agPrismContextMenuShareCard || win?.__agPrismContextMenuShare || G.__agPrismContextMenuShare || null;
    const zones = opts.zones || win?.__agPrismContextMenuZones || G.__agPrismContextMenuZones || null;
    const getLang = isFn(opts.getLang) ? opts.getLang : () => (i18n?.resolveLang ? i18n.resolveLang(doc, win, opts.config) : 'en');
    const tr = (k, v) => (i18n?.t ? i18n.t(getLang(), k, v) : k);
    const onToast = isFn(opts.onToast) ? opts.onToast : () => {};
    const triggerBtw = isFn(opts.triggerBtw) ? opts.triggerBtw : (txt) => win?.__agPrismContextMenu?.triggerBtw?.(txt);

    let dead = false, obs = null, busOff = null, sT = 0, sR = 0, pHid = false, pFull = false, visB = false, aMenu = null, aTrig = null, mUns = [];
    const dBars = new Set(), sBars = new WeakMap();
    const mk = (t, c, x) => { const e = doc.createElement(t); if (c) e.className = c; if (x != null) e.textContent = String(x); return e; };

    function ensurePortal() {
      if (!doc?.body || !isFn(doc.createElement)) return null;
      let p = (isFn(doc.getElementById) ? doc.getElementById(PORTAL_ID) : null) || doc.body.querySelector?.('#' + PORTAL_ID);
      if (!p) { p = markOwned(doc.createElement('div')); p.id = PORTAL_ID; sa(p, 'id', PORTAL_ID); if (p.style) p.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:9990;contain:layout style'; doc.body.appendChild(p); }
      return p;
    }

    function syncCtxOpen(on, force) {
      const de = doc?.documentElement;
      if (!de) return;
      try {
        if (on) {
          de.setAttribute?.(CTX_OPEN, '1');
          for (const n of doc?.querySelectorAll?.(PILL_SEL) || []) (n.closest?.(PILL_SHELL_SEL) || n)?.setAttribute?.(PILL_SUPP, '1');
          return;
        }
        if (!force && [...(doc?.querySelectorAll?.('.ag-cs-ctx-menu') || [])].some((m) => m.isConnected !== false && ga(m, 'data-closing') !== '1')) return;
        de.removeAttribute?.(CTX_OPEN);
        for (const n of doc?.querySelectorAll?.('[' + PILL_SUPP + ']') || []) n.removeAttribute?.(PILL_SUPP);
      } catch {}
    }

    function closeMenu() {
      while (mUns.length) try { mUns.pop()(); } catch {}
      try { aMenu?.remove?.(); } catch {}
      aMenu = null;
      if (aTrig) { try { sa(aTrig, 'aria-expanded', 'false'); } catch {} aTrig = null; }
      syncCtxOpen(false);
    }

    function openUpwardMenu(toolbarEl, trig) {
      if (dead || !doc?.body) return null;
      if (aMenu && aTrig === trig) { closeMenu(); return null; }
      closeMenu();
      try { const CE = win?.CustomEvent || (typeof CustomEvent === 'function' ? CustomEvent : null); win?.dispatchEvent?.(CE ? new CE('ag-prism:ctx-open', { detail: { source: 'turn-bar' } }) : { type: 'ag-prism:ctx-open', detail: { source: 'turn-bar' } }); } catch {}
      const portal = ensurePortal();
      if (!portal) return null;
      const lang = getLang(), { turns, currentIdx } = extractTurnSnapshots(toolbarEl, doc), curTurn = turns[currentIdx] || null;
      const shareMod = share || win?.__agPrismContextMenuShareCard || win?.__agPrismContextMenuShare || null;
      const menu = markOwned(mk('div', 'ag-cs-ctx-menu'));
      for (const [k, v] of [['role', 'menu'], ['data-ag-prism-ctx-menu', '1'], ['data-ag-turn-menu', '1'], ['data-ag-ctx-dir', 'up'], ['data-ag-cs-prism-box', '1'], ['data-ag-cs-prism-reflect', 'bottom']]) sa(menu, k, v);
      menu.tabIndex = -1;
      const addRow = (id, ic, lbl, fn) => {
        const b = mk('button', 'ag-cs-ctx-item'); b.type = 'button'; sa(b, 'role', 'menuitem'); sa(b, 'data-ctx-action', id);
        b.appendChild(mkSvg(doc, ic, 15)); b.appendChild(mk('span', 'ag-cs-ctx-lbl', lbl));
        b.addEventListener('click', (ev) => { stopEv(ev); closeMenu(); fn(); }); menu.appendChild(b);
      };
      addRow('shareCard', 'share', tr('shareCard'), () => { if (!turns.length) return onToast(tr('noTurnsToast'), 'warn'); shareMod?.openShareCardModal?.({ doc, win, lang, turns, initialSelectedIndices: [currentIdx], onToast }); });
      addRow('exportMarkdown', 'md', tr('exportMarkdown'), async () => {
        const md = shareMod?.exportTurnsToMarkdown ? shareMod.exportTurnsToMarkdown(curTurn ? [curTurn] : turns, { lang }) : (curTurn?.text || '');
        if (!md) return onToast(tr('noTurnsToast'), 'warn');
        try { await win?.navigator?.clipboard?.writeText?.(md); onToast(tr('exportedMdToast'), 'ok'); } catch { onToast(tr('copyFailedToast'), 'warn'); }
      });
      addRow('btwTurn', 'btw', tr('btwTurn'), () => triggerBtw(curTurn?.text?.slice(0, 1200) || ''));
      const ar = trig.getBoundingClientRect?.() || { left: 120, top: 400, right: 146, bottom: 426 };
      portal.appendChild(menu);
      const mr = menu.getBoundingClientRect?.() || { width: 236, height: 168 }, vw = Number(win?.innerWidth) || 1280, vh = Number(win?.innerHeight) || 800;
      const mw = mr.width > 0 ? mr.width : 236, mh = mr.height > 0 ? mr.height : 168, topUp = ar.top - mh - 6;
      if (menu.style) { menu.style.left = Math.round(Math.max(8, Math.min(ar.left, vw - mw - 8))) + 'px'; menu.style.top = Math.round(topUp >= 8 ? topUp : Math.min(vh - mh - 8, (ar.bottom || ar.top + 26) + 6)) + 'px'; }
      aMenu = menu; aTrig = trig; sa(trig, 'aria-expanded', 'true'); syncCtxOpen(true);
      try { win?.__agPrismRim?.mountNewBoxes?.(); } catch {}
      const onDown = (ev) => { const t = ev?.target; if (!t || (!aMenu?.contains?.(t) && !trig.contains?.(t))) closeMenu(); };
      const onKey = (ev) => { if (ev?.key === 'Escape') { stopEv(ev); closeMenu(); } };
      const onOther = (ev) => { if (ev?.detail?.source !== 'turn-bar') closeMenu(); };
      for (const [tgt, evN, fn, opt] of [[doc, 'mousedown', onDown, true], [doc, 'keydown', onKey, true], [win, 'blur', closeMenu, false], [win, 'resize', closeMenu, false], [win, 'ag-prism:ctx-open', onOther, false]]) {
        if (isFn(tgt?.addEventListener)) { tgt.addEventListener(evN, fn, opt); mUns.push(() => { try { tgt.removeEventListener?.(evN, fn, opt); } catch {} }); }
      }
      return menu;
    }

    function resolveToolbarMount(el) {
      for (const ch of el?.children || []) {
        if (!ch || ch.tagName !== 'DIV' || ga(ch, 'data-ag-owned') === '1') continue;
        const cls = typeof ch.className === 'string' ? ch.className : '';
        if (/\bflex\b/.test(cls) && !/\bflex-col\b/.test(cls)) return { host: ch, before: [...(ch.children || [])].find((n) => n && n.tagName === 'SPAN' && !ga(n, 'data-ag-owned')) || null };
      }
      return { host: el, before: null };
    }

    function syncToolbar(tb) {
      if (dead || !tb || tb.isConnected === false) return;
      const { host, before } = resolveToolbarMount(tb), tn = tb.closest?.(TURN_SCOPE_SEL) || tb.parentElement;
      let diffBtn = tb.querySelector?.('[data-ag-turn-act="turn-diff"]'), moreBtn = tb.querySelector?.('[data-ag-turn-act="more"]');
      const sigOf = (d) => `${getLang() || 'en'}:${d}:${Boolean(moreBtn && moreBtn.parentNode === host)}:${tn?.children?.length || 0}`;
      if (sBars.get(tb) === sigOf(Boolean(diffBtn && diffBtn.parentNode === host)) && moreBtn) return;
      const hasDiff = hasTurnFileChanges(tb, win);
      const ins = (n, ref) => { const r = (ref && ref.parentNode === host) ? ref : (before && before.parentNode === host ? before : null); if (r && isFn(host.insertBefore)) host.insertBefore(n, r); else host.appendChild(n); };
      if (hasDiff) {
        if (!diffBtn) {
          diffBtn = markOwned(mk('button', 'ag-cs-turn-diff-btn')); diffBtn.type = 'button'; sa(diffBtn, 'data-ag-turn-act', 'turn-diff');
          diffBtn.appendChild(mkSvg(doc, 'turnDiff', 13)); diffBtn.appendChild(mk('span', '', tr('turnDiffBtn')));
          diffBtn.addEventListener('click', (ev) => {
            stopEv(ev);
            const meta = (win?.__agPrismHostLsBridge || G.__agPrismHostLsBridge)?.readTurnMeta?.(tb) || null;
            const zMod = zones || win?.__agPrismContextMenuZones || G.__agPrismContextMenuZones, te = tb.closest?.(TURN_SCOPE_SEL) || tb.parentElement;
            if (zMod?.openTurnAllDiffs) zMod.openTurnAllDiffs({ target: tb, turnEl: te, cascadeId: meta?.cascadeId || null, stepIndex: meta?.stepIndex ?? null }, { doc, win, onToast });
            else for (const c of te?.querySelectorAll?.('[data-ag-diff-chip="1"]:not([data-ag-inline-diff-open="1"])') || []) c.click?.();
          });
          ins(diffBtn, moreBtn);
        } else if (diffBtn.parentNode !== host) ins(diffBtn, moreBtn);
        sa(diffBtn, 'title', tr('openTurnDiff')); sa(diffBtn, 'aria-label', tr('openTurnDiff'));
        const lbl = diffBtn.querySelector?.('span'); if (lbl) lbl.textContent = tr('turnDiffBtn');
      } else if (diffBtn) try { diffBtn.remove(); } catch {}
      if (!moreBtn) {
        moreBtn = markOwned(mk('button', 'ag-cs-turn-more-btn')); moreBtn.type = 'button'; sa(moreBtn, 'data-ag-turn-act', 'more'); sa(moreBtn, 'aria-haspopup', 'menu'); sa(moreBtn, 'aria-expanded', 'false');
        moreBtn.appendChild(mkSvg(doc, 'more', 15));
        moreBtn.addEventListener('click', (ev) => { stopEv(ev); openUpwardMenu(tb, moreBtn); });
        ins(moreBtn, null);
      } else if (moreBtn.parentNode !== host) ins(moreBtn, null);
      sa(moreBtn, 'title', tr('moreActions')); sa(moreBtn, 'aria-label', tr('moreActions'));
      sBars.set(tb, sigOf(Boolean(hasDiff)));
    }

    function syncNow(list) {
      if (dead || !doc?.querySelectorAll) return;
      let cf; try { cf = (win?.__agPrism || G.__agPrism)?.getState?.()?.cfg?.codexFlow; } catch {}
      if (cf === 'off' || cf === false) { closeMenu(); dBars.clear(); pFull = false; try { doc.querySelectorAll('[data-ag-turn-act]')?.forEach?.((n) => n.remove()); } catch {} return; }
      if (Array.isArray(list)) { for (const x of list) syncToolbar(x); return; }
      dBars.clear(); pFull = false;
      for (const tb of doc.querySelectorAll(TOOLBAR_SEL)) syncToolbar(tb);
    }

    function flushDirty() {
      if (dead) return;
      if (doc?.hidden === true) { pHid = true; return; }
      if (!pFull && dBars.size > 0) { const b = [...dBars]; dBars.clear(); syncNow(b); return; }
      if (pFull) { pFull = false; dBars.clear(); syncNow(); }
    }
    function scheduleSync() {
      if (dead) return;
      if (doc?.hidden === true) { pHid = true; return; }
      if (sT) return;
      sT = setTimeout(() => { sT = 0; if (dead) return; if (doc?.hidden === true) { pHid = true; return; } if (isFn(win?.requestAnimationFrame)) sR = win.requestAnimationFrame(() => { sR = 0; flushDirty(); }); else flushDirty(); }, 150);
    }
    const onVis = () => { if (!dead && doc?.hidden !== true && pHid) { pHid = false; flushDirty(); } };
    const addIn = (el) => { for (const b of el?.querySelectorAll?.(TOOLBAR_SEL) || []) dBars.add(b); };
    function collectEl(el, isAdded) {
      if (!el || el.nodeType !== 1 || (isAdded && ga(el, 'data-ag-owned') === '1')) return;
      const own = el.matches?.(TOOLBAR_SEL) ? el : el.closest?.(TOOLBAR_SEL);
      if (own) { dBars.add(own); return; }
      if (isAdded) addIn(el);
      const turn = el.closest?.(TURN_SCOPE_SEL);
      if (turn && (!isAdded || turn !== el)) { addIn(turn); if (!isAdded) return; }
      if (!isAdded) for (const ch of el.children || []) if (ch?.matches?.(TOOLBAR_SEL)) dBars.add(ch);
    }
    function handleMut(recs) {
      if (dead || !Array.isArray(recs) || !recs.length) return;
      let touched = false;
      for (const r of recs) {
        const t = r?.target;
        if (!t || ga(t, 'data-ag-owned') === '1' || t.closest?.('[data-ag-owned="1"]')) continue;
        let hit = false;
        for (const n of r.addedNodes || []) if (n && n.nodeType !== 3 && ga(n, 'data-ag-owned') !== '1') { hit = true; collectEl(n, true); }
        if (!hit) for (const n of r.removedNodes || []) if (n && n.nodeType !== 3 && ga(n, 'data-ag-owned') !== '1') { hit = true; break; }
        if (hit) { collectEl(t, false); touched = true; }
      }
      if (touched && (dBars.size > 0 || pFull)) scheduleSync();
    }
    function startObs() {
      if (!visB && isFn(doc?.addEventListener)) { doc.addEventListener('visibilitychange', onVis); visB = true; }
      if (!doc?.body || obs || busOff) return;
      const bus = win?.__agDomBus || win?.__agPrismDomBus || G.__agDomBus || G.__agPrismDomBus || null;
      if (bus && isFn(bus.subscribe)) { try { busOff = bus.subscribe('ctx-turn-bar', handleMut, { doc, win, priority: 'low', throttleMs: 200, ignoreEditor: true, observeOptions: { childList: true, subtree: true } }); return; } catch {} }
      const MO = win?.MutationObserver || (typeof MutationObserver === 'function' ? MutationObserver : null);
      if (MO) { obs = new MO(handleMut); try { obs.observe(doc.body, { childList: true, subtree: true }); } catch {} }
    }
    function destroy() {
      if (dead) return;
      dead = true; closeMenu(); syncCtxOpen(false); pHid = pFull = false; dBars.clear();
      if (visB) { try { doc?.removeEventListener?.('visibilitychange', onVis); } catch {} visB = false; }
      if (sT) { clearTimeout(sT); sT = 0; }
      if (sR) { try { win?.cancelAnimationFrame?.(sR); } catch {} sR = 0; }
      if (busOff) { try { busOff(); } catch {} busOff = null; }
      if (obs) { try { obs.disconnect(); } catch {} obs = null; }
      try { doc?.querySelectorAll?.('[data-ag-turn-act]')?.forEach?.((n) => n.remove()); } catch {}
    }
    startObs(); syncNow();
    return { sync: syncNow, openUpwardMenu, closeMenu, destroy, isMenuOpen: () => Boolean(aMenu && aMenu.isConnected !== false) };
  }

  const api = { createTurnBarController, hasTurnFileChanges, extractTurnSnapshots, TOOLBAR_SEL };
  G.__agPrismContextMenuTurnBar = api;
  if (typeof window !== 'undefined' && window && window !== G) window.__agPrismContextMenuTurnBar = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this);
