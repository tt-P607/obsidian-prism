// Obsidian Prism - Project Partitions Host Bridge (React/Redux catalog, conversations & navigation)
(function (G) {
  'use strict';
  if (!G) return;

  const U = G.__agPrismProjectPartitionsUi || (typeof require === 'function' ? require('./partitions-ui.js') : {});
  const CHANGE_THROTTLE_MS = 160, SIDEBAR_SEL = '[data-testid="conversation-list-sidebar"]';
  const { safe, cssEsc, isFn, qs, ga, isOwned, getDomBus, sa1, ra, clrTm } = U;
  const qsa = (n, s) => (isFn(n?.querySelectorAll) ? safe(() => n.querySelectorAll(s)) || [] : 0);
  const sb = (d) => qs(d, SIDEBAR_SEL);
  const isBool = (v) => typeof v === 'boolean', isObj = (v) => !!(v && typeof v === 'object'), isStr = (v) => typeof v === 'string', isArr = Array.isArray, isFin = Number.isFinite;
  const trimStr = (v) => (isStr(v) ? v.trim() : ''), str = (v) => String(v || '');
  const selDrop = (id) => `${SIDEBAR_SEL} [data-sidebar-section-drop-id="${cssEsc(id)}"]`;
  const hasId = (col, id) => !!(col && id && (isFn(col.has) ? col.has(id) : isArr(col) ? col.includes(id) : isFn(col.getState) ? (col.getState()?.has?.(id) || col.getState()?.includes?.(id)) : isObj(col) && col[id]));
  const isRunStatus = (v) => /^(?:2|4|BUSY)$|RUNNING$/.test(str(v));
  const readSummaries = (st) => st?.trajectorySummaries?.summaries || st?.conversation?.summaries || null;
  const scanW = (rt, rm) => {
    const m = rm && new Map(), l = ['[data-status="question"],[aria-label*="question" i],[aria-label*="回复"]', '[data-testid="attention-dot"],[data-testid="attention-count"],[data-tone="amber"],[data-agent-state="waiting"],[data-status="approval"]', '[data-tone="error"]'];
    let b = 0, k = 0;
    for (; k < 3; k++) {
      for (const n of qsa(rt, l[k]) || [qs(rt, l[k])]) {
        const w = n && !n.closest?.('.ag-cs-conv-state-badge') && (rm ? n.closest?.('[data-testid="conversation-row-sidebar"]') : rt);
        const i = w && (!rm || (w !== n && ga(w, 'data-cascade-id')));
        if (i && (!rm || rm.get(i) === w) && !isDomNodeHidden(n, w)) {
          if (m) m.set(i, (m.get(i) || 0) | 1 << k); else { b |= 1 << k; break; }
        }
      }
    }
    return m || b;
  };
  const findFiber = (node, p = '__reactFiber$') => {
    const h = G.__agHostBridge;
    if (h?.getFiber) return h.getFiber(node, p);
    const k = node && Object.keys(node).find((x) => x.startsWith(p) || (p === '__reactContainer$' && x.startsWith('__reactFiber$')));
    return k ? node[k] : null;
  };

  function normalizeUriKey(raw) {
    let s = trimStr(raw);
    if (!s) return '';
    if (/^file:\/\//i.test(s)) {
      s = s.slice(7);
      try { s = decodeURIComponent(s); } catch {}
      if (/^\/[a-zA-Z]:/.test(s)) s = s.slice(1);
    }
    if (s.startsWith('\\\\?\\')) s = s.slice(4);
    const wsl = s.match(/^\/mnt\/([a-zA-Z])(?:\/(.*))?$/);
    if (wsl) {
      const rest = str(wsl[2]).replace(/\/+/g, '/').replace(/^\/+|\/+$/g, '');
      return `${wsl[1].toLowerCase()}:/${rest.toLowerCase()}`;
    }
    s = s.replace(/\\/g, '/').replace(/\/+/g, '/').replace(/\/+$/g, '');
    return /^[a-zA-Z]:$/.test(s) ? `${s.toLowerCase()}/` : /^[a-zA-Z]:\//.test(s) ? s.toLowerCase() : (s || '/');
  }

  function parseTsMs(raw) {
    if (raw == null || raw === '') return 0;
    if (typeof raw === 'bigint' || typeof raw === 'number') {
      const n = Number(raw);
      return isFin(n) && n > 0 ? Math.floor(n < 1e11 ? n * 1000 : n) : 0;
    }
    if (isStr(raw)) {
      const s = trimStr(raw);
      if (!s) return 0;
      if (/^\d+(?:\.\d+)?$/.test(s)) return parseTsMs(Number(s));
      const p = Date.parse(s);
      return isFin(p) && p > 0 ? p : 0;
    }
    if (isObj(raw)) {
      const sec = Number(raw.seconds ?? raw.sec), nanos = Number(raw.nanos || 0);
      if (isFin(sec) && sec > 0) return Math.floor(sec * 1000 + (isFin(nanos) ? nanos / 1e6 : 0));
    }
    return 0;
  }

  function isVisibleConversation(s) {
    if (!isObj(s)) return false;
    const ann = s.annotations, meta = s.trajectoryMetadata || {}, tt = s.trajectoryType;
    return !(s.killed || s.archived || ann?.archived || ann?.hidden || s.forkParentConversationId || meta.parentConversationId || meta.isBattleModeFork || meta.sourceMetadata?.hideFromConversationList) && tt !== 'SIDE_QUESTION' && tt !== 'COMMIT_MESSAGE_GENERATION' && tt !== 2 && tt !== 3;
  }

  function collectProjectUris(proj) {
    const uris = [], push = (u) => { const s = trimStr(u); if (s) uris.push(s); };
    push(proj?.path || proj?.rootPath || proj?.uri?.fsPath || '');
    for (const r of isArr(proj?.projectResources?.resources) ? proj.projectResources.resources : []) {
      const v = r?.type?.value;
      push(isStr(v) ? v : v?.folderUri || v?.uri || v?.path || '');
    }
    return uris;
  }

  function resolveProjectRemoteMeta(proj, pms, doc, urisOpt = null, hm = null) {
    const id = trimStr(proj?.id), bt = +proj?.backendType, res = isArr(proj?.projectResources?.resources) ? proj.projectResources.resources : [], uris = urisOpt || collectProjectUris(proj);
    let pv = '', ssh = 0;
    const rt0 = trimStr(proj?.remoteResource?.type), chk = (rt) => { if (rt && !pv) { const l = rt.toLowerCase(); pv = l.includes('github') ? 'github' : l.includes('drive') ? 'drive' : ''; } };
    chk(rt0); for (const r of res) if (r?.type?.case === 'remoteResource' || isObj(r?.type?.value)) chk(r?.type?.value?.type);
    for (const u of uris) if (/^vscode-remote:\/\/ssh-remote\+/i.test(u)) ssh = 1;
    const hdr = id && doc ? (hm ? hm.get(id) : qs(doc, `${selDrop(id)} [data-testid="project-header"]`)) : null;
    const ni = trimStr(ga(hdr, 'data-project-icon')), locationId = trimStr(proj?.locationId) || trimStr(ga(hdr, 'data-location-id'));
    const cld = bt === 2 || bt === 3 || hasId(pms?.cloudProjectIds, id) || hasId(pms?.enterpriseProjectIds, id) || ni === 'cloud' || !!rt0 || !!pv;
    const rc = bt === 4 || hasId(pms?.remoteControlProjectIds, id) || ni === 'remote_control' || (!cld && !!(locationId && locationId !== 'local'));
    const ic = ni || (rc ? 'remote_control' : cld ? 'cloud' : proj?.archived ? 'archived' : trimStr(proj?.projectIcon) || trimStr(proj?.icon) || 'folder');
    return { projectIcon: /^(?:cloud|remote_control|folder|google3|custom|archived)$/.test(ic) ? ic : rc ? 'remote_control' : cld ? 'cloud' : 'folder', locationId, remoteKind: rc ? 'remote_control' : cld ? 'cloud' : ssh ? 'ssh' : '', remoteProvider: pv };
  }

  function classifyWaitingStep(ws) {
    const inter = ws?.requestedInteraction?.interaction || ws?.interaction || ws;
    const k = String(inter?.case || ws?.interactionCase || ws?.kind || '').replace(/^requested_?interaction_?|_/gi, '').toLowerCase();
    const tn = str(ws?.toolName || ws?.tool?.name || ws?.name);
    const res = inter?.value?.resource || ws?.resource;
    if (k === 'askquestion' || /^ask_(?:user_)?question$|^request_user_input$/i.test(tn)) return 'question';
    if (/^(?:(?:open|execute|capture|click|confirm)browser|browseraction)/.test(k) || (k === 'permission' && /^custom$/i.test(res?.action || '') && /^computer_confirm:/i.test(res?.target || ''))) return 'takeover';
    return 'approval';
  }

  function isLiveAgentIdle(agentMgr, cid) {
    const st = cid && isFn(agentMgr?.peek) ? safe(() => agentMgr.peek(cid)?.getState?.()) : null;
    if (!isObj(st) || isRunStatus(st.status) || st.hasRunningSubagents || st.hasActiveChildren) return false;
    return st.status === 1 || /IDLE$/.test(str(st.status)) || st.fullyIdle === true;
  }

  function isRunningConversation(s, agentMgr = null, cid = '') {
    if (!isObj(s) || s.killed) return false;
    if (!(isRunStatus(s.status) || s.notFullyIdle || s.hasRunningSubagents || s.hasActiveChildren)) return false;
    return !(agentMgr && cid && !s.hasRunningSubagents && !s.hasActiveChildren && isLiveAgentIdle(agentMgr, cid));
  }

  function isDomNodeHidden(node, stopEl) {
    for (let cur = node; cur && cur !== stopEl; cur = cur.parentElement || cur.parentNode) {
      if (cur.nodeType !== 1) break;
      if (cur.hidden === true || cur.hasAttribute?.('hidden') || ga(cur, 'data-ag-br-status-replaced') === '1') return true;
      const st = cur.style;
      if (st) { const g = (p, v) => st[p] === v || st.getPropertyValue?.(p) === v; if (g('visibility', 'hidden') || g('display', 'none')) return true; }
    }
    return false;
  }

function resolveWaitingState(s,nr,cid='',idx=null,ce=null,df=-1){let k='',er=!1;if(isObj(s)){if(isArr(s.waitingSteps))for(const w of s.waitingSteps){const wk=classifyWaitingStep(w);if(wk==='takeover'){k=wk;break;}if(wk==='question'||!k)k=wk;}if(!k&&(hasId(idx?.hasWaitingSteps,cid)||Number(s.openCardCount||0)>0))k='approval';const tr=s.latestExecutorTerminationReason;er=!!(tr===1||/ERROR$/.test(str(tr))||s.hasError||(cid&&ce?.[cid]));}if(df<0&&nr)df=scanW(nr);if(df>0&&!k)k=df&1?'question':df&2?'approval':'',er=er||!!(df&4);return{waiting:!!k,waitingKind:k,error:!k&&er};}

  function extractProjectCallbacksFromRow(rowEl) {
    let f = findFiber(qs(rowEl, 'button[aria-haspopup="menu"]'));
    for (let d = 0; d < 22 && f; d++, f = f.return) {
      const mp = f.memoizedProps;
      if (mp && ('onSettingsClick' in mp || 'onRevealClick' in mp || 'onDeleteClick' in mp || 'onCopyClick' in mp || 'onPinClick' in mp)) {
        const pick = (k) => (isFn(mp[k]) ? mp[k] : null);
        return { onPinClick: pick('onPinClick'), isPinned: !!mp.isPinned, onCopyClick: pick('onCopyClick'), onSettingsClick: pick('onSettingsClick'), onRevealClick: pick('onRevealClick'), onDeleteClick: pick('onDeleteClick') };
      }
    }
    return null;
  }

  function findSidebarVirtualizer(listEl) {
    for (let d = 0, f = findFiber(listEl); d < 12 && f; d++, f = f.return) {
      const mp = f.memoizedProps;
      if (!mp || !isArr(mp.items) || (!('onToggleCollapseSection' in mp) && !('scrollMargin' in mp))) continue;
      for (let hi = 0, h = f.memoizedState; hi < 64 && h; hi++, h = h.next) {
        const raw = h.memoizedState, cand = isObj(raw) && isObj(raw.current) ? raw.current : raw;
        if (isObj(cand) && isFn(cand.setOptions) && isFn(cand.getMeasurements) && isFn(cand.maybeNotify) && isObj(cand.options) && 'scrollMargin' in cand.options) return cand;
      }
    }
    return null;
  }

  function measurePartitionMarginOffset(listEl, rootEl) {
    if (!listEl || !rootEl || rootEl.isConnected === false) return 0;
    const boxH = typeof rootEl.offsetHeight === 'number' ? rootEl.offsetHeight : (Number(rootEl.getBoundingClientRect?.().height) || 0);
    if (!(boxH > 0)) return 0;
    const h = Math.round(boxH);
    if (ga(rootEl, 'data-ag-part-anchor') === 'virtual-after-projects' || (rootEl.parentNode && rootEl.parentNode !== listEl)) {
      const vh = +listEl.clientHeight;
      return vh > 0 ? Math.min(h, Math.max(0, Math.floor(vh - (parseFloat(rootEl.style?.top) || +rootEl.offsetTop || 0)))) : h;
    }
    let canvas = rootEl.nextElementSibling || null;
    while (canvas && isOwned(canvas)) canvas = canvas.nextElementSibling || null;
    if (!canvas) return 0;
    return typeof canvas.offsetTop === 'number' && typeof rootEl.offsetTop === 'number' && canvas.offsetTop > rootEl.offsetTop ? Math.round(canvas.offsetTop - rootEl.offsetTop) : h;
  }

  const HM = 'data-ag-pp-hidden-more';
  const findSidebarItems = (node) => { for (let d = 0, f = findFiber(node); d < 12 && f; d++, f = f.return) { const mp = f.memoizedProps; if (isArr(mp?.items) && 'onToggleCollapseSection' in mp) return mp; } return null; };
  function syncHiddenShowMore(listEl, p2p, docRef) {
    const cv = listEl && [...(listEl.children || [])].find((c) => c && ga(c, 'data-ag-pp-virtual-host') === '1');
    if (!cv || !isObj(p2p)) { for (const n of qsa(docRef, `[${HM}]`) || []) ra(n, HM); return; }
    const items = findSidebarItems(listEl)?.items;
    for (const ch of cv.children || []) {
      if (!ch || isOwned(ch)) continue;
      const raw = ga(ch, 'data-index'), it = raw !== null && raw !== '' && items ? items[+raw] : null;
      const pid = it?.type === 'show-more' ? trimStr(it.groupId) || (str(it.id).startsWith('show-more-') ? it.id.slice(10) : '') : '';
      if (pid && hasOwn.call(p2p, pid) && p2p[pid]) { if (ga(ch, HM) !== '1') sa1(ch, HM, '1'); ra(ch, 'data-ag-pp-shift-item'); }
      else if (ga(ch, HM) !== null) ra(ch, HM);
    }
  }
  function createHostBridge({ win, doc, hostStore = null, hostServices = null, hostRouter = null, hostClient = null, hostAgentMgr = null, onHostChange = null, getP2p = null }) {
    const getPms = () => services?.core?.projectManagementService, getSt = () => safe(() => store?.getState?.());
    let store = hostStore, services = hostServices, router = hostRouter, client = hostClient, agentMgr = hostAgentMgr;
    let storeUnsub, pmsUnsub, bridgeUnsub, disposed, snapReady, lastSums, lastProjs, lastPath = '', changeTm = 0, changePending, lastNotifyAt = 0;
    let patchedVirt, origSetOpts, baseMargin = 0, activeMargin = 0, marginRoot, marginList, marginRo, marginTm = 0, marginTries = 0;
    const nativeCbMap = new Map(), nativeExpMap = new Map();

    const readSnap = () => ({ sums: readSummaries(getSt()), projs: safe(() => getPms()?.projectsStateProvider?.getState?.()) || null, path: str(win?.location?.pathname) });
    const syncSnap = (cur = readSnap()) => { lastSums = cur.sums; lastProjs = cur.projs; lastPath = cur.path; snapReady = true; };

    function emitChange(force = false) {
      if (disposed || !isFn(onHostChange)) return;
      const cur = readSnap();
      if (!force && snapReady && cur.sums === lastSums && cur.projs === lastProjs && cur.path === lastPath) return;
      syncSnap(cur);

      const now = Date.now(), elapsed = lastNotifyAt > 0 ? now - lastNotifyAt : CHANGE_THROTTLE_MS;
      if (elapsed >= CHANGE_THROTTLE_MS && !changeTm) { lastNotifyAt = now; onHostChange(); return; }
      changePending = true;
      if (!changeTm) {
        changeTm = setTimeout(() => {
          changeTm = 0;
          if (disposed || !changePending) return;
          changePending = false; lastNotifyAt = Date.now(); onHostChange();
        }, Math.max(16, CHANGE_THROTTLE_MS - Math.max(0, elapsed)));
        changeTm?.unref?.();
      }
    }

    function bindSubs() {
      if (disposed) return;
      if (!snapReady && (store || services)) syncSnap();
      if (store && !storeUnsub && isFn(store.subscribe)) storeUnsub = store.subscribe(() => emitChange(false));
      const pms = getPms();
      if (pms && !pmsUnsub && isFn(pms.onDidAnyProjectChange)) {
        const disp = safe(() => pms.onDidAnyProjectChange(() => emitChange(false)));
        if (isFn(disp?.dispose)) pmsUnsub = () => safe(() => disp.dispose());
        else if (isFn(disp)) pmsUnsub = disp;
      }
      if (!bridgeUnsub && isFn(win?.addEventListener)) {
        const onBr = () => emitChange(true);
        win.addEventListener('ag-prism:conv-state-change', onBr);
        bridgeUnsub = () => safe(() => win.removeEventListener('ag-prism:conv-state-change', onBr));
      }
    }

    function probe() {
      const hb = G.__agHostBridge;
      if (!store && hb?.getStore) store = hb.getStore(doc) || null;
      if (store && services && router && client && agentMgr) { bindSubs(); return true; }
      const rawFiber = findFiber(doc?.getElementById?.('root') || doc?.body?.firstElementChild, '__reactContainer$');
      const start = rawFiber?.current || rawFiber?.stateNode?.current || rawFiber;
      if (!start) { bindSubs(); return !!(store && services); }
      const seen = new Set(), q = [start];
      for (let i = 0; i < q.length && i < 9000; i++) {
        const f = q[i];
        if (!isObj(f) || seen.has(f)) continue;
        seen.add(f);
        const mp = f.memoizedProps, v = mp?.value;
        if (!store && v?.store?.getState) store = v.store;
        if (!services && v?.core?.projectManagementService) services = v;
        if (!router) router = (v?.navigate && v?.state?.location ? v : mp?.router?.navigate ? mp.router : null);
        if (!client && isFn(v?.updateConversationAnnotations) && isFn(v?.deleteCascadeTrajectory)) client = v;
        if (!agentMgr) agentMgr = (isFn(v?.peek) ? v : isFn(v?.agentManager?.peek) ? v.agentManager : null);
        if (store && services && router && client && agentMgr) break;
        if (f.child) q.push(f.child);
        if (f.sibling) q.push(f.sibling);
      }
      if (store && hb?.setStore) hb.setStore(store, doc);
      bindSubs();
      return !!(store && services);
    }

    const readProjOrder = () => {
      const order = new Map(), items = findSidebarItems(sb(doc))?.items;
      if (!isArr(items)) return order;
      let idx = 0;
      for (const it of items) {
        if (it?.type === 'header' && isStr(it.id) && it.id.startsWith('header-')) {
          const pid = it.id.slice(7);
          order.set(pid, idx++);
          if (isBool(it.expanded)) nativeExpMap.set(pid, it.expanded);
          else if (isBool(it.collapsed) || isBool(it.isCollapsed)) nativeExpMap.set(pid, !(it.collapsed ?? it.isCollapsed));
        }
      }
      return order;
    };
    function isNativeProjectExpanded(pid) {
      if (!pid) return null;
      const ae = ga(qs(doc, `${selDrop(pid)} [data-testid="project-header"]`), 'aria-expanded');
      if (ae === 'true' || ae === 'false') { const v = ae === 'true'; nativeExpMap.set(pid, v); return v; }
      const st = getSt(), sb = st?.sidebar || st?.conversation;
      const hasK = (c) => (!c ? null : isFn(c.has) ? c.has(pid) : isArr(c) ? c.includes(pid) : isObj(c) && pid in c ? !!c[pid] : null);
      for (const ck of ['collapsedSections', 'collapsedProjects', 'collapsedProjectIds']) {
        const h = hasK(sb?.[ck]); if (isBool(h)) return !h;
      }
      const ex = hasK(sb?.expandedProjects); if (isBool(ex)) return ex;
      readProjOrder();
      return nativeExpMap.has(pid) ? nativeExpMap.get(pid) : null;
    }

    function isHiddenSidecarProject(proj, id, nativeOrder) {
      if (!isObj(proj?.sidecar)) return false;
      if (nativeOrder && nativeOrder.size > 0) return !nativeOrder.has(id);
      const sid = trimStr(proj.sidecar.sidecarId);
      const hasRes = !!(proj.path || proj.rootPath || proj.uri?.fsPath || (isArr(proj?.projectResources?.resources) && proj.projectResources.resources.length));
      return !hasRes && (!sid || sid.includes('/'));
    }

    function readProjects() {
      probe();
      const result = [], seen = new Set(), nativeOrder = readProjOrder(), pms = getPms(), provider = pms?.projectsStateProvider;
      const fromHostCatalog = isFn(provider?.getState), list = safe(() => provider?.getState?.()) || [];
      if (isArr(list)) {
        const hm = new Map();
        for (const s of (list.length && qsa(sb(doc), '[data-sidebar-section-drop-id]')) || []) {
          const i = ga(s, 'data-sidebar-section-drop-id'), h = i && !hm.has(i) && qs(s, '[data-testid="project-header"]');
          if (h) hm.set(i, h);
        }
        for (const entry of list) {
          if (!isObj(entry)) continue;
          const proj = isObj(entry.project) ? entry.project : entry, id = trimStr(proj.id);
          if (!id || seen.has(id) || id === 'outside-of-project' || isHiddenSidecarProject(proj, id, nativeOrder)) continue;
          seen.add(id);
          const rawUris = collectProjectUris(proj), pathKeys = [];
          let localUri = '';
          for (const rawUri of rawUris) {
            const k = normalizeUriKey(rawUri);
            if (k && !pathKeys.includes(k)) pathKeys.push(k);
            if (!localUri && (/^file:\/\//i.test(rawUri) || /^[a-zA-Z]:[\\/]/.test(rawUri) || /^\/(?!\/)/.test(rawUri))) localUri = rawUri;
          }
          const rm = resolveProjectRemoteMeta(proj, pms, doc, rawUris, hm);
          if (rm.remoteKind) localUri = '';
          result.push({ id, name: str(proj.name || proj.label || id).trim(), pathKeys, localUri, ...rm, raw: proj });
        }
      }
      if (nativeOrder.size > 0) result.sort((a, b) => (nativeOrder.get(a.id) ?? 1e9) - (nativeOrder.get(b.id) ?? 1e9) || a.name.localeCompare(b.name));
      return { projects: result, seenIds: seen, fromHostCatalog };
    }

    function readConversationsByProject(projects, untitledLabel) {
      probe();
      const map = new Map(), pathToProjectIds = new Map();
      for (const p of projects) {
        map.set(p.id, []);
        for (const k of p.pathKeys) { if (!pathToProjectIds.has(k)) pathToProjectIds.set(k, []); pathToProjectIds.get(k).push(p.id); }
      }
      const st = getSt(), summaries = readSummaries(st) || {};
      const indexes = st?.trajectorySummaries?.indexes || {}, capErrs = st?.remoteCapacityErrors?.byConversation || {};
      const convBridge = win?.__agPrismConvStateBridge || G.__agPrismConvStateBridge;
      let ri, sc, wf;
      for (const [cid, s] of Object.entries(summaries)) {
        if (!cid || !isVisibleConversation(s)) continue;
        const matched = new Set(), tm = s.trajectoryMetadata, ann = s.annotations;
        const directPid = s.projectId || s.workspaceId || tm?.projectId || tm?.workspaceId || '';
        if (directPid && map.has(directPid)) matched.add(directPid);
        else for (const ws of isArr(s.workspaces) ? s.workspaces : []) {
          for (const rawUri of isStr(ws) ? [ws] : [ws?.workspaceFolderAbsoluteUri, ws?.gitRootAbsoluteUri, ws?.uri, ws?.path].filter(Boolean)) {
            const pids = pathToProjectIds.get(normalizeUriKey(rawUri));
            if (pids) for (const pid of pids) matched.add(pid);
          }
        }
        if (!matched.size) continue;
        if (!ri) {
          sc = sb(doc) || doc;
          const ns = qsa(sc, '[data-cascade-id]');
          ri = ns ? new Map() : 1;
          if (ns) for (const e of ns) {
            const i = ga(e, 'data-testid') === 'conversation-row-sidebar' && ga(e, 'data-cascade-id');
            if (i && !ri.has(i)) ri.set(i, e);
          }
        }
        const nativeRow = ri === 1 ? findNativeRow(cid) : ri.get(cid) || null;
        const br = isFn(convBridge?.resolve) ? safe(() => convBridge.resolve(cid, s, nativeRow)) : null;
        const stInfo = br || resolveWaitingState(s, nativeRow, cid, indexes, capErrs, ri === 1 ? -1 : (wf || (wf = ri.size ? scanW(sc, ri) : new Map())).get(cid) || 0);
        const waiting = !!stInfo.waiting, waitingKind = stInfo.waitingKind || '';
        const running = !waiting && (br ? br.running : isRunningConversation(s, agentMgr, cid));
        const error = !waiting && !running && !!stInfo.error;
        const unread = !!(ann?.markedAsUnread || (br ? br.unread : s.hasUnread || hasId(indexes?.serverUnread, cid)));
        const item = {
          cascadeId: cid, title: str(ann?.title || s.summary || s.title).trim() || untitledLabel,
          updatedAt: parseTsMs(s.lastModifiedTime) || parseTsMs(s.updatedAt) || parseTsMs(s.createdTime) || 0,
          pinned: !!ann?.pinned, unread, conversationGroupId: str(ann?.conversationGroupId),
          running, waiting, waitingKind, error, task: !!(br?.task && !waiting), convState: br?.state || '',
        };
        for (const pid of matched) map.get(pid).push(item);
      }
      for (const arr of map.values()) arr.sort((a, b) => (+b.pinned) - (+a.pinned) || b.updatedAt - a.updatedAt);
      return map;
    }

    function getActiveCascadeId() {
      const m = str(win?.location?.pathname).match(/\/c\/([^/?#]+)/);
      if (m && m[1]) return safe(() => decodeURIComponent(m[1])) || m[1];
      return str(ga(qs(doc, '[data-testid="conversation-row-sidebar"][data-selected="true"]'), 'data-cascade-id')).trim();
    }

    function getActiveProjectId() {
      const m = str(win?.location?.search).match(/[?&]project=([^&#]+)/);
      return m ? trimStr(safe(() => decodeURIComponent(m[1].replace(/\+/g, ' '))) || m[1]) : '';
    }

    function locateNativeTarget(listEl, cascadeId, projectId, onFound, opts) {
      let dead = false, t1 = 0, tries = 0, lastIdx = -1;
      const seen = new Set(), cancel = () => { dead = true; t1 = clrTm(t1); };
      const clk = (sel) => { const b = qs(listEl, sel); return !!(b && (safe(() => b.click?.()), 1)); };
      const sectionOnly = str(opts?.sectionId).trim();
      if (!listEl || (!cascadeId && !projectId && !sectionOnly)) return { found: false, cancel };
      const expandSecDom = () => clk('[data-testid="section-header"][data-title="Projects"][data-collapsed="true"] h2 button') || clk('[data-testid="section-header"][data-collapsed="true"] h2 button');
      const step = () => {
        const lp = !dead && findSidebarItems(listEl), items = lp?.items;
        if (!isArr(items)) {
          if (sectionOnly && expandSecDom()) { cancel(); return true; }
          return false;
        }
        let exp = false;
        const sId = sectionOnly || (projectId ? 'main-section-header' : 'standalone');
        const sHdr = items.find((it) => it?.type === 'section-header' && (it.sectionId === sId || it.id === sId)) || (!projectId && !sectionOnly && items.find((it) => it?.type === 'section-header' && it.isCollapsed));
        const sk = sHdr && (sHdr.collapseId || sHdr.sectionId || sHdr.id);
        if (sHdr?.isCollapsed && sk && !seen.has('s' + sk)) {
          seen.add('s' + sk);
          exp = isFn(lp.onToggleSectionHeader) ? (safe(() => lp.onToggleSectionHeader(sk)), true) : ((projectId || sectionOnly) && expandSecDom());
        }
        if (sectionOnly) {
          if (!sHdr) exp = expandSecDom() || exp;
          if (exp || (sHdr && !sHdr.isCollapsed)) { cancel(); return true; }
          return false;
        }
        for (let d = 0, cid = projectId; cid && d < 6; d++) {
          const hdr = items.find((it) => it?.type === 'header' && (it.id === 'header-' + cid || it.id === cid || it.groupId === cid));
          if (hdr?.isCollapsed && !seen.has('h' + cid)) {
            seen.add('h' + cid);
            const rawId = isStr(hdr.id) && hdr.id.startsWith('header-') ? hdr.id.slice(7) : cid;
            const fn = isFn(lp.onToggleCollapseSection) ? lp.onToggleCollapseSection : safe(() => lp.customHeaderRenderer?.(hdr)?.props?.onToggleCollapse);
            exp = (isFn(fn) ? (safe(() => fn(rawId)), true) : clk(`[data-sidebar-section-drop-id="${cssEsc(rawId)}"] [data-testid="project-header"][aria-expanded="false"]`)) || exp;
          }
          cid = hdr?.parentId || (hdr?.groupId && hdr.groupId !== cid ? hdr.groupId : '');
        }
        let idx = cascadeId ? items.findIndex((it) => it?.type === 'row' && (it.cascadeId === cascadeId || it.id === cascadeId)) : -1;
        if (idx < 0 && cascadeId && projectId && !seen.has('p' + projectId) && items.some((it) => it?.type === 'show-more' && it.groupId === projectId)) {
          seen.add('p' + projectId); safe(() => lp.onTogglePagination?.(projectId)); exp = true;
        }
        if (idx < 0 && projectId) idx = items.findIndex((it) => it?.type === 'header' && (it.id === 'header-' + projectId || it.id === projectId || it.groupId === projectId));
        if (idx >= 0 && idx !== lastIdx) { lastIdx = idx; safe(() => findSidebarVirtualizer(listEl)?.scrollToIndex?.(idx, { align: 'center', behavior: 'smooth' })); }
        const domEl = (cascadeId && qs(listEl, `[data-testid="conversation-row-sidebar"][data-cascade-id="${cssEsc(cascadeId)}"]`))
          || ((!cascadeId || tries >= 8) && projectId && qs(listEl, `[data-sidebar-section-drop-id="${cssEsc(projectId)}"] [data-testid="project-header"]`));
        if (domEl) { cancel(); onFound?.(domEl); return true; }
        return exp || idx >= 0;
      };
      const hit = step();
      if (!dead && hit) {
        const retry = () => {
          t1 = 0;
          if (dead) return;
          if (++tries <= 8) {
            step();
            if (!dead && tries < 8) { t1 = setTimeout(retry, 90); t1?.unref?.(); }
            else if (!dead) cancel();
          }
        };
        t1 = setTimeout(retry, 90); t1?.unref?.();
      }
      return { found: !!hit, cancel };
    }

    function navigateViaHost(routerArgs, fallbackHref) {
      probe();
      if (isFn(router?.navigate)) {
        for (const arg of routerArgs) {
          if (safe(() => router.navigate(arg)) !== undefined) return;
        }
      }
      const existing = qs(doc, `a[href="${cssEsc(fallbackHref)}"]`);
      if (existing) { existing.click(); return; }
      if (win?.history?.pushState) {
        win.history.pushState({}, '', fallbackHref);
        if (isFn(win.PopStateEvent)) win.dispatchEvent(new win.PopStateEvent('popstate'));
      }
    }

    function captureCallbacksFromRow(projectId, rowEl) {
      const cbs = extractProjectCallbacksFromRow(rowEl);
      if (cbs && projectId) nativeCbMap.set(projectId, cbs);
      return cbs;
    }

    function captureAllNativeProjectCallbacks() {
      const list = sb(doc);
      if (!list) return;
      for (const r of qsa(list, '[data-sidebar-section-drop-id]') || []) {
        const pid = ga(r, 'data-sidebar-section-drop-id');
        if (pid && pid !== 'main-section-header' && pid !== 'standalone' && qs(r, '[data-testid="project-header"]')) captureCallbacksFromRow(pid, r);
      }
    }

  const toUri = (s) => (/^file:\/\//i.test(s) ? s : /^[a-z]:[\\/]/i.test(s) ? 'file:///' + s.replace(/\\/g, '/') : s[0] === '/' ? 'file://' + s : '');
    function resolveFallbackProjectCallbacks(pid, proj) {
      probe();
      const pms = getPms(), raw = proj?.raw, skip = !!(raw?.isPlaceholder || pid === 'default-cli-project'), lp = findSidebarItems(sb(doc));
      const hit = isFn(lp?.customHeaderRenderer) && isArr(lp.items) && lp.items.find((it) => it?.type === 'header' && it.id === `header-${pid}`);
      const p = hit && safe(() => lp.customHeaderRenderer(hit))?.props;
      const onPinClick = isFn(p?.onTogglePin) ? () => safe(() => p.onTogglePin(pid)) : null;
      const onSettingsClick = !skip && !raw?.isWorkspaceOnly && isFn(router?.navigate)
        ? () => { safe(() => pms?.enrichProject?.(pid)); safe(() => router.navigate({ search: (pr) => ({ ...(isObj(pr) ? pr : {}), settingsOpen: true, settingsProjectId: pid }), unsafeRelative: 'path' })); }
        : null;
      const uri = toUri(str(proj?.fileUri || proj?.localUri));
      const onRevealClick = !proj?.remoteKind && uri && isFn(win?.electronNative?.revealInFilePicker) ? () => safe(() => win.electronNative.revealInFilePicker(uri)) : null;
      const onDeleteClick = !skip && isFn(pms?.deleteProject) ? () => runClient(() => pms.deleteProject(pid)) : null;
      return (onPinClick || onSettingsClick || onRevealClick || onDeleteClick)
        ? { onPinClick, isPinned: !!(onPinClick && p?.isPinned), onCopyClick: null, onSettingsClick, onRevealClick, onDeleteClick, needsDeleteConfirm: !!onDeleteClick }
        : null;
    }

    function getNativeProjectCallbacks(projectId, project = null) {
      const row = qs(doc, selDrop(projectId));
      return (row ? captureCallbacksFromRow(projectId, row) : null) || nativeCbMap.get(projectId) || resolveFallbackProjectCallbacks(projectId, project);
    }

    const findNativeRow = (cid) => (cid ? qs(doc, `[data-testid="conversation-row-sidebar"][data-cascade-id="${cssEsc(cid)}"]`) : null);

    function findNativeConvMenuItem(cid, id, subId) {
      const row = findNativeRow(cid);
      let f = findFiber(row);
      for (let d = 0; d < 12 && f; d++, f = f.return) {
        if (!isFn(f.memoizedProps?.items)) continue;
        const items = safe(() => f.memoizedProps.items());
        const hit = isArr(items) && items.find((it) => it && it.id === id);
        if (!hit) return null;
        return subId ? (isArr(hit.items) && hit.items.find((s) => s && s.id === subId)) || null : hit;
      }
      return null;
    }

    function tryNative(cid, id, subId) {
      const it = findNativeConvMenuItem(cid, id, subId);
      return isFn(it?.onClick) && safe(() => (it.onClick(), 1)) !== undefined;
    }

    function isConversationOpenInPane(cid) {
      if (!cid) return false;
      probe();
      const rootNode = getSt()?.multiConvoLayout?.rootNode;
      if (isObj(rootNode)) {
        for (const stack = [rootNode]; stack.length;) {
          const n = stack.pop();
          if (!isObj(n)) continue;
          if (n.type === 'pane' && n.cascadeId === cid) return true;
          if (isArr(n.children)) stack.push(...n.children);
          if (n.first) stack.push(n.first);
          if (n.second) stack.push(n.second);
        }
      }
      return getActiveCascadeId() === cid;
    }

    const FAIL = { ok: false }, OK = { ok: true }, failP = () => Promise.resolve(FAIL);
    const navHome = (cid) => { if (getActiveCascadeId() === cid) navigateViaHost([{ to: '/' }], '/'); };
    const runClient = async (fn) => { try { await fn(); return OK; } catch (error) { return { ok: false, error }; } };
    const setAnn = (cid, ann) => (probe(), cid && isFn(client?.updateConversationAnnotations) ? runClient(() => client.updateConversationAnnotations(cid, ann, true)) : failP());

    async function archiveConversation(cid) {
      if (!cid) return FAIL;
      probe();
      if (isFn(client?.updateConversationAnnotations)) { const r = await setAnn(cid, { archived: true }); if (r.ok) navHome(cid); return r; }
      return tryNative(cid, 'archive') ? { ok: true, silent: true } : FAIL;
    }

    const unarchiveConversation = (cid) => setAnn(cid, { archived: false });
    const togglePinConversation = (cid, next, gid = '') => setAnn(cid, next && gid ? { pinned: true, conversationGroupId: '' } : { pinned: !!next });
    const setConversationUnread = (cid, unread) => (!unread && tryNative(cid, 'mark-read') ? Promise.resolve(OK) : setAnn(cid, { markedAsUnread: !!unread }));
    const renameConversation = (cid, raw) => { const title = str(raw).trim().slice(0, 200); return title ? setAnn(cid, { title }) : failP(); };

    async function stopConversation(cid) {
      if (!cid) return FAIL;
      if (tryNative(cid, 'stop')) return OK;
      probe();
      const fn = client?.cancelCascadeInvocation || client?.forceStopCascadeTree;
      return isFn(fn) ? runClient(() => fn.call(client, { conversationId: cid })) : FAIL;
    }

    async function deleteConversation(cid) {
      probe();
      if (!cid || !isFn(client?.deleteCascadeTrajectory)) return FAIL;
      const r = await runClient(() => client.deleteCascadeTrajectory(cid));
      if (r.ok) navHome(cid);
      return r;
    }

    function splitConversation(cid, mode, pid) {
      if (!cid) return FAIL;
      if (tryNative(cid, 'split', mode === 'right' ? 'split-0' : mode === 'down' ? 'split-1' : 'split-2')) return OK;
      if (mode === 'replace') { navigateViaHost([{ to: '/', search: pid ? { project: pid } : {} }], pid ? `/?project=${encodeURIComponent(pid)}` : '/'); return OK; }
      probe();
      const cs = services?.core?.commandsService;
      if ((mode === 'right' || mode === 'down') && isConversationOpenInPane(cid) && isFn(cs?.executeCommand) && safe(() => cs.executeCommand(mode === 'right' ? 'splitConvoHorizontal' : 'splitConvoVertical')) !== undefined) return OK;
      return { ok: false, unsupported: true };
    }

    function copyText(text) {
      const s = str(text);
      if (!s) return false;
      probe();
      const cb = services?.editor?.clipboardService;
      if (isFn(cb?.writeText)) { safe(() => cb.writeText(s)); return true; }
      if (win?.navigator?.clipboard?.writeText) { win.navigator.clipboard.writeText(s).catch(() => {}); return true; }
      return false;
    }

    const notifyVirt = (virt, setFn, scrollMargin) => safe(() => { setFn.call(virt, { ...virt.options, scrollMargin }); virt.getMeasurements?.(); virt.maybeNotify?.(); });
    const isBusGuarded = () => !!(getDomBus(win)?.isTransitionGuarded?.());
    const clrMarginTm = () => { marginTm = clrTm(marginTm); marginTries = 0; };
    function schedMargin() {
      if (disposed || marginTm || !marginList || !marginRoot) return;
      marginTm = setTimeout(() => {
        marginTm = 0;
        if (disposed || !marginList || !marginRoot || marginRoot.isConnected === false) { marginTries = 0; return; }
        if (isBusGuarded()) { if (++marginTries < 16) schedMargin(); else marginTries = 0; return; }
        marginTries = 0; applyMargin(marginList, marginRoot);
      }, 120);
      marginTm?.unref?.();
    }
    function restoreMargin() {
      clrMarginTm(); syncHiddenShowMore(null, null, doc);
      if (marginRo) { safe(() => marginRo.disconnect()); marginRo = null; }
      marginRoot = marginList = null;
      const virt = patchedVirt, origSet = origSetOpts, base = baseMargin, hadOffset = activeMargin !== 0;
      patchedVirt = origSetOpts = null; baseMargin = activeMargin = 0;
      if (virt && origSet) { if (virt.setOptions?._agPrismScrollMarginPatch) virt.setOptions = origSet; if (hadOffset && isObj(virt.options)) notifyVirt(virt, origSet, base); }
    }
    function applyMargin(listEl, rootEl) {
      if (disposed) return 0;
      if (!listEl || !rootEl || rootEl.isConnected === false) { restoreMargin(); return 0; }
      if (isBusGuarded()) { marginList = listEl; marginRoot = rootEl; schedMargin(); return activeMargin; }
      clrMarginTm();
      const nextMargin = measurePartitionMarginOffset(listEl, rootEl), virt = findSidebarVirtualizer(listEl);
      if (!virt) { if (patchedVirt) restoreMargin(); return nextMargin; }
      if (patchedVirt && patchedVirt !== virt) restoreMargin();
      let newlyPatched = false;
      if (!patchedVirt) {
        const existingOrig = virt.setOptions?._agPrismOrigSetOptions;
        origSetOpts = isFn(existingOrig) ? existingOrig : virt.setOptions;
        baseMargin = isFn(virt.setOptions?._agPrismGetBaseMargin) ? virt.setOptions._agPrismGetBaseMargin() : (Number(virt.options?.scrollMargin) || 0);
        const wrapped = function (nextOpts) { baseMargin = Number(nextOpts?.scrollMargin) || 0; return origSetOpts.call(this, isObj(nextOpts) ? { ...nextOpts, scrollMargin: baseMargin + activeMargin } : nextOpts); };
        wrapped._agPrismScrollMarginPatch = true; wrapped._agPrismOrigSetOptions = origSetOpts; wrapped._agPrismGetBaseMargin = () => baseMargin;
        virt.setOptions = wrapped; patchedVirt = virt; newlyPatched = true;
      }
      if (newlyPatched || nextMargin !== activeMargin || (Number(virt.options?.scrollMargin) || 0) !== baseMargin + nextMargin) { activeMargin = nextMargin; notifyVirt(virt, origSetOpts, baseMargin + activeMargin); }
      return activeMargin;
    }
    function syncScrollMargin(listEl, rootEl) {
      if (disposed) return 0;
      if (!listEl || !rootEl || rootEl.isConnected === false) { restoreMargin(); return 0; }
      const RO = win?.ResizeObserver || G.ResizeObserver;
      if (isFn(RO)) {
        if (!marginRo) marginRo = new RO(() => { if (!disposed) isBusGuarded() ? schedMargin() : applyMargin(marginList, marginRoot); });
        if (marginRoot !== rootEl) { if (marginRoot) safe(() => marginRo.unobserve(marginRoot)); marginRoot = rootEl; safe(() => marginRo.observe(rootEl)); }
      } else marginRoot = rootEl;
      marginList = listEl;
      if (isFn(getP2p)) syncHiddenShowMore(listEl, getP2p(), doc);
      return applyMargin(listEl, rootEl);
    }

    function dispose() {
      disposed = true; restoreMargin();
      changeTm = clrTm(changeTm); changePending = false;
      for (const u of [storeUnsub, pmsUnsub, bridgeUnsub]) if (u) safe(u);
      storeUnsub = pmsUnsub = bridgeUnsub = null;
      nativeCbMap.clear(); nativeExpMap.clear();
    }
    return {
      probe, readProjects, readConversationsByProject, getActiveCascadeId, getActiveProjectId, locateNativeTarget, isNativeProjectExpanded,
      navigateToConversation: (c) => { if (c) { const h = `/c/${encodeURIComponent(c)}`; navigateViaHost([{ to: '/c/$cascadeId', params: { cascadeId: c } }, { to: h }], h); } },
      navigateToNewConversation: (p) => { p && navigateViaHost([{ to: '/', search: { project: p } }], `/?project=${encodeURIComponent(p)}`); },
      captureCallbacksFromRow, captureAllNativeProjectCallbacks, getNativeProjectCallbacks, isConversationOpenInPane,
      archiveConversation, unarchiveConversation, togglePinConversation, setConversationUnread,
      renameConversation, stopConversation, deleteConversation, splitConversation, copyText, syncScrollMargin,
      syncHiddenShowMore: (l, p) => syncHiddenShowMore(l, p ?? (isFn(getP2p) ? getP2p() : null), doc), dispose,
    };
  }

  const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
  const hasOwn = Object.prototype.hasOwnProperty;
  const normKey = (k) => { const s = trimStr(k).slice(0, 128); return s && !FORBIDDEN_KEYS.has(s) ? s : ''; };
  const copySafeMap = (src, pickVal) => {
    const out = Object.create(null);
    if (!isObj(src) || isArr(src)) return out;
    let count = 0;
    for (const k of Object.keys(src)) {
      if (count >= 500) break;
      if (!hasOwn.call(src, k)) continue;
      const pid = normKey(k), val = pid ? pickVal(src[k]) : undefined;
      if (val === undefined) continue;
      if (!hasOwn.call(out, pid)) count += 1;
      out[pid] = val;
    }
    return out;
  };

  function normalizePartitionsState(parsed) {
    const def = { version: 1, partitions: [], projectToPartition: Object.create(null), expandedProjects: Object.create(null) };
    if (!isObj(parsed) || isArr(parsed)) return def;
    const partitions = [], validIds = new Set();
    if (isArr(parsed.partitions)) {
      for (const p of parsed.partitions) {
        if (partitions.length >= 100) break;
        const id = trimStr(p?.id).slice(0, 80), name = trimStr(p?.name).slice(0, 60);
        if (!id || !name || validIds.has(id)) continue;
        validIds.add(id);
        partitions.push({ id, name, collapsed: !!p.collapsed });
      }
    }
    return {
      version: 1, partitions,
      projectToPartition: copySafeMap(parsed.projectToPartition, (v) => { const id = trimStr(v).slice(0, 80); return validIds.has(id) ? id : undefined; }),
      expandedProjects: copySafeMap(parsed.expandedProjects, (v) => (v ? true : undefined)),
    };
  }

  function buildPartitionsRenderSig({ enabled, lang, nowLabel, state, activeCid, projects, projectsByPart, convsByProject, showAllConvsFor, maxVisibleConvs, formatRelativeTime }) {
    const parts = [enabled ? '1' : '0', lang, activeCid || ''];
    for (const p of state.partitions) {
      const pList = projectsByPart.get(p.id) || [];
      parts.push(`P:${p.id}:${p.name}:${+!!p.collapsed}:${pList.length}`);
      if (p.collapsed) continue;
      for (const proj of pList) {
        const exp = !!(state.expandedProjects && hasOwn.call(state.expandedProjects, proj.id) && state.expandedProjects[proj.id]), sa = showAllConvsFor.has(proj.id);
        parts.push(`J:${proj.id}:${proj.name}:${proj.projectIcon || ''}:${proj.remoteKind || ''}:${+exp}:${+sa}`);
        if (!exp) continue;
        const convs = convsByProject.get(proj.id) || [], lim = sa ? convs.length : Math.min(convs.length, maxVisibleConvs);
        parts.push(`N:${convs.length}`);
        for (let i = 0; i < lim; i++) {
          const c = convs[i];
          parts.push(`C:${c.cascadeId}:${c.title}:${+!!c.pinned}:${+!!c.unread}:${+!!c.running}:${c.waiting ? (c.waitingKind || 1) : 0}:${+!!c.error}:${c.running ? '' : formatRelativeTime(c.updatedAt, nowLabel)}`);
        }
      }
    }
    parts.push(`K:${projects.length}`);
    return parts.join('\x1f');
  }

  const hostApi = {
    CHANGE_THROTTLE_MS, isStr, isObj, hasOwn, normKey, normalizeUriKey, parseTsMs, isVisibleConversation, isRunningConversation, isLiveAgentIdle,
    resolveWaitingState, resolveProjectRemoteMeta, extractProjectCallbacksFromRow, findSidebarVirtualizer, syncHiddenShowMore,
    measurePartitionMarginOffset, normalizePartitionsState, buildPartitionsRenderSig, createHostBridge,
  };
  G.__agPrismProjectPartitionsHost = hostApi;
  if (typeof window !== 'undefined') window.__agPrismProjectPartitionsHost = hostApi;
  if (typeof module === 'object' && module.exports) module.exports = hostApi;
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : null);
