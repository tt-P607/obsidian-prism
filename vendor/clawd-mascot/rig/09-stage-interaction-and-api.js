(function (root, mod) {
  if (typeof module === 'object' && module.exports) module.exports = mod;
  else (root.__agDualMascotRigParts || (root.__agDualMascotRigParts = {})).stageInteract = mod;
})(typeof globalThis !== 'undefined' ? globalThis : window, function attachStageInteractionAndNotify(S, B, _A, _R, P) {
  'use strict';

  const { max, min, round, abs } = Math;
  const { PX, TICK, DOZE_TICK, clamp, isFin, isFn, hasOwn, nowMs } = B, { classifyPairEncounter } = P;
  const { host: hostEl, doc, win, ms: miniCrabs, cG: chromaGates, cS: chromaSparks, cln: cleanups } = S;
  const WB = 'data-ag-cs-win-blur', PM = 'data-ag-prism-mode', PERF_M = 'data-ag-cs-perf-mode';
  const PP_OPEN = 'data-ag-pp-open';
  const RESIZE_ATTR = 'data-ag-cs-resizing', IGN_RM = 'data-ag-cs-ignore-rm', MOT_A = 'data-ag-cs-motion';
  const dragReleaseHooks = [];
  S.sbY = false; S.dRP = false; S.dRI = 0; S.tRf = 0; S.lVW = 0;

  const isVramSleepState = () => S.vSl(), isWindowBlurred = () => S.wB(), isPpOpen = () => S.pOp();
  const releaseAllDrags = () => { for (const fn of dragReleaseHooks) try { fn(); } catch {} };
  const setSbYield = (next) => { const flag = !!next && !S.off; if (S.sbY === flag) return; S.sbY = flag; S.sOA(hostEl, 'data-ag-mascot-sb-yield', S.sbY, '1'); if (S.sbY) releaseAllDrags(); };
  const isPtOverScrollBottom = (x, y) => {
    if (S.off || !hostEl || !isFin(x) || !isFin(y)) return false;
    if (!S.sbY && isFn(hostEl.getBoundingClientRect)) {
      try { const hr = hostEl.getBoundingClientRect(); if (hr && hr.width > 0 && hr.height > 0 && (x < hr.left - 24 || x > hr.right + 24 || y < hr.top - 48 || y > hr.bottom + 24)) return false; } catch {}
    }
    const btns = (hostEl.closest?.('[data-testid="conversation-view"],[data-tiling-pane],[data-side-panel-body]') || doc)?.querySelectorAll?.('.agy-scroll-bottom');
    if (!btns?.length) return false;
    for (const b of btns) {
      if (!b || b.hidden || b.getAttribute?.('aria-hidden') === 'true') continue;
      try {
        const cs = win?.getComputedStyle?.(b);
        if (cs && (cs.display === 'none' || cs.visibility === 'hidden' || cs.pointerEvents === 'none' || (isFin(parseFloat(cs.opacity)) && parseFloat(cs.opacity) <= 0.05))) continue;
        const br = b.getBoundingClientRect?.(); if (br && br.width > 1 && br.height > 1 && x >= br.left - 4 && x <= br.right + 4 && y >= br.top - 4 && y <= br.bottom + 4) return true;
      } catch {}
    }
    return false;
  };
  const schedTypeRender = () => { if (!S.off && !S.tRf) S.tRf = S.rAF(() => { S.tRf = 0; if (!S.off) S.rAFm(); }); };
  const cAF = (win && isFn(win.cancelAnimationFrame) && win.cancelAnimationFrame.bind(win)) || (typeof cancelAnimationFrame === 'function' ? cancelAnimationFrame : null);
  const scheduleDragRender = () => { if (S.dRP || S.off) return; S.dRP = true; S.dRI = S.rAF((n) => { S.dRI = 0; S.dRP = false; if (!S.off) S.rAFm(n); }); };

  const feedActor = (actor, item = 'donut') => {
    if (!actor || S.iM(actor) || S.off) return false;
    const now = nowMs(); markActivity(); actor.pokeCount = 0; actor.lastPokeAt = 0;
    if (actor.overridePose === 'sulk' || actor.overridePose === 'angry') S.rEn(actor);
    const pose = item === 'coffee' ? 'feedCoffee' : 'feedDonut';
    S.sCl(actor, pose, 2200, { sym: 'heart' }); S.ri(pose, actor.id, now); S.rAFm(now); return true;
  };
  const bindEntityPointer = (ent) => {
    const mini = S.iM(ent), domNode = mini ? ent.canvas : ent.el, dragThreshold = mini ? 2.5 : 7;
    let downX = 0, downY = 0, startX = 0, startY = 0, cachedA = 0, cachedB = 680;
    let lastMoveT = 0, moved = false, petTimer = 0, petTriggered = false, pid = null, lastEv = null;
    let rubX = 0, rubY = 0, rubDir = 0, rubFlips = 0, rubAt = 0, rubCoolUntil = 0;
    const resetRub = () => { rubDir = rubFlips = rubAt = 0; };
    const triggerPet = () => { if (!S.off) { S.sCl(ent, 'pet', 1100, { sym: 'heart' }); S.rb('pet', ent.kind); S.rAFm(); } };
    const stepHoverRub = (evt) => {
      if (mini || S.off || S.ym === 'peek' || S.sbY || evt.buttons) return;
      const x = evt.clientX, y = evt.clientY; if (!isFin(x) || !isFin(y)) return;
      const now = nowMs(); if (now < rubCoolUntil) return;
      if (!rubAt || now - rubAt > 900) { rubX = x; rubY = y; rubDir = rubFlips = 0; rubAt = now; return; }
      const dx = x - rubX, dy = y - rubY, mag = rubDir ? abs(rubDir) : abs(dy) > abs(dx) ? 2 : 1, delta = mag === 2 ? dy : dx;
      if (abs(delta) < 5) return;
      const dir = delta > 0 ? mag : -mag; rubX = x; rubY = y; rubAt = now;
      if (rubDir && dir !== rubDir) rubFlips += 1; rubDir = dir; if (rubFlips < 2) return;
      resetRub(); rubCoolUntil = now + 1200; if (S.iAS(ent, now)) ent.awakeUntil = now + 20000; S.cDz(now); markActivity(); triggerPet();
    };
    const bad = (e) => pid != null && e?.pointerId != null && e.pointerId !== pid;
    const endP = (p) => { const id = pid ?? p; clearTimeout(petTimer); if (lastMoveT) { lastMoveT = 0; S.bEv(win, winEvs, false, true); } pid = lastEv = null; if (id != null) try { ent.el?.releasePointerCapture?.(id); } catch {} };
    const onDown = (evt) => {
      if (S.ym === 'peek' || S.sbY || evt.button !== 0 || (mini && !S.mp)) return;
      if (isPtOverScrollBottom(evt.clientX, evt.clientY)) { setSbYield(true); return; }
      evt.preventDefault(); evt.stopPropagation();
      if (!mini && evt.altKey) { feedActor(ent, 'coffee'); return; }
      if (lastMoveT) onEnd();
      const downNow = nowMs(); pid = evt.pointerId ?? null; lastEv = null; lastMoveT = downNow;
      if (pid != null) try { ent.el.setPointerCapture?.(pid); } catch {}
      S.bEv(win, winEvs, true, true);
      if (ent.glideUntil && downNow < ent.glideUntil) {
        ent.glideSeq = (ent.glideSeq || 0) + 1; ent.glideUntil = 0;
        try { const er = ent.el?.getBoundingClientRect?.(), hr = hostEl?.getBoundingClientRect?.(); if (er && hr && isFin(er.left) && isFin(hr.left) && ((isFin(er.width) && er.width > 0) || (isFin(er.right) && er.right > er.left))) { if (mini) S.sCx(ent, er.left - hr.left + 20); else ent.x = S.cAX(er.left - hr.left, false); } } catch {}
        for (const cid of mini ? [ent.id] : S.gTM(ent.id)) { const m = S.gE(cid); if (!m) continue; m.glideSeq = (m.glideSeq || 0) + 1; m.glideUntil = 0; if (m.el?.style) m.el.style.transition = ''; }
        if (!mini) S.sTw(ent);
      }
      if (!mini) ent.reboundNoBump = false;
      const b = S.eB(mini, 0, false); cachedA = b.lo; cachedB = b.hi; startX = mini ? S.eCx(ent) - 32 : ent.x;
      downX = evt.clientX; downY = evt.clientY; startY = ent.stackedOn ? S.fY(ent) : ent.y || 0; moved = petTriggered = false;
      if (!mini) { resetRub(); ent._wokeOnDown = S.iAS(ent, downNow); if (ent._wokeOnDown) ent.awakeUntil = downNow + 20000; S.cDz(downNow); }
      markActivity(); S.rEn(ent);
      if (!mini) { clearTimeout(petTimer); petTimer = setTimeout(() => { if (!moved && !S.off) { petTriggered = true; triggerPet(); } }, 360); }
    };
    const onMove = (evt) => {
      if (!lastMoveT) { stepHoverRub(evt); return; }
      if (evt === lastEv || bad(evt)) return; lastEv = evt;
      if (evt.buttons != null && !(evt.buttons & 1)) { onEnd(); return; }
      const dxTotal = evt.clientX - downX, dyTotal = evt.clientY - downY; let justStarted = false;
      if (!moved && Math.hypot(dxTotal, dyTotal) > dragThreshold) {
        moved = justStarted = true; clearTimeout(petTimer); S.dGS(ent.id);
        if (!mini) { ent.sideEdgeSnap = false; ent.sidePushOriginX = null; ent.sideEdgeDirectUntil = 0; }
        ent.ballisticActive = false; ent.dragging = true; S.sDM(ent, domNode); S.sDA();
      }
      if (!moved) return; evt.stopPropagation?.();
      const now = nowMs(), dt = max(4, now - lastMoveT), prevY = justStarted ? startY : ent.y || 0, nextY = clamp(startY + dyTotal, -180, 0);
      const nextX = clamp(startX + dxTotal, cachedA, cachedB), prevX = justStarted ? startX : mini ? ent.px : ent.x;
      const vx = (ent.vx = ent.vx * 0.4 + ((nextX - prevX) / dt) * 9.6); ent.vy = ent.vy * 0.4 + ((nextY - prevY) / dt) * 9.6; ent.rot = clamp(-vx * 0.7, -14, 14);
      lastMoveT = now; ent.y = nextY;
      if (mini) { ent.px = nextX; ent.lastX = round(nextX); S.aMX(ent, S.snC(nextX, true), S.snC(nextY, true), '39', ent.rot); }
      else { ent.x = nextX; S.aAX(ent, now); }
      justStarted ? S.rAFm(now) : scheduleDragRender();
      if (!mini && !S.rm && ent.dragging && ent.y > -22) {
        const av = abs(vx);
        for (const other of S.mA()) {
          if (other === ent || other.dragging || other.stackedOn || other.y !== 0 || abs(ent.x - other.x) >= 38) continue;
          if (av >= 2.0 && S.cTP('dragBump', now, 750)) { const d = vx >= 0 ? 1 : -1; S.sCl(other, 'wow', 750, { sym: 'bang', face: d > 0 ? 'left' : 'right' }); S.sEB(other, d * min(5.2, av * 0.58), -2.5); S.ri('dragBump', `${ent.id}->${other.id}`, now); scheduleDragRender(); break; }
          else if (av < 2.0 && S.cTP('dragPass', now, 1400)) { gaze(other, ent.x < other.x ? 'left' : 'right', 750, false, 'note'); hop(other, 'wave'); S.ri('dragPass', `${ent.id}->${other.id}`, now); scheduleDragRender(); break; }
        }
        if (S.mp && ent.y > -16 && av > 1.4 && S.cTP('dragCrab', now, 800) && miniCrabs.some((mc) => !mc.act && !mc.stackedOn && abs(S.cHC(mc) - (ent.x + 48)) < 32)) { S.scC(ent.x + 48); S.ri('crabScatter', ent.id, now); scheduleDragRender(); }
      }
    };
    const onEnd = (evt) => {
      const isUp = evt?.type === 'pointerup';
      if ((!lastMoveT && (isUp || !ent.dragging)) || bad(evt)) return;
      const prevMoveT = lastMoveT, wasDrag = moved || (!isUp && ent.dragging); moved = ent.dragging = false; endP(evt?.pointerId);
      if (wasDrag) {
        if (!mini) ent._wokeOnDown = false; ent._dragFinish = true; ent.inPropHold = S.iHP(ent);
        if (!isUp) { ent.ballisticActive = false; ent.vx = ent.vy = ent.rot = 0; S.sDA(); S.sDM(ent, domNode); if (!S.off) S.sEB(ent, 0, 0, { noSnap: true }); return; }
        S.sDA(); const pNow = nowMs(); if (pNow - prevMoveT > 35) ent.vx = ent.vy = 0;
        if (Math.hypot(ent.vx, ent.vy) < 4.5 && S.tSn(ent, pNow)) { ent._dragFinish = false; S.sDM(ent, domNode); return; }
        if (!mini) { const w = Date.now(); ent.throws = w - ent.lastThrowAt > 8000 ? 1 : ent.throws + 1; ent.lastThrowAt = w; }
        S.sEB(ent, ent.vx * (mini ? 0.78 : 0.85), ent.vy * (mini ? 0.78 : 0.85)); return;
      }
      if (!isUp) return;
      if (mini) { ent.bumpUntilTick = S.t + 6; ent.passHopUntilTick = S.t + 4; S.rb('mini_crabs'); S.rAFm(); }
      else if (!petTriggered) S.tPk(ent, true);
    };
    const winEvs = [['pointermove', onMove], ['pointerup', onEnd], ['pointercancel', onEnd]];
    dragReleaseHooks.push(onEnd);
    const onContextMenu = (evt) => { if (!mini && S.ym !== 'peek') { evt.preventDefault(); evt.stopPropagation(); feedActor(ent, 'donut'); } };
    const ptrEvs = [['pointerdown', onDown], ...winEvs, ['lostpointercapture', onEnd]];
    if (!mini) ptrEvs.push(['contextmenu', onContextMenu], ['pointerleave', resetRub]);
    S.bEv(ent.el, ptrEvs, true);
    const unbind = () => { endP(); const idx = dragReleaseHooks.indexOf(onEnd); if (idx >= 0) dragReleaseHooks.splice(idx, 1); S.bEv(ent.el, ptrEvs, false); };
    ent._pointerCleanup = unbind; cleanups.push(unbind);
  };

  const hasDozeTransition = (now) => S.mA().some((a) => a.overridePose && now < a.overrideUntil);
  const inTrans = () => [...S.mA(), ...miniCrabs].some((e) => e.dragging || e.ballisticActive || e.leap || e.y < -0.4 || abs(e.vy) > 0.01) || !!S.rTm;
  const canDrawNow = () => !isVramSleepState() && !isWindowBlurred() && !isPpOpen();
  const syncPwr = () => {
    if (S.off) return;
    if (isVramSleepState()) return syncHeartbeat();
    if (!S.aB()) { S.wb = false; if (S.dz) { wakeUp(); return; } }
    syncHeartbeat(); if (!S.tTm && S.tMs > 0 && !S.dz && !S.rm) S.sTh(); if (canDrawNow()) S.rAFm();
  };
  const initObserversAndListeners = () => {
    const onWBlur = () => { if (S.off) return; S.wb = true; releaseAllDrags(); syncHeartbeat(); };
    const onWFocus = () => { S.wb = false; syncPwr(); };
    S.rEv(win, [['blur', onWBlur], ['focus', onWFocus]]);
    const HAB_THEME_ATTRS = ['data-ag-cs-theme', 'data-ag-cs-accent', 'data-ag-cs-palette', 'data-ag-cs-light-preset'];
    const rootAttrs = [WB, PM, PP_OPEN, PERF_M, RESIZE_ATTR, IGN_RM, MOT_A, ...HAB_THEME_ATTRS];
    if (doc?.documentElement) {
      let wasResizingAttr = Boolean(doc.documentElement.getAttribute?.(RESIZE_ATTR) === '1');
      const onRootMut = (records) => {
        if (S.off) return;
        const nowResizingAttr = Boolean(doc.documentElement.getAttribute?.(RESIZE_ATTR) === '1'), resizeEnded = wasResizingAttr && !nowResizingAttr;
        wasResizingAttr = nowResizingAttr; if (resizeEnded) S.oRR();
        if (Array.isArray(records) && records.some((r) => r && (r.attributeName === IGN_RM || r.attributeName === MOT_A))) S.oRC(S.rMq);
        if (!Array.isArray(records) || records.some((r) => !r || !r.attributeName || r.attributeName === WB || r.attributeName === PM || r.attributeName === PP_OPEN || r.attributeName === PERF_M)) syncPwr();
        else if (records.some((r) => r && HAB_THEME_ATTRS.includes(r.attributeName)) && canDrawNow()) S.rAFm();
      };
      const dBus = win && (win.__agDomBus || win.__agPrismDomBus); let unBus = null;
      if (dBus?.subscribe) {
        try { unBus = dBus.subscribe('dual-mascot-root', onRootMut, { priority: 'high', attributes: true, attributeFilter: rootAttrs, filter: (m) => m?.type === 'attributes' && m.target === doc.documentElement && rootAttrs.includes(m.attributeName), observeOptions: { childList: false, subtree: false, attributes: true, attributeFilter: rootAttrs } }); cleanups.push(unBus); } catch { unBus = null; }
      }
      const MO0 = !unBus ? win?.MutationObserver || (typeof MutationObserver === 'function' ? MutationObserver : null) : null;
      if (MO0) try { const mo = new MO0(onRootMut); mo.observe(doc.documentElement, { attributes: true, attributeFilter: rootAttrs }); cleanups.push(() => mo.disconnect()); } catch {}
    }
    const onApproach = () => { if (S.ym !== 'peek' && !S.sbY && (S.dz || nowMs() - S.lAc >= 1000)) markActivity(); };
    const onSbPointer = (evt) => { if (!S.off) setSbYield(isPtOverScrollBottom(evt?.clientX, evt?.clientY)); };
    const clearSbYield = () => { if (!S.off) setSbYield(false); };
    const onVisibilityChange = () => { if (!S.off) { if (S.hD()) { setSbYield(false); releaseAllDrags(); } syncVis(); } };
    S.rEv(hostEl, [['pointerenter', onApproach, { passive: true }], ['pointermove', onApproach, { passive: true }]]);
    S.rEv(doc, [['pointermove', onSbPointer, { passive: true }], ['pointerdown', onSbPointer, { passive: true }], ['pointerleave', clearSbYield, { passive: true }], ['visibilitychange', onVisibilityChange]]);
    S.rEv(win, [['blur', clearSbYield, { passive: true }]]);
  };

  const faceToward = (from, to) => (!from || !to || to.x >= from.x ? 'right' : 'left');
  const isQS = (now = nowMs()) => S.dz && !S.sBs() && !hasDozeTransition(now) && S.dAt > 0 && now - S.dAt >= S.qMs;
  const isHbPaused = (now = nowMs()) => isVramSleepState() || isPpOpen() || ((isWindowBlurred() || S.rm || isQS(now)) && !inTrans());
  const onHeartbeat = () => { if (S.off) return; const now = nowMs(); if (isHbPaused(now)) return syncHeartbeat(now); S.t += 1; S.uBl(); ecoTick(now); S.rAFm(now); syncHeartbeat(now); };
  function syncHeartbeat(now = nowMs()) {
    let targetMs = TICK;
    if (S.off || isHbPaused(now)) targetMs = 0; else if (S.dz && !S.sBs() && !hasDozeTransition(now)) targetMs = DOZE_TICK;
    if (targetMs === 0 || S.dz || S.rm) { clearTimeout(S.tTm); S.tTm = 0; } else if (!S.tTm) S.sTh();
    if (isWindowBlurred() && (chromaSparks.length || !S.fxC)) { chromaSparks.length = 0; S.rFx(); }
    if (isVramSleepState()) S.rcV();
    if (targetMs === S.tMs) return;
    if (S.tId !== null) { clearInterval(S.tId); S.tId = null; }
    S.tMs = targetMs;
    if (targetMs > 0) { S.tId = setInterval(onHeartbeat, targetMs); if (S.tId && isFn(S.tId.unref)) S.tId.unref(); }
  }
  function wakeUp() {
    if (!S.dz) return; S.dz = false; S.dAt = 0; S.lAc = nowMs(); syncHeartbeat();
    S.mA().forEach((a, i) => { const go = () => { if (!S.dz && S.ac[a.id] === a) S.sCl(a, a.kind === 'whale' ? 'whaleSpout' : 'stretch', a.kind === 'whale' ? 1200 : 1100); }; if (!i) go(); else S.lt(TICK * 2 * i, go); });
    S.rAFm();
  }
  function markActivity() { if (!S.aB()) S.wb = false; S.lAc = nowMs(); if (S.dz && !S.hS() && !isWindowBlurred()) wakeUp(); else syncHeartbeat(); }
  function startDoze(skipYawn) {
    if (S.dz) return; S.dz = true; S.dAt = nowMs();
    for (const a of S.mA()) { a.awakeUntil = a.typeWriteUntil = 0; if (a.overridePose && a.overridePose !== 'dangle') a.overrideUntil = 0; a.eyeScan = 0; }
    if (!skipYawn) {
      const prePose = S.iLN() ? 'nightSip' : 'yawn', preMs = S.iLN() ? 1800 : 1200;
      S.mA().forEach((a, idx) => { if (!idx) S.sCl(a, prePose, preMs); else S.lt(400 * idx, () => { if (S.dz) S.sCl(a, prePose, preMs); }); });
    }
    const now = nowMs(); S.rAFm(now); syncHeartbeat(now);
  }
  const bumpSeq = (p) => [['squash', 1, 2, -1, 0], [p, 2, -1, 1, -2], ['idle', 1, 1, -1, 0]];
  const ecoTick = (now) => {
    if (S.sBs()) { S.lAc = now; if (S.dz) wakeUp(); return; }
    if (!S.dz && now - S.lAc > (S.iLN() ? 30000 : 45000)) { startDoze(false); return; }
    if (S.rm || S.dz || now < S.du) return;
    const mains = S.mA(), freeG = (e) => !e.dragging && !e.ballisticActive && !e.stackedOn && !e.leap && e.y === 0, isWalk = (a) => S.rPs(a, now) === 'walk' && now < a.overrideUntil;
    for (let i = 0; i < mains.length; i++) {
      const a = mains[i]; if (!freeG(a)) continue; const aW = isWalk(a);
      for (let j = i + 1; j < mains.length; j++) {
        const b = mains[j]; if (!freeG(b)) continue;
        const enc = classifyPairEncounter({ xA: a.x, yA: a.y, walkingA: aW, dirA: a.patrolDir, xB: b.x, yB: b.y, walkingB: isWalk(b), dirB: b.patrolDir, contactDist: 46, verticalTol: 22 });
        if (enc?.kind === 'bump' && S.cTP(`mainWalk:${a.id}:${b.id}`, now, 1200)) {
          a.x = S.cAX(a.x - enc.sign * 5); b.x = S.cAX(b.x + enc.sign * 5); a.faceDir = enc.sign > 0 ? 'right' : 'left'; b.faceDir = enc.sign > 0 ? 'left' : 'right';
          a.sym = 'bang'; b.sym = 'spark'; a.symUntil = b.symUntil = now + 850; a.overridePose = b.overridePose = 'idle'; a.overrideUntil = b.overrideUntil = now + 440;
          S.pSq(a, bumpSeq('wow')); S.pSq(b, bumpSeq('tilt'));
          S.lt(420, () => { if (S.off || S.sBs() || S.rm || S.dz) return; S.sCl(a, 'walk', 2200, { patrolDir: -enc.sign }); S.sCl(b, 'walk', 2200, { patrolDir: enc.sign }); });
          S.ri('bump', `${a.id}-${b.id}`, now); return;
        }
        if (enc?.kind === 'passBy' && S.cTP(`mainPass:${a.id}:${b.id}`, now, 1500)) { S.tOE((enc.mover === 'A' ? a : b).id, (enc.mover === 'A' ? b : a).id); return; }
      }
    }
    if (S.mp) {
      for (const a of mains) {
        if (!freeG(a)) continue; const aWalk = isWalk(a);
        for (const mc of miniCrabs) {
          if (!freeG(mc) || mc.act) continue; const d = S.eCx(mc) - S.eCx(a);
          if (abs(d) < 40 && S.cTP(`obs:${a.id}:${mc.id}`, now, 1600)) { if (aWalk && d * a.patrolDir > 0) { S.tOE(a.id, mc.id); return; } if (d * mc.dir < 0) { S.tOE(mc.id, a.id); return; } }
        }
      }
    }
  };
  const hop = (a, airPose, then) => { const now = nowMs(); if (S.rm || !S.aFr(a, now) || S.fDR(a.id)) { if (then) then(); return; } S.pSq(a, S.hSt(airPose), then); };
  const gaze = (a, dir, ms, up = false, sym = null) => { const now = nowMs(); if (a.dragging || (a.overridePose === 'dangle' && now < a.overrideUntil)) return; S.sCl(a, 'gaze', ms, { face: dir === 'left' ? 'left' : 'right', param: up ? 1 : 0, sym: sym || undefined }); };
  const campHandoff = (prevCamp = null) => {
    const now = nowMs(); if (now - S.lHo < 700) return; S.lHo = now; S.du = now + 1200;
    const workers = S.wk(), leader = workers[0] || null;
    if (!leader) { S.wCr(); S.rb('camp_handoff', [], now); S.rAFm(); return; }
    S.rb('camp_handoff', 1, now);
    const old = (prevCamp ? S.cA(prevCamp).filter((a) => !workers.includes(a)) : [])[0] || S.pt(), hasOld = Boolean(old && old !== leader);
    const finish = () => { if (S.off) return; for (const w of workers) S.sCl(w, 'happy', 900, { sym: 'spark' }); if (hasOld) S.sCl(old, 'lookNod', 1300, { face: faceToward(old, leader), param: 2 }); S.wCr(); S.rAFm(); };
    if (S.rm) { S.rHP0(false); finish(); return; }
    const jumpers = hasOld ? [...workers, old] : [...workers]; let pending = jumpers.length;
    const done = () => { pending -= 1; if (pending === 0) finish(); };
    for (const a of jumpers) hop(a, 'jiggle', done); S.lt(TICK * 2, () => S.rHP0(false));
  };
  const celebrateDone = () => {
    const mains = S.mA(); if (!mains.length) { S.wCr(); return; }
    const workers = S.wk(), workerSet = new Set(workers), now = nowMs();
    for (const w of workers) { w.sym = 'heart'; w.symUntil = now + 1500; }
    if (S.rm) { mains.forEach((a) => S.sCl(a, workerSet.has(a) ? 'happy' : a.kind === 'whale' ? 'whaleSpout' : 'happy', 900, workerSet.has(a) ? { sym: 'heart' } : {})); return; }
    mains.forEach((a) => hop(a, 'jiggle'));
  };
  const NOTIFY = {
    activity() {},
    'slash-cmd'(p) { if (!S.rSl(p?.cmd)) NOTIFY.send(); },
    'effort-tier'(p) { const tier = String(p?.tier || '').toLowerCase(); if (tier !== 'high' && tier !== 'xhigh') return; const ws = S.wk(); if (!ws.length) return; for (const w of ws) { S.sCl(w, 'slashBoost', 2200, { sym: 'spark' }); if (!S.rm) S.sCB(S.eCx(w), S.fY(w) - 16, 6, true); } S.ri('effort-tier:' + tier, ws[0].id, nowMs()); },
    'vial-high'() {
      const wallNow = Date.now(), mains = S.mA(); if (wallNow - S.lVW < 600000 || !mains.length) return; S.lVW = wallNow;
      const lp = mains.reduce((b, c) => (c.x < b.x ? c : b), mains[0]); if (lp.dragging || lp.stackedOn) return; const ox = lp.x;
      if (!S.rm) lp.x = S.cAX(16); S.sCl(lp, 'worry', 2200, { face: 'left', mirror: true, sym: 'sweat' }); S.ri('vial-high', lp.id, nowMs());
      S.lt(2300, () => { if (!S.off && S.ac[lp.id] === lp && !lp.dragging && !lp.stackedOn) { lp.x = S.cAX(ox); S.rHP0(true); S.rAFm(); } });
    },
    'aura-complete'() {
      const now = nowMs(), mains = S.mA(); if (!mains.length) { S.wCr(); S.ri('aura-complete', 'minis', now); return; }
      S.du = now + 2200; const cat = mains.find((a) => a.kind === 'cat'), clawd = mains.find((a) => a.kind === 'clawd');
      for (const a of mains) { if (a.kind === 'dragon') S.sCl(a, 'dragonFlame', 2000, { sym: 'spark' }); else if (a.kind === 'whale') S.sCl(a, 'whaleSpout', 2000, { sym: 'heart' }); else if (a.kind === 'cat') S.sCl(a, 'happy', 2000, { face: clawd ? faceToward(a, clawd) : 'left', sym: 'spark' }); else S.sCl(a, 'happy', 2000, { face: cat ? faceToward(a, cat) : 'right', sym: 'heart' }); }
      if (!S.rm) mains.forEach((a) => hop(a, 'happy')); S.ri('aura-complete', mains.length > 2 ? 'multi' : 'clawd-cat', now);
    },
    campSwitch() { campHandoff(); },
    'model-shift'() { chromaGates.tuned = true; for (const w of S.wk()) gaze(w, 'left', 800, true, 'spark'); S.rb('camp_handoff', 1); },
    'vial-opened'() { chromaGates.tuned = true; S.mA().forEach((a) => gaze(a, 'left', 820, false, 'spark')); },
    'code-copied'() { chromaGates.forged = true; const now = nowMs(); for (const w of S.wk()) { w.nodY = PX; w.nodUntil = now + 180; w.sym = 'note'; w.symUntil = now + 850; } S.rb('code_copied', 1, now); },
    'files-changed'() { chromaGates.forged = true; for (const w of S.wk()) S.sCl(w, 'salute', 780, { sym: 'spark' }); S.rb('files_changed', 1); },
    complete() { chromaGates.forged = true; celebrateDone(); S.rb('task_complete'); },
    orchestrator(p) { S.or = !!p.on; if (S.or) { S.mA().forEach((a) => gaze(a, 'left', 900, true, 'spark')); S.rb('camp_handoff', 1); } },
    streamDone(p) { if (p.error) { S.mA().forEach((a) => S.sCl(a, 'worry', 1500, { sym: 'sweat' })); return; } chromaGates.forged = true; celebrateDone(); S.rb('task_complete'); },
    ripple(p) { const x = Number(p.x); if (!isFin(x)) return; for (const a of S.mA()) { const d = x < a.x + 48 ? 'left' : 'right'; gaze(a, d, 700); if (a.kind === 'cat' || a.kind === 'dragon') { a.forceTwitchStart = S.t; a.forceTwitchSide = d === 'left' ? 'L' : 'R'; } } S.rb('ripple_gaze'); },
    send() { const ws = S.wk(), lead = ws[0] || null; if (!lead) { S.wCr(); S.rb('send_salute', []); return; } for (const w of ws) S.sCl(w, 'salute', 900, { sym: 'spark' }); for (const p of S.mA()) if (!ws.includes(p)) S.sCl(p, 'lookNod', 1200, { face: faceToward(p, lead), param: 2 }); S.rb('send_salute', 1); },
    'host-sleep'(p) { S.hs = !!p?.sleep; syncVis(); },
    'roof-land'() { if (S.rm || S.dz || S.ym === 'peek' || isVramSleepState()) return; for (const a of S.mA()) if (!a.dragging && !a.seq) S.sCl(a, 'squash', 240); },
  };
  const syncVis = () => { syncHeartbeat(); if (!isVramSleepState() && !isWindowBlurred()) S.rAFm(); };
  const handleNotify = (event, payload) => {
    if (S.off) return; const fn = hasOwn(NOTIFY, event) ? NOTIFY[event] : null; if (!fn) return;
    const pl = payload && typeof payload === 'object' ? payload : {};
    if (event === 'host-sleep' || event === 'roof-land') { fn(pl); if (event === 'roof-land' && !S.rm && !S.dz && S.ym !== 'peek' && !isVramSleepState()) S.rAFm(); return; }
    const wasDozing = S.dz; markActivity(); if (event === 'activity') { if (wasDozing) S.rAFm(); return; }
    fn(pl); S.rAFm();
  };

  Object.assign(S, {
    rAD: releaseAllDrags, sTR: schedTypeRender, cAF, fAc: feedActor, bEP: bindEntityPointer, cDN: canDrawNow, sPw: syncPwr,
    iOL: initObserversAndListeners, fTw: faceToward, iQS: isQS, sHb: syncHeartbeat, mAc: markActivity, sDz: startDoze,
    bSq: bumpSeq, hop, cHf: campHandoff, NTF: NOTIFY, sVs: syncVis, hNt: handleNotify,
  });
});
