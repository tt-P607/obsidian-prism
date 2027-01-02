(function (root, mod) {
  if (typeof module === 'object' && module.exports) module.exports = mod;
  else (root.__agDualMascotRigParts || (root.__agDualMascotRigParts = {})).stageRender = mod;
})(typeof globalThis !== 'undefined' ? globalThis : window, function attachStageCrabsAndRender(S, B, A, R, P) {
  'use strict';

  const { max, min, round, abs, floor, random, sin, PI } = Math;
  const { PX, TICK, clamp, nowMs, PALETTES, RIM_PALS, HABITAT_LIGHT_KIND } = B;
  const { MINI_SPRITES, MINI_ANIM_FRAMES } = A, { computeLayersFrameIdx, renderPixelLayers } = R;
  const { BLINK_SINGLE, BLINK_DOUBLE, miniBlinkFrame, buildClipLayers, stepMiniCrabCorridor, evalChromaColorAt } = P;
  const { ms: miniCrabs, cS: chromaSparks, pSt: perfStats, rim, fx: fxCanvas, mG: miniGroupEl } = S;
  S.cSr = 0; S.lCS = -1;

  const updateIdleFx = (a, pose, now) => {
    if (S.t >= a.nextBlinkTick) { a.blinkTick = S.t; a.blinkDouble = random() < 0.15; a.nextBlinkTick = S.t + S.tIn(2400, 6000) + (a.blinkDouble ? 5 : 3); }
    const bk = S.t - a.blinkTick, blinkSeq = a.blinkDouble ? BLINK_DOUBLE : BLINK_SINGLE;
    const fx = { blinkStage: bk >= 0 && bk < blinkSeq.length ? blinkSeq[bk] : null, breath: false, earTwitch: null, clawSnap: null, glance: 0 };
    const idleNow = pose === 'idle' && !a.seq && !a.dragging;
    if (S.rm || !idleNow) {
      if (S.t >= a.nextBreathTick) a.nextBreathTick = S.t + S.tIn(800, 1800);
      if (S.t >= a.nextTwitchTick) a.nextTwitchTick = S.t + S.tIn(1500, 4000);
      if (S.t >= a.nextSnapTick) a.nextSnapTick = S.t + S.tIn(1500, 4000);
      a.glanceDir = 0; if (now >= a.nextGlanceAt) a.nextGlanceAt = now + S.rndF(1500, 4000); return fx;
    }
    if (S.t >= a.nextBreathTick) { a.breathTick = S.t; a.nextBreathTick = S.t + S.tIn(2800, 4200); }
    const brk = S.t - a.breathTick; fx.breath = brk >= 0 && brk < 2;
    if (a.kind === 'cat' || a.kind === 'dragon' || a.kind === 'whale') {
      if (S.t >= a.nextTwitchTick) { a.twitchTick = S.t; a.twitchLen = random() < 0.5 ? 1 : 2; a.twitchSide = random() < 0.5 ? 'L' : 'R'; a.nextTwitchTick = S.t + S.tIn(6000, 10000); }
      const tk = S.t - a.twitchTick; if (tk >= 0 && tk < a.twitchLen) fx.earTwitch = a.twitchSide;
    }
    if (a.kind === 'clawd' || a.kind === 'dragon' || a.kind === 'whale') {
      if (S.t >= a.nextSnapTick) { a.snapTick = S.t; a.snapSide = random() < 0.5 ? 'L' : 'R'; a.nextSnapTick = S.t + S.tIn(8000, 12000); }
      const sk = S.t - a.snapTick; if (sk >= 0 && sk < 4 && sk % 2 === 0) fx.clawSnap = a.snapSide;
    }
    if (!a.glanceDir && now >= a.nextGlanceAt) { a.glanceDir = random() < 0.5 ? -1 : 1; a.glanceUntil = now + S.rndF(600, 1800); a.glanceSecond = random() < 0.3; }
    if (a.glanceDir && now >= a.glanceUntil) {
      if (a.glanceSecond) { a.glanceDir = -a.glanceDir; a.glanceUntil = now + S.rndF(500, 1400); a.glanceSecond = false; }
      else { a.glanceDir = 0; a.nextGlanceAt = now + S.rndF(4000, 9000); }
    }
    fx.glance = a.glanceDir; return fx;
  };
  const updateBalance = () => {
    for (const id of S.ids) {
      const top = S.ac[id], base = top.stackedOn ? S.gE(top.stackedOn) : null;
      const target = base && !S.rm && base.prevCx != null ? max(-8, min(8, -(S.eCx(base) - base.prevCx) * 4)) : 0;
      top.balRot = abs(target) >= abs(top.balRot) ? target : top.balRot * 0.55 + target * 0.45;
      if (abs(top.balRot) < 0.4) top.balRot = 0;
    }
    for (const e of S.aE()) e.prevCx = S.eCx(e);
  };
  const dozeSymFor = (a) => {
    const offNight = Number(a.phaseOff) || 0, offDay = (offNight * 2 + (a.kind === 'cat' ? 1 : a.kind === 'whale' ? 3 : 0)) % 18;
    if (S.iLN()) return S.rm ? 'sleepBubble0' : (S.t + offNight) % 12 < 6 ? 'sleepBubble0' : 'sleepBubble1';
    if (S.rm) return 'dozeZ1';
    const ph = (S.t + offDay) % 18; return ph < 4 ? 'dozeZ0' : ph < 8 ? 'dozeZ1' : ph < 12 ? 'dozeZ2' : null;
  };
  const crabRiding = () => S.mp && miniCrabs.some((mc) => mc.act && mc.act.type === 'ride' && S.t >= mc.act.start);
  const crabHostCenter = (mc) => 12 + mc.lastX + 20;
  const crabSafeX = (x, clearHab = false) => { const b = S.eB(true, 0, clearHab); return clamp(round(x), b.lo, b.hi); };
  const miniActPose = (mc, baseSprite, anim) => {
    const act = mc.act; if (!act) return null;
    const t = S.t - act.start; if (t < 0) return null;
    let k0 = t, segIdx = -1;
    for (let i = 0; i < act.segs.length; i++) { if (k0 < act.segs[i].ticks) { segIdx = i; break; } k0 -= act.segs[i].ticks; }
    if (segIdx < 0) { mc.act = null; return null; }
    const seg = act.segs[segIdx], k = (k0 + 1) / seg.ticks;
    const x = seg.x0 + (seg.x1 - seg.x0) * k, y = seg.y0 + (seg.y1 - seg.y0) * k - (seg.arc || 0) * sin(PI * k);
    if (act.abort && act.abort(segIdx)) {
      mc.px = mc.lastX = crabSafeX(x); const cy = round(y / 2) * 2; mc.y = cy < 0 ? cy : 0; mc.act = null;
      if (act.onAbort) act.onAbort(); if (mc.y < 0) S.sEB(mc, 0, 0, { noSnap: true }); return null;
    }
    if (seg.x1 !== seg.x0) mc.mirror = seg.x1 < seg.x0; else if (seg.face) mc.mirror = seg.face < 0;
    const still = MINI_SPRITES[mc.id], blinking = S.t - mc.blinkAt >= 0 && S.t - mc.blinkAt < 2;
    const sprite = seg.sprite === 'walk' ? (S.t % 2 ? anim.walkB : still)
      : seg.sprite === 'trick' ? anim.trick
      : seg.sprite === 'wave' ? (S.rm || k0 % 4 < 2 ? anim.trick : still)
      : seg.sprite === 'sit' ? (k0 >= 8 && k0 < 14 && k0 % 4 < 2 ? anim.trick : blinking ? miniBlinkFrame(still) : still)
      : (blinking ? miniBlinkFrame(still) : still);
    return { x: round(x), y: round(y / 2) * 2, sprite: sprite || baseSprite, mirror: mc.mirror, hopPx: seg.hop && !S.rm && k0 % 4 < 2 ? -2 : 0 };
  };
  const nearestFreeCrab = (hx) => miniCrabs.filter((mc) => !mc.act || S.t - mc.act.start < 0).sort((m1, m2) => abs(crabHostCenter(m1) - hx) - abs(crabHostCenter(m2) - hx))[0] || null;
  const actorFree = (a, now) => !a.dragging && !a.ballisticActive && !a.stackedOn && !a.seq && a.y === 0 && !(a.overridePose === 'dangle' && now < a.overrideUntil);
  const mkSeg = (ticks, x0, x1, sprite, ex) => ({ ticks, x0, x1, y0: 0, y1: 0, sprite, ...ex });
  const crabsWave = () => {
    if (!S.mp) return;
    miniCrabs.forEach((mc, idx) => { if (mc.act && mc.act.type === 'ride') return; const x = crabSafeX(mc.lastX); mc.act = { type: 'wave', start: S.t + 1 + idx * 2, segs: [mkSeg(14, x, x, 'wave', { hop: true })] }; });
  };
  const scatterCrabsNear = (hx) => {
    if (!S.mp || S.rm) return;
    let hit = 0;
    miniCrabs.forEach((mc, idx) => {
      if ((mc.act && mc.act.type === 'ride') || mc.inPropHold) return;
      const d = crabHostCenter(mc) - hx; if (abs(d) >= 64) return;
      hit = 1; const dir = d >= 0 ? 1 : -1, x0 = crabSafeX(mc.lastX), far = crabSafeX(x0 + dir * 26);
      mc.act = { type: 'scatter', start: S.t + (idx % 2), segs: [mkSeg(5, x0, far, 'walk', { arc: 6 }), mkSeg(4, far, far, 'still', { face: -dir }), mkSeg(9, far, x0, 'walk')] };
    });
    if (hit) S.rb('mini_crabs');
  };
  const runCrabChase = (force) => {
    const now = nowMs(), cat = S.ac.cat || S.mA().find((a) => a.kind === 'cat') || S.mA()[0];
    if (!cat || !S.mp || S.rm || S.dz || !actorFree(cat, now) || (!force && S.sBs())) return false;
    const mc = nearestFreeCrab(cat.x + 48); if (!mc || mc.inPropHold) return false;
    const x0 = crabSafeX(mc.lastX, true), crabLeft = x0 + 32 < cat.x + 48, tx = crabSafeX(crabLeft ? cat.x - 26 : cat.x + 58, !cat.inPropHold), catDir = crabLeft ? -1 : 1;
    const dist = abs(tx - x0), approach = clamp(round(dist / 7), 3, 36), flee = clamp(round(dist / 10), 4, 28);
    mc.act = { type: 'chase', start: S.t + 1, segs: [mkSeg(approach, x0, tx, 'walk'), mkSeg(6, tx, tx, 'wave', { face: -catDir }), mkSeg(flee, tx, x0, 'walk', { hop: true })] };
    const serial = (S.cSr += 1), t0 = (approach + 1) * TICK;
    const alive = () => serial === S.cSr && !S.off && !S.rm && S.ac[cat.id] === cat && !cat.dragging && !cat.stackedOn && !S.dz;
    S.lt(t0, () => { if (alive()) { startClip(cat, 'wow', 500, { sym: 'bang' }); renderAllFrames(); } });
    S.lt(t0 + 500, () => { if (alive()) startClip(cat, 'walk', 1200, { patrolDir: catDir, mirror: catDir > 0, sym: 'spark', symDurationMs: 600 }); });
    S.lt(t0 + 1750, () => { if (alive()) { startClip(cat, 'tilt', 900, { rot: -9, sym: 'q' }); renderAllFrames(); } });
    S.lt(t0 + 2750, () => { if (alive() && !S.sBs()) S.rHP0(true); });
    return true;
  };
  const runCrabRide = (force) => {
    const now = nowMs(), clawd = S.ac.clawd || S.mA().find((a) => a.kind === 'clawd') || S.mA()[0];
    if (!clawd || !S.mp || S.rm || S.dz || S.ym !== 'none' || !actorFree(clawd, now) || S.fDR(clawd.id) || (!force && S.sBs())) return false;
    const mc = nearestFreeCrab(clawd.x + 48); if (!mc) return false;
    const x0 = crabSafeX(mc.lastX), clawdX0 = clawd.x, headX = crabSafeX(round(clawd.x + 16)), headY = clawd.kind === 'clawd' ? -22 : -19;
    const side = x0 + 32 < clawd.x + 48 ? -1 : 1, sideX = crabSafeX(headX + side * 36), approach = max(1, min(36, round(abs(sideX - x0) / 7))), SIT = 22;
    const act = {
      type: 'ride', start: S.t + 1,
      segs: [mkSeg(approach, x0, sideX, 'walk'), mkSeg(4, sideX, headX, 'trick', { y1: headY, arc: 10 }), mkSeg(SIT, headX, headX, 'sit', { y0: headY, y1: headY, face: -side }), mkSeg(4, headX, sideX, 'trick', { y0: headY, arc: 8 }), mkSeg(max(2, approach), sideX, x0, 'walk')],
      abort: (segIdx) => segIdx >= 1 && segIdx <= 3 && (S.ac[clawd.id] !== clawd || clawd.dragging || clawd.stackedOn || S.fDR(clawd.id) || clawd.y !== 0 || abs(clawd.x - clawdX0) > 2 || S.ym !== 'none' || S.dz),
      onAbort: () => { if (clawd.overridePose === 'carry') clawd.overrideUntil = 0; },
    };
    mc.act = act; const tLand = (1 + approach + 4) * TICK;
    S.lt(tLand, () => { if (mc.act !== act || S.ac[clawd.id] !== clawd) return; startClip(clawd, 'carry', SIT * TICK + 60); renderAllFrames(); });
    S.lt(tLand + (SIT + 4) * TICK, () => { if (mc.act !== act || S.ac[clawd.id] !== clawd) return; startClip(clawd, 'happy', 700, { sym: 'spark' }); renderAllFrames(); });
    S.rb('mini_crabs', 0, now); return true;
  };
  const stepAndPaintChromaFx = () => {
    if (!chromaSparks.length) { if (!S.fxC || fxCanvas.width || fxCanvas.height) S.rFx(); return; }
    S.fxC = false;
    const wCss = max(240, S.rSW()), hCss = 160, tw = round(wCss * S.dpr), th = round(hCss * S.dpr);
    if (fxCanvas.style?.display === 'none') fxCanvas.style.display = '';
    if (fxCanvas.width !== tw || fxCanvas.height !== th) { fxCanvas.width = tw; fxCanvas.height = th; if (fxCanvas.style) { fxCanvas.style.width = `${wCss}px`; fxCanvas.style.height = `${hCss}px`; } }
    const ctx = fxCanvas._ctx || (fxCanvas._ctx = fxCanvas.getContext('2d'));
    if (!ctx) { chromaSparks.length = 0; S.rFx(); return; }
    ctx.setTransform(S.dpr, 0, 0, S.dpr, 0, 0); ctx.clearRect(0, 0, wCss, hCss); ctx.imageSmoothingEnabled = false;
    for (let i = chromaSparks.length - 1; i >= 0; i--) {
      const sp = chromaSparks[i]; sp.life += 1; if (sp.life > sp.maxLife) { chromaSparks.splice(i, 1); continue; }
      sp.x += sp.vx; sp.y += sp.vy; sp.vy += 0.28; ctx.fillStyle = sp.life % 3 === 1 ? '#FFFFFF' : sp.color;
      ctx.fillRect(round(sp.x / PX) * PX, round((hCss - 8 + sp.y) / PX) * PX, sp.size, sp.size);
    }
    if (!chromaSparks.length) S.rFx();
  };
  const evalRimQ = (a) => {
    if (!rim.on || !a) return [0, 0];
    const dx = S.eCx(a) - rim.x, fy = a.stackedOn ? S.fY(a) : a.y || 0, lv = round(rim.s * max(0, 1 - abs(dx) / 240) * max(0, 1 - abs(fy) / 48) * 5);
    return [lv, lv > 0 ? clamp(round(-dx / 75), -2, 2) : 0];
  };
  const renderAllFrames = (now = nowMs()) => {
    if (S.vSl()) { S.rcV(); return; }
    S.rsV(); S.sD(); S.rHP(false);
    const curHabMode = S.rHM(false), habLk = HABITAT_LIGHT_KIND[curHabMode] || '';
    const eSig = habLk ? `${curHabMode}|${S.rSW()}|${S.lTh() ? 1 : 0}|${S.rTK(habLk, !S.lTh())}` : curHabMode;
    if (S.pc && !S.rm && !S.dz && S.lCS !== S.t) { S.lCS = S.t; if (S.t % 3 === 0) S.cP = (S.cP + 1 / 12) % 1; }
    const mains = S.mA(), hasStack = mains.some((e) => e.stackedOn) || (S.mp && miniCrabs.some((e) => e.stackedOn));
    if (hasStack) S.sSk();
    let movedAny = false;
    for (const id of S.ids) {
      const a = S.ac[id]; if (!a || !a.canvas) continue;
      if (a.typeWriteUntil > 0 && S.t !== a.typeWriteTick) {
        const twRem = a.typeWriteUntil - now; a.typeWriteUntil = 0;
        if (twRem > 0 && !S.rm && !S.dz && !a.dragging && !a.stackedOn && !(a.overridePose && now < a.overrideUntil)) startClip(a, 'write', twRem, { face: 'left', sym: 'note' });
      }
      if (!a.dragging && !a.ballisticActive && !a.leap && !a.stackedOn && a.y < -0.4) S.sEB(a, 0, 0, { noSnap: true });
      let pose = S.rPs(a, now); const st = S.sSt(a);
      if (pose === 'walk' && !a.dragging && !a.stackedOn && !a.leap && now < a.overrideUntil && !S.rm && a.walkStepTick !== S.t) {
        a.walkStepTick = S.t; movedAny = true; const { lo, hi } = S.eB(false, 0, true), stepPx = now < a.passBoostUntil ? 1.4 * 1.55 : 1.4;
        if (a.x > hi) { a.patrolDir = -1; a.x = max(lo, a.x - stepPx); } else if ((a.x = clamp(a.x + a.patrolDir * stepPx, lo, hi)) <= lo + 2 || a.x >= hi - 2) a.patrolDir *= -1;
        if (hasStack) S.sSk();
      }
      if (a.stackedOn && a.perchUntil > 0 && now >= a.perchUntil && !a.dragging) { a.perchUntil = 0; const prevY = S.fY(a), jumpDir = a.kind === 'cat' ? 1 : -1; a.stackedOn = null; rstEnt(a, { keepFly: true }); a.y = prevY; S.sEB(a, jumpDir * 2.8, -3.6, { noSnap: true }); }
      if (a.leap && !a.dragging) {
        const lp = a.leap, k = min(1, (S.t - lp.startTick + 1) / max(1, lp.ticks));
        S.sCx(a, lp.cx0 + (lp.cx1 - lp.cx0) * k); a.y = -round(lp.peak * sin(PI * k)); pose = k < 1 ? 'spinHop' : 'idle';
        if (k >= 1) {
          a.leap = null; a.y = 0;
          const holder = lp.landOnto ? S.gE(lp.landOnto) : null;
          if (holder && !holder.dragging && S.gTM(holder.id).length < S.mTD()) { a.stackedOn = holder.id; a.perchUntil = now + 7600; a.sym = 'heart'; a.symUntil = now + 1000; S.pSq(a, [['happy', 1, 2, -1, 0]]); S.sSk(); }
          else { S.pSq(a, [['idle', 1, 2, -1, 0]]); S.eGS(); }
        }
        S.sSk();
      }
      if (a.stackedOn && pose === 'idle' && abs(a.balRot) > 1.5) pose = 'balance';
      const sym = S.ins ? S.ins.sym || null : a.sym && now < a.symUntil ? a.sym : S.dz && pose === 'sleep' ? dozeSymFor(a) : pose === 'sleep' || pose === 'loaf' ? (S.t % 8 < 4 ? 'z1' : 'z2') : pose === 'angry' ? 'vein' : null;
      const localTick = S.ins ? S.ins.tick : pose === 'write' ? (S.tr >= 3 ? S.t : floor(S.t / 2)) : S.t;
      const fx = updateIdleFx(a, pose, now); a.lastFx = fx;
      const hasRider = Boolean(S.fDR(id)), effectivePose = S.ins ? S.ins.pose : hasRider && pose === 'idle' ? 'squash' : pose;
      const nodOffset = (effectivePose === 'sulk' && !S.rm && !S.ins ? (S.t % 4 < 2 ? 0 : -PX) : 0) + (st?.lift && !S.rm ? st.lift * PX : 0);
      const sqW = S.ins ? S.ins.sqW : st ? st.sqW : 0; let sqH = S.ins ? S.ins.sqH : st ? st.sqH : 0;
      if (!S.ins && !st && hasRider && pose !== 'idle') sqH = -1; a.lastSq = { w: sqW, h: sqH };
      const ftk = S.t - a.forceTwitchStart, forcedTwitch = ftk >= 0 && ftk < 4 && ftk !== 2 ? a.forceTwitchSide : null;
      const crystalActive = id === 'clawd' && S.or && !hasRider && !crabRiding(), cBob = !S.rm && floor(S.t / 6) % 2 === 1, noSh = a.dragging || a.y < -2 || !!a.stackedOn;
      const blinkStage = S.ins ? null : fx.blinkStage, breath = S.ins ? false : fx.breath, earTwitch = S.ins ? null : forcedTwitch || fx.earTwitch, clawSnap = S.ins ? null : fx.clawSnap, eyeScan = S.ins ? 0 : a.eyeScan || fx.glance;
      const isChromaCat = a.kind === 'cat' && S.pc, phaseBucket = isChromaCat ? round(S.cP * 12) : 0, earSparkPhase = isChromaCat ? floor(S.t / 2) % 10 : -1;
      const flip = S.ins ? S.ins.mirror : !!a.mirror, snappedTy = round(Number(nodOffset || 0) / PX) * PX, rc = a.lastRender, cw = a.canvas.width, ch = a.canvas.height;
      const ek = !S.ins && !st && !a.dragging && !a.ballisticActive && !a.leap && !(a.y < -3) && (effectivePose === 'idle' || effectivePose === 'sleep' || effectivePose === 'loaf')
        ? [effectivePose, effectivePose === 'idle' ? (a.kind === 'clawd' || S.rm ? 0 : floor(localTick / 3) & 1) : effectivePose === 'loaf' && a.kind === 'cat' ? (floor(localTick / 4) & 1) : 0, sym, blinkStage, breath, earTwitch, clawSnap, eyeScan, crystalActive && (cBob ? 2 : 1), noSh, flip, hasRider, isChromaCat && `${phaseBucket}_${earSparkPhase}`, S.rSg, eSig, round(a.x), round(a.stackedOn ? S.fY(a) : a.y || 0), a.kind === 'clawd' && S.wn ? 1 : 0].join('|')
        : null;
      if (ek && rc.poseKey === effectivePose && rc.ek === ek && rc.cw === cw && rc.ch === ch) { perfStats.canvasSkips += 1; perfStats.evalSkips += 1; continue; }
      const layers = buildClipLayers(a.kind, effectivePose, localTick, { clipTick: S.ins ? S.ins.tick : max(0, S.t - a.clipStartTick), sym, blinkStage, breath, earTwitch, clawSnap, clipParam: a.clipParam, reduced: S.rm, crystal: crystalActive, crystalBob: cBob, eyeScan, noShadow: noSh, winter: a.kind === 'clawd' && S.wn, dir: a.faceDir || (a.vx < 0 || a.patrolDir < 0 ? 'left' : 'right') });
      if (isChromaCat && !S.rm && (a.dragging || a.leap || a.y < -3 || st?.lift || (effectivePose === 'walk' && now < a.overrideUntil))) S.sCB(S.eCx(a), S.fY(a) - 6, 1, true);
      const rulerOn = !!S.ins?.ruler, [bLv, bDir] = S.ins ? [0, 0] : evalRimQ(a);
      const hL = S.ins ? null : a.dragging || a.ballisticActive ? a._habL || null : S.eHL(a, curHabMode, true);
      const hLv = hL ? hL.lv : 0, hDir = hL ? hL.dir : 0, hTone = hL ? hL.tone : 'amber', hDark = hL ? hL.dark : true;
      const tintState = `${a.kind}:${crystalActive ? 1 : 0}:${rulerOn ? 1 : 0}:${isChromaCat ? `p${phaseBucket}_${earSparkPhase}` : '0'}${bLv ? `:r${bLv}_${bDir}_${rim.t}_${rim.d ? 1 : 0}` : ''}${hLv ? `:h${hLv}_${hDir}_${hTone}_${hDark ? 1 : 0}` : ''}`;
      const frameIdx = computeLayersFrameIdx(layers); rc.ek = ek;
      if (rc.poseKey === effectivePose && rc.frameIdx === frameIdx && rc.flip === flip && rc.tintState === tintState && rc.tyPx === snappedTy && rc.sqW === sqW && rc.sqH === sqH && rc.cw === cw && rc.ch === ch) perfStats.canvasSkips += 1;
      else {
        Object.assign(rc, { poseKey: effectivePose, frameIdx, flip, tintState, tyPx: snappedTy, sqW, sqH, cw, ch });
        const colorResolver = isChromaCat ? (c2, gx, gy, pal) => (c2 === '#' ? evalChromaColorAt(gx, gy, S.cP, false) : c2 === 's' ? evalChromaColorAt(gx, gy, S.cP, true) : pal[c2]) : null;
        const overlayPainter = rulerOn || (isChromaCat && (earSparkPhase < 3 || (earSparkPhase >= 5 && earSparkPhase < 8))) ? (c2, oxG, oyG, pxS) => {
          if (isChromaCat && (earSparkPhase < 3 || (earSparkPhase >= 5 && earSparkPhase < 8))) {
            const leftEar = earSparkPhase < 3, sx = (oxG + (leftEar ? 2 : 13)) * pxS, sy = (oyG - 3) * pxS;
            c2.fillStyle = '#FFFFFF'; c2.fillRect(sx, sy, pxS, pxS);
            if (earSparkPhase === 1 || earSparkPhase === 6) { c2.fillRect(sx - pxS, sy, pxS, pxS); c2.fillRect(sx + pxS, sy, pxS, pxS); c2.fillRect(sx, sy - pxS, pxS, pxS); c2.fillRect(sx, sy + pxS, pxS, pxS); }
          }
          if (rulerOn) { c2.fillStyle = 'rgba(234,67,53,0.92)'; c2.fillRect(0, (oyG + 10) * pxS - 1, (oxG + 20) * pxS, 1); }
        } : null;
        const rimPainter = bLv > 0 || hLv > 0 ? (c2, cvW, oxG, oyG, pxS) => {
          if (typeof c2.createRadialGradient !== 'function') return;
          const by = (oyG + 10) * pxS; c2.save(); c2.globalCompositeOperation = 'source-atop';
          const paintG = (gx, gy, r, rx, ry, rw, rh, c0, a0, c1, a1, st1) => {
            const g = c2.createRadialGradient(gx, gy, 0, gx, gy, r);
            g.addColorStop(0, `rgba(${c0},${a0.toFixed(3)})`); if (c1) g.addColorStop(st1, `rgba(${c1},${a1.toFixed(3)})`); g.addColorStop(1, `rgba(${c1 || c0},0)`);
            c2.fillStyle = g; c2.fillRect(rx, max(0, ry), rw, rh);
          };
          if (bLv > 0) { const p = RIM_PALS[rim.t] || RIM_PALS.default, o = rim.d ? 0 : 2, lv = (bLv / 5) * (rim.d ? 1 : 0.65), gx = (oxG + 8) * pxS + bDir * 9; paintG(gx, by + 2, 34, 0, by - 30, cvW, 30, p[o], 0.36 * lv, p[o + 1], 0.16 * lv, 0.5); paintG(gx, by, 26, 0, by - pxS, cvW, pxS, p[o], 0.3 * lv); }
          if (hLv > 0) {
            const p = RIM_PALS[hTone] || RIM_PALS.amber, o = hDark ? 0 : 2, lv = (hLv / 10) * (bLv > 0 ? 0.85 : 1), topY = (oyG - 2) * pxS, bodyH = 12 * pxS, midY = (oyG + 5) * pxS;
            if (hDir) { const pos = hDir > 0, rx1 = pos ? (oxG + 10.5) * pxS : 0; paintG((oxG + (pos ? 16.5 : -0.5)) * pxS, midY, 7 * pxS, rx1, topY, pos ? cvW - rx1 : (oxG + 5.5) * pxS, bodyH, p[o], 0.36 * lv, p[o + 1], 0.14 * lv, 0.48); paintG((oxG + (pos ? 15.5 : 0.5)) * pxS, midY, 4.5 * pxS, (oxG + (pos ? 13.5 : -1)) * pxS, topY, 3.5 * pxS, bodyH, p[o], 0.44 * lv); }
            else { paintG((oxG + 8) * pxS, (oyG - 2.5) * pxS, 9.5 * pxS, (oxG - 0.5) * pxS, (oyG - 3.5) * pxS, 17 * pxS, 5 * pxS, p[o], 0.3 * lv, p[o + 1], 0.11 * lv, 0.55); paintG((oxG - 0.5) * pxS, midY, 5 * pxS, (oxG - 0.5) * pxS, (oyG - 1) * pxS, 2.8 * pxS, 11 * pxS, p[o], 0.28 * lv); paintG((oxG + 16.5) * pxS, midY, 5 * pxS, (oxG + 13.7) * pxS, (oyG - 1) * pxS, 2.8 * pxS, 11 * pxS, p[o], 0.28 * lv); c2.globalCompositeOperation = 'destination-over'; paintG((oxG + 8) * pxS, midY, 12.5 * pxS, 0, (oyG - 5) * pxS, cvW, 16 * pxS, p[o], 0.16 * lv, p[o + 1], 0.06 * lv, 0.52); }
          }
          c2.restore();
        } : null;
        renderPixelLayers(a.canvas, S.dpr, 8, 17, PX, PALETTES[a.kind], layers, { ctx: a._ctx, mirror: flip, tyPx: snappedTy, sqW, sqH, rotDeg: 0, colorResolver, overlayPainter, rimPainter });
        perfStats.canvasDraws += 1;
      }
    }
    const nextMiniDisplay = S.mp ? 'flex' : 'none';
    if (S.lMD !== nextMiniDisplay) { S.lMD = nextMiniDisplay; miniGroupEl.style.display = nextMiniDisplay; }
    if (S.mp) {
      S.sMD(true); const { lo: crabMinX, hi: crabMaxPx } = S.eB(true, 0, true);
      if (!S.rm && !S.dz && S.ym !== 'peek' && S.cSt !== S.t) {
        S.cSt = S.t;
        const crabEvs = stepMiniCrabCorridor(miniCrabs.filter((mc) => !mc.dragging && !mc.ballisticActive && !mc.stackedOn && !mc.leap && mc.y === 0 && !mc.inPropHold), { minX: crabMinX, maxX: crabMaxPx, contactDist: 26, nowTick: S.t });
        if (crabEvs.length) S.ri(crabEvs[0].type, crabEvs[0].pair, now);
      }
      S.sSk();
      miniCrabs.forEach((mc, idx) => {
        const anim = MINI_ANIM_FRAMES[mc.id], moving = !S.rm && !S.dz && S.ym !== 'peek';
        if (mc.stackedOn && mc.perchUntil > 0 && now >= mc.perchUntil && !mc.dragging) { mc.perchUntil = 0; const prevY = S.fY(mc), jumpDir = idx % 2 === 0 ? -1 : 1; mc.stackedOn = null; mc.y = prevY; S.sEB(mc, jumpDir * 2.8, -3.6, { noSnap: true }); }
        if (mc.leap && !mc.dragging) {
          const lp = mc.leap, k = min(1, (S.t - lp.startTick + 1) / max(1, lp.ticks));
          S.sCx(mc, lp.cx0 + (lp.cx1 - lp.cx0) * k); mc.y = -round(lp.peak * sin(PI * k));
          if (k >= 1) { mc.leap = null; mc.y = 0; const holder = lp.landOnto ? S.gE(lp.landOnto) : null; if (holder && !holder.dragging && S.gTM(holder.id).length < S.mTD()) { mc.stackedOn = holder.id; mc.perchUntil = now + 7200; S.sSk(); } else S.eGS(); }
        }
        const cycle = (S.t + idx * 7) % 24, isTrick = moving && !mc.stackedOn && cycle >= 18, inBump = moving && S.t < mc.bumpUntilTick, inPassHop = moving && S.t < mc.passHopUntilTick;
        let sprite = mc.dragging ? (S.t % 2 === 0 ? anim.walkB : MINI_SPRITES[mc.id]) : mc.leap || inBump || (isTrick && !inPassHop) || (mc.stackedOn && cycle >= 20) ? anim.trick : !mc.stackedOn && moving && S.t % 4 >= 2 ? anim.walkB : MINI_SPRITES[mc.id];
        if (S.t >= mc.nextBlink) { mc.blinkAt = S.t; mc.nextBlink = S.t + S.tIn(2600, 6500); }
        if (!mc.dragging && S.t - mc.blinkAt >= 0 && S.t - mc.blinkAt < 2 && !isTrick && !inBump) sprite = miniBlinkFrame(sprite);
        const tc = cycle - 18; let hopPx = 0;
        if (!mc.dragging && !mc.stackedOn && !mc.leap) {
          if (inPassHop) { const rem = mc.passHopUntilTick - S.t; hopPx = rem === 2 || rem === 3 ? -4 : -2; }
          else if (inBump) hopPx = -2;
          else if (moving) hopPx = (isTrick ? (tc === 1 || tc === 2 ? -1 : 0) : (S.t + idx * 3) % 14 === 0 ? -1 : 0) * 2;
        }
        const actPos = !mc.dragging && !mc.stackedOn && !mc.leap ? miniActPose(mc, sprite, anim) : null;
        const targetSprite = actPos ? actPos.sprite : sprite, targetMirror = actPos ? !!actPos.mirror : !!(moving && mc.dir < 0), targetTy = actPos ? actPos.hopPx : hopPx, mcDirect = S.sDM(mc, mc.canvas);
        let targetX, targetY;
        if (mc.stackedOn && !mc.dragging) { targetX = S.snC(S.eCx(S.gTR(mc.id) || mc) - 32, mcDirect); targetY = S.snC(S.fY(mc) + (S.ym === 'peek' ? 7 : 0), mcDirect); mc.px = targetX; mc.lastX = round(targetX); }
        else if (actPos) { targetX = actPos.x; targetY = actPos.y; if (actPos.y === 0) mc.px = mc.lastX = clamp(actPos.x, crabMinX, crabMaxPx); }
        else { targetX = S.snC(mc.dragging ? mc.px : clamp(moving ? mc.px : (mc.px ?? mc.x), crabMinX, crabMaxPx), mcDirect); targetY = S.snC((mc.y || 0) + (S.ym === 'peek' && !mc.dragging && !mc.stackedOn && !mc.leap ? 2 : 0), mcDirect); mc.lastX = round(targetX); }
        const mz = S.mZ(mc); if (!mc.canvas) return;
        const mKey = `${computeLayersFrameIdx([targetSprite])}|${targetMirror ? 1 : 0}|${targetTy}|${mc.canvas.width}`;
        if (mc.lastFrameKey !== mKey) { mc.lastFrameKey = mKey; renderPixelLayers(mc.canvas, S.dpr, 2, 5, 2, PALETTES[mc.id], [targetSprite], { ctx: mc._ctx, mirror: targetMirror, tyPx: targetTy }); }
        S.aMX(mc, targetX, targetY, mz, mc.dragging || mc.ballisticActive ? mc.rot : 0);
      });
    } else { miniCrabs.forEach((mc) => { mc.act = mc.stackedOn = null; mc.dragging = mc.ballisticActive = false; mc.rot = mc.y = 0; }); S.sDA(); }
    const draggingMain = mains.find((a) => a.dragging);
    if (movedAny || draggingMain || hasStack || S.mp || mains.some((a) => a.leap || a.ballisticActive)) S.eGS(draggingMain ? draggingMain.id : (miniCrabs.find((m) => m.dragging) || {}).id || null);
    for (const a of mains) S.aAX(a, now);
    if (S.mp) { const mpY = S.ym === 'peek' ? 2 : 0; for (const mc of miniCrabs) if (!mc.dragging && !mc.ballisticActive && !mc.stackedOn && !mc.act && !mc.leap && mc.y === 0) { S.sDM(mc, mc.canvas); S.aMX(mc, round(mc.px), mpY, null, 0); } }
    if (chromaSparks.length || !S.fxC) stepAndPaintChromaFx();
  };
  const startClip = (actor, pose, durationMs, opts = {}) => {
    const now = nowMs(); actor.overridePose = pose; actor.overrideUntil = now + durationMs; actor.overrideRot = opts.rot || 0;
    actor.mirror = !!opts.mirror; actor.faceDir = opts.face || null; actor.clipParam = opts.param ?? null; actor.clipStartTick = S.t;
    if (opts.sym) { actor.sym = opts.sym; actor.symUntil = now + (opts.symDurationMs || durationMs); }
    if (opts.patrolDir) actor.patrolDir = opts.patrolDir;
  };
  const rstEnt = (ent, opts = {}) => {
    if (!ent) return;
    if (!opts.keepFly) ent.flying += 1; if (!opts.keepBallistic) ent.ballisticActive = false; ent.leap = null; if (!opts.keepVel) ent.vx = ent.vy = 0; ent.rot = 0;
    if (S.iM(ent)) { if (!opts.keepAct) ent.act = null; return; }
    if (!opts.keepPose) { ent.overridePose = null; ent.overrideUntil = 0; }
    ent.typeWriteUntil = 0; ent.overrideRot = ent.balRot = 0; if (!opts.keepMirror) ent.mirror = false; ent.faceDir = ent.clipParam = null; if (!opts.keepSeq) ent.seq = ent.seqThen = null;
  };
  const freezeMotion = () => {
    chromaSparks.length = 0; S.rFx();
    for (const a of S.mA()) { rstEnt(a, { keepPose: a.overridePose && a.overridePose !== 'walk' && a.overridePose !== 'dangle' }); a.passBoostUntil = 0; if (!a.stackedOn) a.y = 0; if (a.overridePose === 'carry') a.overrideUntil = 0; }
    miniCrabs.forEach((mc) => { rstEnt(mc, { keepAct: Boolean(mc.act?.type === 'wave') }); mc.bumpUntilTick = mc.passHopUntilTick = mc.cooldownTick = -1; if (!mc.stackedOn) { mc.y = 0; mc.px = mc.lastX = mc.x; } });
    S.rHP0(false);
  };
  const toggleChromaResonance = (now, targetCat = null) => {
    S.pc = !S.pc; S.wCS(S.pc);
    const cat = targetCat || S.ac.cat || S.mA().find((a) => a.kind === 'cat') || S.ld(); if (!cat) return;
    rstEnt(cat);
    if (S.pc) { S.sCB(S.eCx(cat), S.fY(cat) - 18, 12, false); S.pSq(cat, S.hSt('spinHop')); cat.sym = 'spark'; cat.symUntil = now + 1500; S.ri('chromaAwaken', cat.id, now); }
    else { S.sCB(S.eCx(cat), S.fY(cat) - 16, 6, true); startClip(cat, 'groom', 800, { sym: 'note' }); S.ri('chromaRest', cat.id, now); }
  };

  Object.assign(S, {
    uBl: updateBalance, cHC: crabHostCenter, cSX: crabSafeX, aFr: actorFree, mSg: mkSeg, wCr: crabsWave,
    scC: scatterCrabsNear, rCC: runCrabChase, rCR: runCrabRide, eRQ: evalRimQ, rAFm: renderAllFrames, sCl: startClip,
    rEn: rstEnt, fMz: freezeMotion, tCR: toggleChromaResonance,
  });
});
