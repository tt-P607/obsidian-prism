/* ── Orchestrator Registry & Availability Resolution ───────────────── */

function buildOrchestratorRegistry(hostCtx) {
  var allowedZSet = new Set();
  var allowedAuxIdSet = new Set();
  var plannerByZ = new Map();
  var plannerByAuxId = new Map();
  var hasExplicitWhitelist = Boolean(
    hostCtx && Array.isArray(hostCtx.orchestratorPlanners) && hostCtx.orchestratorPlanners.length > 0
  );
  var latchCapable = Boolean(
    !hostCtx ||
      Array.isArray(hostCtx.orchestratorPlanners) ||
      (hostCtx.orchestratorPick && typeof hostCtx.orchestratorPick === 'object') ||
      hostCtx.orchestratorPlannerIndex instanceof Map ||
      hostCtx.orchestratorDefaultPlanner
  );

  function recordPlannerOpt(rawOpt, forcedEffKey) {
    if (!rawOpt) return;
    var optObj = typeof rawOpt === 'string' ? { label: rawOpt, value: rawOpt } : rawOpt;
    if (!optObj || typeof optObj.label !== 'string' || !optObj.label.trim()) return;
    var parsedEl = catalog.parseElementModelLabel(optObj);
    if (parsedEl) {
      allowedZSet.add(parsedEl.slotZ);
      var effEl = forcedEffKey ? catalog.normalizeEnEffortWord(forcedEffKey) : parsedEl.effort || 'high';
      if (!EFFORT_LABELS[effEl]) effEl = 'high';
      var zMap = plannerByZ.get(parsedEl.slotZ);
      if (!zMap) {
        zMap = new Map();
        plannerByZ.set(parsedEl.slotZ, zMap);
      }
      if (!zMap.has(effEl)) zMap.set(effEl, optObj);
      return;
    }
    var clsAux = catalog.classifyNonElementOption(optObj, forcedEffKey);
    if (clsAux && clsAux.groupKey && clsAux.groupKey !== 'orchestrator') {
      allowedAuxIdSet.add(clsAux.groupKey);
      var effAux = clsAux.variantEffort || 'high';
      var aMap = plannerByAuxId.get(clsAux.groupKey);
      if (!aMap) {
        aMap = new Map();
        plannerByAuxId.set(clsAux.groupKey, aMap);
      }
      if (!aMap.has(effAux)) aMap.set(effAux, optObj);
    }
  }

  if (hasExplicitWhitelist) {
    for (var i = 0; i < hostCtx.orchestratorPlanners.length; i += 1) {
      recordPlannerOpt(hostCtx.orchestratorPlanners[i], '');
    }
  }
  if (hostCtx && hostCtx.orchestratorPlannerIndex instanceof Map) {
    hostCtx.orchestratorPlannerIndex.forEach(function (innerMap) {
      if (!(innerMap instanceof Map)) return;
      innerMap.forEach(function (opt, effKey) {
        recordPlannerOpt(opt, String(effKey || ''));
      });
    });
  }
  if (allowedZSet.size === 0 && allowedAuxIdSet.size === 0) {
    allowedZSet.add(10);
    allowedZSet.add(6);
    allowedZSet.add(18);
    allowedAuxIdSet.add('claude-opus');
  }
  return {
    latchCapable: latchCapable,
    allowedZSet: allowedZSet,
    allowedAuxIdSet: allowedAuxIdSet,
    plannerByZ: plannerByZ,
    plannerByAuxId: plannerByAuxId,
  };
}

function mergeOrderedLevelsWithPlannerMap(baseLevels, plannerMap) {
  var byEff = new Map();
  if (Array.isArray(baseLevels)) {
    for (var i = 0; i < baseLevels.length; i += 1) {
      var bl = baseLevels[i];
      if (bl && bl.effort) {
        byEff.set(bl.effort, {
          effort: bl.effort,
          label: bl.label,
          option: bl.option,
          modelOption: bl.modelOption || bl.option,
        });
      }
    }
  }
  if (plannerMap instanceof Map) {
    plannerMap.forEach(function (pOpt, effCode) {
      if (!byEff.has(effCode)) {
        byEff.set(effCode, {
          effort: effCode,
          label: EFFORT_LABELS[effCode] || effCode,
          option: pOpt,
          modelOption: pOpt,
        });
      }
    });
  }
  var out = [];
  for (var k = 0; k < EFFORT_ORDER.length; k += 1) {
    if (byEff.has(EFFORT_ORDER[k])) out.push(byEff.get(EFFORT_ORDER[k]));
  }
  byEff.forEach(function (lv, ek2) {
    if (EFFORT_ORDER.indexOf(ek2) === -1) out.push(lv);
  });
  if (out.length >= 2) {
    for (var m = 0; m < out.length; m += 1) {
      if (EFFORT_LABELS[out[m].effort]) out[m].label = EFFORT_LABELS[out[m].effort];
    }
  }
  return out;
}

function syncHitButtonsAvailabilityDom() {
  keyNodesByZ.forEach(function (btn, z) {
    var isAvailNow = availableByZ.has(z);
    btn.className = 'ag-pp-hit-btn ag-pp-key ' + (isAvailNow ? 'ag-pp-key-avail' : 'ag-pp-key-blind');
    if (z === selectedZ) btn.classList.add('is-levitated');
    btn.setAttribute('data-available', isAvailNow ? '1' : '0');
    if (isAvailNow) {
      btn.removeAttribute('tabindex');
      btn.removeAttribute('aria-disabled');
      btn.setAttribute('aria-pressed', z === selectedZ ? 'true' : 'false');
    } else {
      btn.setAttribute('tabindex', '-1');
      btn.setAttribute('aria-disabled', 'true');
      btn.removeAttribute('aria-pressed');
    }
  });
  var localSelAux = getLocalAuxIndex(selectedGlobalAuxIndex);
  for (var ai = 0; ai < auxKeyNodes.length; ai += 1) {
    var auxBtn = auxKeyNodes[ai];
    var aSlot = auxSlots[ai];
    if (!auxBtn || !aSlot) continue;
    var isAuxAvailNow = Boolean(aSlot.available);
    var isOrchBtn = isGlobalOrchToggleSlot(aSlot._globalAuxIndex, aSlot);
    auxBtn.className = 'ag-pp-hit-btn ag-pp-aux-key ' + (isAuxAvailNow ? 'ag-pp-key-avail' : 'ag-pp-key-blind');
    if (!isOrchBtn && localSelAux === ai) auxBtn.classList.add('is-levitated');
    auxBtn.setAttribute('data-aux-id', aSlot.id);
    auxBtn.setAttribute('data-available', isAuxAvailNow ? '1' : '0');
    auxBtn.setAttribute(
      'aria-label',
      isAuxAvailNow
        ? aSlot.title + ' (' + aSlot.badgeCode + ' ' + aSlot.shortLabel + ')'
        : aSlot.badgeCode + ' (Reserved Macro Key)'
    );
    if (isOrchBtn) {
      auxBtn.setAttribute('data-latched', orchLatched ? '1' : '0');
      auxBtn.setAttribute('aria-pressed', orchLatched ? 'true' : 'false');
    } else {
      auxBtn.removeAttribute('data-latched');
      if (isAuxAvailNow) auxBtn.setAttribute('aria-pressed', localSelAux === ai ? 'true' : 'false');
      else auxBtn.removeAttribute('aria-pressed');
    }
    if (isAuxAvailNow) {
      auxBtn.removeAttribute('tabindex');
      auxBtn.removeAttribute('aria-disabled');
    } else {
      auxBtn.setAttribute('tabindex', '-1');
      auxBtn.setAttribute('aria-disabled', 'true');
    }
  }
}

function recomputeEffectiveAvailability() {
  var reg = orchRegistry || buildOrchestratorRegistry(activeHostCtx);
  if (!orchLatched) {
    availableEntries = fullAvailableEntries.slice();
    availableByZ = new Map(fullAvailableByZ);
    effectiveAuxAll = [];
    for (var i = 0; i < fullAuxSlots.length; i += 1) {
      var src = fullAuxSlots[i];
      effectiveAuxAll.push(
        Object.assign({}, src, {
          available: Boolean(src.available),
          levels: Array.isArray(src.levels) ? src.levels.slice() : [],
        })
      );
    }
  } else {
    availableEntries = [];
    availableByZ = new Map();
    for (var e = 0; e < fullAvailableEntries.length; e += 1) {
      var elEntry = fullAvailableEntries[e];
      if (!reg.allowedZSet.has(elEntry.slotZ)) continue;
      var clonedEntry = Object.assign({}, elEntry, {
        levels: mergeOrderedLevelsWithPlannerMap(elEntry.levels, reg.plannerByZ.get(elEntry.slotZ)),
      });
      availableEntries.push(clonedEntry);
      availableByZ.set(elEntry.slotZ, clonedEntry);
    }
    effectiveAuxAll = [];
    for (var k = 0; k < fullAuxSlots.length; k += 1) {
      var aSrc = fullAuxSlots[k];
      if (k === 0 && aSrc.id === 'orchestrator') {
        effectiveAuxAll.push(Object.assign({}, aSrc, { available: Boolean(aSrc.available), levels: [] }));
      } else {
        var allowedInOrch = Boolean(aSrc.available && reg.allowedAuxIdSet.has(aSrc.id));
        effectiveAuxAll.push(
          Object.assign({}, aSrc, {
            available: allowedInOrch,
            levels: allowedInOrch
              ? mergeOrderedLevelsWithPlannerMap(aSrc.levels, reg.plannerByAuxId.get(aSrc.id))
              : Array.isArray(aSrc.levels)
              ? aSrc.levels.slice()
              : [],
          })
        );
      }
    }
  }
  rebuildAuxPageSlice();
  availabilityDomVersion += 1;
  lastDomSelectedZ = undefined;
  lastDomSelectedAuxLocal = undefined;
  lastDomHudSig = '';
  syncHitButtonsAvailabilityDom();
}

function resolvePlannerCandidateRef(candidate) {
  if (!candidate) return null;
  var optObj = typeof candidate === 'string' ? { label: candidate, value: candidate } : candidate;
  var parsedEl = catalog.parseElementModelLabel(optObj);
  if (parsedEl && availableByZ.has(parsedEl.slotZ)) {
    return { kind: 'element', z: parsedEl.slotZ, effort: parsedEl.effort || '' };
  }
  var clsAux = catalog.classifyNonElementOption(optObj, '');
  if (clsAux && clsAux.groupKey && clsAux.groupKey !== 'orchestrator') {
    for (var k = 1; k < effectiveAuxAll.length; k += 1) {
      if (effectiveAuxAll[k] && effectiveAuxAll[k].available && effectiveAuxAll[k].id === clsAux.groupKey) {
        return { kind: 'aux', globalAuxIndex: k, effort: clsAux.variantEffort || '' };
      }
    }
  }
  var rawText = typeof optObj.label === 'string' ? optObj.label : String(candidate || '');
  var parenM = /\(([^)]+)\)/.exec(rawText);
  if (parenM) {
    var innerHint = parenM[1].trim();
    var innerEl = catalog.parseElementModelLabel('Gemini ' + innerHint);
    if (innerEl && availableByZ.has(innerEl.slotZ)) {
      return { kind: 'element', z: innerEl.slotZ, effort: innerEl.effort || '' };
    }
    if (/opus/i.test(innerHint)) {
      for (var op = 1; op < effectiveAuxAll.length; op += 1) {
        if (effectiveAuxAll[op] && effectiveAuxAll[op].available && effectiveAuxAll[op].id === 'claude-opus') {
          return { kind: 'aux', globalAuxIndex: op, effort: '' };
        }
      }
    }
  }
  return null;
}

function ensureValidPlannerSelectedForOrch(preferredHint) {
  if (selectedZ !== null && availableByZ.has(selectedZ)) return;
  if (
    selectedGlobalAuxIndex !== null &&
    selectedGlobalAuxIndex > 0 &&
    effectiveAuxAll[selectedGlobalAuxIndex] &&
    effectiveAuxAll[selectedGlobalAuxIndex].available
  ) {
    return;
  }
  var hints = [
    preferredHint,
    activeHostCtx && activeHostCtx.orchestratorPick && activeHostCtx.orchestratorPick.model,
    activeHostCtx && activeHostCtx.orchestratorDefaultPlanner,
  ];
  for (var h = 0; h < hints.length; h += 1) {
    var ref = resolvePlannerCandidateRef(hints[h]);
    if (ref) {
      if (ref.kind === 'element') {
        selectedZ = ref.z;
        selectedGlobalAuxIndex = null;
        if (ref.effort) activeEffortByZ.set(ref.z, ref.effort);
        return;
      }
      if (ref.kind === 'aux') {
        selectedZ = null;
        selectedGlobalAuxIndex = ref.globalAuxIndex;
        if (ref.effort) activeEffortByGlobalAux.set(ref.globalAuxIndex, ref.effort);
        return;
      }
    }
  }
  var priorityZs = [10, 6, 18];
  for (var pz = 0; pz < priorityZs.length; pz += 1) {
    if (availableByZ.has(priorityZs[pz])) {
      selectedZ = priorityZs[pz];
      selectedGlobalAuxIndex = null;
      return;
    }
  }
  if (availableEntries.length > 0) {
    selectedZ = availableEntries[0].slotZ;
    selectedGlobalAuxIndex = null;
    return;
  }
  for (var ak = 1; ak < effectiveAuxAll.length; ak += 1) {
    if (effectiveAuxAll[ak] && effectiveAuxAll[ak].available) {
      selectedZ = null;
      selectedGlobalAuxIndex = ak;
      return;
    }
  }
}

function normalizeEffortCode(raw) {
  if (typeof hostBridge.normalizeEffortToken === 'function') {
    return hostBridge.normalizeEffortToken(raw);
  }
  var w = String(raw || '').trim().toLowerCase();
  if (w === 'extra' || w === 'extrahigh' || w === 'extra high') return 'xhigh';
  if (w === 'med') return 'medium';
  return w;
}

function resolveLevelForElementWithMemory(entry, explicitPreferred) {
  if (!entry || !entry.levels || !entry.levels.length) return null;
  var rememberedLocal = activeEffortByZ.get(entry.slotZ) || '';
  var rememberedShared =
    typeof hostBridge.getRememberedEffort === 'function'
      ? hostBridge.getRememberedEffort(root, doc, entry.baseName || entry.name, orchLatched)
      : '';
  return hostBridge.resolveLevelForElement(entry, explicitPreferred || '', rememberedLocal, rememberedShared);
}

function resolveLevelForAuxWithMemory(auxSlot, globalAuxIdx, explicitPreferred) {
  if (!auxSlot || !auxSlot.levels || !auxSlot.levels.length) return null;
  var rememberedLocal = activeEffortByGlobalAux.get(globalAuxIdx) || '';
  var rememberedShared =
    typeof hostBridge.getRememberedEffort === 'function'
      ? hostBridge.getRememberedEffort(root, doc, auxSlot.title || auxSlot.shortLabel, orchLatched)
      : '';
  return hostBridge.resolveLevelForAuxSlot(auxSlot, explicitPreferred || '', rememberedLocal, rememberedShared);
}

/* ── Session Context Signature & Live Host Sync ────────────────────── */

function computeSessionContextSignature(hostCtxObj, triggerBtn) {
  var convId =
    (hostCtxObj && (hostCtxObj.conversationId || hostCtxObj.cascadeId || hostCtxObj.threadId)) || '';
  var selOpt = hostCtxObj && hostCtxObj.selectedModel ? hostCtxObj.selectedModel : null;
  var activeModelKey = '';
  var activeEffort = '';
  var orchPlanner = '';

  if (selOpt) {
    var elP = catalog.parseElementModelLabel(selOpt);
    if (elP) {
      activeModelKey = 'el:' + elP.slotZ;
      activeEffort = elP.effort || '';
    } else {
      var cls = catalog.classifyNonElementOption(selOpt, '');
      if (cls && cls.groupKey === 'orchestrator') {
        activeModelKey = 'orch';
        var pickModel =
          (hostCtxObj && hostCtxObj.orchestratorPick && hostCtxObj.orchestratorPick.model) ||
          (hostCtxObj && hostCtxObj.orchestratorDefaultPlanner) ||
          null;
        if (pickModel) {
          var pEl = catalog.parseElementModelLabel(pickModel);
          if (pEl) {
            orchPlanner = 'el:' + pEl.slotZ;
            activeEffort = pEl.effort || '';
          } else {
            var pCls = catalog.classifyNonElementOption(pickModel, '');
            orchPlanner = pCls ? 'aux:' + pCls.groupKey : String(pickModel.modelId || pickModel.label || '');
            activeEffort = (pCls && pCls.variantEffort) || '';
          }
        } else {
          orchPlanner = String(selOpt.label || '');
        }
      } else if (cls) {
        activeModelKey = 'aux:' + cls.groupKey;
        activeEffort = cls.variantEffort || '';
      } else {
        activeModelKey = String(selOpt.modelId || selOpt.value || selOpt.label || '');
      }
    }
  } else if (triggerBtn) {
    activeModelKey = 'btn:' + hostBridge.readCleanButtonLabel(triggerBtn, false);
  }

  var modelSig = activeModelKey + '|' + activeEffort + '|' + orchPlanner;
  return {
    convId: String(convId),
    activeModelKey: activeModelKey,
    activeEffort: activeEffort,
    orchPlanner: orchPlanner,
    modelSig: modelSig,
    fullSig: String(convId) + '|' + modelSig,
  };
}

function syncHostWithActiveState() {
  var syncRes = hostBridge.syncHostWithActiveState({
    doc: doc,
    root: root,
    activeHostCtx: activeHostCtx,
    orchLatched: orchLatched,
    selectedZ: selectedZ,
    selectedAuxIndex: selectedGlobalAuxIndex,
    availableByZ: availableByZ,
    auxSlots: effectiveAuxAll,
    fullAuxSlots: fullAuxSlots,
    activeEffortByZ: activeEffortByZ,
    activeEffortByAux: activeEffortByGlobalAux,
    orchRegistry: orchRegistry,
    slotByZ: SLOT_BY_Z,
    activeCommittedElementZ: activeCommittedElementZ,
    activeCommittedAuxBadge: activeCommittedAuxBadge,
    anchorBtn: activeAnchorBtn,
    syncMiniKeycapBadges: syncMiniKeycapBadges,
    inferOrchCompactBadgeFromHost: inferOrchCompactBadgeFromHost,
  });
  if (syncRes) {
    activeCommittedElementZ = syncRes.activeCommittedElementZ;
    activeCommittedAuxBadge = syncRes.activeCommittedAuxBadge;
  }
  /* Keep session signature aligned with our own commit so local clicks never echo as external session switches */
  lastSessionSig = computeSessionContextSignature(activeHostCtx, activeAnchorBtn);
}
