/* ── Selection & Effort Handlers (Live Sync + Shared Effort Memory) ── */

function handleAuxEffortSelect(globalAuxIdx, effortCode, soundOverride) {
  if (isConfirmClosing || isDrawerClosing) return;
  var slot = effectiveAuxAll[globalAuxIdx];
  if (!slot || !slot.available || !slot.levels || !slot.levels.length) return;
  var wantEff = normalizeEffortCode(effortCode) || effortCode;
  var chosenLvl = null;
  var chosenIdx = 0;
  for (var i = 0; i < slot.levels.length; i += 1) {
    if (slot.levels[i].effort === wantEff || normalizeEffortCode(slot.levels[i].effort) === wantEff) {
      chosenLvl = slot.levels[i];
      chosenIdx = i;
      break;
    }
  }
  if (!chosenLvl) return;
  selectedZ = null;
  selectedGlobalAuxIndex = globalAuxIdx;
  activeEffortByGlobalAux.set(globalAuxIdx, chosenLvl.effort);
  if (typeof hostBridge.writeSharedEffortMemory === 'function' && slot.id !== 'orchestrator') {
    hostBridge.writeSharedEffortMemory(root, doc, slot.title || slot.shortLabel, chosenLvl.effort, orchLatched);
  }
  syncHostWithActiveState();
  playSound(soundOverride || 'step', chosenIdx);
  syncSceneAndDom(true);
  if (activeRenderer && !bentoUi.isReducedMotion(doc, root) && typeof activeRenderer.triggerEnergyPulse === 'function') {
    try { activeRenderer.triggerEnergyPulse(resolveEffortLevelNorm(slot, chosenLvl, chosenIdx)); } catch (e) {}
  }
  scheduleSettledRectSync();
}

function handleEffortSelect(effortCode, inspectSlotZ, soundOverride) {
  if (isConfirmClosing || isDrawerClosing) return;
  var hoveredGlobalAux = resolveGlobalAuxIndexFromLocal(hoveredAuxIndex);
  var nonOrchHovGlobalAux = hoveredGlobalAux !== null && hoveredGlobalAux > 0 ? hoveredGlobalAux : null;
  if (
    (inspectSlotZ === undefined || inspectSlotZ === null || inspectSlotZ === 0) &&
    hoveredZ === null &&
    (nonOrchHovGlobalAux !== null || selectedGlobalAuxIndex !== null)
  ) {
    var targetGlobalAux = nonOrchHovGlobalAux !== null ? nonOrchHovGlobalAux : selectedGlobalAuxIndex;
    if (targetGlobalAux !== null && effectiveAuxAll[targetGlobalAux] && effectiveAuxAll[targetGlobalAux].available) {
      handleAuxEffortSelect(targetGlobalAux, effortCode, soundOverride);
      return;
    }
  }
  var candidateZ =
    inspectSlotZ !== undefined && inspectSlotZ !== null && inspectSlotZ !== 0
      ? inspectSlotZ
      : hoveredZ !== null && availableByZ.has(hoveredZ)
      ? hoveredZ
      : selectedZ !== null && availableByZ.has(selectedZ)
      ? selectedZ
      : resolveInspectedElementZ();
  if (candidateZ === null || !availableByZ.has(candidateZ)) return;
  var entry = availableByZ.get(candidateZ);
  var wantEff = normalizeEffortCode(effortCode) || effortCode;
  var chosenLvl = null;
  var chosenIdx = 0;
  for (var i = 0; i < entry.levels.length; i += 1) {
    if (entry.levels[i].effort === wantEff || normalizeEffortCode(entry.levels[i].effort) === wantEff) {
      chosenLvl = entry.levels[i];
      chosenIdx = i;
      break;
    }
  }
  if (!chosenLvl) return;
  var switchedElement = selectedZ !== candidateZ || selectedGlobalAuxIndex !== null;
  selectedZ = candidateZ;
  selectedGlobalAuxIndex = null;
  activeEffortByZ.set(candidateZ, chosenLvl.effort);
  if (!(gestureState && gestureState.scrubbing)) pressedEffort = null;
  if (hoveredEffort !== null) hoveredEffort = chosenLvl.effort;
  if (typeof hostBridge.writeSharedEffortMemory === 'function') {
    hostBridge.writeSharedEffortMemory(root, doc, entry.baseName || entry.name, chosenLvl.effort, orchLatched);
  }
  syncHostWithActiveState();
  var levelNorm = resolveEffortLevelNorm(entry, chosenLvl, chosenIdx);
  playSound(soundOverride || 'step', chosenIdx);
  syncSceneAndDom(true);
  if (activeRenderer && !bentoUi.isReducedMotion(doc, root)) {
    if (switchedElement && typeof activeRenderer.triggerWaveRipple === 'function') {
      try { activeRenderer.triggerWaveRipple(candidateZ, 1.0); } catch (e) {}
    }
    if (typeof activeRenderer.triggerEnergyPulse === 'function') {
      try { activeRenderer.triggerEnergyPulse(levelNorm); } catch (e2) {}
    }
  }
  if (switchedElement) scheduleSettledRectSync();
}

function forwardPointerToRenderer(clientX, clientY, inside) {
  if (!activeRenderer) return false;
  var isInside = inside !== false;
  if (typeof activeRenderer.setPointerClient === 'function') {
    activeRenderer.setPointerClient(
      isInside ? Number(clientX) || 0 : -9999,
      isInside ? Number(clientY) || 0 : -9999,
      isInside
    );
    return true;
  }
  if (typeof activeRenderer.setPointerNorm === 'function') {
    if (!isInside) {
      activeRenderer.setPointerNorm(0, 0, false);
    } else {
      var sb = readStageBoundsZeroReflow();
      var rw = sb.valid && sb.width > 0 ? sb.width : 1280;
      var rh = sb.valid && sb.height > 0 ? sb.height : 680;
      var nx = Math.max(-1, Math.min(1, (((Number(clientX) || 0) - (sb.valid ? sb.left : 0)) / rw) * 2 - 1));
      var ny = Math.max(-1, Math.min(1, (((Number(clientY) || 0) - (sb.valid ? sb.top : 0)) / rh) * 2 - 1));
      activeRenderer.setPointerNorm(nx, ny, true);
    }
    return true;
  }
  return false;
}

/* ── Unified Scene & Bento DOM Sync (0 getBoundingClientRect on Hover!) */

function syncSceneAndDom(skipRectSync, syncOpts) {
  if (!overlayEl || !uiRefs) return;
  var optsObj = syncOpts && typeof syncOpts === 'object' ? syncOpts : null;
  var hoverOnly = Boolean(optsObj && optsObj.hoverOnly);
  var deferRender = Boolean(optsObj && optsObj.deferRender);
  var langCode = resolveCurrentLang();
  var zh = langCode === 'zh-CN' || langCode === 'zh-TW';
  var pk = getPpI18nPack(langCode);
  var profile = bentoUi.resolvePrismThemeProfile(doc, root);

  var chromeSig =
    profile.theme +
    '|' + profile.id +
    '|' + (profile.rimTone || 'default') +
    '|' + profile.corners +
    '|' + (profile.isMono ? '1' : '0') +
    '|' + stageMode +
    '|' + (cardFlipped ? '1' : '0') +
    '|' + (orchLatched ? '1' : '0') +
    '|' + profile.ambientMul;

  if (!hoverOnly || chromeSig !== lastDomChromeSig) {
    if (chromeSig !== lastDomChromeSig) {
      lastDomChromeSig = chromeSig;
      overlayEl.setAttribute('data-theme', profile.theme);
      overlayEl.setAttribute('data-kit', profile.id);
      overlayEl.setAttribute('data-rim-tone', profile.rimTone || 'default');
      overlayEl.setAttribute('data-corners', profile.corners);
      overlayEl.setAttribute('data-mono', profile.isMono ? '1' : '0');
      overlayEl.setAttribute('data-stage-mode', stageMode);
      overlayEl.setAttribute('data-card-flipped', cardFlipped ? '1' : '0');
      overlayEl.setAttribute('data-orch-latched', orchLatched ? '1' : '0');
      var ambOpacity = profile.ambientMul <= 0 ? 0.22 : Math.max(0.35, Math.min(1, profile.ambientMul));
      setStyleVar(overlayEl, '--pp-ambient-mul', ambOpacity.toFixed(3));
      if (deskmatEl && typeof bentoUi.mountDeskmatTopoSvgIfAvailable === 'function') {
        bentoUi.mountDeskmatTopoSvgIfAvailable(doc, deskmatEl, root);
      }
    }
    if (!hoverOnly) syncDockCompactState();
  }

  var haloZ = selectedZ !== null ? selectedZ : resolveInspectedElementZ();
  var haloSig = haloZ + '|' + profile.id + '|' + (profile.isLight ? 'L' : 'D');
  if (haloSig !== lastDomHaloSig) {
    lastDomHaloSig = haloSig;
    var haloGem = bentoUi.hudGemColorsForZ(haloZ, profile);
    setStyleVar(overlayEl, '--pp-elem-halo', profile.isLight ? haloGem.haloLight : haloGem.haloDark);
    setStyleVar(overlayEl, '--pp-elem-ring', haloGem.ring);
  }

  /* O(1) incremental keycap DOM sync (only touch prev/next selected & hovered nodes, NEVER loop all 90!) */
  if (selectedZ !== lastDomSelectedZ) {
    if (lastDomSelectedZ !== undefined && lastDomSelectedZ !== null) {
      var prevSelBtn = keyNodesByZ.get(lastDomSelectedZ);
      if (prevSelBtn) {
        prevSelBtn.classList.remove('is-levitated');
        if (availableByZ.has(lastDomSelectedZ)) prevSelBtn.setAttribute('aria-pressed', 'false');
      }
    }
    if (selectedZ !== null) {
      var nextSelBtn = keyNodesByZ.get(selectedZ);
      if (nextSelBtn) {
        nextSelBtn.classList.add('is-levitated');
        nextSelBtn.setAttribute('aria-pressed', 'true');
      }
    }
    lastDomSelectedZ = selectedZ;
  }
  if (hoveredZ !== lastDomHoveredZ) {
    if (lastDomHoveredZ !== null) {
      var prevHovBtn = keyNodesByZ.get(lastDomHoveredZ);
      if (prevHovBtn) prevHovBtn.removeAttribute('data-hovered');
    }
    if (hoveredZ !== null) {
      var nextHovBtn = keyNodesByZ.get(hoveredZ);
      if (nextHovBtn) nextHovBtn.setAttribute('data-hovered', '1');
    }
    lastDomHoveredZ = hoveredZ;
  }

  var localSelAux = getLocalAuxIndex(selectedGlobalAuxIndex);
  if (
    localSelAux !== lastDomSelectedAuxLocal ||
    orchLatched !== lastDomOrchLatched ||
    lastDomAvailVersion !== availabilityDomVersion
  ) {
    lastDomSelectedAuxLocal = localSelAux;
    lastDomOrchLatched = orchLatched;
    lastDomAvailVersion = availabilityDomVersion;
    for (var ak = 0; ak < auxKeyNodes.length; ak += 1) {
      var auxBtn = auxKeyNodes[ak];
      var aSlot = auxSlots[ak];
      if (!auxBtn || !aSlot) continue;
      if (isGlobalOrchToggleSlot(aSlot._globalAuxIndex, aSlot)) {
        auxBtn.classList.remove('is-levitated');
        auxBtn.setAttribute('data-latched', orchLatched ? '1' : '0');
        if (aSlot.available) auxBtn.setAttribute('aria-pressed', orchLatched ? 'true' : 'false');
      } else {
        var isAuxSel = localSelAux === ak;
        if (isAuxSel) {
          auxBtn.classList.add('is-levitated');
          auxBtn.setAttribute('aria-pressed', 'true');
        } else {
          auxBtn.classList.remove('is-levitated');
          if (aSlot.available) auxBtn.setAttribute('aria-pressed', 'false');
        }
      }
    }
  }

  var hudSig = selectedZ + '|' + availabilityDomVersion + '|' + profile.id + '|' + (profile.isLight ? 'L' : 'D');
  if (hudSig !== lastDomHudSig) {
    lastDomHudSig = hudSig;
    hudChipByZ.forEach(function (chipObj, z) {
      var c = bentoUi.hudGemColorsForZ(z, profile);
      var isSel = z === selectedZ;
      var isAvailChip = availableByZ.has(z);
      setStyleVar(chipObj.dot, '--dot-bg', c.dot);
      setStyleVar(chipObj.dot, '--dot-glow', c.glow || c.ring);
      setStyleVar(chipObj.btn, '--chip-ring', c.ring);
      chipObj.btn.setAttribute('data-selected', isSel ? '1' : '0');
      chipObj.btn.setAttribute('data-available', isAvailChip ? '1' : '0');
      chipObj.btn.setAttribute('aria-pressed', isSel ? 'true' : 'false');
    });
  }

  var hGA = resolveGlobalAuxIndexFromLocal(hoveredAuxIndex);
  var eHA = hoveredAuxIndex !== null && isGlobalOrchToggleSlot(hGA, auxSlots[hoveredAuxIndex]) && orchLatched ? null : hoveredAuxIndex;
  var dk = (eHA !== null && auxSlots[eHA]) ? 'a' + auxSlots[eHA]._globalAuxIndex + ':' + (auxSlots[eHA].available ? 1 : 0)
    : (hoveredZ !== null && availableByZ.has(hoveredZ)) ? 'e' + hoveredZ
    : inspectedBlindZ !== null ? 'be' + inspectedBlindZ
    : (inspectedBlindAuxIndex !== null && auxSlots[inspectedBlindAuxIndex]) ? 'ba' + auxSlots[inspectedBlindAuxIndex]._globalAuxIndex
    : (blindFlashZ !== null && !availableByZ.has(blindFlashZ)) ? 'f' + blindFlashZ
    : (selectedGlobalAuxIndex !== null && effectiveAuxAll[selectedGlobalAuxIndex]) ? 'sa' + selectedGlobalAuxIndex
    : 'z' + resolveInspectedElementZ() + (hGA === 0 && orchLatched ? 'o' : '');
  var bk = dk + '|' + selectedZ + '|' + selectedGlobalAuxIndex + '|' + activeAuxPage + '|' + availabilityDomVersion + '|' + langCode + '|' + blindFlashZ + '|' + chromeSig + '|' + (muted ? 1 : 0) + (compactExpanded ? 1 : 0);
  var skipBento = Boolean(hoverOnly && bCache.p && bCache.k === bk);
  var payload = skipBento ? bCache.p : (bCache.k = bk, bCache.p = buildCurrentDeckPayload(langCode));
  var dInfo = payload.deckInfo, effortLayoutChanged = false;
  if (skipBento && dInfo) { dInfo.hoveredEffort = hoveredEffort; dInfo.pressedEffort = pressedEffort; dInfo.dragEffortProgress = dragEffortProgress; }
  if (!skipBento) {
  var committed = resolveCommittedTelemetrySpec(zh);
  var telemetry = hoverOnly ? (cachedHostTelemetry || { available: false, reason: 'offline' })
    : (cachedHostTelemetry = hostBridge.readHostContextTelemetry(doc, root, optsObj && optsObj.deferTelemetryDomScan ? { skipDomScan: true, anchorBtn: activeAnchorBtn } : { anchorBtn: activeAnchorBtn }));
  bentoUi.syncBentoTwinCardsDom(bentoRefs, {
    doc: doc, root: root, overlayEl: overlayEl, bSpec: payload.bentoSpec, committed: committed, telemetry: telemetry,
    lang: langCode, zh: zh, profile: profile, stageMode: stageMode, muted: muted, cardFlipped: cardFlipped,
    compactExpanded: compactExpanded, orchLatched: orchLatched, auxPage: activeAuxPage, auxPageCount: auxPageCount,
    handlers: bentoRefs ? bentoRefs._handlers : null,
  });
  var nextSrTitle = dInfo.blindFlash && dInfo.blindFlashBanner ? dInfo.blindFlashBanner : dInfo.title;
  var bannerSig = (dInfo.sessionBanner || '') + '|' + nextSrTitle + '|' + dInfo.chemLabel + '|' + dInfo.subtitle;
  if (bannerSig !== lastDomBannerSig) {
    lastDomBannerSig = bannerSig;
    uiRefs.bannerText.textContent = dInfo.sessionBanner || '';
    uiRefs.banner.setAttribute('data-show', dInfo.sessionBanner ? '1' : '0');
    uiRefs.srTitle.textContent = nextSrTitle; uiRefs.srChem.textContent = dInfo.chemLabel; uiRefs.srSub.textContent = dInfo.subtitle;
  }
  var effSig = (dInfo.isAuxModel ? 'aux:' + dInfo.globalAuxIndex : String(dInfo.z)) + ':' + (orchLatched ? 'orch' : 'solo') + '|' +
    dInfo.levels.map(function (l) { return l.effort + ':' + (l.active ? '1' : '0'); }).join(',');
  if (uiRefs.lastEffortSig !== effSig) {
    var prevEffCount = uiRefs.effortButtons.length;
    uiRefs.lastEffortSig = effSig;
    if (!Array.isArray(uiRefs.effortButtonPool)) uiRefs.effortButtonPool = [];
    if (!uiRefs.effortTargetInfo) uiRefs.effortTargetInfo = { isAuxModel: false, globalAuxIndex: null, z: null, effortTitle: '' };
    uiRefs.effortTargetInfo.isAuxModel = Boolean(dInfo.isAuxModel);
    uiRefs.effortTargetInfo.globalAuxIndex = dInfo.globalAuxIndex !== undefined ? dInfo.globalAuxIndex : null;
    uiRefs.effortTargetInfo.z = dInfo.z; uiRefs.effortTargetInfo.effortTitle = dInfo.effortTitle || '';
    var effPool = uiRefs.effortButtonPool; uiRefs.effortButtons.length = 0;
    for (var li = 0; li < dInfo.levels.length; li += 1) {
      var lvl = dInfo.levels[li], eBtn = effPool[li];
      if (!eBtn) {
        eBtn = mkEl(doc, 'button', 'ag-pp-hit-btn ag-pp-seg-btn', lvl.label); eBtn.type = 'button';
        (function (pooledBtn) {
          pooledBtn.addEventListener('focus', function () {
            var ef = pooledBtn.getAttribute('data-effort');
            if (ef && hoveredEffort !== ef) { hoveredEffort = ef; syncSceneAndDom(true, { hoverOnly: true, deferRender: true }); }
          });
          pooledBtn.addEventListener('blur', function () {
            var ef = pooledBtn.getAttribute('data-effort');
            if (ef && hoveredEffort === ef) { hoveredEffort = null; syncSceneAndDom(true, { hoverOnly: true, deferRender: true }); }
          });
          pooledBtn.addEventListener('click', function (ev) {
            ev.stopPropagation();
            if (hasPointerCoords(ev) && activeRenderer && typeof activeRenderer.pick === 'function') {
              var picked = activeRenderer.pick(ev.clientX, ev.clientY);
              if (picked) { dispatchPickedTarget(picked); return; }
            }
            var ef = pooledBtn.getAttribute('data-effort'); if (!ef) return;
            var tgt = uiRefs && uiRefs.effortTargetInfo ? uiRefs.effortTargetInfo : {};
            if (tgt.isAuxModel && tgt.globalAuxIndex !== null && tgt.globalAuxIndex !== undefined) handleAuxEffortSelect(tgt.globalAuxIndex, ef);
            else handleEffortSelect(ef, tgt.z);
          });
        })(eBtn);
        hitLayerEl.appendChild(eBtn); effPool.push(eBtn); effortLayoutChanged = true;
      }
      if (eBtn.textContent !== lvl.label) eBtn.textContent = lvl.label;
      if (eBtn.getAttribute('data-ag-pp-effort') !== lvl.effort) { eBtn.setAttribute('data-ag-pp-effort', lvl.effort); effortLayoutChanged = true; }
      if (eBtn.getAttribute('data-effort') !== lvl.effort) eBtn.setAttribute('data-effort', lvl.effort);
      var eAct = lvl.active ? '1' : '0';
      if (eBtn.getAttribute('data-active') !== eAct) { eBtn.setAttribute('data-active', eAct); eBtn.setAttribute('aria-pressed', lvl.active ? 'true' : 'false'); }
      var eAria = dInfo.effortTitle + ': ' + lvl.label;
      if (eBtn.getAttribute('aria-label') !== eAria) eBtn.setAttribute('aria-label', eAria);
      if (eBtn.hidden) { setStyleVar(eBtn, 'display', ''); eBtn.hidden = false; eBtn.removeAttribute('aria-hidden'); eBtn.removeAttribute('tabindex'); }
      uiRefs.effortButtons.push(eBtn);
    }
    for (var xi = dInfo.levels.length; xi < effPool.length; xi += 1) {
      var unusedBtn = effPool[xi];
      if (!unusedBtn.hidden) { setStyleVar(unusedBtn, 'display', 'none'); unusedBtn.hidden = true; unusedBtn.setAttribute('aria-hidden', 'true'); unusedBtn.setAttribute('tabindex', '-1'); }
      unusedBtn.setAttribute('data-active', '0'); unusedBtn.setAttribute('aria-pressed', 'false');
      unusedBtn.removeAttribute('data-ag-pp-effort'); unusedBtn.removeAttribute('data-effort');
    }
    if (uiRefs.effortButtons.length !== prevEffCount) effortLayoutChanged = true;
  }
  }

  var rotFlagNow = getChassisOrbitSafe().isRotated ? '1' : '0';
  var ctrlSig = langCode + '|' + (muted ? '1' : '0') + '|' + rotFlagNow;
  if (ctrlSig !== lastDomCtrlSig) {
    lastDomCtrlSig = ctrlSig;
    if (uiRefs.resetBtn) {
      uiRefs.resetBtn.setAttribute('aria-label', pk.resetTitle); uiRefs.resetBtn.title = pk.resetTitle;
      if (uiRefs.resetLabel) uiRefs.resetLabel.textContent = pk.resetLbl;
      uiRefs.lastRotatedFlag = rotFlagNow; uiRefs.resetBtn.setAttribute('data-rotated', rotFlagNow);
    }
    if (uiRefs.muteBtn) {
      var muteLbl = muted ? pk.muteOn : pk.muteOff;
      uiRefs.muteBtn.setAttribute('data-muted', muted ? '1' : '0'); uiRefs.muteBtn.setAttribute('aria-pressed', muted ? 'true' : 'false');
      uiRefs.muteBtn.setAttribute('aria-label', muteLbl); uiRefs.muteBtn.title = muteLbl;
    }
    if (uiRefs.closeBtn) { uiRefs.closeBtn.setAttribute('aria-label', pk.closeLbl); uiRefs.closeBtn.title = pk.closeLbl; }
  }

  var litTierCount = payload && payload.bentoSpec ? Number(payload.bentoSpec.litDots) || 2 : 2;
  var hardwareStatePayload = { muted: Boolean(muted), hoveredControl: hoveredBtn, pressedControl: pressedBtn, effortTier: Math.max(0, Math.min(3, litTierCount - 1)) };
  if (activeRenderer && typeof activeRenderer.setHardwareState === 'function') {
    var deferHw = Boolean(deferRender || typeof activeRenderer.setState === 'function');
    try { activeRenderer.setHardwareState(hardwareStatePayload, deferHw ? { deferRender: true } : undefined); } catch (e) {}
  }
  if (activeRenderer && typeof activeRenderer.setState === 'function') {
    try {
      var nextRendererState = {
        themeProfile: profile, stageMode: stageMode, paused: isHostPaused, orchLatched: Boolean(orchLatched),
        availableByZ: availableByZ, selectedZ: selectedZ, confirmSlamZ: confirmSlamZ, hoveredZ: hoveredZ,
        pressedZ: pressedZ, lockedShakeZ: lockedShakeZ, lockedShakeAuxIndex: lockedShakeAuxIndex,
        auxModels: auxSlots, auxPage: activeAuxPage, auxPageCount: auxPageCount, selectedAuxIndex: localSelAux,
        hoveredAuxIndex: hoveredAuxIndex, pressedAuxIndex: pressedAuxIndex, confirmSlamAuxIndex: confirmSlamAuxIndex,
        confirmSlamActive: Boolean(isConfirmClosing && (confirmSlamZ !== null || confirmSlamAuxIndex !== null)),
        deckInfo: dInfo, hardwareState: hardwareStatePayload,
        topControls: { muted: muted, hoveredBtn: hoveredBtn, pressedBtn: pressedBtn },
        reducedMotion: bentoUi.isReducedMotion(doc, root),
      };
      if (deferRender) activeRenderer.setState(nextRendererState, { deferRender: true });
      else activeRenderer.setState(nextRendererState);
    } catch (e2) {}
  }

  if (!isOrbitDragging) {
    if (!skipRectSync) {
      syncHitLayerRects(false);
    } else if (effortLayoutChanged && !hoverOnly) {
      syncEffortButtonRectsOnly();
    }
  }
}

function scheduleSettledRectSync() {
  if (!activeRenderer || isDestroyed || !overlayEl) return;
  scheduleTrackedTimer(function () {
    if (overlayEl && !isDestroyed && !isOrbitDragging) syncHitLayerRects(true);
  }, 180);
}
