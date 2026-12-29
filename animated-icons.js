(function (root, factory) {
  const api = factory(root);
  if (root) root.__agAnimatedIcons = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : window, function (root) {
  'use strict';
  const GOOGLE_COLORS = Object.freeze({ blue: '#4285F4', red: '#EA4335', yellow: '#FBBC04', green: '#34A853', coreLight: '#FFFFFF' });
  const esc = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const ea = (a) => (a && typeof a === 'object' ? Object.entries(a).map(([k, v]) => (v != null && v !== false ? (v === true ? ` ${k}` : ` ${k}="${esc(v)}"`) : '')).join('') : '');
  const GEM_D = 'M12 1.2c.25 0 .47.17.53.41c.21.79.48 1.56.8 2.31c1.23 2.86 3.39 5.02 6.25 6.25c.75.32 1.52.59 2.31.8c.24.06.41.28.41.53s-.17.47-.41.53a16 16 0 0 0-2.31.8c-2.86 1.23-5.02 3.39-6.25 6.25c-.32.75-.59 1.52-.8 2.31a.55.55 0 0 1-.53.41a.55.55 0 0 1-.53-.41a16 16 0 0 0-.8-2.31c-1.23-2.86-3.39-5.02-6.25-6.25a16 16 0 0 0-2.31-.8A.55.55 0 0 1 1.2 12c0-.25.17-.47.41-.53c.79-.21 1.56-.48 2.31-.8c2.86-1.23 5.02-3.39 6.25-6.25c.32-.75.59-1.52.8-2.31c.06-.24.28-.41.53-.41Z';
  const GEAR_D = 'M12 8.8a3.2 3.2 0 1 0 0 6.4 3.2 3.2 0 0 0 0-6.4Zm7.4 6.2a1.6 1.6 0 0 0 .32 1.76l.06.06a1.9 1.9 0 1 1-2.68 2.68l-.06-.06a1.6 1.6 0 0 0-1.76-.32 1.6 1.6 0 0 0-.98 1.46V21a1.9 1.9 0 1 1-3.8 0v-.08a1.6 1.6 0 0 0-.98-1.46 1.6 1.6 0 0 0-1.76.32l-.06.06a1.9 1.9 0 1 1-2.68-2.68l.06-.06a1.6 1.6 0 0 0 .32-1.76 1.6 1.6 0 0 0-1.46-.98H3a1.9 1.9 0 1 1 0-3.8h.08a1.6 1.6 0 0 0 1.46-.98 1.6 1.6 0 0 0-.32-1.76l-.06-.06a1.9 1.9 0 1 1 2.68-2.68l.06.06a1.6 1.6 0 0 0 1.76.32h.08a1.6 1.6 0 0 0 .98-1.46V3a1.9 1.9 0 1 1 3.8 0v.08a1.6 1.6 0 0 0 .98 1.46h.08a1.6 1.6 0 0 0 1.76-.32l.06-.06a1.9 1.9 0 1 1 2.68 2.68l-.06.06a1.6 1.6 0 0 0-.32 1.76v.08a1.6 1.6 0 0 0 1.46.98H21a1.9 1.9 0 1 1 0 3.8h-.08a1.6 1.6 0 0 0-1.46.98Z';
  const elp = (cx, cy, rx, ry, f) => `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="${f}"/>`;
  function renderGoogleSparkOrbitSvg(o = {}) {
    const sz = +o.size > 0 ? +o.size : 16, tier = String(o.tier || 'auto').toLowerCase(), mono = !!(o.monochrome || tier === 'fixed');
    const lk = tier === 'fixed' ? '<g class="ai-part-lock" opacity="0.82"><rect x="15.8" y="16.4" width="6.4" height="5.2" rx="1.3" fill="currentColor"/><path d="M17.4 16.4V15a1.6 1.6 0 0 1 3.2 0v1.4" stroke="currentColor" stroke-width="1.35" fill="none"/></g>' : '';
    const body = mono ? `<path d="${GEM_D}" fill="currentColor" fill-opacity="${tier === 'low' ? '0.45' : '0.88'}"/>`
      : `<path d="${GEM_D}" fill="${GOOGLE_COLORS.blue}"/><g style="clip-path:path('${GEM_D}')"><g style="filter:blur(2.7px)">${elp(9.4,4.4,7,6,GOOGLE_COLORS.red)}${elp(4.6,13.2,6.2,5.6,GOOGLE_COLORS.yellow)}${elp(10.4,20.2,6.6,5.6,GOOGLE_COLORS.green)}${elp(18,10.8,6.8,6.4,'#3B82F6')}</g></g>`;
    const xg = !mono && tier === 'xhigh' ? `<path class="ai-part-orbit-outer" d="${GEM_D}" stroke="#4285F4" stroke-width="0.95" opacity="0.62" transform="scale(1.06)" style="transform-origin:12px 12px"/>` : '';
    return `<svg class="ag-spark-orbit-svg${o.className ? ` ${esc(o.className)}` : ''}"${o.xmlns ? ' xmlns="http://www.w3.org/2000/svg"' : ''}${o.animIcon === false ? '' : ' data-anim-icon="google-spark-orbit"'} data-brand="antigravity" data-tier="${esc(tier)}" data-monochrome="${mono}" width="${sz}" height="${sz}" viewBox="0 0 24 24" fill="none" aria-hidden="true"${ea(o.attrs)}>${xg}<g class="ai-part-spark-core">${body}</g>${lk}</svg>`;
  }
  const renderGoogleSparkOrbitDataUri = (o = {}) => `data:image/svg+xml,${encodeURIComponent(renderGoogleSparkOrbitSvg({ size: o.size || 32, tier: o.tier || 'auto', monochrome: !!o.monochrome, xmlns: true, animIcon: false }))}`;
  const pt = (c, d, ex = '') => `<path class="ai-part-${c}" d="${d}"${ex}/>`, gp = (c, s) => `<g class="ai-part-${c}">${s}</g>`, pd = (d) => `<path d="${d}"/>`;
  const fr = (x) => '<rect class="ai-part-frame" x="3" y="4" width="18" height="16" rx="3"/>' + pt('rail', `M${x} 4v16`);
  const TEMPLATES = Object.freeze({
    'panel-left': () => fr(9.2), 'panel-right': () => fr(14.8),
    'sparkles-pen': () => pt('board', 'M11 4H6.5A2.5 2.5 0 0 0 4 6.5v11A2.5 2.5 0 0 0 6.5 20h11a2.5 2.5 0 0 0 2.5-2.5V13') + gp('pen', pd('M16.4 3.9a1.9 1.9 0 0 1 2.7 2.7L11.5 14.2l-3.4.8.8-3.4 7.5-7.7Z')) + pt('spark', 'M19 2.2v2.6M17.7 3.5h2.6', ' stroke-width="1.6"'),
    search: () => gp('lens', '<circle cx="10.8" cy="10.8" r="6.6"/>' + pd('m15.7 15.7 4.5 4.5')),
    pin: () => gp('pin', pd('M9 4h6l-1 5.2 2.8 2.5v1.5H7.2v-1.5L10 9.2 9 4Z') + pd('M12 13.2V20')),
    'clock-history': () => gp('dial', pd('M3.4 11a8.8 8.8 0 1 1 2 6.2') + pd('M3.2 6.8V11h4.2')) + pt('hand', 'M12 7.4V12l3.1 1.9'),
    'folder-workspace': () => pt('back', 'M3.5 18.5V6.5A2 2 0 0 1 5.5 4.5h4.1l2 2.2h6.9a2 2 0 0 1 2 2v9.8a1.5 1.5 0 0 1-1.5 1.5h-14a1.5 1.5 0 0 1-1.5-1.5Z') + pt('flap', 'M3.7 10.6h16.6'),
    'settings-gear': () => gp('gear', pd(GEAR_D)),
    'trash-sweep': () => gp('lid', pd('M4 6.5h16') + pd('M9 6.5V4.8c0-.7.6-1.3 1.3-1.3h3.4c.7 0 1.3.6 1.3 1.3v1.7')) + gp('bin', pd('M6.2 6.5 7 19.2c.06 1 .88 1.8 1.9 1.8h6.2c1.02 0 1.84-.8 1.9-1.8L17.8 6.5') + pd('M10 10.5v6M14 10.5v6')),
    'copy-check': (o) => { const ck = !!(o?.active); return `<g class="ai-part-copy" style="opacity:${ck ? 0 : 1}">${pt('copy-back', 'M8 8V5.8C8 4.8 8.8 4 9.8 4h8.4C19.2 4 20 4.8 20 5.8v8.4c0 1-.8 1.8-1.8 1.8H16')}<rect class="ai-part-copy-front" x="4" y="8" width="12" height="12" rx="2"/></g>${pt('check', 'M5 12.8l4.4 4.4L19.4 7.2', ` data-path-length="22" style="opacity:${ck ? 1 : 0}"`)}`; },
    'plus-spin': () => gp('plus', pd('M12 5v14M5 12h14')),
    'arrow-up-launch': () => gp('arrow', pd('M12 19V5') + pd('m6.2 10.8 5.8-5.8 5.8 5.8')),
    'chevron-right': () => pt('chevron', 'm9 6 6 6-6 6'), 'chevron-down': () => pt('chevron', 'm6 9 6 6 6-6'),
    'more-horizontal': () => [5.5, 12, 18.5].map((x, i) => `<circle class="ai-part-d${i + 1}" cx="${x}" cy="12" r="1.35" fill="currentColor"/>`).join(''),
    'radar-pulse': () => '<circle class="ai-part-core" cx="12" cy="12" r="2.3"/>' + gp('wave', pd('M7.6 7.6a6.2 6.2 0 0 0 0 8.8M16.4 7.6a6.2 6.2 0 0 1 0 8.8') + pd('M4.6 4.6a10.4 10.4 0 0 0 0 14.8M19.4 4.6a10.4 10.4 0 0 1 0 14.8')),
    'sliders-tune': () => gp('tracks', '<path d="M4 6.5h16M4 12h16M4 17.5h16" stroke-opacity="0.72"/>') + [[9, 6.5], [15, 12], [10, 17.5]].map(([x, y], i) => `<circle class="ai-part-k${i + 1}" cx="${x}" cy="${y}" r="2.1" fill="var(--card,var(--bg-elevated,#141518))"/>`).join(''),
    'sun-moon': () => gp('celestial', pd('M12 7.6a4.4 4.4 0 1 0 4.4 4.4 3.4 3.4 0 0 1-4.4-4.4Z')) + gp('rays', pd('M12 2.8v1.8M12 19.4v1.8M4.2 12H2.4M21.6 12h-1.8M6.1 6.1 4.8 4.8M19.2 19.2l-1.3-1.3M17.9 6.1l1.3-1.3M4.8 19.2l1.3-1.3')),
    'layers-stack': () => pt('top', 'M12 3.5 3.2 8 12 12.5 20.8 8 12 3.5Z') + pt('mid', 'm3.2 12 8.8 4.5 8.8-4.5') + pt('bot', 'm3.2 16 8.8 4.5 8.8-4.5'),
    'zap-bolt': () => pt('bolt', 'M13.2 2.8 4.8 13.4h6.3L10.3 21.2l8.9-10.6h-6.3l.3-7.8Z'),
    'alert-triangle': () => gp('triangle', pd('M10.3 4.2 2.9 17.2a2 2 0 0 0 1.7 3h14.8a2 2 0 0 0 1.7-3L13.7 4.2a2 2 0 0 0-3.4 0Z') + pt('mark', 'M12 9.5v4.2M12 17h.01')),
    'x-close': () => gp('cross', pd('M17.5 6.5 6.5 17.5M6.5 6.5l11 11')),
  });
  const ICON_ALIASES = Object.freeze({ trash: 'trash-sweep', copy: 'copy-check', settings: 'settings-gear', clock: 'clock-history', history: 'clock-history', folder: 'folder-workspace', plus: 'plus-spin', 'arrow-up': 'arrow-up-launch', send: 'arrow-up-launch', sliders: 'sliders-tune', layers: 'layers-stack', zap: 'zap-bolt', alert: 'alert-triangle', close: 'x-close', x: 'x-close', sidebar: 'panel-left', 'new-chat': 'sparkles-pen', automations: 'zap-bolt' });
  const tf = (...a) => a.map((transform) => ({ transform })), t0 = (a) => `translate${a}(0px)`, X0 = t0('X'), Y0 = t0('Y'), T0 = 'translate(0px,0px)', S1 = 'scale(1)', R0 = 'rotate(0deg)', R9 = 'rotate(90deg)', R18 = 'rotate(180deg)';
  const tx = (d) => tf(X0, `translateX(${d}px)`, X0), ty = (d) => tf(Y0, `translateY(${d}px)`, Y0);
  const st = (p, origin, keyframes, ex) => ({ part: p[0] === '.' ? p : '.ai-part-' + p, origin, keyframes, ...ex });
  const C = '12px 12px', SR = `${S1} ${R0}`, RS = `${R0} ${S1}`, PL = '9.2px 12px', PR = '14.8px 12px', FF = { fill: 'forwards' };
  const s3 = (v) => ({ stiffness: v }), d3 = (v) => ({ damping: v }), sd = (a, b) => ({ stiffness: a, damping: b });
  const ICON_SPECS = Object.freeze({
    'google-spark-orbit': { hover: [st('spark-core', C, tf(SR, 'scale(1.1) rotate(8deg)', SR), sd(360, 22))] },
    'panel-left': { hover: [st('rail', PL, tx(1.9))], states: { collapse: [st('rail', PL, tx(-2.2))], expand: [st('rail', PL, tf('translateX(-2px)', 'translateX(2.2px)', X0))] } },
    'panel-right': { hover: [st('rail', PR, tx(-1.9))], states: { collapse: [st('rail', PR, tx(2.2))], expand: [st('rail', PR, tf('translateX(2px)', 'translateX(-2.2px)', X0))] } },
    'sparkles-pen': { hover: [st('pen', '11.5px 14px', tf(R0, 'rotate(-9deg) translate(0.6px,-0.6px)', 'rotate(4deg)', R0), d3(20)), st('spark', '19px 3.5px', tf(SR, 'scale(1.32) rotate(22deg)', SR), { delay: 40, damping: 18 })] },
    search: { hover: [st('lens', '10.8px 10.8px', tf(SR, 'scale(1.08) rotate(-11deg)', SR))] },
    pin: { hover: [st('pin', C, ty(2.2), sd(460, 20))] },
    'clock-history': { hover: [st('hand', C, tf(R0, 'rotate(360deg)'), sd(280, 24))] },
    'folder-workspace': { hover: [st('flap', '12px 19px', tf(`${Y0} scaleY(1)`, 'translateY(1.2px) scaleY(0.88)', `${Y0} scaleY(1)`))] },
    'settings-gear': { hover: [st('gear', C, tf(R0, 'rotate(65deg)', R0), s3(320))] },
    'trash-sweep': { hover: [st('lid', '5px 6.5px', tf(`${Y0} ${R0}`, 'translateY(-1.6px) rotate(-16deg)', `${Y0} ${R0}`), d3(18))], states: { sweep: [st('lid', '5px 6.5px', tf(`${Y0} ${R0}`, 'translateY(-2.4px) rotate(-20deg)', 'translateY(-1px) rotate(-8deg)', `${Y0} ${R0}`), d3(16)), st('bin', '12px 14px', tf(R0, 'rotate(3.5deg)', 'rotate(-2.5deg)', R0), { delay: 35 })] } },
    'copy-check': { hover: [st('copy-front', '10px 14px', tf(T0, 'translate(-1.1px,1.1px)', T0)), st('copy-back', '14px 10px', tf(T0, 'translate(1.1px,-1.1px)', T0))], states: { check: [st('check', C, tf('scale(0.84)', 'scale(1.06)', S1), { drawStroke: true, stiffness: 340 })], copy: [st('copy', C, [{ transform: 'scale(0.9)', opacity: 0.5 }, { transform: S1, opacity: 1 }])] } },
    'plus-spin': { hover: [st('plus', C, tf(R0, R9), s3(380))] },
    'arrow-up-launch': { hover: [st('arrow', C, ty(-2.2))], states: { launch: [st('arrow', C, tf(`${Y0} ${S1}`, 'translateY(2.4px) scale(0.92)', 'translateY(-4.6px) scale(1.06)', `${Y0} ${S1}`), sd(460, 19))] } },
    'chevron-right': { hover: [st('chevron', C, tx(1.9))], states: { open: [st('chevron', C, tf(R0, R9), FF)], close: [st('chevron', C, tf(R9, R0), FF)] } },
    'chevron-down': { hover: [st('chevron', C, ty(1.8))], states: { open: [st('chevron', C, tf(R0, R18), FF)], close: [st('chevron', C, tf(R18, R0), FF)] } },
    'more-horizontal': { hover: [0, 1, 2].map((i) => st(`d${i + 1}`, `${5.5 + i * 6.5}px 12px`, ty(-2.4), { delay: i * 55, damping: 20 })) },
    'radar-pulse': { hover: [st('wave', C, [{ transform: S1, opacity: 1 }, { transform: 'scale(1.13)', opacity: 0.72 }, { transform: S1, opacity: 1 }], sd(340, 19))] },
    'sliders-tune': { hover: [['k1', '9px 6.5px', 3.2, 0], ['k2', '15px 12px', -3.6, 25], ['k3', '10px 17.5px', 2.8, 50]].map(([p, o, d, dl]) => st(p, o, tx(d), dl ? { delay: dl } : void 0)) },
    'sun-moon': { hover: [st('celestial', C, tf(RS, 'rotate(-24deg) scale(1.08)', RS), sd(360, 20)), st('rays', C, tf(RS, 'rotate(35deg) scale(1.08)', RS), s3(340))] },
    'layers-stack': { hover: [st('top', '12px 8px', ty(-1.9)), st('bot', '12px 18px', ty(1.9))] },
    'zap-bolt': { hover: [st('bolt', C, tf(SR, 'scale(1.15) rotate(-7deg)', 'scale(0.97) rotate(3deg)', SR), sd(480, 18))] },
    'alert-triangle': { hover: [st('triangle', '12px 13px', tf(R0, 'rotate(-9deg)', 'rotate(8deg)', 'rotate(-4deg)', R0), sd(460, 16))] },
    'x-close': { hover: [st('cross', C, tf(RS, `${R9} scale(1.06)`, `${R9} ${S1}`))] },
  });
  const ICON_NAMES = Object.freeze(Object.keys(TEMPLATES));
  const resolveIconName = (n) => { const r = String(n || '').trim(); return TEMPLATES[r] ? r : ICON_ALIASES[r] || ''; };
  function renderIcon(name, o = {}) {
    const id = resolveIconName(name);
    if (!id) return '';
    const sz = +o.size > 0 ? +o.size : 15, sw = +o.strokeWidth > 0 ? +o.strokeWidth : 1.8, act = !!o.active;
    const sa = id === 'copy-check' ? ` data-icon-state="${act ? 'check' : 'copy'}"` : act ? ' data-icon-state="active"' : '';
    return `<svg class="ag-anim-icon ag-icon-${id}${act ? ' is-active' : ''}${o.className ? ` ${esc(o.className)}` : ''}" data-anim-icon="${id}"${sa} width="${sz}" height="${sz}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"${ea(o.attrs)}>${TEMPLATES[id](o)}</svg>`;
  }
  const EXT_ZH_UI_SEL = '[data-agy-hans-ui],#agy-theme-switcher,#agy-theme-menu,#antigravity-quota-widget,#antigravity-translation-audit, #ag-usage-monitor-capsule, #ag-usage-monitor-portal, #ag-pulse-status-bar, [data-ag-pulse-bar="true"], [data-testid="agy-context-ring-trigger"], [data-testid="agy-speed-stats-trigger"], [data-testid="agy-context-popup"], [data-testid="agy-subagent-popover"], [data-testid="agy-stats-popup"]';
  const A_IC = 'data-ag-cs-icon-injected', A_OS = 'data-ag-cs-orig-svg', A_OD = 'data-ag-cs-orig-disp';
  const TID_MAP = { 'sidebar-search-button': 'search', 'conversation-filter-button': 'search', 'new-conversation-button': 'sparkles-pen', 'automations-button': 'zap-bolt', 'input-send-button': 'arrow-up-launch' };
  const BTN_Q = 'button,[role="button"],a[data-testid="new-conversation-button"]';

  function createHostIconController(d = {}) {
    const GT = root || (typeof globalThis < 'u' ? globalThis : null);
    const doc = () => d.doc || (typeof document < 'u' ? document : GT?.document || null);
    const win = () => d.win || (typeof window < 'u' ? window : GT?.window || GT || null);
    const ai = () => d.getAnimatedIcons?.() || GT?.__agAnimatedIcons || win()?.__agAnimatedIcons || api;
    const tpg = () => d.getTpGuard?.() || GT?.__agPrismThirdPartyGuard || win()?.__agPrismThirdPartyGuard || null;
    const isF = (v) => typeof v === 'function', isS = (v) => typeof v === 'string', lc = (s) => String(s || '').toLowerCase();
    const ga = (e, k) => e?.getAttribute?.(k), sa = (e, k, v = '') => e?.setAttribute?.(k, String(v)), ha = (e, k) => !!e?.hasAttribute?.(k), ra = (e, k) => e?.removeAttribute?.(k);
    const sas = (e, a) => a.forEach(([k, v]) => sa(e, k, v)), qs = (e, s) => e?.querySelector?.(s) || null, qa = (e, s) => e?.querySelectorAll?.(s) || [], cl = (e, s) => e?.closest?.(s) || null;
    const gp = (e, p) => e?.style?.getPropertyValue?.(p) || e?.style?.[p] || '', tid = (e) => String(ga(e, 'data-testid') || ''), isTh = isF(d.isThoughtIsolatedNode) ? d.isThoughtIsolatedNode : () => false, isMo = isF(d.isMotionStandardOrUltra) ? d.isMotionStandardOrUltra : () => false;
    const ign = d.ignoredDialogSel || '#ag-cs-settings-sec,#ag-prism-periodic-picker-root,[role="dialog"]', oeb = d.effortBarSel || '[data-testid="orchestrator-effort-bar"]', ib = d.inputBoxSel || '[data-testid="agent-input-box"]', cc = d.composerCardSel || '.surface-composer-card';
    const pSig = new WeakMap(), sMap = new WeakMap();
    const findSvg = (b) => { for (const s of qa(b, 'svg')) if (!s.classList?.contains('ag-anim-icon') && !ha(s, 'data-ag-br-kit-svg')) return s; return null; };
    const clsOf = (s) => (s && (ga(s, 'class') || (isS(s.className) ? s.className : s.className?.baseVal))) || '';
    const detectHostIconTarget = (b) => {
      if (!b || b.classList?.contains('ag-prism-thought-raw-toggle') || cl(b, '.ag-prism-thought-overlay') || tpg()?.isForeignPluginNode?.(b) || ha(b, 'data-ag-br-icon-swapped') || qs(b, '[data-ag-icon-fallback], .ag-br-kit-icon')) return '';
      const t = lc(tid(b));
      if (/^(?:model-selector-trigger|app-icon-new-conversation-button|app-logo-menu-trigger|input-cancel-button|stop-button|sidebar-add-project-button|toggle-overview-panel)$/.test(t) || cl(b, `[data-testid="app-logo-menu-trigger"],${ign},.ag-cs-home-panel,${oeb},.ag-cs-crab,${EXT_ZH_UI_SEL}`) || qs(b, '.ag-spark-orbit-svg,.ag-cs-thinking-spark')) return '';
      if (ha(b, 'data-ag-cs-filter-btn')) return 'search';
      if (TID_MAP[t]) return TID_MAP[t];
      if (t === 'toggle-aux-sidebar') return 'panel-right';
      const inSp = !!cl(b, '[data-side-panel-body]');
      if (!inSp && /^(?:sidebar-toggle|toggle-sidebar)(?:-button)?$/.test(t)) return 'panel-left';
      const ar = lc(ga(b, 'aria-label')).trim(), tl = lc(ga(b, 'title')).trim(), tip = lc(ga(b, 'data-tooltip-id')).trim(), os = findSvg(b);
      if (ha(os, 'data-ag-icon-fallback')) return '';
      const sc = lc(clsOf(os)), rl = ar || tl, ok = !/\blucide-/.test(sc) && rl.length <= 32 && !/[:：\r\n]/.test(rl) && !/[:：\r\n]/.test(tip), sm = `${t} ${rl} ${tip}`, lm = `${rl} ${tip}`;
      if (/\blucide-copy\b/.test(sc) || (ok && /\bcopy\b|复制|複製|コピー/.test(sm))) return 'copy-check';
      if (!inSp && (/\blucide-panel-left\b/.test(sc) || (ok && /(?:toggle|open|close|show|hide)\s+(?:the\s+)?(?:side\s*panel|sidebar)|切换侧边栏|切換側邊欄|折叠侧边栏|展开侧边栏|サイドバー/.test(lm)))) return 'panel-left';
      const role = ga(b, 'role'), isSet = t === 'settings-button' || t === 'open-settings-button';
      if (isSet) {
        if (ha(doc()?.documentElement, 'data-agy-account-switcher') || b.hidden || ha(b, 'hidden') || ga(b, 'aria-hidden') === 'true' || gp(b, 'display') === 'none') return '';
        try { if (win()?.getComputedStyle?.(b)?.display === 'none') return ''; } catch {}
      }
      if (isSet || /\blucide-settings\b/.test(sc) || (ok && (/^(?:open\s+)?settings$|^(?:打开)?设置$|^設定$/.test(rl) || (!rl && /^(?:open[-_\s]?)?settings(?:\b|[-_])/.test(tip))) && role !== 'menuitem' && role !== 'tab')) return 'settings-gear';
      if (!cl(b, '.agy-composer-footer') && cl(b, `${ib},${cc}`) && !/\blucide-(?:x|trash|minus|circle-x)\b/.test(sc) && !/\b(?:remove|delete|close|clear|dismiss)\b|移除|删除|刪除|关闭|關閉/.test(sm) && (/^(?:attachment|add-context|composer-plus|input-add)-button$/.test(t) || /\blucide-plus\b/.test(sc) || (ok && /\battach|\badd\b|upload|context|附件|添加/.test(sm)))) return 'plus-spin';
      return '';
    };
    const mkS = (b, s, p, v) => sMap.set(b, { s, p, v });
    const applySingle = (b, nm, os, sz, eq) => {
      const m = ai(), D = doc();
      if (!b || b.isConnected === false || !os?.parentNode || !isF(m?.renderIcon) || ga(b, A_IC) || qs(b, '.ag-anim-icon')) return;
      const hs = m.renderIcon(nm, { size: sz }); if (!hs) return;
      const pd0 = gp(os, 'display'); pd0 && sa(os, A_OD, pd0); sas(os, [['hidden', ''], [A_OS, '1']]); os.hidden = true; os.style?.setProperty?.('display', 'none', 'important');
      let sv = d.cloneCachedSvgElement?.(`icon:${nm}:${sz}`, hs);
      if (!sv && (sv = D?.createElementNS?.('http://www.w3.org/2000/svg', 'svg') || D?.createElement?.('svg'))) { sv.className = `ag-anim-icon ag-icon-${nm}`; sas(sv, [['data-anim-icon', nm], ['width', sz], ['height', sz], ['viewBox', '0 0 24 24'], ['aria-hidden', 'true']]); nm === 'copy-check' && sa(sv, 'data-icon-state', 'copy'); }
      if (!sv) return;
      sa(sv, 'data-ag-owned', '1'); os.parentNode.insertBefore(sv, os); sa(b, A_IC, nm);
      const sg = eq || pSig.get(b); pSig.delete(b); sg && mkS(b, sg, b.parentElement, os);
    };
    const restore = (b) => {
      if (!b) return;
      qa(b, '.ag-anim-icon').forEach((n) => n.remove());
      qa(b, `[${A_OS}]`).forEach((o) => { ra(o, 'hidden'); o.hidden = false; const pv = ga(o, A_OD); pv ? (o.style?.setProperty?.('display', pv), ra(o, A_OD)) : o.style?.removeProperty?.('display'); ra(o, A_OS); });
      ra(b, A_IC); pSig.delete(b);
    };
    const restoreAll = () => { const D = doc(); D && qa(D, `[${A_IC}]`).forEach(restore); };
    const isBtn = (e) => !!(e && (e.nodeType === 1 || (e.nodeType === void 0 && isS(e.tagName))) && (String(e.tagName || '').toUpperCase() === 'BUTTON' || ga(e, 'role') === 'button' || (String(e.tagName || '').toUpperCase() === 'A' && tid(e) === 'new-conversation-button')));
    function sync(roots = null) {
      const m = ai(), D = doc(), W = win();
      if (!isF(m?.renderIcon) || !isMo()) return restoreAll();
      if (!D) return;
      let btns;
      if (Array.isArray(roots)) {
        d.perfStats && (d.perfStats.iconIncrementalRuns += 1);
        const rs = roots.length > 1 ? new Set(roots) : null, st0 = new Set();
        for (const r of roots) {
          if (!r || r.isConnected === false || isTh(r)) continue;
          if (rs) { let sk = 0; for (let c = r.parentElement; c; c = c.parentElement) if (rs.has(c)) { sk = 1; break; } if (sk) continue; }
          isBtn(r) && st0.add(r);
          for (const el of qa(r, BTN_Q)) !isTh(el) && st0.add(el);
        }
        if (!st0.size) return;
        btns = st0;
      } else { d.perfStats && (d.perfStats.iconFullRuns += 1); btns = qa(D, BTN_Q); }
      const pend = [];
      for (const b of btns) {
        if (isTh(b)) continue;
        const ex = ga(b, A_IC), os = findSvg(b);
        if (!ex && !os) continue;
        const bs = `${tid(b)}|${ga(b, 'aria-label') || ''}|${ga(b, 'title') || ''}|${ga(b, 'data-tooltip-id') || ''}|${ga(b, 'role') || ''}|${+ha(b, 'data-ag-cs-filter-btn')}|${os ? clsOf(os) : '-'}`, eq = '=' + bs;
        const hit = sMap.get(b), p = b.parentElement, oo = !os || ha(os, A_OS), ha0 = !!(ex && qs(b, '.ag-anim-icon'));
        if (hit && hit.s === (ex ? eq : bs) && hit.p === p && hit.v === os && (!ex || (oo && ha0))) continue;
        const nm = detectHostIconTarget(b);
        if (ex) { if (ex !== nm || !oo) restore(b); else if (ha0) { mkS(b, eq, p, os); continue; } else ra(b, A_IC); }
        if (!nm) { mkS(b, bs, p, os); continue; }
        if (!os?.parentNode) continue;
        const rw = parseInt(ga(os, 'width') || '15', 10);
        pend.push({ btn: b, iconName: nm, origSvg: os, size: Number.isFinite(rw) && rw >= 12 && rw <= 20 ? rw : 15, eqSig: eq });
      }
      const run = (it) => applySingle(it.btn, it.iconName, it.origSvg, it.size, it.eqSig);
      if (pend.length <= 20 || !isF(W?.requestAnimationFrame)) pend.forEach(run);
      else { const s = pend.length - 16; for (let i = s; i < pend.length; i++) run(pend[i]); const df = pend.slice(0, s); df.forEach((it) => pSig.set(it.btn, it.eqSig)); d.enqueueDeferredIcons?.(df); }
    }
    return { applySingle, restoreAll, sync, findOriginalHostSvg: findSvg, detectHostIconTarget };
  }
  const api = Object.freeze({ GOOGLE_COLORS, ICON_NAMES, ICON_ALIASES, ICON_SPECS, EXT_ZH_UI_SEL, resolveIconName, renderGoogleSparkOrbitSvg, renderGoogleSparkOrbitDataUri, renderIcon, createHostIconController });
  return api;
});
