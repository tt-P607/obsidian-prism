(function (root, mod) {
  if (typeof module === 'object' && module.exports) module.exports = mod;
  else (root.__agDualMascotRigParts || (root.__agDualMascotRigParts = {})).stageTheater = mod;
})(typeof globalThis !== 'undefined' ? globalThis : window, function attachStageTheaterAndPhysics(S, B, _A, _R, P) {
  'use strict';

  const { max, min, round, abs, floor, random } = Math;
  const { PX, TICK, clamp, isFin, isFn, hasOwn, nowMs } = B, { chooseObstacleAction } = P;
  const { ms: miniCrabs, cG: chromaGates, cT: chromaTapTimes } = S;
  S.dSr = 0;

  const clearDoze = (now = nowMs()) => { if (S.dz && !S.hS() && !S.hD()) { S.dz = false; S.dAt = 0; S.lAc = now; } };
  const isActorSleepingPose = (a, now = nowMs()) => {
    if (!a || S.iM(a)) return false;
    if (S.dz) return true;
    return !S.iW(a) && now >= (a.awakeUntil || 0) && (S.st || ((a.kind === 'cat' || a.kind === 'whale') && floor(now / 9000) % 2 === 1));
  };
  const triggerPoke = (actor, fromPointer) => {
    if (!actor) return;
    const now = nowMs(), woke = Boolean(actor._wokeOnDown || isActorSleepingPose(actor, now));
    actor._wokeOnDown = false; clearDoze(now); if (woke) actor.awakeUntil = now + 20000; S.mAc();
    if (fromPointer && woke) {
      actor.flying += 1; actor.seq = null; actor.pokeCount = 0; actor.lastPokeAt = now;
      S.sCl(actor, 'sulk', 1100, { mirror: true, sym: 'vein' }); S.ri('sleepWakeGrumpy', actor.id, now); S.rAFm(now); return;
    }
    if (actor.kind === 'cat' && S.gTM(actor.id).length >= 2 && (S.pc || (chromaGates.tuned && chromaGates.forged))) {
      while (chromaTapTimes.length && now - chromaTapTimes[0] > 2600) chromaTapTimes.shift();
      chromaTapTimes.push(now);
      if (chromaTapTimes.length >= 4) { chromaTapTimes.length = 0; actor.pokeCount = 0; S.tCR(now, actor); S.rAFm(now); return; }
      S.sCl(actor, 'happy', 550, { sym: 'spark' }); S.rb('poke', actor.kind, now); S.rAFm(now); return;
    }
    if (now - actor.lastPokeAt > 4500) actor.pokeCount = 0;
    actor.pokeCount += 1; actor.lastPokeAt = now; const inTower = S.gTM(actor.id).length >= 2;
    if (actor.pokeCount === 1) {
      const fp = actor.kind === 'cat' && random() < 0.45 ? 'groom' : actor.kind === 'dragon' && random() < 0.55 ? 'dragonFlame' : actor.kind === 'whale' && random() < 0.55 ? 'whaleSpout' : 'happy';
      S.sCl(actor, fp, fp === 'dragonFlame' || fp === 'whaleSpout' ? 1400 : 750, { sym: 'spark' });
      if (fromPointer && !inTower) startEntityBallistic(actor, 0, -4.4, { anticipate: true });
    } else if (actor.pokeCount === 2) { actor.flying += 1; actor.seq = null; S.sCl(actor, 'jiggle', 950, { sym: 'note' }); }
    else if (actor.pokeCount === 3) { actor.flying += 1; S.sCl(actor, 'tilt', 1100, { rot: -9, sym: 'q' }); }
    else if (actor.pokeCount === 4) { S.sCl(actor, 'wow', 950, { sym: 'bang' }); if (fromPointer && !inTower) startEntityBallistic(actor, 0, -3.2, { anticipate: true }); }
    else { actor.flying += 1; actor.pokeCount = 0; S.sCl(actor, 'sulk', 3200, { mirror: true, sym: 'vein' }); }
    S.rb('poke', actor.kind, now); S.rAFm(now);
  };

  const DAILY_BASE = 'letter,plant,butterfly,walk'.split(',');
  const DAILY_POOL = {
    clawd: [...'polish,eat,stretch,spinHop,wave,yawn'.split(','), ...DAILY_BASE],
    cat: [...'groom,eatFish,chaseDot,catStretch,yawnStretch'.split(','), ...DAILY_BASE],
    dragon: [...'dragonFlame,polish,eat,stretch,spinHop,wave,yawn'.split(','), ...DAILY_BASE],
    whale: [...'whaleSpout,eatFish,spinHop,wave,yawn'.split(','), ...DAILY_BASE],
  };
  const DAILY_WEIGHTS = { wave: 1.3, yawn: 0.6, yawnStretch: 1.1, dragonFlame: 2.2, whaleSpout: 2.2 };
  const NIGHT_BOOST = new Set(['yawn', 'yawnStretch', 'stretch', 'catStretch']);
  const CLIP_MS = { wave: 1500, yawn: 1300, yawnStretch: 2200, dragonFlame: 2400, whaleSpout: 2400 };
  const isLateNight = () => { const h = new Date().getHours(); return h >= 23 || h < 5; };
  const pickDaily = (pool) => {
    const night = isLateNight(), ws = pool.map((k) => (DAILY_WEIGHTS[k] ?? 1) * (night && NIGHT_BOOST.has(k) ? 3 : 1));
    let r = random() * ws.reduce((s, w) => s + w, 0);
    for (let i = 0; i < pool.length; i++) { r -= ws[i]; if (r < 0) return pool[i]; }
    return pool[pool.length - 1];
  };
  const EGGS = ['onFire', 'cheerSticks', 'rickroll', 'siren'];
  const DUETS = [['chatGreet', 0.4], ['lookNod', 0.25], ['catRub', 0.2], ['readAlong', 0.15]];
  const pickDuet = () => { let r = random(); for (const [k, w] of DUETS) if ((r -= w) < 0) return k; return 'chatGreet'; };
  const stageBusy = () => S.st || S.er || S.ym !== 'none' || S.mA().some((a) => a.dragging || a.stackedOn) || miniCrabs.some((m) => m.dragging || m.stackedOn);

  const THEATER_SCRIPTS = {
    lookNod(ctx) {
      const steps = [];
      for (let i = 0; i < ctx.mains.length; i += 2) {
        const a = ctx.mains[i], b = ctx.mains[i + 1];
        if (b) { const f = S.fTw(a, b); steps.push([0, a.id, 'lookNod', 2000, { face: f, param: 5 }], [0, b.id, 'lookNod', 2000, { face: f === 'right' ? 'left' : 'right', param: 9 }]); }
        else steps.push([0, a.id, 'lookNod', 2000, { face: 'left', param: 5 }]);
      }
      return { dur: 2500, steps };
    },
    readAlong: (ctx) => ({ dur: 2500, steps: ctx.mains.map((a, idx) => [0, a.id, 'readAlong', 1600, idx % 2 === 0 ? { sym: 'note' } : {}]) }),
    chatGreet: (ctx) => ({
      dur: 2500,
      steps: [...ctx.mains.map((a) => (a.kind === 'dragon' ? [0, a.id, 'dragonFlame', 2200, { sym: 'spark' }] : a.kind === 'whale' ? [0, a.id, 'whaleSpout', 2200, { sym: 'heart' }] : a.kind === 'cat' ? [0, a.id, 'chatGreet', 2400, { mirror: true, sym: 'note' }] : [0, a.id, 'chatGreet', 2400, { sym: 'heart' }])), [0, 'crabsWave']],
    }),
    catRub(ctx) {
      const cat = ctx.mains.find((a) => a.kind === 'cat'), buddy = ctx.mains.find((a) => a !== cat && a.kind === 'clawd') || ctx.mains.find((a) => a !== cat);
      if (!cat || !buddy) return THEATER_SCRIPTS.chatGreet(ctx);
      const dir = buddy.x < cat.x ? -1 : 1, wt = min(16, round(max(0, abs(buddy.x - cat.x) - 46) / 1.4)), wm = wt * TICK, steps = [];
      if (wt >= 2) steps.push([0, cat.id, 'walk', wm, { patrolDir: dir }]);
      steps.push([wm, cat.id, 'groom', 1600, { mirror: dir < 0 }], [wm + 400, buddy.id, 'pet', 1300, { sym: 'heart' }]);
      if (wt >= 2) steps.push([wm + 1700, cat.id, 'walk', wm, { patrolDir: -dir }]);
      steps.push([wm * 2 + 1800, 'resetHome']);
      return { dur: wm * 2 + 2000, steps };
    },
  };
  const runDuet = (name) => {
    const now = nowMs(), mains = S.mA();
    if (!mains.length) { if (S.mp) { S.wCr(); S.rAFm(now); } return; }
    const spec = (THEATER_SCRIPTS[name] || THEATER_SCRIPTS.chatGreet)({ mains, now }), serial = (S.dSr += 1);
    S.du = now + (spec.dur || 2500);
    const alive = () => serial === S.dSr && !S.off && !stageBusy() && !S.rm && !S.hS() && !S.wB();
    const exec = (step) => { const [, who, pose, dur, opts] = step; if (who === 'crabsWave') S.wCr(); else if (who === 'resetHome') S.rHP0(false); else if (isFn(who)) who(); else if (hasOwn(S.ac, who) && S.ac[who]) S.sCl(S.ac[who], pose, dur, opts || {}); };
    for (const st of spec.steps) { if (!st[0]) exec(st); else S.lt(st[0], () => { if (alive()) { exec(st); S.rAFm(); } }); }
    S.rAFm(now);
  };
  const canTheater = () => !S.off && !S.dz && !S.pk && !S.hDt() && !S.hD() && !S.hS() && !S.wB() && !S.pOp();
  const pickNextTheater = () => {
    if (S.off || S.hDt() || S.pk) { S.tTm = 0; return; }
    if (!stageBusy() && !S.rm && canTheater()) {
      const now = nowMs(), mains = S.mA(), allIdle = mains.every((a) => !a.overridePose || now >= a.overrideUntil), crabBusy = miniCrabs.some((mc) => mc.act);
      if (!mains.length) { if (S.mp && !crabBusy && random() < 0.35) { S.wCr(); S.rAFm(now); } }
      else if (S.mp && allIdle && !crabBusy && random() < 0.18) { const r = random(); if (r < 0.4 ? S.rCC?.(false) : r < 0.8 ? S.rCR(false) : (S.wCr(), true)) S.rAFm(now); }
      else if (allIdle && random() < 0.3) runDuet(pickDuet());
      else {
        const target = mains[S.tCr % mains.length]; S.tCr += 1;
        if (!target.overridePose || now >= target.overrideUntil) {
          if (random() < 0.06) S.sCl(target, EGGS[floor(random() * EGGS.length)], 3800);
          else {
            const pool = (DAILY_POOL[target.kind] || DAILY_POOL.clawd).filter((c) => !target.inPropHold || c !== 'walk');
            const clip = pickDaily(pool.length ? pool : ['idle']);
            S.sCl(target, clip, CLIP_MS[clip] || 3600, { patrolDir: random() < 0.5 ? -1 : 1 });
            if (clip === 'walk') {
              const backOk = () => !stageBusy() && !S.rm && S.ac[target.id] === target && !target.seq && target.y === 0 && !S.hS() && !target.inPropHold;
              S.lt(3700, () => { if (backOk()) S.sCl(target, 'walk', 3600, { patrolDir: -target.patrolDir }); });
              S.lt(7400, () => { if (backOk()) S.rHP0(true); });
            }
          }
          S.rAFm(now);
        }
      }
    }
    S.tTm = canTheater() ? setTimeout(pickNextTheater, 4600 + round(random() * 2600)) : 0;
  };
  const scheduleTheater = (delayMs) => { clearTimeout(S.tTm); S.tTm = canTheater() ? setTimeout(pickNextTheater, delayMs ?? 4600 + round(random() * 2600)) : 0; };

  const trySnapOntoTower = (mover, now = nowMs()) => {
    if (!mover || mover.dragging) return false;
    const moverChain = S.gTM(mover.id), maxDepth = S.mTD(), moverCx = S.eCx(mover), moverFootY = mover.y || 0, seenRoots = new Set(moverChain);
    for (const cand of S.aE()) {
      const root = S.gTR(cand.id); if (!root || seenRoots.has(root.id)) continue; seenRoots.add(root.id);
      if (root.dragging || root.ballisticActive || root.leap || (root.y || 0) < -4) continue;
      if (!S.iM(root) && now < root.overrideUntil && ['onFire', 'siren', 'spinHop'].includes(root.overridePose)) continue;
      const baseChain = S.gTM(root.id); if (baseChain.length + moverChain.length > maxDepth) continue;
      const top = S.gE(baseChain[baseChain.length - 1]); if (!top || top.dragging || top.ballisticActive || top.leap || ((top.y || 0) < -2 && !top.stackedOn)) continue;
      const perchY = S.fY(top) - S.sH(top.id, mover);
      if (abs(moverCx - S.eCx(top)) <= 28 && moverFootY >= perchY - 24 && moverFootY <= perchY + 20) {
        S.rEn(mover, { keepFly: true }); mover.stackedOn = top.id; mover.y = mover.perchUntil = 0;
        if (!S.iM(mover)) { mover.overridePose = 'happy'; mover.overrideUntil = now + 950; mover.sym = 'heart'; mover.symUntil = now + 1100; S.pSq(mover, [['happy', 1, 2, -1]]); }
        S.sSk(); S.rb('tower_stack', 't:' + top.id, now); S.rAFm(now); return true;
      }
    }
    return false;
  };
  const startGravitySettle = (subRoot, targetHolderId) => {
    if (!subRoot) return;
    const subLen = S.gTM(subRoot.id).length;
    const landSettle = (holder, playAnim) => {
      subRoot.ballisticActive = false; subRoot.vx = subRoot.vy = subRoot.rot = subRoot.y = 0;
      if (holder) { subRoot.stackedOn = holder.id; if (playAnim && !S.iM(subRoot)) S.pSq(subRoot, [['idle', 1, 2, -1]]); S.sSk(); }
      else { subRoot.stackedOn = null; if (playAnim && !S.iM(subRoot)) S.pSq(subRoot, S.lSt(1)); S.eGS(); }
    };
    if (S.rm) { subRoot.flying += 1; const holder = targetHolderId ? S.gE(targetHolderId) : null; landSettle(holder && !holder.dragging && S.gTM(holder.id).length + subLen <= S.mTD() ? holder : null, false); S.rAFm(); return; }
    const settleId = (subRoot.flying += 1); subRoot.flightOwner = settleId; subRoot.ballisticActive = true; S.sDM(subRoot, S.iM(subRoot) ? subRoot.canvas : subRoot.el);
    let vy = 0.65, prev = nowMs();
    const step = (now) => {
      if (S.off || settleId !== subRoot.flying || subRoot.dragging) { if (S.off || subRoot.dragging || subRoot.flightOwner === settleId) subRoot.ballisticActive = false; return; }
      const k = max(0.5, min(2.5, (now - prev) / 16.6667)); prev = now;
      let holder = targetHolderId ? S.gE(targetHolderId) : null;
      if (holder && (holder.dragging || S.gTM(holder.id).includes(subRoot.id) || S.gTM(holder.id).length + subLen > S.mTD())) holder = null;
      const goalY = holder ? S.fY(holder) - S.sH(holder.id, subRoot) : 0;
      if (S.hD() || S.hS() || S.pk) { landSettle(holder, false); S.sTw(subRoot, now); S.rcV(); return; }
      if (holder) { const curCx = S.eCx(subRoot); S.sCx(subRoot, curCx + (S.eCx(holder) - curCx) * min(1, 0.35 * k)); }
      vy = min(14, vy + 0.54 * k); subRoot.y += vy * k; subRoot.vy = vy;
      if (subRoot.y >= goalY) { landSettle(holder, true); S.sTw(subRoot, now); S.rAFm(now); return; }
      S.sSk(); S.sTw(subRoot, now); S.rAF(step);
    };
    S.rAF(step);
  };
  const detachWithGravitySettle = (pulledId) => {
    const pulled = S.gE(pulledId); if (!pulled) return;
    const lowerHolderId = pulled.stackedOn || null, upperRider = S.fDR(pulledId);
    if (upperRider) { const ry = S.fY(upperRider), rx = S.eCx(upperRider); upperRider.stackedOn = null; upperRider.perchUntil = 0; S.rEn(upperRider, { keepFly: true }); S.sCx(upperRider, rx); upperRider.y = ry; }
    pulled.stackedOn = null; pulled.perchUntil = 0; if (upperRider) startGravitySettle(upperRider, lowerHolderId);
  };
  const dismountRidersSideHop = (baseId) => {
    const chain = S.gTM(baseId), idx = chain.indexOf(baseId);
    if (idx < 0 || idx >= chain.length - 1) return false;
    const snapshots = chain.slice(idx + 1).map((id) => S.gE(id)).filter(Boolean).map((r) => ({ r, footY: S.fY(r), cx: S.eCx(r) }));
    for (const s of snapshots) { s.r.stackedOn = null; s.r.perchUntil = 0; S.rEn(s.r, { keepFly: true }); s.r.y = s.footY; S.sCx(s.r, s.cx); }
    snapshots.forEach((s, i) => {
      const dir = i % 2 === 0 ? -1 : 1;
      if (S.rm) { S.sCx(s.r, s.cx + dir * (28 + i * 18)); s.r.y = 0; }
      else { const isM = S.iM(s.r); startEntityBallistic(s.r, dir * ((isM ? 2.6 : 2.8) + i * 0.6), (isM ? -3.5 : -3.8) - i * 0.4, { noSnap: true }); }
    });
    if (S.rm) { S.eGS(); S.rAFm(); }
    return true;
  };
  const triggerObstacleEncounter = (moverId, obstacleId, forcedAction = null) => {
    const mover = S.gE(moverId), obs = S.gE(obstacleId); if (!mover || !obs || mover.id === obs.id) return null;
    const now = nowMs(), obsRoot = S.gTR(obs.id) || obs; if (obsRoot.id === mover.id) return null;
    const moverCx = S.eCx(mover), obsCx = S.eCx(obsRoot), dir = moverCx <= obsCx ? 1 : -1;
    const landCx = obsCx + dir * (S.hW(obsRoot) + S.hW(mover) + 12), { minX, maxX } = S.sBX(), mHw = S.hW(mover);
    const canLeap = landCx >= minX + mHw + 2 && landCx <= maxX - mHw - 2, obsTowerLen = S.gTM(obsRoot.id).length;
    const canPerch = S.gTM(mover.id).length === 1 && obsTowerLen < S.mTD();
    let action = forcedAction || chooseObstacleAction({ canLeap, canPerch });
    if (action === 'autoPerch' && !canPerch) action = canLeap ? 'leapfrog' : 'greetTurn';
    if (action === 'leapfrog' && !canLeap) action = canPerch ? 'autoPerch' : 'greetTurn';
    if (action === 'leapfrog') {
      const peak = min(62, 26 + max(0, obsTowerLen - 1) * 14); S.rEn(mover, { keepFly: true });
      if (S.rm) { S.sCx(mover, landCx); mover.y = 0; S.eGS(); }
      else { mover.leap = { cx0: moverCx, cx1: landCx, peak, startTick: S.t, ticks: 6, landOnto: null }; if (!S.iM(mover)) { mover.faceDir = dir > 0 ? 'right' : 'left'; mover.sym = 'spark'; mover.symUntil = now + 750; } }
    } else if (action === 'autoPerch') {
      const top = S.gST(obsRoot.id); S.rEn(mover, { keepFly: true });
      if (S.rm) { mover.stackedOn = top.id; mover.y = 0; mover.perchUntil = now + 7200; S.sSk(); }
      else { mover.leap = { cx0: moverCx, cx1: S.eCx(top), peak: max(26, abs(S.fY(top) - S.sH(top.id, mover)) + 10), startTick: S.t, ticks: 5, landOnto: top.id }; if (!S.iM(obsRoot) && !obsRoot.dragging && !obsRoot.stackedOn) S.sCl(obsRoot, 'walk', 2800, { patrolDir: dir }); }
    } else {
      action = 'greetTurn';
      if (S.iM(mover)) { mover.act = null; mover.bumpUntilTick = S.t + 6; mover.blinkAt = S.t; mover.dir = -dir; S.sCx(mover, moverCx - dir * 4); }
      else { mover.nextBlinkTick = S.t; mover.patrolDir = -dir; S.sCl(mover, mover.kind === 'clawd' ? 'wave' : 'tilt', 560, { face: dir > 0 ? 'right' : 'left', sym: 'note', rot: mover.kind === 'cat' ? -8 : 0 }); S.lt(520, () => { if (!S.off && !stageBusy() && !S.rm && !S.dz && !mover.dragging && !mover.stackedOn) S.sCl(mover, 'walk', 2000, { patrolDir: -dir }); }); }
      if (S.iM(obsRoot)) { obsRoot.bumpUntilTick = S.t + 5; obsRoot.blinkAt = S.t; } else { obsRoot.nextBlinkTick = S.t; obsRoot.nodY = PX; obsRoot.nodUntil = now + 180; }
    }
    S.ri(action, `${mover.id}->${obsRoot.id}`, now); S.rAFm(now); return action;
  };
  const launchEntity = (ent, vx0, vy0, bopts = {}) => {
    const mini = S.iM(ent), flightId = (ent.flying += 1); ent.flightOwner = flightId;
    const reboundX = !mini && typeof bopts.reboundTargetX === 'number' && isFin(bopts.reboundTargetX) ? bopts.reboundTargetX : null;
    const vLim = mini ? 14 : 18, maxVx = reboundX !== null ? 64 : vLim;
    let vx = clamp(vx0, -maxVx, maxVx), vy = clamp(vy0, -vLim, vLim), bounces = 0, scattered = false;
    S.rEn(ent, { keepFly: true, keepVel: true, keepBallistic: true }); ent.ballisticActive = true;
    if (!mini) { ent.reboundNoBump = !!bopts.reboundNoBump; ent.overridePose = 'dangle'; ent.overrideUntil = nowMs() + 3000; }
    S.sDM(ent, mini ? ent.canvas : ent.el); let prev = nowMs();
    const step = (now) => {
      if (S.off || flightId !== ent.flying || ent.dragging) { if (S.off || ent.dragging || ent.flightOwner === flightId) ent.ballisticActive = false; return; }
      if (S.hD() || S.hS() || S.pk) {
        if (reboundX !== null) ent.x = S.cAX(reboundX, false); if (!mini) ent.reboundNoBump = false;
        S.rEn(ent, { keepFly: true }); ent.y = 0; S.eGS(); if (ent._dragFinish) { ent._dragFinish = false; ent.inPropHold = S.iHP(ent); }
        if (!mini) S.aAX(ent, now); else S.sTw(ent, now); S.rcV(); return;
      }
      const k = max(0.5, min(2.5, (now - prev) / 16.6667)); prev = now; vy += (mini ? 0.46 : 0.44) * k;
      const drag = Math.pow(mini ? 0.985 : 0.988, k); vx *= drag; vy *= drag;
      const { minX, maxX } = S.sBX(0, false), mainMinX = minX - 26, mainMaxX = max(mainMinX, maxX - 70);
      const clampBounceX = (x, lo, hi) => { if (x < lo || x > hi) vx *= -0.45; return clamp(x, lo, hi); };
      if (mini) { S.sCx(ent, clampBounceX(S.eCx(ent) + vx * k, minX + 13, maxX - 13)); ent.y = max(-180, (ent.y || 0) + vy * k); }
      else {
        ent.x += vx * k; ent.y += vy * k;
        if (reboundX !== null) { const tx = clamp(reboundX, mainMinX, mainMaxX); if ((vx >= 0 && ent.x > tx) || (vx < 0 && ent.x < tx)) { ent.x = tx; vx = 0; } }
        ent.x = clampBounceX(ent.x, mainMinX, mainMaxX); if (ent.y < -180) { ent.y = -180; vy = -0.45 * vy; }
      }
      ent.vx = vx; ent.vy = vy;
      if (!bopts.noSnap && vy >= 0 && trySnapOntoTower(ent, now)) return;
      if (!mini && !bopts.reboundNoBump) {
        for (const other of S.mA()) {
          if (other === ent) continue;
          if (!other.reboundNoBump && !other.dragging && !other.stackedOn && !ent.stackedOn && abs(ent.x - other.x) < 42 && abs(ent.y - other.y) < 22 && ((ent.x < other.x && vx > 0.35) || (ent.x >= other.x && vx < -0.35)) && S.cTP('ballistic', now, 650)) {
            const sign = ent.x < other.x ? -1 : 1, inVx = vx;
            ent.x = S.cAX(other.x + sign * 42, false); vx = -inVx * 0.46; if (abs(vx) < 1.6) vx = sign * 1.8;
            ent.sym = 'sweat'; ent.symUntil = now + 750; S.sCl(other, 'wow', 800, { sym: 'bang', face: sign < 0 ? 'left' : 'right' });
            startEntityBallistic(other, clamp(inVx * 0.62 || -sign * 2.6, -7.2, 7.2), -2.7); S.ri('ballisticBump', `${ent.id}->${other.id}`, now); S.rAFm(now); break;
          }
        }
      }
      if (ent.y >= 0) {
        ent.y = 0; if (!mini && !scattered) { scattered = true; S.scC(ent.x + 48); }
        if (abs(vy) > (mini ? 2.6 : 2.4) && bounces < (mini ? 1 : 2)) { vy = -vy * (mini ? 0.32 : 0.36); vx *= mini ? 0.78 : 0.82; bounces += 1; if (!mini) S.pSq(ent, [['flat', 1, 2, 0]]); }
        else {
          const impact = abs(vy); if (reboundX !== null) ent.x = clamp(reboundX, mainMinX, mainMaxX); if (!mini) ent.reboundNoBump = false;
          S.rEn(ent, { keepFly: true });
          if (!mini) { const steps = S.lSt(impact > 1.2 || bounces > 0 ? 2 : 1); S.pSq(ent, steps); if (ent.throws >= 3) { ent.throws = 0; S.sCl(ent, 'angry', 1400 + S.sTM(steps), { sym: 'vein' }); S.rb('toss_angry', ent.kind, now); } }
          S.eGS(); if (ent._dragFinish) { ent._dragFinish = false; ent.inPropHold = S.iHP(ent); }
          if (!mini) S.aAX(ent, now); else S.sTw(ent, now); S.rAFm(now); return;
        }
      }
      ent.rot = clamp(-vx * 0.65, -14, 14); ent.vx = vx; ent.vy = vy; S.sSk();
      if (mini) S.sTw(ent, now); else { S.aAX(ent, now); if (S.rPs(ent, now) !== ent.lastRender.poseKey) S.rAFm(now); }
      S.rAF(step);
    };
    S.rAF(step);
  };
  const startEntityBallistic = (ent, vx0, vy0, bopts = {}) => {
    if (!ent) return;
    const mini = S.iM(ent);
    if (!mini && Math.hypot(vx0, vy0) > 2.2) dismountRidersSideHop(ent.id);
    if (S.rm) {
      S.rEn(ent, { keepPose: !mini && ent.overridePose !== 'dangle' });
      if (!mini && typeof bopts.reboundTargetX === 'number' && isFin(bopts.reboundTargetX)) ent.x = S.cAX(bopts.reboundTargetX, false);
      if (bopts.noSnap || !trySnapOntoTower(ent, nowMs())) { ent.y = 0; S.eGS(); if (ent._dragFinish) { ent._dragFinish = false; ent.inPropHold = S.iHP(ent); } if (!mini) S.aAX(ent); else S.sTw(ent); S.rAFm(); }
      return;
    }
    if (!mini && bopts.anticipate && ent.y === 0 && !ent.stackedOn) {
      const prepId = (ent.flying += 1); ent.ballisticActive = false; S.pSq(ent, [['squash', 2, 2, -1]]);
      S.lt(TICK * 2, () => { if (ent.flying === prepId && !ent.dragging) launchEntity(ent, vx0, vy0, bopts); }); return;
    }
    launchEntity(ent, vx0, vy0, bopts);
  };

  const SLASH_HANDLERS = {
    plan(w, p, fP) { for (const x of w) S.sCl(x, 'slashPlan', 2600); for (const y of p) { S.sCl(y, 'tilt', 1300, { rot: -8, sym: 'q', face: fP(y) }); S.lt(1350, () => { if (!S.off && S.ac[y.id] === y) S.sCl(y, 'lookNod', 1200, { face: fP(y), param: 2 }); }); } },
    goal(w, p) { for (const x of w) S.sCl(x, 'slashGoal', 2600); for (const y of p) S.sCl(y, 'salute', 2400, { sym: 'spark' }); },
    boost(w, p) { for (const x of w) { S.sCl(x, 'slashBoost', 2600); if (!S.rm) { S.sCB(S.eCx(x), S.fY(x) - 18, 12, false); S.hop(x, 'slashBoost'); } } for (const y of p) S.sCl(y, 'wow', 2200, { sym: 'spark' }); },
    teamwork(w, p) {
      for (const x of w) S.sCl(x, 'slashTeam', 2800); for (const y of p) S.sCl(y, 'salute', 2600, { sym: 'spark' });
      if (S.mp) { const mid = round(S.rSW() * 0.45); miniCrabs.forEach((mc, idx) => { if (mc.act?.type === 'ride') return; const x0 = S.cSX(mc.lastX), tx = S.cSX(mid + (idx - 1) * 28); mc.act = { type: 'wave', start: S.t + 1, segs: [S.mSg(6, x0, tx, 'walk'), S.mSg(14, tx, tx, 'wave', { hop: true }), S.mSg(6, tx, x0, 'walk')] }; }); }
    },
    browser(w, p) {
      for (const x of w) { const startX = x.x, dir = startX > S.rSW() * 0.5 ? -1 : 1; S.sCl(x, 'slashBrowser', 2600, { mirror: dir < 0 }); if (!S.rm && !x.stackedOn && !x.dragging) { x.x = S.cAX(startX + dir * 28); S.lt(2200, () => { if (!S.off && S.ac[x.id] === x && !x.dragging && !x.stackedOn) S.rHP0(true); }); } }
      for (const y of p) S.sCl(y, 'wow', 2200, { sym: 'spark' });
    },
    compact() { for (const a of S.mA()) S.sCl(a, 'slashCompact', 2800, a.kind === 'cat' || a.kind === 'whale' ? { mirror: true } : {}); },
    schedule(w, p, fP) { S.sWU = S.gNw() + 18e5; S.rHP(true); for (const x of w) S.sCl(x, 'slashSchedule', 2600); for (const y of p) S.sCl(y, 'lookNod', 2200, { face: fP(y), param: 3 }); },
    'grill-me'(w, p, fP) { for (const x of w) S.sCl(x, 'slashGrill', 2600); for (const y of p) S.sCl(y, 'lookNod', 2400, { face: fP(y), param: 4 }); },
    learn() { for (const a of S.mA()) S.sCl(a, a.kind === 'cat' || a.kind === 'dragon' ? 'slashLearnBook' : 'slashLearnBulb', 2600); },
  };
  const runSlashTheater = (rawCmd) => {
    const cmd = String(rawCmd || '').replace(/^\/+/, '').trim().toLowerCase(), norm = cmd === 'swarm' ? 'teamwork' : cmd;
    const fn = cmd && !S.off && hasOwn(SLASH_HANDLERS, norm) ? SLASH_HANDLERS[norm] : null;
    if (!fn) return false;
    const now = nowMs(), workers = S.wk(), leader = workers[0] || null, partners = S.mA().filter((a) => !workers.includes(a));
    S.du = now + 2900; fn(workers, partners, (p) => S.fTw(p, leader)); S.ri('slash:' + norm, leader ? leader.id : 'minis', now); return true;
  };

  Object.assign(S, {
    cDz: clearDoze, iAS: isActorSleepingPose, tPk: triggerPoke, iLN: isLateNight, pDu: pickDuet, sBs: stageBusy,
    rDu: runDuet, sTh: scheduleTheater, tSn: trySnapOntoTower, dGS: detachWithGravitySettle, dRS: dismountRidersSideHop,
    tOE: triggerObstacleEncounter, sEB: startEntityBallistic, rSl: runSlashTheater,
  });
});
