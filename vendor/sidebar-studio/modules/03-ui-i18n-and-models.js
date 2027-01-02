// Sidebar Studio Channel 3 module: 03-ui-i18n-and-models.js
(function (root) {
  'use strict';
  const W = root || (typeof window !== 'undefined' ? window : globalThis);
  const parts = (W.__agPrismSidebarParts = W.__agPrismSidebarParts || Object.create(null));
  parts.registerUiI18nModels = function registerUiI18nModels(ctx) {
    const { W, S, F, markOwnedRoot, STYLE_ID, ROOT_ATTR, host, hostCapabilities, SB_I18N_MIN_EN, SB_I18N_ZH_FB, MODEL_DESC_BY_ID, EFFORT_RANK, CLIENT_CSS, el, runGuarded, normalizeLang, normalizeEffortTier } = ctx;
    function ensureStyleSheet() {
      const parent = document.head || document.documentElement;
      if (!parent) return;
      let style = document.getElementById(STYLE_ID);
      if (!style) { style = document.createElement('style'); style.id = STYLE_ID; style.setAttribute(ROOT_ATTR, '1'); parent.appendChild(style); }
      const cssWithPh = CLIENT_CSS + `:root{--ag-sb-ph-pure:${JSON.stringify(T('phAskShort'))};--ag-sb-ph-spark:${JSON.stringify(T('phSpark'))}}`;
      if (style.textContent !== cssWithPh) style.textContent = cssWithPh;
    }

    function showToast(msg) {
      if (S.destroyed) return;
      runGuarded(() => {
        const old = document.querySelector('.ag-prism-sb-toast');
        if (old) old.remove();
        const t = markOwnedRoot(el('div', 'ag-prism-sb-toast', msg));
        document.body && document.body.appendChild(t);
        if (S.toastTimer) clearTimeout(S.toastTimer);
        S.toastTimer = setTimeout(() => { runGuarded(() => { t.remove(); }); S.toastTimer = null; }, 2400);
      });
    }

    function closePopover() {
      if (S.activePopoverAnchor) { try { S.activePopoverAnchor.style?.removeProperty?.('anchor-name'); } catch {} S.activePopoverAnchor = null; }
      if (S.activePopover) { const prev = S.activePopover; S.activePopover = null; runGuarded(() => { try { prev.hidePopover?.(); } catch {} prev.remove(); }); }
    }

    function closeModal() {
      if (S.activeModal) { const prev = S.activeModal; S.activeModal = null; runGuarded(() => { prev.remove(); }); }
    }

    function openModal(buildFn) {
      closePopover(); closeModal();
      runGuarded(() => {
        const backdrop = markOwnedRoot(el('div', 'ag-prism-modal-backdrop'));
        backdrop.setAttribute('role', 'dialog'); backdrop.setAttribute('aria-modal', 'true');
        const box = el('div', 'ag-prism-modal');
        box.addEventListener('click', (e) => e.stopPropagation());
        backdrop.addEventListener('click', () => closeModal());
        buildFn(box, closeModal);
        backdrop.appendChild(box);
        document.body && document.body.appendChild(backdrop);
        S.activeModal = backdrop;
      });
    }

    function triggerCanvasModeFade(direction) {
      const mainHost = F.resolveMainCanvasHost();
      if (!mainHost || S.currentCfg.motionLevel === 'off') return;
      runGuarded(() => {
        mainHost.removeAttribute('data-ag-prism-canvas-fade');
        mainHost.setAttribute('data-ag-prism-canvas-fade', direction);
        if (S.canvasFadeTimer) clearTimeout(S.canvasFadeTimer);
        S.canvasFadeTimer = setTimeout(() => { runGuarded(() => { mainHost.removeAttribute('data-ag-prism-canvas-fade'); }); S.canvasFadeTimer = null; }, 280);
      });
    }

    function mountPopover(pop, anchorEl, preferAbove) {
  closePopover();
  runGuarded(() => {
  markOwnedRoot(pop);
  const cssApi = W.CSS || (typeof CSS !== 'undefined' ? CSS : null);
  if (anchorEl && anchorEl.style?.setProperty && cssApi?.supports?.('anchor-name', '--a')) {
  anchorEl.style.setProperty('anchor-name', '--ag-sb-pop-anchor');
  S.activePopoverAnchor = anchorEl;
  pop.setAttribute('data-ag-anchor', '1');
  if (preferAbove) pop.setAttribute('data-prefer-above', '1');
  pop.setAttribute('popover', 'manual');
  document.body.appendChild(pop);
  S.activePopover = pop;
  try { pop.showPopover?.(); } catch {}
  return;
  }
  document.body.appendChild(pop);
  S.activePopover = pop;
  const vw = W.innerWidth || 1280, vh = W.innerHeight || 800, r = pop.getBoundingClientRect(), pw = r.width || 240, ph = r.height || 180;
  let left = 16, top = 60;
  if (anchorEl && typeof anchorEl.getBoundingClientRect === 'function') {
  const a = anchorEl.getBoundingClientRect();
  left = Math.max(8, Math.min(vw - pw - 8, a.left));
  top = preferAbove && a.top - ph - 8 >= 8 ? a.top - ph - 8 : a.bottom + ph + 8 <= vh ? a.bottom + 6 : Math.max(8, a.top - ph - 8);
  }
        pop.style.left = `${Math.round(left)}px`;
        pop.style.top = `${Math.round(top)}px`;
  });
    }

    function getUserDisplayName() {
  try {
  const greetEl = document.querySelector('[data-testid="home-greeting"]:not(.ag-prism-hero-h1)');
  const txt = greetEl && typeof greetEl.textContent === 'string' ? greetEl.textContent.trim() : '';
  const mZh = txt.match(/[，,]\s*([^\s？?!！。]{1,32})[？?!！。]?$/);
  if (mZh && mZh[1]) return mZh[1];
  } catch {}
  return '';
    }

    function getCurrentLang() {
  const cfgLang = S.currentCfg && (S.currentCfg.language || S.currentCfg.lang);
  if (cfgLang && cfgLang !== 'auto') return normalizeLang(cfgLang);
  const htmlLang = document.documentElement && document.documentElement.getAttribute('data-ag-cs-lang');
  if (htmlLang) return normalizeLang(htmlLang);
  return normalizeLang((typeof navigator !== 'undefined' && navigator.language) || 'zh-CN');
    }

    function getExtKeyIdx(ext) {
  if (!ext || typeof ext.k !== 'string') return null;
  if (!ext._m) {
  const m = {};
  const ks = ext.k.split(',');
  for (let i = 0; i < ks.length; i++) m[ks[i]] = i;
  ext._m = m;
  }
  return ext._m;
    }

    function T(key, ...args) {
  const lang = getCurrentLang();
  const ext = W.__agPrismSidebarI18n;
  const idxMap = getExtKeyIdx(ext);
  const idx = idxMap ? idxMap[key] : undefined;
  let v;
  if (ext && typeof ext === 'object') {
  if (ext.l === lang && Array.isArray(ext.v) && idx !== undefined && ext.v[idx] !== undefined) {
  v = ext.v[idx];
  } else if (ext[lang] && typeof ext[lang] === 'object' && ext[lang][key] !== undefined) {
  v = ext[lang][key];
  }
  }
  if (v === undefined && lang === 'zh-CN' && SB_I18N_ZH_FB[key] !== undefined) {
  v = SB_I18N_ZH_FB[key];
  }
  if (v === undefined && ext && typeof ext === 'object') {
  if (Array.isArray(ext.e) && idx !== undefined && ext.e[idx] !== undefined) v = ext.e[idx];
  else if (ext.en && typeof ext.en === 'object' && ext.en[key] !== undefined) v = ext.en[key];
  }
  if (v === undefined && SB_I18N_MIN_EN[key] !== undefined) {
  v = SB_I18N_MIN_EN[key];
  }
  if (v === undefined) return '';
  if (typeof v !== 'string') return v;
  for (let i = 0; i < args.length; i++) v = v.split('{' + i + '}').join(String(args[i]));
  return v;
    }

    function getStarterChips(kind) {
  const raw = T(kind === 'spark' ? 'chipsSpark' : 'chipsPure');
  if (Array.isArray(raw)) {
  return raw.map((pair) => (Array.isArray(pair) ? { label: String(pair[0] || ''), prompt: String(pair[1] || '') } : pair));
  }
  return [];
    }



    function refreshLiveGeminiModels() {
  if (!host.store || typeof host.store.getState !== 'function') return;
  try {
  const st = host.store.getState();
  const arrays = [];
  const direct = st?.userStatus?.cascadeModelConfigData?.clientModelConfigs;
  if (Array.isArray(direct) && direct.length) {
  arrays.push(direct);
  } else if (st && typeof st === 'object') {
  for (const v1 of Object.values(st)) {
  if (!v1 || typeof v1 !== 'object') continue;
  for (const v2 of Object.values(v1)) {
  if (Array.isArray(v2) && v2.length && v2[0] && (v2[0].label || v2[0].displayName)) {
  arrays.push(v2);
  } else if (v2 && typeof v2 === 'object' && Array.isArray(v2.clientModelConfigs) && v2.clientModelConfigs.length) {
  arrays.push(v2.clientModelConfigs);
  }
  }
  }
  }
  const grouped = new Map();
  const order = [];
  for (let a = 0; a < arrays.length; a++) {
  const arr = arrays[a];
  for (let i = 0; i < arr.length; i++) {
  const m = arr[i];
  const rawLabel = typeof m?.label === 'string' ? m.label.trim() : '';
  if (!rawLabel) continue;
  if (!/^gemini\b/i.test(rawLabel)) continue;
  if (/orchestrator|claude|gpt/i.test(rawLabel)) continue;
  const parsed = rawLabel.match(/^(.*?)\s*\((Low|Medium|High|XHigh|Extra(?:\s+High)?)\)\s*$/i);
  const baseId = parsed ? parsed[1].trim() : rawLabel;
  const effort = parsed ? normalizeEffortTier(parsed[2]) : null;
  const rawChoice = m?.modelOrAlias?.choice;
  const modelEnum =
  rawChoice && rawChoice.case === 'model' && Number.isInteger(Number(rawChoice.value))
  ? Number(rawChoice.value)
  : Number.isInteger(Number(m?.model)) && Number(m.model) > 0
  ? Number(m.model)
  : null;
  const key = baseId.toLowerCase();
  if (!grouped.has(key)) {
  const preset = MODEL_DESC_BY_ID.get(key) || null;
  const rawDesc = typeof m.tagDescription === 'string' && m.tagDescription.trim() ? m.tagDescription.trim() : '';
  grouped.set(key, {
  id: baseId,
  descKey: preset ? preset.descKey : '',
  rawDesc,
  efforts: new Set(),
  modelEnums: {},
  defaultEffort: preset ? preset.defaultEffort : 'High',
  available: false,
  });
            order.push(key);
            }
            const entry = grouped.get(key);
            const rawD = typeof m.tagDescription === 'string' ? m.tagDescription : '';
            const remFrac = m.quotaInfo && m.quotaInfo.remainingFraction;
            if (!m.disabled && !/not included|paid .*plan/i.test(rawD) && !(remFrac != null && Number(remFrac) <= 0)) {
              entry.available = true;
            }
            if (effort) {
              entry.efforts.add(effort);
              if (modelEnum !== null) entry.modelEnums[effort] = modelEnum;
            } else if (modelEnum !== null && entry.modelEnums.default === undefined) {
              entry.modelEnums.default = modelEnum;
            }
          }
        }
        if (order.length > 0) {
          const nextList = order.map((k) => {
            const g = grouped.get(k);
            const preset = MODEL_DESC_BY_ID.get(k);
            const arr = g.efforts.size
              ? [...g.efforts].sort((x, y) => (EFFORT_RANK[x] ?? 9) - (EFFORT_RANK[y] ?? 9))
              : preset
                ? preset.efforts.slice()
                : ['Low', 'Medium', 'High'];
            return {
              id: g.id,
              desc: g.desc,
              descEn: g.descEn,
              efforts: arr,
              modelEnums: g.modelEnums,
              defaultEffort: arr.includes(g.defaultEffort) ? g.defaultEffort : arr[arr.length - 1] || 'High',
              available: g.available,
            };
          });
          S.liveGeminiModels = nextList;
          const curM = S.liveGeminiModels.find((x) => x.id === S.selectedModel);
          if (!curM || curM.available === false) {
            const ok = S.liveGeminiModels.find((x) => x.available !== false) || S.liveGeminiModels[0];
            S.selectedModel = ok.id;
            S.selectedEffort = ok.defaultEffort;
          }
        }
      } catch {}
    }

    function resolveModelEnum(modelId, effort) {
      const findEnum = () => {
        const targetId = String(modelId || S.selectedModel || '').trim().toLowerCase();
        const targetEffort = normalizeEffortTier(effort) || S.selectedEffort || 'High';
        const hit =
          S.liveGeminiModels.find((m) => m && String(m.id || '').toLowerCase() === targetId) ||
          S.liveGeminiModels[0] ||
          null;
        if (!hit || !hit.modelEnums || typeof hit.modelEnums !== 'object') return null;
        if (typeof hit.modelEnums[targetEffort] === 'number') return hit.modelEnums[targetEffort];
        if (typeof hit.modelEnums[hit.defaultEffort] === 'number') return hit.modelEnums[hit.defaultEffort];
        if (typeof hit.modelEnums.default === 'number') return hit.modelEnums.default;
        const vals = Object.values(hit.modelEnums).filter((v) => typeof v === 'number');
        return vals.length ? vals[0] : null;
      };
      let num = findEnum();
      if (num === null) {
        refreshLiveGeminiModels();
        num = findEnum();
      }
      return num;
    }

    function discoverHostContexts() {
      if (S.destroyed || S.currentCfg.sidebarStudio !== 'on') return false;
      const rootEl = document.getElementById('root') || (document.body && document.body.firstElementChild) || null;
      if (!rootEl) return false;
      let startFiber = null;
      const keys = Object.keys(rootEl);
      for (let i = 0; i < keys.length; i++) {
        const k = keys[i];
        if (k.startsWith('__reactContainer$') || k.startsWith('__reactFiber$')) { startFiber = rootEl[k]; break; }
      }
      if (!startFiber) return false;
      const queue = [startFiber];
      let head = 0, visited = 0;
      const MAX_VISIT = 7000;
      while (head < queue.length && visited < MAX_VISIT) {
        const cur = queue[head++];
        if (!cur || typeof cur !== 'object') continue;
        visited++;
        if (cur.tag === 10 && cur.memoizedProps && cur.memoizedProps.value) {
          const v = cur.memoizedProps.value;
          if (!host.store && v && v.store && typeof v.store.getState === 'function' && typeof v.store.subscribe === 'function') host.store = v.store;
          if (!host.psp && v && typeof v.getState === 'function' && typeof v.onDidChange === 'function') {
            try { const st = v.getState(); if (st && st.projectSettingsProvider && typeof st.projectSettingsProvider === 'object') host.psp = st.projectSettingsProvider; } catch {}
          }
          if (!host.services && v && v.core && v.core.projectManagementService) host.services = v;
          if (!host.lsWrapper && v && typeof v === 'object' && typeof v.sendUserCascadeMessage === 'function' && typeof v.startCascade === 'function' && typeof v.deleteCascadeTrajectory === 'function' && v !== host.services?.core?.projectManagementService?.lsClient) host.lsWrapper = v;
          if (!host.router && v && typeof v.navigate === 'function' && v.state && v.state.location) host.router = v;
          if (!host.windowConfig && v && typeof v === 'object' && ('sandboxAvailable' in v || 'appDataDirPathSegments' in v)) host.windowConfig = v;
          if (!host.agentMgr && v && typeof v === 'object') {
            if (typeof v.peek === 'function') host.agentMgr = v;
            else if (v.agentManager && typeof v.agentManager.peek === 'function') host.agentMgr = v.agentManager;
          }
        }
        if (host.store && host.psp && host.services && host.lsWrapper && host.router && host.windowConfig && host.agentMgr) break;
        if (cur.child) queue.push(cur.child);
        if (cur.sibling) queue.push(cur.sibling);
      }
      F.installChatSendGuard();
      if (!hostCapabilities.loaded && !hostCapabilities.loading && F.getHostLsClient()) void F.refreshHostCapabilities(false);
      if (host.store) {
        refreshLiveGeminiModels();
        F.readLiveCatalogSnapshot();
        if (!host.unsubStore) {
          try { host.unsubStore = host.store.subscribe(() => F.scheduleCatalogSync()); } catch { host.unsubStore = null; }
        }
      }
      if (host.router && !host.unsubRouter && typeof host.router.subscribe === 'function') {
        try {
          host.unsubRouter = host.router.subscribe('onResolved', () => {
            if (S.destroyed || !S.snapshot) return;
            const pathname = host.router?.state?.location?.pathname || '';
            if (pathname && pathname !== S.lastNavigatedRoute) {
              S.lastNavigatedRoute = pathname;


              const recorded = S.snapshot.modeLastView?.code ?? S.snapshot.currentView;
              if (S.snapshot.activeMode === 'code' && (pathname === '/' || pathname.startsWith('/c/')) && recorded !== pathname) {
                const cidMatch = pathname.match(/^\/c\/([^/?#]+)/);
                if (cidMatch) {
                  let cid = '';
                  try { cid = decodeURIComponent(cidMatch[1]); } catch { cid = cidMatch[1]; }
                  const liveCat = F.readLiveCatalogSnapshot();
                  if (cid && liveCat.items.some((it) => it && it.cascadeId === cid)) {
                    void F.syncCatalogNow();
                  }
                }
                const syncRoute = () => F.callDaemonRpc('navigate', { mode: 'code', view: pathname, navRev: S.snapshot.navRev, source: 'host-route' });
                void syncRoute().then(async result => {
                  if (result?.error?.code !== 'STALE_NAVIGATION' || S.destroyed) return;
                  if (!result.snapshot) await F.callDaemonRpc('get-state', {});
                  if (!S.destroyed && S.snapshot?.activeMode === 'code' && host.router?.state?.location?.pathname === pathname &&
                      (S.snapshot.modeLastView?.code ?? S.snapshot.currentView) !== pathname) await syncRoute();
                }).catch(() => { if (S.lastNavigatedRoute === pathname) S.lastNavigatedRoute = ''; });
              }
            }
            F.renderChatHome();
            F.syncChatComposerChrome(true);
          });
        } catch { host.unsubRouter = null; }
      }
      return Boolean(host.store);
    }

    function isLiveAgentIdle(cid) {
      if (!cid || !host.agentMgr || typeof host.agentMgr.peek !== 'function') return false;
      try {
        const ag = host.agentMgr.peek(String(cid));
        const st = ag && typeof ag.getState === 'function' ? ag.getState() : ag;
        if (!st || typeof st !== 'object' || st.hasRunningSubagents || st.hasActiveChildren) return false;
        return st.status === 1 || st.status === 'IDLE' || st.status === 'CASCADE_RUN_STATUS_IDLE' || st.fullyIdle === true;
      } catch { return false; }
    }

    F.ensureStyleSheet = ensureStyleSheet;
    F.showToast = showToast;
    F.closePopover = closePopover;
    F.closeModal = closeModal;
    F.openModal = openModal;
    F.triggerCanvasModeFade = triggerCanvasModeFade;
    F.mountPopover = mountPopover;
    F.getUserDisplayName = getUserDisplayName;
    F.getCurrentLang = getCurrentLang;
    F.T = T;
    F.getStarterChips = getStarterChips;
    F.refreshLiveGeminiModels = refreshLiveGeminiModels;
    F.resolveModelEnum = resolveModelEnum;
    F.discoverHostContexts = discoverHostContexts;
    F.isLiveAgentIdle = isLiveAgentIdle;
  };
})(typeof window !== 'undefined' ? window : globalThis);
