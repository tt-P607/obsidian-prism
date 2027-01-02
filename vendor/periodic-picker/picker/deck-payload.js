/* ── Deck & Bento Payload Builder ──────────────────────────────────── */

function resolveInspectedElementZ() {
  if (hoveredZ !== null && availableByZ.has(hoveredZ)) return hoveredZ;
  if (inspectedBlindZ !== null) return inspectedBlindZ;
  if (blindFlashZ !== null && !availableByZ.has(blindFlashZ)) return blindFlashZ;
  if (selectedZ !== null) return selectedZ;
  if (availableEntries.length > 0) return availableEntries[0].slotZ;
  return 6;
}

function resolveCommittedCompareBaseline(zh) {
  if (
    selectedGlobalAuxIndex !== null &&
    effectiveAuxAll[selectedGlobalAuxIndex] &&
    effectiveAuxAll[selectedGlobalAuxIndex].available
  ) {
    var sAux = effectiveAuxAll[selectedGlobalAuxIndex];
    if (isGlobalOrchToggleSlot(selectedGlobalAuxIndex, sAux)) return null;
    var sAuxLvl = resolveLevelForAuxWithMemory(sAux, selectedGlobalAuxIndex, '');
    var sAuxEff = sAuxLvl ? sAuxLvl.effort : 'high';
    var auxBench = catalog.resolveBenchmarkMetrics(sAux.id, sAuxEff, zh, true);
    if (!auxBench || !auxBench.isKnownBenchmark) return null;
    return {
      kind: 'aux',
      key: selectedGlobalAuxIndex,
      shortTag: sAux.shortLabel || sAux.badgeCode || 'Aux',
      bench: auxBench,
    };
  }
  if (selectedZ !== null && availableByZ.has(selectedZ)) {
    var sEntry = availableByZ.get(selectedZ);
    var sSlot = SLOT_BY_Z.get(selectedZ);
    var sEff = activeEffortByZ.get(selectedZ) || '';
    if (!sEff) {
      var sDef = resolveLevelForElementWithMemory(sEntry, '');
      sEff = sDef ? sDef.effort : 'high';
    }
    var elBench = catalog.resolveBenchmarkMetrics(selectedZ, sEff, zh, true);
    if (!elBench || !elBench.isKnownBenchmark) return null;
    return {
      kind: 'element',
      key: selectedZ,
      shortTag: sSlot ? sSlot.numLabel + sSlot.symbol : String(selectedZ),
      bench: elBench,
    };
  }
  return null;
}

function resolveCommittedTelemetrySpec(zh) {
  if (
    selectedGlobalAuxIndex !== null &&
    effectiveAuxAll[selectedGlobalAuxIndex] &&
    effectiveAuxAll[selectedGlobalAuxIndex].available
  ) {
    var sAux = effectiveAuxAll[selectedGlobalAuxIndex];
    var isOrchAux = Boolean(orchLatched && selectedGlobalAuxIndex > 0);
    var sAuxLvl = resolveLevelForAuxWithMemory(sAux, selectedGlobalAuxIndex, '');
    var sAuxEff = sAuxLvl ? sAuxLvl.effort : 'high';
    var sAuxEffLabel = EFFORT_LABELS[sAuxEff] || 'High';
    return {
      accentHex: isOrchAux ? '#8B5CF6' : sAux.accentHex || '#3B82F6',
      secondaryHex: isOrchAux ? '#F5B942' : sAux.secondaryHex || sAux.accentHex || '#67E8F9',
      accentHexLight: isOrchAux ? '#6D28D9' : sAux.accentHexLight || sAux.accentHex || '#1D4ED8',
      secondaryHexLight: isOrchAux ? '#B45309' : sAux.secondaryHexLight || sAux.secondaryHex || sAux.accentHexLight || '#0284C7',
      glowRgba: isOrchAux ? 'rgba(139, 92, 246, 0.30)' : sAux.glowRgba || 'rgba(59, 130, 246, 0.26)',
      compactPillLabel: isOrchAux
        ? 'ORCH · ' + (sAux.shortLabel || 'Aux') + ' + 1H'
        : (sAux.shortLabel || 'Aux') + ' · ' + sAuxEffLabel,
      switchSpec: formatSwitchSpecText(
        sAuxEff,
        (sAux.shortLabel || 'Aux') + ' Switch',
        true,
        !sAux.levels || sAux.levels.length <= 1
      ),
      litDots: resolveEffortLitDots(sAuxEff, true),
      telemetrySeed: 20 + selectedGlobalAuxIndex * 3,
    };
  }
  var cz = selectedZ !== null && availableByZ.has(selectedZ) ? selectedZ : 6;
  var cEntry = availableByZ.get(cz) || null;
  var cProf = ELEMENT_SPEC_PROFILES[cz] || ELEMENT_SPEC_PROFILES[6] || ELEMENT_SPEC_PROFILES.fallback;
  var cEff = activeEffortByZ.get(cz) || '';
  if (!cEff && cEntry) {
    var cDef = resolveLevelForElementWithMemory(cEntry, '');
    cEff = cDef ? cDef.effort : 'high';
  }
  var isOrchMain = Boolean(orchLatched);
  var cSlotMeta = SLOT_BY_Z.get(cz) || ELEMENTS_90[5];
  var cTag = cSlotMeta ? String(cz) + cSlotMeta.symbol : '6C';
  var cEffLabel = EFFORT_LABELS[cEff || 'high'] || 'High';
  return {
    accentHex: isOrchMain ? '#8B5CF6' : cProf.accentHex,
    secondaryHex: isOrchMain ? '#F5B942' : cProf.secondaryHex || cProf.accentHex,
    accentHexLight: isOrchMain ? '#6D28D9' : cProf.accentHexLight || cProf.accentHex,
    secondaryHexLight: isOrchMain ? '#B45309' : cProf.secondaryHexLight || cProf.accentHexLight || cProf.accentHex,
    glowRgba: isOrchMain ? 'rgba(139, 92, 246, 0.28)' : cProf.glowRgba,
    compactPillLabel: isOrchMain ? 'ORCH · ' + cTag + ' + 1H' : cTag + ' · ' + cEffLabel,
    switchSpec: formatSwitchSpecText(
      cEff || 'high',
      zh ? cProf.switchSpecZh : cProf.switchSpecEn,
      Boolean(cEntry),
      cEntry && cEntry.levels ? cEntry.levels.length <= 1 : false
    ),
    litDots: resolveEffortLitDots(cEff || 'high', Boolean(cEntry)),
    telemetrySeed: cz,
  };
}

function resolveActivePlannerTopologyLabel() {
  if (selectedGlobalAuxIndex !== null && selectedGlobalAuxIndex > 0 && effectiveAuxAll[selectedGlobalAuxIndex]) {
    var aSlot = effectiveAuxAll[selectedGlobalAuxIndex];
    var aEff = activeEffortByGlobalAux.get(selectedGlobalAuxIndex) || 'high';
    return (aSlot.shortLabel || 'Opus') + ' ' + resolveEffortShortBadge(aEff);
  }
  var pz = selectedZ !== null ? selectedZ : 6;
  var pSlot = SLOT_BY_Z.get(pz);
  var pEff = activeEffortByZ.get(pz) || 'high';
  return (pSlot ? pSlot.numLabel + pSlot.symbol : '6C') + ' ' + resolveEffortShortBadge(pEff);
}

function resolveCurrentLang() {
  if (typeof bentoUi.resolveLocale === 'function') return bentoUi.resolveLocale(doc, root);
  return bentoUi.isZhLocale(doc, root) ? 'zh-CN' : 'en';
}

function buildCurrentDeckPayload(langOrZh) {
  var langCode = typeof langOrZh === 'string' ? langOrZh : (langOrZh ? 'zh-CN' : 'en');
  var zh = langCode === 'zh-CN' || langCode === 'zh-TW';
  var pk = getPpI18nPack(langCode);
  var p9 = i18n9Mod && typeof i18n9Mod.getPack === 'function' ? i18n9Mod.getPack(langCode) : null;
  var elZh = function (sl) { return langCode === 'zh-TW' && i18n9Mod && i18n9Mod.toZhTwElement ? i18n9Mod.toZhTwElement(sl.zh) : sl.zh; };
  var grpLbl = function (gKey, gInf) { return (p9 && p9.groups && p9.groups[gKey]) || (zh ? gInf.zh : gInf.en); };
  var effLbl = function (eff) { return (p9 && p9.eff && p9.eff[eff]) || EFFORT_LABELS[eff] || eff || pk.effDefault; };
  var currentSessionOpt = activeHostCtx && activeHostCtx.selectedModel;
  var currentParsed = catalog.parseElementModelLabel(currentSessionOpt);
  var sessionBanner = null;
  if (selectedZ === null && !orchLatched && currentSessionOpt && currentSessionOpt.label && !currentParsed) {
    var rawName = String(currentSessionOpt.label);
    sessionBanner = pk.sessPre + rawName + pk.sessSuf;
  }

  var runnerBench1H = orchLatched ? catalog.resolveBenchmarkMetrics(1, 'high', zh, true) : null;
  var activePlannerTopo = resolveActivePlannerTopologyLabel();

  var blindFlashSlot = blindFlashZ !== null ? SLOT_BY_Z.get(blindFlashZ) || null : null;
  var blindFlashBannerText = blindFlashSlot
    ? blindFlashSlot.numLabel + ' ' + blindFlashSlot.symbol + ' · ' + blindFlashSlot.name + ' · ' + blindFlashSlot.mass + ' · STANDBY'
    : '';

  /* Priority: 1) Hovered Aux -> 2) Hovered Element -> 3) Inspected Blind -> 4) Selected Aux -> 5) Selected/Default Element */
  var inspectAuxSlot = null;
  var inspectGlobalAuxIdx = null;
  var isHoverPreview = false;
  var hoveredGlobalAux = resolveGlobalAuxIndexFromLocal(hoveredAuxIndex);
  var effectiveHoverAuxLocal =
    hoveredAuxIndex !== null && isGlobalOrchToggleSlot(hoveredGlobalAux, auxSlots[hoveredAuxIndex]) && orchLatched
      ? null
      : hoveredAuxIndex;

  if (effectiveHoverAuxLocal !== null && auxSlots[effectiveHoverAuxLocal]) {
    inspectAuxSlot = auxSlots[effectiveHoverAuxLocal];
    inspectGlobalAuxIdx = inspectAuxSlot._globalAuxIndex;
    isHoverPreview = inspectGlobalAuxIdx !== selectedGlobalAuxIndex;
  } else if (hoveredZ !== null && availableByZ.has(hoveredZ)) {
    inspectAuxSlot = null;
    isHoverPreview = hoveredZ !== selectedZ;
  } else if (inspectedBlindZ !== null) {
    inspectAuxSlot = null;
    isHoverPreview = true;
  } else if (inspectedBlindAuxIndex !== null && auxSlots[inspectedBlindAuxIndex]) {
    inspectAuxSlot = auxSlots[inspectedBlindAuxIndex];
    inspectGlobalAuxIdx = inspectAuxSlot._globalAuxIndex;
    isHoverPreview = true;
  } else if (blindFlashZ !== null && !availableByZ.has(blindFlashZ)) {
    inspectAuxSlot = null;
    isHoverPreview = false;
  } else if (selectedGlobalAuxIndex !== null && effectiveAuxAll[selectedGlobalAuxIndex]) {
    inspectAuxSlot = effectiveAuxAll[selectedGlobalAuxIndex];
    inspectGlobalAuxIdx = selectedGlobalAuxIndex;
    isHoverPreview = false;
  }

  var baseline = !orchLatched && isHoverPreview ? resolveCommittedCompareBaseline(zh) : null;

  if (inspectAuxSlot) {
    var fullOrigAux =
      inspectGlobalAuxIdx !== null && inspectGlobalAuxIdx >= 0 ? fullAuxSlots[inspectGlobalAuxIdx] : inspectAuxSlot;
    var isNonPlannerAuxLocked = Boolean(
      orchLatched &&
        inspectGlobalAuxIdx !== null &&
        inspectGlobalAuxIdx > 0 &&
        fullOrigAux &&
        fullOrigAux.available &&
        !inspectAuxSlot.available
    );

    var activeAuxEff = '';
    if (inspectAuxSlot.available && inspectAuxSlot.levels && inspectAuxSlot.levels.length > 0) {
      var chosenAuxLvl = resolveLevelForAuxWithMemory(inspectAuxSlot, inspectGlobalAuxIdx, '');
      activeAuxEff = chosenAuxLvl ? chosenAuxLvl.effort : inspectAuxSlot.levels[0].effort;
    }
    var auxLevelsOut = [];
    if (inspectAuxSlot.available && Array.isArray(inspectAuxSlot.levels)) {
      for (var ai = 0; ai < inspectAuxSlot.levels.length; ai += 1) {
        var alv = inspectAuxSlot.levels[ai];
        auxLevelsOut.push({
          effort: alv.effort,
          label: alv.label,
          active: alv.effort === activeAuxEff,
          option: alv.option,
        });
      }
    }

    var isOrchTogglePreview = isGlobalOrchToggleSlot(inspectGlobalAuxIdx, inspectAuxSlot);
    var isOrchAuxPlanner = Boolean(orchLatched && !isOrchTogglePreview && inspectAuxSlot.available);
    var auxBenchKey = isOrchTogglePreview ? 6 : inspectAuxSlot.id;
    var auxBenchKnown = Boolean(inspectAuxSlot.available || isNonPlannerAuxLocked);
    var auxBench = catalog.resolveBenchmarkMetrics(auxBenchKey, activeAuxEff || 'high', zh, auxBenchKnown);
    var auxHasBench = Boolean(auxBench && auxBench.isKnownBenchmark);
    var useAuxCompare = Boolean(
      auxHasBench &&
        baseline &&
        inspectAuxSlot.available &&
        !isOrchTogglePreview &&
        !(baseline.kind === 'aux' && baseline.key === inspectGlobalAuxIdx)
    );
    var auxRowsWithDelta = auxHasBench
      ? (useAuxCompare ? attachCompareDeltas(auxBench.rows, baseline.bench) : auxBench.rows)
      : [];

    var auxDisplayTitle = isOrchAuxPlanner
      ? 'Orch · ' + inspectAuxSlot.title.replace(/^Claude\s+/i, '')
      : inspectAuxSlot.title;
    var auxOledBadge = isOrchAuxPlanner ? 'ORCH · ' + inspectAuxSlot.badgeCode : inspectAuxSlot.shortLabel;
    var auxCardBadge = isOrchAuxPlanner
      ? 'ORCH · ' + inspectAuxSlot.badgeCode + ' · DUAL-CORE'
      : inspectAuxSlot.badgeCode + ' · ' + inspectAuxSlot.roleTag;
    var auxStateText = isNonPlannerAuxLocked
      ? pk.nonPlanner
      : !inspectAuxSlot.available
      ? pk.reserved
      : isOrchTogglePreview
      ? pk.clickOrch
      : isHoverPreview
      ? pk.compare
      : pk.active;

    var auxSingle = auxLevelsOut.length <= 1;
    var auxKey9 = inspectAuxSlot.available ? inspectAuxSlot.id : (inspectAuxSlot.id && p9 && p9.auxTag && p9.auxTag[inspectAuxSlot.id] ? inspectAuxSlot.id : 'blind');
    var auxTag9 = (p9 && p9.auxTag && p9.auxTag[auxKey9]) || (zh ? inspectAuxSlot.taglineZh : inspectAuxSlot.taglineEn);
    var auxMicroTags = (p9 && p9.auxScenes && p9.auxScenes[auxKey9]) || (zh ? inspectAuxSlot.scenesZh : inspectAuxSlot.scenesEn);
    var auxOptRef = inspectAuxSlot.defaultOption || null;
    for (var aoi = 0; aoi < auxLevelsOut.length; aoi += 1) {
      if (auxLevelsOut[aoi] && auxLevelsOut[aoi].active && auxLevelsOut[aoi].option) {
        auxOptRef = auxLevelsOut[aoi].option;
        break;
      }
    }
    var auxModelId = (auxOptRef && (auxOptRef.modelId || auxOptRef.value)) || inspectAuxSlot.id || '';

    return {
      inspectKind: 'aux',
      auxSlot: inspectAuxSlot,
      globalAuxIndex: inspectGlobalAuxIdx,
      slot: null,
      availEntry: null,
      bentoSpec: {
        kind: 'aux',
        auxIndex: inspectGlobalAuxIdx,
        z: null,
        modelId: auxModelId,
        isKnownBenchmark: auxHasBench,
        badge: auxCardBadge,
        stateText: auxStateText,
        title: auxDisplayTitle,
        shortTag: inspectAuxSlot.shortLabel || inspectAuxSlot.badgeCode,
        microTags: Array.isArray(auxMicroTags) ? auxMicroTags.slice(0, 3) : [],
        tagline: isNonPlannerAuxLocked ? pk.notInOrch : auxTag9,
        scores: auxHasBench ? auxBench.ratios : null,
        benchRows: auxRowsWithDelta,
        compactText: auxBench ? auxBench.compactText : '',
        runnerRatios: auxHasBench && isOrchAuxPlanner && runnerBench1H && runnerBench1H.isKnownBenchmark ? runnerBench1H.ratios : null,
        compareRatios: useAuxCompare ? baseline.bench.ratios : null,
        compareTag: useAuxCompare ? baseline.shortTag : '',
        accentHex: isOrchAuxPlanner ? '#8B5CF6' : inspectAuxSlot.accentHex,
        secondaryHex: isOrchAuxPlanner ? '#F5B942' : inspectAuxSlot.secondaryHex || inspectAuxSlot.accentHex,
        accentHexLight: isOrchAuxPlanner ? '#6D28D9' : inspectAuxSlot.accentHexLight || inspectAuxSlot.accentHex,
        secondaryHexLight: isOrchAuxPlanner ? '#B45309' : inspectAuxSlot.secondaryHexLight || inspectAuxSlot.secondaryHex || inspectAuxSlot.accentHexLight,
        glowRgba: isOrchAuxPlanner ? 'rgba(139, 92, 246, 0.30)' : inspectAuxSlot.glowRgba,
        isAvailable: inspectAuxSlot.available,
        levels: auxLevelsOut,
        activeEffort: activeAuxEff,
        activeEffortLabel: effLbl(activeAuxEff),
        tierNote: isNonPlannerAuxLocked
          ? pk.tierNonPlanner
          : isOrchTogglePreview
          ? pk.tierOrchSwitch
          : formatAntigravTierNote(activeAuxEff, inspectAuxSlot.available, auxSingle, langCode, isOrchAuxPlanner),
        switchSpec: formatSwitchSpecText(activeAuxEff, inspectAuxSlot.shortLabel + ' Switch', inspectAuxSlot.available, auxSingle),
        litDots: resolveEffortLitDots(activeAuxEff, inspectAuxSlot.available),
        plannerTopoLabel: activePlannerTopo,
        telemetrySeed: 20 + Math.max(0, Number(inspectGlobalAuxIdx) || 0) * 3,
      },
      deckInfo: {
        z: 0,
        lang: langCode,
        isAuxModel: true,
        auxId: inspectAuxSlot.oledAuxId || inspectAuxSlot.id,
        auxSlotId: inspectAuxSlot.id,
        auxIndex: inspectAuxSlot.slotIndex,
        globalAuxIndex: inspectGlobalAuxIdx,
        orchLatched: isOrchAuxPlanner,
        orchUnsupported: isNonPlannerAuxLocked,
        badgeText: auxOledBadge,
        badgeCode: inspectAuxSlot.badgeCode,
        roleTag: inspectAuxSlot.roleTag,
        numLabel: inspectAuxSlot.badgeCode,
        groupCode: 'AUX',
        symbol: inspectAuxSlot.shortLabel,
        elementEn: inspectAuxSlot.title,
        mass: '512K',
        title: auxDisplayTitle,
        chemLabel: inspectAuxSlot.badgeCode + ' · ' + inspectAuxSlot.title,
        subtitle: auxTag9,
        sessionBanner: sessionBanner,
        blindFlash: Boolean(blindFlashBannerText && !isHoverPreview),
        blindFlashBanner: !isHoverPreview ? blindFlashBannerText : '',
        isAvailable: Boolean(inspectAuxSlot.available),
        unreleasedText: isNonPlannerAuxLocked
          ? pk.unrelNonPlanner
          : inspectAuxSlot.available
          ? ''
          : pk.unrelAuxBlind,
        effortTitle: pk.thinkMode,
        levels: auxLevelsOut,
        hoveredEffort: hoveredEffort,
        pressedEffort: pressedEffort,
        dragEffortProgress: dragEffortProgress,
      },
    };
  }

  var inspectZ = resolveInspectedElementZ();
  var slot = SLOT_BY_Z.get(inspectZ) || ELEMENTS_90[5];
  var availEntry = availableByZ.get(inspectZ) || null;
  var fullElemEntry = fullAvailableByZ.get(inspectZ) || null;
  var groupInfo = GROUP_META[slot.group] || GROUP_META.transition || { zh: '', en: '' };
  var elProf = ELEMENT_SPEC_PROFILES[slot.z] || ELEMENT_SPEC_PROFILES.fallback;
  var elK9 = p9 && p9.elTag && p9.elTag[String(slot.z)] ? String(slot.z) : 'fallback';
  var elTag9 = (p9 && p9.elTag && p9.elTag[elK9]) || (zh ? elProf.taglineZh : elProf.taglineEn);

  if (availEntry) {
    var lore = ELEMENT_LORE[slot.z];
    var subtitle = lore
      ? ((p9 && p9.elLore && p9.elLore[slot.z]) || (zh ? lore.zh : lore.en))
      : pk.grpPre + slot.col + pk.grpSuf + ' · ' + grpLbl(slot.group, groupInfo) + ' · ' + pk.elemSeriesSuf;

    var activeEff = selectedZ === slot.z ? activeEffortByZ.get(slot.z) || '' : '';
    if (!activeEff) {
      var defLvl = resolveLevelForElementWithMemory(availEntry, '');
      activeEff = defLvl ? defLvl.effort : '';
    }
    var levelsOut = [];
    var activeElOpt = availEntry.defaultOption || null;
    for (var li = 0; li < availEntry.levels.length; li += 1) {
      var lv = availEntry.levels[li];
      if (lv.effort === activeEff) activeElOpt = lv.option;
      levelsOut.push({
        effort: lv.effort,
        label: lv.label,
        active: lv.effort === activeEff,
        option: lv.option,
      });
    }

    var elBench = catalog.resolveBenchmarkMetrics(slot.z, activeEff, zh, true);
    var elHasBench = Boolean(elBench && elBench.isKnownBenchmark);
    var isOrchElemPlanner = Boolean(orchLatched);
    var useElemCompare = Boolean(elHasBench && baseline && !(baseline.kind === 'element' && baseline.key === slot.z));
    var elemRowsWithDelta = elHasBench
      ? (useElemCompare ? attachCompareDeltas(elBench.rows, baseline.bench) : elBench.rows)
      : [];
    var elemDisplayTitle = isOrchElemPlanner ? 'Orch · ' + (availEntry.name || slot.name) : availEntry.baseName;
    var elemOledBadge = isOrchElemPlanner ? 'ORCH · ' + slot.numLabel + slot.symbol : slot.numLabel + slot.symbol;
    var elemCardBadge = isOrchElemPlanner
      ? 'ORCH · ' + slot.numLabel + ' ' + slot.symbol + ' · +1H'
      : slot.numLabel + ' ' + slot.symbol + ' · ' + elProf.roleTag;
    var elMicroTags = (p9 && p9.elScenes && p9.elScenes[elK9]) || (zh ? elProf.scenesZh : elProf.scenesEn);

    return {
      inspectKind: 'element',
      auxSlot: null,
      globalAuxIndex: null,
      slot: slot,
      availEntry: availEntry,
      bentoSpec: {
        kind: 'element',
        auxIndex: null,
        z: slot.z,
        modelId: (activeElOpt && (activeElOpt.modelId || activeElOpt.value)) || '',
        isKnownBenchmark: elHasBench,
        badge: elemCardBadge,
        stateText:
          selectedZ === slot.z
            ? hoveredGlobalAux === 0 && orchLatched
              ? pk.orchLatched
              : pk.active
            : pk.compare,
        title: elemDisplayTitle,
        shortTag: slot.numLabel + slot.symbol,
        microTags: Array.isArray(elMicroTags) ? elMicroTags.slice(0, 3) : [],
        tagline: elTag9,
        scores: elHasBench ? elBench.ratios : null,
        benchRows: elemRowsWithDelta,
        compactText: elBench ? elBench.compactText : '',
        runnerRatios: elHasBench && isOrchElemPlanner && runnerBench1H && runnerBench1H.isKnownBenchmark ? runnerBench1H.ratios : null,
        compareRatios: useElemCompare ? baseline.bench.ratios : null,
        compareTag: useElemCompare ? baseline.shortTag : '',
        accentHex: isOrchElemPlanner ? '#8B5CF6' : elProf.accentHex,
        secondaryHex: isOrchElemPlanner ? '#F5B942' : elProf.secondaryHex || elProf.accentHex,
        accentHexLight: isOrchElemPlanner ? '#6D28D9' : elProf.accentHexLight || elProf.accentHex,
        secondaryHexLight: isOrchElemPlanner ? '#B45309' : elProf.secondaryHexLight || elProf.accentHexLight || elProf.accentHex,
        glowRgba: isOrchElemPlanner ? 'rgba(139, 92, 246, 0.28)' : elProf.glowRgba,
        isAvailable: true,
        levels: levelsOut,
        activeEffort: activeEff,
        activeEffortLabel: effLbl(activeEff),
        tierNote: formatAntigravTierNote(activeEff, true, levelsOut.length <= 1, langCode, isOrchElemPlanner),
        switchSpec: formatSwitchSpecText(activeEff, zh ? elProf.switchSpecZh : elProf.switchSpecEn, true, levelsOut.length <= 1),
        litDots: resolveEffortLitDots(activeEff, true),
        plannerTopoLabel: activePlannerTopo,
        telemetrySeed: slot.z,
      },
      deckInfo: {
        z: slot.z,
        lang: langCode,
        isAuxModel: false,
        orchLatched: isOrchElemPlanner,
        orchUnsupported: false,
        badgeText: elemOledBadge,
        roleTag: elProf.roleTag,
        numLabel: slot.numLabel,
        groupCode: 'G' + slot.col,
        symbol: slot.symbol,
        elementEn: availEntry.name || slot.name,
        mass: slot.mass,
        title: elemDisplayTitle,
        chemLabel: slot.numLabel + ' ' + slot.symbol + ' · ' + availEntry.name + (zh ? ' (' + elZh(slot) + ')' : ''),
        subtitle: subtitle,
        sessionBanner: sessionBanner,
        blindFlash: Boolean(blindFlashBannerText && !isHoverPreview),
        blindFlashBanner: !isHoverPreview ? blindFlashBannerText : '',
        isAvailable: true,
        unreleasedText: '',
        effortTitle: pk.thinkDepth,
        levels: levelsOut,
        hoveredEffort: hoveredEffort,
        pressedEffort: pressedEffort,
        dragEffortProgress: dragEffortProgress,
      },
    };
  }

  if (orchLatched && fullElemEntry) {
    var lockedElBench = catalog.resolveBenchmarkMetrics(slot.z, 'high', zh, true);
    var lockedHasBench = Boolean(lockedElBench && lockedElBench.isKnownBenchmark);
    return {
      inspectKind: 'blind-element',
      auxSlot: null,
      globalAuxIndex: null,
      slot: slot,
      availEntry: null,
      bentoSpec: {
        kind: 'blind-element',
        auxIndex: null,
        z: slot.z,
        isKnownBenchmark: lockedHasBench,
        badge: slot.numLabel + ' ' + slot.symbol + ' · NON-PLANNER',
        stateText: pk.nonPlanner,
        title: fullElemEntry.baseName,
        shortTag: slot.numLabel + slot.symbol,
        microTags: pk.orchLockedTags,
        tagline: slot.z === 1 ? pk.orch1HTagline : pk.notInOrch,
        scores: lockedHasBench ? lockedElBench.ratios : null,
        benchRows: lockedHasBench ? lockedElBench.rows : [],
        compactText: lockedHasBench ? lockedElBench.compactText : '',
        runnerRatios: null,
        compareRatios: null,
        compareTag: '',
        accentHex: elProf.accentHex,
        accentHexLight: elProf.accentHexLight || elProf.accentHex,
        glowRgba: elProf.glowRgba,
        isAvailable: false,
        levels: [],
        activeEffort: '',
        tierNote: pk.tierNonPlanner,
        switchSpec: '0.00U · Orch Locked',
        litDots: 0,
        plannerTopoLabel: activePlannerTopo,
        telemetrySeed: slot.z,
      },
      deckInfo: {
        z: slot.z,
        lang: langCode,
        isAuxModel: false,
        orchLatched: false,
        orchUnsupported: true,
        badgeText: slot.numLabel + slot.symbol,
        numLabel: slot.numLabel,
        groupCode: 'G' + slot.col,
        symbol: slot.symbol,
        elementEn: fullElemEntry.name || slot.name,
        mass: slot.mass,
        title: fullElemEntry.baseName,
        chemLabel: slot.numLabel + ' ' + slot.symbol + ' · ' + (fullElemEntry.name || slot.name),
        subtitle: elTag9,
        sessionBanner: sessionBanner,
        blindFlash: false,
        blindFlashBanner: '',
        isAvailable: false,
        unreleasedText: pk.unrelNonPlanner,
        effortTitle: pk.plannerStatus,
        levels: [],
        hoveredEffort: null,
        pressedEffort: null,
      },
    };
  }

  var isBlindFlashNow = Boolean(blindFlashZ === slot.z);
  var chemFlashStr = slot.numLabel + ' ' + slot.symbol + ' · ' + slot.name + ' · ' + slot.mass + ' · STANDBY';
  var unrelText = isBlindFlashNow
    ? chemFlashStr
    : fullAvailableEntries.length === 0
    ? pk.unrelNoModels
    : pk.unrelStandby;
  var blindBench = catalog.resolveBenchmarkMetrics(slot.z, '', zh, false);

  return {
    inspectKind: 'blind-element',
    auxSlot: null,
    globalAuxIndex: null,
    slot: slot,
    availEntry: null,
    bentoSpec: {
      kind: 'blind-element',
      auxIndex: null,
      z: slot.z,
      isKnownBenchmark: false,
      badge: slot.numLabel + ' ' + slot.symbol + ' · STANDBY',
      stateText: pk.standby,
      title: slot.numLabel + ' ' + slot.symbol + ' · ' + slot.name,
      shortTag: slot.numLabel + slot.symbol,
      microTags: [pk.grpPre + slot.col + pk.grpSuf, slot.mass + ' u', 'STANDBY'],
      tagline: pk.grpPre + slot.col + pk.grpSuf + ' · ' + grpLbl(slot.group, groupInfo) + ' · ' + pk.blindDescSuf,
      scores: null,
      benchRows: [],
      compactText: blindBench ? blindBench.compactText : '',
      runnerRatios: null,
      compareRatios: null,
      compareTag: '',
      accentHex: '#94A3B8',
      accentHexLight: '#475569',
      glowRgba: 'rgba(148, 163, 184, 0.22)',
      isAvailable: false,
      levels: [],
      activeEffort: '',
      tierNote: formatAntigravTierNote('', false, false, langCode, false),
      switchSpec: '0.00U · Matte PBT Standby',
      litDots: 0,
      plannerTopoLabel: activePlannerTopo,
      telemetrySeed: slot.z,
    },
    deckInfo: {
      z: slot.z,
      lang: langCode,
      isAuxModel: false,
      orchLatched: false,
      orchUnsupported: false,
      blindFlash: isBlindFlashNow,
      blindFlashBanner: isBlindFlashNow ? chemFlashStr : '',
      numLabel: slot.numLabel,
      groupCode: 'G' + slot.col,
      symbol: slot.symbol,
      elementEn: slot.name,
      mass: slot.mass,
      title: isBlindFlashNow
        ? slot.numLabel + ' ' + slot.symbol + ' · ' + slot.name
        : slot.numLabel + ' ' + slot.symbol + ' · ' + slot.name + ' — Standby',
      chemLabel: zh ? elZh(slot) : slot.name,
      subtitle: pk.grpPre + slot.col + pk.grpSuf + ' · ' + grpLbl(slot.group, groupInfo) + ' · ' + slot.mass + ' u · ' + pk.blindSubSuf,
      sessionBanner: sessionBanner,
      isAvailable: false,
      unreleasedText: unrelText,
      effortTitle: pk.elemStatus,
      levels: [],
      hoveredEffort: null,
      pressedEffort: null,
    },
  };
}
