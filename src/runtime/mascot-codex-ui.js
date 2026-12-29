// Mascot Bond & Interaction Codex UI (Swiss Optical v3 two-zone modal, reusable panel & Stage compat; 0 innerHTML, 0 idle rAF)
(function (root, factory) {
  const api = factory(root);
  if (root && typeof root === 'object') root.__agPrismMascotCodexUi = api;
  if (typeof window !== 'undefined' && window && window !== root) window.__agPrismMascotCodexUi = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : window, function (G) {
  'use strict';

  const STYLE_ID = 'ag-prism-mascot-codex-css';
  const STORAGE_KEY = 'ag-prism:mascot-bond-v1';
  const EVENT_NAME = 'ag-prism:mascot-bond-updated';
  const CLS_PREFIX = 'ag-cs-codex-';

  const PET_META = Object.freeze([
    { kind: 'clawd', slot: 'c', hex: '#d97757', nameKey: 'mascotSpeciesCrab', fb: 'Ember Crab' },
    { kind: 'cat', slot: 'k', hex: '#947fd6', nameKey: 'mascotSpeciesCat', fb: 'Shadow Cat' },
    { kind: 'dragon', slot: 'd', hex: '#d7dfef', nameKey: 'mascotSpeciesDragon', fb: 'Stardust Dragon' },
    { kind: 'whale', slot: 'w', hex: '#4e6fff', nameKey: 'mascotSpeciesWhale', fb: 'Abyssal Whale' },
  ]);
  const STATUS_KEYS = Object.freeze([
    { id: 'all', key: 'statusAll', fb: 'All' },
    { id: 'todo', key: 'statusTodo', fb: 'Locked' },
    { id: 'done', key: 'statusDone', fb: 'Unlocked' },
  ]);
  const CAT_DEFS = Object.freeze([
    { idx: '01', cat: 'direct', titleKey: 'mascotCodexCatDirect', fb: 'Direct Touch' },
    { idx: '02', cat: 'workflow', titleKey: 'mascotCodexCatWorkflow', fb: 'Typing & Commands' },
    { idx: '03', cat: 'ecosystem', titleKey: 'mascotCodexCatEcosystem', fb: 'Tasks & Collabs' },
  ]);
  const FB_LEVELS = Object.freeze([0, 30, 90, 200, 360].map((minXp, i) => ({ lv: i + 1, minXp, titleKey: `mascotBondLv${i + 1}` })));
  const FB_CATALOG = Object.freeze(
    'direct:poke=4,pet=6,feed_donut=12,feed_coffee=12,sleep_wake=5,tower_stack=10,toss_angry=3,chroma_cat=15#;workflow:typing_punct=3,send_salute=4,slash_theater=8,camp_handoff=4,code_copied=5,ripple_gaze=3;ecosystem:task_complete=8,files_changed=5,drag_social=6,mini_crabs=10'
      .split(';').flatMap((grp) => {
        const [cat, items] = grp.split(':');
        return items.split(',').map((spec) => {
          const secret = spec.endsWith('#');
          const [id, xp] = (secret ? spec.slice(0, -1) : spec).split('=');
          return secret ? { id, cat, xp: +xp, secret: true, species: ['cat'] } : { id, cat, xp: +xp };
        });
      })
  );

  const styleRefCounts = new WeakMap();
  const activeInstances = new Set();
  const sa = (el, k, v = '') => el?.setAttribute?.(k, String(v));
  const ra = (el, k) => el?.removeAttribute?.(k);

  const resolveThemeMod = (win) => {
    const existing = G.__agPrismMascotCodexTheme || win?.__agPrismMascotCodexTheme || null;
    if (existing) return existing;
    if (typeof require === 'function') { try { return require('./mascot-codex-theme.js'); } catch {} }
    return null;
  };
  const resolveBondMod = (win) =>
    G.__agPrismMascotBond || win?.__agPrismMascotBond || G.__agDualMascotRig?.bond || win?.__agDualMascotRig?.bond || null;
  const resolveI18nMod = (win) => G.__agPrismMascotBondI18n || win?.__agPrismMascotBondI18n || null;
  const normalizePetFilter = (pet) => (!pet || pet === 'all' ? null : pet === 'crab' ? 'clawd' : PET_META.some((m) => m.kind === pet) ? pet : null);
  const normalizeStatusFilter = (st) => (st === 'todo' || st === 'done' ? st : 'all');

  const fbResolveLevel = (xpRaw) => {
    const xp = Math.max(0, Math.floor(Number(xpRaw) || 0));
    let cur = FB_LEVELS[0], next = FB_LEVELS[1] || null;
    for (let i = 0; i < FB_LEVELS.length; i++) if (xp >= FB_LEVELS[i].minXp) { cur = FB_LEVELS[i]; next = FB_LEVELS[i + 1] || null; }
    const nextMinXp = next ? next.minXp : null;
    const progress = nextMinXp ? Math.max(0, Math.min(1, (xp - cur.minXp) / (nextMinXp - cur.minXp))) : 1;
    return { lv: cur.lv, titleKey: cur.titleKey, minXp: cur.minXp, nextMinXp, xp, progress };
  };

  const fbReadSnapshot = (win) => {
    const pets = { clawd: { xp: 0 }, cat: { xp: 0 }, dragon: { xp: 0 }, whale: { xp: 0 } }, codex = {};
    try {
      const ls = win?.localStorage || (typeof localStorage !== 'undefined' ? localStorage : null);
      const parsed = JSON.parse(ls?.getItem?.(STORAGE_KEY) || 'null');
      if (parsed && typeof parsed === 'object') {
        for (const m of PET_META) { const v = Number(parsed.pets?.[m.kind]?.xp); if (Number.isFinite(v) && v > 0) pets[m.kind].xp = Math.floor(v); }
        for (const e of FB_CATALOG) {
          const rec = parsed.codex?.[e.id];
          if (rec && typeof rec === 'object') {
            const n = Number(rec.n), p = Array.isArray(rec.p) ? rec.p.filter((x) => PET_META.some((m) => m.kind === x)) : [];
            codex[e.id] = { n: Number.isFinite(n) && n > 0 ? Math.floor(n) : 0, p };
          }
        }
      }
    } catch {}
    return { v: 1, pets, codex };
  };

  const getCatalogAndData = (win, snapOverride) => {
    const bondMod = resolveBondMod(win);
    const catalog = Array.isArray(bondMod?.CODEX_CATALOG) && bondMod.CODEX_CATALOG.length ? bondMod.CODEX_CATALOG : FB_CATALOG;
    const rawSnap = snapOverride?.pets && snapOverride?.codex ? snapOverride : (typeof bondMod?.readSnapshot === 'function' ? bondMod.readSnapshot(win) : fbReadSnapshot(win));
    const resolveLv = typeof bondMod?.resolveBondLevel === 'function' ? bondMod.resolveBondLevel : fbResolveLevel;
    return { catalog, resolveLv, pets: rawSnap?.pets || {}, codex: rawSnap?.codex || {} };
  };

  const readLiveRoster = (win, themeMod) => {
    const liveCfg = (win?.__agPrism || G.__agPrism)?.getState?.()?.cfg || null;
    return themeMod?.parseActiveRoster ? themeMod.parseActiveRoster(liveCfg ? liveCfg.mascot : 'crab', liveCfg?.features?.mascot) : { clawd: true, cat: true, dragon: false, whale: false };
  };

  const makeTranslator = (win, getLang, uiText) => (key, fb) => {
    const l = typeof getLang === 'function' ? getLang() : 'en';
    const mod = resolveI18nMod(win);
    if (mod && typeof mod.t === 'function') { const v = mod.t(l, key); if (v && v !== key) return v; }
    if (typeof uiText === 'function') { const u = uiText(l); if (u && typeof u[key] === 'string' && u[key]) return u[key]; }
    return fb || String(key);
  };

  const CODEX_BOREALIS_SHADOW_CSS = ':host-context(html[data-ag-theme-id="borealis"]) :is(.ag-cs-codex-dialog,.ag-cs-codex-panel){background:var(--ag-borealis-canvas,#1a1a1d)!important;background-image:none!important;border:0!important;border-radius:20px!important;color:var(--ag-borealis-ink-1,#eef0f4)!important}:host-context(html[data-ag-theme-id="borealis"]) :is(.ag-cs-codex-pet,.ag-cs-codex-entry){background:var(--ag-borealis-surface,#222328)!important;border:0!important;border-radius:14px!important;box-shadow:var(--ag-borealis-island-shadow,none)!important}:host-context(html[data-ag-theme-id="borealis"]) .ag-cs-codex-pet[data-selected="1"]{box-shadow:inset 0 0 0 1.5px var(--ag-borealis-ink-1,#eef0f4)!important;background:var(--ag-borealis-surface-high,#2c2e36)!important}:host-context(html[data-ag-theme-id="borealis"]) :is(.ag-cs-codex-filter-btn,.ag-cs-codex-close-btn,.ag-cs-bond-lv-pill,.ag-cs-codex-bar,.ag-cs-codex-toggle){background:var(--ag-borealis-well,#17181c)!important;border:0!important;border-radius:999px!important;color:var(--ag-borealis-ink-2,#a9b0bc)!important}:host-context(html[data-ag-theme-id="borealis"]) .ag-cs-codex-filter-btn[aria-pressed="true"]{background:var(--ag-borealis-surface-high,#2c2e36)!important;color:var(--ag-borealis-ink-1,#eef0f4)!important}:host-context(html[data-ag-theme-id="borealis"]) .ag-cs-codex-bar-fill{background:var(--ag-borealis-ink-1,#eef0f4)!important}';

  const ensureStyleInRoot = (doc, rootTarget, win) => {
    if (!doc || !rootTarget) return;
    const isShadow = rootTarget !== doc, host = isShadow ? rootTarget : doc.head;
    if (!host || typeof host.appendChild !== 'function') return;
    styleRefCounts.set(rootTarget, (styleRefCounts.get(rootTarget) || 0) + 1);
    const existing = isShadow
      ? (typeof rootTarget.querySelector === 'function' ? rootTarget.querySelector(`#${STYLE_ID}`) : null)
      : (typeof doc.getElementById === 'function' ? doc.getElementById(STYLE_ID) : null);
    const baseCss = resolveThemeMod(win)?.CODEX_CSS || '';
    const cssText = isShadow ? (baseCss ? `${baseCss}\n${CODEX_BOREALIS_SHADOW_CSS}` : CODEX_BOREALIS_SHADOW_CSS) : baseCss;
    if (existing) { if (cssText && existing.textContent !== cssText) existing.textContent = cssText; return; }
    const st = doc.createElement('style'); st.id = STYLE_ID; st.textContent = cssText; host.appendChild(st);
  };

  const releaseStyleInRoot = (doc, rootTarget, force = false) => {
    if (!rootTarget) return;
    const next = force ? 0 : Math.max(0, (styleRefCounts.get(rootTarget) || 0) - 1);
    if (next > 0) { styleRefCounts.set(rootTarget, next); return; }
    styleRefCounts.delete(rootTarget);
    try { (rootTarget !== doc ? rootTarget.querySelector?.(`#${STYLE_ID}`) : doc?.getElementById?.(STYLE_ID))?.remove?.(); } catch {}
  };

  const resolveShadowRoot = (doc, node) => {
    try {
      const rn = typeof node?.getRootNode === 'function' ? node.getRootNode() : null;
      if (rn && rn !== doc && rn.host && typeof rn.appendChild === 'function') return rn;
      for (let cur = node?.parentNode; cur && cur !== doc; cur = cur.parentNode) if (cur.host && typeof cur.appendChild === 'function') return cur;
    } catch {}
    return null;
  };

  const findAncestorByClass = (node, cls, stopRoot) => {
    for (let cur = node?.parentNode; cur && cur !== stopRoot; cur = cur.parentNode) {
      if (cur.classList?.contains?.(cls) || String(cur.className || '').split(/\s+/).includes(cls)) return cur;
    }
    return null;
  };

  const makeDomHelpers = (doc) => ({
    mk: (tag, cls, txt, attrs) => {
      const el = doc.createElement(tag);
      if (cls) el.className = cls.startsWith('ag-cs-') ? cls : CLS_PREFIX + cls;
      if (txt !== undefined && txt !== null) el.textContent = String(txt);
      if (attrs) for (const [k, v] of Object.entries(attrs)) { if (k === 'type') el.type = v; else sa(el, k, v); }
      return el;
    },
    ap: (p, ...cs) => { for (const c of cs) if (c) p.appendChild(c); return p; },
  });

  const bindFilterClicks = (ui, onAllPets, onPet, onStatus) => {
    const fns = new Map();
    const bind = (el, fn) => { if (!el) return; fns.set(el, fn); el.addEventListener('click', fn); };
    for (const meta of PET_META) bind(ui.petCardRefs[meta.kind]?.card, (ev) => { ev?.stopPropagation?.(); onPet(meta.kind); });
    for (const sk of STATUS_KEYS) bind(ui.statusBtns[sk.id], (ev) => { ev?.stopPropagation?.(); onStatus(sk.id); });
    bind(ui.allFilterBtn, (ev) => { ev?.stopPropagation?.(); onAllPets(); });
    return () => { for (const [el, fn] of fns) el.removeEventListener?.('click', fn); };
  };

  const buildCodexContent = ({ doc, win, tr, getLang, showHint, showClose, onClose }) => {
    const { mk, ap } = makeDomHelpers(doc);
    const themeMod = resolveThemeMod(win);
    const rootEl = mk('div', 'panel', null, { 'data-ag-mascot-codex-panel': '1', 'data-ag-mascot-codex-view': '1' });
    const hintEl = showHint ? mk('p', 'hint', null, { 'data-ag-codex-hint': '1' }) : null;

    const petsRow = mk('div', 'pets'), petCardRefs = {};
    for (const meta of PET_META) {
      const card = mk('button', 'pet', null, { type: 'button', 'data-ag-codex-pet': meta.kind, 'aria-pressed': 'false', 'data-selected': '0' });
      card.style?.setProperty?.('--codex-pet-hex', meta.hex);
      const cv = mk('canvas', 'pet-cv', null, { width: '44', height: '32', 'aria-hidden': 'true', 'data-ag-codex-pet-cv': meta.kind });
      cv.width = 44; cv.height = 32;
      const lvEl = mk('span', 'pet-lv', null, { 'data-ag-codex-pet-lv': meta.kind });
      const dot = mk('span', 'pet-dot', null, { 'aria-hidden': 'true' }), rosterTxt = mk('span', 'pet-roster-txt');
      const rosterWrap = ap(mk('span', 'pet-roster'), dot, rosterTxt);
      const pip = mk('span', 'pet-pip', null, { 'aria-hidden': 'true' }), nm = mk('span', 'pet-name');
      if (pip.style) pip.style.background = meta.hex;
      const tierName = mk('span', 'pet-tier-label'), xpText = mk('span', 'pet-xp'), barFill = mk('div', 'bar-fill');
      if (barFill.style) { barFill.style.background = meta.hex; barFill.style.width = '0%'; }
      const petCnt = mk('span', 'pet-cnt', null, { 'data-ag-codex-pet-cnt': meta.kind });
      ap(card, ap(mk('div', 'pet-top'), ap(mk('span', 'pet-stage'), cv), ap(mk('div', 'pet-badges'), lvEl, rosterWrap)), ap(mk('div', 'pet-name-row'), pip, nm), ap(mk('div', 'pet-tier'), tierName, xpText), ap(mk('div', 'pet-prog'), ap(mk('div', 'bar'), barFill), petCnt));
      ap(petsRow, card);
      petCardRefs[meta.kind] = { card, cv, nm, lvEl, dot, rosterTxt, rosterWrap, tierName, xpText, barFill, petCnt, drawnLv: -1 };
    }

    const allFilterBtn = mk('button', 'filter-btn', null, { type: 'button', 'data-ag-codex-filter': 'all' });
    const statusGroup = mk('div', 'seg', null, { role: 'group' }), statusBtns = {};
    for (const sk of STATUS_KEYS) ap(statusGroup, (statusBtns[sk.id] = mk('button', 'seg-btn', null, { type: 'button', 'data-ag-codex-status': sk.id, 'aria-pressed': sk.id === 'all' ? 'true' : 'false' })));
    const sumCountPill = mk('span', 'summary-pill', null, { 'data-ag-codex-summary-count': '1' });
    const closeBtn = showClose && typeof onClose === 'function' ? mk('button', 'close-btn', null, { type: 'button', 'data-ag-codex-close': '1' }) : null;
    const toolbar = ap(mk('div', 'toolbar'), ap(mk('div', 'toolbar-left'), allFilterBtn, statusGroup), ap(mk('div', 'toolbar-right'), sumCountPill, closeBtn));

    const catsWrap = mk('div', 'cats'), catRefs = {};
    for (const cd of CAT_DEFS) {
      const secEl = mk('div', 'cat', null, { 'data-ag-codex-cat': cd.cat });
      const secTitle = mk('span', 'cat-title'), secBarFill = mk('span', 'cat-bar-fill'), secProg = mk('span', 'cat-cnt'), grid = mk('div', 'grid');
      if (secBarFill.style) secBarFill.style.width = '0%';
      ap(secEl, ap(mk('div', 'cat-hdr'), ap(mk('div', 'cat-left'), mk('span', 'cat-idx', cd.idx), secTitle), ap(mk('div', 'cat-right'), ap(mk('span', 'cat-bar'), secBarFill), secProg)), grid);
      ap(catsWrap, secEl);
      catRefs[cd.cat] = { secEl, secTitle, secBarFill, secProg, grid };
    }
    const emptyEl = mk('div', 'empty', null, { 'data-ag-codex-empty': '1' });
    emptyEl.hidden = true; if (emptyEl.style) emptyEl.style.display = 'none';
    ap(catsWrap, emptyEl);
    ap(rootEl, hintEl, petsRow, toolbar, catsWrap);

    const renderBody = (selectedPet, statusFilter = 'all', data = undefined) => {
      const { catalog, resolveLv, pets, codex } = data || getCatalogAndData(win);
      const lang = typeof getLang === 'function' ? getLang() : 'en';
      const tUi = (k, fb) => (themeMod?.tTheme ? themeMod.tTheme(lang, k, fb) : fb);
      const activeMap = readLiveRoster(win, themeMod);

      if (hintEl) hintEl.textContent = tr('mascotCodexHint', 'Interact with mascots on the composer to earn bond XP.');
      if (closeBtn) { const ct = tr('mascotCodexClose', 'Close'); closeBtn.textContent = ct; sa(closeBtn, 'aria-label', ct); }
      sa(rootEl, 'data-ag-codex-filter-pet', selectedPet || 'all');
      sa(rootEl, 'data-ag-codex-filter-status', statusFilter);
      allFilterBtn.textContent = tr('mascotCodexAllPets', 'All Pets');
      sa(allFilterBtn, 'aria-pressed', selectedPet === null ? 'true' : 'false');

      for (const sk of STATUS_KEYS) {
        const sb = statusBtns[sk.id], on = statusFilter === sk.id;
        sb.textContent = tUi(sk.key, sk.fb);
        sa(sb, 'aria-pressed', on ? 'true' : 'false');
        sa(sb, 'data-active', on ? '1' : '0');
      }

      for (const meta of PET_META) {
        const ref = petCardRefs[meta.kind], info = resolveLv(pets[meta.kind]?.xp || 0);
        const lv = info.lv ?? info.level ?? 1, nextMin = info.nextMinXp ?? info.nextXp ?? null;
        const xp = info.xp ?? Number(pets[meta.kind]?.xp || 0), sel = selectedPet === meta.kind, isActive = Boolean(activeMap[meta.kind]);
        let petDone = 0, petTotal = 0;
        for (const e of catalog) {
          if (Array.isArray(e.species) && e.species.length && !e.species.includes(meta.kind)) continue;
          petTotal += 1;
          if (Array.isArray(codex[e.id]?.p) && codex[e.id].p.includes(meta.kind)) petDone += 1;
        }
        sa(ref.card, 'aria-pressed', sel ? 'true' : 'false');
        sa(ref.card, 'data-selected', sel ? '1' : '0');
        sa(ref.card, 'data-roster-active', isActive ? '1' : '0');
        sa(ref.dot, 'data-active', isActive ? '1' : '0');
        const rTxt = isActive ? tUi('rosterActive', 'On Stage') : tUi('rosterRest', 'Resting');
        ref.rosterTxt.textContent = rTxt; sa(ref.rosterWrap, 'title', rTxt);
        ref.nm.textContent = tr(meta.nameKey, meta.fb);
        ref.lvEl.textContent = `Lv.${lv}`;
        ref.tierName.textContent = tr(info.titleKey || info.key || `mascotBondLv${lv}`, `Lv.${lv}`);
        ref.xpText.textContent = nextMin ? `${xp}/${nextMin}` : `${xp} · ${tr('mascotCodexMax', 'MAX')}`;
        if (ref.barFill.style) ref.barFill.style.width = `${Math.round((info.progress || 0) * 100)}%`;
        ref.petCnt.textContent = `${petDone}/${petTotal}`;
        if (ref.drawnLv !== lv) { ref.drawnLv = lv; themeMod?.drawPetPortrait?.(ref.cv, win, meta.kind, lv); }
      }

      const doneWord = tUi('statusDone', 'Unlocked'), todoWord = tUi('statusTodo', 'Locked');
      let scopeTotal = 0, scopeDiscovered = 0, renderedCount = 0;

      for (const cd of CAT_DEFS) {
        const cRef = catRefs[cd.cat];
        cRef.secTitle.textContent = tr(cd.titleKey, cd.fb);
        while (cRef.grid.firstChild) cRef.grid.removeChild(cRef.grid.firstChild);
        const scopeItems = catalog.filter((e) => e.cat === cd.cat && (!selectedPet || !Array.isArray(e.species) || e.species.includes(selectedPet)));
        let catDone = 0;
        const displayItems = [];
        for (const e of scopeItems) {
          const rec = codex[e.id] || { n: 0, p: [] };
          const pList = Array.isArray(rec.p) ? rec.p : [], nCount = Number(rec.n) || 0;
          const discovered = selectedPet ? pList.includes(selectedPet) : pList.length > 0 || nCount > 0;
          if (discovered) { catDone += 1; scopeDiscovered += 1; }
          scopeTotal += 1;
          if ((statusFilter === 'done' && !discovered) || (statusFilter === 'todo' && discovered)) continue;
          displayItems.push({ e, pList, nCount, discovered });
        }

        for (const { e, pList, nCount, discovered } of displayItems) {
          renderedCount += 1;
          const isMaskedSecret = Boolean(e.secret && !discovered);
          const card = mk('div', 'entry', null, { 'data-ag-codex-entry': e.id, 'data-discovered': discovered ? '1' : '0', 'data-state': discovered ? 'done' : isMaskedSecret ? 'secret' : 'todo' });
          if (e.secret) sa(card, 'data-secret', '1');
          const titleTxt = isMaskedSecret ? `??? · ${tr('mascotCodexSecret', 'Secret')}` : tr(e.titleKey || `mc_${e.id}_t`, e.id);
          const leftWrap = ap(mk('div', 'entry-left'), mk('span', 'entry-mark', discovered ? '✓' : e.secret ? '?' : '•'), mk('span', 'entry-title', titleTxt));
          if (!isMaskedSecret) {
            const kbdTxt = themeMod?.getTriggerTag ? themeMod.getTriggerTag(lang, e.id) : '';
            if (kbdTxt) ap(leftWrap, mk('kbd', 'entry-kbd', kbdTxt, { 'data-ag-codex-kbd': e.id }));
          }
          const pillTxt = discovered ? (nCount > 0 ? `×${nCount}` : '✓') : `+${e.xp ?? e.firstXp ?? 0} XP`;
          const descTxt = isMaskedSecret ? tr('mc_chroma_cat_clue', 'A certain purple cat hides a prismatic secret…') : tr(e.hintKey || `mc_${e.id}_h`, '');
          const spRow = mk('div', 'entry-sps');
          const allowed = Array.isArray(e.species) && e.species.length ? e.species : PET_META.map((m) => m.kind);
          for (const sp of allowed) {
            const meta = PET_META.find((m) => m.kind === sp);
            if (!meta) continue;
            const hasSp = pList.includes(sp), fullSpName = tr(meta.nameKey, meta.fb);
            const spDot = mk('span', 'sp-dot', null, { 'aria-hidden': 'true' });
            if (spDot.style) spDot.style.background = meta.hex;
            ap(spRow, ap(mk('span', 'sp-pill', null, { 'data-ag-codex-entry-sp': sp, 'data-unlocked': hasSp ? '1' : '0', title: `${fullSpName} · ${hasSp ? doneWord : todoWord}` }), spDot, mk('span', 'sp-name', tUi(`short_${sp}`, fullSpName))));
          }
          ap(card, ap(mk('div', 'entry-top'), leftWrap, mk('span', 'entry-pill', pillTxt)), mk('div', 'entry-desc', descTxt), spRow);
          ap(cRef.grid, card);
        }

        const showSec = displayItems.length > 0;
        cRef.secEl.hidden = !showSec;
        if (cRef.secEl.style) cRef.secEl.style.display = showSec ? 'flex' : 'none';
        cRef.secProg.textContent = `${catDone}/${scopeItems.length}`;
        if (cRef.secBarFill.style) cRef.secBarFill.style.width = `${scopeItems.length ? Math.round((catDone / scopeItems.length) * 100) : 0}%`;
      }

      const showEmpty = renderedCount === 0 && scopeTotal > 0;
      emptyEl.hidden = !showEmpty;
      if (emptyEl.style) emptyEl.style.display = showEmpty ? 'block' : 'none';
      if (showEmpty) emptyEl.textContent = `${statusFilter === 'done' ? doneWord : todoWord} · 0/${scopeTotal}`;
      sumCountPill.textContent = `${scopeDiscovered}/${scopeTotal}`;
      return { visibleDiscovered: scopeDiscovered, visibleTotal: scopeTotal, renderedCount };
    };

    return { rootEl, allFilterBtn, statusBtns, closeBtn, petCardRefs, renderBody };
  };

  const resolveEnv = (opts, el) => {
    const doc = opts.doc || el?.ownerDocument || opts.win?.document || (typeof document !== 'undefined' ? document : null);
    return { doc, win: opts.win || doc?.defaultView || (typeof window !== 'undefined' ? window : G) };
  };
  const resolveShadowOpt = (doc, styleRoot, el) => (styleRoot && styleRoot !== doc ? styleRoot : null) || resolveShadowRoot(doc, el);

  function mountCodexPanel(opts = {}) {
    const container = opts.container || opts.inlineHost || null;
    const { doc, win } = resolveEnv(opts, container);
    if (!doc || !container) return null;

    let mountedShadowRoot = resolveShadowOpt(doc, opts.styleRoot, container);
    ensureStyleInRoot(doc, doc, win);
    if (mountedShadowRoot) ensureStyleInRoot(doc, mountedShadowRoot, win);

    const tr = makeTranslator(win, opts.getLang, opts.uiText);
    const showClose = opts.showClose !== false && typeof opts.onClose === 'function';
    const ui = buildCodexContent({ doc, win, tr, getLang: opts.getLang, showHint: opts.showHint !== false, showClose, onClose: opts.onClose });
    container.appendChild(ui.rootEl);

    let selectedPet = normalizePetFilter(opts.selectedPet), statusFilter = normalizeStatusFilter(opts.statusFilter), disposed = false;
    const syncShadowStyle = () => {
      if (disposed) return;
      const curShadow = resolveShadowOpt(doc, opts.styleRoot, ui.rootEl) || resolveShadowRoot(doc, container);
      if (curShadow && curShadow !== mountedShadowRoot) {
        if (mountedShadowRoot) releaseStyleInRoot(doc, mountedShadowRoot);
        ensureStyleInRoot(doc, (mountedShadowRoot = curShadow), win);
      }
    };
    const sync = (snap) => { if (!disposed) { syncShadowStyle(); ui.renderBody(selectedPet, statusFilter, snap ? getCatalogAndData(win, snap) : undefined); } };
    const setSelectedPet = (pet) => { if (!disposed) { selectedPet = normalizePetFilter(pet); sync(); } return selectedPet; };
    const setStatusFilter = (st) => { if (!disposed) { statusFilter = normalizeStatusFilter(st); sync(); } return statusFilter; };
    const onBondUpdated = (ev) => sync(ev?.detail?.snapshot);
    const onCloseClick = (ev) => { ev?.stopPropagation?.(); try { opts.onClose?.(); } catch {} };
    const unbindFilters = bindFilterClicks(ui, () => { selectedPet = null; sync(); }, (k) => { selectedPet = selectedPet === k ? null : k; sync(); }, (s) => { statusFilter = normalizeStatusFilter(s); sync(); });

    if (ui.closeBtn) ui.closeBtn.addEventListener('click', onCloseClick);
    win?.addEventListener?.(EVENT_NAME, onBondUpdated);

    const disposePanel = () => {
      if (disposed) return;
      disposed = true;
      activeInstances.delete(record);
      try { win?.removeEventListener?.(EVENT_NAME, onBondUpdated); } catch {}
      unbindFilters();
      ui.closeBtn?.removeEventListener?.('click', onCloseClick);
      while (ui.rootEl.firstChild) ui.rootEl.removeChild(ui.rootEl.firstChild);
      ui.rootEl.remove?.();
      releaseStyleInRoot(doc, doc);
      if (mountedShadowRoot) { releaseStyleInRoot(doc, mountedShadowRoot); mountedShadowRoot = null; }
    };

    const record = { doc, dispose: disposePanel };
    activeInstances.add(record);
    sync();
    return { el: ui.rootEl, sync, syncShadowStyle, getSelectedPet: () => selectedPet, setSelectedPet, getStatusFilter: () => statusFilter, setStatusFilter, dispose: disposePanel };
  }

  function openCodex(opts = {}) {
    const inlineTarget = opts.container || opts.inlineHost || null;
    const { doc, win } = resolveEnv(opts, inlineTarget);
    if (!doc) return { ok: false, close() {}, dispose() {}, panel: null };

    const { mk, ap } = makeDomHelpers(doc);
    const tr = makeTranslator(win, opts.getLang, opts.uiText);
    const titleText = opts.title || tr('mascotCodexTitle', 'Mascot Bond & Codex');
    const closeText = tr('mascotCodexClose', 'Close');
    const baseOpts = { doc, win, styleRoot: opts.styleRoot, getLang: opts.getLang, uiText: opts.uiText, selectedPet: opts.selectedPet, statusFilter: opts.statusFilter };

    if (typeof opts.openModal === 'function') {
      const contentEl = mk('div', 'modal-body', null, { 'data-ag-mascot-codex-modal': '1' });
      const panel = mountCodexPanel({ ...baseOpts, container: contentEl, showClose: false });
      let modalHandle = null, closed = false, shellCard = null, quickCloseBtn = null;
      const onQuickClose = (ev) => { ev?.stopPropagation?.(); cleanup(true); };
      const cleanup = (triggerModalClose) => {
        if (closed) return;
        closed = true;
        activeInstances.delete(record);
        if (quickCloseBtn) { quickCloseBtn.removeEventListener?.('click', onQuickClose); quickCloseBtn.remove?.(); quickCloseBtn = null; }
        if (shellCard) { ra(shellCard, 'data-ag-codex-shell'); shellCard = null; }
        if (triggerModalClose && typeof modalHandle?.close === 'function') { const mh = modalHandle; modalHandle = null; try { mh.close(); } catch {} }
        panel?.dispose?.();
        contentEl.remove?.();
        try { opts.onClose?.(); } catch {}
      };
      const record = { doc, dispose: () => cleanup(true) };
      activeInstances.add(record);
      modalHandle = opts.openModal({
        title: titleText,
        content: contentEl,
        actions: [{ label: closeText, variant: 'primary', onClick: (c) => (typeof c === 'function' ? c(true) : cleanup(true)) }],
        onClose: () => cleanup(false),
        onCancel: () => cleanup(false),
      });
      const attachShell = () => {
        if (closed) return;
        panel?.syncShadowStyle?.();
        if (!shellCard && (shellCard = findAncestorByClass(contentEl, 'dock-modal-card', doc))) {
          sa(shellCard, 'data-ag-codex-shell', '1');
          if (!shellCard.querySelector?.('[data-ag-codex-quick-close="1"]')) {
            quickCloseBtn = mk('button', 'quick-close', '×', { type: 'button', 'data-ag-codex-quick-close': '1', 'aria-label': closeText });
            quickCloseBtn.addEventListener?.('click', onQuickClose);
            shellCard.appendChild?.(quickCloseBtn);
          }
        }
      };
      attachShell();
      Promise.resolve().then(attachShell);
      return { ok: true, mode: 'modal-callback', close: () => cleanup(true), dispose: () => cleanup(true), panel, modalHandle };
    }

    if (inlineTarget) {
      if (inlineTarget.hidden) { inlineTarget.hidden = false; ra(inlineTarget, 'hidden'); }
      let closed = false, panel = null;
      const cleanup = () => { if (closed) return; closed = true; activeInstances.delete(record); panel?.dispose?.(); try { opts.onClose?.(); } catch {} };
      panel = mountCodexPanel({ ...baseOpts, container: inlineTarget, onClose: cleanup, showClose: opts.showClose });
      const record = { doc, dispose: cleanup };
      activeInstances.add(record);
      return { ok: true, mode: 'inline', close: cleanup, dispose: cleanup, panel };
    }

    const hostParent = doc.body || doc.documentElement;
    if (!hostParent) return { ok: false, close() {}, dispose() {}, panel: null };

    ensureStyleInRoot(doc, doc, win);
    const overlay = mk('div', 'backdrop', null, { 'data-ag-mascot-codex-modal': '1' });
    const dialog = mk('div', 'dialog', null, { role: 'dialog', 'aria-modal': 'true', 'aria-label': titleText });
    const closeBtn = mk('button', 'close-btn', '×', { type: 'button', 'data-ag-codex-modal-close': '1', 'aria-label': closeText });
    const bodyEl = mk('div', 'dialog-body');
    ap(dialog, ap(mk('div', 'dialog-hdr'), mk('h3', 'dialog-title', titleText), closeBtn), bodyEl);
    hostParent.appendChild(ap(overlay, dialog));

    const panel = mountCodexPanel({ ...baseOpts, container: bodyEl, showClose: false });
    let closed = false;
    const onBackdropClick = (ev) => { if (!ev || ev.target === overlay) closeDialog(); };
    const onCloseBtnClick = (ev) => { ev?.stopPropagation?.(); closeDialog(); };
    const onKeyDown = (ev) => { if (ev && (ev.key === 'Escape' || ev.code === 'Escape')) { ev.preventDefault?.(); closeDialog(); } };
    const keyTarget = typeof doc.addEventListener === 'function' ? doc : win;
    overlay.addEventListener?.('click', onBackdropClick);
    closeBtn.addEventListener?.('click', onCloseBtnClick);
    keyTarget?.addEventListener?.('keydown', onKeyDown);

    function closeDialog() {
      if (closed) return;
      closed = true;
      activeInstances.delete(record);
      overlay.removeEventListener?.('click', onBackdropClick);
      closeBtn.removeEventListener?.('click', onCloseBtnClick);
      keyTarget?.removeEventListener?.('keydown', onKeyDown);
      panel?.dispose?.();
      overlay.remove?.();
      releaseStyleInRoot(doc, doc);
      try { opts.onClose?.(); } catch {}
    }

    const record = { doc, dispose: closeDialog };
    activeInstances.add(record);
    return { ok: true, mode: 'dialog', el: overlay, dialog, close: closeDialog, dispose: closeDialog, panel };
  }

  function attachToStage({ doc, win, view, hdrRight, api, getLang, uiText }) {
    if (!doc || !view || !hdrRight) return null;
    ensureStyleInRoot(doc, doc, win);

    const { mk, ap } = makeDomHelpers(doc);
    const q = (sel) => (typeof view.querySelector === 'function' ? view.querySelector(sel) : null);
    const qa = (sel) => (typeof view.querySelectorAll === 'function' ? view.querySelectorAll(sel) : []);
    const stageEls = [q('[data-ag-stage-frame="1"]'), q('[data-ag-stage-dock="1"]'), q('[data-ag-stage-presets="1"]')];
    const hintEl = q('[data-ag-stage-hint="1"]'), savedVis = new Map();
    for (const el of stageEls) {
      if (!el) continue;
      savedVis.set(el, {
        hidden: Boolean(el.hidden),
        hasHiddenAttr: Boolean(el.hasAttribute?.('hidden')),
        hiddenAttr: el.getAttribute?.('hidden') ?? '',
        displayVal: el.style?.getPropertyValue?.('display') || el.style?.display || '',
        displayPrio: el.style?.getPropertyPriority?.('display') || '',
      });
    }

    const tr = makeTranslator(win, getLang, uiText);
    const toggleBtn = mk('button', 'toggle', null, { type: 'button', 'data-ag-stage-codex-toggle': '1', 'aria-pressed': 'false', 'data-active': '0' });
    hdrRight.insertBefore ? hdrRight.insertBefore(toggleBtn, hdrRight.firstChild || null) : ap(hdrRight, toggleBtn);

    const lvBadges = {};
    for (const meta of PET_META) {
      const btn = q(`button[data-ag-stage-slot="${meta.slot}"]`) || [...qa('button[data-ag-stage-slot]')].find((b) => b.getAttribute?.('data-ag-stage-slot') === meta.slot);
      if (!btn) continue;
      const badge = mk('span', 'ag-cs-bond-lv-pill', 'Lv.1', { 'data-ag-mascot-bond-lv': meta.kind, 'data-lv': '1' });
      ap(btn, badge);
      lvBadges[meta.kind] = badge;
    }

    const ui = buildCodexContent({ doc, win, tr, getLang, showHint: false, showClose: false });
    const codexView = ui.rootEl;
    codexView.className = 'ag-cs-codex-view';
    sa(codexView, 'hidden', ''); codexView.hidden = true;
    if (codexView.style) codexView.style.display = 'none';
    ap(view, codexView);

    let mode = 'stage', selectedPet = null, statusFilter = 'all', listening = false, pausedByCodex = false, disposed = false;

    const syncCodex = (snapOverride) => {
      if (disposed) return;
      const data = getCatalogAndData(win, snapOverride);
      const { catalog, resolveLv, pets, codex } = data;
      let globalDiscovered = 0;
      for (const e of catalog) { const rec = codex[e.id]; if (rec && ((Array.isArray(rec.p) && rec.p.length > 0) || (Number(rec.n) || 0) > 0)) globalDiscovered += 1; }
      sa(toggleBtn, 'data-mode', mode);
      sa(toggleBtn, 'data-active', mode === 'codex' ? '1' : '0');
      sa(toggleBtn, 'aria-pressed', mode === 'codex' ? 'true' : 'false');
      toggleBtn.textContent = mode === 'codex' ? `← ${tr('mascotCodexBack', 'Back to Stage')}` : `${tr('mascotCodexBtn', 'Bond Codex')} ${globalDiscovered}/${catalog.length}`;

      for (const meta of PET_META) {
        const badge = lvBadges[meta.kind];
        if (!badge) continue;
        const lv = resolveLv(pets[meta.kind]?.xp || 0).lv ?? 1;
        badge.textContent = `Lv.${lv}`; sa(badge, 'data-lv', lv);
      }
      sa(view, 'data-ag-stage-mode', mode);
      if (mode !== 'codex') return;
      if (hintEl) hintEl.textContent = tr('mascotCodexHint', 'Interact with mascots on the composer to earn bond XP.');
      ui.renderBody(selectedPet, statusFilter, data);
    };

    const setMode = (nextMode, fromClose = false) => {
      if (disposed) return;
      const target = nextMode === 'codex' ? 'codex' : 'stage';
      if (mode === target && !fromClose) return;
      mode = target;
      const isCodex = mode === 'codex';
      for (const el of stageEls) {
        if (!el) continue;
        const orig = savedVis.get(el);
        if (isCodex) { el.hidden = true; sa(el, 'hidden', ''); if (el.style) el.style.display = 'none'; }
        else if (orig) {
          el.hidden = orig.hidden;
          orig.hasHiddenAttr ? sa(el, 'hidden', orig.hiddenAttr) : ra(el, 'hidden');
          if (el.style) typeof el.style.setProperty === 'function' ? el.style.setProperty('display', orig.displayVal, orig.displayPrio) : (el.style.display = orig.displayVal);
        }
      }
      codexView.hidden = !isCodex;
      !isCodex ? sa(codexView, 'hidden', '') : ra(codexView, 'hidden');
      if (codexView.style) codexView.style.display = isCodex ? 'flex' : 'none';
      if (isCodex) { if (!fromClose && !pausedByCodex) { api?.setPaused?.(true); pausedByCodex = true; } }
      else if (pausedByCodex) { pausedByCodex = false; api?.setPaused?.(false); api?.sync?.(); }
      syncCodex();
    };

    const onBondUpdated = (ev) => syncCodex(ev?.detail?.snapshot);
    const onToggleClick = (ev) => { ev?.stopPropagation?.(); setMode(mode === 'codex' ? 'stage' : 'codex'); };
    const unbindFilters = bindFilterClicks(ui, () => { selectedPet = null; syncCodex(); }, (k) => { selectedPet = selectedPet === k ? null : k; syncCodex(); }, (s) => { statusFilter = normalizeStatusFilter(s); syncCodex(); });
    toggleBtn.addEventListener('click', onToggleClick);

    const onOpen = () => { if (!disposed) { if (!listening && win?.addEventListener) { win.addEventListener(EVENT_NAME, onBondUpdated); listening = true; } setMode('stage', true); } };
    const onClose = () => { if (listening && win?.removeEventListener) { win.removeEventListener(EVENT_NAME, onBondUpdated); listening = false; } selectedPet = null; statusFilter = 'all'; setMode('stage', true); };
    const disposeCtrl = () => {
      if (disposed) return;
      onClose();
      disposed = true;
      activeInstances.delete(record);
      toggleBtn.removeEventListener?.('click', onToggleClick);
      unbindFilters();
      toggleBtn.remove?.();
      codexView.remove?.();
      for (const b of Object.values(lvBadges)) b?.remove?.();
      releaseStyleInRoot(doc, doc);
    };

    const record = { doc, dispose: disposeCtrl };
    activeInstances.add(record);
    syncCodex();
    return { sync: syncCodex, onOpen, onClose, dispose: disposeCtrl, getMode: () => mode };
  }

  function mountDockSummaryCard(opts = {}) {
    const { doc, win } = resolveEnv(opts, opts.container);
    const themeMod = resolveThemeMod(win);
    if (!doc || typeof themeMod?.buildDockSummaryCard !== 'function') return null;
    const card = themeMod.buildDockSummaryCard({ doc, win, tr: opts.tr, onOpenCodex: opts.onOpenCodex, getData: (ov) => getCatalogAndData(win, ov) });
    if (!card) return null;
    const shadowTarget = resolveShadowOpt(doc, opts.styleRoot, opts.container);
    ensureStyleInRoot(doc, doc, win);
    if (shadowTarget) ensureStyleInRoot(doc, shadowTarget, win);
    let disposed = false;
    const disposeCard = () => {
      if (disposed) return;
      disposed = true; activeInstances.delete(rec); card.dispose();
      releaseStyleInRoot(doc, doc); if (shadowTarget) releaseStyleInRoot(doc, shadowTarget);
    };
    const rec = { doc, dispose: disposeCard }; activeInstances.add(rec);
    return { el: card.cardEl, syncBond: card.syncBond, syncRoster: card.syncRoster, dispose: disposeCard };
  }

  function dispose(doc) {
    const targetDoc = doc || (typeof document !== 'undefined' ? document : null);
    for (const inst of [...activeInstances]) if (!doc || inst.doc === targetDoc) try { inst.dispose(); } catch {}
    try { targetDoc?.querySelectorAll?.('[data-ag-mascot-codex-modal="1"]')?.forEach?.((n) => n.remove?.()); } catch {}
    if (targetDoc) releaseStyleInRoot(targetDoc, targetDoc, true);
  }

  return { STYLE_ID, STORAGE_KEY, EVENT_NAME, PET_META, attachToStage, mountCodexPanel, mountDockSummaryCard, openCodex, dispose };
});
