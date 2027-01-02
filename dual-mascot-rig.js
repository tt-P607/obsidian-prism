(function (root, factory) {
  const REQUIRED_PART_KEYS = ['base', 'atlas', 'render', 'pose', 'stageDom', 'stageLayout', 'stageRender', 'stageTheater', 'stageInteract'];
  const loadParts = () => {
    const ex = root.__agDualMascotRigParts;
    try {
      if (ex && REQUIRED_PART_KEYS.every((k) => typeof ex[k] === 'function')) return ex;
    } finally {
      if (ex !== undefined) { try { delete root.__agDualMascotRigParts; } catch {} }
    }
    if (typeof require === 'function') {
      return {
        base: require('./vendor/clawd-mascot/rig/01-palettes-and-habitat.js'),
        atlas: require('./vendor/clawd-mascot/rig/02-sprite-atlas.js'),
        render: require('./vendor/clawd-mascot/rig/03-pixel-renderer.js'),
        pose: require('./vendor/clawd-mascot/rig/04-pose-and-physics.js'),
        stageDom: require('./vendor/clawd-mascot/rig/05-stage-dom-and-habitat.js'),
        stageLayout: require('./vendor/clawd-mascot/rig/06-stage-layout-and-stack.js'),
        stageRender: require('./vendor/clawd-mascot/rig/07-stage-crabs-and-render.js'),
        stageTheater: require('./vendor/clawd-mascot/rig/08-stage-theater-and-physics.js'),
        stageInteract: require('./vendor/clawd-mascot/rig/09-stage-interaction-and-api.js'),
      };
    }
    throw new Error('Dual mascot rig modules missing');
  };
  const loadBond = typeof require === 'function' ? () => { try { return require('./src/runtime/mascot-bond-core.js'); } catch { return null; } } : null;
  const api = factory(root, loadParts(), loadBond);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else {
    root.__agDualMascotRig = api;
    root.__agPrismMascotArt = api.mascotArt;
    if (typeof window !== 'undefined' && window && window !== root) window.__agPrismMascotArt = api.mascotArt;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window, function (G, parts, loadBond) {
  'use strict';

  const B = parts.base(), A = parts.atlas(B), R = parts.render(B, A), P = parts.pose(G, B, A);
  const { PX, TICK, DOZE_TICK, max, min, round, floor, clamp, isFin, hasOwn, nowMs, OFFICIAL_OPEN_REF, PALETTES, RIM_PALS, HABITAT_LIGHT_STYLE_ID, HABITAT_MODES, HABITAT_LIGHT_KIND, resolveHabitatModeForTime, HABITAT_LIGHT_CSS, releaseHabitatStyle, disposeHabitatStyle } = B;
  const { CLAWD_PARTS, CAT_PARTS, DRAGON_PARTS, WHALE_PARTS, PROPS, SYMS, MINI_SPRITES, MINI_ANIM_FRAMES, resolveClawdStandGrid } = A;
  const { drawLayerSet, renderPixelLayers } = R;
  const { ALL_POSE_KEYS, buildClipLayers, classifyPairEncounter, stepMiniCrabCorridor, evalChromaColorAt, resolveGroundSeparation, chooseObstacleAction, MASCOT_SPECIES_ORDER, MASCOT_MAX_PER_SPECIES, MASCOT_MAX_TOTAL, parseMascotSpec, encodeMascotSpec, normalizeMascotValue, isValidMascotValue } = P;

  // Stage context S passes concise cross-module state/fn slots (05..09) to stay inside Ch10 byte budget.
  function mountDualMascotStage(hostEl, options = {}) {
    if (!hostEl) return null;
    const doc = hostEl.ownerDocument, win = doc?.defaultView || (typeof window !== 'undefined' ? window : null);
    const S = { host: hostEl, doc, win, opts: options, G, lb: loadBond };
    try {
      parts.stageDom(S, B, A, R, P);
      parts.stageLayout(S, B, A, R, P);
      parts.stageRender(S, B, A, R, P);
      parts.stageTheater(S, B, A, R, P);
      parts.stageInteract(S, B, A, R, P);

      S.rHP(true); S.iRO(); S.rHP0(false); S.sTh(3800);
      for (const a of S.mA()) S.bEP(a);
      if (S.mp) S.ms.forEach((mc) => mc.el && S.bEP(mc));
      S.iOL(); S.sPI(); S.rAFm(); S.sHb();
    } catch (err) {
      S.off = true;
      try { S.sDA?.(); } catch {}
      if (S.tId !== null && S.tId !== undefined) { try { clearInterval(S.tId); } catch {} S.tId = null; }
      for (const id of [S.dRI, S.tRf, S.rRf]) if (id && S.cAF) try { S.cAF(id); } catch {}
      try { clearTimeout(S.pTm); clearTimeout(S.tTm); S.pTms?.forEach((t) => clearTimeout(t)); S.pTms?.clear(); } catch {}
      try { S.rMq?.removeEventListener?.('change', S.oRC) ?? S.rMq?.removeListener?.(S.oRC); } catch {}
      try { S.cln?.forEach((fn) => { try { fn(); } catch {} }); } catch {}
      const rmNode = (n) => { try { if (S.rmN) S.rmN(n); else n?.remove?.(); } catch {} };
      const actors = S.ac ? Object.values(S.ac) : [], minis = Array.isArray(S.ms) ? S.ms : [];
      for (const n of [S.mG, ...actors.map((a) => a?.el), ...minis.map((m) => m?.el), S.fx, S.hEl]) rmNode(n);
      try { releaseHabitatStyle(doc, S.hTk); } catch {}
      throw err;
    }

    const stVec = () => [S.pw, S.cp, S.st, S.tr, S.er, S.ym, S.ly, S.mp, S.qe, S.or, S.rm, S.sp, S.lw, S.rw, S.wn];
    return {
      setState(next = {}) {
        const prev = stVec(), { camp: c, streaming: st, streamTier: tr, hasError: er, yieldMode: ym, leapOffsetY: ly, popoverRightWidth: pw, leftReserveWidth: lw, rightReserveWidth: rw, orchestrator: or, reducedMotion: rm, mascot: ms, quadEnabled: qe, miniPileEnabled: mp, winter: wn } = next;
        if (c !== undefined) S.cp = S.nC(c);
        if (st !== undefined) S.st = !!st;
        if (tr !== undefined) S.tr = Number(tr || 2);
        if (er !== undefined) S.er = !!er;
        if (ym !== undefined) S.ym = ym || 'none';
        if (ly !== undefined) S.ly = Number(ly || 0);
        if (pw !== undefined) S.pw = S.nR(pw);
        if (lw !== undefined) S.lw = S.nR(lw);
        if (rw !== undefined) S.rw = S.nR(rw);
        if (or !== undefined) S.or = !!or;
        if (wn !== undefined) S.wn = !!wn;
        if (rm !== undefined) { S.rm = S.rRm(rm); if (S.rm && !prev[10]) S.fMz(); else if (!S.rm && prev[10]) S.lAc = nowMs(); }
        let nextRoster = { ...S.ros }, rosterFromSpec = false;
        if (ms !== undefined) { const parsed = parseMascotSpec(ms); if (parsed) { nextRoster = parsed; rosterFromSpec = true; } }
        if (!rosterFromSpec) {
          if (qe !== undefined) {
            if (qe) { if (!nextRoster.c && !nextRoster.k && !nextRoster.d && !nextRoster.w) nextRoster.c = nextRoster.k = 1; nextRoster.d = nextRoster.w = 1; }
            else { nextRoster.d = nextRoster.w = 0; if (!nextRoster.c && !nextRoster.k) nextRoster.c = nextRoster.k = 1; }
          }
          if (mp !== undefined) nextRoster.minis = !!mp;
        }
        S.ros = nextRoster; S.sp = encodeMascotSpec(nextRoster); S.qe = nextRoster.d > 0 || nextRoster.w > 0; S.mp = !!nextRoster.minis;
        const cur = stVec(); if (cur.every((v, i) => v === prev[i])) return;
        if (S.sp !== prev[11] || S.qe !== prev[8]) { if (S.sRA()) { S.rHP0(false); S.sPI(); } }
        else if (S.mp !== prev[7]) { S.sMD(true); S.sPI(); }
        const rChg = S.lw !== prev[12] || S.rw !== prev[13];
        if (S.cp !== prev[1]) { S.mAc(); S.cHf(prev[1]); if (nowMs() - S.lHo > 50) S.rHP0(S.pw !== prev[0] || rChg); }
        else if (S.pw !== prev[0] || S.mp !== prev[7]) S.rHP0(S.pw !== prev[0]);
        else if (rChg) {
          const b0 = S.eB(false, 0, false), b1 = S.eB(false, 0, true);
          for (const a of S.mA()) { const hi = a.inPropHold ? b0.hi : b1.hi; if (!a.dragging && !a.stackedOn && (a.x < b0.lo || a.x > hi)) { a.x = clamp(a.x, b0.lo, hi); a.sideEdgeSnap = false; a.sidePushOriginX = null; } }
          S.cMn(); S.eGS();
        }
        if (S.ym !== prev[5] || S.ly !== prev[6]) S.sPI();
        if ((S.st || S.er) && S.dz && !S.hS() && !S.wB()) { S.dz = false; S.dAt = 0; S.lAc = nowMs(); }
        if (S.rm !== prev[10] || S.st !== prev[2] || S.er !== prev[4] || S.ym !== prev[5] || S.or !== prev[9] || S.sp !== prev[11]) S.sHb();
        S.rAFm();
      },
      notify: S.hNt, stackOnto: S.mOS,
      pullFromStack(id, mode = 'settle') {
        const ent = S.gE(id); if (!ent) return false;
        if (mode === 'sideHop') return S.dRS(ent.id);
        const origCx = S.eCx(ent); S.dGS(ent.id); S.rEn(ent); ent.y = 0; S.sCx(ent, origCx - 64); S.eGS(); S.rAFm(); return true;
      },
      triggerObstacle: S.tOE,
      triggerDemo(kind) {
        const now = nowMs(), leader = S.ld(), partner = S.pt(); S.ins = null;
        const stageObs = (mode) => {
          if (!leader || !partner || leader === partner) return;
          partner.stackedOn = leader.stackedOn = null; partner.y = leader.y = 0;
          const mid = round((S.cAX(9999) + 16) * 0.48); partner.x = S.cAX(mid); leader.x = S.cAX(mid - 50); S.tOE(leader.id, partner.id, mode);
        };
        const DEMO = {
          doze: () => S.sDz(true), wake: S.mAc, theater: () => { S.mAc(); S.rDu(S.pDu()); },
          campSwitch: () => { S.mAc(); const prevC = S.cp, pres = ['claude', 'gemini', 'gpt', 'deepseek'].filter((c) => S.cA(c).length > 0), ord = pres.length >= 2 ? pres : S.qe ? ['claude', 'gemini', 'gpt', 'deepseek'] : ['claude', 'gemini']; S.cp = ord[(ord.indexOf(S.cp) + 1) % ord.length]; S.lHo = 0; S.cHf(prevC); },
          streamDone: () => { S.mAc(); S.NTF.streamDone({ error: false }); },
          crabRide: () => { S.mAc(); S.mp = true; S.ros.minis = true; S.sp = encodeMascotSpec(S.ros); S.sMD(true); S.rHP0(false); S.rCR(true); },
          bump: () => {
            S.mAc(); const mains = S.mA(), c = S.ac.clawd || mains[0], k = (S.ac.cat && S.ac.cat !== c ? S.ac.cat : mains.find((a) => a !== c)) || null; if (!c || !k) return;
            const mid = round((S.cAX(9999) + 16) * 0.46); c.stackedOn = k.stackedOn = null; c.y = k.y = 0; c.x = S.cAX(mid - 20); k.x = S.cAX(mid + 20);
            c.sym = 'bang'; k.sym = 'spark'; c.symUntil = k.symUntil = now + 900; S.pSq(c, S.bSq('wow')); S.pSq(k, S.bSq('tilt')); S.ri('bump', `${c.id}-${k.id}`, now);
          },
          passBy: () => { S.mAc(); stageObs('leapfrog'); }, leapfrog: () => stageObs('leapfrog'), autoPerch: () => stageObs('autoPerch'), greetTurn: () => stageObs('greetTurn'),
          stack: () => { if (partner && leader && partner !== leader) S.mOS(partner.id, leader.id); else if (S.mp && S.ms.length >= 2) S.mOS(S.ms[1].id, S.ms[0].id); },
          unstack: () => { for (const e of S.aE()) { e.stackedOn = null; e.perchUntil = 0; S.rEn(e); e.y = 0; } S.rHP0(true); },
          toss: () => { if (!leader) return; S.dRS(leader.id); if (leader.stackedOn) S.dGS(leader.id); leader.y = -48; S.sEB(leader, -3.5, -7.8); },
          poke: () => { if (leader) S.tPk(leader, false); }, feedDonut: () => { if (leader) S.fAc(leader, 'donut'); }, feedCoffee: () => { if (leader) S.fAc(leader, 'coffee'); },
          vialHigh: () => { S.lVW = 0; S.NTF['vial-high']({}); }, auraComplete: () => S.NTF['aura-complete']({}), effortHigh: () => S.NTF['effort-tier']({ tier: 'xhigh' }),
        };
        if (hasOwn(DEMO, kind)) DEMO[kind]();
        else if (typeof kind === 'string' && /^(?:slash:|\/)/.test(kind)) { S.mAc(); S.rSl(kind.replace(/^(?:slash:|\/)/, '')); }
        else if (leader) {
          const mapped = { fire: 'onFire', cheer: 'cheerSticks', rickroll: 'rickroll', siren: 'siren' }[kind] || kind;
          if (mapped === 'walk') leader.inPropHold = false;
          if (['onFire', 'siren', 'spinHop'].includes(mapped)) S.dRS(leader.id);
          S.sCl(leader, mapped, 3800);
          if (partner && partner !== leader && ['onFire', 'cheerSticks', 'rickroll', 'siren'].includes(mapped)) S.sCl(partner, mapped === 'cheerSticks' ? 'cheerSticks' : 'wow', 3600, { sym: mapped === 'siren' ? 'sweat' : 'spark' });
        }
        S.rAFm(now);
      },
      inspectPose(opts = null) {
        if (!opts || opts.active === false) { S.ins = null; S.sHb(); S.rAFm(); return null; }
        S.ins = { pose: opts.pose || 'idle', tick: isFin(opts.tick) ? max(0, floor(opts.tick)) : S.t, mirror: !!opts.mirror, sqW: round(Number(opts.sqW || 0)), sqH: round(Number(opts.sqH || 0)), ruler: !!opts.ruler, sym: opts.sym || null };
        S.t = S.ins.tick; S.rAFm(); return { ...S.ins };
      },
      stepTick(delta = 1) { S.t = max(0, S.t + round(Number(delta || 1))); if (S.ins) S.ins.tick = S.t; S.rAFm(); return S.t; },
      listPoses: () => ALL_POSE_KEYS.slice(),
      poke(id = 'cat') { const t = S.ac[id] || S.mA()[0] || null; if (t) S.tPk(t, false); },
      feed(id = 'cat', item = 'donut') { const t = S.ac[id] || S.mA()[0] || null; return t ? S.fAc(t, item) : false; },
      setHabitatPreview(mode = 'auto') { S.hPr = mode === 'auto' || HABITAT_MODES.includes(mode) ? mode : 'auto'; S.rHP(true); if (S.cDN()) S.rAFm(); return S.rHM(); },
      onUserType(text = '') {
        const now = nowMs(); S.mAc(); const workers = S.wk(); if (!workers.length) return;
        const mains = S.mA(), s = typeof text === 'string' ? text : '', tail = (s.length > 16 ? s.slice(-16) : s).trimEnd().slice(-4), isQ = /[?？]$/.test(tail);
        if (isQ || /[!！]$/.test(tail)) {
          for (const a of mains) a.typeWriteUntil = 0;
          for (const w of workers) { S.sCl(w, isQ ? 'tilt' : 'wow', isQ ? 750 : 700, isQ ? { rot: -9, sym: 'q' } : { sym: 'bang' }); S.aAX(w, now); }
          S.rb('typing_punct', 1, now); S.sTR();
        } else {
          const sc = mains.find((a) => a.kind === 'clawd') || workers[0];
          const wasTyping = !!(sc && !sc.dragging && !sc.stackedOn && !workers.some((w) => w.eyeScan) && (sc.typeWriteUntil > now + 400 || (sc.overridePose === 'write' && sc.overrideUntil > now + 400)));
          if (sc && !sc.dragging && !sc.stackedOn) { if (sc.overridePose === 'write' && now < sc.overrideUntil) { sc.overrideUntil = now + 1200; if (sc.sym === 'note') sc.symUntil = now + 1200; } else { sc.typeWriteUntil = now + 1200; sc.typeWriteTick = S.t; } }
          for (const w of workers) { w.nodY = PX; w.nodUntil = now + 140; w.eyeScan = 0; }
          clearTimeout(S.pTm);
          S.pTm = setTimeout(() => { if (S.off) return; for (const w of S.wk()) w.eyeScan = S.t % 2 ? -1 : 1; S.sTR(); S.lt(500, () => { for (const w of S.mA()) w.eyeScan = 0; }); }, 450);
          if (!wasTyping) S.sTR();
        }
      },
      setRimLight(n = null) {
        if (S.off) return;
        const on = Boolean(n?.active && Number(n.strength) > 0.015), x = on ? Number(n.localX) || 0 : -9999, s = on ? max(0, min(1, Number(n.strength) || 0)) : 0;
        const t = on && RIM_PALS[n.toneKey] ? n.toneKey : 'default', d = on ? n.dark !== false : true, sig = on ? `1|${round(x / 24)}|${round(s * 6)}|${t}|${d ? 1 : 0}` : '0';
        if (sig === S.rSg) return;
        const mains = S.mA(), prevQ = mains.map((a) => S.eRQ(a).join(',')), prevT = S.rim.t, prevD = S.rim.d;
        S.rSg = sig; S.rim.on = on; S.rim.x = x; S.rim.s = s; S.rim.t = t; S.rim.d = d;
        if (!mains.some((a, i) => { const nq = S.eRQ(a); return `${nq[0]},${nq[1]}` !== prevQ[i] || (nq[0] > 0 && (t !== prevT || d !== prevD)); }) || !S.cDN()) return;
        S.rAFm();
      },
      getLayoutSnapshot() {
        const now = nowMs(), habMode = S.rHM(), habLight = S.eHL(S.ac.clawd || S.mA()[0] || null, habMode);
        return {
          camp: S.cp, mascot: S.sp, roster: { ...S.ros }, miniPileEnabled: S.mp, quadEnabled: S.qe, reducedMotion: S.rm, yieldMode: S.ym, dozing: S.dz, orchestrator: S.or, leftReserveWidth: S.lw, rightReserveWidth: S.rw,
          rimLight: { active: S.rim.on, strength: round(S.rim.s * 100) / 100, toneKey: S.rim.t }, habitat: { mode: habMode, lightKind: HABITAT_LIGHT_KIND[habMode] || null, poolSize: HABITAT_MODES.length, clawdLightStrength: habLight.strength, scheduleActive: S.gNw() < S.sWU },
          towers: S.lAT(), chromaResonance: { active: S.pc, tuned: S.cG.tuned, forged: S.cG.forged, sparkCount: S.cS.length },
          perf: { timerIntervalMs: S.tMs, timerPaused: S.hDt() || S.pk || S.wB() || S.hS() || S.tMs === 0, quietPaused: S.iQS(), vramReclaimed: S.vr, ...S.pSt },
          lastInteraction: { ...S.lIn },
          minis: S.ms.map((mc) => ({ id: mc.id, act: mc.act && S.t >= mc.act.start ? mc.act.type : null, x: round(mc.lastX), y: round(mc.stackedOn ? S.fY(mc) : mc.y || 0), worldCx: round(S.eCx(mc)), dir: mc.dir, stackedOn: mc.stackedOn, leap: !!mc.leap })),
          actors: S.ids.map((id) => {
            const a = S.ac[id], rect = a.el ? a.el.getBoundingClientRect() : null, fx = a.lastFx || {};
            return { id, x: a.x, y: a.y, footY: round(S.fY(a)), worldCx: round(S.eCx(a)), pose: S.rPs(a, now), sym: a.sym && now < a.symUntil ? a.sym : null, rot: S.eRt(a, now), pokeCount: a.pokeCount, stackedOn: a.stackedOn, leap: !!a.leap, rect: rect ? { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom } : null, squash: a.lastSq ? { ...a.lastSq } : { w: 0, h: 0 }, blinkStage: fx.blinkStage || null, breath: !!fx.breath, earTwitch: fx.earTwitch || null, clawSnap: fx.clawSnap || null, glance: fx.glance || 0, tick: S.t, renderCache: { poseKey: a.lastRender.poseKey, frameIdx: a.lastRender.frameIdx, flip: a.lastRender.flip, tintState: a.lastRender.tintState, lastX: a.lastDomX, lastY: a.lastDomY, lastRot: a.lastRender.lastRot } };
          }),
        };
      },
      getDebugState() { const snap = this.getLayoutSnapshot(); return { ...snap, habitat: { ...snap.habitat, preview: S.hPr } }; },
      park(on = true) { if (!S.off) { S.pk = !!on; S.sVs(); } },
      resume() { if (!S.off) { S.pk = false; S.sHb(); if (S.cDN()) S.rAFm(); } },
      syncPowerState: S.sPw, getHopBridge: S.gHA, getBondState() { return S.gB()?.state() || null; }, flushBond() { return S.gB()?.flush() || false; }, destroy() { this.dispose(); },
      dispose() {
        S.off = true; S.sbY = false; S.sOA(hostEl, 'data-ag-mascot-sb-yield', false, '1');
        S.rim.on = false; S.rim.s = 0; S.rSg = '0'; S.bnd?.dispose(); S.bnd = null;
        try { S.gHA()?.cancelForStage?.(hostEl); } catch {}
        const liveMains = S.mA(); for (const e of [...liveMains, ...S.ms]) if (e) { e.dragging = e.ballisticActive = false; e.rot = 0; }
        S.sDA(); if (S.tId !== null) { clearInterval(S.tId); S.tId = null; } S.tMs = 0;
        for (const id of [S.dRI, S.tRf, S.rRf]) if (id && S.cAF) try { S.cAF(id); } catch {}
        S.dRI = S.tRf = S.rRf = 0; S.dRP = false; clearTimeout(S.pTm); clearTimeout(S.tTm); S.pTms.forEach((t) => clearTimeout(t)); S.pTms.clear();
        try { S.rMq?.removeEventListener?.('change', S.oRC) ?? S.rMq?.removeListener?.(S.oRC); } catch {}
        S.cd.clear(); try { S.rcV(); S.zCv(S.fx, 1); for (const e of [...liveMains, ...S.ms]) if (e) { e._ctx = null; S.zCv(e.canvas, 1); } } catch {}
        S.cln.forEach((fn) => fn()); for (const n of [S.mG, ...liveMains.map((a) => a.el), S.fx, S.hEl]) S.rmN(n); releaseHabitatStyle(doc, S.hTk);
      },
    };
  }

  const mascotArt = {
    source: 'ch10-rig', PALETTES, MINI_SPRITES, MINI_ANIM_FRAMES, PROPS, SYMS, buildClipLayers, drawLayerSet,
    drawMainActor(ctx, kind, poseKey, tickIdx, oxGrid, oyGrid, pxSize, opts = {}) { if (!ctx) return 0; const layers = buildClipLayers(kind, poseKey, tickIdx, opts); drawLayerSet(ctx, oxGrid, oyGrid, pxSize, PALETTES[kind] || PALETTES.clawd, layers); return layers.length; },
    drawMiniCrab(ctx, id, frameKey, oxGrid, oyGrid, pxSize) { if (!ctx) return 0; const spr = frameKey && MINI_ANIM_FRAMES[id]?.[frameKey] ? MINI_ANIM_FRAMES[id][frameKey] : MINI_SPRITES[id]; if (!spr) return 0; drawLayerSet(ctx, oxGrid, oyGrid, pxSize, PALETTES[id] || PALETTES.cowboy, [spr]); return 1; },
  };
  return {
    PX, TICK, DOZE_TICK, OFFICIAL_OPEN_REF, PALETTES, CLAWD_PARTS, CAT_PARTS, DRAGON_PARTS, WHALE_PARTS,
    MINI_SPRITES, MINI_ANIM_FRAMES, PROPS, SYMS, mascotArt, MASCOT_SPECIES_ORDER, MASCOT_MAX_PER_SPECIES, MASCOT_MAX_TOTAL,
    HABITAT_MODES, HABITAT_LIGHT_KIND, HABITAT_LIGHT_STYLE_ID, HABITAT_LIGHT_CSS, resolveHabitatModeForTime,
    parseMascotSpec, encodeMascotSpec, normalizeMascotValue, isValidMascotValue, resolveClawdStandGrid,
    drawLayerSet, renderPixelLayers, buildClipLayers, classifyPairEncounter, stepMiniCrabCorridor,
    evalChromaColorAt, resolveGroundSeparation, chooseObstacleAction, mountDualMascotStage, dispose: disposeHabitatStyle,
  };
});
