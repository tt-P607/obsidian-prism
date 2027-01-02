(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module && typeof module.exports === 'object') module.exports = api;
  if (root && typeof root === 'object') root.__agPrismModelSync = api;
  if (typeof globalThis === 'object' && globalThis) globalThis.__agPrismModelSync = api;
  if (typeof window === 'object' && window) window.__agPrismModelSync = api;
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this, function () {
  'use strict';

  const PANE_SEL = '[data-tiling-pane],[data-testid="conversation-view"],[data-testid="agent-input-box"],[data-testid="composer"],.surface-composer-card,[data-ag-cs-conv-seat="1"]';
  const PANEL_ITEM_SEL = '[data-testid="model-selector-effort-group"],[data-testid="model-selector-item"],[data-testid="orchestrator-option"],.ces-ag-section';
  const SEAT_SEL = '.surface-composer-card,[data-testid="composer"],[data-ag-cs-conv-seat="1"],form';
  const isFn = (val) => typeof val === 'function';
  const getAttr = (el, key) => (el && isFn(el.getAttribute) ? el.getAttribute(key) : null);
  const dismissedSubStamp = typeof WeakMap === 'function' ? new WeakMap() : null;

  function isPanelOpenCandidate(el) {
    if (!el || el.isConnected === false || el.hidden === true) return false;
    if (el.hasAttribute?.('hidden') || el.hasAttribute?.('inert')) return false;
    const ariaHidden = getAttr(el, 'aria-hidden');
    if (ariaHidden === 'true' || getAttr(el, 'data-state') === 'closed') return false;
    if (el.style && (el.style.display === 'none' || el.style.visibility === 'hidden')) return false;
    if (isFn(el.getBoundingClientRect)) {
      try {
        const rect = el.getBoundingClientRect();
        if (rect && rect.width === 0 && rect.height === 0 && !String(el.textContent || '').trim()) return false;
      } catch {}
    }
    return true;
  }

  function findOpenPanel(doc, sel) {
    if (!doc) return null;
    const query = sel || '[data-testid="model-selector-panel"]';
    if (isFn(doc.querySelectorAll)) {
      const list = doc.querySelectorAll(query);
      let fallback = null;
      for (let i = list.length - 1; i >= 0; i -= 1) {
        const panel = list[i];
        if (!isPanelOpenCandidate(panel)) continue;
        if (!fallback) fallback = panel;
        if (panel.querySelector?.(PANEL_ITEM_SEL)) return panel;
      }
      if (fallback) return fallback;
    }
    const one = doc.querySelector?.(query) || null;
    return isPanelOpenCandidate(one) ? one : null;
  }

  function readScope(el, rdFiber, preCtx) {
    const ctx = preCtx !== undefined ? preCtx : el && isFn(rdFiber) ? rdFiber(el) : null;
    let cid = ctx?.conversationId ? String(ctx.conversationId).trim() : '';
    if (!cid && el?.closest) {
      const cidEl = el.closest('[data-cascade-id]');
      if (cidEl) cid = String(getAttr(cidEl, 'data-cascade-id') || '').trim();
    }
    const pane = el?.closest?.(PANE_SEL) || null;
    const setter = ctx?.unwrappedSetSelectedModel || ctx?.setCurrentModelConfigByLabel || null;
    return { ctx, cid, pane, setter };
  }

  function areLinkedTriggers(trigA, trigB, ctxA, ctxB, rdFiber) {
    if (!trigA || !trigB) return false;
    if (trigA === trigB) return true;
    const scopeA = readScope(trigA, rdFiber, ctxA);
    const scopeB = readScope(trigB, rdFiber, ctxB);
    if (scopeA.cid && scopeB.cid) return scopeA.cid === scopeB.cid;
    if (scopeA.cid || scopeB.cid) {
      if (scopeA.setter && scopeB.setter && scopeA.setter === scopeB.setter) return true;
      if (!scopeB.cid && !scopeB.pane && scopeA.pane?.contains?.(trigB)) return true;
      if (!scopeA.cid && !scopeA.pane && scopeB.pane?.contains?.(trigA)) return true;
      return false;
    }
    if (scopeA.setter && scopeB.setter) return scopeA.setter === scopeB.setter;
    if (scopeA.ctx?.setCurrentModelConfigByLabel && scopeA.ctx.setCurrentModelConfigByLabel === scopeB.ctx?.setCurrentModelConfigByLabel && !scopeA.ctx.hasConversationSelector && !scopeB.ctx?.hasConversationSelector) return true;
    if (scopeA.pane && scopeB.pane) return scopeA.pane === scopeB.pane;
    return Boolean(!scopeA.pane && !scopeB.pane);
  }

  function resolveActiveTrigger(doc, opts) {
    const allMain = opts.mainTrigs(doc);
    if (allMain.length === 1) return allMain[0];
    const tracked = opts.trackedTrigger;
    const trackedOk = Boolean(tracked && tracked.isConnected !== false && !opts.isSub(tracked) && opts.isVis(tracked));
    if (opts.openPanel) {
      if (trackedOk && opts.isExp(tracked)) return tracked;
      for (const btn of allMain) if (opts.isVis(btn) && opts.isExp(btn)) return btn;
      const panelScope = readScope(opts.openPanel, opts.rdFiber);
      if (trackedOk && (!panelScope.cid || readScope(tracked, opts.rdFiber).cid === panelScope.cid)) return tracked;
      const recTrig = opts.lastStateByDoc?.get(doc)?.trigger;
      if (recTrig && recTrig.isConnected !== false && !opts.isSub(recTrig) && opts.isVis(recTrig)) {
        if (!panelScope.cid || readScope(recTrig, opts.rdFiber).cid === panelScope.cid) return recTrig;
      }
      if (panelScope.cid) {
        for (const btn of allMain) if (opts.isVis(btn) && readScope(btn, opts.rdFiber).cid === panelScope.cid) return btn;
      }
    }
    if (trackedOk) return tracked;
    if (opts.trackedPane && opts.trackedPane.isConnected !== false && !opts.isSub(opts.trackedPane)) {
      const paneTrig = opts.findTrInNode(opts.trackedPane);
      if (paneTrig && opts.isVis(paneTrig)) return paneTrig;
    }
    return opts.findFallback(doc);
  }

  function syncTriggerBtnVisual(doc, btn, profile, ctx, hasOverride, helpers) {
    if (!btn || !profile) return;
    const count = profile.levels.length;
    const idx = profile.currentIndex;
    const isMax = !profile.locked && count > 1 && idx === count - 1 && !helpers.isOffLevel(profile.currentLabel);
    if (profile.isOrchestrator && profile.orchestratorTunable) {
      const brand = profile.isClaude ? 'claude' : 'gemini';
      if (getAttr(btn, 'data-ces-orch-b') !== brand) btn.setAttribute?.('data-ces-orch-b', brand);
    } else btn.removeAttribute?.('data-ces-orch-b');
    const outerSpan = !profile.isOrchestrator ? btn.querySelector?.('span.min-w-0') : null;
    if (outerSpan) {
      const effortSpan = outerSpan.querySelector("span.opacity-70, [data-ces-part='trigger-effort']");
      const firstNode = outerSpan.firstChild;
      let expBase = '', expEff = '', hasExp = false;
      if (!profile.locked && profile.baseName) {
        expBase = profile.baseName; expEff = ' ' + profile.currentLabel; hasExp = true;
      } else if (profile.locked) {
        const parsed = profile.modelOption && helpers.parseModelLabel(profile.modelOption.label);
        expBase = parsed ? parsed.base : profile.modelOption?.label || profile.baseName || '';
        expEff = parsed ? ' ' + parsed.effortLabel : ''; hasExp = true;
      }
      if (hasExp) {
        const normFull = (expBase + expEff).replace(/\s+/g, ' ').trim();
        const spanFull = String(outerSpan.textContent || '').replace(/\s+/g, ' ').trim();
        const baseMatch = !expBase || (firstNode?.nodeType === 3 && String(firstNode.nodeValue || '').trim() === expBase.trim());
        const effMatch = !effortSpan || helpers.sameEffTxt(effortSpan.textContent, expEff);
        const selMatch = !hasOverride && ctx?.selectedModel && ((baseMatch && effMatch) || spanFull === normFull);
        if (selMatch) { if (effortSpan) effortSpan.__cesLastText = expEff; }
        else {
          if (expBase && firstNode?.nodeType === 3 && firstNode.nodeValue !== expBase) firstNode.nodeValue = expBase;
          if (effortSpan) helpers.setEffTxt(effortSpan, expEff);
        }
      }
    }
    const trigLbl = profile.locked ? (profile.modelOption && helpers.parseModelLabel(profile.modelOption.label) ? profile.currentLabel : '') : profile.currentLabel;
    helpers.syncTriggerColor(doc, trigLbl, idx, count, isMax, false, Boolean(profile.isClaude), btn);
  }

  function findMatchingModelOpt(opts, targetOpt) {
    if (!Array.isArray(opts) || !targetOpt) return null;
    for (const opt of opts) {
      if (!opt) continue;
      if (opt === targetOpt || (targetOpt.label && opt.label === targetOpt.label)) return opt;
      if (targetOpt.modelId && opt.modelId === targetOpt.modelId && opt.value === targetOpt.value) return opt;
    }
    return null;
  }

  function suppressFocusOnTarget(target, fn) {
    if (!target || typeof target !== 'object') return fn();
    const hadOwn = Object.prototype.hasOwnProperty.call(target, 'focus');
    const desc = hadOwn ? Object.getOwnPropertyDescriptor(target, 'focus') : null;
    let patched = false;
    try { Object.defineProperty(target, 'focus', { value: () => {}, configurable: true, writable: true }); patched = true; }
    catch { try { target.focus = () => {}; patched = true; } catch {} }
    try { return fn(); }
    finally {
      if (patched) { try { if (hadOwn && desc) Object.defineProperty(target, 'focus', desc); else delete target.focus; } catch {} }
    }
  }
  function runWithoutEditorFocus(editor, fn, doc) {
    if (!editor || typeof editor !== 'object') return fn();
    const d = doc || editor.ownerDocument || null;
    const prevFocus = d?.activeElement || null;
    let stoleFocus = false;
    const onFocus = (ev) => { stoleFocus = true; ev?.stopPropagation?.(); try { editor.blur?.(); } catch {} };
    editor.addEventListener?.('focus', onFocus, true);
    const lex = typeof editor.__lexicalEditor === 'object' ? editor.__lexicalEditor : null;
    try {
      return suppressFocusOnTarget(editor, () => suppressFocusOnTarget(lex, () => {
        const res = fn();
        if (d?.activeElement === editor) { stoleFocus = true; try { editor.blur?.(); } catch {} }
        if (stoleFocus && prevFocus && prevFocus !== editor && prevFocus !== d?.body) {
          try { prevFocus.focus?.({ preventScroll: true }); } catch {}
        }
        return res;
      }));
    } finally {
      editor.removeEventListener?.('focus', onFocus, true);
    }
  }
  function commitPeerOpt(doc, peerCtx, opt, trig) {
    if (!peerCtx || !opt || !isFn(peerCtx.unwrappedSetSelectedModel)) return;
    try {
      const seat = trig?.closest?.('[data-testid="agent-input-box"],[data-testid="conversation-view"],[data-tiling-pane],.surface-composer-card');
      const editor = seat?.querySelector?.('[contenteditable="true"]') || doc?.querySelector?.('[contenteditable="true"]');
      runWithoutEditorFocus(editor, () => { peerCtx.unwrappedSetSelectedModel(opt); peerCtx.selectedModel = opt; }, doc);
    } catch {}
  }

  function syncAllVisibleTriggers(doc, primaryBtn, primaryCtx, primaryProfile, helpers) {
    if (primaryBtn && primaryProfile) {
      syncTriggerBtnVisual(doc, primaryBtn, primaryProfile, primaryCtx, helpers.hasOverride, helpers);
    }
    if (!doc) return;
    for (const btn of helpers.mainTrigs(doc)) {
      if (!btn || btn === primaryBtn || btn.isConnected === false || !helpers.isVis(btn)) continue;
      const btnCtx = helpers.rdFiber(btn);
      const linked = Boolean(primaryBtn && areLinkedTriggers(primaryBtn, btn, primaryCtx, btnCtx, helpers.rdFiber));
      if (linked && primaryProfile) {
        if (helpers.propagateOpt && btnCtx) {
          const sameSetter = primaryCtx?.unwrappedSetSelectedModel && primaryCtx.unwrappedSetSelectedModel === btnCtx.unwrappedSetSelectedModel;
          if (!sameSetter && btnCtx.selectedModel?.label !== helpers.propagateOpt.label) {
            const matched = findMatchingModelOpt(btnCtx.modelOptions, helpers.propagateOpt);
            if (matched) commitPeerOpt(doc, btnCtx, matched, btn);
          }
        }
        syncTriggerBtnVisual(doc, btn, primaryProfile, btnCtx || primaryCtx, Boolean(helpers.hasOverride || helpers.propagateOpt), helpers);
      } else if (btnCtx) {
        const btnProf = helpers.resolveProfile(btnCtx, btnCtx.selectedModel, helpers.curEffMap());
        if (btnProf) syncTriggerBtnVisual(doc, btn, btnProf, btnCtx, false, helpers);
      }
    }
  }

  function observeMultiSeats(doc, observer, obsCfg, sliderRoot, observedSet, mainTrigs) {
    if (!doc || !observer || !observedSet) return;
    observedSet.forEach((node) => { if (!node || node.isConnected === false) observedSet.delete(node); });
    const addNode = (node) => {
      if (!node || node === doc.body || node === doc.documentElement || node.isConnected === false) return;
      if (sliderRoot && (node === sliderRoot || sliderRoot.contains?.(node))) return;
      if (observedSet.has(node)) return;
      observedSet.add(node);
      try { observer.observe(node, obsCfg); } catch {}
    };
    for (const seat of doc.querySelectorAll?.(SEAT_SEL) || []) addNode(seat);
    for (const trig of isFn(mainTrigs) ? mainTrigs(doc) : []) addNode(trig?.closest?.(SEAT_SEL) || trig);
  }

  const clearInertNode = (node) => {
    if (node && isFn(node.removeAttribute) && (!node.hasAttribute || node.hasAttribute('data-base-ui-inert'))) {
      try { node.removeAttribute('data-base-ui-inert'); } catch {}
    }
  };

  function findPanelShell(doc, panel) {
    if (!panel) return null;
    const parent = panel.parentElement || panel.parentNode;
    if (parent && parent !== doc && parent !== doc.body && parent !== doc.documentElement) {
      if (parent.classList?.contains?.('agy-overlay') || getAttr(parent, 'role') === 'menu' || getAttr(parent, 'data-ag-cs-model-overlay') === '1') {
        return parent;
      }
    }
    const closest = panel.closest?.('.agy-overlay, [role="menu"]') || null;
    return closest && closest !== panel && closest !== doc.body && closest !== doc.documentElement ? closest : null;
  }

  function syncPanelShell(doc, panel, previous) {
    const shell = findPanelShell(doc, panel);
    const shellAttr = 'data-ces-panel-shell', hostAttr = 'data-ces-panel-host';
    if (previous && previous !== shell) { previous.removeAttribute(shellAttr); previous.removeAttribute(hostAttr); }
    if (!shell) return null;
    if (getAttr(shell, shellAttr) !== '1') shell.setAttribute(shellAttr, '1');
    // Only the primary overlay owns the Tailwind width, never a nested planner or a plain menu.
    const host = shell.classList?.contains('agy-overlay') && !shell.matches?.('[data-nested],[data-testid="context-menu-submenu-popup"],[data-ag-cs-model-submenu="1"],[data-ag-cs-orch-l2="1"],[data-ag-cs-orch-l3="1"]');
    if (host) { if (getAttr(shell, hostAttr) !== '1') shell.setAttribute(hostAttr, '1'); }
    else if (shell.hasAttribute?.(hostAttr)) shell.removeAttribute(hostAttr);
    return shell;
  }

  function hasVisibleNestedSubmenu(doc, panel, activeShell, opts) {
    if (!doc?.querySelectorAll) return false;
    const attrHp = opts?.attrHp || 'data-ces-hide-panel';
    const attrL3 = opts?.attrL3 || 'data-ag-cs-orch-l3';
    const isVis = isFn(opts?.isVis) ? opts.isVis : isPanelOpenCandidate;
    for (const menu of doc.querySelectorAll('[role="menu"]')) {
      if (!menu || menu === panel || menu === activeShell || menu.contains?.(panel)) continue;
      if (getAttr(menu, attrHp) === '1' || getAttr(menu, attrL3) === '1' || menu.closest?.('[' + attrHp + '="1"],[' + attrL3 + '="1"]')) continue;
      if (isVis(menu)) return true;
    }
    return false;
  }

  function releasePanelInertLock(doc, panel, activeShell, activeSection, opts) {
    if (!panel) return;
    if (hasVisibleNestedSubmenu(doc, panel, activeShell, opts)) { clearInertNode(activeSection); return; }
    const shell = activeShell || findPanelShell(doc, panel);
    if (shell?.style?.pointerEvents === 'none') try { shell.style.pointerEvents = ''; } catch {}
    if (panel.style?.pointerEvents === 'none') try { panel.style.pointerEvents = ''; } catch {}
    clearInertNode(shell);
    clearInertNode(panel);
    for (const node of panel.querySelectorAll?.('[data-base-ui-inert]') || []) clearInertNode(node);
  }

  function closeSubmenuStore(win, el, requireChildStore) {
    if (!el || el.isConnected === false) return false;
    const fiberKey = Object.keys(el).find((k) => k.startsWith('__reactFiber$') || k.startsWith('__reactInternalInstance$'));
    for (let fiber = fiberKey ? el[fiberKey] : null, depth = 0; fiber && depth < 18; depth += 1, fiber = fiber.return) {
      const props = fiber.memoizedProps;
      if (props && (props.modelOptions || isFn(props.setIsOpen))) break;
      const store = props?.value?.store || props?.store;
      if (store && isFn(store.setOpen)) {
        if (requireChildStore && !store.state?.floatingParentNodeId) break;
        try {
          const Ev = win?.Event || (typeof Event === 'function' ? Event : null);
          store.setOpen(false, { reason: 'none', event: Ev ? new Ev('none') : {}, cancel() {}, allowPropagation() {}, isCanceled: false, isPropagationAllowed: false });
          return true;
        } catch {}
        break;
      }
    }
    return false;
  }

  function dismissNestedSubmenu(win, subMenuEl, activePanel, activeShell) {
    if (!subMenuEl || subMenuEl.isConnected === false || subMenuEl === activePanel || subMenuEl === activeShell || subMenuEl.contains?.(activePanel) || getAttr(subMenuEl, 'role') !== 'menu') {
      return false;
    }
    if (dismissedSubStamp) {
      const nowAt = Date.now();
      if (nowAt - (dismissedSubStamp.get(subMenuEl) || 0) < 80) return false;
      dismissedSubStamp.set(subMenuEl, nowAt);
    }
    return closeSubmenuStore(win, subMenuEl, false);
  }

  function fireUsageEvents(win, node, ptrList, mouseList, opts) {
    if (!isFn(node?.dispatchEvent)) return;
    const PE = win?.PointerEvent || (typeof PointerEvent !== 'undefined' ? PointerEvent : null);
    const ME = win?.MouseEvent || (typeof MouseEvent !== 'undefined' ? MouseEvent : null);
    const EV = win?.Event || (typeof Event !== 'undefined' ? Event : null);
    if (isFn(PE)) {
      for (const [type, bubbles] of ptrList) node.dispatchEvent(new PE(type, { ...opts, bubbles, cancelable: true }));
    }
    if (isFn(ME)) {
      for (const [type, bubbles] of mouseList) {
        node.dispatchEvent(new ME(type, { clientX: opts.clientX, clientY: opts.clientY, relatedTarget: opts.relatedTarget, bubbles, cancelable: true }));
      }
    } else if (!isFn(PE) && isFn(EV) && ptrList.length) {
      node.dispatchEvent(new EV(ptrList[0][0], { bubbles: false, cancelable: true }));
    }
  }

  function createUsageHoverGuard(cfg) {
    const { panel, doc, win, getActivePanel, getActiveShell, isEffortGroup, onRelease, queueMicro, stopEv } = cfg;
    let hoverTimer = null, lateCancelTimer = null, hoverEl = null, openEl = null;
    let hoverReady = false, isSynthetic = false, docTracked = false;
    let openGraceUntil = 0, ghostKillUntil = 0;
    let lastX = 0, lastY = 0, lastPid = 1, lastPtype = 'mouse';
    const HOVER_DELAY_MS = 150, OPEN_GRACE_MS = 700, GHOST_KILL_MS = 550;
    const USAGE_RE = /View Usage|查看用量|\bUsage\b/;
    const USAGE_HEAD_RE = /^(?:View Usage|Usage$|查看用量)/;
    const ORCH_RE = /\bOrchestrator\b/i;
    const MODEL_RE = /Claude|Gemini|GPT/;
    const POP_TEXT_RE = /(?:\bUsage\b|用量)/;
    const POP_META_RE = /(?:limit|Reset|5h|Weekly|配额|重置)/i;
    const L2_SELF_SEL = '[data-ag-cs-orch-l2="1"],[data-testid="orchestrator-picker-row"],[data-ces-orch-row="1"]';
    const inGraceWindow = () => openGraceUntil > Date.now();

    const findUsageOnly = (target) => {
      if (!isFn(target?.closest)) return null;
      const byTid = target.closest('[data-testid="model-selector-view-usage"]');
      if (byTid && byTid !== panel && panel.contains(byTid)) return byTid;
      let item = target.closest('[role="menuitem"],.agy-overlay-item,button');
      if (!item) {
        const div = target.closest('div');
        const txt = div && div !== panel && panel.contains(div) ? (div.textContent || '').trim() : '';
        if (txt && USAGE_HEAD_RE.test(txt) && !MODEL_RE.test(txt)) item = div;
      }
      return item && item !== panel && panel.contains(item) && USAGE_RE.test((item.textContent || '').trim()) ? item : null;
    };

    const findAgentOnly = (target) => {
      if (!isFn(target?.closest)) return null;
      const byTid = target.closest('[data-testid="agent-selector-submenu"]');
      if (byTid && byTid !== panel && panel.contains(byTid)) return byTid;
      const item = target.closest('[role^="menuitem"][aria-haspopup="menu"]');
      if (item && item !== panel && panel.contains(item) && !isEffortGroup(item) && item.querySelector?.('[data-testid="agent-selector-label"]')) return item;
      return null;
    };

    const findOrchOnly = (target) => {
      if (!isFn(target?.closest) || target.closest(L2_SELF_SEL)) return null;
      const byTid = target.closest('[data-testid="model-selector-orchestrator"]');
      if (byTid && byTid !== panel && panel.contains(byTid)) return byTid;
      const item = target.closest('[role^="menuitem"][aria-haspopup="menu"]');
      if (item && item !== panel && panel.contains(item) && !isEffortGroup(item) && ORCH_RE.test((item.textContent || '').trim())) return item;
      return null;
    };

    const findUsageTrigger = (target) => findUsageOnly(target) || findAgentOnly(target) || findOrchOnly(target);
    const isUsageKind = (trig) => Boolean(trig && findUsageOnly(trig));
    const isAgentKind = (trig) => Boolean(trig && findAgentOnly(trig));
    const isDelayedKind = (trig) => isUsageKind(trig) || isAgentKind(trig);

    const findExpandedTrigger = () => {
      const sel = '[data-testid="model-selector-view-usage"],[data-testid="agent-selector-submenu"],[data-testid="model-selector-orchestrator"],[aria-haspopup="menu"][aria-expanded="true"]';
      for (const cand of panel.querySelectorAll?.(sel) || []) {
        if (!cand || cand === panel) continue;
        if ((getAttr(cand, 'aria-expanded') === 'true' || cand.hasAttribute?.('data-popup-open')) && findUsageTrigger(cand)) return cand;
      }
      return null;
    };

    const findUsagePopup = (trig) => {
      if (!doc) return null;
      const valid = (node) => {
        if (!node || node === panel || node.contains?.(panel) || (trig && node.contains?.(trig))) return false;
        if (node.isConnected === false || node.hidden === true) return false;
        if (getAttr(node, 'aria-hidden') === 'true' || getAttr(node, 'data-state') === 'closed') return false;
        const ownerPanel = node.closest?.('[data-testid="model-selector-panel"]');
        if (ownerPanel && ownerPanel !== panel) return false;
        return true;
      };
      const ctrl = getAttr(trig, 'aria-controls') || getAttr(trig?.querySelector?.('[aria-controls]'), 'aria-controls');
      const byId = ctrl && isFn(doc.getElementById) ? doc.getElementById(ctrl) : null;
      if (valid(byId)) return byId;
      const trigId = getAttr(trig, 'id');
      if (trigId) {
        for (const q of doc.querySelectorAll?.(`[aria-labelledby="${trigId}"]`) || []) {
          if (valid(q)) return q;
        }
      }
      if (trig && isAgentKind(trig)) {
        for (const ov of doc.querySelectorAll?.('[data-nested][role="menu"],.agy-overlay[data-side]') || []) {
          if (valid(ov) && ov.querySelector?.('[data-testid="agent-selector-option"]')) return ov;
        }
        return null;
      }
      if (trig && !isUsageKind(trig)) {
        for (const ov of doc.querySelectorAll?.('[data-ag-cs-orch-l2="1"],[data-nested][role="menu"],.agy-overlay[data-side]') || []) {
          if (!valid(ov)) continue;
          if (getAttr(ov, 'data-ag-cs-orch-l2') === '1' || ov.querySelector?.('[data-testid="orchestrator-picker-row"],[data-ces-orch-row="1"]')) return ov;
        }
        return null;
      }
      for (const q of doc.querySelectorAll?.('[data-testid="quota-progress-circle"]') || []) {
        const pop = q?.closest?.('.agy-overlay,[role="menu"],[role="dialog"],[data-side],[data-radix-popper-content-wrapper]');
        if (valid(pop)) return pop;
      }
      for (const ov of doc.querySelectorAll?.('[data-nested][role="menu"],.agy-overlay[data-side]') || []) {
        if (!valid(ov)) continue;
        const txt = String(ov.textContent || '');
        if (POP_TEXT_RE.test(txt) && POP_META_RE.test(txt)) return ov;
      }
      return null;
    };

    const isPopupOpen = (trig, pop) => Boolean(pop || getAttr(trig, 'aria-expanded') === 'true' || trig?.hasAttribute?.('data-popup-open'));

    const inUsageZone = (cx, cy, tr, pr, onSiblingRow) => {
      if (!Number.isFinite(cx) || !Number.isFinite(cy)) return false;
      const inBox = (r, pad) => Boolean(r && r.width > 0 && r.height > 0 && cx >= r.left - pad && cx <= r.right + pad && cy >= r.top - pad && cy <= r.bottom + pad);
      if (onSiblingRow) return inBox(pr, 4);
      if (inBox(tr, 5) || inBox(pr, 8)) return true;
      if (!tr || !pr || !(tr.width > 0 && tr.height > 0 && pr.width > 0 && pr.height > 0)) return false;
      const lx = Math.min(tr.left, pr.left) - 10, rx = Math.max(tr.right, pr.right) + 10;
      const ty = Math.min(tr.top, pr.top) - 10, by = Math.max(tr.bottom, pr.bottom) + 10;
      const inGap = (a, b, s0, s1, v, c) => a <= b && b - a <= 40 && c >= s0 && c <= s1 && v >= a - 6 && v <= b + 6;
      return (
        inGap(pr.bottom, tr.top, lx, rx, cy, cx) ||
        inGap(tr.bottom, pr.top, lx, rx, cy, cx) ||
        inGap(pr.right, tr.left, ty, by, cx, cy) ||
        inGap(tr.right, pr.left, ty, by, cx, cy)
      );
    };

    const isInsideUsage = (ev, trig, pop, rel) => {
      const node = rel !== undefined ? rel : ev?.target;
      if (node && (trig.contains?.(node) || pop?.contains?.(node))) return true;
      const onSiblingRow = Boolean(node && isEffortGroup(node));
      return inUsageZone(ev?.clientX, ev?.clientY, trig.getBoundingClientRect?.(), pop?.getBoundingClientRect?.(), onSiblingRow);
    };

    const resolveActiveTrigger = () => (openEl && openEl.isConnected !== false ? openEl : findExpandedTrigger());

    let hoverSeq = 0;
    const clearHover = () => { if (hoverTimer) { clearTimeout(hoverTimer); hoverTimer = null; hoverEl = null; } };
    const clearTimers = () => {
      hoverSeq += 1;
      clearHover();
      if (lateCancelTimer) { clearTimeout(lateCancelTimer); lateCancelTimer = null; }
    };

    const setDocTrack = (on) => {
      if (on === docTracked || !doc) return;
      const method = on ? 'addEventListener' : 'removeEventListener';
      if (!isFn(doc[method])) return;
      docTracked = on;
      try {
        for (const ev of ['pointermove', 'mousemove']) doc[method](ev, onDocMove, true);
        doc[method]('pointerdown', onDocDown, true);
        for (const ev of ['pointerleave', 'mouseleave', 'mouseout']) doc[method](ev, onDocLeave, true);
        if (isFn(win?.[method])) win[method]('blur', onWinBlur);
      } catch { if (on) docTracked = false; }
    };

    const reset = () => { clearTimers(); setDocTrack(false); hoverReady = false; openEl = null; openGraceUntil = 0; };
    const closeUsage = (trig, ev, relTarget, forceCancel) => {
      const targetTrig = trig || openEl || hoverEl || findExpandedTrigger(), hadGrace = inGraceWindow();
      reset();
      if (!targetTrig) return;
      const pop = findUsagePopup(targetTrig), openNow = isPopupOpen(targetTrig, pop);
      if (!openNow && !forceCancel && !hadGrace) return;
      const pendingOpen = !openNow && (forceCancel || hadGrace);
      ghostKillUntil = pendingOpen ? Date.now() + GHOST_KILL_MS : 0;
      const closedViaStore = Boolean((pop && dismissNestedSubmenu(win, pop, getActivePanel(), getActiveShell())) || closeSubmenuStore(win, targetTrig, true));
      if (closedViaStore && isFn(queueMicro) && isFn(onRelease)) queueMicro(onRelease);
      const evOpts = { pointerId: ev?.pointerId || 1, pointerType: ev?.pointerType || 'mouse', clientX: Number.isFinite(ev?.clientX) ? ev.clientX : -9999, clientY: Number.isFinite(ev?.clientY) ? ev.clientY : -9999, relatedTarget: relTarget || ev?.target || doc?.body || null };
      isSynthetic = true;
      try {
        const pLeave = [['pointerout', true], ['pointerleave', false]], mLeave = [['mouseout', true], ['mouseleave', false]];
        fireUsageEvents(win, targetTrig, pLeave, mLeave, evOpts);
        if (pop && !closedViaStore) fireUsageEvents(win, pop, pLeave, mLeave, evOpts);
        if (!closedViaStore && doc?.dispatchEvent) fireUsageEvents(win, doc, [['pointermove', true]], [['mousemove', true]], evOpts);
      } catch {} finally { isSynthetic = false; }
      if (pendingOpen) {
        lateCancelTimer = setTimeout(() => {
          lateCancelTimer = null;
          if (!ghostKillUntil || Date.now() > ghostKillUntil) return;
          const ghostTrig = findExpandedTrigger() || targetTrig, ghostPop = findUsagePopup(ghostTrig);
          if (isPopupOpen(ghostTrig, ghostPop)) closeUsage(ghostTrig, ev, relTarget, false);
        }, 200);
      }
    };
    const liveTrig = (resetMissing) => {
      if (isSynthetic) return null;
      const t = resolveActiveTrigger();
      if (!t || t.isConnected === false || panel.isConnected === false) { if (t || resetMissing) reset(); return null; }
      return t;
    };
    function onDocMove(ev) {
      const activeTrig = liveTrig(true);
      if (!activeTrig) return;
      const pop = findUsagePopup(activeTrig), openNow = isPopupOpen(activeTrig, pop), inGrace = inGraceWindow();
      if (openNow) openGraceUntil = 0;
      else if (!inGrace) return reset();
      if (!isInsideUsage(ev, activeTrig, pop)) closeUsage(activeTrig, ev, undefined, inGrace && !openNow);
    }
    function onDocDown(ev) {
      const activeTrig = liveTrig(true);
      if (!activeTrig) return;
      const pop = findUsagePopup(activeTrig), tg = ev?.target;
      if (!tg || (!activeTrig.contains?.(tg) && !pop?.contains?.(tg))) closeUsage(activeTrig, ev, tg, inGraceWindow());
    }
    function onDocLeave(ev) {
      const activeTrig = liveTrig(false), rel = ev?.relatedTarget;
      if (activeTrig && (!rel || rel.tagName === 'IFRAME')) closeUsage(activeTrig, ev, null, inGraceWindow());
    }
    function onWinBlur(ev) { const activeTrig = liveTrig(false); if (activeTrig) closeUsage(activeTrig, ev, null, inGraceWindow()); }
    const emitUsage = (trig, cx, cy, pid, ptype) => {
      if (!trig || panel.isConnected === false || trig.isConnected === false || !panel.contains(trig)) return;
      if (lateCancelTimer) { clearTimeout(lateCancelTimer); lateCancelTimer = null; }
      ghostKillUntil = 0; hoverReady = true; openEl = trig; openGraceUntil = Date.now() + OPEN_GRACE_MS;
      setDocTrack(true); isSynthetic = true;
      try {
        fireUsageEvents(win, trig, [['pointerenter', false], ['pointerover', true], ['pointermove', true]], [['mouseenter', false], ['mouseover', true], ['mousemove', true]], { pointerId: pid, pointerType: ptype, clientX: cx, clientY: cy });
      } catch {} finally { isSynthetic = false; }
    };
    const dismissIfOutside = (ev, rel) => {
      clearHover();
      const activeTrig = resolveActiveTrigger();
      if (activeTrig && !isInsideUsage(ev, activeTrig, findUsagePopup(activeTrig), rel)) closeUsage(activeTrig, ev, rel, inGraceWindow());
    };
    const armTrigger = (trig, ev, forceGrace) => {
      const prevOpen = resolveActiveTrigger();
      if (prevOpen && prevOpen !== trig) closeUsage(prevOpen, ev, trig, inGraceWindow());
      else clearTimers();
      ghostKillUntil = 0; openEl = trig; hoverReady = true;
      if (forceGrace || !isPopupOpen(trig, findUsagePopup(trig))) openGraceUntil = Date.now() + OPEN_GRACE_MS;
      setDocTrack(true);
    };

    const clearParentHighlight = (item) => {
      const fk = item && Object.keys(item).find((k) => k.startsWith('__reactFiber$') || k.startsWith('__reactInternalInstance$'));
      for (let f = fk ? item[fk] : null, d = 0; f && d < 24; d += 1, f = f.return) {
        const st = f.memoizedProps?.value?.parentMenu || f.memoizedProps?.value?.store;
        if (st && !st.state?.floatingParentNodeId && isFn(st.set)) {
          if (st.state?.activeIndex != null) { try { st.set('activeIndex', null); } catch {} }
          return;
        }
      }
    };

    const clearStaleItemFocus = (target, moveOnly, footerOnly) => {
      const sec = !footerOnly && isFn(target?.closest) ? target.closest('.ces-ag-section') : null;
      if (!footerOnly && (!sec || !panel.contains(sec))) return;
      const ae = doc?.activeElement;
      const staleFocus = ae && panel.contains(ae) && (!sec || (ae !== sec && !sec.contains(ae))) && (footerOnly ? Boolean(findUsageTrigger(ae)) : Boolean(findUsageTrigger(ae) || ae.closest?.('[role^="menuitem"]')));
      if (staleFocus) {
        const focusHost = (sec || panel).querySelector?.('.ces-root') || getActiveShell?.() || null;
        if (focusHost && focusHost !== ae && isFn(focusHost.focus)) { try { focusHost.focus({ preventScroll: true }); } catch {} }
      }
      if (moveOnly) return;
      const hl = panel.querySelector?.('[data-highlighted]');
      if (hl && (!sec || !sec.contains(hl)) && (!footerOnly || findUsageTrigger(hl))) clearParentHighlight(hl);
    };

    const onEnter = (ev) => {
      if (isSynthetic) return;
      if (isEffortGroup(ev.target)) { dismissIfOutside(ev); clearStaleItemFocus(ev.target, false, true); stopEv(ev); return; }
      const trig = findUsageTrigger(ev.target);
      if (!trig) { dismissIfOutside(ev); clearStaleItemFocus(ev.target, false); return; }
      if (!isDelayedKind(trig)) { armTrigger(trig, ev, false); return; }
      if ((hoverReady || hoverTimer) && (hoverEl === trig || openEl === trig)) {
        lastX = ev.clientX; lastY = ev.clientY;
        if (!hoverReady) stopEv(ev);
        return;
      }
      stopEv(ev);
      const prevOpen = resolveActiveTrigger();
      if (prevOpen && prevOpen !== trig) closeUsage(prevOpen, ev, trig, inGraceWindow());
      else reset();
      ghostKillUntil = 0; hoverEl = trig;
      lastX = ev.clientX; lastY = ev.clientY; lastPid = ev.pointerId || 1; lastPtype = ev.pointerType || 'mouse';
      const seq = ++hoverSeq;
      hoverTimer = setTimeout(() => { hoverTimer = null; if (seq === hoverSeq) emitUsage(trig, lastX, lastY, lastPid, lastPtype); }, HOVER_DELAY_MS);
    };

    const onOver = (ev) => {
      if (isSynthetic) return;
      if (isEffortGroup(ev.target)) { dismissIfOutside(ev); clearStaleItemFocus(ev.target, false, true); stopEv(ev); return; }
      const trig = findUsageTrigger(ev.target);
      if (!trig) { dismissIfOutside(ev); clearStaleItemFocus(ev.target, false); return; }
      if (!isDelayedKind(trig)) { if (openEl !== trig) onEnter(ev); return; }
      if (!hoverReady) {
        if (!hoverTimer || hoverEl !== trig) onEnter(ev);
        else { lastX = ev.clientX; lastY = ev.clientY; stopEv(ev); }
      }
    };

    const onOut = (ev) => {
      if (isSynthetic) return;
      const trig = findUsageTrigger(ev.target);
      if (!trig || (ev.relatedTarget && trig.contains?.(ev.relatedTarget))) return;
      if (hoverTimer) { clearHover(); return; }
      const activeTrig = openEl === trig ? trig : resolveActiveTrigger();
      if (activeTrig === trig && !isInsideUsage(ev, trig, findUsagePopup(trig), ev.relatedTarget)) {
        closeUsage(trig, ev, ev.relatedTarget, inGraceWindow());
      }
    };

    const onMove = (ev) => {
      if (isSynthetic) return;
      if (isEffortGroup(ev.target)) { dismissIfOutside(ev); stopEv(ev); return; }
      const trig = findUsageTrigger(ev.target);
      if (trig) {
        if (!isDelayedKind(trig)) { if (openEl !== trig) onEnter(ev); return; }
        lastX = ev.clientX; lastY = ev.clientY;
        if (!hoverReady) stopEv(ev);
        return;
      }
      dismissIfOutside(ev);
      clearStaleItemFocus(ev.target, true);
    };

    const onLeave = (ev) => {
      if (!isSynthetic && (!ev.relatedTarget || !panel.contains(ev.relatedTarget))) dismissIfOutside(ev, ev.relatedTarget);
    };

    const onPointerDown = (ev) => {
      const trig = findUsageTrigger(ev.target);
      if (trig && !hoverReady) {
        clearHover();
        if (isDelayedKind(trig)) {
          hoverEl = trig;
          emitUsage(trig, ev.clientX, ev.clientY, ev.pointerId || 1, ev.pointerType || 'mouse');
        }
      } else {
        if (!trig) clearHover();
        const activeTrig = resolveActiveTrigger();
        if (activeTrig && !trig) {
          const pop = findUsagePopup(activeTrig);
          if (!pop || !pop.contains?.(ev.target)) closeUsage(activeTrig, ev, ev.target, inGraceWindow());
        }
        if (!trig) clearStaleItemFocus(ev.target, false, !ev?.target?.closest?.('.ces-ag-section'));
      }
    };

    const onKeyDown = (ev) => {
      const trig = findUsageTrigger(ev.target);
      if (trig && (ev.key === 'Enter' || ev.key === ' ' || ev.key === 'ArrowRight')) {
        armTrigger(trig, ev, true);
      }
    };

    const syncOpen = () => {
      const activeTrig = resolveActiveTrigger();
      const pop = activeTrig ? findUsagePopup(activeTrig) : null;
      if (activeTrig && isPopupOpen(activeTrig, pop)) {
        if (ghostKillUntil && Date.now() <= ghostKillUntil) {
          ghostKillUntil = 0;
          closeUsage(activeTrig, null, null, false);
          return;
        }
        ghostKillUntil = 0;
        openEl = activeTrig;
        hoverReady = true;
        openGraceUntil = 0;
        setDocTrack(true);
      } else if (openEl && Date.now() >= openGraceUntil) {
        reset();
      }
    };
    return { onEnter, onOver, onOut, onMove, onLeave, onPointerDown, onKeyDown, syncOpen, reset, destroy: reset };
  }
  const orchTintMap = typeof WeakMap === 'function' ? new WeakMap() : null;
  const originalTint = new WeakMap();
  const rememberTint = (el) => {
    if (originalTint.has(el)) return;
    const { color, opacity, fontWeight } = el.style;
    originalTint.set(el, { color, opacity, fontWeight, marker: getAttr(el, 'data-ces-part') });
  };
  const setEffStyle = (el, col) => {
    const st = el?.style;
    if (!st) return;
    const op = col ? '1' : '', fw = col ? '600' : '';
    if (st.color !== col) st.color = col;
    if (st.opacity !== op) st.opacity = op;
    if (st.fontWeight !== fw) st.fontWeight = fw;
  };
  const dropOrchL1 = (doc, prev) => {
    if (!prev) return;
    if (prev.text.nodeValue === prev.base) prev.text.nodeValue = prev.full;
    prev.badge.remove();
    orchTintMap?.delete(doc);
  };
  const clearOrchTint = (doc) => {
    dropOrchL1(doc, doc && orchTintMap?.get(doc));
    for (const b of doc?.querySelectorAll?.('[data-ces-part="orch-effort"]') || []) b.remove();
    for (const sp of doc?.querySelectorAll?.('[data-ces-part="orch-l2-effort"]') || []) {
      const old = originalTint.get(sp);
      if (!old) continue;
      for (const key of ['color', 'opacity', 'fontWeight']) if (sp.style[key] === old.applied[key]) sp.style[key] = old[key] || '';
      if (old.marker == null) sp.removeAttribute?.('data-ces-part'); else sp.setAttribute('data-ces-part', old.marker);
      originalTint.delete(sp);
    }
  };
  const tintOrchL1 = (doc, oRow, h) => {
    const om = oRow?.querySelector?.('[data-testid="model-selector-orchestrator-model"]'), t = om?.childNodes?.length === 1 && om.firstChild;
    let prev = orchTintMap?.get(doc);
    if (prev && (prev.text !== t || t.nodeValue !== prev.base)) { dropOrchL1(doc, prev); prev = null; }
    if (!t || t.nodeType !== 3) return;
    if (!prev) {
      const full = t.nodeValue, m = h.parse(full), eff = m ? h.norm(m[2]) : '';
      if (!m || !eff || h.order.indexOf(eff) < 0) return;
      const base = m[1].trim(), badge = doc.createElement('span');
      badge.className = 'shrink-0 text-sm';
      badge.setAttribute('data-ces-part', 'orch-effort');
      badge.setAttribute('data-ag-owned', '1');
      h.markNoTr?.(badge);
      badge.textContent = m[2].trim();
      prev = { text: t, full, base, eff, badge };
      orchTintMap?.set(doc, prev);
      t.nodeValue = base;
    }
    if (om.nextSibling !== prev.badge) om.parentNode.insertBefore(prev.badge, om.nextSibling);
    setEffStyle(prev.badge, h.color(prev.base, prev.eff, true));
  };
  const tintOrchL2 = (row, base, h) => {
    for (const sp of row?.querySelectorAll?.('span') || []) {
      const ch = sp.parentNode?.children;
      if (sp.children?.length || getAttr(sp, 'data-ces-has-icon') === '1' || !ch || Array.prototype.indexOf.call(ch, sp) <= 0) continue;
      const eff = h.norm(sp.textContent);
      if (!eff || h.order.indexOf(eff) < 0) continue;
      if (!sp.style) continue;
      rememberTint(sp);
      sp.setAttribute('data-ces-part', 'orch-l2-effort');
      setEffStyle(sp, h.color(base, eff, false));
      const { color, opacity, fontWeight } = sp.style;
      originalTint.get(sp).applied = { color, opacity, fontWeight };
      return;
    }
  };

  return {
    isPanelOpenCandidate, findOpenPanel, readScope, areLinkedTriggers, resolveActiveTrigger,
    runWithoutEditorFocus, syncTriggerBtnVisual, syncAllVisibleTriggers, observeMultiSeats, findPanelShell,
    syncPanelShell, hasVisibleNestedSubmenu, releasePanelInertLock, closeSubmenuStore, dismissNestedSubmenu,
    createUsageHoverGuard, clearOrchTint, tintOrchL1, tintOrchL2,
  };
});
