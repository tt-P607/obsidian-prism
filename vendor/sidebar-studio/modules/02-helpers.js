// Sidebar Studio Channel 3: pure DOM, SVG, i18n & effort formatting helpers
(function (root) {
  'use strict';
  const W = root || (typeof window !== 'undefined' ? window : globalThis);
  const parts = (W.__agPrismSidebarParts = W.__agPrismSidebarParts || Object.create(null));
  parts.createHelpers = function createHelpers(assets) {
    const { SVG_NS, MONO_ICONS, HERO_GREETINGS } = assets;
  let brandUidSeq = 1;

  function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function clearNode(node) {
    while (node && node.firstChild) node.removeChild(node.firstChild);
  }

  function makeMonoSvg(name, size) {
    const paths = MONO_ICONS[name] || MONO_ICONS.info;
    const svg = document.createElementNS(SVG_NS, 'svg');
    const px = size || 14;
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', String(px));
    svg.setAttribute('height', String(px));
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.45');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < paths.length; i++) {
  const p = document.createElementNS(SVG_NS, 'path');
  p.setAttribute('d', paths[i]);
  svg.appendChild(p);
    }
    return svg;
  }

  function makeBrandSvg(rawSvg, size) {
    const prefix = `agsvg-${brandUidSeq++}-`;
    const rewritten = rawSvg
      .replace(/\bid="([^"]+)"/g, (_, id) => `id="${prefix}${id}"`)
      .replace(/url\(#([^)]+)\)/g, (_, id) => `url(#${prefix}${id})`);
    try {
  const parser = new DOMParser();
  const doc = parser.parseFromString(rewritten, 'image/svg+xml');
  const parsed = doc && doc.documentElement;
  if (parsed && parsed.nodeName.toLowerCase() === 'svg') {
  const imported = document.importNode(parsed, true);
  imported.setAttribute('width', String(size || 22));
  imported.setAttribute('height', String(size || 22));
  imported.setAttribute('aria-hidden', 'true');
  return imported;
  }
    } catch {}
    return makeMonoSvg('chat', size || 22);
  }

  function runGuarded(fn) {
    const guard = W.__agPrism && typeof W.__agPrism.runGuardedMut === 'function' ? W.__agPrism.runGuardedMut : null;
    if (guard) return guard(fn);
    return fn();
  }

  function normalizeLang(raw) {
    const s = String(raw || 'zh-CN').trim().toLowerCase();
    if (s === 'zh-tw' || s === 'zh-hk' || s === 'zh-mo' || s === 'zh-hant' || s.startsWith('zh-hant')) return 'zh-TW';
    if (s === 'yue' || s.startsWith('yue-') || s === 'zh-yue' || s.includes('cantonese')) return 'zh-CN';
    if (s.startsWith('ja')) return 'ja';
    if (s.startsWith('ko')) return 'ko';
    if (s.startsWith('es')) return 'es';
    if (s.startsWith('fr')) return 'fr';
    if (s.startsWith('de')) return 'de';
    if (s.startsWith('tr') || s === 'turkish' || s === 'türkçe') return 'tr';
    if (s.startsWith('vi') || s === 'vietnamese' || s === 'tiếng việt' || s === 'tieng viet') return 'vi';
    if (s === 'pt' || s.startsWith('pt-') || s === 'portuguese' || s === 'português' || s === 'portugues') return 'pt-BR';
    if (/^ru(?:$|[-_])|^russian|^русск/.test(s)) return 'ru';
    if (s.startsWith('en')) return 'en';
    return 'zh-CN';
  }

  function formatHero(lang, userName, seed) {
    const pool = HERO_GREETINGS[normalizeLang(lang)] || HERO_GREETINGS['zh-CN'];
    const cleanUser = typeof userName === 'string' ? userName.trim().slice(0, 40) : '';
    const n = Math.abs(Math.trunc(Number(seed) || 0));
    const eyes = cleanUser ? pool.eyeUser : pool.eyeAnon;
    const eyeTpl = eyes[n % eyes.length] || eyes[0];
    const eyebrow = cleanUser ? eyeTpl.replace(/\{user\}/g, cleanUser) : eyeTpl;
    const headline = pool.heads[Math.floor(n / eyes.length) % pool.heads.length] || pool.heads[0];
    return { eyebrow, headline };
  }

  function normalizeEffortTier(raw) {
    const s = String(raw || '').trim().toLowerCase();
    if (s === 'low') return 'Low';
    if (s === 'medium' || s === 'med') return 'Medium';
    if (s === 'high') return 'High';
    if (s === 'xhigh' || s === 'extra' || s === 'extra high') return 'XHigh';
    return null;
  }

    return {
      el,
      clearNode,
      makeMonoSvg,
      makeBrandSvg,
      runGuarded,
      normalizeLang,
      formatHero,
      normalizeEffortTier,
    };
  };
})(typeof window !== 'undefined' ? window : globalThis);
