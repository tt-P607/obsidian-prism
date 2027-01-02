(function (root, mod) {
  if (typeof module === 'object' && module.exports) module.exports = mod;
  else (root.__agDualMascotRigParts || (root.__agDualMascotRigParts = {})).stageDom = mod;
})(typeof globalThis !== 'undefined' ? globalThis : window, function attachStageDomAndHabitat(S, B, A, _R, P) {
  'use strict';

  const { max, min, round, abs, floor, random } = Math;
  const { PX, TICK, clamp, isFin, isFn, hasOwn, nowMs, PALETTES, HABITAT_MODES, HABITAT_LIGHT_KIND, resolveHabitatModeForTime, ensureHabitatStyle } = B;
  const { host: hostEl, doc, win, opts: options, G, lb: loadBondModule } = S;
  const { PROPS } = A, { parseMascotSpec, encodeMascotSpec } = P;
  const WB = 'data-ag-cs-win-blur', PM = 'data-ag-prism-mode', PERF_M = 'data-ag-cs-perf-mode';
  const PP_OPEN = 'data-ag-pp-open';
  const IGN_RM = 'data-ag-cs-ignore-rm', MOT_A = 'data-ag-cs-motion', CHROMA_STORE_KEY = '__op_chroma_v1';
  const NO_TR_ATTRS = 'translate=no,data-no-translate=true,data-ag-localization-skip=true,data-agy-no-translate=true,data-antigravity-zh-skip=1,data-ag-no-i18n=,data-ag-owned=1'.split(',').map((s) => s.split('='));
  const SPECIES_DEF = 'k:cat:Gemini Cat:14|c:clawd:Claude Clawd:0|d:dragon:GPT Dragon:23|w:whale:DeepSeek Whale:31'.split('|').map((s) => { const [key, kind, label, bp] = s.split(':'); return { key, kind, label, basePhase: Number(bp) }; });
  const CAMP_TO_KIND = { claude: 'clawd', gemini: 'cat', gpt: 'dragon', deepseek: 'whale' };

  const isDocHidden = () => !!(doc?.hidden);
  const isPerf = () => { const r = doc?.documentElement, pm = String(r?.dataset?.agCsPerfMode || r?.getAttribute?.(PERF_M) || '').trim().toLowerCase(); return pm === 'performance' || pm === 'eco'; };
  const isPpOpen = () => doc?.documentElement?.getAttribute?.(PP_OPEN) === '1' && isPerf();
  const isAttrB = () => { const r = doc?.documentElement, v = r?.getAttribute?.(WB); return v === '1' ? true : v === '0' ? false : Boolean(r?.hasAttribute?.(WB)); };
  const isWindowBlurred = () => Boolean(isDocHidden() || isAttrB() || S.wb);
  const isHostSleeping = () => Boolean(S.hs || doc?.documentElement?.getAttribute?.(PM) === 'chat');
  const readDpr = () => min(win?.devicePixelRatio || 1, isPerf() ? 1 : 2);
  const isHostDetached = () => !!(hostEl?.isConnected === false);
  const isVramSleepState = () => Boolean(S.off || S.pk || isDocHidden() || isHostSleeping() || isHostDetached());
  const markNoTrOwned = (el) => { if (el?.setAttribute) for (const [k, v] of NO_TR_ATTRS) el.setAttribute(k, v); return el; };
  const getHopApi = () => win?.__agPrismMascotHop || G?.__agPrismMascotHop || null;
  const resolveRm = (v) => { const r = doc?.documentElement; return r?.getAttribute?.(MOT_A) === 'off' ? true : r?.getAttribute?.(IGN_RM) === '1' ? false : !!v; };
  const rand = (a, b) => a + random() * (b - a), ticksIn = (minMs, maxMs) => max(1, round(rand(minMs, maxMs) / TICK));

  S.hs = false; S.ins = null; S.wb = false; S.t = 0; S.off = false; S.pk = false; S.vr = false; S.dpr = readDpr();
  S.rm = false; S.rMq = null; S.pTms = new Set(); S.cln = []; S.ac = Object.create(null); S.ids = [];
  S.cT = []; S.cP = 0; S.cS = []; S.fxC = true; S.dz = false; S.dAt = 0; S.lHo = 0; S.du = 0; S.cSt = -1;
  S.cd = new Map(); S.bnd = null; S.bT = 0; S.lIn = { type: null, pair: null, at: 0, tick: -1 };
  S.pTm = 0; S.tTm = 0; S.tCr = 0; S.tId = null; S.tMs = 0; S.lMD = null;
  S.rim = { on: false, x: -9999, s: 0, t: 'default', d: true }; S.rSg = '0';
  S.pSt = { canvasDraws: 0, canvasSkips: 0, evalSkips: 0, domTransformWrites: 0, domTransformSkips: 0 };
  S.hPr = 'auto'; S.sWU = 0; S.lHK = ''; S.hMC = ''; S.hMA = -1; S.hCT = -10; S.hTk = {}; S.hSv = {};

  const onReducedChange = (e) => { S.rm = resolveRm((e || S.rMq)?.matches); if (S.rm) S.fMz?.(); else S.lAc = nowMs(); S.sHb?.(); };
  S.oRC = onReducedChange;
  try {
    if (win && isFn(win.matchMedia)) {
      S.rMq = win.matchMedia('(prefers-reduced-motion: reduce)');
      S.rm = resolveRm(S.rMq?.matches);
      if (isFn(S.rMq?.addEventListener)) S.rMq.addEventListener('change', onReducedChange);
      else if (isFn(S.rMq?.addListener)) S.rMq.addListener(onReducedChange);
    }
  } catch { S.rm = false; S.rMq = null; }
  if (options.reducedMotion !== undefined) S.rm = resolveRm(options.reducedMotion);

  const later = (ms, fn) => { const id = setTimeout(() => { S.pTms.delete(id); if (!S.off) fn(); }, ms); S.pTms.add(id); return id; };
  const fillKeys = (o, keys, val) => { for (const k of keys.split(',')) o[k] = val; return o; };
  const createActorState = (id, kind, label, phaseTicks, phaseOff = 0) => {
    const a = {
      id, kind, label, pose: 'idle', phaseOff, walkStepTick: -1,
      nextBlinkTick: phaseTicks + ticksIn(2400, 6000), nextBreathTick: phaseTicks + ticksIn(2800, 4200),
      nextTwitchTick: phaseTicks + ticksIn(6000, 10000), nextSnapTick: phaseTicks + ticksIn(8000, 12000),
      nextGlanceAt: nowMs() + phaseTicks * TICK + rand(3000, 7000),
      lastRender: fillKeys({ cw: 0, ch: 0 }, 'poseKey,frameIdx,flip,tintState,tyPx,sqW,sqH,lastRot,clipBottomY', null),
    };
    fillKeys(a, 'x,y,vx,vy,rot,overrideUntil,overrideRot,clipStartTick,symUntil,flying,throws,lastThrowAt,pokeCount,lastPokeAt,nodY,nodUntil,eyeScan,seqStartTick,glanceDir,glanceUntil,balRot,passBoostUntil,lastDomRot,awakeUntil,typeWriteUntil', 0);
    fillKeys(a, 'sqx,sqy,patrolDir,twitchLen', 1);
    fillKeys(a, 'blinkTick,breathTick,twitchTick,snapTick,forceTwitchStart,typeWriteTick', -99);
    fillKeys(a, 'overridePose,sym,stackedOn,el,canvas,seq,seqThen,faceDir,clipParam,prevX,lastFx,lastSq,lastDomX,lastDomY,lastDomZ', null);
    fillKeys(a, 'dragging,ballisticActive,mirror,blinkDouble,glanceSecond,inPropHold,_dragFinish', false);
    fillKeys(a, 'twitchSide,snapSide,forceTwitchSide', 'R');
    return a;
  };
  const buildRosterSpecs = (r) => {
    const specs = [];
    for (const sd of SPECIES_DEF) {
      if (!(Number(r[sd.key]) > 0)) continue;
      specs.push({ id: sd.kind, kind: sd.kind, label: sd.label, phaseTicks: sd.basePhase, phaseOff: specs.length * 4 + (sd.key === 'k' ? 4 : sd.key === 'd' ? 7 : sd.key === 'w' ? 10 : 0) });
    }
    return specs;
  };
  const resolveInitialRoster = (o) => {
    if (o.mascot !== undefined) { const parsed = parseMascotSpec(o.mascot); if (parsed) return parsed; }
    const q = !!o.quadEnabled;
    return { c: 1, k: 1, d: q ? 1 : 0, w: q ? 1 : 0, minis: !!o.miniPileEnabled };
  };
  S.ros = resolveInitialRoster(options);
  S.sp = encodeMascotSpec(S.ros);
  for (const sp of buildRosterSpecs(S.ros)) { S.ac[sp.id] = createActorState(sp.id, sp.kind, sp.label, sp.phaseTicks, sp.phaseOff); S.ids.push(sp.id); }

  const miniCrabs = [{ id: 'cowboy', x: 16, dir: 1 }, { id: 'shades', x: 76, dir: -1 }, { id: 'wizard', x: 136, dir: 1 }];
  miniCrabs.forEach((mc, idx) => {
    mc.kind = 'mini'; mc.blinkAt = -99; mc.nextBlink = ticksIn(1500, 6000); mc.lastX = mc.px = mc.x; mc.speed = [1.05, 0.86, 1.18][idx] || 1.0;
    fillKeys(mc, 'y,vx,vy,rot,balRot,flying,perchUntil,lastDomRot', 0);
    fillKeys(mc, 'bumpUntilTick,passHopUntilTick,cooldownTick', -1);
    fillKeys(mc, 'dragging,ballisticActive,mirror', false);
    fillKeys(mc, 'stackedOn,leap,act,lastDomX,lastDomY,lastDomZ,lastFrameKey', null);
  });
  S.ms = miniCrabs;

  const rAF = (win && isFn(win.requestAnimationFrame) && win.requestAnimationFrame.bind(win)) || (typeof requestAnimationFrame === 'function' ? requestAnimationFrame : (fn) => later(16, () => fn(nowMs())));
  const getStorage = () => { try { return options.storage || win?.localStorage || (typeof localStorage !== 'undefined' ? localStorage : null); } catch { return null; } };
  const readChromaSaved = () => { try { return Boolean(getStorage()?.getItem(CHROMA_STORE_KEY) === '1'); } catch { return false; } };
  const writeChromaSaved = (on) => { try { const st = getStorage(); if (!st) return; if (on) st.setItem(CHROMA_STORE_KEY, '1'); else if (isFn(st.removeItem)) st.removeItem(CHROMA_STORE_KEY); else st.setItem(CHROMA_STORE_KEY, '0'); } catch {} };
  const normalizeCamp = (c) => (c === 'claude' || c === 'gemini' || c === 'gpt' || c === 'deepseek' ? c : 'gemini');
  const activeMainActors = () => S.ids.map((id) => S.ac[id]).filter(Boolean);
  const campActors = (targetCamp = S.cp) => { const k = CAMP_TO_KIND[targetCamp] || 'cat'; return activeMainActors().filter((a) => a.kind === k); };
  const workingActors = () => { const m = campActors(S.cp); if (m.length) return m; const all = activeMainActors(); return all.length ? [all[0]] : []; };
  const isWorkingActor = (a) => Boolean(a && workingActors().includes(a));
  const leaderActor = () => workingActors()[0] || null;
  const partnerActor = () => { const list = activeMainActors(); if (!list.length) return null; const ws = workingActors(), nw = list.find((a) => !ws.includes(a)); if (nw) return nw; const l = ws[0] || list[0]; return list.find((a) => a !== l) || l; };
  const nR = (v) => (isFin(Number(v)) ? max(0, Number(v)) : 0);

  S.cp = normalizeCamp(options.camp); S.qe = S.ros.d > 0 || S.ros.w > 0;
  S.st = !!options.streaming; S.tr = Number(options.streamTier || 2); S.er = !!options.hasError;
  S.ym = options.yieldMode || 'none'; S.ly = Number(options.leapOffsetY || 0);
  S.pw = nR(options.popoverRightWidth); S.lw = nR(options.leftReserveWidth); S.rw = nR(options.rightReserveWidth);
  S.mp = !!S.ros.minis; S.or = !!options.orchestrator; S.wn = !!options.winter; S.pc = readChromaSaved();
  S.cG = !options.storage && hostEl && typeof hostEl === 'object' ? hostEl.__opChromaGates || (hostEl.__opChromaGates = { tuned: false, forged: false }) : { tuned: false, forged: false };
  S.qMs = isFin(options.quietAfterMs) ? max(0, Number(options.quietAfterMs)) : 12000;
  S.lAc = nowMs(); S.hSd = isFin(options.habitatSeed) ? floor(Number(options.habitatSeed)) : floor(random() * 60);
  S.gNw = isFn(options.getNow) ? options.getNow : () => Date.now();

  const canTriggerPair = (key, now, cdMs) => { const until = S.cd.get(key) || 0; if (now < until) return false; S.cd.set(key, now + cdMs); return true; };
  const gB = () => {
    if (S.off || S.bnd) return S.off ? null : S.bnd;
    let m = win?.__agPrismMascotBond || G?.__agPrismMascotBond;
    if (!m && !S.bT && isFn(loadBondModule)) { S.bT = 1; m = loadBondModule(); }
    return (S.bnd = m?.mountRigBond?.(win, { storage: options.storage, nowFn: nowMs, mains: activeMainActors, workers: workingActors, tower: (...a) => S.gTM(...a), ent: (...a) => S.gE(...a), isMini: isMiniEnt }) || null);
  };
  const rb = (...a) => gB()?.rb(...a);
  const recordInteraction = (type, pair, now = nowMs()) => { S.lIn = { type, pair, at: now, tick: S.t }; gB()?.ri(type, pair, now); };

  if (isFn(hostEl.replaceChildren)) hostEl.replaceChildren();
  else if (isFn(hostEl.removeChild)) { let c; while ((c = hostEl.firstChild || hostEl.children?.[0])) hostEl.removeChild(c); }
  else if (Array.isArray(hostEl.children)) hostEl.children.length = 0;

  const zeroCv = (cv, drop) => { if (!cv) return; cv.width = cv.height = 0; if (drop) { cv._ctx = null; if (cv.__agRotOff) { zeroCv(cv.__agRotOff, 1); cv.__agRotOff = null; } } };
  const rmNode = (n) => { if (!n) return; if (isFn(n.remove)) n.remove(); else if (n.parentNode?.removeChild) n.parentNode.removeChild(n); else if (hostEl?.removeChild) try { hostEl.removeChild(n); } catch {} };
  const miniGroupEl = markNoTrOwned(doc.createElement('div'));
  miniGroupEl.className = 'ag-v2-mini-pile';
  if (miniGroupEl.style) miniGroupEl.style.zIndex = 'auto';
  hostEl.appendChild(miniGroupEl);
  S.mG = miniGroupEl;

  const mountMiniDom = (mc) => {
    if (mc.canvas) return;
    const cv = markNoTrOwned(doc.createElement('canvas'));
    cv.className = 'ag-v2-mini-crab-canvas'; cv.width = round(40 * S.dpr); cv.height = round(32 * S.dpr); cv.dataset.miniCrab = mc.id;
    if (cv.style) Object.assign(cv.style, { pointerEvents: 'auto', cursor: 'grab', touchAction: 'none', transformOrigin: '20px 26px' });
    miniGroupEl.appendChild(cv); mc.canvas = mc.el = cv; mc._ctx = isFn(cv.getContext) ? (cv._ctx = cv.getContext('2d')) : null; mc.lastFrameKey = null;
  };
  const dropPtrCleanup = (e) => { if (!isFn(e._pointerCleanup)) return; const idx = S.cln.indexOf(e._pointerCleanup); if (idx >= 0) S.cln.splice(idx, 1); try { e._pointerCleanup(); } catch {} e._pointerCleanup = null; };
  const clrDomRef = (e) => { e._ctx = e.el = e.canvas = e.lastDomX = e.lastDomY = e.lastDomZ = null; e.lastDomRot = 0; e.lastDomDirect = e.lastDomDrag = undefined; };
  const unmountMiniDom = (mc) => { if (!mc.canvas && !mc.el) return; dropPtrCleanup(mc); zeroCv(mc.canvas, true); rmNode(mc.canvas || mc.el); mc.lastFrameKey = null; clrDomRef(mc); };
  const syncMiniDom = (bindPtr = true) => {
    for (const mc of miniCrabs) {
      if (S.mp) { const had = !!mc.canvas; mountMiniDom(mc); if (!had && (S.vr || isVramSleepState())) zeroCv(mc.canvas); if (bindPtr && !mc._pointerCleanup && mc.el) S.bEP(mc); }
      else unmountMiniDom(mc);
    }
  };
  if (S.mp) miniCrabs.forEach(mountMiniDom);

  const createActorDom = (actor, beforeNode = null) => {
    if (actor.el) return;
    const btn = markNoTrOwned(doc.createElement('div'));
    btn.className = 'ag-v2-mascot-actor';
    for (const [k, v] of [['data-mascot-id', actor.id], ['data-no-press-spring', '1'], ['role', 'button'], ['tabindex', '-1'], ['aria-label', actor.label]]) btn.setAttribute(k, v);
    const cv = markNoTrOwned(doc.createElement('canvas'));
    cv.className = 'ag-v2-mascot-canvas'; cv.width = round(96 * S.dpr); cv.height = round(84 * S.dpr);
    if (cv.style) cv.style.transformOrigin = `${16 * PX}px ${27 * PX}px`;
    btn.appendChild(cv); actor.el = btn; actor.canvas = cv; actor._ctx = isFn(cv.getContext) ? (cv._ctx = cv.getContext('2d')) : null;
    if (beforeNode?.parentNode === hostEl && isFn(hostEl.insertBefore)) hostEl.insertBefore(btn, beforeNode);
    else hostEl.appendChild(btn);
  };
  for (const a of activeMainActors()) createActorDom(a);

  const fxCanvas = markNoTrOwned(doc.createElement('canvas'));
  fxCanvas.className = 'ag-v2-chroma-fx'; S.fx = fxCanvas;
  const releaseFxCanvas = () => { fxCanvas.width = fxCanvas.height = 0; if (fxCanvas.style) { fxCanvas.style.width = fxCanvas.style.height = '0px'; fxCanvas.style.display = 'none'; } S.fxC = true; };
  if (fxCanvas.style) Object.assign(fxCanvas.style, { position: 'absolute', left: '0', bottom: '0', pointerEvents: 'none', zIndex: '42', imageRendering: 'pixelated' });
  releaseFxCanvas(); hostEl.appendChild(fxCanvas);

  const unmountActorDom = (a) => {
    if (!a) return;
    a.stackedOn = null;
    for (const e of [...Object.values(S.ac), ...miniCrabs]) if (e?.stackedOn === a.id) { e.stackedOn = null; e.y = 0; }
    S.rEn(a); a.dragging = false; a.y = 0; dropPtrCleanup(a); zeroCv(a.canvas, 1); rmNode(a.el); clrDomRef(a);
    if (a.lastRender) { a.lastRender.poseKey = null; a.lastRender.cw = a.lastRender.ch = 0; }
  };
  const syncRosterActors = () => {
    const nextSpecs = buildRosterSpecs(S.ros), nextIds = nextSpecs.map((s) => s.id), nextSet = new Set(nextIds);
    let domChanged = false;
    for (const oldId of S.ids) if (!nextSet.has(oldId)) { const o = S.ac[oldId]; if (o) unmountActorDom(o); delete S.ac[oldId]; domChanged = true; }
    for (const sp of nextSpecs) {
      let a = S.ac[sp.id];
      if (!a) { a = createActorState(sp.id, sp.kind, sp.label, sp.phaseTicks, sp.phaseOff); S.ac[sp.id] = a; }
      if (!a.el) { createActorDom(a, fxCanvas); if (S.vr || isVramSleepState()) zeroCv(a.canvas); S.bEP(a); domChanged = true; }
    }
    S.ids = nextIds; S.qe = S.ros.d > 0 || S.ros.w > 0; S.mp = !!S.ros.minis;
    syncMiniDom(true); S.sp = encodeMascotSpec(S.ros); S.sDA();
    return domChanged;
  };

  ensureHabitatStyle(doc, S.hTk);
  const habitatEl = markNoTrOwned(doc.createElement('div'));
  habitatEl.className = 'ag-v2-habitat-prop'; habitatEl.setAttribute('aria-hidden', 'true');
  if (habitatEl.style) Object.assign(habitatEl.style, { position: 'absolute', right: '28px', bottom: '2px', width: '24px', height: '30px', pointerEvents: 'none', overflow: 'visible', zIndex: '14', imageRendering: 'pixelated', backgroundRepeat: 'no-repeat', backgroundSize: '24px 30px' });
  hostEl.appendChild(habitatEl); S.hEl = habitatEl;
  const resolveHabitatMode = (force = false) => {
    if (S.hPr !== 'auto') return S.hPr;
    const wNow = S.gNw();
    if (!force && S.hMC && abs(wNow - S.hMA) < 1000) return S.hMC;
    S.hMA = wNow; return (S.hMC = resolveHabitatModeForTime(wNow, S.hSd, S.sWU));
  };
  const isLightTheme = () => doc?.documentElement?.getAttribute?.('data-ag-cs-theme') === 'light';
  const resolveHabitatToneKey = (lk, dark) => {
    if (lk === 'warm') return 'amber';
    const r = doc?.documentElement, acc = r?.getAttribute?.('data-ag-cs-accent') || 'follow';
    if (/^(?:cobalt|iris|amber|mono)$/.test(acc)) return acc;
    const pal = r?.getAttribute?.('data-ag-cs-palette') || 'obsidian';
    return pal === 'warm' || pal === 'claude' || (!dark && pal === 'obsidian' && r?.getAttribute?.('data-ag-cs-light-preset') === 'alabaster') ? 'warm' : 'default';
  };
  const evalActorHabLight = (a, mode = resolveHabitatMode(), save = false) => {
    const lk = HABITAT_LIGHT_KIND[mode] || null;
    if (!a || !lk) return { lv: 0, dir: 0, tone: 'amber', dark: true, strength: 0 };
    const sw = S.rSW(), cx = S.eCx(a), fy = a.stackedOn ? S.fY(a) : a.y || 0, dk = !isLightTheme(), tn = resolveHabitatToneKey(lk, dk), k = `${mode}|${sw}|${round(cx)}|${round(fy)}|${tn}|${dk ? 1 : 0}`;
    if (save && a._habK === k && a._habL) return a._habL;
    const dxH = cx - max(24, sw - 40), dist = max(0, 1 - abs(dxH) / 240), vert = max(0, 1 - abs(fy) / 56), str = dist * (0.45 + 0.55 * dist) * vert * (dk ? 1 : 0.55), lv = round(str * 10);
    const dir = lv > 0 && abs(dxH) > 24 ? (dxH < 0 ? clamp(round(-dxH / 42), 1, 2) : -clamp(round(dxH / 42), 1, 2)) : 0;
    const res = { lv, dir, tone: tn, dark: dk, strength: round(str * 100) / 100 };
    if (save) { a._habK = k; a._habL = res; }
    return res;
  };
  const buildHabitatSvgUri = (mode) => {
    if (S.hSv[mode]) return S.hSv[mode];
    const spr = PROPS[HABITAT_MODES.includes(mode) ? 'hab' + mode[0].toUpperCase() + mode.slice(1) : 'habCactus'];
    if (!spr?.rows) return '';
    const cell = 3, oy = max(0, 10 - spr.rows.length), pal = PALETTES.clawd, rects = [];
    for (let ry = 0; ry < spr.rows.length; ry++) {
      const row = spr.rows[ry], py = (oy + spr.oy + ry) * cell;
      for (let rx = 0; rx < row.length; rx++) {
        const ch = row[rx], col = ch !== '.' && ch !== ' ' ? pal[ch] : '';
        if (!col) continue;
        let r = 1; while (rx + r < row.length && row[rx + r] === ch) r++;
        rects.push(`<rect x="${(spr.ox + rx) * cell}" y="${py}" width="${cell * r}" height="${cell}" fill="${col}"/>`);
        rx += r - 1;
      }
    }
    return (S.hSv[mode] = `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="24" height="30" viewBox="0 0 24 30" shape-rendering="crispEdges">${rects.join('')}</svg>`)}")`);
  };
  const setOptA = (el, k, on, v) => (on ? el?.setAttribute?.(k, v) : el?.removeAttribute?.(k));
  const renderHabitatProp = (force = false) => {
    if (isVramSleepState() || (!force && S.t - S.hCT < 10 && S.lHK)) return;
    S.hCT = S.t;
    const mode = resolveHabitatMode(force);
    if (!force && mode === S.lHK) return;
    S.lHK = mode;
    const uri = buildHabitatSvgUri(mode), lk = HABITAT_LIGHT_KIND[mode] || '';
    if (uri && habitatEl.style) habitatEl.style.backgroundImage = uri;
    habitatEl.setAttribute('data-habitat-mode', mode); setOptA(habitatEl, 'data-habitat-light', Boolean(lk), lk);
  };
  const resizeStageCvs = () => {
    for (const a of activeMainActors()) { if (a?.canvas) { a.canvas.width = round(96 * S.dpr); a.canvas.height = round(84 * S.dpr); } if (a?.lastRender) a.lastRender.poseKey = null; }
    for (const mc of miniCrabs) { if (mc.canvas) { mc.canvas.width = round(40 * S.dpr); mc.canvas.height = round(32 * S.dpr); } mc.lastFrameKey = null; }
  };
  const reclaimStageVram = () => {
    if (S.vr) return;
    S.vr = true; releaseFxCanvas();
    for (const a of activeMainActors()) { zeroCv(a?.canvas); if (a?.lastRender) { a.lastRender.poseKey = null; a.lastRender.cw = a.lastRender.ch = 0; } }
    for (const mc of miniCrabs) { zeroCv(mc.canvas); mc.lastFrameKey = null; }
  };
  const restoreStageVram = () => {
    const mains = activeMainActors();
    if (!S.vr && mains.every((a) => a.canvas && a.canvas.width > 0) && (!S.mp || miniCrabs.every((mc) => mc.canvas && mc.canvas.width > 0))) return false;
    S.dpr = readDpr(); S.vr = false; resizeStageCvs(); S.lHK = ''; return true;
  };
  const miniById = new Map(miniCrabs.map((m) => [m.id, m]));
  const getEnt = (id) => (hasOwn(S.ac, id) ? S.ac[id] : miniById.get(id) || null);
  const isMiniEnt = (ent) => Boolean(ent?.kind === 'mini');
  const entHalfW = (ent) => (isMiniEnt(ent) ? 13 : 22);
  const mountStepH = (hid, r = null) => { const h = getEnt(hid); return !h || isMiniEnt(h) ? 16 : isMiniEnt(r) ? (h.kind === 'whale' ? 13 : 16) : h.kind === 'whale' ? 22 : 25; };
  const allActiveEnts = () => (S.mp ? [...activeMainActors(), ...miniCrabs] : activeMainActors());
  const maxTowerDepthAllowed = () => activeMainActors().length + (S.mp ? miniCrabs.length : 0);
  const syncStageDpr = () => { const n = readDpr(); if (n === S.dpr) return false; S.dpr = n; resizeStageCvs(); return true; };

  Object.assign(S, {
    hD: isDocHidden, pOp: isPpOpen, aB: isAttrB, wB: isWindowBlurred, hS: isHostSleeping, hDt: isHostDetached, vSl: isVramSleepState,
    gHA: getHopApi, rRm: resolveRm, oRC: onReducedChange, rndF: rand, tIn: ticksIn, lt: later, rAF, wCS: writeChromaSaved,
    nC: normalizeCamp, mA: activeMainActors, cA: campActors, wk: workingActors, iW: isWorkingActor, ld: leaderActor, pt: partnerActor,
    nR, cTP: canTriggerPair, gB, rb, ri: recordInteraction, zCv: zeroCv, rmN: rmNode, sMD: syncMiniDom, rFx: releaseFxCanvas,
    sRA: syncRosterActors, rHM: resolveHabitatMode, lTh: isLightTheme, rTK: resolveHabitatToneKey, eHL: evalActorHabLight,
    sOA: setOptA, rHP: renderHabitatProp, rcV: reclaimStageVram, rsV: restoreStageVram, gE: getEnt, iM: isMiniEnt,
    hW: entHalfW, sH: mountStepH, aE: allActiveEnts, mTD: maxTowerDepthAllowed, sD: syncStageDpr,
  });
});
