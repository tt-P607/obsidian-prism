// Window & document input/lifecycle listeners, slash commands & caret choreography.
let lastGrpPress = null;
let rootObsHandle = null;
let quotaEmail;
let blurTm = 0;
let lbr = 0;
let wpVarsRaf = 0;
let caretTypingFrame = 0;
let caretTypingEd = null;
let caretTypingNode = null;
let caretFrameRaf = 0;
let lastSlashNotifyAt = 0;
let lastSlashNotifyCmd = '';
let caretListenersBound = false;
// Window & Document event handlers
const syncSnowState = () => safe(() => wp('SnowEnhancer')?.syncState?.());
const isEditableTarget = (el) =>
  !!el &&
  (/^(?:INPUT|TEXTAREA|SELECT)$/.test(tagU(el)) ||
    ga(el, 'contenteditable') === 'true' ||
    !!(el.isContentEditable || cl(el, `${S_CE},input,textarea,select,[role="textbox"]`)));
const SLASH_CMD_RE = /^\/(plan|goal|boost|teamwork|swarm|browser|compact|schedule|grill-me|learn)(?:\s|$)/i;
const MODIFIER_ONLY_KEYS = new Set(spB('Shift|Control|Alt|Meta|CapsLock|NumLock|ScrollLock'));
const isSbAct = (t) => !!cl(t, 'button,[role="button"],input');

const clearWinBlur = () =>
  safe(() => {
    blurTm = cT(blurTm);
    const h = de();
    if (ha(h, BLUR_ATTR)) {
      runGuardedMut(() => {
        ra(h, BLUR_ATTR);
        syncEffBlurCss(h);
      });
      syncRigPwr();
      syncSnowState();
      safe(() => {
        convAuraCtl.wake?.(false);
        convAuraCtl.sync?.(true);
        getTel()?.refresh?.();
      });
    }
  });
const wakeWinBlur = () =>
  safe(() => {
    const hasA = ha(de(), BLUR_ATTR);
    if (!hasA && !blurTm) return;
    const t = pNow();
    if (!hasA && blurTm && t - lbr < 400) return;
    lbr = t;
    clearWinBlur();
    if (!hasFoc()) onWinBlur();
  });
function onWinBlur() {
  safe(() => {
    if (spDrag) {
      spDrag = false;
      scheduleResizingEnd();
    }
    if (destroyed || blurTm) return;
    lbr = pNow();
    blurTm = ST(
      () =>
        safe(() => {
          blurTm = 0;
          const h = de();
          if (!destroyed && !hasFoc() && ga(h, BLUR_ATTR) !== '1') {
            runGuardedMut(() => {
              sa(h, BLUR_ATTR, '1');
              syncEffBlurCss(h);
            });
            syncRigPwr();
            syncSnowState();
          }
        }),
      1200
    );
  });
}
const onWinPointerMove = (ev) =>
  safe(() => {
    wakeWinBlur();
    if (!isDragSuspendedRoot()) prismRimCtl.onPointerMove?.(ev);
  });
const onWinPointerUp = () =>
  safe(() => {
    if (destroyed) return;
    scCtl.prepareConvPressDip?.(null);
    if (spDrag) {
      spDrag = false;
      scheduleResizingEnd();
    }
  });
const onWinResize = () =>
  safe(() => {
    if (destroyed) return;
    markRim();
    smoothCaretCtl.bumpMetricsEpoch?.();
    qCaret(false, false, true);
    if (hasTt || hasSnowOff) qSync('c');
  });
const onWinStorage = (ev) =>
  safe(() => {
    if (destroyed || (ev?.key !== K_PR && ev?.key !== K_FCFG)) return;
    if (ev.key === K_FCFG && getWriteEp() <= epS.a) {
      const f = readLsObj(K_FCFG, true);
      if (f) O.assign(baseCfg, expAlias(stripMeta(f)));
    }
    cfg = loadSettings(baseCfg, null, false, false, true);
    markAllDirty();
    applyRootAttrs();
    scheduleSync();
    syncDock();
  });
const onWpVars = () =>
  safe(() => {
    if (destroyed || wpVarsRaf) return;
    const run = () => {
      wpVarsRaf = 0;
      if (!destroyed) {
        syncTitleBarOv(false);
        prismRimCtl.refreshWpSpec?.();
      }
    };
    const b = getDomBus();
    wpVarsRaf = !D.hidden ? (isFn(b?.measure) ? (b.measure('ui:wp-vars', run), 1) : rAF(run)) : 0;
    if (!wpVarsRaf) run();
  });
const onDocVisibilityChange = () =>
  safe(() => {
    if (destroyed) return;
    const h = de();
    runGuardedMut(() => {
      tA(h, 'data-ag-cs-doc-hidden', !!D.hidden);
      if (D.hidden) setAttrIfChanged(h, 'data-ag-cs-blur-p', '1');
      else syncEffBlurCss(h);
    });
    syncSnowState();
    if (D.hidden) return cPoll();
    if (hasFoc()) clearWinBlur();
    checkThemeAndHomeHealth();
    if (lcStarted) restartPollTimer();
    if (pendHidS) {
      pendHidS = false;
      markAllDirty();
      scheduleSync();
    }
  });

const dispatchComposerSubmit = (scopeEl, btn) => {
  if (!cl(scopeEl, S_HM)) scCtl.triggerSendLaunch?.(scopeEl, btn);
  const box = cl(scopeEl, `${S_IB},${S_CC},${_ts(T_SQ)},[data-side-panel-focus-scope="true"]`);
  const ed = (box && qs(box, `${S_CE},textarea,input`)) || scopeEl;
  const rawTxt = String(typeof ed?.value === 'string' ? ed.value : (ed?.innerText ?? ed?.[K_TC] ?? '')).trim();
  if (rawTxt.length >= 2 && !motionReduced())
    safe(() => {
      const sn = wp('SnowEnhancer');
      sn?.markInteraction?.();
      sn?.triggerShed?.(scopeEl, { mode: 'burst' });
    });
  const m = SLASH_CMD_RE.exec(rawTxt);
  if (m) {
    const cmd = lcw(m[1]);
    const now = dNow();
    if (cmd !== lastSlashNotifyCmd || now - lastSlashNotifyAt >= 800) {
      lastSlashNotifyCmd = cmd;
      lastSlashNotifyAt = now;
      notifyMascot('slash-cmd', { cmd });
    }
    return;
  }
  notifyMascot('send', {});
};
const fireSend = (el, btn) => {
  if (cl(el, S_HM)) trigLift();
  convAuraCtl.triggerStart?.(findConvForTarget(el));
  dispatchComposerSubmit(el, btn);
};
const onWinKeyDown = (ev) =>
  safe(() => {
    if (destroyed || !ev) return;
    wakeWinBlur();
    const et = ev.target;
    const noMod = !ev.ctrlKey && !ev.metaKey && !ev.altKey;
    if (
      ev.key === 'Enter' &&
      !ev.shiftKey &&
      noMod &&
      !ev.isComposing &&
      ev.keyCode !== 229 &&
      cl(et, `${S_IB} ${S_CE}`)
    ) {
      const sm = qsD(_ts('slash-command-menu'));
      if (sm && (sm.getClientRects?.().length ?? 1) > 0) return;
      trackActivePaneFromTarget(et, false);
      return fireSend(et);
    }
    if (ev.key === '[' && noMod && !isEditableTarget(et) && !cl(et, `${S_DLG},.monaco-editor`)) {
      const html = de();
      const k = 'data-ag-cs-sidebar-collapsed';
      if (!html || cfg[K_SRST] === false || isExtTheme()) return;
      bumpResizingPulse();
      invCaretLay();
      if (ga(html, k) === '1') ra(html, k);
      else sa(html, k, '1');
    }
  });
const onWinClick = (ev) =>
  safe(() => {
    const t = ev?.target;
    if (destroyed || !t?.closest || isThoughtIsolatedNode(t)) return;
    if (getTelemetryMode() !== 'off') {
      const hitPulse = isPulseHostNode(t)
        ? t
        : cl(t, PULSE_HOST_SEL) || (isFn(ev.composedPath) && ev.composedPath().find(isPulseHostNode));
      if (hitPulse) actPulse(hitPulse);
      if (hitPulse || wasContextCardOpen) ST(() => !destroyed && syncContextCardOpenNotify(), 28);
    }
    if (cl(t, S_TKT)) ST(() => !destroyed && scanTh(), 25);
    const isEn = (b) => b && !b.disabled;
    const sendBtn = cl(t, `${_ts('input-send-button')},${_ts('send-button')}`);
    if (isEn(sendBtn)) {
      trackActivePaneFromTarget(sendBtn, false);
      if (ga(sendBtn, A_IC) === 'arrow-up-launch' && isMotionStandardOrUltra())
        safe(() => motionEngine?.triggerIcon?.(sendBtn, 'launch'));
      fireSend(sendBtn, sendBtn);
    }
    const qBtn = cl(t, _ts(T_QM) + ' button');
    if (
      isEn(qBtn) &&
      (/send/i.test(`${ga(qBtn, 'aria-label') || ''} ${qBtn[K_TC] || ''}`) ||
        qs(qBtn, '.lucide-arrow-right,.lucide-arrow-up,.lucide-send'))
    )
      scCtl.triggerSendLaunch?.(qBtn, qBtn);
    const sbRow = cl(t, S_SBR);
    if (sbRow && !isSbAct(t)) scCtl.prepareConvSwitchExit?.(sbRow);
    const copyBtn = cl(t, `[${A_IC}="copy-check"],pre button,button[aria-label*="Copy" i],button[aria-label*="复制"]`);
    if (isEn(copyBtn) && !isThoughtIsolatedNode(copyBtn)) {
      if (ga(copyBtn, A_IC) === 'copy-check' && !motionReduced() && isFn(motionEngine?.triggerIcon))
        safe(() => motionEngine.triggerIcon(copyBtn, 'check', { revertAfterMs: 1600 }));
      notifyMascot('code-copied');
    }
    const navTurn = cl(t, `${_ts('conversation-navigator-turn')},${_ts('conversation-navigator-group')}`);
    if (navTurn) scCtl.triggerHeroESonar?.(navTurn);
    const grpBtn = cl(t, `${S_DLG} [role="group"] button`);
    if (grpBtn && !ha(grpBtn, 'data-ag-cs-key') && !handledGroupClicks.has(ev)) {
      handledGroupClicks.add(ev);
      const grp = cl(grpBtn, '[role="group"]');
      const gp = lastGrpPress;
      if (gp?.group === grp && gp.prevBtn && gp.prevBtn !== grpBtn)
        runSettingsGroupGlide(grp, gp.prevBtn, grpBtn, gp.prevRect);
    }
    const dlgHit = cl(t, `${S_DLG} button,${S_DLG} [role="tab"],${S_SSB} button,${S_SMS} button`);
    if (
      !byId(SETTINGS_SEC_ID) &&
      dlgHit &&
      !cl(t, '#' + SETTINGS_SEC_ID) &&
      isHostSettingsDialog(cl(dlgHit, `${S_DLG},${S_SMS},${S_SSB}`))
    )
      qSync('g');
    if (cl(t, S_WF) && isCompOn()) scCtl.scheduleWorkedForClickSync?.();
    const bumpFlag = (k, ms) => {
      const q = () => !destroyed && qSync(k);
      q();
      ST(q, ms);
    };
    if (cl(t, _ts('toggle-overview-panel'))) bumpFlag('o', 80);
    if (cl(t, _ts('holiday-frost-dismiss-button'))) bumpFlag('c', 60);
  });
const onWinFocusIn = (ev) => safe(() => !destroyed && trackActivePaneFromTarget(ev?.target, true));
const onDocPointerDown = (ev) =>
  safe(() => {
    wakeWinBlur();
    const t = ev?.target;
    if (t?.closest) {
      trackActivePaneFromTarget(t, true);
      const sbRow = cl(t, S_SBR);
      if (sbRow) {
        if (!isExtTheme()) scCtl.lockSidebarRowRunningOnPointerDown?.(sbRow);
        if (!isSbAct(t)) scCtl.prepareConvPressDip?.(sbRow);
      }
      if (isSplitResizeHandle(t)) {
        spDrag = true;
        markResizingRoot();
        resizeEndTm = cT(resizeEndTm);
        resizeEndTm = ST(() => finishResizing(true), 10000);
      }
      if (isMotionStandardOrUltra()) {
        if (!cl(t, S_DLG)) {
          const triggerEl = cl(t, 'button, [role="button"], [data-testid]');
          const hasXY = isF(ev.clientX) && isF(ev.clientY);
          if (triggerEl || hasXY)
            scHs.lastTriggerOrigin = {
              el: triggerEl || null,
              x: hasXY ? ev.clientX : NaN,
              y: hasXY ? ev.clientY : NaN,
              at: pNow(),
            };
        } else if (!cl(t, '#' + SETTINGS_SEC_ID)) {
          const grp = cl(t, `${S_DLG} [role="group"]`);
          const g = chOf(grp);
          if (g) {
            let prevBtn = null;
            for (let i = 0; i < g.length; i++) {
              const x = g[i];
              if (
                ga(x, 'aria-pressed') === 'true' ||
                ha(x, 'data-pressed') ||
                ga(x, 'aria-checked') === 'true' ||
                ga(x, 'data-state') === 'on'
              ) {
                prevBtn = x;
                break;
              }
            }
            lastGrpPress = { group: grp, prevBtn, prevRect: rc(prevBtn) };
          }
        }
      }
    }
    notifyMascot('activity', {});
    if (cl(t, S_IB)) safe(() => wp('SnowEnhancer')?.markInteraction?.());
    if (isCaretOn() && cl(t, S_IB)) qCaret(false);
  });

const typingShedCtl = mkCtl(
  smoothCaretMod?.createTypingShedBridge,
  {
    getSnowEnhancer: () => wp('SnowEnhancer'),
    getOnUserType: () => msRig?.onUserType,
    ceSel: S_CE,
    shellSel: `${S_IBX},${S_CC}`,
  },
  null
);
const onDocCaretEvent = (ev) =>
  safe(() => {
    const type = ev?.type || '';
    const ae = D.activeElement;
    const tg = ev?.target;
    if (type === 'focusin') trackActivePaneFromTarget(tg, true);
    if ((type === 'keydown' || type === 'keyup') && ev?.key && MODIFIER_ONLY_KEYS.has(ev.key)) return;
    if (type === 'mouseup' && !cl(tg, S_IB) && !cl(ae, S_IB)) return;
    if (incS('scroll|selectionchange|keydown|keyup', type)) {
      if (!cl(ae, S_IB)) return;
      if (
        type === 'scroll' &&
        tg &&
        tg !== ae &&
        !hasIn(ae, tg) &&
        (tg === D || tg === de() || tg === D.body || tidOf(tg) === 'autoscroll-viewport' || !hasIn(tg, ae))
      )
        return;
    }
    const isInp = type === 'input' || type === 'compositionupdate';
    const isTyping = isInp || type === 'keyup' || type === 'compositionend';
    const isEnt = type === 'keyup' && ev?.key === 'Enter';
    const curEd = isInp || type === 'compositionend' ? cl(tg, S_CE) || tg || ae : ae;
    const curNode = D.getSelection?.()?.focusNode || null;
    if (isEnt) invCaretLay();
    if (
      !(
        !isEnt &&
        caretTypingFrame &&
        curEd &&
        curEd === caretTypingEd &&
        (isInp || type === 'keyup' || (type === 'selectionchange' && curNode === caretTypingNode))
      )
    ) {
      qCaret(isTyping, false, type === 'focusin', type === 'scroll');
      if (isInp) {
        caretTypingFrame = 1;
        caretTypingEd = curEd || null;
        caretTypingNode = curNode;
        if (!caretFrameRaf)
          caretFrameRaf = rAF(() => {
            caretFrameRaf = caretTypingFrame = 0;
            caretTypingEd = caretTypingNode = null;
          });
      }
    }
    if ((type === 'input' || type === 'compositionend') && cl(tg, S_IB)) typingShedCtl?.queue?.(ev, tg);
  });
const onDocTransitionEnd = (ev) =>
  safe(() => {
    const pn = ev?.propertyName || '';
    if (pn && /color|opacity|shadow|fill|stroke|filter|outline/i.test(pn)) return;
    if (ev?.target?.id === 'ag-prism-periodic-picker-root' && pn === 'height') markRim();
    if (isCaretOn() && cl(ev?.target, S_IB)) {
      invCaretLay();
      qCaret(false, false, false);
    }
  });
const CAP_PASSIVE = { capture: true, passive: true };
const P_PASS = { passive: true };
const onDocScrollPin = (ev) => {
  if (!destroyed) pinConvOuterScroll(ev?.target);
};
const CARET_LISTENERS = spB(
  'keyup:1|mouseup:0|input:1|selectionchange:1|focusin:0|focusout:0|scroll:0|compositionupdate:1|compositionend:1'
).map((s) => {
  const [e, c] = spB(s, ':');
  return [e, onDocCaretEvent, c === '1' ? true : CAP_PASSIVE];
});
const mkLs = (a, o) => a.map(([e, f, x = o]) => [e, f, x]);
const DOC_LISTENERS = mkLs(
  [
    ['pointerdown', onDocPointerDown],
    ['scroll', onDocScrollPin],
    ['transitionend', onDocTransitionEnd],
    ['visibilitychange', onDocVisibilityChange, true],
  ],
  CAP_PASSIVE
);
const WIN_LISTENERS = mkLs(
  [
    ['pointermove', onWinPointerMove, CAP_PASSIVE],
    ['pointerup', onWinPointerUp],
    ['pointercancel', onWinPointerUp],
    ['focusin', onWinFocusIn, CAP_PASSIVE],
    ['resize', onWinResize],
    ['keydown', onWinKeyDown, true],
    ['click', onWinClick, true],
    ['storage', onWinStorage, false],
    ['blur', onWinBlur, false],
    ['focus', clearWinBlur, false],
    ['popstate', onRouteNav],
    ['hashchange', onRouteNav],
    ['ag-prism-wp-vars-updated', onWpVars, false],
  ],
  P_PASS
);
const syncCaretListeners = (enabled) => {
  const want = !!(enabled && !destroyed && lcStarted);
  if (want === caretListenersBound) return;
  caretListenersBound = want;
  evOp(D, want, CARET_LISTENERS);
  if (!want && !destroyed) smoothCaretCtl.teardown?.();
};

const startLifecycle = () => {
  const root = de();
  if (destroyed || lcStarted || !root) return;
  lcStarted = true;
  flattenMainStyleSheet();
  const domBus = getDomBus();
  const obsOpts = getObsO(ROOT_ATTR_FILTER, 1);
  domBus?.attach?.(D, W);
  hostBr()?.attachDomBus?.(domBus);
  initHostThemeSync();
  if (isFn(domBus?.subscribe)) {
    const subO = (pri, o) => ({ doc: D, win: W, priority: pri, ignoreEditor: true, observeOptions: o });
    const rootSubOpts = getObsO(ROOT_ATTR_FILTER.filter((a) => a !== 'style'), 1);
    const unR = domBus.subscribe('ui-runtime-route', onRouteMutations, subO('normal', getObsO([K_CID], 1)));
    const unM = domBus.subscribe('ui-runtime-root', onRootMutations, subO('low', rootSubOpts));
    const unS = domBus.subscribe('ui-runtime-root-style', onRootMutations, {
      doc: D,
      win: W,
      priority: 'high',
      observeBody: true,
      observeOptions: { childList: false, subtree: false, attributes: true, attributeFilter: ['style', 'class'] },
    });
    rootObsHandle = mainObserver = {
      disconnect: () => {
        unR();
        unM();
        unS();
      },
      takeRecords: () => (isFn(domBus.discardMutations) ? domBus.discardMutations() : domBus.drainMutations?.()),
    };
  } else if (typeof MutationObserver === 'function') {
    const mo = new MutationObserver(onRootMutations);
    mo.observe(root, obsOpts);
    rootObsHandle = mainObserver = mo;
  }
  evOp(D, true, DOC_LISTENERS);
  syncCaretListeners(isCaretOn());
  if (isFn(W.addEventListener)) {
    evOp(W, true, WIN_LISTENERS);
    if (!isExtTheme()) motionBinding = bindMot();
  }
  syncMotionSpringTokens();
  restartPollTimer();
  if (!hasFoc()) onWinBlur();
  ensureHooks(true);
  syncStrictInputFocus(true);
  syncBatteryPowerGuard(true);
  markAllDirty();
  runSync(true);
  if (homeStudioCtl.wasHero() && isStudioHome()) refUsage();
  if (cfg[K_CS] === false)
    getTpGuard()?.scheduleCompatSeedProbe?.({
      doc: D,
      win: W,
      getCfg: () => cfg,
      isDestroyed: () => destroyed,
      onApply: saveSettingsBatchWithAck,
    });
};

/* @ui-core:exports */
void [lastGrpPress, rootObsHandle, quotaEmail, blurTm, lbr, wpVarsRaf, caretTypingFrame, caretTypingEd];
void [caretTypingNode, caretFrameRaf, lastSlashNotifyAt, lastSlashNotifyCmd, caretListenersBound];
void [syncSnowState, isEditableTarget, SLASH_CMD_RE, MODIFIER_ONLY_KEYS, isSbAct, clearWinBlur];
void [wakeWinBlur, onWinBlur, onWinPointerMove, onWinPointerUp, onWinResize, onWinStorage, onWpVars];
void [onDocVisibilityChange, dispatchComposerSubmit, fireSend, onWinKeyDown, onWinClick, onWinFocusIn];
void [onDocPointerDown, typingShedCtl, onDocCaretEvent, onDocTransitionEnd, CAP_PASSIVE, P_PASS];
void [onDocScrollPin, CARET_LISTENERS, mkLs, DOC_LISTENERS, WIN_LISTENERS, syncCaretListeners];
void [startLifecycle, (_v) => (lastGrpPress = _v), (_v) => (rootObsHandle = _v)];
void [(_v) => (quotaEmail = _v), (_v) => (blurTm = _v), (_v) => (lbr = _v), (_v) => (wpVarsRaf = _v)];
void [(_v) => (caretTypingFrame = _v), (_v) => (caretTypingEd = _v), (_v) => (caretTypingNode = _v)];
void [(_v) => (caretFrameRaf = _v), (_v) => (lastSlashNotifyAt = _v), (_v) => (lastSlashNotifyCmd = _v)];
void [(_v) => (caretListenersBound = _v)];
