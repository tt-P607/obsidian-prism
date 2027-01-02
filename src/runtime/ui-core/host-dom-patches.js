// Host DOM patches: model panel attrs, prism overlay mirrors, bg-cmd wrap, bleed tables & host turbo.
let hadModelPanelOpen = false;
let hadQueuedPrism = true;
let hadOvMirrors = true;
let blRaf = 0;
let savedAlertCss = '';
let alCssRtl = false;
let offIo = null;
const bleedEls = new Set();
const pendBlVps = new Map();
const offObs = new Set();
const qsOpenMdl = (d) => {
  const ms = W.__agPrismModelSync;
  const r = d || D;
  if (ms?.findOpenPanel) return ms.findOpenPanel(r, MODEL_PANEL_SEL);
  const ok = (p) => p && !isAttrHid(p) && !ha(p, 'inert') && ga(p, 'data-state') !== 'closed';
  for (const p of qa(r, MODEL_PANEL_SEL)) if (ok(p)) return p;
  const one = qs(r, MODEL_PANEL_SEL);
  return ok(one) ? one : null;
};
const syncModelMenuRootAttrs = (panel) => {
  const h = de();
  if (panel) {
    if (h) setAttrIfChanged(h, 'data-ag-cs-model-menu', '1');
    const ov = cl(panel, S_OVL);
    if (ov) setAttrIfChanged(ov, 'data-ag-cs-model-overlay', '1');
  } else {
    ra(h, 'data-ag-cs-model-menu');
    raAll('data-ag-cs-model-overlay');
  }
};

// Queued/takeover prism rim boxes & popup overlay mirrors (with isScrollableBox exemption)
const clrPb = (e) => {
  ra(e, A_PB);
  rp(e, '--ag-px');
  rp(e, '--ag-py');
};
const Q_RIM_SEL = '[data-testid="queued-messages-card"], [data-testid="interaction-takeover-card"]';
const TOP_CARD_TIDS = new Set([T_IN, T_IP, T_CC, T_CP]);
const TOP_SB_RE =
  /(?:scroll\s*to\s*top|back\s*to\s*top|\u9876\u90e8|\u9802\u90e8|\u5148\u982d|\ub9e8\s*\uc704|arriba|haut|oben|yukari|len\s*dau|topo)/i;
const isScrollTopBtn = (e) => {
  if (!e) return false;
  const c = clsOf(e) || String(ga(e, 'class') || '');
  if (clHas(e, 'bottom-4') || /\bbottom-\d+\b/.test(c)) return false;
  if (clHas(e, 'top-4') || /\btop-\d+\b/.test(c)) return true;
  if (
    TOP_SB_RE.test(`${ga(e, 'aria-label') || ''} ${ga(e, 'title') || ''} ${tidOf(e)}`) ||
    (e.style?.top && !e.style?.bottom)
  )
    return true;
  const d = ga(qs(e, 'path'), 'd') || '';
  return Boolean(d && incS(d, 'L480-780') && !incS(d, 'L480-180'));
};
const syncQueuedPrismBoxes = () => {
  const allow = isPrismRimOn() && ga(de(), 'data-ag-prism-mode') !== 'chat';
  const AR = 'data-ag-cs-prism-reflect';
  if (!allow && !hadQueuedPrism) return;
  const qCards = qaD(
    `${Q_RIM_SEL},${_ts(T_SQ)},${_ts(T_SQC)},${_ts(T_IN)},${_ts(T_IP)},${_ts(T_CC)},${_ts(T_CP)},.agy-takeover-frame`
  );
  const sbBtns = qaD('.agy-scroll-bottom');
  if (!qCards?.length && !sbBtns?.length) {
    if (!allow) hadQueuedPrism = false;
    return;
  }
  let anyNew = 0;
  let anyOff = 0;
  const setBox = (el, on, onFn, offA) => {
    if (on) {
      if (ga(el, A_PB) !== '1' || ga(el, AR) !== 'bottom') anyNew = 1;
      onFn?.();
      sas(el, [
        [A_PB, '1'],
        [AR, 'bottom'],
      ]);
    } else if (ha(el, A_PB) || ha(el, AR) || (offA && ha(el, offA))) {
      clrPb(el);
      ra(el, AR);
      if (offA) ra(el, offA);
      anyOff = 1;
    }
  };
  for (const q of qCards) {
    q[K_PE] && cl(q[K_PE], S_TK_OV)
      ? ha(q, A_TC) && ra(q, A_TC)
      : setBox(q, allow && !cl(q, S_SUB), () => TOP_CARD_TIDS.has(tidOf(q)) && setAttrIfChanged(q, A_TC, '1'), A_TC);
  }
  for (const sb of sbBtns) setBox(sb, allow && !isScrollTopBtn(sb), () => ha(sb, A_PM) && ra(sb, A_PM));
  hadQueuedPrism = allow;
  if (anyNew) {
    if (prismRimCtl.mountNewBoxes) prismRimCtl.mountNewBoxes();
    else invRim();
  } else if (anyOff) invRim();
};
const isScrollOv = (el) =>
  prismRimMod?.isScrollableBox?.(el) ??
  (el.scrollTop > 0 || (el.clientHeight > 0 && el.scrollHeight > el.clientHeight + 2));
const syncPopupOverlayMirrors = () => {
  if (!isPrismRimOn()) {
    if (hadOvMirrors) {
      hadOvMirrors = false;
      let cln = 0;
      qaE(D, `${S_OVL}[${A_PM}="1"]`, (ov) => {
        clrPb(ov);
        ra(ov, A_PM);
        cln = 1;
      });
      if (cln) markRim();
    }
    return;
  }
  const tpGuard = getTpGuard();
  const isExt = tpGuard?.isForeignPluginNode;
  const markExt = tpGuard?.markPrismForeignStamp;
  const isOwnStamp = tpGuard?.isPrismForeignStamped;
  if (isExt)
    qaE(D, '[role="menu"],div[role="dialog"],.ces-ag-effort-row', (n) => {
      const hasStamp = ga(n, 'data-ag-ext-plugin') === '1';
      if (hasStamp && !isOwnStamp?.(n)) return;
      if (isExt(n)) {
        if (markExt) markExt(n);
        else if (!hasStamp) sa(n, 'data-ag-ext-plugin', '1');
      }
    });
  const ovs = qaD(S_OVL);
  if (!ovs?.length) return;
  let touched = 0;
  for (const ov of ovs) {
    if (isExt?.(ov)) {
      if (markExt) markExt(ov);
      else setAttrIfChanged(ov, 'data-ag-ext-plugin', '1');
      continue;
    }
    if (ha(ov, 'data-hover-card-popup') || tidOf(ov) === T_MS || (ga(ov, 'role') !== 'menu' && !clHas(ov, 'max-h-48')))
      continue;
    if (isScrollOv(ov)) {
      if (ha(ov, A_PB) || ha(ov, A_PM)) {
        clrPb(ov);
        ra(ov, A_PM);
        touched = 1;
      }
      continue;
    }
    if (ga(ov, A_PB) !== '1' || ga(ov, A_PM) !== '1') {
      sas(ov, [
        [A_PB, '1'],
        [A_PM, '1'],
      ]);
      touched = 1;
    }
    hadOvMirrors = true;
  }
  if (touched) markRim();
};

// Background task command wrap & markdown bleed tables
const syncBgCmdWrapParent = (p) => {
  if (isDis(p) || tagU(p) !== 'DIV') return;
  let hasBg = false;
  const ch = chOf(p);
  if (ch)
    for (let i = 0; i < ch.length; i++)
      if (tidOf(ch[i]) === T_BGC) {
        hasBg = true;
        break;
      }
  tA(p, 'data-ag-cs-bg-cmd-wrap', hasBg);
};
const stampBgCmdWrap = (scopeOrList) => {
  const arr = isA(scopeOrList);
  for (const el of arr ? scopeOrList : [scopeOrList || D]) {
    if (isDis(el)) continue;
    if (tidOf(el) === T_BGC) {
      syncBgCmdWrapParent(el[K_PE]);
      continue;
    }
    if (ha(el, 'data-ag-cs-bg-cmd-wrap')) syncBgCmdWrapParent(el);
    if (!arr) for (const w of qa(el, '[data-ag-cs-bg-cmd-wrap="1"]')) syncBgCmdWrapParent(w);
    for (const c of qa(el, S_BGC)) syncBgCmdWrapParent(c[K_PE]);
  }
};

const BLEED_TRIGS = new Set([T_TH, 'tool-group-collapsible', T_WF]);
const maxST = (v) => mx(0, (v.scrollHeight || 0) - (v.clientHeight || 0));
const flushBlMap = (src, bus) => {
  const ws = [];
  if (!destroyed) {
    for (const [vp, pt] of src) {
      if (pt !== null && !isDis(vp)) {
        const nm = maxST(vp);
        const cur = vp.scrollTop || 0;
        if (M.abs(cur - pt) <= 1 && cur < nm - 1) ws.push([vp, nm]);
      }
    }
  }
  if (src === pendBlVps) pendBlVps.clear();
  if (!ws.length) return;
  const ap = () => {
    if (!destroyed) for (const [vp, nt] of ws) vp.scrollTop = nt;
  };
  if (isFn(bus?.mutate)) bus.mutate('bleed-scroll-w', ap);
  else ap();
};
const stampNoTheadTables = (roots) => {
  let chg = false;
  const mark = (tb) => {
    if (isDis(tb)) return;
    let hasTh = false;
    for (let c = fe(tb); c; c = c.nextElementSibling)
      if (tagU(c) === 'THEAD') {
        hasTh = true;
        break;
      }
    if (ha(tb, A_NTH) !== !hasTh) {
      tA(tb, A_NTH, !hasTh);
      chg = true;
    }
  };
  if (!roots) {
    qaE(D, 'table.md-table-el', mark);
    return chg;
  }
  for (const r of roots) {
    if (isDis(r)) continue;
    if (tagU(r) === 'TABLE' && clHas(r, 'md-table-el')) mark(r);
    else qaE(r, 'table.md-table-el', mark);
  }
  return chg;
};
const syncBleedTables = (roots) => {
  const isInc = isA(roots);
  let pruneOld = false;
  if (isInc) {
    for (const e of bleedEls)
      if (isDis(e)) {
        bleedEls.delete(e);
        pruneOld = true;
      }
    if (!roots.length && !pruneOld) return;
  }
  let hosts;
  if (isInc && !pruneOld) {
    const hs = new Set();
    const addH = (h) => h && hs.add(h);
    for (const r of roots)
      if (!isDis(r)) {
        if (clHas(r, 'md-table-host')) addH(r);
        else addH(cl(r, '.md-table-host'));
        qaE(r, '.md-table-host', addH);
      }
    hosts = AF(hs);
  } else hosts = D.getElementsByClassName ? D.getElementsByClassName('md-table-host') : qaD('.md-table-host');
  if (!hosts.length && (!bleedEls.size || (isInc && !pruneOld))) return stampNoTheadTables(isInc ? roots : null);
  const isFull = !isInc || pruneOld;
  const targets = new Set();
  const bleedVps = new Map();
  for (const h of hosts) {
    if (isDis(h)) continue;
    const vp = cl(h, S_VP);
    for (let c = h[K_PE]; c && c !== D.body; c = c[K_PE]) {
      if (tagU(c) === 'DIV') {
        const p = c[K_PE];
        let pv = c.previousElementSibling;
        if (pv === undefined) {
          const ch = chOf(p);
          let idx = -1;
          if (ch)
            for (let i = 0; i < ch.length; i++)
              if (ch[i] === c) {
                idx = i;
                break;
              }
          pv = idx > 0 ? ch[idx - 1] : null;
        }
        if (
          (vp && clHas(c, 'flex') && clHas(c, 'items-start') && (p === vp || clHas(p, 'flex-col'))) ||
          BLEED_TRIGS.has(tidOf(pv)) ||
          (clHas(c, 'flex') && clHas(c, 'flex-row') && clHas(p, 'flex-col'))
        ) {
          targets.add(c);
          if (vp && !bleedEls.has(c) && !bleedVps.has(vp) && !pendBlVps.has(vp)) {
            const px = maxST(vp);
            const pt = vp.scrollTop || 0;
            bleedVps.set(vp, scCtl.isConvEntryPinActive?.(vp) || px - pt <= 1 ? pt : null);
          }
        }
      }
      if (c === vp) break;
    }
  }
  let chg = !!stampNoTheadTables(isInc ? roots : null);
  if (isFull)
    for (const e of bleedEls)
      if (!targets.has(e)) {
        ra(e, A_BL);
        bleedEls.delete(e);
        chg = true;
      }
  for (const e of targets) {
    if (ga(e, A_BL) !== '1') {
      sa(e, A_BL, '1');
      chg = true;
    }
    bleedEls.add(e);
  }
  if (!bleedVps.size) return;
  if (!chg) return flushBlMap(bleedVps, null);
  for (const [vp, pt] of bleedVps) if (pt !== null && !pendBlVps.has(vp)) pendBlVps.set(vp, pt);
  if (!pendBlVps.size) return;
  const bus = getDomBus();
  if (isFn(bus?.measure)) bus.measure('bleed-scroll', () => flushBlMap(pendBlVps, bus));
  else if (!blRaf) {
    blRaf = rAF(() => {
      blRaf = 0;
      flushBlMap(pendBlVps, null);
    });
    if (!blRaf) flushBlMap(pendBlVps, null);
  }
};

// Host alert.css deduplication & image decode/lazy optimization
const AH_ID = 'ag-prism-host-alert-css';
const RTL_D = ':dir(rtl)';
const HAS_T = ':h' + 'as(';
const NO_TH_RE = new RegExp('table\\.md-table-el:not\\(' + HAS_T.replace('(', '\\(') + '\\s*>\\s*thead\\s*\\)\\)', 'g');
const TR_STAR_RE = /tr:first-child\s*>\s*\*/g;
const isRtlEl = (e) => e?.dir === 'rtl' || ga(e, 'dir') === 'rtl';
const hasRtlDoc = () => isRtlEl(de()) || isRtlEl(D.body) || !!qsD('[dir="rtl"]');
const hasRH = (s) => incS(s, RTL_D) && incS(s, HAS_T);
const sanitizeAlertCss = (c, keepRtl) => {
  if (!c) return c;
  let out =
    !keepRtl && hasRH(c)
      ? c.replace(/\/\*[\s\S]*?\*\/|([^{};/@][^{};]*)\{([^{}]*)\}/g, (m, h, b) => {
          if (!h || !hasRH(h)) return m;
          const k = [];
          for (let i = 0, d = 0, start = 0; i <= h.length; i++) {
            const ch = h[i];
            if (ch === '(' || ch === '[') d++;
            else if (ch === ')' || ch === ']') d--;
            else if (!ch || (ch === ',' && !d)) {
              const t = h.slice(start, i).trim();
              if (t && !hasRH(t)) k.push(t);
              start = i + 1;
            }
          }
          return k.length ? k + '{' + b + '}' : '';
        })
      : c;
  if (incS(out, 'md-table-el') && incS(out, HAS_T)) out = out.replace(NO_TH_RE, 'table.md-table-el[' + A_NTH + '="1"]');
  if (incS(out, 'tr:first-child')) out = out.replace(TR_STAR_RE, 'tr:first-child>:is(th,td)');
  return out;
};
const syncAlertSingleton = (forceRtl) => {
  if (!savedAlertCss) return;
  const wantRtl = !!(forceRtl || hasRtlDoc());
  let g = byId(AH_ID);
  if (!g) {
    const h = D.head || de();
    g = h && mkEl('style');
    if (!g) return;
    g.id = AH_ID;
    sas(g, [
      ['data-ag-prism-turbo', '1'],
      ['data-ag-owned', '1'],
    ]);
    g[K_TC] = sanitizeAlertCss(savedAlertCss, wantRtl);
    alCssRtl = wantRtl;
    apCh(h, g);
    return;
  }
  if (wantRtl && !alCssRtl) {
    g[K_TC] = sanitizeAlertCss(savedAlertCss, true);
    alCssRtl = true;
  }
};
const setStyleDis = (s, on) => {
  s.disabled = on;
  safe(() => s.sheet && (s.sheet.disabled = on));
};
const setMed = (s, v) => {
  s.media = v ?? '';
  if (v != null) sa(s, 'media', v);
  else ra(s, 'media');
};
const syncHostTurbo = (roots) => {
  let sawRtl = false;
  const ds = (s) => {
    if (!s || s.id) return;
    const t = s[K_TC] || '';
    const ded = ga(s, TS_A) === '1';
    if (ded ? !t : !incS(t, 'remark-github-blockquote-alert/alert.css')) return;
    if (t && !savedAlertCss) savedAlertCss = t;
    syncAlertSingleton(sawRtl);
    if (!ded) {
      s._agM = ha(s, 'media') ? ga(s, 'media') : null;
      sa(s, TS_A, '1');
    }
    setMed(s, 'not all');
    setStyleDis(s, true);
    if (s[K_TC]) s[K_TC] = '';
  };
  const oi = (m) => {
    if (!m || ga(m, TI_A) === '1' || ha(m, 'data-prism-ignore') || cl(m, '[data-prism-ignore]')) return;
    const sm = (k, v) => {
      m[k] = v;
      sa(m, k, v);
    };
    const ld = ga(m, 'loading');
    sm('decoding', 'async');
    if (!ld || ld === 'auto') sm('loading', 'lazy');
    sa(m, TI_A, '1');
  };
  for (const el of isA(roots) ? roots : [roots || D]) {
    if (isDis(el)) continue;
    if (!sawRtl && savedAlertCss && !alCssRtl && (isRtlEl(el) || qs(el, '[dir="rtl"]'))) sawRtl = true;
    const tg = tagU(el);
    if (tg === 'STYLE') ds(el);
    else if (tg === 'IMG') oi(el);
    else {
      qaE(el, `style:not([id]):not([${TS_A}])`, ds);
      qaE(el, `img:not([${TI_A}])`, oi);
    }
  }
  if (savedAlertCss && !alCssRtl && (sawRtl || hasRtlDoc())) syncAlertSingleton(true);
};
const restoreHostTurbo = () => {
  const css = savedAlertCss || byId(AH_ID)?.[K_TC];
  byId(AH_ID)?.remove?.();
  for (const s of qaD(`style[${TS_A}]`)) {
    if (!s[K_TC] && css) s[K_TC] = css;
    setMed(s, s._agM);
    delete s._agM;
    setStyleDis(s, false);
    ra(s, TS_A);
  }
  raAll(TI_A, `img[${TI_A}]`);
  savedAlertCss = '';
  alCssRtl = false;
};

// Offscreen running spinner IO, aux-split observer, settings section & pulse bridge
const OFF_S = '[data-ag-cs-row-running="1"],[data-ag-sub-running="1"],' + _ts('status-loading-spinner');
const syncOffscreenRunningIo = () => {
  if (destroyed) return;
  const cur = new Set(qaD(OFF_S));
  if (!cur.size && !offObs.size) return;
  if (cur.size && !offIo && typeof IntersectionObserver === 'function') {
    offIo =
      safe(
        () =>
          new IntersectionObserver((es) => {
            if (!destroyed)
              runGuardedMut(() => {
                for (const en of es) {
                  const e = en?.target;
                  if (!isDis(e)) tA(e, OFF_A, !en.isIntersecting);
                }
              });
          })
      ) || null;
  }
  for (const e of [...offObs])
    if (!cur.has(e) || isDis(e)) {
      safe(() => offIo?.unobserve?.(e));
      offObs.delete(e);
      if (!isDis(e)) ra(e, OFF_A);
    }
  if (offIo)
    for (const e of cur)
      if (!offObs.has(e))
        safe(() => {
          offIo.observe(e);
          offObs.add(e);
        });
};

/* @ui-core:exports */
void [hadModelPanelOpen, hadQueuedPrism, hadOvMirrors, blRaf, savedAlertCss, alCssRtl, offIo, bleedEls];
void [pendBlVps, offObs, qsOpenMdl, syncModelMenuRootAttrs, clrPb, Q_RIM_SEL, TOP_CARD_TIDS, TOP_SB_RE];
void [isScrollTopBtn, syncQueuedPrismBoxes, isScrollOv, syncPopupOverlayMirrors, syncBgCmdWrapParent];
void [stampBgCmdWrap, BLEED_TRIGS, maxST, flushBlMap, stampNoTheadTables, syncBleedTables, AH_ID, RTL_D];
void [HAS_T, NO_TH_RE, TR_STAR_RE, isRtlEl, hasRtlDoc, hasRH, sanitizeAlertCss, syncAlertSingleton];
void [setStyleDis, setMed, syncHostTurbo, restoreHostTurbo, OFF_S, syncOffscreenRunningIo];
void [(_v) => (hadModelPanelOpen = _v), (_v) => (hadQueuedPrism = _v), (_v) => (hadOvMirrors = _v)];
void [(_v) => (blRaf = _v), (_v) => (savedAlertCss = _v), (_v) => (alCssRtl = _v), (_v) => (offIo = _v)];
