'use strict';

function buildPageHealthProbeExpression(specs = []) {
  const channelProbeSnippets = specs.map((spec) => (typeof spec?.probeExpr === 'string' ? spec.probeExpr.trim() : '')).filter(Boolean).join(',\n    ');
  return `(() => {
  const root = typeof document !== 'undefined' && document.documentElement;
  if (!root || document.readyState === 'loading') return { ready: false };
  const api = window.__agPrism;
  const isHostDom = Boolean(
    api ||
      (document.body && document.body.classList && (document.body.classList.contains('theme-standalone') || document.body.classList.contains('monaco-workbench'))) ||
      document.querySelector('.agy-shell, .agy-home, [data-testid="aux-pane-split"], [data-testid="conversation-view"], [data-testid="agent-input-box"], [data-testid="model-selector-trigger"], .monaco-workbench')
  );
  const st = api && typeof api.getState === 'function' ? api.getState() : null;
  const telMode = st?.cfg?.telemetryModule || 'auto';
  const omniMode = st?.cfg?.omniModule || 'on';
  const sidebarMode = st?.cfg?.sidebarStudio === 'on' ? 'on' : 'off';
  const hiMode = st?.cfg?.hostLocalization || 'auto';
  const needTelCheck = Boolean(api && telMode !== 'off');
  const hasPulseBar = needTelCheck && Boolean(
    (typeof document.getElementById === 'function' && (document.getElementById('ag-prism-pulse-bar') || document.getElementById('ag-pulse-status-bar'))) ||
      document.querySelector('[data-ag-prism-pulse-bar="true"], [data-ag-pulse-bar="true"]')
  );
  const isHome = needTelCheck && !hasPulseBar && Boolean(document.querySelector('.agy-home, [data-testid="home-greeting"]'));
  const hasModelBtn = needTelCheck && !hasPulseBar && !isHome && Boolean(document.querySelector('[data-testid="model-selector-trigger"]'));
  return {
    ready: true, isHostDom,
    href: (typeof location !== 'undefined' && location && typeof location.href === 'string') ? location.href : '',
    title: typeof document.title === 'string' ? document.title.slice(0, 200) : '',
    scopeAttr: root.getAttribute('data-ag-prism-scope') || '', prismAttr: root.getAttribute('data-ag-prism') || '',
    hasPrism: Boolean(api), hasRepoBridge: Boolean(window.__agPrismRepoBridge),
    hasThoughtBridge: Boolean(window.__agPrismThoughtBridge && typeof window.__agPrismThoughtBridge.cacheStats === 'function'),
    hasUsageBridge: Boolean(window.__agPrismUsageBridge && typeof window.__agPrismUsageBridge.listSummaries === 'function'),
    nativeHostI18nActive: (() => {
      const nat = String(root.getAttribute('data-ag-native-i18n') || '').trim();
      if (nat && !(hiMode === 'on' && /^en(?:$|[-_])/i.test(nat))) return true;
      if (!(typeof root.hasAttribute === 'function' ? root.hasAttribute('data-ag-prism-lang-owned') : root.getAttribute('data-ag-prism-lang-owned') != null)) {
        const l = String(root.getAttribute('lang') || root.lang || '').trim();
        if (l && !/^en(?:$|[-_])/i.test(l)) return true;
      }
      try {
        const u = window.chrome && window.chrome.i18n && typeof window.chrome.i18n.getUILanguage === 'function' ? String(window.chrome.i18n.getUILanguage() || '').trim() : '';
        if (u && !/^en(?:$|[-_])/i.test(u)) return true;
      } catch {}
      return Boolean(document.querySelector('[data-testid="auto-locale-butter-bar"]'));
    })(),
    ${channelProbeSnippets}, codeHash: (api && api.codeHash) || '',
    hasLegacyCss: Boolean(document.getElementById('ag-claude-style-css')),
    needsDashboardSync: Boolean(api && telMode !== 'off' && !isHome && hasModelBtn && !hasPulseBar),
  };
})()`;
}

module.exports = { buildPageHealthProbeExpression };
