(function (root, mod) {
  if (typeof module === 'object' && module.exports) {
    module.exports = mod;
  } else {
    (root.__agDualMascotRigParts || (root.__agDualMascotRigParts = {})).base = mod;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window, function buildPalettesAndHabitat() {
  'use strict';

  // 双宠像素骨架与物理引擎（PX=3, TICK=100ms, 零黑描边纯方块）
  const PX = 3;
  const TICK = 100;
  const DOZE_TICK = 400;
  const { max, min, round, abs, floor, random, sin, cos, PI } = Math;
  const clamp = (v, lo, hi) => max(lo, min(hi, v));
  const isFin = Number.isFinite;
  const isFn = (v) => typeof v === 'function';
  const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const nowMs = () => performance.now();

  const OFFICIAL_OPEN_REF = [
    '..############..',
    '..############..',
    '..##o######o##..',
    '..##o######o##..',
    '..############..',
    '################',
    '################',
    '..############..',
    '...#.#....#.#...',
    '...#.#....#.#...',
  ];

  const decodePal = (s, base) => {
    const o = base ? { ...base } : {};
    for (const p of s.split(';')) o[p[0]] = p[1] === 'r' ? p.slice(1) : '#' + p.slice(1);
    return o;
  };
  const SHARED_PROP_PALETTE = decodePal(
    'k9c958c;wfbf8f1;cecdfc6;ga8a194;B5b8fb9;bcfe3ee;rcc4f45;ye8b64a;hrgba(20, 20, 19, 0.20);d9a8e80;D6f8ca6;pef9aa6;n8b5e3c;l6a6158;e78716a;F9e3324;fc9642a;Ye0a23c;Vfff1dc;mrgba(120, 112, 104, 0.55);G7dff9b;trgba(125, 255, 155, 0.38);Nff6bd6;urgba(255, 107, 214, 0.38);Weffff3;Z232120;z756f69;A3d8bff;Ed6e8ff;C2753a8;irgba(80, 150, 255, 0.78);Irgba(80, 150, 255, 0.32);Lff3b30;Hffd6d2;xb3312a;jrgba(255, 80, 60, 0.78);Jrgba(255, 80, 60, 0.32);Pd87e64;Mded6cc;Rff3b4f;ac6d9f7;v788eac;K9b72f2;S3f7f5c'
  );
  const PALETTES = {};
  for (const row of (
    'clawd:1:#d97757;sbf684c;o141413;Od97757;qe8a88e;Qf1cbbb|' +
    'cat:1:#947fd6;s735eb5;o141413;ka89fc4;B6a8fd6;O947fd6;qb6a7e6;Qd9cff6|' +
    'dragon:1:#d7dfef;s95a1c2;o1e1936;Oc6cce6;qbfbde6;Qe2e1f7;Uedf1fc;Ta3a5d6;X818ab2|' +
    'whale:1:#4e6fff;s3450cf;o141413;O4e6fff;q86a2ff;Qc7d6ff;Ue5f0ff;Ta8cbff;X38bdf8|' +
    'cowboy:0:#d97757;sbf684c;o141413;H8b5e3c;Ra6744e;hrgba(20, 20, 19, 0.18)|' +
    'shades:0:#e0896b;sc16f53;o141413;G141413;g6d778a;wffffff;hrgba(20, 20, 19, 0.18)|' +
    'wizard:0:#8a74cf;s6a56aa;o141413;M5c4b9e;ye8b64a;bcfe3ee;hrgba(20, 20, 19, 0.18)'
  ).split('|')) {
    const [name, sh, spec] = row.split(':');
    PALETTES[name] = decodePal(spec, sh === '1' ? SHARED_PROP_PALETTE : null);
  }

  const RIM_PALS = Object.fromEntries(
    'default:164,208,255;155,114,203;37,99,235;124,58,237|warm:255,220,176;240,163,126;194,89,52;217,119,6|cobalt:148,228,255;66,133,244;29,78,216;2,132,199|iris:221,214,254;165,138,248;91,33,182;139,92,246|amber:253,230,138;242,184,75;180,83,9;245,158,11|mono:236,242,248;148,163,184;51,65,85;100,116,139'
      .split('|')
      .map((s) => {
        const [k, v] = s.split(':');
        return [k, v.split(';')];
      })
  );
  const HABITAT_LIGHT_STYLE_ID = 'ag-prism-habitat-light-css';
  const HABITAT_MODES = Object.freeze(
    'lamp,lantern,candle,campfire,crystal,starjar,cactus,hourglass,coffee,books,vinyl'.split(',')
  );
  const HABITAT_LIGHT_KIND = Object.freeze({
    lamp: 'warm',
    lantern: 'warm',
    candle: 'warm',
    campfire: 'warm',
    crystal: 'prism',
    starjar: 'prism',
  });
  const HABITAT_POOLS = Object.freeze({
    night: HABITAT_MODES.slice(0, 6),
    morning: ['coffee', 'cactus', 'books'],
    afternoon: ['cactus', 'coffee', 'books', 'vinyl', 'crystal'],
    evening: ['lantern', 'lamp', 'starjar', 'candle', 'vinyl'],
  });
  const resolveHabitatModeForTime = (nowMsVal = Date.now(), seed = 0, scheduleUntil = 0) => {
    const t = isFin(nowMsVal) ? nowMsVal : Date.now();
    if (t < scheduleUntil) return 'hourglass';
    const h = new Date(t).getHours();
    const pool =
      h >= 21 || h < 6
        ? HABITAT_POOLS.night
        : h < 11
          ? HABITAT_POOLS.morning
          : h < 17
            ? HABITAT_POOLS.afternoon
            : HABITAT_POOLS.evening;
    return pool[abs(floor(t / 864e5) * 7 + h + floor(Number(seed) || 0)) % pool.length];
  };
  const HABITAT_LIGHT_CSS = (() => {
    const H = '.ag-v2-habitat-prop',
      L = H + '[data-habitat-light]',
      W = H + '[data-habitat-light="warm"]',
      P = H + '[data-habitat-light="prism"]';
    const LT = 'html[data-ag-cs-theme="light"]',
      Z =
        'html:is([data-ag-cs-perf-mode="performance"],[data-ag-cs-perf-mode="eco"],[data-ag-cs-motion="off"],[data-ag-cs-win-blur="1"],[data-ag-pp-open="1"])';
    const cv = (k, o = 0) => '--ag-prism-hc0:' + RIM_PALS[k][o] + ';--ag-prism-hc1:' + RIM_PALS[k][o + 1];
    const rg = (c, a) => 'rgba(var(--ag-prism-hc' + c + '),' + (a === 0 ? '0' : 'var(--ag-prism-' + a + ')') + ')';
    return (
      H +
      '{position:absolute;overflow:visible;pointer-events:none!important}' +
      L +
      '{--ag-prism-ha0:.32;--ag-prism-ha1:.15;--ag-prism-ha2:.048;--ag-prism-ga0:.26;--ag-prism-ga1:.1;--ag-prism-hd:4.8s}' +
      L +
      '::before,' +
      L +
      '::after{content:"";position:absolute;left:50%;pointer-events:none!important;z-index:-1;will-change:opacity;animation:ag-prism-hab-breath var(--ag-prism-hd) ease-in-out infinite}' +
      L +
      '::before{top:38%;width:48px;height:46px;transform:translate(-50%,-50%);border-radius:50%;background:radial-gradient(circle closest-side at 50% 50%,' +
      rg(0, 'ha0') +
      ' 0%,' +
      rg(0, 'ha1') +
      ' 34%,' +
      rg(1, 'ha2') +
      ' 62%,' +
      rg(1, 0) +
      ' 90%)}' +
      L +
      '::after{bottom:3px;width:58px;height:8px;transform:translateX(-50%);background:radial-gradient(ellipse closest-side at 50% 50%,' +
      rg(0, 'ga0') +
      ' 0%,' +
      rg(1, 'ga1') +
      ' 44%,' +
      rg(1, 0) +
      ' 82%)}' +
      W +
      '{' +
      cv('amber') +
      '}' +
      H +
      ':is([data-habitat-mode="candle"],[data-habitat-mode="campfire"]){--ag-prism-hd:4.3s}' +
      P +
      '{' +
      cv('default') +
      ';--ag-prism-hd:5.2s}' +
      'cobalt,iris,amber,mono'
        .split(',')
        .map(
          (k) =>
            'html[data-ag-cs-accent="' +
            k +
            '"] ' +
            P +
            '{' +
            cv(k) +
            '}' +
            LT +
            '[data-ag-cs-accent="' +
            k +
            '"] ' +
            P +
            '{' +
            cv(k, 2) +
            '}'
        )
        .join('') +
      'html:is([data-ag-cs-palette="warm"],[data-ag-cs-palette="claude"]):not([data-ag-cs-accent="cobalt"],[data-ag-cs-accent="iris"],[data-ag-cs-accent="amber"],[data-ag-cs-accent="mono"]) ' +
      P +
      '{' +
      cv('warm') +
      '}' +
      LT +
      ' ' +
      L +
      '{--ag-prism-ha0:.16;--ag-prism-ha1:.065;--ag-prism-ha2:.02;--ag-prism-ga0:.12;--ag-prism-ga1:.04}' +
      LT +
      ' ' +
      W +
      '{' +
      cv('amber', 2) +
      '}' +
      LT +
      ' ' +
      P +
      '{' +
      cv('default', 2) +
      '}' +
      '@keyframes ag-prism-hab-breath{0%,100%{opacity:.78}50%{opacity:1}}' +
      Z +
      ' ' +
      L +
      '::before,' +
      Z +
      ' ' +
      L +
      '::after{animation:none!important;opacity:.86}' +
      '@media (prefers-reduced-motion:reduce){html:not([data-ag-cs-ignore-rm="1"]) ' +
      L +
      '::before,html:not([data-ag-cs-ignore-rm="1"]) ' +
      L +
      '::after{animation:none!important;opacity:.86}}'
    );
  })();
  const habStyleRefs = new WeakMap();
  const rmStyleEl = (el) => {
    try {
      if (el) isFn(el.remove) ? el.remove() : el.parentNode?.removeChild?.(el);
    } catch {}
  };
  const findHabStyle = (d) => {
    try {
      return isFn(d?.getElementById)
        ? d.getElementById(HABITAT_LIGHT_STYLE_ID)
        : isFn(d?.querySelector)
          ? d.querySelector('#' + HABITAT_LIGHT_STYLE_ID)
          : null;
    } catch {
      return null;
    }
  };
  const ensureHabitatStyle = (d, tok) => {
    if (!d || !isFn(d.createElement)) return null;
    let rec = habStyleRefs.get(d);
    if (!rec) {
      rec = { toks: new Set(), el: null };
      habStyleRefs.set(d, rec);
    }
    if (tok) rec.toks.add(tok);
    try {
      const ex = findHabStyle(d) || (rec.el && rec.el.parentNode ? rec.el : null);
      if (ex) {
        if (ex.textContent !== HABITAT_LIGHT_CSS) ex.textContent = HABITAT_LIGHT_CSS;
        return (rec.el = ex);
      }
      const st = d.createElement('style');
      st.id = HABITAT_LIGHT_STYLE_ID;
      st.setAttribute?.('id', HABITAT_LIGHT_STYLE_ID);
      st.setAttribute?.('data-ag-owned', '1');
      st.textContent = HABITAT_LIGHT_CSS;
      (d.head || d.documentElement || d.body)?.appendChild?.(st);
      return (rec.el = st);
    } catch {
      return null;
    }
  };
  const releaseHabitatStyle = (d, tok) => {
    if (!d) return;
    const rec = habStyleRefs.get(d);
    if (rec && tok) rec.toks.delete(tok);
    if (!rec || rec.toks.size === 0) {
      rmStyleEl(rec?.el);
      rmStyleEl(findHabStyle(d));
      habStyleRefs.delete(d);
    }
  };
  const disposeHabitatStyle = (d) => {
    const ref = d || (typeof document !== 'undefined' ? document : null);
    if (!ref) return;
    const rec = habStyleRefs.get(ref);
    if (rec) rec.toks.clear();
    releaseHabitatStyle(ref, null);
  };

  return {
    PX,
    TICK,
    DOZE_TICK,
    max,
    min,
    round,
    abs,
    floor,
    random,
    sin,
    cos,
    PI,
    clamp,
    isFin,
    isFn,
    hasOwn,
    nowMs,
    OFFICIAL_OPEN_REF,
    PALETTES,
    RIM_PALS,
    HABITAT_LIGHT_STYLE_ID,
    HABITAT_MODES,
    HABITAT_LIGHT_KIND,
    resolveHabitatModeForTime,
    HABITAT_LIGHT_CSS,
    ensureHabitatStyle,
    releaseHabitatStyle,
    disposeHabitatStyle,
  };
});
