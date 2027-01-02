// Sidebar Studio Channel 3 module: 06-slots-and-chat-chrome.js
(function (root) {
  'use strict';
  const W = root || (typeof window !== 'undefined' ? window : globalThis);
  const parts = (W.__agPrismSidebarParts = W.__agPrismSidebarParts || Object.create(null));
  parts.registerSlotsAndChrome = function registerSlotsAndChrome(ctx) {
    const { W, S, F, markOwnedRoot, ROOT_ATTR, host, sessionModelOverrides, setBoundedMapEntry, OFFICIAL_GEMINI_COLOR_SVG, CHAT_PULSE_MINIMAL_STYLE_ID, CHAT_PULSE_MINIMAL_SHADOW_CSS, DEFAULT_GEMINI_MODELS, CHAT_EFFORT_TIERS, el, makeMonoSvg, makeBrandSvg, runGuarded } = ctx;
    function callDaemonRpc(action, payload, extra) {
      if (S.currentCfg.sidebarStudio !== 'on') {
        return Promise.resolve({ ok: false, disabled: true });
      }
      const bridge = W.__agPrismSidebarBridge;
      if (!bridge || typeof bridge.call !== 'function' || !bridge.isOnline()) {
        return Promise.resolve({ ok: false, offline: true });
      }
      const next = S.rpcQueue.then(async () => {
        if (S.destroyed) return { ok: false, disposed: true };
        const req = {
          version: 2,
          action,
          requestId: `sb-live-${Date.now()}-${S.reqSeq++}`,
          storeId: S.snapshot ? S.snapshot.storeId : undefined,
          baseRev: S.snapshot ? S.snapshot.rev : undefined,
          payload: payload && typeof payload === 'object' ? { ...payload } : {},
          ...(extra || {}),
        };
        if (S.snapshot) {
          if (Object.prototype.hasOwnProperty.call(req.payload, 'navRev')) req.payload.navRev = S.snapshot.navRev;
          if (Object.prototype.hasOwnProperty.call(req.payload, 'draftRev')) req.payload.draftRev = S.snapshot.draftRev;
        }
        const res = await bridge.call(req, action === 'pick-project-directory' ? 120000 : 15000);
        if (res && res.snapshot) {
          S.snapshot = res.snapshot;
        }
        const silentHostRouteErr =
          action === 'navigate' &&
          payload?.source === 'host-route' &&
          (res?.error?.code === 'NOT_FOUND' || res?.error?.code === 'STALE_NAVIGATION');
        if (res && !res.ok && res.error && res.error.message && action !== 'sync-catalog' && action !== 'get-state' && !silentHostRouteErr) {
          F.showToast(res.error.message);
        }
        if (action !== 'sync-catalog' && S.snapshot && doesDaemonNeedSync(F.getLiveCapabilities())) {
          scheduleCatalogSync();
        }
        F.renderAll();
        return res;
      });
      S.rpcQueue = next.catch(() => {});
      return next;
    }

    function doesDaemonNeedSync(caps) {
      if (!S.snapshot) return true;
      if (S.snapshot.catalogHealth !== 'ready') return true;
      const dCaps = S.snapshot.capabilities || {};
      if (caps.projectPermissions && !dCaps.projectPermissions) return true;
      if (caps.perCascadeIsolation && !dCaps.perCascadeIsolation) return true;
      return false;
    }

    function syncCatalogNow() {
      F.refreshLiveGeminiModels();
      const cat = F.readLiveCatalogSnapshot();
      const caps = F.getLiveCapabilities();
      const sig = JSON.stringify([
        cat.health,
        cat.items.map((x) => `${x.cascadeId}:${x.status}:${x.waitingKind || ''}:${x.unread ? 1 : 0}:${x.updatedAt}:${x.title}`),
        cat.codeWorkspacePaths,
        (cat.hostProjects || []).map((p) => `${p.id}:${p.path}`),
        caps,
      ]);
      if (sig === S.lastSyncCatalogSig && !doesDaemonNeedSync(caps)) {
        return Promise.resolve({ ok: true, skipped: true });
      }
      return callDaemonRpc('sync-catalog', {
        catalog: { health: cat.health, items: cat.items },
        codeWorkspacePaths: cat.codeWorkspacePaths,
        hostProjects: cat.hostProjects || [],
        capabilities: caps,
      }).then((res) => {
        if (res && res.ok) {
          S.lastSyncCatalogSig = sig;
        }
        return res;
      });
    }

    function scheduleCatalogSync() {
      if (S.destroyed || (typeof document !== 'undefined' && document.hidden)) return;
      if (S.syncTimer) return;
      const delay = !S.lastSyncCatalogSig || host.circuitTripped ? 60 : 280;
      S.syncTimer = setTimeout(() => {
        S.syncTimer = null;
        if (S.destroyed || (typeof document !== 'undefined' && document.hidden)) return;
        void syncCatalogNow();
      }, delay);
    }

function navigateHostRoute(viewPath) {
if (!viewPath || typeof viewPath !== 'string') return;
S.lastNavigatedRoute = viewPath;
const cidMatch = viewPath.match(/^\/c\/([^/?#]+)/);
const cascadeId = cidMatch ? decodeURIComponent(cidMatch[1]) : '';
if (cascadeId) {
try {
const rows = document.querySelectorAll('[data-testid="conversation-row-sidebar"]');
for (let i = 0; i < rows.length; i++) {
const row = rows[i];
if (row.getAttribute('data-cascade-id') === cascadeId) {
const link = row.querySelector('a[href]');
if (link && typeof link.click === 'function') { link.click(); return; }
}
}
} catch {}
if (host.router && typeof host.router.navigate === 'function') {
try { void host.router.navigate({ to: '/c/$cascadeId', params: { cascadeId } }); } catch { try { void host.router.navigate({ to: `/c/${encodeURIComponent(cascadeId)}` }); } catch {} }
}
} else if (viewPath === '/') {
if (host.router && typeof host.router.navigate === 'function') { try { void host.router.navigate({ to: '/' }); } catch {} }
}
try { W.__agPrism?.sync?.(); } catch {}
}
let cachedSidebarSlots = null;
function invalidateSidebarSlotsCache() { cachedSidebarSlots = null; }
function resolveNativeSidebarSlots() {
const nativeList = document.querySelector('[data-testid="conversation-list-sidebar"]');
if (!nativeList || !nativeList.parentElement) { cachedSidebarSlots = null; return null; }
const nav = document.querySelector('div[role="navigation"][aria-label="Sidebar"]') || (typeof nativeList.closest === 'function' ? nativeList.closest('[role="navigation"]') : null) || nativeList.parentElement;
if (!nav) { cachedSidebarSlots = null; return null; }
if (cachedSidebarSlots && cachedSidebarSlots.nav === nav && cachedSidebarSlots.nativeList === nativeList && nav.isConnected !== false && nativeList.isConnected !== false && cachedSidebarSlots.childCount === (nav.childElementCount ?? nav.children.length) && cachedSidebarSlots.firstChild === nav.firstElementChild && cachedSidebarSlots.lastChild === nav.lastElementChild && cachedSidebarSlots.codeBodySlots.every((n) => n && n.isConnected !== false)) {
return { nav: cachedSidebarSlots.nav, nativeList: cachedSidebarSlots.nativeList, headerSlot: cachedSidebarSlots.headerSlot, codeBodySlots: cachedSidebarSlots.codeBodySlots };
      }

      const navRect = nav.getBoundingClientRect();
      if (!navRect || navRect.height < 120) {
        cachedSidebarSlots = null;
        return null;
      }

      const rawChildren = Array.from(nav.children).filter(
        (c) => c && c.getAttribute && c.getAttribute(ROOT_ATTR) !== '1'
      );

      let headerSlot = null;
      let codeBodySlots = [];

      if (rawChildren.length >= 4 && rawChildren[0] && !rawChildren[0].contains(nativeList)) {
        headerSlot = rawChildren[0];
        let endIdx = rawChildren.length;


        const last = rawChildren[endIdx - 1];
        if (last && !last.contains(nativeList)) {
          const lr = last.getBoundingClientRect();
          if (lr && lr.height > 0 && lr.height <= 80) {
            endIdx -= 1;
            const prev = rawChildren[endIdx - 1];
            if (prev && !prev.contains(nativeList)) {
              const pr = prev.getBoundingClientRect();
              if (pr && pr.height <= 4) endIdx -= 1;
            }
          }
        }
        codeBodySlots = rawChildren.slice(1, endIdx);
      } else {


        codeBodySlots = [nativeList];
      }

      if (codeBodySlots.length === 0) codeBodySlots = [nativeList];
      cachedSidebarSlots = {
        nav,
        nativeList,
        headerSlot,
        codeBodySlots,
        childCount: nav.childElementCount ?? nav.children.length,
        firstChild: nav.firstElementChild,
        lastChild: nav.lastElementChild,
      };
      return { nav, nativeList, headerSlot, codeBodySlots };
    }

    function canEngageStudioSidebar() {
      if (S.destroyed || S.currentCfg.sidebarStudio !== 'on') return false;
      const bridge = W.__agPrismSidebarBridge;
      if (!bridge || !bridge.isOnline() || !S.snapshot) return false;
      const slots = resolveNativeSidebarSlots();
      if (!slots) return false;

      if (S.snapshot.activeMode === 'code') {
        const nativeRows = slots.nativeList.querySelectorAll('[data-testid="conversation-row-sidebar"], button[data-cascade-id], a[href^="/c/"]');
        if (nativeRows.length > 0 && S.catalogItems.length === 0) {
          host.circuitTripped = true;
          return false;
        }
      }
      host.circuitTripped = false;
      host.navEl = slots.nav;
      host.nativeListEl = slots.nativeList;
      return slots;
    }

    function restoreNativeSidebarVisibility() {
      for (let i = 0; i < host.parkedNativeNodes.length; i++) {
        const n = host.parkedNativeNodes[i];
        if (n && n.classList) n.classList.remove('ag-prism-sb-native-hidden');
      }
      host.parkedNativeNodes = [];
      try {
        document.querySelectorAll('.ag-prism-chat-row-hidden').forEach((row) => {
          row.classList.remove('ag-prism-chat-row-hidden');
        });
      } catch {}
    }

    function disengageStudioSidebar() {
      invalidateSidebarSlotsCache();
      S.lastChatListRenderSig = '';
      runGuarded(() => {
        if (typeof F.clearCodeModeChatRowFilter === 'function') F.clearCodeModeChatRowFilter();
        restoreNativeSidebarVisibility();
        if (host.modeDockEl) {
          host.modeDockEl.remove();
          host.modeDockEl = null;
          host.modeDockRefs = null;
        }
        if (host.chatPaneEl) {
          host.chatPaneEl.remove();
          host.chatPaneEl = null;
          host.chatPaneRefs = null;
        }
        if (host.chatHomeEl) {
          host.chatHomeEl.setAttribute('data-visible', '0');
        }
        if (host.composerChipEl) {
          host.composerChipEl.remove();
          host.composerChipEl = null;
        }
        if (host.topbarActsEl) {
          host.topbarActsEl.remove();
          host.topbarActsEl = null;
        }
        syncChatPulseMinimalStyle(false);
        if (document.documentElement) {
          document.documentElement.removeAttribute('data-ag-prism-mode');
          document.documentElement.removeAttribute('data-ag-prism-chat-kind');
          document.documentElement.removeAttribute('data-ag-prism-chat-telemetry');
        }
        host.engaged = false;
      });
    }

    function resolveRunningSessionModelId(cid) {
      const ov = cid ? sessionModelOverrides.get(cid) : null;
      if (ov && ov.modelId) return ov.modelId;
      const trig = document.querySelector('#antigravity\\.agentSidePanelInputBox [data-testid="model-selector-trigger"]');
      const txt = (trig && (trig.getAttribute('aria-label') || trig.textContent) || '').toLowerCase();
      const models = S.liveGeminiModels && S.liveGeminiModels.length ? S.liveGeminiModels : DEFAULT_GEMINI_MODELS;
      for (let i = 0; i < models.length; i++) {
        if (txt.includes(models[i].id.toLowerCase())) return models[i].id;
      }
      return S.selectedModel;
    }

    function openModelMenu(anchorEl, opts) {
      const isRunning = Boolean(opts && opts.runningSession);
      const tid = isRunning ? 'prism-chat-running-model-menu' : 'prism-chat-home-model-menu';
      if (S.activePopover && S.activePopover.getAttribute('data-testid') === tid) {
        F.closePopover();
        return;
      }
      F.refreshLiveGeminiModels();
      const runningCid = isRunning && typeof opts.cascadeId === 'string' ? opts.cascadeId : '';
      const models = S.liveGeminiModels && S.liveGeminiModels.length ? S.liveGeminiModels : DEFAULT_GEMINI_MODELS;
      const currentModelId = isRunning ? resolveRunningSessionModelId(runningCid) : S.selectedModel;
      const pop = el('div', 'ag-prism-sidebar-popover ag-prism-model-popover');
      pop.setAttribute('data-testid', tid);
      pop.appendChild(el('div', 'ag-prism-menu-note', F.T('modelsTitle')));

      for (let i = 0; i < models.length; i++) {
        const m = models[i];
        const isSel = currentModelId === m.id;
        const descTxt = String((m.descKey ? F.T(m.descKey) : '') || m.rawDesc || F.T('modelDescFallback'));
        const isAvail = m.available !== false && !m.disabled && !/not included|paid .*plan/i.test(String(m.rawDesc || descTxt));
        const opt = el('button', 'ag-prism-model-opt');
        opt.type = 'button';
        opt.setAttribute('data-selected', isSel ? '1' : '0');
        opt.setAttribute('data-model-id', m.id);
        if (!isAvail) {
          opt.disabled = true;
          opt.setAttribute('aria-disabled', 'true');
          opt.style.opacity = '0.45';
          opt.style.cursor = 'not-allowed';
        }

        const lead = el('span', 'ag-prism-model-lead');
        const ic = el('span', 'ag-prism-model-icon');
        ic.appendChild(makeBrandSvg(OFFICIAL_GEMINI_COLOR_SVG, 15));
        lead.appendChild(ic);

        const txt = el('span', 'ag-prism-model-text');
        txt.appendChild(el('span', 'ag-prism-model-name', m.id));
        txt.appendChild(el('span', 'ag-prism-model-desc', descTxt));
        lead.appendChild(txt);
        opt.appendChild(lead);

        if (isSel || !isAvail) {
          const ck = el('span', 'ag-prism-model-check');
          ck.appendChild(makeMonoSvg(!isAvail ? 'lock' : 'check', !isAvail ? 12 : 13));
          opt.appendChild(ck);
        }

        opt.addEventListener('click', (e) => {
          e.stopPropagation();
          if (!isAvail) return;
          if (isRunning) {
            const eff = m.defaultEffort || (m.id.includes('3.8') ? 'Medium' : 'High');
            const modelEnum = F.resolveModelEnum(m.id, eff);
            S.selectedModel = m.id;
            S.selectedEffort = eff;
            if (runningCid && typeof modelEnum === 'number') {
              setBoundedMapEntry(sessionModelOverrides, runningCid, { modelId: m.id, effort: eff, modelEnum });
              if (host.store && typeof host.store.dispatch === 'function') {
                try {
                  host.store.dispatch({
                    type: 'modelSelection/modelPicked',
                    payload: { conversationId: runningCid, model: modelEnum },
                  });
                } catch {}
              }
            }
            F.closePopover();
            F.showToast(F.T('switchedTo', m.id));
          } else {
            S.selectedModel = m.id;
            const allowed = Array.isArray(m.efforts) && m.efforts.length ? m.efforts : ['Low', 'Medium', 'High'];
            if (!allowed.includes(S.selectedEffort)) {
              S.selectedEffort = m.defaultEffort || allowed[allowed.length - 1] || 'High';
            }
            F.closePopover();
            F.renderChatHome();
          }
        });
        pop.appendChild(opt);
      }

      if (!isRunning) {
        pop.appendChild(el('div', 'ag-prism-menu-sep'));
        pop.appendChild(el('div', 'ag-prism-menu-note', F.T('effortTitle')));

        const curObj = models.find((x) => x.id === S.selectedModel) || models[0];
        const allowedEfforts = Array.isArray(curObj.efforts) && curObj.efforts.length ? curObj.efforts : ['Low', 'Medium', 'High'];
        const row = el('div', 'ag-prism-effort-pills');
        row.style.gridTemplateColumns = `repeat(${allowedEfforts.length}, minmax(0, 1fr))`;

        for (let i = 0; i < CHAT_EFFORT_TIERS.length; i++) {
          const tier = CHAT_EFFORT_TIERS[i];
          if (!allowedEfforts.includes(tier.id)) continue;
          const b = el('button', 'ag-prism-effort-pill', F.T(tier.fullKey));
          b.type = 'button';
          b.setAttribute('data-active', S.selectedEffort === tier.id ? '1' : '0');
          b.addEventListener('click', (e) => {
            e.stopPropagation();
            S.selectedEffort = tier.id;
            F.closePopover();
            F.renderChatHome();
          });
          row.appendChild(b);
        }
        pop.appendChild(row);
      }
      F.mountPopover(pop, anchorEl, true);
    }

    function openSparkProjectMenu(anchorEl) {
      const pop = el('div', 'ag-prism-sidebar-popover');
      const projects = (S.snapshot && S.snapshot.sparkProjects) || [];
      for (let i = 0; i < projects.length; i++) {
        const p = projects[i];
        const btn = el('button', 'ag-prism-menu-btn');
        btn.type = 'button';
        btn.appendChild(el('span', '', p.name));
        if (S.snapshot.chatDraft?.sparkProjectId === p.id) btn.appendChild(el('span', 'ag-prism-sb-row-tag', F.T('tagCurrent')));
        else if (p.sharedWithCode) btn.appendChild(el('span', 'ag-prism-sb-row-tag', F.T('tagShared')));
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          F.closePopover();
          void callDaemonRpc('set-chat-draft', {
            draft: { kind: 'spark', folderId: null, sparkProjectId: p.id },
            navRev: S.snapshot.navRev,
            draftRev: S.snapshot.draftRev,
          });
        });
        pop.appendChild(btn);
      }
      if (projects.length) pop.appendChild(el('div', 'ag-prism-menu-sep'));
      const pickBtn = el('button', 'ag-prism-menu-btn', F.T('pickLocalDir'));
      pickBtn.type = 'button';
      pickBtn.addEventListener('click', async (e) => {
        e.stopPropagation();
        F.closePopover();
        const picked = await callDaemonRpc('pick-project-directory', {});
        if (picked && picked.ok && picked.result && picked.result.selectionToken) {
          await callDaemonRpc('select-spark-project', {
            selectionToken: picked.result.selectionToken,
            navRev: S.snapshot.navRev,
            draftRev: S.snapshot.draftRev,
          });
        }
      });
      pop.appendChild(pickBtn);
      const boxBtn = el('button', 'ag-prism-menu-btn', F.T('newWorkFolder'));
      boxBtn.type = 'button';
      boxBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        F.closePopover();
        S.inlineBoxOpen = true;
        F.renderChatSidebarList();
      });
      pop.appendChild(boxBtn);
      F.mountPopover(pop, anchorEl, true);
    }

    function resolveActiveChatKind() {
      if (!S.snapshot || S.snapshot.activeMode !== 'chat') return 'pure';
      const view = S.snapshot.currentView || '/';
      const m = view.match(/^\/c\/([^/?#]+)/);
      if (m) {
        const cid = decodeURIComponent(m[1]);
        const assign = S.snapshot.assignments && S.snapshot.assignments[cid];
        if (assign && assign.placement && assign.placement.kind === 'spark') return 'spark';
        return 'pure';
      }
      return S.snapshot.chatDraft && S.snapshot.chatDraft.kind === 'spark' ? 'spark' : 'pure';
    }

    function formatPolicySummary(kindKey) {
      const policy = F.getEffectiveChatPolicy();
      const isSpark = kindKey === 'spark';
      const mp = isSpark ? policy.spark : policy.pure;
      const parts = [];
      if (!isSpark && mp.zeroTools) {
        parts.push(F.T('sumZeroTools'));
      } else {
        if (isSpark && mp.fileAccess) parts.push(F.T('sumFiles'));
        if (isSpark && mp.schedule) parts.push(F.T('sumSchedule'));
        if (mp.webSearch) parts.push(F.T('sumWeb'));
        if (mp.imageAndFiles) parts.push(F.T('sumImg'));
        const pCnt = (mp.allowedPlugins || []).length;
        const mCnt = (mp.allowedMcps || []).length;
        if (pCnt > 0) parts.push(F.T('sumPlugins', pCnt));
        if (mCnt > 0) parts.push(F.T('sumMcps', mCnt));
        if (parts.length === 0) parts.push(F.T('sumNoExt'));
      }
      if (mp.keepUserRules) parts.push(F.T('sumRules'));
      return F.T('sumTpl', isSpark ? F.T('sumSparkLbl') : F.T('sumPureLbl'), parts.join(' / '));
    }

    function countPolicyWhitelistTotal() {
      const policy = F.getEffectiveChatPolicy();
      const set = new Set([
        ...(policy.pure.allowedPlugins || []).map((x) => `p:${x}`),
        ...(policy.pure.allowedMcps || []).map((x) => `m:${x}`),
        ...(policy.spark.allowedPlugins || []).map((x) => `p:${x}`),
        ...(policy.spark.allowedMcps || []).map((x) => `m:${x}`),
      ]);
      return set.size;
    }

    function isGlobalTelemetryOff() {
      return (
        document.documentElement?.getAttribute?.('data-ag-cs-telemetry') === 'off' ||
        window.__agPrism?.getState?.()?.cfg?.telemetryModule === 'off'
      );
    }

    let cpMo=null,cpEl=null,cpZ=null,cpBusy=false;
    const cpXA=['theme-skin','theme-pack','theme-id','ext-theme'];
    const cpExt=(sr)=>Boolean(sr?.querySelectorAll&&Array.from(sr.querySelectorAll('style')).some((s)=>{if(!s||s.id===CHAT_PULSE_MINIMAL_STYLE_ID||s.getAttribute?.('data-pv-static')==='1')return false;const id=String(s.id||'').trim();return(s.hasAttribute?.('data-ag-borealis')||s.hasAttribute?.('data-ext-theme')||cpXA.some((a)=>s.hasAttribute?.('data-ag-'+a))||(id&&!/^ag-(?:prism-)?pulse(?:-bar)?-(?:base|static|internal)/i.test(id)))&&Boolean(String(s.textContent||'').trim());}));
    const cpCZ=(el)=>{if(!el)return;try{el.removeAttribute('data-ag-chat-pulse-open');}catch{}if(el.getAttribute?.('data-pv-open')!=='1')try{el.style?.removeProperty?.('z-index');}catch{}if(cpZ===el)cpZ=null;};
    const cpSZ=(p)=>{if(!p)return;const o=p.getAttribute?.('data-pv-open')==='1'||Array.from(p.shadowRoot?.querySelectorAll?.('.card,#context-card,#speed-card')||[]).some((c)=>c&&!c.hidden&&!c.hasAttribute?.('hidden'));if(o){if(p.getAttribute?.('data-ag-chat-pulse-open')!=='1')try{p.setAttribute('data-ag-chat-pulse-open','1');}catch{}try{p.style?.setProperty?.('z-index','9999','important');}catch{}cpZ=p;}else cpCZ(p);};
    const cpOff=()=>{if(cpMo){try{cpMo.disconnect();}catch{}cpMo=null;}cpEl=null;if(cpZ)cpCZ(cpZ);};
    const cpOn=(p)=>{if(!p?.shadowRoot)return cpOff();if(cpMo&&cpEl===p)return cpSZ(p);cpOff();cpEl=p;cpSZ(p);const MO=W.MutationObserver||(typeof MutationObserver==='function'?MutationObserver:null);if(typeof MO!=='function')return;cpMo=new MO((ms)=>{if(S.destroyed||cpBusy)return;if(p.isConnected===false)return cpOff();const sc=(ms||[]).some((m)=>m?.type==='childList'&&[...(m.addedNodes||[]),...(m.removedNodes||[])].some((n)=>String(n?.tagName||'').toUpperCase()==='STYLE'&&n.id!==CHAT_PULSE_MINIMAL_STYLE_ID));cpSZ(p);if(sc&&p.getAttribute?.('data-ag-chat-minimal')==='1')syncChatPulseMinimalStyle(true);});try{cpMo.observe(p.shadowRoot,{attributes:true,attributeFilter:['hidden'],childList:true,subtree:true});}catch{}};
    function syncChatPulseMinimalStyle(active){const tOff=isGlobalTelemetryOff(),pr=document.getElementById('ag-prism-pulse-bar'),ex=!pr?document.getElementById('ag-pulse-status-bar'):null,cPV=(e)=>{try{for(const k of['bg','fg','bd'])e.style.removeProperty('--ag-chat-pulse-'+k);}catch{}},cE=(e)=>{e.removeAttribute('data-ag-chat-minimal');cpCZ(e);cPV(e);e.shadowRoot?.getElementById(CHAT_PULSE_MINIMAL_STYLE_ID)?.remove();};if(tOff&&ex){if(cpEl===ex)cpOff();cE(ex);}const p=pr||(tOff?null:ex);if(!active||!p){cpOff();if(!active&&p)cE(p);return;}p.setAttribute('data-ag-chat-minimal','1');const h=document.documentElement,b=document.body,tid=String(h?.getAttribute?.('data-ag-theme-id')||'').trim(),bp=h?.getAttribute?.('data-ag-borealis-polarity'),ct=h?.getAttribute?.('data-ag-cs-theme'),htb=W.__agPrismHostThemeBridge,htbDk=htb?.isAvailable?.(document,W)?htb.getResolvedDark?.(document,W):null,lt=bp?bp==='light':(ct==='light'||ct==='dark'?ct==='light':(typeof htbDk==='boolean'?!htbDk:Boolean(b?.classList?.contains?.('theme-light')||b?.classList?.contains?.('light-theme')||b?.classList?.contains?.('light')||h?.getAttribute?.('data-theme')==='light'||h?.classList?.contains?.('light')))),yX=Boolean(tid&&tid!=='classic')&&cpExt(p.shadowRoot);if(yX)cPV(p);else try{const s=p.style;s.setProperty('--ag-chat-pulse-bg',lt?'#ffffff':'#1d1e22');s.setProperty('--ag-chat-pulse-fg',lt?'#1f1f1f':'#e3e3e3');s.setProperty('--ag-chat-pulse-bd',lt?'rgba(15,23,42,.12)':'rgba(255,255,255,.11)');}catch{}if(!p.shadowRoot)return cpOff();const css=yX?CHAT_PULSE_MINIMAL_SHADOW_CSS.replace(/(?:background(?:-(?:color|image))?|border(?:-top)?|box-shadow|(?:-webkit-)?backdrop-filter|filter):[^;}]+;?/g,''):CHAT_PULSE_MINIMAL_SHADOW_CSS;cpBusy=true;try{let st=p.shadowRoot.getElementById(CHAT_PULSE_MINIMAL_STYLE_ID);if(!st){st=document.createElement('style');st.id=CHAT_PULSE_MINIMAL_STYLE_ID;st.textContent=css;p.shadowRoot.appendChild(st);}else if(st.textContent!==css)st.textContent=css;}finally{cpBusy=false;}cpOn(p);try{const gb=Array.from(p.shadowRoot.querySelector('[data-ag-pulse-qtabs]')?.querySelectorAll('button')||[]).find((x)=>/gemini/i.test(x.textContent||''));if(gb&&gb.getAttribute('aria-pressed')!=='true'&&!gb.classList.contains('active'))gb.click();}catch{}}

    function findSidebarChatItemById(cid) {
      if (!cid || !S.snapshot || !S.snapshot.chatSidebar) return null;
      const sb = S.snapshot.chatSidebar;
      const pools = [
        ...(sb.knowledge?.rootItems || []),
        ...((sb.knowledge?.folders || []).flatMap((f) => f.items || [])),
        ...((sb.spark?.projects || []).flatMap((p) => p.items || [])),
        ...(sb.archived?.items || []),
      ];
      return pools.find((x) => x && x.cascadeId === cid) || null;
    }

    function syncChatTopbarActs(onRunningChat, activeCid) {
      if (!onRunningChat || !activeCid) {
        if (host.topbarActsEl) {
          host.topbarActsEl.remove();
          host.topbarActsEl = null;
        }
        return;
      }
      const anchor =
        document.querySelector('[data-testid="toggle-overview-panel"]')?.parentElement ||
        document.querySelector('[data-testid="titlebar-more-actions"]')?.parentElement ||
        null;
      if (!anchor) return;
      let bar = host.topbarActsEl;
      if (!bar || !bar.isConnected || bar.parentElement !== anchor) {
        if (bar) bar.remove();
        bar = markOwnedRoot(el('div', 'ag-prism-chat-topbar-acts'));
        bar.setAttribute('data-testid', 'prism-chat-topbar-acts');

        const pinBtn = el('button', 'ag-prism-chat-topbar-btn');
        pinBtn.type = 'button';
        pinBtn.appendChild(makeMonoSvg('pin', 14));
        const renameBtn = el('button', 'ag-prism-chat-topbar-btn');
        renameBtn.type = 'button';
        renameBtn.title = F.T('renameChat');
        renameBtn.appendChild(makeMonoSvg('edit', 13.5));
        const expBtn = el('button', 'ag-prism-chat-topbar-btn');
        expBtn.type = 'button';
        expBtn.title = F.T('exportMd');
        expBtn.appendChild(makeMonoSvg('download', 13.5));
        const newBtn = el('button', 'ag-prism-chat-topbar-btn');
        newBtn.type = 'button';
        newBtn.title = F.T('newChat');
        newBtn.appendChild(makeMonoSvg('plus', 14.5));

        bar._refs = { pinBtn, renameBtn, expBtn, newBtn };
        pinBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          const curItem = findSidebarChatItemById(bar._cid);
          if (!curItem) return;
          void callDaemonRpc('pin-chat-session', { cascadeId: curItem.cascadeId, pinned: !curItem.pinned });
        });
        renameBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          const curItem = findSidebarChatItemById(bar._cid);
          if (!curItem) return;
          F.openRenameModal(F.T('renameChat'), curItem.title || '', F.T('renameChatPh'), (newTitle) => {
            void callDaemonRpc('rename-chat-session', { cascadeId: curItem.cascadeId, title: newTitle });
          });
        });
        expBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          const curItem = findSidebarChatItemById(bar._cid) || { cascadeId: bar._cid, title: bar._cid };
          void F.exportChatMarkdown(curItem);
        });
        newBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          S.greetingSeed = Math.floor(Math.random() * 100);
          void callDaemonRpc('navigate', { mode: 'chat', view: '/', navRev: S.snapshot.navRev });
          navigateHostRoute('/');
        });

        bar.appendChild(pinBtn);
        bar.appendChild(renameBtn);
        bar.appendChild(expBtn);
        bar.appendChild(newBtn);
        anchor.appendChild(bar);
        host.topbarActsEl = bar;
      }
      bar._cid = activeCid;
      const item = findSidebarChatItemById(activeCid);
      bar._refs.pinBtn.setAttribute('data-active', item && item.pinned ? '1' : '0');
      bar._refs.pinBtn.title = item && item.pinned ? F.T('unpinChat') : F.T('pinChat');
      bar._refs.renameBtn.title = F.T('renameChat');
      bar._refs.expBtn.title = F.T('exportMd');
      bar._refs.newBtn.title = F.T('newChat');
    }

    function syncChatComposerChrome(scheduleRetry) {
      if (S.destroyed) return;
      runGuarded(() => {
        const policy = F.getEffectiveChatPolicy();
        const isChat = Boolean(host.engaged && S.snapshot && S.snapshot.activeMode === 'chat');
        const chatKind = resolveActiveChatKind();
        if (document.documentElement) {
          if (isChat) {
            document.documentElement.setAttribute('data-ag-prism-chat-kind', chatKind);
            document.documentElement.setAttribute(
              'data-ag-prism-chat-telemetry',
              policy.showTelemetryAboveComposer ? 'on' : 'off'
            );
          } else {
            document.documentElement.removeAttribute('data-ag-prism-chat-kind');
            document.documentElement.removeAttribute('data-ag-prism-chat-telemetry');
          }
        }

        if (host.chatPaneRefs && host.chatPaneRefs.policyCnt) {
          const totalWl = countPolicyWhitelistTotal();
          host.chatPaneRefs.policyCnt.textContent = totalWl > 0 ? `${totalWl}` : '';
        }

        const curView = (S.snapshot && S.snapshot.currentView) || '/';
        const mCid = curView.match(/^\/c\/([^/?#]+)/);
        const activeCid = mCid ? decodeURIComponent(mCid[1]) : '';
        const onRunningChat = isChat && Boolean(activeCid);
        syncChatPulseMinimalStyle(onRunningChat);
        syncChatTopbarActs(onRunningChat, activeCid);

        if (!onRunningChat) {
          if (host.composerChipEl) {
            host.composerChipEl.remove();
            host.composerChipEl = null;
          }
          return;
        }

        const box = document.getElementById('antigravity.agentSidePanelInputBox');
        const telOff = isGlobalTelemetryOff();
        const pulseReady = Boolean(document.getElementById('ag-prism-pulse-bar') || (!telOff && document.getElementById('ag-pulse-status-bar')));
        const topbarReady = Boolean(host.topbarActsEl && host.topbarActsEl.isConnected);
        if ((!box || !pulseReady || !topbarReady) && scheduleRetry && !S.composerChipTimer) {
          S.composerChipTimer = setTimeout(() => {
            S.composerChipTimer = null;
            syncChatComposerChrome(false);
          }, 320);
        }
        if (!box) {
          return;
        }

        let chip = host.composerChipEl;
        if (!chip || !chip.isConnected || chip.parentElement !== box) {
          if (chip) chip.remove();
          chip = markOwnedRoot(el('button', 'ag-prism-chat-policy-chip'));
          chip.type = 'button';
          chip.setAttribute('data-testid', 'prism-chat-policy-chip');
          const dot = el('span', 'ag-prism-chat-policy-dot');
          const lbl = el('span', '', '');
          chip.appendChild(dot);
          chip.appendChild(lbl);
          chip._lbl = lbl;
          chip.addEventListener('click', (e) => {
            e.stopPropagation();
            F.openChatPolicyModal(resolveActiveChatKind());
          });
          box.appendChild(chip);
          host.composerChipEl = chip;
        }

        chip.setAttribute('data-kind', chatKind);
        const mp = chatKind === 'spark' ? policy.spark : policy.pure;
        const wlCount = (mp.allowedPlugins || []).length + (mp.allowedMcps || []).length;
        const labelText =
          chatKind === 'spark'
            ? wlCount > 0 ? `Spark · +${wlCount}` : 'Spark'
            : mp.zeroTools
              ? F.T('pureTextBadge')
              : wlCount > 0 ? `Pure · +${wlCount}` : 'Pure';
        if (chip._lbl.textContent !== labelText) chip._lbl.textContent = labelText;
        chip.title = formatPolicySummary(chatKind);
      });
    }

    F.callDaemonRpc = callDaemonRpc;
    F.doesDaemonNeedSync = doesDaemonNeedSync;
    F.syncCatalogNow = syncCatalogNow;
    F.scheduleCatalogSync = scheduleCatalogSync;
    F.navigateHostRoute = navigateHostRoute;
    F.invalidateSidebarSlotsCache = invalidateSidebarSlotsCache;
    F.canEngageStudioSidebar = canEngageStudioSidebar;
    F.restoreNativeSidebarVisibility = restoreNativeSidebarVisibility;
    F.disengageStudioSidebar = disengageStudioSidebar;
    F.openModelMenu = openModelMenu;
    F.openSparkProjectMenu = openSparkProjectMenu;
    F.resolveActiveChatKind = resolveActiveChatKind;
    F.syncChatComposerChrome = syncChatComposerChrome;
  };
})(typeof window !== 'undefined' ? window : globalThis);
