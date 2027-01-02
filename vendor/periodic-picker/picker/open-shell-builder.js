/* ── Open & Close Lifecycle ────────────────────────────────────────── */

function bindCanvasClickHandler(targetCanvas) {
  if (!targetCanvas) return;
  targetCanvas.addEventListener('click', function (ev) {
    if (!overlayEl || isDestroyed || isConfirmClosing || isDrawerClosing) return;
    ev.stopPropagation();
    var clickX = Number(ev.clientX) || 0;
    var clickY = Number(ev.clientY) || 0;
    if (activeRenderer && typeof activeRenderer.pick === 'function') {
      var hit = activeRenderer.pick(clickX, clickY);
      if (!hit) {
        if (hasPointerCoords(ev) && isPointInEffortSliderBand(clickX, clickY)) {
          var bandRes = resolveEffortAlongSlider(clickX, clickY);
          if (bandRes.effort) {
            var cDeck = buildCurrentDeckPayload(resolveCurrentLang());
            if (cDeck.inspectKind === 'aux' && cDeck.globalAuxIndex !== null && cDeck.globalAuxIndex !== undefined) {
              handleAuxEffortSelect(cDeck.globalAuxIndex, bandRes.effort);
            } else {
              handleEffortSelect(bandRes.effort);
            }
            return;
          }
        }
        if ((stageMode === 'fullscreen' && pointerDownOutside) || !hasPointerCoords(ev)) confirmAndClose();
        return;
      }
      dispatchPickedTarget(hit);
    }
  });
}

function rebuildHudSwatches(wrapEl, hudElements, profile) {
  if (!wrapEl) return;
  wrapEl.textContent = '';
  hudChipByZ.clear();
  for (var hi = 0; hi < hudElements.length; hi += 1) {
    (function (elEntry) {
      var ez = elEntry.slotZ || elEntry.z;
      var isAvailChip = availableByZ.has(ez);
      var chip = mkEl(doc, 'button', 'ag-pp-hud-chip ag-pp-sr-only');
      chip.type = 'button';
      chip.setAttribute('data-hud-z', String(ez));
      chip.setAttribute('data-ag-pp-swatch-z', String(ez));
      chip.setAttribute('data-available', isAvailChip ? '1' : '0');
      chip.setAttribute('data-selected', ez === selectedZ ? '1' : '0');
      chip.setAttribute('aria-pressed', ez === selectedZ ? 'true' : 'false');
      var dot = mkEl(doc, 'span', 'ag-pp-hud-dot');
      dot.setAttribute('aria-hidden', 'true');
      var cPal = bentoUi.hudGemColorsForZ(ez, profile);
      setStyleVar(dot, '--dot-bg', cPal.dot);
      setStyleVar(dot, '--dot-glow', cPal.glow || cPal.ring);
      setStyleVar(chip, '--chip-ring', cPal.ring);
      chip.appendChild(dot);
      chip.appendChild(mkEl(doc, 'span', 'ag-pp-chip-z', String(ez)));
      chip.appendChild(typeof doc.createTextNode === 'function' ? doc.createTextNode(' ') : mkEl(doc, 'span', '', ' '));
      chip.appendChild(mkEl(doc, 'span', 'ag-pp-chip-sym', elEntry.symbol));
      chip.addEventListener('click', function (ev) {
        ev.stopPropagation();
        if (availableByZ.has(ez)) handleAvailableKeyClick(ez);
        else triggerBlindKeyFeedback(ez);
      });
      hudChipByZ.set(ez, { btn: chip, dot: dot });
      wrapEl.appendChild(chip);
    })(hudElements[hi]);
  }
}

function computeHudElementsKey(hudElements) {
  var parts = [];
  for (var i = 0; i < hudElements.length; i += 1) {
    parts.push(String(hudElements[i].slotZ || hudElements[i].z));
  }
  return parts.join(',');
}

function reuseOverlayShellDom(pk, hudElements, nextHudKey, profile) {
    var shell = cachedShell; cachedShell = null;
    overlayEl = shell.overlayEl; deskmatEl = shell.deskmatEl; dockTopRimEl = shell.dockTopRimEl; dockGripEl = shell.dockGripEl;
    spatialDockEl = shell.spatialDockEl; bentoRefs = shell.bentoRefs; stageEl = shell.stageEl; floorShadowEl = shell.floorShadowEl;
    hitLayerEl = shell.hitLayerEl; hudPillEl = shell.hudPillEl; swatchesWrapEl = shell.swatchesWrapEl; uiRefs = shell.uiRefs;
    keyNodesByZ.clear(); shell.keyNodesByZ.forEach(function (btn, zKey) { keyNodesByZ.set(zKey, btn); });
    auxKeyNodes.length = 0; for (var ra = 0; ra < shell.auxKeyNodes.length; ra += 1) auxKeyNodes.push(shell.auxKeyNodes[ra]);
    hudChipByZ.clear(); shell.hudChipByZ.forEach(function (obj, zKey) { hudChipByZ.set(zKey, obj); });

    overlayEl.removeAttribute('data-closing'); overlayEl.removeAttribute('data-confirm-slam');
    overlayEl.removeAttribute('data-orbit-dragging'); overlayEl.removeAttribute('data-effort-dragging');
    overlayEl.removeAttribute('data-in-flow'); overlayEl.removeAttribute('data-short-viewport');
    setStyleVar(overlayEl, '--ag-pp-short-dock-h', null);
    if (hudPillEl) hudPillEl.setAttribute('aria-label', pk.hudAria);
    if (dockTopRimEl) { setStyleVar(dockTopRimEl, '--ag-pp-dock-rim-alpha', '0'); setStyleVar(dockTopRimEl, '--ag-pp-px', '-999px'); }
    if (bentoRefs) {
      bentoRefs._lastDomSig = ''; bentoRefs._lastCommittedCssSig = ''; bentoRefs._lastPagerSig = ''; bentoRefs.lastBentoEffSig = '';
      if (bentoRefs.specCardRim) { setStyleVar(bentoRefs.specCardRim, '--ag-pp-card-rim-alpha', '0'); setStyleVar(bentoRefs.specCardRim, '--ag-pp-card-px', '-999px'); setStyleVar(bentoRefs.specCardRim, '--ag-pp-card-py', '-999px'); }
      if (bentoRefs.telePodRim) { setStyleVar(bentoRefs.telePodRim, '--ag-pp-right-rim-alpha', '0'); setStyleVar(bentoRefs.telePodRim, '--ag-pp-right-px', '-999px'); setStyleVar(bentoRefs.telePodRim, '--ag-pp-right-py', '-999px'); }
      if (bentoRefs.specCard && bentoRefs.specCard.classList) bentoRefs.specCard.classList.remove('is-session-switching');
      if (bentoRefs.telePod && bentoRefs.telePod.classList) bentoRefs.telePod.classList.remove('is-session-switching');
    }
    if (floorShadowEl) { setStyleVar(floorShadowEl, '--pp-shadow-px', '0px'); setStyleVar(floorShadowEl, '--pp-shadow-py', '0px'); }
    if (uiRefs) { uiRefs.lastEffortSig = ''; uiRefs.lastRotatedFlag = '0'; if (uiRefs.resetBtn) uiRefs.resetBtn.setAttribute('data-rotated', '0'); }

    for (var rIdx = 0; rIdx < ELEMENTS_90.length; rIdx += 1) {
      var rSlot = ELEMENTS_90[rIdx];
      var rBtn = keyNodesByZ.get(rSlot.z);
      if (!rBtn) continue;
      var rAvail = availableByZ.has(rSlot.z);
      var rAvailStr = rAvail ? '1' : '0';
      rBtn._ppRectKey = '';
      if (rBtn.classList) rBtn.classList.remove('is-levitated');
      rBtn.removeAttribute('data-hovered');
      if (rBtn.getAttribute('data-available') !== rAvailStr) {
        rBtn.className = 'ag-pp-hit-btn ag-pp-key ' + (rAvail ? 'ag-pp-key-avail' : 'ag-pp-key-blind');
        rBtn.setAttribute('data-available', rAvailStr);
        if (rAvail) {
          rBtn.removeAttribute('tabindex');
          rBtn.removeAttribute('aria-disabled');
        } else {
          rBtn.setAttribute('tabindex', '-1');
          rBtn.setAttribute('aria-disabled', 'true');
        }
      }
      var nextAria = fullAvailableByZ.has(rSlot.z)
        ? fullAvailableByZ.get(rSlot.z).baseName + ' (' + rSlot.numLabel + ' ' + rSlot.symbol + ')'
        : rSlot.numLabel + ' ' + rSlot.symbol + ' ' + rSlot.name + ' (Unreleased)';
      if (rBtn.getAttribute('aria-label') !== nextAria) rBtn.setAttribute('aria-label', nextAria);
    }

    var localSelReuse = getLocalAuxIndex(selectedGlobalAuxIndex);
    for (var rAk = 0; rAk < auxKeyNodes.length; rAk += 1) {
      var rAuxBtn = auxKeyNodes[rAk];
      var rAuxSlot = auxSlots[rAk];
      if (!rAuxBtn) continue;
      var rAuxAvail = Boolean(rAuxSlot && rAuxSlot.available);
      var rAuxAvailStr = rAuxAvail ? '1' : '0';
      var rIsOrch = rAuxSlot && isGlobalOrchToggleSlot(rAuxSlot._globalAuxIndex, rAuxSlot);
      rAuxBtn._ppRectKey = '';
      if (rAuxBtn.classList) rAuxBtn.classList.remove('is-levitated');
      rAuxBtn.className = 'ag-pp-hit-btn ag-pp-aux-key ' + (rAuxAvail ? 'ag-pp-key-avail' : 'ag-pp-key-blind');
      rAuxBtn.setAttribute('data-aux-id', rAuxSlot ? rAuxSlot.id : 'blind-' + rAk);
      rAuxBtn.setAttribute('data-available', rAuxAvailStr);
      if (rIsOrch) {
        rAuxBtn.setAttribute('data-latched', orchLatched ? '1' : '0');
        rAuxBtn.setAttribute('aria-pressed', orchLatched ? 'true' : 'false');
      } else {
        rAuxBtn.removeAttribute('data-latched');
        rAuxBtn.setAttribute('aria-pressed', localSelReuse === rAk ? 'true' : 'false');
      }
      if (rAuxAvail) {
        rAuxBtn.removeAttribute('tabindex');
        rAuxBtn.removeAttribute('aria-disabled');
      } else {
        rAuxBtn.setAttribute('tabindex', '-1');
        rAuxBtn.setAttribute('aria-disabled', 'true');
      }
      var nextAuxAria = rAuxAvail
        ? rAuxSlot.title + ' (' + rAuxSlot.badgeCode + ' ' + rAuxSlot.shortLabel + ')'
        : (rAuxSlot ? rAuxSlot.badgeCode : 'AUX') + ' (Reserved Macro Key)';
      if (rAuxBtn.getAttribute('aria-label') !== nextAuxAria) rAuxBtn.setAttribute('aria-label', nextAuxAria);
    }

    if (shell.hudElementsKey !== nextHudKey && swatchesWrapEl) {
      rebuildHudSwatches(swatchesWrapEl, hudElements, profile);
    }

    clearStandbyTimer();
    if (standbyRenderer && shell.canvasEl && (typeof standbyRenderer.isContextLost !== 'function' || !standbyRenderer.isContextLost())) {
      canvasEl = shell.canvasEl; activeRenderer = standbyRenderer; standbyRenderer = null;
      try { if (typeof activeRenderer.setPaused === 'function') activeRenderer.setPaused(false); } catch (e) {}
    } else {
      disposeStandbyRenderer(false);
      var freshCanvas = mkEl(doc, 'canvas', 'ag-pp-gl-canvas');
      freshCanvas.setAttribute('aria-hidden', 'true');
      if (stageEl && hitLayerEl && typeof stageEl.insertBefore === 'function') stageEl.insertBefore(freshCanvas, hitLayerEl);
      else if (stageEl) stageEl.appendChild(freshCanvas);
      if (shell.canvasEl) safeRemove(shell.canvasEl);
      canvasEl = freshCanvas; bindCanvasClickHandler(canvasEl);
    }
}

function buildOverlayDomStructure(langCode, zh, pk, hudElements, profile) {
    disposeStandbyRenderer(false);
    overlayEl = mkEl(doc, 'div', 'ag-periodic-picker-backdrop');
    overlayEl.id = ROOT_ID; overlayEl.setAttribute('id', ROOT_ID); markPeriodicOwnedRoot(overlayEl);
    overlayEl.setAttribute('role', 'dialog');

    deskmatEl = bentoUi.buildDeskmatStage(doc, root);
    dockTopRimEl = mkEl(doc, 'div', 'ag-pp-dock-top-rim'); dockTopRimEl.setAttribute('aria-hidden', 'true');
    dockGripEl = mkEl(doc, 'div', 'ag-pp-dock-grip'); dockGripEl.setAttribute('aria-hidden', 'true');
    spatialDockEl = mkEl(doc, 'div', 'ag-pp-spatial-dock');

    bentoRefs = bentoUi.buildBentoTwinCards(doc, {
      onToggleCardFlip: toggleCardFlipAction, onToggleCompactExpand: toggleCompactExpandAction, onToggleStageMode: toggleStageModeAction,
      onToggleMute: function () { toggleMuteAction(); if (activeRenderer && typeof activeRenderer.triggerControlPress === 'function') { try { activeRenderer.triggerControlPress('mute'); } catch (e) {} } },
      onConfirmClose: confirmAndClose, onEffortSelect: handleEffortSelect, onAuxEffortSelect: handleAuxEffortSelect, onAuxPageChange: setAuxPageAction,
    }, { lang: langCode, zh: zh, root: root });

    stageEl = mkEl(doc, 'div', 'ag-pp-stage ag-pp-modal');
    var floorRig = bentoUi.mountStudioFloorRig(doc, stageEl);
    floorShadowEl = (floorRig && floorRig.shadowEl) || null;
    canvasEl = mkEl(doc, 'canvas', 'ag-pp-gl-canvas'); canvasEl.setAttribute('aria-hidden', 'true');
    hitLayerEl = mkEl(doc, 'div', 'ag-pp-hit-layer');

    var srDeck = mkEl(doc, 'div', 'ag-pp-sr-only');
    srDeck.setAttribute('data-testid', 'ag-pp-inspector-deck'); srDeck.setAttribute('aria-live', 'polite');
    var srBanner = mkEl(doc, 'div', ''); srBanner.setAttribute('data-testid', 'ag-pp-session-banner'); srBanner.setAttribute('data-show', '0');
    var srBannerText = mkEl(doc, 'span', '', ''); srBanner.appendChild(srBannerText);
    var srTitle = mkEl(doc, 'span', '', ''), srChem = mkEl(doc, 'span', '', ''), srSub = mkEl(doc, 'span', '', '');
    srDeck.appendChild(srBanner); srDeck.appendChild(srTitle); srDeck.appendChild(srChem); srDeck.appendChild(srSub);
    hitLayerEl.appendChild(srDeck);

    keyNodesByZ.clear();
    for (var idx = 0; idx < ELEMENTS_90.length; idx += 1) {
      (function (slot) {
        var isAvailInit = availableByZ.has(slot.z);
        var keyBtn = mkEl(doc, 'button', 'ag-pp-hit-btn ag-pp-key ' + (isAvailInit ? 'ag-pp-key-avail' : 'ag-pp-key-blind'));
        keyBtn.type = 'button';
        keyBtn.setAttribute('data-ag-pp-z', String(slot.z));
        keyBtn.setAttribute('data-z', String(slot.z));
        keyBtn.setAttribute('data-symbol', slot.symbol);
        keyBtn.setAttribute('data-available', isAvailInit ? '1' : '0');
        if (!isAvailInit) {
          keyBtn.setAttribute('tabindex', '-1');
          keyBtn.setAttribute('aria-disabled', 'true');
        }
        keyBtn.setAttribute(
          'aria-label',
          fullAvailableByZ.has(slot.z)
            ? fullAvailableByZ.get(slot.z).baseName + ' (' + slot.numLabel + ' ' + slot.symbol + ')'
            : slot.numLabel + ' ' + slot.symbol + ' ' + slot.name + ' (Unreleased)'
        );
        keyBtn.addEventListener('click', function (ev) {
          ev.stopPropagation();
          if (hasPointerCoords(ev) && activeRenderer && typeof activeRenderer.pick === 'function') {
            var picked = activeRenderer.pick(ev.clientX, ev.clientY);
            if (picked) { dispatchPickedTarget(picked); return; }
          }
          if (availableByZ.has(slot.z)) handleAvailableKeyClick(slot.z);
          else triggerBlindKeyFeedback(slot.z);
        });
        keyNodesByZ.set(slot.z, keyBtn);
        hitLayerEl.appendChild(keyBtn);
      })(ELEMENTS_90[idx]);
    }

    auxKeyNodes.length = 0;
    var localSelInit = getLocalAuxIndex(selectedGlobalAuxIndex);
    for (var ak = 0; ak < AUX_PAGE_SIZE; ak += 1) {
      (function (slotIdx) {
        var auxSlot = auxSlots[slotIdx];
        var isAuxAvail = Boolean(auxSlot && auxSlot.available);
        var isOrchSlot = auxSlot && isGlobalOrchToggleSlot(auxSlot._globalAuxIndex, auxSlot);
        var auxBtn = mkEl(doc, 'button', 'ag-pp-hit-btn ag-pp-aux-key ' + (isAuxAvail ? 'ag-pp-key-avail' : 'ag-pp-key-blind'));
        auxBtn.type = 'button';
        auxBtn.setAttribute('data-ag-pp-aux', String(slotIdx));
        auxBtn.setAttribute('data-aux-index', String(slotIdx));
        auxBtn.setAttribute('data-aux-id', auxSlot ? auxSlot.id : 'blind-' + slotIdx);
        auxBtn.setAttribute('data-available', isAuxAvail ? '1' : '0');
        if (isOrchSlot) {
          auxBtn.setAttribute('data-latched', orchLatched ? '1' : '0');
          auxBtn.setAttribute('aria-pressed', orchLatched ? 'true' : 'false');
        } else {
          auxBtn.setAttribute('aria-pressed', localSelInit === slotIdx ? 'true' : 'false');
        }
        if (!isAuxAvail) {
          auxBtn.setAttribute('tabindex', '-1');
          auxBtn.setAttribute('aria-disabled', 'true');
        }
        auxBtn.setAttribute(
          'aria-label',
          isAuxAvail
            ? auxSlot.title + ' (' + auxSlot.badgeCode + ' ' + auxSlot.shortLabel + ')'
            : (auxSlot ? auxSlot.badgeCode : 'AUX') + ' (Reserved Macro Key)'
        );
        auxBtn.addEventListener('click', function (ev) {
          ev.stopPropagation();
          if (hasPointerCoords(ev) && activeRenderer && typeof activeRenderer.pick === 'function') {
            var picked = activeRenderer.pick(ev.clientX, ev.clientY);
            if (picked) { dispatchPickedTarget(picked); return; }
          }
          handleAuxKeyClick(slotIdx);
        });
        auxKeyNodes.push(auxBtn);
        hitLayerEl.appendChild(auxBtn);
      })(ak);
    }

    stageEl.appendChild(canvasEl);
    stageEl.appendChild(hitLayerEl);
    hitLayerEl.addEventListener('focusin', function () {
      if (!overlayEl || isDestroyed || isDrawerClosing || a11yKeysOk) return;
      if (overlayEl.getAttribute('data-gl-stage') === '1') syncHitLayerRects(true, { includeKeys: true });
    });

    hudPillEl = mkEl(doc, 'div', 'ag-pp-hud-pill');
    hudPillEl.setAttribute('role', 'toolbar');
    hudPillEl.setAttribute('aria-label', pk.hudAria);
    hudPillEl.addEventListener('pointerdown', function (ev) { ev.stopPropagation(); });
    hudPillEl.addEventListener('click', function (ev) { ev.stopPropagation(); });

    var resetBtn = mkEl(doc, 'button', 'ag-pp-hud-icon-btn ag-pp-hud-reset-btn');
    resetBtn.type = 'button';
    resetBtn.setAttribute('data-ag-pp-action', 'reset-view');
    resetBtn.setAttribute('data-testid', 'ag-pp-reset-view-btn');
    resetBtn.setAttribute('data-rotated', '0');
    var initResetLbl = pk.resetTitle;
    resetBtn.setAttribute('aria-label', initResetLbl);
    resetBtn.title = initResetLbl;
    resetBtn.appendChild(bentoUi.buildHudResetViewSvg(doc));
    var resetLabelSpan = mkEl(doc, 'span', 'ag-pp-reset-label', pk.resetLbl);
    var resetKbdSpan = mkEl(doc, 'span', 'ag-pp-reset-kbd', 'R');
    resetKbdSpan.setAttribute('aria-hidden', 'true');
    resetBtn.appendChild(resetLabelSpan);
    resetBtn.appendChild(resetKbdSpan);
    resetBtn.addEventListener('click', function (ev) {
      ev.stopPropagation();
      resetOrbitViewAction();
    });

    swatchesWrapEl = mkEl(doc, 'div', 'ag-pp-hud-swatches ag-pp-sr-only');
    rebuildHudSwatches(swatchesWrapEl, hudElements, profile);

    var hudActions = mkEl(doc, 'div', 'ag-pp-hud-actions ag-pp-sr-only');
    var muteBtn = mkEl(doc, 'button', 'ag-pp-hud-icon-btn ag-pp-hud-mute-btn ag-pp-sr-only');
    muteBtn.type = 'button'; muteBtn.setAttribute('data-ag-pp-action', 'mute'); muteBtn.setAttribute('data-testid', 'ag-pp-mute-btn');
    muteBtn.setAttribute('data-muted', muted ? '1' : '0'); muteBtn.setAttribute('aria-pressed', muted ? 'true' : 'false');
    muteBtn.setAttribute('aria-label', pk.muteInit); muteBtn.appendChild(bentoUi.buildHudMuteSvg(doc));
    muteBtn.addEventListener('click', function (ev) {
      ev.stopPropagation(); toggleMuteAction();
      if (activeRenderer && typeof activeRenderer.triggerControlPress === 'function') { try { activeRenderer.triggerControlPress('mute'); } catch (e) {} }
    });

    var closeBtn = mkEl(doc, 'button', 'ag-pp-hud-icon-btn ag-pp-hud-close-btn ag-pp-sr-only');
    closeBtn.type = 'button'; closeBtn.setAttribute('data-ag-pp-action', 'close'); closeBtn.setAttribute('data-testid', 'ag-pp-close-btn');
    closeBtn.setAttribute('aria-label', pk.closeLbl); closeBtn.appendChild(bentoUi.buildHudCloseSvg(doc));
    closeBtn.addEventListener('click', function (ev) { ev.stopPropagation(); confirmAndClose(); });

    hudActions.appendChild(muteBtn); hudActions.appendChild(closeBtn);
    hudPillEl.appendChild(resetBtn); hudPillEl.appendChild(swatchesWrapEl); hudPillEl.appendChild(hudActions);
    spatialDockEl.appendChild(bentoRefs.compactBar); spatialDockEl.appendChild(bentoRefs.grid);
    spatialDockEl.appendChild(stageEl); spatialDockEl.appendChild(bentoRefs.rightWing); spatialDockEl.appendChild(hudPillEl);
    overlayEl.appendChild(deskmatEl); overlayEl.appendChild(dockTopRimEl); overlayEl.appendChild(dockGripEl); overlayEl.appendChild(spatialDockEl);

    uiRefs = {
      banner: srBanner, bannerText: srBannerText, srTitle: srTitle, srChem: srChem, srSub: srSub,
      resetBtn: resetBtn, resetLabel: resetLabelSpan, muteBtn: muteBtn, closeBtn: closeBtn,
      effortButtons: [], effortButtonPool: [], effortTargetInfo: { isAuxModel: false, globalAuxIndex: null, z: null, effortTitle: '' },
      lastEffortSig: '', lastRotatedFlag: '0',
    };
    bindCanvasClickHandler(canvasEl);
}
