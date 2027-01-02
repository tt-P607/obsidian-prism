(function (root, mod) {
  if (typeof module === 'object' && module.exports) module.exports = mod;
  else (root.__agDualMascotRigParts || (root.__agDualMascotRigParts = {})).pose = mod;
})(typeof globalThis !== 'undefined' ? globalThis : window, function buildPoseAndPhysics(G, B, A) {
  'use strict';

  const { max, min, round, abs, floor, random, clamp, isFin, hasOwn } = B;
  const { CLAWD_PARTS, CAT_PARTS, DRAGON_PARTS, WHALE_PARTS, PROPS, SYMS, recolorFrame, shiftFrame } = A;

  const BLINKABLE_POSES = new Set(['idle', 'walk', 'lookNod', 'readAlong', 'gaze']);
  const SLOW_TAIL_POSES = new Set(['idle', 'lookNod', 'readAlong', 'gaze']);
  const CRYSTAL_HIDE_POSES = new Set([
    'siren', 'onFire', 'cheerSticks', 'peek', 'flat', 'rickroll', 'carry', 'whaleSpout',
    'slashGoal', 'slashBoost', 'slashSchedule', 'slashGrill', 'slashLearnBulb',
  ]);
  const CRYSTAL_OK_SYMS = new Set([SYMS.sweat, SYMS.z1, SYMS.z2, SYMS.dozeZ0, SYMS.dozeZ1, SYMS.dozeZ2, SYMS.sleepBubble0, SYMS.sleepBubble1]);
  const YAWN_STRETCH_SPLIT = 10;

  const PLANT_STAGES_C = [[5, 'seed'], [9, 'p1'], [13, 'p2'], [17, 'p3'], [23, 'p4'], [27, 'wilt1'], [31, 'wilt2']];
  const PLANT_STAGES_K = [[5, 'seed'], [9, 'p1'], [13, 'p2'], [17, 'p3'], [23, 'p4']];
  const pickStage = (t, v, fb) => { for (const [lim, k] of t) if (v < lim) return k; return fb; };

  const POSE_DSL_RAW =
    'flat:sh=w14,b=flat,e=flatEyes,l=~,C:L=flatLeft,C:R=flatRight,K:a=flat,K:w=~,K:t=curl|' +
    'dangle:sh=~,e=wide,l=dangle/flailA/dangle2/flailB~4,C:b=turnL/turnR~f,C:L=up,C:R=up,K:a=airplane,K:t=puff|' +
    'write:l=crouch,z=1,1=sheet,2=quill1/quill2~f,C:b=stand/turnR~f,C:R=write1/write2~f,K:a=stand/nod~f,K:w=write1/write2~f,K:t=sway/curl~f|' +
    'happy:e=happy,C:b=squash/stand~f,C:l=crouch/stand~f,C:L=up,C:R=up,K:a=nod/stand~f,K:w=cheer,K:t=up/puff~f|' +
    'pet:e=happy,C:b=squash/stand~f,C:l=crouch/stand~f,C:L=up,C:R=up,K:a=nod/stand~f,K:w=cheer,K:t=up/puff~f|' +
    'jiggle:l=flailA/flailB/flailC~3,e=happy,C:L=up,C:R=up,K:a=stand,K:t=puff|' +
    'peek:z=1,N:l=crouch,e=open/open/open/half~4,C:L=front,C:R=front,K:t=curl,W:e=peekOpen/peekOpen/peekOpen/loafHalf~4,W:w=tuck,W:t=loaf|' +
    'angry:b=squash/stand~f,l=walkA/walkB~f,C:e=squint,K:a=airplane,K:e=wide,K:t=puff|' +
    'groom:K:a=nod,K:e=shut,K:w=groom1/groom2~f|' +
    'tilt:b=turnL,e=half,K:a=nod,K:t=curl|' +
    'wow:e=wide,C:b=tall,C:L=up,C:R=up,K:a=stand,K:w=up,K:t=puff|' +
    'sulk:b=turnL,e=squint/shut~c,l=tuck,y=vein,C:L=front,C:R=front,K:a=airplane,K:t=curl|' +
    'polish:b=turnR,e=open/open/happy/open~4,1=mug,2=cloth1/cloth2~c,C:R=front,K:a=stand|' +
    'chaseDot:S:a=airplane,S:b=squash/stretch~c,S:e=wide,S:l=walkA/stand~c,S:t=puff,S:1=laser0/laser1/laser2~l,S:y=spark|' +
    'stretch:e=shut,y=tilde,C:b=tall,C:l=stand,C:L=up,C:R=up,K:a=stand,K:b=stretch,K:t=puff|' +
    'spinHop:b=turnR/stand/turnL/squash~4,e=open/open/open/happy~4,l=tuck/tuck/tuck/crouch~4,K:t=puff|' +
    'cheerSticks:b=squash/stand~f,l=crouch/stand~f,e=happy,1=stickLT/stickUp/stickRT/stickUp~4,2=stickRTM/stickUpM/stickLTM/stickUpM~4,y=note,C:L=up,C:R=up,K:a=stand/nod~c,K:w=up,K:t=puff|' +
    'chatGreet:b=stand/squash~c,e=happy,y=heart/note~c,C:L=up/stub~c,K:a=nod,K:t=up/puff~c|' +
    'balance:e=wide,C:L=open,C:R=open,K:a=airplane,K:w=cheer,K:t=puff|' +
    'worry:e=half/squint~c,l=tuck,y=sweat,C:L=front,C:R=front,K:a=airplane,K:t=curl|' +
    'salute:e=happy,y=spark,C:R=up,K:a=stand,K:w=upR,K:t=up|' +
    'carry:C:e=up,C:L=open,C:R=open|' +
    'eat:C:b=stand/squash~23-,K:b=stand/squash~21-,C:l=stand/crouch~23-,K:l=stand/crouch~21-,C:e=half/open~c,C:e=happy/~23-,K:e=happy/half~21-,C:1=bowlEmpty/bowl~21-,K:1=bowlEmpty/bowl~19-,2=chop2/chop1~c,C:2=~/~21-,K:2=~/~19-,C:Y=heart/~23-,K:Y=heart/~21-,K:a=nod|' +
    'eatFish:b=stand/squash~21-,l=stand/crouch~21-,C:e=half,K:e=half/open~c,e=happy/~21-,1=fishBone/fishDish~19-,Y=heart/~21-,K:a=stand/nod~21-,K:t=sway/up~c|' +
    'catStretch:S:a=loaf/nod~18-,S:b=loaf/stretch~18-,S:e=loafHalf/shut~18-,S:l=~/~18-,S:t=loaf/up~18-,S:Y=z1/tilde~18-|' +
    'dragonFlame:b=turnR,e=happy/happy/happy/happy/squint/squint~l,m=small,1=dragonFlame0/dragonFlame1/dragonFlame2~l,y=fireSpark0/fireSpark1/fireSpark2~l,K:a=airplane,K:w=up/cheer~c,K:t=puff,C:L=up,C:R=front|' +
    'whaleSpout:b=squash/stand~c,N:l=crouch/stand~c,W:l=~,e=happy,1=whaleSpout0/whaleSpout1/whaleSpout2~l,K:a=nod/stand~c,K:w=cheer/up~c,K:t=puff,C:L=up,C:R=up|' +
    'letter:b=turnR,e=open,e=half/~10-19,e=happy/~19-,1=envS/letter~0-6,1=envSOpen/~6-11,Y=heart/~19-,K:a=nod|' +
    'rickroll:b=leanR/squash/leanL/stand~4,e=happy/open~c,1=micStand/micSink1~0-31,1=micSink2/~34-,y=note,K:a=stand/nod~c,K:w=cheer,C:L=up/stub~c,C:R=stub/up~c|' +
    'readAlong:e=open/open/half/half~l,e=open/~0-2,e=open/~14-,z=0/0/1/1~l,z=0/~0-2,z=0/~14-,N:l=stand/stand/crouch/crouch~l,N:l=stand/~0-2,N:l=stand/~14-,C:y=note|' +
    'yawn:e=half,e=shut/~2-9,m=small/~0-2,m=yawn/~2-9,y=tilde/~4-9,K:a=nod/~0-9,K:t=puff/~2-9,K:t=curl/~9-,C:b=tall/~2-9,C:L=up/~2-9,C:R=up/~2-9|' +
    'wave:e=happy,K:a=nod,K:w=upR/upR/none/none~l,K:w=none/~12-,K:y=note,C:R=up/up/waveOut/waveOut~l,C:R=stub/~12-,C:y=note/heart~0-12|' +
    'slashPlan:b=turnR,1=blueprint,e=happy/open~14-,z=1/~8-11,l=crouch/~8-11,y=spark/note~14-,K:a=nod,K:w=write1,K:t=sway,C:R=front|' +
    'slashGoal:0=goalFlame1/goalFlame0~c,b=squash/stand~0-8,l=crouch/stand~0-8,e=happy/squint~14-,1=headband,y=spark,K:a=nod/stand~0-8,K:w=cheer/up~0-8,K:t=puff,C:L=front/up~0-8,C:R=front/up~0-8|' +
    'slashBoost:e=wide,1=goggles,2=iceCrystal/iceCrystalSpin/iceCrystalHi/iceCrystalSpin~4,y=spark,K:a=stand,K:w=up,K:t=puff,C:L=up,C:R=up|' +
    'slashTeam:e=happy,1=flag0/flag1~c,y=spark,C:R=up,K:a=stand,K:w=upR,K:t=puff|' +
    'slashBrowser:0=waveSplash1/waveSplash0~c,b=leanR/turnR~c,1=shadesProp,2=surfboard,y=spark,K:a=airplane,K:t=puff|' +
    'slashCompact:b=squash/leanR~c,b=stand/~16-,l=crouch/stand~c,l=stand/~16-,e=happy/squint~16-,1=cloudBig/cubeGlow~0-9,1=cloudMid/~9-16,y=spark/~16-,K:a=stand/nod~16-,K:w=up/cheer~16-,K:t=puff/sway~16-,C:L=up/front~16-,C:R=up/front~16-|' +
    'slashSchedule:1=hourglass1/hourglass0~c,2=pocketWatch,e=half/open~c,e=happy/~10-14,z=1/~10-14,l=crouch/~10-14,y=note,K:a=nod,K:t=sway,C:R=front|' +
    'slashGrill:e=squint,1=spotlight,2=micHand,y=q,C:R=front,K:a=nod,K:w=write1,K:t=curl|' +
    'slashLearnBook:e=half/open~c,1=book0/book1~c,y=note,C:R=front,K:a=nod,K:w=write1,K:t=sway|' +
    'slashLearnBulb:1=bulbOn/bulbOff~9-,e=happy/half~9-,y=spark/q~9-,K:a=stand/nod~9-,K:t=puff/curl~9-,C:R=up/~9-|' +
    'nightSip:e=half/happy~c,1=hotCup0/hotCup1~c,y=tilde,C:R=front,K:a=nod,K:t=curl|' +
    'feedCoffee:e=happy,1=hotCup0/hotCup1~c,y=heart,C:R=front,K:a=nod/stand~f,K:t=up/puff~f|' +
    'feedDonut:b=squash/stand~c,l=crouch/stand~c,e=happy,1=donut0/donut1~0-10,y=heart,K:a=nod/stand~c,K:t=up/puff~c,C:R=front';

  const DSL_KEY_MAP = { 0: 'backProp', sh: 'shadow', b: 'body', e: 'eyes', l: 'legs', L: 'clawL', R: 'clawR', a: 'ears', w: 'paws', t: 'tail', m: 'mouth', 1: 'prop1', 2: 'prop2', y: 'extraSym', Y: 'forceSym', z: 'sink' };
  const POSE_DSL = Object.create(null);
  for (const seg of POSE_DSL_RAW.split('|')) {
    const idx = seg.indexOf(':');
    POSE_DSL[seg.slice(0, idx)] = seg.slice(idx + 1).split(',').map((kv) => {
      let scope = '', rest = kv;
      if (rest[1] === ':') { scope = rest[0]; rest = rest.slice(2); }
      const eq = rest.indexOf('='), prop = DSL_KEY_MAP[rest.slice(0, eq)], rawV = rest.slice(eq + 1);
      if (rawV === '~') return [scope, prop, 0, null];
      const tIdx = rawV.lastIndexOf('~');
      if (tIdx >= 0) {
        const m = rawV.slice(tIdx + 1), parts = rawV.slice(0, tIdx).split('/').map((x) => (x === '~' ? null : x)), di = m.indexOf('-');
        return [scope, prop, di >= 0 ? [+m.slice(0, di), m.slice(di + 1) ? +m.slice(di + 1) : 1e9] : m, parts];
      }
      return [scope, prop, 0, prop === 'sink' ? +rawV : rawV];
    });
  }

  function applyDslPose(s, rules, c) {
    for (const [sc, prop, mode, val] of rules) {
      if (sc && (sc === 'C' ? c.isFelineRig : sc === 'K' ? !c.isFelineRig : sc === 'S' ? !c.isCat : sc === 'W' ? !c.isWhale : c.isWhale)) continue;
      let v = val;
      if (mode) {
        if (Array.isArray(mode)) v = val[c.lt >= mode[0] && c.lt < mode[1] ? 0 : 1];
        else if (mode === 'f') v = val[c.frameMod ? 0 : 1];
        else if (mode === 'c') v = val[c.clipMod ? 0 : 1];
        else if (mode === '4') v = val[c.phase4];
        else if (mode === '3') v = val[c.tickIdx % 3];
        else if (mode === 'l') v = val[c.lt % val.length];
        if (v === '') continue;
      }
      if (prop === 'extraSym') { if (!c.sym) s.extraSym = v; }
      else if (prop === 'forceSym') s.extraSym = v;
      else s[prop] = prop === 'sink' && v !== null ? +v : v;
    }
  }

  const POSE_RECIPES = {
    idle: null,
    squash(s, { isFelineRig, isWhale, p }) {
      s.shadow = 'w14'; s.body = 'squash'; s.legs = isWhale ? null : 'crouch';
      if (isFelineRig) { s.ears = 'nod'; s.eyes = 'half'; if (isWhale) s.paws = 'tuck'; } else s.eyes = shiftFrame(p.eyes.squint, 0, 1);
    },
    loaf(s, { isCat, isWhale, poseKey, tickIdx }) {
      if (!isCat && !isWhale) return;
      s.shadow = 'w14'; s.ears = 'loaf'; s.body = 'loaf'; s.legs = null;
      if (isWhale) s.paws = 'tuck';
      s.eyes = 'loafShut';
      s.tail = poseKey === 'sleep' || isWhale ? 'loaf' : floor(tickIdx / 4) % 2 ? 'loaf' : 'curl';
    },
    sleep(s, c) {
      if (c.isCat || c.isWhale) POSE_RECIPES.loaf(s, c);
      else if (c.isDragon) { s.shadow = 'w14'; s.body = 'squash'; s.ears = 'loaf'; s.eyes = 'shut'; s.legs = 'tuck'; s.paws = 'tuck'; s.tail = 'curl'; }
      else { s.body = 'squash'; s.eyes = 'shut'; s.legs = 'tuck'; }
    },
    walk(s, { isCat, isDragon, isWhale, tickIdx, opts }) {
      const b = floor(tickIdx / 2) % 4;
      if (isWhale) { s.legs = null; if (b % 2 === 0) s.sink = -1; s.body = opts.dir === 'left' ? 'turnL' : 'turnR'; s.paws = b < 2 ? 'flap' : 'none'; s.tail = b < 2 ? 'puff' : 'sway'; return; }
      s.legs = ['walkA', 'stand', 'walkB', 'stand'][b];
      if (b % 2 === 0) s.sink = 1;
      if (isCat) s.tail = b < 2 ? 'up' : 'sway';
      else if (isDragon) { s.body = opts.dir === 'left' ? 'turnL' : 'turnR'; s.paws = b % 2 === 0 ? 'cheer' : 'none'; s.tail = b < 2 ? 'up' : 'sway'; }
      else s.body = opts.dir === 'left' ? 'turnL' : 'turnR';
    },
    plant(s, { isFelineRig, lt, sym, p }) {
      s.legs = lt < 8 ? 'crouch' : 'stand';
      if (isFelineRig) { s.ears = 'nod'; s.body = lt < 8 ? 'squash' : 'stand'; s.eyes = lt >= 16 && lt <= 24 ? 'happy' : 'open'; s.prop1 = pickStage(PLANT_STAGES_K, lt, 'wilt2'); s.prop2 = lt >= 17 && lt < 21 ? 'd1' : null; }
      else { s.body = lt < 8 ? 'squash2' : 'stand'; s.clawR = lt < 8 ? 'low' : 'stub'; s.eyes = lt < 8 ? shiftFrame(p.eyes.open, 0, 3) : lt >= 16 && lt <= 24 ? 'happy' : lt > 24 ? 'half' : 'open'; s.prop1 = pickStage(PLANT_STAGES_C, lt, 'wilt3'); s.prop2 = lt >= 17 && lt < 21 ? 'd1' : lt >= 21 && lt < 23 ? 'd2' : null; s.extraSym = lt > 28 ? SYMS.sweat : sym; }
    },
    butterfly(s, { isFelineRig, lt, clipMod, sym }) {
      const lp = lt % 16 >= 8, r = lt >= 24 && lt <= 30;
      s.eyes = r ? 'happy' : lp ? 'openL' : 'openR';
      s.prop1 = r ? 'bfRest' : lp ? (clipMod ? 'bfLeftUp' : 'bfLeftDn') : clipMod ? 'bfUp' : 'bfDn';
      s.extraSym = r ? SYMS.spark : sym;
      if (isFelineRig) { s.ears = r ? 'nod' : 'stand'; s.tail = clipMod ? 'sway' : 'puff'; } else s.clawR = lt % 10 < 5 ? 'reach1' : 'stub';
    },
    onFire(s, { lt }) {
      const cool = lt >= 30;
      s.backProp = cool ? null : 'fire' + (lt < 5 ? 1 : lt < 10 ? 2 : 3) + (lt % 4);
      s.prop1 = 'mug'; s.eyes = 'open'; s.extraSym = cool ? PROPS.smoke : SYMS['fireSpark' + (lt % 3)];
    },
    siren(s, { isFelineRig, lt, clipMod }) {
      const x = floor(lt / 6) % 2 ? 'B' : '', i = lt % 4, bn = ['beamL', 'beamF', 'beamR', null][i];
      s.body = clipMod ? 'squash' : 'stand'; s.eyes = 'wide';
      s.prop1 = ['sirenL', 'sirenF', 'sirenR', 'sirenDim'][i] + x; s.prop2 = bn ? bn + x : null;
      s.extraSym = clipMod ? SYMS.bang : SYMS.sweat; if (isFelineRig) s.ears = 'airplane';
    },
    lookNod(s, { isFelineRig, lt, opts, sym }) {
      const fL = opts.dir === 'left', at = Number(opts.clipParam ?? (isFelineRig ? 9 : 5)), nod = lt >= at && lt < at + 2;
      s.body = fL ? 'turnL' : 'turnR'; s.eyes = nod ? 'happy' : fL ? 'openL' : 'openR';
      if (nod) { s.sink = 1; s.legs = 'crouch'; }
      s.extraSym = sym || (lt >= at + 2 && lt < at + 8 ? (isFelineRig ? SYMS.heart : SYMS.note) : null);
    },
    gaze(s, { isCat, isDragon, opts }) {
      const fL = opts.dir === 'left', up = opts.clipParam === 1;
      s.body = fL ? 'turnL' : 'turnR'; s.eyes = up ? (fL ? 'upL' : 'upR') : fL ? 'openL' : 'openR';
      if ((isCat || isDragon) && (opts.earTwitch === 'L' || opts.earTwitch === 'R')) s.ears = opts.earTwitch === 'L' ? 'twitchL' : 'twitchR';
    },
  };

  const ALL_POSE_KEYS = Array.from(new Set([...Object.keys(POSE_DSL), ...Object.keys(POSE_RECIPES), 'yawnStretch']));
  const resolvePart = (dict, val) => (typeof val === 'string' ? dict[val] || null : val || null);

  function buildClipLayers(kind, poseKey, tickIdx, opts = {}) {
    if (poseKey === 'yawnStretch') {
      const lt = Number(opts.clipTick ?? tickIdx), first = lt < YAWN_STRETCH_SPLIT;
      return buildClipLayers(kind, first ? 'yawn' : 'stretch', tickIdx, { ...opts, clipTick: first ? lt : lt - YAWN_STRETCH_SPLIT });
    }
    const isCat = kind === 'cat', isDragon = kind === 'dragon', isWhale = kind === 'whale', isFelineRig = isCat || isDragon || isWhale;
    const p = isCat ? CAT_PARTS : isDragon ? DRAGON_PARTS : isWhale ? WHALE_PARTS : CLAWD_PARTS;
    const frameMod = tickIdx % 2, phase4 = tickIdx % 4, sym = opts.sym ? SYMS[opts.sym] : null;
    const lt = Number(opts.clipTick ?? tickIdx), clipMod = lt % 2, blinkStage = opts.blinkStage || (opts.blink ? 'closed' : null);
    const s = {
      backProp: null, shadow: opts.noShadow ? null : 'w12', body: 'stand',
      eyes: opts.eyeScan === -1 ? 'openL' : opts.eyeScan === 1 ? 'openR' : 'open',
      legs: isWhale ? null : 'stand', mouth: null, prop1: null, prop2: null, extraSym: sym, sink: 0,
      clawL: isFelineRig ? null : 'stub', clawR: isFelineRig ? null : 'stub',
      ears: isFelineRig ? 'stand' : null, paws: isFelineRig ? 'none' : null,
      tail: isFelineRig ? ['up', 'sway', 'curl', 'up'][phase4] : null,
    };
    const ctx = { isCat, isDragon, isWhale, isFelineRig, p, poseKey, tickIdx, lt, frameMod, clipMod, phase4, opts, sym };
    if (hasOwn(POSE_RECIPES, poseKey)) { if (POSE_RECIPES[poseKey]) POSE_RECIPES[poseKey](s, ctx); }
    else if (POSE_DSL[poseKey]) applyDslPose(s, POSE_DSL[poseKey], ctx);
    if (isFelineRig && s.body === 'squash' && s.ears === 'stand') s.ears = 'nod';
    if (isDragon && (poseKey === 'happy' || poseKey === 'pet')) s.paws = frameMod ? 'up' : 'cheer';
    if (isDragon && poseKey === 'peek') s.paws = 'tuck';
    if (isWhale && (poseKey === 'happy' || poseKey === 'pet') && !s.prop1) s.prop1 = frameMod ? 'whaleSpout1' : 'whaleSpout0';
    if (isWhale && poseKey === 'flat') s.tail = 'loaf';
    if (isFelineRig && SLOW_TAIL_POSES.has(poseKey)) s.tail = opts.reduced ? 'up' : floor(tickIdx / 3) % 2 ? 'sway' : 'up';
    if (poseKey === 'idle') {
      if (isCat || isDragon) {
        if (opts.earTwitch === 'L' || opts.earTwitch === 'R') s.ears = 'twitch' + opts.earTwitch;
        if (isDragon && opts.clawSnap) s.paws = 'cheer';
      } else if (isWhale) { if (opts.earTwitch) s.tail = 'puff'; if (opts.clawSnap) s.paws = 'flap'; }
      else if (opts.clawSnap === 'L' || opts.clawSnap === 'R') s['claw' + opts.clawSnap] = 'open';
      if (opts.breath) { s.sink = 1; if (!isWhale) s.legs = 'crouch'; if (s.shadow) s.shadow = 'w14'; }
    }
    if (isWhale && s.sink > 0) { if (s.body === 'stand') s.body = 'squash'; s.sink = 0; }
    const backProp = resolvePart(PROPS, s.backProp), shadow = resolvePart(p.shadow, s.shadow), legs = resolvePart(p.legs, s.legs);
    const body = resolvePart(p.body, s.body), mouth = resolvePart(p.mouth, s.mouth);
    let eyes = resolvePart(p.eyes, s.eyes);
    const prop1 = resolvePart(PROPS, s.prop1), prop2 = resolvePart(PROPS, s.prop2);
    const extraSym = resolvePart(SYMS, s.extraSym) || (typeof s.extraSym === 'object' ? s.extraSym : null);
    if (blinkStage && BLINKABLE_POSES.has(poseKey)) {
      const eyeDx = eyes === p.eyes.open ? 0 : eyes === p.eyes.openL ? -1 : eyes === p.eyes.openR ? 1 : null;
      if (eyeDx !== null) eyes = shiftFrame(blinkStage === 'half' ? p.eyes.half : p.eyes.blink, eyeDx, 0);
    }
    const sh = (f) => (s.sink ? shiftFrame(f, 0, s.sink) : f);
    if (!isFelineRig) {
      let clawL = resolvePart(p.clawL, s.clawL), clawR = resolvePart(p.clawR, s.clawR);
      if (s.body === 'squash') { if (clawL === p.clawL.up) clawL = shiftFrame(clawL, 0, 2); if (clawR === p.clawR.up) clawR = shiftFrame(clawR, 0, 2); }
      let crystal = null;
      if (opts.crystal && !CRYSTAL_HIDE_POSES.has(poseKey) && !(extraSym && !CRYSTAL_OK_SYMS.has(extraSym))) crystal = opts.crystalBob ? PROPS.iceCrystalHi : PROPS.iceCrystal;
      const wDec = opts.winter ? G.__agPrismMascotWinterDecor?.buildWinterLayers?.({ kind, poseKey, bodyKey: s.body, body, clawLKey: s.clawL, clawRKey: s.clawR, tickIdx, reduced: !!opts.reduced, crystal: !!crystal, hasTopProp: !!(prop1 || prop2) }) : null;
      return [backProp, shadow, legs, sh(body), sh(mouth), sh(eyes), sh(clawL), sh(clawR), ...(wDec ? wDec.map(sh) : []), prop1, prop2, crystal, extraSym].filter(Boolean);
    }
    const ears = resolvePart(p.ears, s.ears), paws = resolvePart(p.paws, s.paws), tail = resolvePart(p.tail, s.tail);
    return [backProp, shadow, sh(tail), legs, sh(body), sh(mouth), sh(ears), sh(eyes), sh(paws), prop1, prop2, extraSym].filter(Boolean);
  }

  const BLINK_SINGLE = ['half', 'closed', 'half'];
  const BLINK_DOUBLE = ['half', 'closed', 'half', 'closed', 'half'];
  const MINI_BLINK_CACHE = new WeakMap();
  function miniBlinkFrame(fr) {
    let out = MINI_BLINK_CACHE.get(fr);
    if (!out) { out = recolorFrame(fr, { o: 's' }); MINI_BLINK_CACHE.set(fr, out); }
    return out;
  }

  const CRAB_ENCOUNTER_SEQ = new WeakMap();
  function classifyPairEncounter(opts = {}) {
    const { xA = 0, yA = 0, walkingA = false, dirA = 1, xB = 0, yB = 0, walkingB = false, dirB = -1, contactDist = 42, verticalTol = 22 } = opts;
    if (abs(yA - yB) > verticalTol) return null;
    const dx = xB - xA;
    if (abs(dx) >= contactDist || (!walkingA && !walkingB)) return null;
    const sign = dx >= 0 ? 1 : -1, dA = dirA >= 0 ? 1 : -1, dB = dirB >= 0 ? 1 : -1;
    if (walkingA && walkingB && dA * sign > 0 && dB * sign < 0) return { kind: 'bump', sign };
    if (walkingA && !walkingB && dA * sign > 0 && abs(dx) >= 10) return { kind: 'passBy', mover: 'A', stationary: 'B', dir: dA };
    if (walkingB && !walkingA && dB * sign < 0 && abs(dx) >= 10) return { kind: 'passBy', mover: 'B', stationary: 'A', dir: dB };
    if (walkingA && walkingB && dA === dB && abs(dx) >= 8) { const rearIsA = dA > 0 ? xA < xB : xA > xB; return { kind: 'passBy', mover: rearIsA ? 'A' : 'B', stationary: rearIsA ? 'B' : 'A', dir: dA }; }
    return null;
  }

  function stepMiniCrabCorridor(crabs, opts = {}) {
    const minX = isFin(opts.minX) ? opts.minX : 2, maxX = max(minX + 16, isFin(opts.maxX) ? opts.maxX : 220);
    const contactDist = isFin(opts.contactDist) ? opts.contactDist : 26, nowTick = isFin(opts.nowTick) ? opts.nowTick : 0, events = [];
    if (!Array.isArray(crabs) || crabs.length === 0) return events;
    let pairCounts = CRAB_ENCOUNTER_SEQ.get(crabs);
    if (!pairCounts) { pairCounts = new Map(); CRAB_ENCOUNTER_SEQ.set(crabs, pairCounts); }
    for (const mc of crabs) {
      if (!mc || mc.act) continue;
      if (!isFin(mc.px)) mc.px = isFin(mc.x) ? mc.x : minX;
      if ((mc.bumpUntilTick || -1) > nowTick) { mc.px = clamp(mc.px, minX, maxX); continue; }
      const spd = isFin(mc.speed) ? mc.speed : 1.0; mc.dir = mc.dir >= 0 ? 1 : -1;
      let next = mc.px + mc.dir * spd;
      if (next <= minX) { next = minX; mc.dir = 1; } else if (next >= maxX) { next = maxX; mc.dir = -1; }
      mc.px = next;
    }
    for (let i = 0; i < crabs.length; i++) {
      const a = crabs[i];
      if (!a || a.act || (a.cooldownTick || -99) > nowTick) continue;
      for (let j = i + 1; j < crabs.length; j++) {
        const b = crabs[j];
        if (!b || b.act || (b.cooldownTick || -99) > nowTick) continue;
        const dx = b.px - a.px;
        if (abs(dx) >= contactDist) continue;
        const sign = dx >= 0 ? 1 : -1, dA = a.dir >= 0 ? 1 : -1, dB = b.dir >= 0 ? 1 : -1;
        const headOn = dA * sign > 0 && dB * sign < 0, sameDirChase = dA === dB && abs(dx) >= 4;
        if (!headOn && !sameDirChase) continue;
        const doPass = (vaulter, yielded) => { vaulter.px = clamp(vaulter.px + vaulter.dir * 8, minX, maxX); vaulter.passHopUntilTick = nowTick + 4; yielded.blinkAt = nowTick; a.cooldownTick = b.cooldownTick = nowTick + 9; events.push({ type: 'crabPass', pair: `${vaulter.id}-${yielded.id}` }); };
        if (headOn) {
          const pairKey = [a.id, b.id].sort().join('-'), count = pairCounts.get(pairKey) || 0;
          pairCounts.set(pairKey, count + 1);
          if (count % 2 === 0) { a.px = clamp(a.px - sign * 3, minX, maxX); b.px = clamp(b.px + sign * 3, minX, maxX); a.dir = -sign; b.dir = sign; a.bumpUntilTick = b.bumpUntilTick = nowTick + 3; a.cooldownTick = b.cooldownTick = nowTick + 8; events.push({ type: 'crabBump', pair: `${a.id}-${b.id}` }); }
          else doPass(a, b);
        } else { const rearIsA = dA > 0 ? a.px < b.px : a.px > b.px; doPass(rearIsA ? a : b, rearIsA ? b : a); }
        break;
      }
    }
    return events;
  }

  const CHROMA_HEX = ['#4285F4', '#9B72CB', '#EA4335', '#FBBC04', '#5CC6FC'];
  const CHROMA_STOPS = CHROMA_HEX.map((h) => [0, 2, 4].map((o) => parseInt(h.slice(o + 1, o + 3), 16)));
  const CHROMA_CACHE = Object.create(null);

  function evalChromaColorAt(gx, gy, phase = 0, isShadow = false) {
    const sum = gx + gy, pNorm = ((phase % 1) + 1) % 1, pStep = round(pNorm * 12);
    const cacheable = Number.isInteger(sum) && sum >= -64 && sum <= 128 && abs(pNorm * 12 - pStep) < 1e-5;
    let cKey = 0;
    if (cacheable) { cKey = ((pStep % 12) << 9) | ((sum + 64) << 1) | (isShadow ? 1 : 0); const hit = CHROMA_CACHE[cKey]; if (hit) return hit; }
    const raw = (sum * 0.068 - (cacheable ? (pStep % 12) / 12 : phase)) % 1;
    const u = (raw < 0 ? raw + 1 : raw) * CHROMA_STOPS.length, i0 = floor(u) % CHROMA_STOPS.length, i1 = (i0 + 1) % CHROMA_STOPS.length;
    const t = u - floor(u), s = t * t * (3 - 2 * t), c0 = CHROMA_STOPS[i0], c1 = CHROMA_STOPS[i1];
    let r = c0[0] + (c1[0] - c0[0]) * s, g = c0[1] + (c1[1] - c0[1]) * s, b = c0[2] + (c1[2] - c0[2]) * s;
    if (isShadow) { r = r * 0.68 + 18 * 0.14; g = g * 0.68 + 22 * 0.14; b = b * 0.72 + 40 * 0.14; }
    const hex = (v) => clamp(round(v), 0, 255).toString(16).padStart(2, '0'), out = `#${hex(r)}${hex(g)}${hex(b)}`;
    if (cacheable) CHROMA_CACHE[cKey] = out;
    return out;
  }

  function resolveGroundSeparation(bodies, stageMinX = 12, stageMaxX = 708, minGap = 6) {
    const clampB = (b) => { if (!b.locked) b.cx = clamp(b.cx, stageMinX + b.halfW, stageMaxX - b.halfW); };
    if (!Array.isArray(bodies) || bodies.length < 2) { if (Array.isArray(bodies) && bodies.length === 1) clampB(bodies[0]); return bodies; }
    const span = max(40, stageMaxX - stageMinX), totalHalfW = bodies.reduce((s, b) => s + b.halfW * 2, 0);
    const effGap = min(minGap, bodies.length > 1 ? max(0, (span - totalHalfW) / (bodies.length - 1)) : minGap);
    const ordered = bodies.map((b, idx) => ({ b, idx })).sort((a, z) => (abs(a.b.cx - z.b.cx) > 0.01 ? a.b.cx - z.b.cx : a.idx - z.idx)).map((x) => x.b);
    for (const b of ordered) clampB(b);
    for (let iter = 0; iter < 6; iter++) {
      let moved = false;
      for (let i = 0; i < ordered.length - 1; i++) {
        const left = ordered[i], right = ordered[i + 1], req = left.halfW + right.halfW + effGap, dist = right.cx - left.cx;
        if (dist >= req - 0.01) continue;
        const overlap = req - dist; moved = true;
        if (left.locked && right.locked) continue;
        if (left.locked) right.cx += overlap;
        else if (right.locked) left.cx -= overlap;
        else { const lr = max(0, left.cx - left.halfW - stageMinX), rr = max(0, stageMaxX - (right.cx + right.halfW)), sr = lr + rr, wR = sr > 1 ? rr / sr : 0.5; left.cx -= overlap * (1 - wR); right.cx += overlap * wR; }
        clampB(left); clampB(right);
      }
      for (let i = 0; i < ordered.length - 1; i++) { const l = ordered[i], r = ordered[i + 1], req = l.halfW + r.halfW + effGap; if (r.cx - l.cx < req && !r.locked) r.cx = min(stageMaxX - r.halfW, l.cx + req); }
      for (let i = ordered.length - 1; i > 0; i--) { const l = ordered[i - 1], r = ordered[i], req = l.halfW + r.halfW + effGap; if (r.cx - l.cx < req && !l.locked) l.cx = max(stageMinX + l.halfW, r.cx - req); }
      if (!moved) break;
    }
    return bodies;
  }

  function chooseObstacleAction(opts = {}) {
    const canLeap = opts.canLeap !== false, canPerch = !!opts.canPerch, roll = isFin(opts.roll) ? opts.roll : random();
    if (canLeap && canPerch) return roll < 0.42 ? 'leapfrog' : roll < 0.74 ? 'autoPerch' : 'greetTurn';
    if (canLeap) return roll < 0.58 ? 'leapfrog' : 'greetTurn';
    if (canPerch) return roll < 0.52 ? 'autoPerch' : 'greetTurn';
    return 'greetTurn';
  }

  const MASCOT_SPECIES_ORDER = ['c', 'k', 'd', 'w'], MASCOT_MAX_PER_SPECIES = 1, MASCOT_MAX_TOTAL = 4;
  const mkR = (c, k, d, w, m) => ({ c, k, d, w, minis: !!m });
  const MASCOT_PRESET_MAP = { off: mkR(0, 0, 0, 0), crab: mkR(1, 1, 0, 0), dual: mkR(1, 1, 0, 0), minis: mkR(1, 1, 0, 0, 1), quad: mkR(1, 1, 1, 1), 'quad-minis': mkR(1, 1, 1, 1, 1) };

  function parseMascotSpec(raw) {
    if (raw === false) return mkR(0, 0, 0, 0);
    if (typeof raw !== 'string') return null;
    if (hasOwn(MASCOT_PRESET_MAP, raw)) return { ...MASCOT_PRESET_MAP[raw] };
    if (!raw.startsWith('r:') || raw.length <= 2) return null;
    const m = /^r:(?:([ckdw][0-4](?:,[ckdw][0-4])*)?(\+m)?)$/.exec(raw);
    if (!m) return null;
    const out = mkR(0, 0, 0, 0, m[2]), seen = new Set();
    let rawTotal = 0, total = 0;
    if (m[1]) {
      for (const tok of m[1].split(',')) {
        const sp = tok[0], cnt = Number(tok.slice(1));
        if (seen.has(sp) || !Number.isInteger(cnt) || cnt < 0 || cnt > 4) return null;
        seen.add(sp); rawTotal += cnt;
        const clamped = cnt > 0 ? 1 : 0; out[sp] = clamped; total += clamped;
      }
    }
    return rawTotal > 6 || total > MASCOT_MAX_TOTAL ? null : out;
  }

  function encodeMascotSpec(spec) {
    const src = spec && typeof spec === 'object' ? spec : {}, counts = { c: 0, k: 0, d: 0, w: 0 };
    let rem = MASCOT_MAX_TOTAL;
    for (const sp of MASCOT_SPECIES_ORDER) { const n = clamp(Number(src[sp]) > 0 ? 1 : 0, 0, min(MASCOT_MAX_PER_SPECIES, rem)); counts[sp] = n; rem -= n; }
    const minis = Boolean(src.minis), total = counts.c + counts.k + counts.d + counts.w;
    if (total === 0 && !minis) return 'off';
    if (counts.c === 1 && counts.k === 1 && counts.d === 0 && counts.w === 0) return minis ? 'minis' : 'crab';
    if (counts.c === 1 && counts.k === 1 && counts.d === 1 && counts.w === 1) return minis ? 'quad-minis' : 'quad';
    const parts = [];
    for (const sp of MASCOT_SPECIES_ORDER) if (counts[sp] > 0) parts.push(sp + counts[sp]);
    return 'r:' + parts.join(',') + (minis ? '+m' : '');
  }

  const normalizeMascotValue = (raw, fallback = 'crab') => { const parsed = parseMascotSpec(raw); return parsed ? encodeMascotSpec(parsed) : fallback; };
  const isValidMascotValue = (raw) => typeof raw === 'string' && parseMascotSpec(raw) !== null;

  return {
    ALL_POSE_KEYS, buildClipLayers, BLINK_SINGLE, BLINK_DOUBLE, miniBlinkFrame,
    classifyPairEncounter, stepMiniCrabCorridor, CHROMA_HEX, evalChromaColorAt,
    resolveGroundSeparation, chooseObstacleAction, MASCOT_SPECIES_ORDER, MASCOT_MAX_PER_SPECIES,
    MASCOT_MAX_TOTAL, parseMascotSpec, encodeMascotSpec, normalizeMascotValue, isValidMascotValue,
  };
});
