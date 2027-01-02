(function (root, mod) {
  if (typeof module === 'object' && module.exports) module.exports = mod;
  else (root.__agDualMascotRigParts || (root.__agDualMascotRigParts = {})).stageLayout = mod;
})(typeof globalThis !== 'undefined' ? globalThis : window, function attachStageLayoutAndStack(S, B, _A, _R, P) {
  'use strict';

  const { max, min, round, abs, floor, random, cos, sin, PI } = Math;
  const { TICK, clamp, isFin, isFn, hasOwn, nowMs } = B, { CHROMA_HEX, resolveGroundSeparation } = P;
  const { host: hostEl, doc, win, ms: miniCrabs, cln: cleanups, pTms: pendingTimers, cS: chromaSparks, pSt: perfStats } = S;
  const MASCOT_DRAG_ATTR = 'data-ag-cs-mascot-drag', RESIZE_ATTR = 'data-ag-cs-resizing';
  const initHostW = hostEl.clientWidth, isMockHostWidth = hasOwn(hostEl, 'clientWidth');
  S.mHW = typeof initHostW === 'number' && initHostW > 0; S.cHW = S.mHW ? initHostW : 0;
  S.pd = false; S.rTm = null; S.rRf = 0; S.pPW = 0; S.pNW = 0; S.rMD = false;

  const bindEvs = (t, evs, on, cap) => { const f = t?.[on ? 'addEventListener' : 'removeEventListener']; if (isFn(f)) for (const [e, h, o] of evs) f.call(t, e, h, o ?? cap); };
  const regEvs = (t, evs, cap) => { if (!t || !isFn(t.addEventListener)) return; bindEvs(t, evs, true, cap); cleanups.push(() => bindEvs(t, evs, false, cap)); };
  const syncMascotDragRootAttr = () => {
    const anyDragging = !S.off && (S.mA().some((a) => !!a.dragging) || miniCrabs.some((mc) => !!mc.dragging));
    if (S.rMD === anyDragging) return;
    S.rMD = anyDragging;
    const htmlEl = doc?.documentElement;
    if (htmlEl) try { S.sOA(htmlEl, MASCOT_DRAG_ATTR, anyDragging, '1'); } catch {}
  };
  const isStageResizing = () => Boolean(S.pd || (doc?.documentElement && doc.documentElement.getAttribute?.(RESIZE_ATTR) === '1'));
  const snapRot = (deg) => { const v = Number(deg) || 0; return abs(v) < 0.05 ? 0 : round(v * 100) / 100; };
  const applyMiniTransform = (mc, tx, ty, tz, rot = 0) => {
    const dom = mc.canvas || mc.el;
    if (!dom || !dom.style) return;
    const nextRot = snapRot(rot);
    if (mc.lastDomX !== tx || mc.lastDomY !== ty || mc.lastDomRot !== nextRot) {
      mc.lastDomX = tx; mc.lastDomY = ty; mc.lastDomRot = nextRot;
      dom.style.transform = nextRot ? `translate3d(${tx}px, ${ty}px, 0) rotate(${nextRot}deg)` : `translate3d(${tx}px, ${ty}px, 0)`;
      perfStats.domTransformWrites += 1;
    } else perfStats.domTransformSkips += 1;
    if (tz != null && mc.lastDomZ !== tz) { mc.lastDomZ = tz; dom.style.zIndex = tz; }
  };
  const clearReboundTm = () => { if (S.rTm) { clearTimeout(S.rTm); pendingTimers.delete(S.rTm); S.rTm = null; } };
  const initResizeObservers = () => {
    const onPd = () => { S.pd = true; }, onPu = () => { S.pd = false; }, pOpt = { capture: true, passive: true };
    regEvs(win, [['pointerdown', onPd, pOpt], ['pointerup', onPu, pOpt], ['pointercancel', onPu, pOpt], ['blur', onPu]]);
    cleanups.push(() => { clearReboundTm(); if (S.rRf) { try { win?.cancelAnimationFrame?.(S.rRf); } catch {} S.rRf = 0; } });
    if (!isMockHostWidth && typeof ResizeObserver === 'function' && hostEl?.nodeType === 1) {
      try {
        const hostRo = new ResizeObserver((entries) => {
          if (S.off) return;
          const cr = entries?.length ? entries[entries.length - 1]?.contentRect : null;
          const nw = cr && typeof cr.width === 'number' ? round(cr.width) : 0, dprChanged = S.sD();
          if (nw > 0) { const prevW = S.cHW || 720; S.mHW = true; S.cHW = nw; if (nw !== prevW) schedStageResize(prevW, nw); }
          if (dprChanged) S.rAFm();
        });
        hostRo.observe(hostEl); cleanups.push(() => hostRo.disconnect());
      } catch {}
    }
  };
  const readStageWidth = () => {
    if (isMockHostWidth) return hostEl.clientWidth || 720;
    if (!S.mHW) { const w = hostEl.clientWidth; if (typeof w === 'number' && w > 0) { S.cHW = w; S.mHW = true; } }
    return S.cHW || 720;
  };
  const stageBoundsX = (w, clearHab = false) => {
    w = w || readStageWidth();
    const r = max(clearHab ? 56 : 14, S.pw > 0 ? 14 + min(w - 150, S.pw + 16) : 0, S.rw > 0 ? min(max(14, w - 96), S.rw) : 0);
    const minX = max(14, S.lw > 0 ? min(max(14, w - r - 82), S.lw) : 14);
    return { minX, maxX: max(minX + 82, w - r) };
  };
  const entBounds = (mini, w, clearHab = false) => {
    const { minX, maxX } = stageBoundsX(w, clearHab), hw = mini ? 13 : 22, off = mini ? 32 : 48, lo = minX + hw - off;
    return { lo, hi: max(lo, maxX - hw - off) };
  };
  const maxXFor = (w, ch = true) => entBounds(false, w, ch).hi;
  const clampActorX = (x, clearHab = false) => { const b = entBounds(false, 0, clearHab); return clamp(x, b.lo, b.hi); };
  const entCx = (ent) => (S.iM(ent) ? 12 + (isFin(ent.px) ? ent.px : ent.x) + 20 : ent.x + 48);
  const isInHabitatPropZone = (ent) => entCx(ent) + S.hW(ent) > stageBoundsX(0, true).maxX;
  const setCx = (ent, cx, clearHab = false) => {
    const { minX, maxX } = stageBoundsX(0, clearHab), hw = S.hW(ent), c = clamp(cx, minX + hw, maxX - hw);
    if (S.iM(ent)) { ent.px = c - 32; ent.lastX = round(ent.px); } else ent.x = c - 48;
  };
  const miniZ = (m) => (S.ym === 'peek' ? '8' : m.dragging ? '39' : m.stackedOn ? String(25 + getStackDepth(m.id) * 2) : '25');
  const syncMiniNode = (m, rawX, rawY, rot = 0) => {
    const dom = m.canvas || m.el;
    if (!dom) return;
    const d = syncDirectMotionDomAttr(m, dom), tx = snapCoord(rawX, d), ty = snapCoord(rawY, d);
    if (m.stackedOn) { m.px = tx; m.lastX = round(tx); }
    applyMiniTransform(m, tx, ty, miniZ(m), rot);
  };
  const syncTower = (a, now = nowMs()) => {
    if (S.iM(a)) syncMiniNode(a, isFin(a.px) ? a.px : a.x, (a.y || 0) + (S.ym === 'peek' && !a.dragging ? 2 : 0), a.dragging || a.ballisticActive ? a.rot : 0);
    else applyActorTransform(a, now);
    for (const cid of getTowerMembers(a.id)) {
      if (cid === a.id) continue;
      const r = S.gE(cid);
      if (!r) continue;
      if (S.iM(r)) syncMiniNode(r, entCx(a) - 32, footYOf(r) + (S.ym === 'peek' && !r.dragging ? 7 : 0));
      else applyActorTransform(r, now);
    }
  };
  const freeMain = (a) => !!(a?.el && !a.dragging && !a.stackedOn);
  const applyReboundGlide = (a) => {
    if (S.rm) return;
    const now = nowMs();
    for (const cid of getTowerMembers(a.id)) {
      const ent = S.gE(cid);
      if (ent?.el?.style) {
        const seq = (ent.glideSeq = (ent.glideSeq || 0) + 1);
        ent.glideUntil = now + 320; ent.el.style.transition = 'transform 320ms cubic-bezier(.22,1,.36,1)';
        S.lt(340, () => { if (!S.off && ent.glideSeq === seq && ent.el?.style && !ent.lastDomDirect && ent.el.style.transition.includes('320ms')) { ent.el.style.transition = ''; ent.glideUntil = 0; } });
      }
    }
  };
  const launchRebound = (a, targetCapX) => {
    if (S.off || !freeMain(a) || !a.sideEdgeSnap || a.sidePushOriginX == null) return;
    const ox = a.sidePushOriginX, { lo: minAx, hi: fm } = entBounds(false, max(readStageWidth(), S.cHW), !a.inPropHold), tx = max(minAx, min(ox, targetCapX, fm)), dist = tx - a.x;
    a.sideEdgeSnap = false; a.sidePushOriginX = null; a.sideEdgeOffset = 0; a.sideEdgeDirectUntil = 0;
    if (dist >= 28 && !S.rm && !findDirectRider(a.id)) {
      const vy0 = -clamp(4.4 + dist / 220, 4.6, 8.2);
      let svy = vy0, sy = 0, sb = 0, sGain = 0, sMul = 1;
      for (let t = 0; t < 160; t++) { svy = (svy + 0.44) * 0.988; sMul *= 0.988; sy += svy; sGain += sMul; if (sy >= 0) { sy = 0; if (abs(svy) > 2.4 && sb < 2) { svy *= -0.36; sMul *= 0.82; sb += 1; } else break; } }
      S.sEB(a, dist / max(1, sGain), vy0, { noSnap: true, reboundTargetX: tx, reboundNoBump: true }); S.rAFm();
    } else if (tx > a.x + 1) { a.x = tx; syncTower(a); applyReboundGlide(a); } else syncTower(a);
  };
  const planReboundTargets = () => {
    const W = max(readStageWidth(), S.cHW), { lo: minAx, hi: maxAx } = entBounds(false, W, false);
    let capX = maxAx;
    return S.mA().filter((a) => freeMain(a) && a.sideEdgeSnap && a.sidePushOriginX != null).sort((u, v) => v.sidePushOriginX - u.sidePushOriginX)
      .map((a) => { const tx = clamp(min(capX, maxXFor(W, !a.inPropHold)), minAx, a.sidePushOriginX); capX = max(minAx, tx - 56); return { a, tx }; });
  };
  const scheduleRebound = () => {
    clearReboundTm();
    S.rTm = S.lt(120, () => { S.rTm = null; if (!isStageResizing()) planReboundTargets().forEach(({ a, tx }, idx) => (idx ? S.lt(55 * idx, () => launchRebound(a, tx)) : launchRebound(a, tx))); });
  };
  const onStageResizeReleased = () => {
    if (S.off || isStageResizing()) return;
    const plan = planReboundTargets();
    if (!plan.length) return;
    if (plan.some(({ a, tx }) => tx > a.x + 2)) scheduleRebound();
    else plan.forEach(({ a }) => { a.sideEdgeDirectUntil = 0; syncDirectMotionDomAttr(a, a.el); });
  };
  const handleStageWidthResize = (prevW, nw) => {
    if (S.off || !isFin(nw) || nw <= 0 || nw === prevW) return;
    const now = nowMs(), { lo: minAx } = entBounds(false, nw, true), mains = S.mA(), resizingNow = isStageResizing();
    if (nw < prevW) {
      clearReboundTm();
      if (!mains.some((a) => freeMain(a) && a.x >= maxXFor(nw, !a.inPropHold) - 96)) return;
      const beforeX = mains.map((a) => (a ? a.x : 0)), order = mains.map((_, i) => i).sort((i, j) => beforeX[j] - beforeX[i]);
      let capX = maxXFor(nw, false);
      for (const i of order) { const a = mains[i]; if (!freeMain(a)) continue; const ax = min(capX, maxXFor(nw, !a.inPropHold)); if (a.x > ax) { a.x = ax; capX = max(minAx, ax - 1); } else capX = clamp(a.x - 1, minAx, ax); }
      enforceGroundSeparation();
      for (let i = 0; i < mains.length; i++) {
        const a = mains[i], nmx = maxXFor(nw, !a.inPropHold);
        if (!freeMain(a)) continue;
        if (a.x < beforeX[i] - 0.5 || a.x >= nmx - 4) { if (a.sidePushOriginX == null) a.sidePushOriginX = beforeX[i]; a.sideEdgeSnap = true; a.sideEdgeOffset = max(0, nmx - a.x); a.sideEdgeDirectUntil = now + (resizingNow ? 220 : 180); syncTower(a, now); }
      }
      return;
    }
    if (!mains.some((a) => freeMain(a) && a.sideEdgeSnap && a.sidePushOriginX != null)) return;
    let needReb = false;
    for (const a of mains) {
      if (!freeMain(a) || !a.sideEdgeSnap || a.sidePushOriginX == null) continue;
      const off = a.sideEdgeOffset || 0, prevMaxX = maxXFor(prevW, !a.inPropHold), nmx = maxXFor(nw, !a.inPropHold);
      if (!S.rTm && a.x < prevMaxX - off - 64) { a.sideEdgeSnap = false; a.sidePushOriginX = null; continue; }
      const tx = clamp(nmx - off, minAx, a.sidePushOriginX);
      if (resizingNow) { clearReboundTm(); a.sideEdgeDirectUntil = now + 220; a.x = tx; syncTower(a, now); if (tx >= a.sidePushOriginX - 1) { a.sideEdgeSnap = false; a.sidePushOriginX = null; a.sideEdgeOffset = 0; } }
      else needReb = true;
    }
    if (needReb) scheduleRebound();
  };
  const schedStageResize = (prevW, nw) => {
    if (!S.pPW) S.pPW = prevW; S.pNW = nw;
    if (S.rRf) return;
    const flush = () => { if (S.off) return; S.rRf = 0; const p = S.pPW, n = S.pNW; S.pPW = S.pNW = 0; handleStageWidthResize(p, n); };
    if (win && isFn(win.requestAnimationFrame)) S.rRf = win.requestAnimationFrame(flush); else flush();
  };

  const findDirectRider = (holderId) => { for (const e of [...S.mA(), ...miniCrabs]) if (e.stackedOn === holderId) return e; return null; };
  const walkStack = (id) => {
    let d = 0, cur = S.gE(id);
    const seen = new Set();
    while (cur?.stackedOn && !seen.has(cur.id)) { seen.add(cur.id); const base = S.gE(cur.stackedOn); if (!base) break; d += 1; cur = base; }
    return { root: cur, depth: d };
  };
  const getStackDepth = (id) => walkStack(id).depth, getTowerRoot = (id) => walkStack(id).root;
  const getTowerMembers = (anyId) => {
    const root = getTowerRoot(anyId);
    if (!root) return [];
    const chain = [root.id], seen = new Set(chain);
    let curId = root.id;
    while (true) { const next = findDirectRider(curId); if (!next || seen.has(next.id)) break; seen.add(next.id); chain.push(next.id); curId = next.id; }
    return chain;
  };
  const getStackTop = (anyId) => { const c = getTowerMembers(anyId); return c.length ? S.gE(c[c.length - 1]) : S.gE(anyId); };
  const listAllTowers = () => {
    const out = [], visited = new Set();
    for (const e of S.aE()) { if (visited.has(e.id)) continue; const c = getTowerMembers(e.id); c.forEach((cid) => visited.add(cid)); if (c.length >= 2) out.push(c); }
    return out;
  };
  const footYOf = (ent) => {
    if (!ent) return 0;
    if (ent.stackedOn) {
      const seen = new Set([ent.id]);
      let cur = ent, yAcc = 0;
      while (cur?.stackedOn && !seen.has(cur.stackedOn)) { seen.add(cur.stackedOn); const base = S.gE(cur.stackedOn); if (!base) break; yAcc -= S.sH(base.id, cur); cur = base; }
      return (cur ? cur.y || 0 : 0) + yAcc;
    }
    return ent.y || 0;
  };
  const syncStack = () => {
    for (const root of S.aE()) {
      if (root.stackedOn) continue;
      const chain = getTowerMembers(root.id);
      if (chain.length < 2) continue;
      const rootCx = entCx(root);
      let yCursor = root.y || 0;
      for (let i = 1; i < chain.length; i++) {
        const prev = S.gE(chain[i - 1]), rider = S.gE(chain[i]);
        if (!rider || rider.dragging) break;
        yCursor -= S.sH(prev.id, rider); setCx(rider, rootCx); rider.y = yCursor;
      }
    }
  };
  const enforceGroundSeparation = (lockedId = null) => {
    const groundList = [], { minX, maxX } = stageBoundsX(0, true);
    let anyHeld = false;
    for (const e of S.aE()) {
      if (e.stackedOn || e.dragging || e.ballisticActive || (e.y || 0) < -3 || e.leap) continue;
      if (S.iM(e) && e.act && /^(?:ride|leap|chase|scatter)$/.test(e.act.type)) continue;
      if (e.inPropHold) anyHeld = true;
      groundList.push({ id: e.id, ent: e, cx: entCx(e), halfW: S.hW(e), locked: e.id === lockedId });
    }
    if (groundList.length >= 2) { resolveGroundSeparation(groundList, minX, anyHeld ? stageBoundsX(0, false).maxX : maxX, 6); for (const item of groundList) if (!item.locked) setCx(item.ent, item.cx, !item.ent.inPropHold); }
    syncStack();
  };
  const spawnChromaBurst = (cx, cy, count = 12, gentle = false) => {
    if (S.wB()) return;
    for (let i = 0; i < count; i++) {
      if (chromaSparks.length >= 48) chromaSparks.shift();
      const ang = gentle ? -PI * (0.25 + random() * 0.5) : (i / max(1, count)) * PI * 2 + (random() - 0.5) * 0.18;
      const spd = gentle ? 0.6 + random() * 0.9 : 2.2 + (i % 2) * 1.15 + random() * 0.6;
      chromaSparks.push({ x: cx + (gentle ? (random() - 0.5) * 14 : 0), y: cy + (gentle ? -4 - random() * 8 : 0), vx: cos(ang) * spd, vy: sin(ang) * spd - (gentle ? 0.8 : 1.1), life: 0, maxLife: gentle ? 6 : 11, color: CHROMA_HEX[i % CHROMA_HEX.length], size: gentle ? 3 : i % 3 === 0 ? 4 : 3 });
    }
  };
  const clampMinis = () => {
    const b0 = entBounds(true, 0, false), b1 = entBounds(true, 0, true);
    for (const m of miniCrabs) if (!m.dragging && !m.stackedOn && !m.act && !m.leap) { const c = isFin(m.px) ? m.px : m.x, hi = m.inPropHold ? b0.hi : b1.hi; if (c < b0.lo || c > hi) m.px = m.lastX = round(clamp(c, b0.lo, hi)); }
  };
  const getRestPositions = () => {
    const mains = S.mA(), n = mains.length;
    if (n === 0) return {};
    const w = readStageWidth(), { lo: minAx, hi: maxAx } = entBounds(false, w, true);
    const leaderX = clamp(S.pw > 0 ? max(185, w - S.pw - 18) - 82 : maxAx - 10, minAx, maxAx);
    if (n === 1) return { [mains[0].id]: leaderX };
    if (n === 2 && S.ros.c === 1 && S.ros.k === 1 && !S.ros.d && !S.ros.w) { const pX = clamp(leaderX - 66, minAx, maxAx); return S.cp === 'claude' ? { clawd: leaderX, cat: pX } : { cat: leaderX, clawd: pX }; }
    const lead = S.ld() || mains[0], step = min(62, max(28, floor((leaderX - max(16, minAx)) / max(1, n - 1)))), pos = { [lead.id]: leaderX };
    mains.filter((a) => a !== lead).forEach((a, idx) => { pos[a.id] = clamp(leaderX - step * (idx + 1), minAx, maxAx); });
    return pos;
  };
  const resetHomePositions = (animateWalk = false, forceAll = false) => {
    const pos = getRestPositions(), { lo, hi } = entBounds(false, 0, false);
    for (const id of S.ids) {
      const a = S.ac[id];
      if (a.dragging || a.stackedOn) continue;
      if (a.inPropHold && !forceAll) { a.x = clamp(a.x, lo, hi); if (a.y > 0) a.y = 0; continue; }
      a.inPropHold = false; a.sideEdgeSnap = false; a.sidePushOriginX = null; a.sideEdgeOffset = a.sideEdgeDirectUntil = 0;
      const target = pos[id];
      if (animateWalk && !S.rm && abs(a.x - target) > 6 && a.y === 0) { a.overridePose = 'walk'; a.overrideUntil = nowMs() + 380; a.overrideRot = 0; }
      a.x = target; if (a.y > 0) a.y = 0;
    }
    clampMinis(); enforceGroundSeparation();
  };
  const playSeq = (a, steps, then) => { a.seq = steps.map(([pose, ticks, sqW = 0, sqH = 0, lift = 0]) => ({ pose, ticks, sqW, sqH, lift })); a.seqStartTick = S.t + 1; a.seqThen = then || null; };
  const seqStep = (a) => {
    if (!a.seq) return null;
    let k = max(0, S.t - a.seqStartTick);
    for (const st of a.seq) { if (k < st.ticks) return st; k -= st.ticks; }
    a.seq = null; const then = a.seqThen; a.seqThen = null; if (then) then(); return null;
  };
  const seqTotalMs = (steps) => steps.reduce((s, st) => s + st[1] * TICK, 0) + TICK;
  const landingSteps = (ft) => [['flat', ft, 2, 0], ['idle', 1, -2, 1], ['idle', 1, 2, -1]];
  const hopSteps = (ap) => [['squash', 1, 2, -1, 0], [ap, 1, -1, 1, -2], [ap, 1, 0, 0, -4], [ap, 1, 0, 0, -4], [ap, 1, 0, 0, -2], ['idle', 1, 2, -1, 0]];
  const resolvePoseFor = (actor, now) => {
    if (actor.dragging) return 'dangle';
    if (S.ym === 'peek') return 'peek';
    const st = seqStep(actor);
    if (st) return st.pose;
    if (actor.overridePose && now < actor.overrideUntil) return actor.overridePose;
    if (actor.overridePose && now >= actor.overrideUntil) { actor.overridePose = null; actor.overrideRot = 0; actor.mirror = false; actor.faceDir = null; actor.clipParam = null; }
    const isWorker = S.iW(actor), clickedAwake = now < (actor.awakeUntil || 0);
    if (S.er && isWorker) return 'angry';
    if (S.st) return isWorker ? 'write' : clickedAwake ? actor.pose || 'idle' : actor.kind === 'cat' || actor.kind === 'whale' ? 'loaf' : 'sleep';
    if (S.dz) return 'sleep';
    if (!isWorker && !clickedAwake && (actor.kind === 'cat' || actor.kind === 'whale') && floor(now / 9000) % 2 === 1) return 'loaf';
    return actor.pose || 'idle';
  };
  const effectiveRot = (a, now) => (a.stackedOn && a.balRot && !a.dragging ? a.balRot : now < a.overrideUntil && a.overrideRot ? a.overrideRot : a.rot);
  const isEntDirectMotion = (ent) => {
    if (!ent) return false;
    const now = nowMs(), rz = isStageResizing();
    const chk = (e, ckY) => e.dragging || e.ballisticActive || e.leap || (e.sideEdgeSnap && rz) || (e.sideEdgeDirectUntil > 0 && now < e.sideEdgeDirectUntil) || (ckY && (e.y || 0) < -0.4);
    if (chk(ent, !ent.stackedOn)) return true;
    const root = ent.stackedOn ? getTowerRoot(ent.id) : null;
    return Boolean(root && root !== ent && chk(root, true));
  };
  const setDomFlag = (el, k, on, prop, a, b) => { if (on) el.setAttribute?.(k, '1'); else el.removeAttribute?.(k); el.style[prop] = on ? a : b; };
  const syncDirectMotionDomAttr = (ent, domEl) => {
    if (!domEl || !domEl.style) return false;
    const direct = isEntDirectMotion(ent), dragNow = !!ent?.dragging;
    if (ent.lastDomDirect !== direct) { ent.lastDomDirect = direct; setDomFlag(domEl, 'data-direct', direct, 'transition', 'none', ''); }
    if (ent.lastDomDrag !== dragNow) { ent.lastDomDrag = dragNow; setDomFlag(domEl, 'data-dragging', dragNow, 'cursor', 'grabbing', 'grab'); }
    syncMascotDragRootAttr(); return direct;
  };
  const snapCoord = (v, direct) => (direct ? round(v * 100) / 100 : round(v));
  const applyActorTransform = (actor, now = nowMs()) => {
    const el = actor.el;
    if (!el) return;
    let yPx = actor.y;
    if (actor.stackedOn) { const root = getTowerRoot(actor.id); actor.x = clampActorX(entCx(root || actor) - 48, false); yPx = footYOf(actor) + (S.ym === 'leap' ? -S.ly : S.ym === 'peek' && !actor.dragging ? 7 : 0); }
    else if (S.ym === 'leap' && !actor.dragging && actor.y === 0) yPx -= S.ly;
    else if (S.ym === 'peek' && !actor.dragging) yPx += 7;
    const direct = syncDirectMotionDomAttr(actor, el), st = el.style, s0 = actor.lastDomX == null && !direct && st;
    if (s0) s0.transition = 'none';
    const depth = actor.stackedOn ? getStackDepth(actor.id) : 0;
    const tx = snapCoord(actor.x, direct), ty = snapCoord(yPx + (now < actor.nodUntil ? actor.nodY : 0), direct);
    const tz = S.ym === 'peek' ? '8' : actor.dragging ? '38' : depth > 0 ? String(24 + depth * 2) : '24';
    if (actor.lastDomX !== tx || actor.lastDomY !== ty) { actor.lastDomX = tx; actor.lastDomY = ty; st.transform = `translate3d(${tx}px, ${ty}px, 0)`; perfStats.domTransformWrites++; }
    else perfStats.domTransformSkips++;
    if (s0) { void el.offsetWidth; s0.transition = ''; }
    const nextRot = snapRot(S.ins ? 0 : effectiveRot(actor, now));
    if (actor.lastDomRot !== nextRot) { actor.lastDomRot = nextRot; actor.lastRender.lastRot = nextRot; if (actor.canvas?.style) actor.canvas.style.transform = nextRot ? `rotate(${nextRot}deg)` : ''; perfStats.domTransformWrites++; }
    if (actor.lastDomZ !== tz) { actor.lastDomZ = tz; st.zIndex = tz; }
  };
  const mountOntoStack = (riderId, holderId) => {
    const rider = S.gE(riderId), holder = S.gE(holderId);
    if (!rider || !holder || rider.id === holder.id || (!S.mp && (S.iM(rider) || S.iM(holder)))) return false;
    const top = getStackTop(holder.id);
    if (!top || getTowerMembers(top.id).includes(rider.id) || getTowerMembers(top.id).length + getTowerMembers(rider.id).length > S.mTD()) return false;
    if (rider.stackedOn) S.dGS(rider.id);
    rider.flying += 1; rider.ballisticActive = false; rider.leap = null; if (S.iM(rider)) rider.act = null;
    rider.stackedOn = top.id; rider.y = rider.vx = rider.vy = rider.rot = rider.perchUntil = 0;
    if (!S.iM(rider)) { rider.seq = null; S.sCl(rider, 'happy', 900, { sym: 'heart' }); }
    syncStack(); S.rb('tower_stack', 't:' + top.id); S.rAFm(); return true;
  };
  const syncPeekInteractivity = () => {
    const isPeek = S.ym === 'peek';
    if (hostEl) { S.sOA(hostEl, 'data-ag-mascot-peek', isPeek, '1'); if (hostEl.style) { hostEl.style.pointerEvents = isPeek ? 'none' : ''; hostEl.style.zIndex = isPeek ? '8' : ''; } }
    if (isPeek) S.rAD();
    for (const a of S.mA()) {
      if (!a?.el) continue;
      if (isPeek && !a.dragging) { a.seq = a.overridePose = null; a.overrideUntil = 0; }
      a.el.setAttribute?.('tabindex', '-1'); S.sOA(a.el, 'aria-hidden', isPeek, 'true');
      if (a.el.style) a.el.style.pointerEvents = isPeek ? 'none' : '';
      applyActorTransform(a, nowMs());
    }
    if (S.mG?.style) S.mG.style.pointerEvents = isPeek ? 'none' : '';
    for (const mc of miniCrabs) { if (!mc?.el) continue; if (mc.el.style) mc.el.style.pointerEvents = isPeek ? 'none' : 'auto'; const mz = miniZ(mc); if (mc.lastDomZ !== mz) { mc.lastDomZ = mz; if (mc.el.style) mc.el.style.zIndex = mz; } }
  };

  Object.assign(S, {
    bEv: bindEvs, rEv: regEvs, sDA: syncMascotDragRootAttr, iRO: initResizeObservers, oRR: onStageResizeReleased,
    rSW: readStageWidth, sBX: stageBoundsX, eB: entBounds, cAX: clampActorX, eCx: entCx, iHP: isInHabitatPropZone,
    sCx: setCx, mZ: miniZ, sTw: syncTower, fDR: findDirectRider, gTR: getTowerRoot, gTM: getTowerMembers, gST: getStackTop,
    lAT: listAllTowers, fY: footYOf, sSk: syncStack, eGS: enforceGroundSeparation, sCB: spawnChromaBurst, cMn: clampMinis,
    rHP0: resetHomePositions, pSq: playSeq, sSt: seqStep, sTM: seqTotalMs, lSt: landingSteps, hSt: hopSteps,
    rPs: resolvePoseFor, eRt: effectiveRot, sDM: syncDirectMotionDomAttr, snC: snapCoord, aAX: applyActorTransform,
    aMX: applyMiniTransform, mOS: mountOntoStack, sPI: syncPeekInteractivity,
  });
});
