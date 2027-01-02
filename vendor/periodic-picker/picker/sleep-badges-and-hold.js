/* ── True 0fps Blur / Hidden Sleep Synchronization ─────────────────── */

function isHostWinBlurAttrSet() {
  try {
    if (doc && doc.documentElement && typeof doc.documentElement.getAttribute === 'function') {
      return doc.documentElement.getAttribute('data-ag-cs-win-blur') === '1';
    }
  } catch (e) {}
  return false;
}

function isDocHiddenNow() {
  return Boolean(doc && (doc.hidden === true || doc.visibilityState === 'hidden'));
}

function clearStaleBlurIfActive() {
  if (windowBlurred && !isDocHiddenNow() && !isHostWinBlurAttrSet()) {
    windowBlurred = false;
  }
}

function computeHostPaused() {
  if (isDocHiddenNow()) return true;
  if (isHostWinBlurAttrSet()) return true;
  if (windowBlurred) return true;
  return false;
}

function applyRendererPausedState(paused) {
  var flag = Boolean(paused);
  if (flag) {
    stopOrbitFollowSync();
    cancelPendingPointerMoveRaf();
  }
  if (activeRenderer) {
    if (typeof activeRenderer.setPaused === 'function') {
      try { activeRenderer.setPaused(flag); } catch (e) {}
    }
    if (activeRenderer.oledPainter && typeof activeRenderer.oledPainter.setPaused === 'function') {
      try { activeRenderer.oledPainter.setPaused(flag); } catch (e2) {}
    }
  }
}

function syncHostPauseState() {
  var nextPaused = computeHostPaused();
  if (nextPaused === isHostPaused) return nextPaused;
  isHostPaused = nextPaused;
  if (overlayEl && !isDestroyed) {
    applyRendererPausedState(isHostPaused);
    if (!isHostPaused && !isDrawerClosing && !isConfirmClosing) {
      syncSceneAndDom(true);
    }
  }
  return isHostPaused;
}

/* ── Mini Keycap Badge Sync (.ag-pp-mini-keycap, Zero body MO) ──────── */

function inferOrchCompactBadgeFromHost(hostCtx, rawBtnLabel, btn) {
  var lv = btn && getLiveOrch(btn);
  if (lv && lv.shortLabel) return lv.shortLabel;
  var candidates = [];
  if (hostCtx && hostCtx.orchestratorPick && hostCtx.orchestratorPick.model) {
    candidates.push(hostCtx.orchestratorPick.model);
  }
  if (rawBtnLabel) {
    var pm = /\(([^)]+)\)/.exec(String(rawBtnLabel));
    if (pm && pm[1]) {
      candidates.push('Gemini ' + pm[1].trim());
      candidates.push(pm[1].trim());
    }
  }
  if (hostCtx && hostCtx.orchestratorDefaultPlanner) {
    candidates.push(hostCtx.orchestratorDefaultPlanner);
  }
  if (hostCtx && Array.isArray(hostCtx.orchestratorPlanners) && hostCtx.orchestratorPlanners.length > 0) {
    candidates.push(hostCtx.orchestratorPlanners[0]);
  }
  for (var i = 0; i < candidates.length; i += 1) {
    var cand = candidates[i];
    if (!cand) continue;
    var elP = catalog.parseElementModelLabel(cand);
    if (elP) return hostBridge.formatOrchElementCompactBadge(elP.slotZ, SLOT_BY_Z.get(elP.slotZ));
    var rawStr = typeof cand === 'string' ? cand : String(cand.label || cand.modelId || '');
    if (/\b(?:opus|sonnet|haiku|claude|flash|gpt|codex)\b/i.test(rawStr)) {
      return hostBridge.formatOrchAuxCompactBadge(rawStr, rawStr);
    }
  }
  if (activeCommittedElementZ !== null) {
    return hostBridge.formatOrchElementCompactBadge(activeCommittedElementZ, SLOT_BY_Z.get(activeCommittedElementZ));
  }
  if (hostCtx && Array.isArray(hostCtx.modelOptions) && hostCtx.modelOptions.length > 0) {
    var foundZs = new Set();
    var hasOpusOpt = false;
    for (var m = 0; m < hostCtx.modelOptions.length; m += 1) {
      var mo = hostCtx.modelOptions[m];
      var mp = catalog.parseElementModelLabel(mo);
      if (mp) foundZs.add(mp.slotZ);
      else if (mo && /\bopus\b/i.test(String(mo.label || '') + ' ' + String(mo.modelId || ''))) hasOpusOpt = true;
    }
    if (foundZs.has(6)) return '0·6C';
    if (foundZs.has(10)) return '0·10Ne';
    if (foundZs.has(18)) return '0·18Ar';
    if (hasOpusOpt) return '0·Op';
  }
  return '0·6C';
}

function classifyDirectHostAuxBadge(rawLabel, modelId, hostCtx, btn) {
  var txt = String(rawLabel || '').trim();
  var mid = String(modelId || '').trim();
  var hay = (txt + ' ' + mid).toLowerCase();
  if (!hay.trim()) return null;

  if (/orchestrator|编排|调度器/.test(hay)) {
    var lv = btn && getLiveOrch(btn);
    return {
      kind: 'aux',
      auxId: 'orchestrator',
      shortLabel: lv ? lv.shortLabel : inferOrchCompactBadgeFromHost(hostCtx, txt, btn),
      miniKey: lv ? lv.miniKey : 'orchestrator',
      liveModel: lv ? lv.liveModel : '',
    };
  }
  if (/\bopus\b/.test(hay)) return { kind: 'aux', auxId: 'claude-opus', shortLabel: 'OP', miniKey: 'claude' };
  if (/\bsonnet\b/.test(hay)) return { kind: 'aux', auxId: 'claude-sonnet', shortLabel: 'SN', miniKey: 'claude' };
  if (/\bhaiku\b/.test(hay)) return { kind: 'aux', auxId: 'claude-haiku', shortLabel: 'HK', miniKey: 'claude' };
  if (/\b(?:claude|anthropic)\b/.test(hay)) return { kind: 'aux', auxId: 'claude-sonnet', shortLabel: 'CL', miniKey: 'claude' };
  if (/\bflash\b/.test(hay)) return { kind: 'aux', auxId: 'flash', shortLabel: 'FL', miniKey: 'flash' };
  if (/\bcodex\b/.test(hay)) return { kind: 'aux', auxId: 'codex', shortLabel: 'CX', miniKey: 'gpt' };
  if (/\b(?:gpt|openai)\b|\bo[134](?:-[a-z0-9]+)?\b/.test(hay)) return { kind: 'aux', auxId: 'gpt-oss', shortLabel: 'GP', miniKey: 'gpt' };
  return null;
}

function resolveButtonBadgeDescriptor(btn) {
  if (!btn) return null;
  var hostCtx = hostBridge.readHostModelContext(btn, root, doc);
  var ctxSel = hostCtx && hostCtx.selectedModel ? hostCtx.selectedModel : null;
  var cleanNow = hostBridge.readCleanButtonLabel(btn, false);
  var ctxLabel = ctxSel && typeof ctxSel.label === 'string' ? ctxSel.label.trim() : '';

  if (activeCommittedAuxBadge) {
    var matchesBtn = cleanNow && cleanNow === activeCommittedAuxBadge.label;
    var matchesCtx = (!cleanNow || cleanNow === ctxLabel) && ctxLabel && ctxLabel === activeCommittedAuxBadge.label;
    if (matchesBtn || matchesCtx) {
      var lv = activeCommittedAuxBadge.id === 'orchestrator' ? getLiveOrch(btn) : null;
      return {
        kind: 'aux',
        auxId: activeCommittedAuxBadge.id,
        shortLabel: lv ? lv.shortLabel : activeCommittedAuxBadge.shortLabel,
        miniKey: lv ? lv.miniKey : activeCommittedAuxBadge.miniKey || 'fallback',
        liveModel: lv ? lv.liveModel : '',
      };
    }
    if (!overlayEl && (cleanNow || ctxLabel)) activeCommittedAuxBadge = null;
  }

  if (activeCommittedElementZ !== null && ctxSel) {
    var committedParsed = catalog.parseElementModelLabel(ctxSel);
    if (
      committedParsed &&
      committedParsed.slotZ === activeCommittedElementZ &&
      (!cleanNow || !EXCLUDED_FAMILY_RE.test(cleanNow))
    ) {
      var directCheck = cleanNow ? catalog.parseElementModelLabel(cleanNow) : committedParsed;
      if (!directCheck || directCheck.slotZ === activeCommittedElementZ) {
        return { kind: 'element', slotZ: committedParsed.slotZ, symbol: committedParsed.symbol };
      }
    }
  }

  if (cleanNow) {
    if (!EXCLUDED_FAMILY_RE.test(cleanNow)) {
      var direct = catalog.parseElementModelLabel(cleanNow);
      if (direct) return { kind: 'element', slotZ: direct.slotZ, symbol: direct.symbol };
      if (ctxSel && typeof ctxSel.modelId === 'string') {
        var assisted = catalog.parseElementModelLabel({ label: cleanNow, modelId: ctxSel.modelId });
        if (assisted) return { kind: 'element', slotZ: assisted.slotZ, symbol: assisted.symbol };
      }
    }
    var auxDirect = classifyDirectHostAuxBadge(
      cleanNow,
      ctxSel && typeof ctxSel.modelId === 'string' && (!ctxLabel || ctxLabel === cleanNow) ? ctxSel.modelId : '',
      hostCtx,
      btn
    );
    if (auxDirect) return auxDirect;
    return null;
  }
  if (ctxSel) {
    var fallbackParsed = catalog.parseElementModelLabel(ctxSel);
    if (fallbackParsed) return { kind: 'element', slotZ: fallbackParsed.slotZ, symbol: fallbackParsed.symbol };
    return classifyDirectHostAuxBadge(ctxSel.label, ctxSel.modelId, hostCtx, btn);
  }
  return null;
}

function removeAllMiniKeycaps() {
  if (!doc || typeof doc.querySelectorAll !== 'function') return;
  try {
    var badges = doc.querySelectorAll('.ag-pp-mini-keycap');
    for (var i = 0; i < badges.length; i += 1) safeRemove(badges[i]);
  } catch (e) {}
}

function placeMiniBadgeInButton(btn, badge) {
  if (!btn || !badge) return;
  var glyph = isFn(btn.querySelector) ? btn.querySelector('[data-testid="model-selector-icon"]') : null;
  if (glyph && glyph.parentNode === btn && isFn(btn.insertBefore)) {
    if (badge.parentNode !== btn || glyph.nextSibling !== badge) {
      if (glyph.nextSibling) btn.insertBefore(badge, glyph.nextSibling);
      else if (isFn(btn.appendChild)) btn.appendChild(badge);
    }
    return;
  }
  if (isFn(btn.insertBefore) && btn.firstChild) {
    if (btn.firstChild !== badge) btn.insertBefore(badge, btn.firstChild);
    return;
  }
  if (badge.parentNode !== btn && isFn(btn.appendChild)) btn.appendChild(badge);
}

function syncMiniKeycapOnSingleButton(btn, profile) {
  if (!btn || !doc) return;
  var existing = typeof btn.querySelector === 'function' ? btn.querySelector('.ag-pp-mini-keycap') : null;
  var desc = resolveButtonBadgeDescriptor(btn);
  if (!desc) {
    if (existing) {
      isMutatingBadge = true;
      try { safeRemove(existing); } finally { isMutatingBadge = false; }
    }
    return;
  }
  var isAuxDesc = desc.kind === 'aux';
  var zText = isAuxDesc ? '' : String(desc.slotZ);
  var symText = isAuxDesc ? desc.shortLabel : desc.symbol;
  var colors = isAuxDesc
    ? bentoUi.miniKeycapColorsForAux(desc.miniKey, profile)
    : bentoUi.miniKeycapColorsForZ(desc.slotZ, profile);
  var sig =
    (isAuxDesc ? 'aux:' + desc.auxId + ':' + symText + ':' + (desc.miniKey || '') + ':' + (desc.liveModel || '') : desc.slotZ + ':' + desc.symbol) +
    ':' + profile.id + ':' + (profile.accent || 'follow') + ':' + (profile.isMono ? '1' : '0');

  isMutatingBadge = true;
  try {
    var badge = existing;
    if (!badge) {
      badge = mkEl(doc, 'span', 'ag-pp-mini-keycap');
      markPeriodicOwnedRoot(badge);
      badge.setAttribute('data-ag-no-i18n', '1');
      badge.setAttribute('data-ag-owned', '1');
      badge.setAttribute('aria-hidden', 'true');
      badge.appendChild(mkEl(doc, 'span', 'ag-pp-mk-z', zText));
      badge.appendChild(mkEl(doc, 'span', 'ag-pp-mk-sym', symText));
      placeMiniBadgeInButton(btn, badge);
    } else {
      placeMiniBadgeInButton(btn, badge);
      if (badge.getAttribute('data-sig') !== sig) {
        var zNode = badge.querySelector ? badge.querySelector('.ag-pp-mk-z') : badge.firstChild;
        var sNode = badge.querySelector ? badge.querySelector('.ag-pp-mk-sym') : badge.children && badge.children[1];
        if (zNode) zNode.textContent = zText;
        if (sNode) sNode.textContent = symText;
      }
    }
    if (badge.getAttribute('data-sig') !== sig) {
      badge.setAttribute('data-sig', sig);
      if (isAuxDesc) {
        badge.removeAttribute('data-z');
        badge.setAttribute('data-aux-id', desc.auxId);
        badge.setAttribute('data-symbol', symText);
        desc.liveModel ? badge.setAttribute('data-live-model', desc.liveModel) : badge.removeAttribute('data-live-model');
      } else {
        badge.removeAttribute('data-aux-id');
        badge.removeAttribute('data-live-model');
        badge.setAttribute('data-z', String(desc.slotZ));
        badge.setAttribute('data-symbol', desc.symbol);
      }
      setStyleVar(badge, '--mk-bg', colors.bg);
      setStyleVar(badge, '--mk-fg', colors.fg);
      setStyleVar(badge, '--mk-border', colors.border);
      setStyleVar(badge, '--mk-skirt', null);
      setStyleVar(badge, '--mk-gloss', null);
      setStyleVar(badge, '--mk-gleam', null);
    }
  } finally {
    isMutatingBadge = false;
  }
}

function syncMiniKeycapBadges() {
  if (isDestroyed || currentMode === 'off' || !doc) return;
  bentoUi.ensureStyles(doc);
  var profile = bentoUi.resolvePrismThemeProfile(doc, root);
  var buttons = hostBridge.collectVisibleModelTriggerButtons(doc);
  if (
    activeAnchorBtn &&
    isNodeConnectedToDoc(doc, activeAnchorBtn) &&
    buttons.indexOf(activeAnchorBtn) === -1 &&
    !hostBridge.isInsideExcludedZone(activeAnchorBtn)
  ) {
    buttons.push(activeAnchorBtn);
  }
  for (var i = 0; i < buttons.length; i += 1) {
    syncMiniKeycapOnSingleButton(buttons[i], profile);
  }
  if (!liveModelMgr && orchLiveBadge) {
    liveModelMgr = orchLiveBadge.createLiveModelObserverManager({ doc: doc, root: root, hostBridge: hostBridge, isNodeConnectedToDoc: isNodeConnectedToDoc, setTimer: setTimer, clearTimer: clearTimer, isActive: function () { return !isDestroyed && currentMode === 'on'; }, scheduleBadgeSync: scheduleBadgeSync });
  }
  liveModelMgr && liveModelMgr.ensure(buttons);
}

function scheduleBadgeSync(delayMs) {
  if (isDestroyed || currentMode === 'off') return;
  if (badgeSyncTimer) return;
  badgeSyncTimer = setTimer(function () {
    badgeSyncTimer = 0;
    if (!isDestroyed && currentMode === 'on') syncMiniKeycapBadges();
  }, Math.max(16, Number(delayMs) || 40));
}

/* ── Prewarm & Long-Press Hold Management (Pain Point #2 Tooltip Guard) */

function prewarmActiveModelAssets(btn) {
  if (isDestroyed || currentMode === 'off') return;
  try {
    var grainMod = resolveGrainAssets(root);
    if (grainMod && typeof grainMod.getGrainTextures === 'function') {
      grainMod.getGrainTextures();
    }
    var oledMod = resolveOledScreenModule(root);
    if (oledMod && typeof oledMod.prewarmOledWallpaper === 'function') {
      var profile = bentoUi.resolvePrismThemeProfile(doc, root);
      var modeTag = profile.isLight ? 'light' : 'dark';
      var desc = resolveButtonBadgeDescriptor(btn);
      var targetKey = '6';
      if (desc) {
        if (desc.kind === 'element') {
          var zNum = Number(desc.slotZ) || 6;
          targetKey = zNum === 1 || zNum === 2 || zNum === 6 || zNum === 10 || zNum === 18 ? String(zNum) : 'standby';
        } else if (desc.kind === 'aux') {
          if (desc.auxId === 'orchestrator' && desc.shortLabel) {
            if (/6C/i.test(desc.shortLabel)) targetKey = '6';
            else if (/Ne/i.test(desc.shortLabel)) targetKey = '10';
            else if (/Ar/i.test(desc.shortLabel)) targetKey = '18';
            else if (/2He/i.test(desc.shortLabel)) targetKey = '2';
            else if (/1H/i.test(desc.shortLabel)) targetKey = '1';
            else if (/Op/i.test(desc.shortLabel)) targetKey = 'claude';
            else targetKey = 'orchestrator';
          } else if (desc.miniKey === 'claude' || desc.miniKey === 'flash' || desc.miniKey === 'gpt' || desc.miniKey === 'orchestrator') {
            targetKey = desc.miniKey;
          }
        }
      }
      oledMod.prewarmOledWallpaper(root, modeTag, targetKey);
    }
  } catch (e) {}
}

function cancelHold(willOpenImmediately) {
  var p = holdState, chk = ringOn || Boolean(p && p.ring);
  if (p) {
    if (p.ringTimer) clearTimer(p.ringTimer);
    if (p.prewarmTimer) clearTimer(p.prewarmTimer);
    if (p.openTimer) clearTimer(p.openTimer);
    if (p.ring && typeof p.ring.remove === 'function') p.ring.remove();
    else {
      if (p.ring && p.ring.raf && cancelRaf) cancelRaf(p.ring.raf);
      if (p.ring && p.ring.el) safeRemove(p.ring.el);
    }
    holdState = null;
  }
  ringOn = false;
  if (chk && doc && typeof doc.querySelectorAll === 'function') {
    try {
      var rs = doc.querySelectorAll('.ag-pp-hold-ring');
      for (var i = 0; i < rs.length; i += 1) safeRemove(rs[i]);
    } catch (e) {}
  }
  if (p) {
    if (typeof hostBridge.setHoldTooltipSuppression === 'function') {
      hostBridge.setHoldTooltipSuppression(doc, false, p.btn);
    }
    if (!willOpenImmediately && !overlayEl && typeof hostBridge.suppressNativeTooltip === 'function') {
      hostBridge.suppressNativeTooltip(doc, p.btn, false);
    }
  }
}

function armSuppressNextClick(targetBtn) {
  suppressUntilMs = Date.now() + SUPPRESS_CLICK_WINDOW_MS;
  suppressTargetBtn = targetBtn || null;
  if (suppressTimer) {
    clearTimer(suppressTimer);
    suppressTimer = 0;
  }
}

function armSuppressTrailingNativeRelease(targetBtn) {
  suppressTrailingBtn = targetBtn || null;
  suppressTrailingUntilMs = Date.now() + 260;
}

function isTargetWithinNode(node, target) {
  if (!node || !target) return false;
  if (node === target) return true;
  if (typeof node.contains === 'function') {
    try { return Boolean(node.contains(target)); } catch (e) {}
  }
  return false;
}

function isNativeHostMenuOpen(docRef, triggerBtn) {
  try {
    if (triggerBtn && typeof triggerBtn.getAttribute === 'function') {
      if (triggerBtn.getAttribute('aria-expanded') === 'true') return true;
      if (triggerBtn.getAttribute('data-state') === 'open') return true;
      var popOpen = triggerBtn.getAttribute('data-popup-open');
      if (popOpen !== null && popOpen !== 'false') return true;
    }
    if (docRef && typeof docRef.querySelectorAll === 'function') {
      var menus = docRef.querySelectorAll(
        '[data-testid="model-selector-panel"], [role="menu"], [data-radix-popper-content-wrapper], [data-radix-menu-content]'
      );
      for (var i = 0; i < menus.length; i += 1) {
        var m = menus[i];
        if (!m) continue;
        if (overlayEl && isTargetWithinNode(overlayEl, m)) continue;
        if (typeof m.getAttribute === 'function') {
          if (m.getAttribute('data-state') === 'closed') continue;
          if (m.getAttribute('aria-hidden') === 'true') continue;
          if (m.hasAttribute && m.hasAttribute('hidden')) continue;
        }
        if (typeof m.getBoundingClientRect === 'function') {
          var mr = m.getBoundingClientRect();
          var hasText = Boolean(m.textContent && String(m.textContent).trim());
          if (mr && mr.width === 0 && mr.height === 0 && !hasText) continue;
        }
        return true;
      }
    }
  } catch (e) {}
  return false;
}

function createSyntheticTriggerEvent(kind, type, init) {
  var win = (doc && doc.defaultView) || root || null;
  var Ctor = null;
  if (kind === 'pointer') {
    Ctor = win && typeof win.PointerEvent === 'function' ? win.PointerEvent : null;
  }
  if (!Ctor) {
    Ctor = win && typeof win.MouseEvent === 'function' ? win.MouseEvent : null;
  }
  if (Ctor) {
    try {
      return new Ctor(type, init);
    } catch (e) {}
  }
  var evObj = Object.assign(
    {
      type: type,
      bubbles: true,
      cancelable: true,
      defaultPrevented: false,
      propagationStopped: false,
      immediatePropagationStopped: false,
      preventDefault: function () { this.defaultPrevented = true; },
      stopPropagation: function () { this.propagationStopped = true; },
      stopImmediatePropagation: function () {
        this.immediatePropagationStopped = true;
        this.propagationStopped = true;
      },
    },
    init
  );
  return evObj;
}

function replayNativeTriggerClick(triggerBtn, meta) {
  if (!triggerBtn || typeof triggerBtn.dispatchEvent !== 'function' || isDestroyed) return false;
  if (isHostModelTriggerLocked(triggerBtn)) return false;
  var m = meta || {};
  var cx = Number(m.clientX) || 0;
  var cy = Number(m.clientY) || 0;
  var pid = m.pointerId !== undefined ? m.pointerId : 1;
  var ptype = typeof m.pointerType === 'string' && m.pointerType ? m.pointerType : 'mouse';

  /* Temporarily clear suppression windows so replayed native events always pass cleanly */
  suppressUntilMs = 0;
  suppressTargetBtn = null;
  suppressTrailingUntilMs = 0;
  suppressTrailingBtn = null;
  if (suppressTimer) {
    clearTimer(suppressTimer);
    suppressTimer = 0;
  }

  var dispatched = false;
  isReplayingNativeTrigger = true;
  try {
    var seq = [
      ['pointer', 'pointerdown', { bubbles: true, cancelable: true, button: 0, buttons: 1, pointerId: pid, pointerType: ptype, clientX: cx, clientY: cy, isPrimary: true }],
      ['mouse', 'mousedown', { bubbles: true, cancelable: true, button: 0, buttons: 1, clientX: cx, clientY: cy }],
      ['pointer', 'pointerup', { bubbles: true, cancelable: true, button: 0, buttons: 0, pointerId: pid, pointerType: ptype, clientX: cx, clientY: cy, isPrimary: true }],
      ['mouse', 'mouseup', { bubbles: true, cancelable: true, button: 0, buttons: 0, clientX: cx, clientY: cy }],
      ['mouse', 'click', { bubbles: true, cancelable: true, button: 0, buttons: 0, clientX: cx, clientY: cy }],
    ];
    for (var i = 0; i < seq.length; i += 1) {
      var evSynth = createSyntheticTriggerEvent(seq[i][0], seq[i][1], seq[i][2]);
      try {
        triggerBtn.dispatchEvent(evSynth);
        dispatched = true;
      } catch (eDisp) {}
    }
  } finally {
    isReplayingNativeTrigger = false;
  }

  /* Swallow the physical browser's trailing mouseup/click on triggerBtn so Radix menu does not immediately close */
  armSuppressTrailingNativeRelease(triggerBtn);

  if (!m.wasNativeMenuOpen && typeof Promise === 'function') {
    Promise.resolve().then(function () {
      if (isDestroyed || overlayEl || !isNodeConnectedToDoc(doc, triggerBtn)) return;
      if (isNativeHostMenuOpen(doc, triggerBtn)) return;
      var ctxFallback = hostBridge.readHostModelContext(triggerBtn, root, doc);
      if (ctxFallback && typeof ctxFallback.setIsOpen === 'function') {
        try { ctxFallback.setIsOpen(true); } catch (eOpen) {}
      }
    });
  }
  return dispatched;
}

/* ── Aux 2x3 Pagination Helpers ────────────────────────────────────── */

function getLocalAuxIndex(globalIdx) {
  if (globalIdx === null || globalIdx === undefined || globalIdx < 0) return null;
  var start = activeAuxPage * AUX_PAGE_SIZE;
  if (globalIdx >= start && globalIdx < start + AUX_PAGE_SIZE) {
    return globalIdx - start;
  }
  return null;
}

function resolveGlobalAuxIndexFromLocal(localIdx) {
  if (localIdx === null || localIdx === undefined || localIdx < 0 || localIdx >= auxSlots.length) return null;
  var slot = auxSlots[localIdx];
  if (!slot) return null;
  if (typeof slot._globalAuxIndex === 'number' && slot._globalAuxIndex >= 0) return slot._globalAuxIndex;
  var candidate = activeAuxPage * AUX_PAGE_SIZE + localIdx;
  return candidate < effectiveAuxAll.length ? candidate : null;
}

function rebuildAuxPageSlice() {
  var totalPages =
    typeof catalog.getAuxPageCount === 'function'
      ? Math.max(1, catalog.getAuxPageCount(effectiveAuxAll))
      : Math.max(1, Math.ceil(effectiveAuxAll.length / AUX_PAGE_SIZE));
  auxPageCount = totalPages;
  if (activeAuxPage < 0) activeAuxPage = 0;
  if (activeAuxPage >= auxPageCount) activeAuxPage = auxPageCount - 1;

  var start = activeAuxPage * AUX_PAGE_SIZE;
  var rawSlice =
    typeof catalog.getAuxPageSlice === 'function'
      ? catalog.getAuxPageSlice(effectiveAuxAll, activeAuxPage)
      : effectiveAuxAll.slice(start, start + AUX_PAGE_SIZE);
  var padded =
    typeof catalog.padAuxPageSlots === 'function' ? catalog.padAuxPageSlots(rawSlice) : rawSlice.slice(0, AUX_PAGE_SIZE);

  auxSlots = [];
  for (var i = 0; i < AUX_PAGE_SIZE; i += 1) {
    var item = padded[i];
    var isReal = i < rawSlice.length && item && item.id && String(item.id).indexOf('blind-') !== 0;
    var globalIdx = isReal ? start + i : -1;
    auxSlots.push(
      Object.assign({}, item, {
        slotIndex: i,
        auxIndex: i,
        _globalAuxIndex: globalIdx,
      })
    );
  }
}

function isGlobalOrchToggleSlot(globalIdx, slot) {
  return Boolean(
    globalIdx === 0 &&
      slot &&
      slot.id === 'orchestrator' &&
      (!orchRegistry || orchRegistry.latchCapable)
  );
}
