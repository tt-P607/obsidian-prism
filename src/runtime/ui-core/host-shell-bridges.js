// Host shell bridges: split resize guard, aux-split observer, settings dialog & pulse vial bridge.
let axE = null;
let axO = null;
let axF = null;
let axL = null;
let axTm = 0;
let resizeEndTm = 0;
let spDrag = false;
let axInit = false;
let axLastStyleAt = 0;
let pbInst = null;
let wasContextCardOpen = false;
let pulseBridgeModRef = null;
const calibratedPulseFooters = new WeakSet();
const pulseHealTimers = new Set();
const handledGroupClicks = new WeakSet();

const AX_H = /(?:^|[;\s])(?:width\s*:\s*0(?:\s|;|px|%|!|$)|display\s*:\s*none|position\s*:\s*absolute)/i;
const isDragSuspendedRoot = () => {
  const h = de();
  return ha(h, RESIZE_ATTR) || ha(h, MASCOT_DRAG_ATTR);
};
const finishResizing = (triggerSync = true) => {
  resizeEndTm = cT(resizeEndTm);
  spDrag = false;
  const h = de();
  if (ha(h, RESIZE_ATTR)) {
    runGuardedMut(() => {
      ra(h, RESIZE_ATTR);
      raAll(RZ_A);
    });
    if (triggerSync && !destroyed) {
      invCaretLay();
      markRim();
      qSync(hasTt ? 'ac' : 'a');
    }
  }
};
const scheduleResizingEnd = () => {
  resizeEndTm = cT(resizeEndTm);
  resizeEndTm = ST(() => finishResizing(true), 120);
};
const markResizingRoot = () => {
  const h = de();
  if (!h || ha(h, RESIZE_ATTR)) return;
  runGuardedMut(() => {
    sa(h, RESIZE_ATTR, '1');
    const s = (e) => sa(e, RZ_A, '1');
    s(fe(qsD(S_SBS)));
    qaE(D, '.agy-composer-footer', (f) => {
      s(f);
      s(fe(f));
      qaE(f, 'button,button>span', s);
    });
  });
};
const bumpResizingPulse = () => {
  if (destroyed) return;
  markResizingRoot();
  if (!spDrag) scheduleResizingEnd();
};
const isSplitResizeHandle = (el) => {
  if (!el) return false;
  const split = cl(el, `${S_AP},${S_SBS}`);
  const sep = split && chOf(split)?.[1];
  const rh = cl(
    el,
    '[role="separator"],[data-testid*="resize"],[data-testid*="sash"],[data-resize-handle],[class*="resiz"],[class*="sash"]'
  );
  return (
    !!(split && ((sep && (el === sep || hasIn(sep, el))) || (rh && hasIn(split, rh)))) ||
    !!cl(el, `${_ts('bottom-terminal-panel-resize-handle')},${_ts('tiling-splitter')}`)
  );
};
const maybeBumpAuxResize = () => {
  const t = pNow();
  const p = axLastStyleAt;
  axLastStyleAt = t;
  if (spDrag || (p > 0 && t - p <= 140)) bumpResizingPulse();
};
const axV = (e) => {
  const st = e?.style;
  return !!(
    e &&
    tagU(e) === 'DIV' &&
    !isAttrHid(e) &&
    ga(e, 'data-split-overlaid') !== 'true' &&
    st?.display !== 'none' &&
    st?.position !== 'absolute' &&
    st?.width !== '0' &&
    st?.width !== '0px' &&
    !AX_H.test(ga(e, 'style') || '')
  );
};
const axCh = (s) => {
  const cs = chOf(s);
  return [
    fe(s) !== undefined ? fe(s) : cs?.[0] || null,
    s.lastElementChild !== undefined ? s.lastElementChild : cs?.[cs.length - 1] || null,
  ];
};
const axU = (s, anim) => {
  if (!s || s[K_IC] === false) return false;
  const prev = ha(s, AX_A);
  const [f, l] = axCh(s);
  const tr = ga(s, 'data-split-transition');
  const next = !!(
    tr !== 'maximizing' &&
    tr !== 'restoring' &&
    tr !== 'closing' &&
    f &&
    l &&
    f !== l &&
    axV(f) &&
    axV(l)
  );
  tA(s, AX_A, next);
  if (next !== prev) {
    invCaretLay();
    if (axInit && anim && !spDrag) scCtl.triggerSplitTransition?.(s, next);
  }
  axInit = true;
  return next !== prev;
};
const rstAx = (cls) => {
  axTm = cT(axTm);
  safe(() => {
    axO?.disconnect?.();
    if (cls) ra(axE, AX_A);
  });
  axO = axF = axL = null;
  axInit = false;
  axLastStyleAt = 0;
};
const syncAuxSplit = () => {
  const s = qsD(S_AP);
  if (s !== axE) {
    rstAx(false);
    if (axE?.[K_IC] !== false) ra(axE, AX_A);
    axE = s;
    if (s && typeof MutationObserver === 'function') {
      const o = getObsO(spB('hidden|aria-hidden|style|class|data-split-overlaid'));
      const rb = (f0) => {
        if (destroyed || !axO || !axE) return;
        const [f, l] = axCh(axE);
        if (!f0 && f === axF && l === axL) return;
        axF = f;
        axL = l;
        axO.disconnect();
        safe(() => {
          axO.observe(axE, { childList: true, ...getObsO(['data-split-transition']) });
          if (f) axO.observe(f, o);
          if (l && l !== f) axO.observe(l, o);
        });
      };
      axO = new MutationObserver((rs) => {
        if (destroyed || !axE) return;
        const c = rs?.some?.((r) => r.type === 'childList');
        const a = rs?.some?.((r) => r.type === 'attributes');
        if (c && !a) {
          if (!axTm)
            axTm = ST(() => {
              axTm = 0;
              if (!destroyed && axE) {
                rb(0);
                runGuardedMut(() => axU(axE, true));
              }
            }, 64);
          return;
        }
        if (c) rb(0);
        let dc = false;
        runGuardedMut(() => {
          dc = axU(axE, true);
        });
        if (!dc && rs?.some?.((r) => r.type === 'attributes' && r.attributeName === 'style')) maybeBumpAuxResize();
      });
      rb(1);
    }
  }
  if (s) axU(s, false);
};

const getOverlayPortal = () => {
  if (!D.body) return null;
  let p = byId('ag-prism-overlay-portal');
  if (!p && (p = mkEl('div'))) {
    p.id = 'ag-prism-overlay-portal';
    sas(p, [['translate', 'no'], ['data-no-translate', 'true'], ...OWN_A, ['data-ag-no-i18n', '1']]);
    if (p.style) p.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:9990;contain:layout style';
    apCh(D.body, p);
  }
  return p || D.body;
};
const runSettingsGroupGlide = (group, prevBtn, nextBtn, prevRectOv, nextRectOv) => {
  if (
    !group ||
    !prevBtn ||
    !nextBtn ||
    prevBtn === nextBtn ||
    !isMotionStandardOrUltra() ||
    !isFn(motionEngine?.glideIndicator)
  )
    return;
  const pr = prevRectOv || rc(prevBtn);
  const nr = nextRectOv || rc(nextBtn);
  const pill = mkEl('div');
  pill.className = 'ag-cs-pill-glide';
  sas(pill, [['aria-hidden', 'true'], ...OWN_A]);
  if (nr?.width > 0 && nr.height > 0 && pill.style) {
    pill.style.cssText = `position:fixed;left:${rd(nr.left)}px;top:${rd(nr.top)}px;width:${rd(nr.width)}px;height:${rd(nr.height)}px;border-radius:6px;background:rgba(148,163,184,.14);box-shadow:inset 0 1px 0 rgba(255,255,255,.12);pointer-events:none;z-index:9999`;
  }
  apCh(getOverlayPortal(), pill);
  safe(() => motionEngine.glideIndicator(pill, pr || prevBtn, nr || nextBtn, { durationMs: 220 }));
  scCtl.scheduleTransient(() => pill.remove(), 240);
};
const SETTINGS_DLG_TITLES = new Set(
  spB(
    'Appearance|外观|外觀|外観|외관|모양|Apariencia|Apparence|Darstellung|Erscheinungsbild|Görünüm|Внешний вид|Settings|设置|設定|설정|Configuración|Paramètres|Einstellungen|Configurações|Настройки|Ayarlar'
  )
);
const isHostSettingsFullPage = (el) => /^(?:settings-(?:main-scroller|sidebar))$/.test(tidOf(el));
const isHostSettingsDialog = (dlg) =>
  !!(
    dlg &&
    (isHostSettingsFullPage(dlg) ||
      qs(dlg, '[data-prism-anchor="appearance"],#' + SETTINGS_SEC_ID + ',' + S_SMS + ',' + S_SSB) ||
      [...qa(dlg, 'h1,h2,h3')].some((h) => SETTINGS_DLG_TITLES.has(String(h[K_TC] || '').trim())))
  );
const hasSettingsDialogOpen = () =>
  !!(byId(SETTINGS_SEC_ID) || qsD(S_SMS) || qsD(S_SSB) || AF(qaD(S_DLG)).some(isHostSettingsDialog));
function ensureSettingsSection() {
  const spm = gMod('__agPrismSettingsPanel');
  if (!spm || !isFn(spm.mountOrSyncSettingsSection) || gMod('__agSettingsReady') === false)
    return reqCh('request-settings-panel', hasSettingsDialogOpen);
  spm.mountOrSyncSettingsSection({
    version: VERSION,
    lang: getLang(),
    getLang,
    settings: { ...cfg },
    document: D,
    runGuardedMut,
    runSettingsGroupGlide,
  });
}

const collectPulseHosts = () => {
  const out = [];
  const seen = new Set();
  const add = (n) => {
    if (n && !seen.has(n)) {
      seen.add(n);
      out.push(n);
    }
  };
  safe(() => {
    for (const b of getTel()?.getBars?.() || []) add(b);
  });
  for (const n of qaD(PULSE_HOST_SEL)) add(n);
  add(byId(ID_PB));
  add(byId(ID_EPB));
  return out;
};
const healBlockedExternalPulseBar = () => {
  if (destroyed || getTelemetryMode() === 'off') return;
  const list = [...qaD(`#${ID_EPB},[data-ag-pulse-bar="true"]`)];
  const p0 = byId(ID_EPB);
  if (p0 && !incS(list, p0)) list.unshift(p0);
  for (const bar of list) {
    if (!bar || ga(bar, 'data-ag-prism-fallback') === '1' || ga(bar, 'data-layout') !== 'blocked') continue;
    const ft = bar[K_PE];
    if (!ft || !clHas(ft, 'agy-composer-footer') || calibratedPulseFooters.has(ft) || (rc(ft)?.width || 0) < 420)
      continue;
    calibratedPulseFooters.add(ft);
    const fR = () => W.dispatchEvent?.(new Event('resize'));
    const pr = ga(ft, 'role');
    sa(ft, 'role', 'banner');
    fR();
    const t = ST(() => {
      pulseHealTimers.delete(t);
      if (!destroyed) {
        if (pr) sa(ft, 'role', pr);
        else ra(ft, 'role');
        fR();
      }
    }, 220);
    pulseHealTimers.add(t);
  }
};
const readOpenPulseCardState = () => {
  const vis = (c, host) =>
    !!(
      c &&
      (c[K_IC] !== false || host?.[K_IC] === true) &&
      !c.hidden &&
      ga(c, 'aria-hidden') !== 'true' &&
      c.style?.display !== 'none'
    );
  let o = vis(byId('context-card'), null);
  let h = null;
  for (const x of collectPulseHosts())
    if (vis(x?.shadowRoot?.getElementById?.('context-card'), x)) {
      o = true;
      h = x;
      break;
    }
  return { o, h };
};
const actPulse = (h) => {
  safe(() => getTel()?.setActiveBar?.(h));
  setPbHost(h);
};
const syncContextCardOpenNotify = () => {
  if (destroyed || getTelemetryMode() === 'off') {
    wasContextCardOpen = false;
    return;
  }
  const { o, h } = readOpenPulseCardState();
  const changed = o !== wasContextCardOpen;
  if (h) actPulse(h);
  if (o && !wasContextCardOpen) notifyMascot('vial-opened');
  wasContextCardOpen = o;
  if (changed && !destroyed) qSync('c');
};
const detachPulseBridge = () => {
  dstr(pbInst);
  pbInst = pulseBridgeModRef = null;
};
const ensurePulseBridge = (forceSync) => {
  if (destroyed || getTelemetryMode() === 'off') {
    detachPulseBridge();
    wasContextCardOpen = false;
    return;
  }
  healBlockedExternalPulseBar();
  syncContextCardOpenNotify();
  const mod = gMod('__agCsPulseVialBridge');
  if (!isFn(mod?.mountPulseVialBridge)) return detachPulseBridge();
  if (!pbInst || pulseBridgeModRef !== mod) {
    detachPulseBridge();
    pulseBridgeModRef = mod;
    pbInst = safe(() => mod.mountPulseVialBridge({ win: W, doc: D })) || null;
  } else if (forceSync && isFn(pbInst.sync)) safe(() => void pbInst.sync());
};

/* @ui-core:exports */
void [axE, axO, axF, axL, axTm, resizeEndTm, spDrag, axInit, axLastStyleAt, pbInst, wasContextCardOpen];
void [pulseBridgeModRef, calibratedPulseFooters, pulseHealTimers, handledGroupClicks, AX_H];
void [isDragSuspendedRoot, finishResizing, scheduleResizingEnd, markResizingRoot, bumpResizingPulse];
void [isSplitResizeHandle, maybeBumpAuxResize, axV, axCh, axU, rstAx, syncAuxSplit, getOverlayPortal];
void [runSettingsGroupGlide, SETTINGS_DLG_TITLES, isHostSettingsFullPage, isHostSettingsDialog];
void [hasSettingsDialogOpen, ensureSettingsSection, collectPulseHosts, healBlockedExternalPulseBar];
void [readOpenPulseCardState, actPulse, syncContextCardOpenNotify, detachPulseBridge, ensurePulseBridge];
void [(_v) => (axE = _v), (_v) => (axO = _v), (_v) => (axF = _v), (_v) => (axL = _v), (_v) => (axTm = _v)];
void [(_v) => (resizeEndTm = _v), (_v) => (spDrag = _v), (_v) => (axInit = _v)];
void [(_v) => (axLastStyleAt = _v), (_v) => (pbInst = _v), (_v) => (wasContextCardOpen = _v)];
void [(_v) => (pulseBridgeModRef = _v)];
