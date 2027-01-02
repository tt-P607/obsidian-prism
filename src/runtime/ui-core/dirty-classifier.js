// Table-driven dirty-subtree classifier, root attribute/childList mutation router, and route navigation watcher.
const OWN_PLUGIN_SELECTOR =
  pfx(
    '.ag-cs-',
    'home-panel-seat,ripple-host,conv-aura-host,crab,prism-rim-cv,snow-shed-cv,model-glyph,smooth-caret,pill-glide,stream-chunk,thought-chunk'
  ) +
  ',' +
  S_OEB +
  ',.ag-anim-icon,.ag-prism-omni-menu,.ag-prism-omni-pane,[data-ag-prism-omni-owned="1"],[data-ag-prism-sidebar-owned="1"],.ces-ag-section, .ces-set, #ag-codex-effort-slider-styles,#ag-pulse-status-bar,[data-ag-prism-pulse-bar],[data-ag-prism-fallback="1"],#context-card,#' +
  SETTINGS_SEC_ID +
  ',' +
  pfx('#ag-prism-', 'css,omni-css,sidebar-studio-css,periodic-picker-root,periodic-picker-css') +
  ',.ag-pp-hold-ring,.ag-pp-mini-keycap,#ag-claude-style-css' +
  (animatedIcons?.EXT_ZH_UI_SEL ? ',' + animatedIcons.EXT_ZH_UI_SEL : '');

const isOwnPluginNode = (t, selfOnly) => {
  const el = t ? (t.closest ? t : t[K_PE]) : null;
  return !!(
    el?.closest &&
    (cl(el, '[data-ag-owned],[data-prism-ignore]') ||
      getTpGuard()?.isForeignPluginNode?.(el) ||
      (selfOnly && el === t && el.matches ? el.matches(OWN_PLUGIN_SELECTOR) : cl(el, OWN_PLUGIN_SELECTOR)))
  );
};
const isOwnPluginMutation = (m) => isMutAll(m, isOwnPluginNode);
const FAST_PRUNE_LEAF_TAGS = new Set(spB('SPAN|P|CODE|STRONG|EM|B|I|LI|TD|TH|TR|BR|HR|H1|H2|H3|H4|H5|H6'));
const HOST_BTN_QUERY = 'button,[role="button"],a' + _ts('new-conversation-button');
const isHostButtonCandidate = (el) => {
  if (!isElementLike(el)) return false;
  const tag = tagU(el);
  return tag === 'BUTTON' || ga(el, 'role') === 'button' || (tag === 'A' && tidOf(el) === 'new-conversation-button');
};
const SB_SEL = `aside,${S_SBS}>div:first-child,${S_SBR},${S_PH},${HC_S}`;
const inSbRow = (e) => !!cl(e, `${S_SBR},${S_PH},${_ts('conversation-list-sidebar')}`);
const isOwnedE = (e) => {
  const f = fe(e);
  return !!(ha(e, HC_A) || ha(f, HC_A) || ha(fe(f), HC_A) || (ha(e, 'data-base-ui-portal') && qs(e, HC_S)));
};
const isHcEl = (el) => !!(el && el !== D.body && el !== de() && isOwnedE(el));
const isHoverCardNode = (n) => {
  const e = isElementLike(n) ? n : n?.[K_PE];
  return !!(e && (isHcEl(e) || cl(e, HC_S)));
};
const inSbP = (el) => !!cl(el, SB_SEL);
const isPulseHostNode = (n) =>
  !!(
    n &&
    (n.id === ID_PB ||
      n.id === ID_EPB ||
      ha(n, 'data-ag-prism-pulse-bar') ||
      ga(n, 'data-ag-prism-fallback') === '1' ||
      ga(n, 'data-ag-pulse-bar') === 'true')
  );

const TK_TIDS = new Set([T_TK, T_QM, T_SQ, T_SQC, T_RP, T_AQO, T_IN, T_IP, T_CC, T_CP, 'agent-loading']);
const COMP_TIDS = new Set([
  T_IB,
  'input-cancel-button',
  'stop-button',
  'cancel-button',
  'send-button',
  'input-send-button',
  'voice-live-pill',
  'voice-start-button',
  'model-selector-trigger',
  ...TK_TIDS,
]);
const OV_TIDS = new Set([
  'overview-panel',
  ...spB(pfx('overview-panel-host-', 'gutter,overlay,sibling'), ','),
  'subagent-node',
  'running-row',
  'background-task-row',
]);
const OV_SEL = [...OV_TIDS].map(_ts).join(',');
const COLL_TIDS = new Set([
  T_WF,
  T_TH,
  'tool-group-collapsible',
  T_CF,
  'sidecar-iframe',
  'sidecar-iframe-slot',
  'artifact-view',
]);
const COLL_SEL = [...COLL_TIDS].map(_ts).join(',') + ',pre';
const TK_SUB_SEL = `${TK_SEL},${S_AQO},${_ts(T_QM)},${_ts(T_SQC)},${_ts(T_IN)},${_ts(T_IP)},${_ts(T_CC)},${_ts(T_CP)},.agy-scroll-bottom`;
const IN_CONV_PROBE = `${TK_SUB_SEL},${S_RP},${S_BGC},${S_SP},${OV_SEL},.md-table-host,${COLL_SEL},${HOST_BTN_QUERY},${S_AP},[dir="rtl"]`;
const ATTR_OBSERVED_TIDS = new Set([
  T_CV,
  T_SBR,
  T_WF,
  T_TH,
  T_CF,
  T_RP,
  T_TK,
  T_SQ,
  T_SQC,
  T_QM,
  T_AQO,
  T_IN,
  T_IP,
  T_CC,
  T_CP,
  T_SP,
  'holiday-snow-overlay',
  'toggle-aux-sidebar',
  'toggle-maximize-pane',
  ...OV_TIDS,
]);
const BASE_ROOT_ATTR_FILTER = spB(
  'class|style|dir|lang|hidden|aria-expanded|data-state|data-ag-queued-act|data-selected|data-cascade-id|data-ag-prism|data-ag-prism-lang-owned|data-ag-theme-id|data-ag-cs-theme|data-ag-cs-corners|data-ag-prism-host-i18n|data-ag-prism-mode|data-ag-pp-open|data-ag-prism-wallpaper|data-ag-wp-live|data-ag-prism-wallpaper-hole|data-ag-wp-tint|data-has-browser-hole|data-has-drawer-browser-hole'
);
const FOREIGN_OBS_ATTRS = getTpGuard()?.FOREIGN_OBSERVE_ATTRS;
const ROOT_ATTR_FILTER = [
  ...new Set([
    ...BASE_ROOT_ATTR_FILTER,
    ...(isA(FOREIGN_OBS_ATTRS) && FOREIGN_OBS_ATTRS.length
      ? FOREIGN_OBS_ATTRS
      : ['id', 'data-testid', 'data-ag-ext-plugin']),
  ]),
];
const FOREIGN_ONLY_ATTR_SET = new Set(
  (isA(FOREIGN_OBS_ATTRS) ? FOREIGN_OBS_ATTRS : ['data-ag-ext-plugin']).filter(
    (a) => a !== 'class' && a !== 'id' && a !== 'data-testid'
  )
);
const isHoleA = (an) => an?.charCodeAt(0) === 100 && /^data-has-(?:drawer-)?browser-hole$/.test(an);
const isSkipNode = (n, pS) => isThoughtIsolatedNode(n) || isOwnPluginNode(n, pS) || isHoverCardNode(n);
const syncThAttr = () => {
  if ((ga(de(), 'data-ag-cs-theme') === 'dark') !== isDarkTheme()) {
    applyRootAttrs();
    return true;
  }
  return false;
};
const isTkOrQHit = (el) => {
  if (!isElementLike(el)) return false;
  const tid = tidOf(el);
  const cls = clsOf(el);
  return (
    tid === T_TK ||
    tid === T_SQ ||
    tid === T_SQC ||
    tid === T_QM ||
    tid === T_AQO ||
    tid === T_IN ||
    tid === T_IP ||
    tid === T_CC ||
    tid === T_CP ||
    incS(cls, 'agy-takeover-') ||
    incS(cls, 'agy-scroll-bottom') ||
    !!(hasCh(el) && qs(el, TK_SUB_SEL))
  );
};

// Decomposed subtree classification helpers
const markDirtyKeys = (df, ks) => {
  for (const k of ks) df[k] = true;
};
const markDialogFlags = (df, ia, tg, cls, q, isRoot) => {
  if (isRoot || (ia && (tg === 'H2' || incS(cls, 'space-y-2') || q('h2, div.space-y-2')))) df.g = true;
  if (ia && (isRoot || incS(cls, 'agy-overlay'))) df.o = true;
};
const isOverlayMatch = (el, tid, cls, q) =>
  OV_TIDS.has(tid) || incS(cls, 'agy-overlay') || q(OV_SEL) || !!cl(el, S_OVP);

const classifyOutsideConv = (el, df, ia, tid, role, cls, tg, q, pCtx, aComp, aSide, aDlg, aMdl) => {
  let tb = false;
  let ipd = false;
  let inSbR = false;
  const inc = (k) => incS(cls, k);
  if (
    inc('agy-home') ||
    tid === T_CV ||
    tid === 'home-greeting' ||
    q(ia ? `${S_HM},${S_CV},${S_HG}` : `${S_HM},${S_CV}`)
  ) {
    markDirtyKeys(df, 'rcl');
    df.tk = df.cf = tb = true;
  }
  const isRc =
    tid === T_SBR ||
    tid === 'breadcrumb-segment' ||
    tid === 'conversation-row-history' ||
    q(`${S_SBR},${_ts('breadcrumb-segment')},${_ts('conversation-row-history')}`);
  const inSR = !isRc && (pCtx ? pCtx.r : inSbRow(el));
  if (isRc || aSide || inSR) {
    if (inSR) {
      inSbR = true;
      if (
        /stop|cancel/.test(tid) ||
        tid === 'status-loading-spinner' ||
        /lucide-(?:square|circle-stop)/.test(cls) ||
        q(`${_ts('status-loading-spinner')},.lucide-square,.lucide-circle-stop`)
      )
        df.s = true;
    } else {
      df.s = true;
      if (ia) tb = true;
    }
  }
  if (
    COMP_TIDS.has(tid) ||
    inc('surface-composer-card') ||
    inc('agy-takeover-') ||
    aComp ||
    q(`${S_IB},${S_ICB},${TK_SUB_SEL},${S_CC}`)
  ) {
    markDirtyKeys(df, 'cr');
    if (ia) tb = true;
  }
  const isPulse = isPulseHostNode(el) || el.id === 'context-card' || q('#context-card');
  const isMdl = !isPulse && (tid === T_MS || aMdl || q(MODEL_PANEL_SEL));
  const isDR = role === 'dialog' || isHostSettingsFullPage(el) || q(`${S_DLG},${S_SMS},${S_SSB}`);
  if (isPulse) {
    markDirtyKeys(df, 'co');
    if (ia) tb = true;
  } else if (isMdl) isMdl ? (aMdl ? (df.mp = true) : (df.o = true)) : undefined;
  else if (isDR || aDlg) {
    ipd = true;
    markDialogFlags(df, ia, tg, cls, q, isDR);
  } else if (isOverlayMatch(el, tid, cls, q) || (q(S_OVL) && !q(HC_S))) df.o = true;
  return [tb, ipd, inSbR];
};

const classifyInsideConv = (el, df, ia, tid, role, cls, tg, q, aDlg) => {
  let ipd = false;
  if (TK_TIDS.has(tid) || incS(cls, 'agy-takeover-') || incS(cls, 'agy-scroll-bottom') || q(`${TK_SUB_SEL},${S_RP}`))
    df.c = true;
  if (role === 'dialog' || aDlg) {
    ipd = true;
    markDialogFlags(df, ia, tg, cls, q, role === 'dialog');
  } else if (isOverlayMatch(el, tid, cls, q)) df.o = true;
  return [false, ipd, false];
};

const classifySharedSubtreeEffects = (el, df, ia, tid, cls, tg, hc, ics, cHit, q, tb, ipd, inSbR) => {
  if (ia && q(S_BGC)) {
    df.m = true;
    dirtyBgCmds.add(el);
  }
  if (ia) {
    if (tg === 'STYLE' || tg === 'IMG' || (!alCssRtl && savedAlertCss && (ga(el, 'dir') === 'rtl' || q('[dir="rtl"]'))))
      dTbRts.add(el);
    else if (hc) {
      const hasMedia = ics
        ? isFn(el.getElementsByTagName) &&
          (el.getElementsByTagName('img').length || el.getElementsByTagName('style').length)
        : !!qs(el, `style:not([id]):not([${TS_A}]),img:not([${TI_A}])`);
      if (hasMedia) dTbRts.add(el);
    }
  }
  if (tid === T_SP || q(S_SP)) df.o = true;
  if (
    incS(cls, 'md-table-host') ||
    (tg === 'TABLE' && incS(cls, 'md-table-el')) ||
    q('.md-table-host,table.md-table-el')
  ) {
    df.l = true;
    if (ia) dirtyTableRoots.add(el);
    else dirtyTableRemoved = true;
  }
  const isTk = tid === T_TH;
  const isCf = tid === T_CF;
  if (isTk || isCf || tg === 'PRE' || COLL_TIDS.has(tid)) {
    df.l = true;
    if (isTk) df.tk = true;
    if (isCf) df.cf = true;
    if (ia) dColTgt.add(el);
  } else if (hc && cHit) {
    const ch = qs(el, COLL_SEL);
    if (ch) {
      df.l = true;
      if (ia) dColTgt.add(el);
      const ht = tidOf(ch);
      if (ht === T_TH || qs(el, S_TKT)) df.tk = true;
      if (ht === T_CF || qs(el, S_CFH)) df.cf = true;
    }
  }
  if (ia && (tg === 'SVG' || hc) && !isHostButtonCandidate(el) && !ha(el, 'data-ag-owned')) {
    const injBtn = cl(el, `[${A_IC}]`);
    if (injBtn && (tg === 'SVG' || qs(el, 'svg'))) {
      df.b = true;
      dirtyAddedRoots.add(injBtn);
    }
  }
  if (!ipd && !inSbR) {
    const hb = ia && (tb || isHostButtonCandidate(el) || q(HOST_BTN_QUERY));
    if (hb || tb) df.b = true;
    if (hb) dirtyAddedRoots.add(el);
  }
};

const shouldFastPruneSubtree = (el, tid, role, cls, tg, hc, pCtx) =>
  (!tid &&
    !role &&
    !el.id &&
    !ha(el, 'dir') &&
    !incS(cls, 'agy-') &&
    !incS(cls, 'surface-') &&
    FAST_PRUNE_LEAF_TAGS.has(tg) &&
    !hc) ||
  isHcEl(el) ||
  (!pCtx && !!cl(el, HC_S));

const resolveSubtreeAncestry = (el, pCtx) => ({
  aConv: pCtx ? pCtx.c : !!cl(el, S_CV),
  aComp: pCtx ? pCtx.p : !!cl(el, S_IB),
  aSide: pCtx ? pCtx.s : inSbP(el),
  aDlg: pCtx ? pCtx.d : !!cl(el, S_DLG),
  aMdl: pCtx ? pCtx.m : !!cl(el, MODEL_PANEL_SEL),
});

const classifyDirtySubtree = (el, ia, pCtx) => {
  if (!isElementLike(el)) return;
  const df = dirtyFlags;
  const tid = tidOf(el);
  const role = String(ga(el, 'role') || '');
  const cls = clsOf(el) || String(el.className?.baseVal || ga(el, 'class') || '');
  const tg = tagU(el);
  const hc = hasCh(el);
  if (shouldFastPruneSubtree(el, tid, role, cls, tg, hc, pCtx)) return;
  if (tid === T_BGC) {
    if (ia) {
      df.m = true;
      dirtyBgCmds.add(el);
    }
    return;
  }
  const { aConv, aComp, aSide, aDlg, aMdl } = resolveSubtreeAncestry(el, pCtx);
  const ics = tid !== T_CV && tid !== T_IB && !incS(cls, 'agy-home') && aConv && !aComp;
  const cHit = !ics || aDlg || (hc && !!qs(el, IN_CONV_PROBE));
  const q = (s) => hc && cHit && !!qs(el, s);
  if (tid === T_AP || q(S_AP)) df.a = true;
  const [tb, ipd, inSbR] = ics
    ? classifyInsideConv(el, df, ia, tid, role, cls, tg, q, aDlg)
    : classifyOutsideConv(el, df, ia, tid, role, cls, tg, q, pCtx, aComp, aSide, aDlg, aMdl);
  classifySharedSubtreeEffects(el, df, ia, tid, cls, tg, hc, ics, cHit, q, tb, ipd, inSbR);
};

// Attribute mutation dispatch & root mutation observer
const handleRootAttrMutation = (an, tgt, hit) => {
  if (an === 'lang' || an === 'data-ag-prism-lang-owned') {
    if (tgt === de()) {
      natT = -1e9;
      applyRootAttrs(true);
      syncDock();
      hit('g');
    }
    return;
  }
  if (an === 'data-ag-pp-open') {
    runGuardedMut(() => syncEffBlurCss(tgt));
    prismRimCtl.markDirty?.();
    hit('c');
    return;
  }
  if (/^data-ag-(?:prism-wallpaper|wp-(?:live|tint))/.test(an) || isHoleA(an)) {
    syncThAttr();
    onWpVars();
    hit('r');
    return;
  }
  if (an === 'data-ag-prism-mode' || an === 'data-ag-cs-corners') {
    invRim();
    dirtyFlags.c = true;
  }
  if (an === 'data-ag-theme-id') {
    invRim();
    hit('cr');
  }
  if (an === 'style') {
    if (syncThAttr()) hit('t');
    return;
  }
  if (an === 'class') syncThAttr();
  hit('t');
};

const handleAttrMutation = (an, tgt, hit, out) => {
  if (an === 'id' || an === 'data-testid' || FOREIGN_ONLY_ATTR_SET.has(an)) return;
  if (an === 'data-ag-prism-host-i18n') return void hit('g');
  if (an === 'dir') {
    if (!alCssRtl && savedAlertCss && isRtlEl(tgt)) {
      dTbRts.add(tgt);
      out[0] = true;
    }
    return;
  }
  if (tgt === D.body || tgt === de()) return handleRootAttrMutation(an, tgt, hit);
  if (isHoleA(an)) return void hit('r');
  if (tidOf(tgt?.[K_PE]) === T_AP) {
    let dc = false;
    runGuardedMut(() => {
      dc = axU(tgt[K_PE], true);
    });
    if (dc) hit('a');
    else if (an === 'style') maybeBumpAuxResize();
    return;
  }
  if (an === 'style') return;
  if (an === A_QA) {
    if (!isThoughtIsolatedNode(tgt) && !isHoverCardNode(tgt)) hit('c');
    return;
  }
  if (an === 'data-cascade-id') {
    if (!isOwnPluginNode(tgt)) {
      out[2] = true;
      hit('rc');
    }
    return;
  }

  const tid = tidOf(tgt);
  const isClrWrap =
    (an === 'class' || an === 'hidden') &&
    (ha(tgt, A_TK) || ha(tgt, A_Q) || ha(tgt, A_TT) || seenClrWraps.has(tgt) || clHas(tgt, 'agy-takeover-frame'));
  if ((!ATTR_OBSERVED_TIDS.has(tid) && !isClrWrap) || isSkipNode(tgt)) return;
  if (isClrWrap && !ATTR_OBSERVED_TIDS.has(tid)) hit('c');
  else if (tid === T_SBR) {
    if (an === 'data-selected') {
      if (ga(tgt, 'data-selected') === 'true') stSbRun(tgt);
      hit('s');
    }
  } else if (tid === T_WF || tid === T_TH || tid === T_CF) {
    hit('l');
    if (tid[0] === 't') dirtyFlags.tk = true;
    else if (tid[0] === 'c') dirtyFlags.cf = true;
    dColTgt.add(tgt);
  } else if ((TK_TIDS.has(tid) && tid !== 'agent-loading') || tid === 'holiday-snow-overlay') hit('c');
  else if (tid === T_SP || OV_TIDS.has(tid)) hit('o');
  else if (tid === 'toggle-aux-sidebar' || tid === 'toggle-maximize-pane') hit('a');
};

const onRootMutations = (mutations) =>
  safe(() => {
    if (destroyed || internalDomMutating || scCtl.isStreamMutating?.() || !mutations?.length) return;
    const tpGuard = getTpGuard();
    if (D.hidden) {
      for (const m of mutations) {
        tpGuard?.stampForeignMutation?.(m);
        if (
          m.type === 'attributes' &&
          (m.attributeName === 'id' || m.attributeName === 'data-testid' || FOREIGN_ONLY_ATTR_SET.has(m.attributeName))
        )
          continue;
        if (!isThoughtMutationRecord(m) && !isOwnPluginMutation(m) && !tpGuard?.isForeignMutation?.(m)) {
          pendHidS = true;
          break;
        }
      }
      return;
    }
    const out = [false, false, false, false];
    let ctxCache = null;
    let bS = 0;
    let seenAdd = null;
    let seenRem = null;
    const hit = (ks) => {
      for (const k of ks) dirtyFlags[k] = true;
      out[0] = true;
    };

    for (const m of mutations) {
      tpGuard?.stampForeignMutation?.(m);
      if (tpGuard?.isForeignMutation?.(m)) continue;
      const { type: mt, attributeName: an, target: tgt, addedNodes: aN, removedNodes: rN } = m;
      if (mt === 'attributes') {
        handleAttrMutation(an, tgt, hit, out);
        continue;
      }
      if (mt !== 'childList') continue;
      if (
        tagU(tgt) === 'STYLE' &&
        !tgt.id &&
        (ga(tgt, TS_A) !== '1' || tgt[K_TC]) &&
        !tpGuard?.isForeignPluginNode?.(tgt)
      ) {
        dTbRts.add(tgt);
        out[0] = true;
        continue;
      }
      let pCtx = null;
      if (isElementLike(tgt)) {
        pCtx = (ctxCache ||= new Map()).get(tgt);
        if (!pCtx) {
          const p = !isSkipNode(tgt) && !!cl(tgt, `${S_IB},.agy-composer-footer`);
          pCtx = isSkipNode(tgt)
            ? { k: true }
            : {
                k: false,
                c: !!cl(tgt, S_CV),
                p,
                e: p && !!cl(tgt, S_CE),
                s: inSbP(tgt),
                r: inSbRow(tgt),
                d: !!cl(tgt, S_DLG),
                m: !!cl(tgt, MODEL_PANEL_SEL),
              };
          ctxCache.set(tgt, pCtx);
        }
        if (pCtx.k) continue;
        if (tidOf(tgt) === T_AP) hit('a');
      }
      const inComp = !!pCtx?.p;
      const inEd = !!pCtx?.e;
      if (inEd && (aN?.length || rN?.length)) out[3] = true;
      const isSibHost =
        bS < 40 &&
        !!(
          isElementLike(tgt) &&
          !inComp &&
          !pCtx?.s &&
          !pCtx?.d &&
          tgt !== D.body &&
          tgt !== de() &&
          (!pCtx?.c || tidOf(tgt) === T_CV) &&
          qs(tgt, S_IB)
        );
      const scanList = (list, isAdd) => {
        if (!list?.length) return;
        const seen = mutations.length > 1 ? (isAdd ? (seenAdd ||= new Map()) : (seenRem ||= new Map())) : null;
        for (const node of list) {
          if (!isElementLike(node) || isSkipNode(node, !!pCtx)) continue;
          if (seen) {
            if (seen.has(node) && seen.get(node) === pCtx) continue;
            seen.set(node, pCtx);
          }
          const nt = tidOf(node);
          if (inEd && !nt && !isTkOrQHit(node) && !/^(?:BUTTON|STYLE|IMG)$/.test(tagU(node))) continue;
          if (isAdd && nt === T_SBR && ga(node, 'data-selected') === 'true') stSbRun(node);
          if (!inEd && bS++ >= 40) {
            hit('rclbosg');
            dirtyFlags.tk = dirtyFlags.cf = true;
            if (isAdd && isElementLike(tgt)) dTbRts.add(tgt);
            break;
          }
          classifyDirtySubtree(node, isAdd, pCtx);
          if (inComp && !inEd) {
            hit('cr');
            out[3] = true;
          }
          if (
            nt === T_CV ||
            nt === 'autoscroll-viewport' ||
            (!pCtx?.c && !pCtx?.p && !pCtx?.s && hasCh(node) && qs(node, `${S_CV},${S_VP}`))
          ) {
            if (isAdd) out[2] = true;
          } else if (isTkOrQHit(node) || isSibHost) {
            hit('co');
            out[1] = true;
          }
          out[0] = true;
        }
      };
      scanList(aN, true);
      if (rN?.length) {
        if (isElementLike(tgt) && ha(tgt, 'data-ag-cs-bg-cmd-wrap')) {
          hit('m');
          dirtyBgCmds.add(tgt);
        }
        scanList(rN, false);
      }
    }
    if (out[3]) {
      invCaretLay();
      if (isCaretOn() && !dirtyFlags.c && !caretTypingFrame) qCaret(false);
    }
    if (out[1] && !out[2]) syncTakeoverNow();
    if (out[0] && (O.values(dirtyFlags).some(Boolean) || dTbRts.size > 0)) scheduleSync();
  });

const hasRouteHit = (ls) => {
  if (!ls) return false;
  for (const n of ls) {
    if (!isElementLike(n) || isSkipNode(n)) continue;
    const t = tidOf(n);
    if (
      t === T_CV ||
      t === 'autoscroll-viewport' ||
      t === 'home-studio' ||
      clHas(n, 'agy-home') ||
      ha(n, 'data-tiling-pane') ||
      (hasCh(n) && qs(n, `${S_CV},${S_VP},${S_HM}`))
    )
      return true;
  }
  return false;
};
const onRouteNav = () =>
  safe(() => {
    if (destroyed || D.hidden) return;
    const pc = resolveActivePrimaryCard(AF(qaD(S_IBCC)));
    const cv = findConvForTarget(pc, pc) || qsD(S_CV);
    notifyActivePaneModules(pc, isLiveMainConv(cv) ? cv : null);
    qSync('rc');
  });
const onRouteMutations = (ms) =>
  safe(() => {
    if (destroyed || D.hidden || internalDomMutating || !ms?.length) return;
    for (const m of ms) {
      const t = m?.target;
      if (
        (m?.type === 'attributes' && m.attributeName === K_CID && !isOwnPluginNode(t)) ||
        (m?.type === 'childList' &&
          (!t || (!cl(t, S_CV) && !cl(t, S_IB))) &&
          (hasRouteHit(m.addedNodes) || hasRouteHit(m.removedNodes)))
      ) {
        pruneDeadConv();
        if (actPane && !isLmCard(actPane)) actPane = null;
        return onRouteNav();
      }
    }
  });

/* @ui-core:exports */
void [OWN_PLUGIN_SELECTOR, isOwnPluginNode, isOwnPluginMutation, FAST_PRUNE_LEAF_TAGS, HOST_BTN_QUERY];
void [isHostButtonCandidate, SB_SEL, inSbRow, isOwnedE, isHcEl, isHoverCardNode, inSbP, isPulseHostNode];
void [TK_TIDS, COMP_TIDS, OV_TIDS, OV_SEL, COLL_TIDS, COLL_SEL, TK_SUB_SEL, IN_CONV_PROBE];
void [ATTR_OBSERVED_TIDS, ROOT_ATTR_FILTER, isHoleA, isSkipNode, syncThAttr, isTkOrQHit, markDirtyKeys];
void [markDialogFlags, isOverlayMatch, classifyOutsideConv, classifyInsideConv];
void [classifySharedSubtreeEffects, classifyDirtySubtree, handleRootAttrMutation, handleAttrMutation];
void [onRootMutations, hasRouteHit, onRouteNav, onRouteMutations];
