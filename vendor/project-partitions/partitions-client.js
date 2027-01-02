// Obsidian Prism - Project Partitions Channel (vendor/project-partitions/partitions-client.js)
// Opt-in 3-level project partitioning in Antigravity sidebar (Partition -> Project -> Conversations).
(function (G) {
  'use strict';
  if (!G) return;

  const UI = G.__agPrismProjectPartitionsUi || require('./partitions-ui.js');
  const HOST = G.__agPrismProjectPartitionsHost || require('./partitions-host.js');

  const { STORAGE_KEY, STYLE_ID, HIDE_STYLE_ID, ROOT_ATTR, I18N, safe, fmt, cssEsc, isFn, qs, qsa, ga, sa1, ra, rmNode, clrTm, on, stopEv, onClk, ap, resolveLang, isOwned, getDomBus, markOwned, el, makeIcon, makeIconBtn, dismissNativeMenu: dismissNatMenu } = UI;
  const { isStr, isObj, hasOwn, normKey, normalizePartitionsState } = HOST;
  const makeId = () => 'part-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7);
  const ROOT_SEL = '.ag-prism-partitions-root', SIDEBAR_SEL = '[data-testid="conversation-list-sidebar"]';

  function createProjectPartitionsController(opts = {}) {
    const win = opts.root || opts.win || G.window || G;
    const doc = opts.doc || win?.document || G.document || null;
    const ls = opts.storage || safe(() => win?.localStorage || G.localStorage) || null;
    let cfgLang = opts.config?.language && opts.config.language !== 'auto' ? opts.config.language : '';
    const getLangFn = isFn(opts.getLang)
      ? opts.getLang
      : () => cfgLang || ga(doc?.documentElement, 'data-ag-cs-lang') || safe(() => win?.__agPrism?.getState?.()?.cfg?.language) || doc?.documentElement?.lang || 'en';

    let enabled = opts.enabled !== false && opts.mode !== 'off' && opts.config?.projectPartitions !== 'off';
    let destroyed = false;
    let state = { version: 1, partitions: [], projectToPartition: Object.create(null), expandedProjects: Object.create(null) };
    const getPartId = (pid) => {
      const k = normKey(pid);
      return k && hasOwn.call(state.projectToPartition, k) ? state.projectToPartition[k] : '';
    };
    const isProjExpanded = (pid) => { const k = normKey(pid); return !!(k && hasOwn.call(state.expandedProjects, k) && state.expandedProjects[k]); };
    const showAllPids = new Set(), knownPids = new Set();
    const host = HOST.createHostBridge({ win, doc, hostStore: opts.hostStore, hostServices: opts.hostServices, hostRouter: opts.hostRouter, hostClient: opts.hostClient, onHostChange: () => schedRender(), getP2p: () => state.projectToPartition });

    let bodyMo = null, domBusUnsub = null, obsList = null, renderRaf = 0, pollTm = 0, toastEl = null, toastTm = 0, toastOutTm = 0;
    let trig = null, natEl = null, subEl = null, menuEl = null, wrapEl = null, dlgEl = null, subTm = 0, editingCid = '';
    let diskTm = 0, diskTries = 0, diskDone = false, lastSig = '', lastHideSig = '', dnd = null;
    let locateOpenTm = 0, locateCancel = null;
    const locateBox = { el: null, tm: 0 };
    const cleanups = [], PB = opts.persistBinding || '__agPrismPartitionsCall', docEl = () => doc?.documentElement, getHead = () => doc && (doc.head || docEl());
    const mk = (t, c, tx, a, k) => el(doc, t, c, tx, a, k);
    const curLang = () => resolveLang(getLangFn()), L = () => I18N[curLang()] || I18N.en;
    const partIdx = (id) => state.partitions.findIndex((p) => p.id === id), byId = (id) => state.partitions.find((p) => p.id === id);
    const saveLs = () => ls && safe(() => ls.setItem(STORAGE_KEY, JSON.stringify(state)));
    const after = (fn, ms) => { const id = setTimeout(fn, ms); id?.unref?.(); return id; };
    const mkStyle = (id, css) => { const s = markOwned(mk('style', null, css)); s.id = id; ap(getHead(), s); return s; };

    function ensureCss() {
      if (destroyed || !enabled || !getHead()) return;
      if (!doc.getElementById?.(STYLE_ID)) mkStyle(STYLE_ID, UI.PARTITIONS_CSS);
      if (ga(docEl(), ROOT_ATTR) !== '1') sa1(docEl(), ROOT_ATTR, '1');
    }

    function syncHideCss() {
      if (!getHead()) return;
      const p2p = state.projectToPartition, ids = enabled ? Object.keys(p2p).filter((k) => !!(normKey(k) && hasOwn.call(p2p, k) && p2p[k])).sort() : [], sig = ids.join('\x1f');
      let st = doc.getElementById?.(HIDE_STYLE_ID);
      if (sig === lastHideSig && ((!ids.length && !st) || (ids.length && st?.isConnected))) return;
      lastHideSig = sig;
      if (!ids.length) { rmNode(st); return; }
      const sels = ids.flatMap((id) => { const e = cssEsc(id); return [`${SIDEBAR_SEL} [data-sidebar-section-drop-id="${e}"]`, `${SIDEBAR_SEL} [data-sidebar-section-id="${e}"]`]; });
      const cssText = sels.join(',') + '{height:0!important;min-height:0!important;max-height:0!important;padding:0!important;margin:0!important;border:0!important;overflow:hidden!important;opacity:0!important;pointer-events:none!important;visibility:hidden!important;}';
      if (!st) st = mkStyle(HIDE_STYLE_ID, cssText);
      else if (st.textContent !== cssText) st.textContent = cssText;
    }

    const loadState = () => normalizePartitionsState(ls ? safe(() => JSON.parse(ls.getItem(STORAGE_KEY) || '')) : null);
    function callPersist(obj) { const fn = win?.[PB] || G?.[PB]; if (!isFn(fn)) return false; safe(() => fn(JSON.stringify(obj))); return true; }
    const persistDisk = () => callPersist({ action: 'save', data: state });
    function requestDiskLoad() { if (destroyed) return; if (callPersist({ action: 'load' })) { diskTm = clrTm(diskTm); return; } if (!diskDone && diskTries < 8) { diskTries += 1; clrTm(diskTm); diskTm = after(() => { diskTm = 0; if (!destroyed && !diskDone) requestDiskLoad(); }, 450); } }
    function applyPersistedState(rawData, exists = true) { if (destroyed) return; diskDone = true; diskTm = clrTm(diskTm); if (exists) { const next = normalizePartitionsState(rawData), same = JSON.stringify(next) === JSON.stringify(state); state = next; saveLs(); if (!same || !qs(doc, ROOT_SEL)) schedRender(true); } else if (state.partitions.length) persistDisk(); }

    const saveState = () => { saveLs(); persistDisk(); };
    const clrToastTms = () => { toastTm = clrTm(toastTm); toastOutTm = clrTm(toastOutTm); };

    function showToast(msg, o = null) {
      if (destroyed || !doc?.body || !msg) return;
      clrToastTms(); rmNode(toastEl);
      const node = markOwned(mk('div', 'ag-prism-part-toast', null, { role: 'status', 'aria-live': 'polite' }, [mk('span', 'ag-prism-part-toast-msg', msg)]));
      const dismiss = (imm = false) => {
        clrToastTms();
        if (toastEl !== node || imm) { rmNode(node); if (toastEl === node) toastEl = null; return; }
        node.classList?.add('is-leaving');
        toastOutTm = after(() => { toastOutTm = 0; if (toastEl === node) { rmNode(node); toastEl = null; } }, 220);
      };
      if (o?.actionLabel && isFn(o.onAction)) {
        const b = mk('button', 'ag-prism-part-toast-act', o.actionLabel);
        onClk(b, () => { b.disabled = true; dismiss(true); o.onAction(); });
        ap(node, b);
      }
      ap(doc.body, node); toastEl = node;
      toastTm = after(() => { toastTm = 0; dismiss(false); }, o?.durationMs || (o?.actionLabel ? 4800 : 2200));
    }

    function copyProjName(project) {
      const name = String(project?.name || '').trim();
      if (!name) return;
      const cbs = host.getNativeProjectCallbacks(project.id);
      if (cbs?.onCopyClick) return safe(cbs.onCopyClick);
      win?.navigator?.clipboard?.writeText?.(name).catch?.(() => {});
      showToast(L().copied);
    }

    const commitState = (imm = true, toast = '') => { saveState(); schedRender(imm); if (toast) showToast(toast); };
    function validPartName(raw, skipId) {
      const name = String(raw || '').trim().slice(0, 60);
      if (!name) return { err: L().emptyName };
      if (state.partitions.some((p) => p.id !== skipId && p.name.toLowerCase() === name.toLowerCase())) return { err: L().duplicateName };
      return { name };
    }

    function createPartition(rawName, assignPid = null) {
      const v = validPartName(rawName, '');
      if (v.err) return { ok: false, error: v.err };
      const part = { id: makeId(), name: v.name, collapsed: false };
      state.partitions.push(part);
      const ak = normKey(assignPid);
      if (ak) state.projectToPartition[ak] = part.id;
      commitState(true, ak ? fmt(L().movedTo, v.name) : fmt(L().createdToast, v.name));
      return { ok: true, partition: part };
    }

    function renamePartition(partId, rawName) {
      const v = validPartName(rawName, partId), part = !v.err && byId(partId);
      if (v.err) return { ok: false, error: v.err };
      if (!part) return { ok: false, error: 'not-found' };
      part.name = v.name;
      commitState(true, fmt(L().renamedToast, v.name));
      return { ok: true };
    }

    function deletePartition(partId) {
      const idx = partIdx(partId);
      if (idx < 0) return;
      state.partitions.splice(idx, 1);
      const p2p = state.projectToPartition;
      for (const pid of Object.keys(p2p)) if (hasOwn.call(p2p, pid) && p2p[pid] === partId) delete p2p[pid];
      commitState(true, L().deletedToast);
    }

    function movePartition(partId, delta) {
      const idx = partIdx(partId), next = idx + delta;
      if (idx < 0 || next < 0 || next >= state.partitions.length) return;
      state.partitions.splice(next, 0, state.partitions.splice(idx, 1)[0]);
      commitState(true);
    }

    function assignProjectToPartition(projectId, partId) {
      const pid = normKey(projectId), p2p = state.projectToPartition;
      if (!pid) return;
      if (!partId) { if (hasOwn.call(p2p, pid) && p2p[pid]) { delete p2p[pid]; commitState(true, L().removedToast); } return; }
      const part = byId(partId);
      if (!part) return;
      const hostExp = host.isNativeProjectExpanded?.(pid);
      if (hostExp === true || (hostExp === null && ga(qs(doc, `[data-sidebar-section-drop-id="${cssEsc(pid)}"] [data-testid="project-header"]`), 'aria-expanded') === 'true')) state.expandedProjects[pid] = true;
      p2p[pid] = partId; part.collapsed = false;
      commitState(true, fmt(L().movedTo, part.name));
    }

    function togglePartitionCollapsed(partId) { const part = byId(partId); if (part) { part.collapsed = !part.collapsed; commitState(false); } }
    function toggleProjectExpanded(projectId, force) {
      const pid = normKey(projectId);
      if (!pid) return;
      if (typeof force === 'boolean' ? force : !isProjExpanded(pid)) state.expandedProjects[pid] = true; else delete state.expandedProjects[pid];
      commitState(false);
    }

    const clrSubTm = () => { subTm = clrTm(subTm); };
    function closeSub() {
      clrSubTm();
      if (subEl) { rmNode(subEl); subEl = null; }
      qs(natEl, '.ag-prism-part-menu-item[data-highlighted="1"]')?.removeAttribute?.('data-highlighted');
    }
    const schedCloseSub = () => { clrSubTm(); subTm = setTimeout(() => { subTm = 0; closeSub(); }, 170); };
    const closeMenu = () => { closeSub(); if (wrapEl) { ra(wrapEl, 'data-menu-open'); wrapEl = null; } if (menuEl) { rmNode(menuEl); menuEl = null; } };
    const closeDlg = () => { if (dlgEl) { rmNode(dlgEl); dlgEl = null; } };
    function dismissNat() { closeSub(); if (!natEl) return; const ref = natEl; natEl = null; dismissNatMenu(win, doc, ref); }
    const closePopups = () => { closeMenu(); dismissNat(); };
    const mi = (icon, label, fn, extra) => ({ icon, label, stopPointerDown: true, onClick: () => { closePopups(); fn(); }, ...extra });

    function openPartDlg({ title, initialValue = '', onSubmit }) {
      closeDlg(); closePopups();
      if (doc?.body) dlgEl = UI.openNameDialog(doc, { title, initialValue, labels: L(), onSubmit, onClose: closeDlg });
    }
    const openNewPartDlg = (assignPid = null) => openPartDlg({ title: L().newPartition, onSubmit: (val) => createPartition(val, assignPid) });

    function openPartSub(projectId, anchorEl) {
      if (!doc?.body || !anchorEl || !projectId) return;
      clrSubTm(); closeSub();
      const ar = UI.rectOf(anchorEl, { left: 100, right: 260, top: 100, bottom: 130 }), cur = getPartId(projectId);
      const items = !state.partitions.length
        ? [{ empty: L().noPartitions }]
        : state.partitions.map((p) => mi('partition', p.name, () => assignProjectToPartition(projectId, p.id === cur ? null : p.id), { checked: p.id === cur }));
      if (cur) items.push({ sep: true }, mi('undo', L().removeFromPartition, () => assignProjectToPartition(projectId, null)));
      items.push({ sep: true }, mi('plus', L().newPartition, () => openNewPartDlg(projectId)));
      const sub = UI.buildPopupMenu(doc, { className: 'ag-prism-part-submenu ag-prism-part-popup', attrs: { 'data-ag-part-submenu': '1' }, items, onPointerEnter: clrSubTm, onPointerLeave: schedCloseSub });
      ap(doc.body, sub); subEl = sub; anchorEl.setAttribute('data-highlighted', '1');
      UI.positionPopup(win, sub, ar, 'beside');
    }

    function mkPartRow(projectId, nativeStyle) {
      const cur = getPartId(projectId), cp = cur ? byId(cur) : null;
      const item = markOwned(mk('button', nativeStyle ? 'ag-prism-part-menu-item agy-overlay-item' : 'ag-prism-part-popup-item ag-prism-part-menu-item', null, { role: 'menuitem', 'aria-haspopup': 'menu' }, [
        mk('span', 'ag-prism-part-popup-icon', null, null, [makeIcon(doc, 'partition', 15)]),
        mk('span', 'ag-prism-part-popup-label', L().partition),
        cp ? mk('span', 'ag-prism-part-menu-badge', cp.name) : null,
        mk('span', 'ag-prism-part-menu-chev', null, null, [makeIcon(doc, 'chevronRight', 13)]),
      ]));
      const openSub = () => openPartSub(projectId, item);
      on(item, 'pointerenter', openSub); on(item, 'pointerleave', schedCloseSub); on(item, 'pointerdown', stopEv); onClk(item, openSub);
      return item;
    }

    function isProjMenuEl(m) {
      if (!m || ga(m, 'data-ag-part-submenu') === '1' || isOwned(m)) return false;
      if (trig && Date.now() - trig.ts < 1200 && trig.triggerId) {
        const lid = ga(m, 'aria-labelledby') || ga(qs(m, '[role="menu"]'), 'aria-labelledby') || '';
        if (lid && lid === trig.triggerId) return true;
      }
      return /(?:Copy Project Name|Project Settings|Delete Project|Show in File Explorer|Reveal in Finder|复制项目名称|项目配置|删除项目|在文件资源管理器中显示)/i.test(String(m.textContent || '')) && !!(trig && Date.now() - trig.ts < 2000);
    }

    function tryInjectIntoNativeMenu(rootNode) {
      if (!enabled || destroyed || !trig) return false;
      const cands = [rootNode?.matches?.('[role="menu"], .agy-overlay') ? rootNode : null, ...qsa(rootNode, '[role="menu"], .agy-overlay')];
      for (const cand of cands) {
        if (!cand || !isProjMenuEl(cand)) continue;
        const box = cand.matches?.('[role="menu"]') ? cand : qs(cand, '[role="menu"]') || cand, pid = trig.projectId;
        if (!box || !pid || qs(box, '.ag-prism-part-menu-item')) continue;
        const sep = markOwned(mk('div', 'ag-prism-part-menu-sep', null, { role: 'separator' })), row = mkPartRow(pid, true);
        const items = [...(box.children || [])].filter((ch) => ga(ch, 'role') === 'menuitem' || ch.matches?.('.agy-overlay-item, button'));
        const del = items.find((n) => /(?:Delete Project|Remove Project|删除项目|刪除專案)/i.test(n.textContent || ''));
        if (del?.parentElement === box) { box.insertBefore(row, del); box.insertBefore(sep, del); }
        else ap(box, sep, row);
        for (const sib of items) if (!sib._agPartHoverBound) { sib._agPartHoverBound = true; on(sib, 'pointerenter', closeSub); }
        natEl = cand; return true;
      }
      return false;
    }

    function openPopup(anchor, className, items, hostEl = null) {
      if (!doc?.body || (!anchor && !hostEl)) return;
      closePopups();
      const ar = UI.resolveAnchorRect(anchor, hostEl), menu = UI.buildPopupMenu(doc, { className, items });
      ap(doc.body, menu); menuEl = menu;
      if (hostEl) { wrapEl = hostEl; sa1(hostEl, 'data-menu-open', '1'); }
      UI.positionPopup(win, menu, ar, 'below');
    }

    function openProjMenu(project, anchor) {
      if (!project) return;
      const cbs = host.getNativeProjectCallbacks(project.id, project), po = { iconSize: 15, onPointerEnter: closeSub }, run = (f) => () => safe(f);
      const items = [mi('copy', L().copyProjectName, () => copyProjName(project), po)];
      if (cbs?.onPinClick) items.push(mi(cbs.isPinned ? 'unpin' : 'pin', cbs.isPinned ? L().unpinConv : L().pinConv, run(cbs.onPinClick), po));
      if (cbs?.onSettingsClick) items.push(mi('settings', L().projectSettings, run(cbs.onSettingsClick), po));
      if (cbs?.onRevealClick) items.push(mi('external', L().revealInExplorer, () => {
        const omniReveal = win?.__agPrismOmni?.revealInFolder || G.__agPrismOmni?.revealInFolder, localDir = !project.remoteKind && project.localUri;
        if (localDir && isFn(omniReveal)) safe(() => omniReveal(localDir, localDir));
        else safe(cbs.onRevealClick);
      }, po));
      items.push({ sep: true }, { node: mkPartRow(project.id, false) });
      if (cbs?.onDeleteClick) {
        const onDel = cbs.needsDeleteConfirm
          ? () => openDelDlg(L().deleteProject, project.name || project.id, L().deleteProject, () => runConvAct(cbs.onDeleteClick(), () => {
            const pid = normKey(project.id);
            if (pid && hasOwn.call(state.projectToPartition, pid)) { delete state.projectToPartition[pid]; saveState(); }
          }))
          : run(cbs.onDeleteClick);
        items.push({ sep: true }, mi('trash', L().deleteProject, onDel, { danger: true, ...po }));
      }
      openPopup(anchor, 'ag-prism-part-popup ag-prism-part-project-menu', items);
    }

    function openPartMenu(partition, partIndex, anchorBtn) {
      if (!partition) return;
      openPopup(anchorBtn, 'ag-prism-part-popup', [
        mi('edit', L().renamePartition, () => openPartDlg({ title: L().renamePartition, initialValue: partition.name, onSubmit: (val) => renamePartition(partition.id, val) })),
        mi('arrowUp', L().moveUp, () => movePartition(partition.id, -1), { disabled: partIndex <= 0 }),
        mi('arrowDown', L().moveDown, () => movePartition(partition.id, 1), { disabled: partIndex >= state.partitions.length - 1 }),
        { sep: true }, mi('plus', L().newPartition, () => openNewPartDlg()),
        { sep: true }, mi('trash', L().deletePartition, () => deletePartition(partition.id), { danger: true }),
      ]);
    }

    const ensureLocateBtn = () => UI.syncPeerIconBtn(doc, doc, enabled, '[data-testid="sidebar-search-button"]', 'ag-prism-part-locate-btn', 'locate', 18, L().locateCurrent, () => locateActiveConversation(), true, ' agy-button agy-button-icon-lg');

    const clearLocate = () => {
      locateOpenTm = clrTm(locateOpenTm);
      if (locateCancel) { safe(locateCancel); locateCancel = null; }
      UI.flashLocateTarget(locateBox, null, after);
    };

    const flashLocate = (node) => {
      if (!destroyed && node) UI.flashLocateTarget(locateBox, node, after);
    };

    function locateActiveConversation(retried) {
      if (destroyed || !enabled || !doc) return { ok: false, reason: 'disabled' };
      const isRetry = retried === true;
      clearLocate();
      const listEl = qs(doc, SIDEBAR_SEL);
      if (ga(docEl(), 'data-ag-cs-sidebar-collapsed') === '1' || !listEl || !listEl.getBoundingClientRect?.().width) {
        if (isRetry) { showToast(L().locateEmpty); return { ok: false, reason: 'sidebar-collapsed' }; }
        const tog = qs(doc, '[data-testid="sidebar-toggle"]');
        if (tog) { safe(() => tog.click?.()); locateOpenTm = after(() => { locateOpenTm = 0; !destroyed && locateActiveConversation(true); }, 180); return { ok: true, openingSidebar: true }; }
      }
      const cid = host.getActiveCascadeId(), pid = host.getActiveProjectId();
      if (!listEl || (!cid && !pid)) { showToast(L().locateEmpty); return { ok: false, reason: 'empty' }; }
      const { projects } = host.readProjects(), projConvs = host.readConversationsByProject(projects, L().untitled);
      let proj = cid ? null : (projects.find((p) => p.id === pid) || null);
      if (cid) for (const p of projects) if ((projConvs.get(p.id) || []).some((c) => c.cascadeId === cid) && (!proj || (!getPartId(proj.id) && getPartId(p.id)))) proj = p;
      if (!proj && pid) proj = projects.find((p) => p.id === pid) || null;
      const part = proj && getPartId(proj.id) ? byId(getPartId(proj.id)) : null;
      if (proj && part) {
        let dirty = false, settle = false;
        for (let cur = part, g = 0; cur && g < 8; g++, cur = cur.parentId ? byId(cur.parentId) : null) if (cur.collapsed) { cur.collapsed = false; dirty = settle = true; }
        if (!isProjExpanded(proj.id)) { state.expandedProjects[proj.id] = true; dirty = settle = true; }
        if (cid && (projConvs.get(proj.id) || []).findIndex((c) => c.cascadeId === cid) >= UI.MAX_VISIBLE_CONVS) { showAllPids.add(proj.id); settle = true; }
        if (ga(qs(listEl, ROOT_SEL), 'data-ag-projects-collapsed') === '1' || qs(listEl, '[data-testid="section-header"][data-title="Projects"][data-collapsed="true"]')) {
          const expRes = host.locateNativeTarget(listEl, '', '', null, { sectionId: 'main-section-header' });
          locateCancel = expRes?.cancel || null;
          settle = true;
        }
        dirty && saveState();
        lastSig = ''; renderPartitions();
        const findRow = () => (cid && qs(listEl, `.ag-prism-part-conv-row[data-cascade-id="${cssEsc(cid)}"]`)) || qs(listEl, `.ag-prism-part-project[data-project-id="${cssEsc(proj.id)}"] .ag-prism-part-proj-btn`);
        const row = findRow();
        if (row) {
          flashLocate(row);
          if (settle) locateOpenTm = after(() => { locateOpenTm = 0; const r = !destroyed && findRow(); r && flashLocate(r); }, 240);
          return { ok: true, target: 'partition', projectId: proj.id, cascadeId: cid };
        }
      }
      if (locateCancel) { safe(locateCancel); locateCancel = null; }
      const res = host.locateNativeTarget(listEl, cid, proj?.id || pid || '', (el) => !destroyed && el && flashLocate(el));
      locateCancel = res?.cancel || null;
      if (!res?.found) { showToast(L().locateEmpty); return { ok: false, reason: 'not-found' }; }
      return { ok: true, target: 'native', projectId: proj?.id || '', cascadeId: cid };
    }

    const ensureAddBtn = (listEl) => UI.syncPeerIconBtn(doc, qs(listEl, '[data-testid="section-header"][data-title="Projects"]') || listEl, enabled, '[data-testid="sidebar-add-project-button"]', 'ag-prism-part-add-btn', 'partitionAdd', 15, L().newPartition, () => openNewPartDlg(), false, ' agy-button agy-button-icon-sm');

    const runConvAct = (promise, onOk) => Promise.resolve(promise).then((r) => {
      if (destroyed) return;
      if (r?.ok) { onOk?.(r); schedRender(false); }
      else showToast(L().actionFailed);
    });

    function startRename(conv, wrap) {
      const titleEl = doc && wrap && ga(wrap, 'data-editing') !== '1' && qs(wrap, '.ag-prism-part-conv-title');
      if (!titleEl) return;
      wrap.setAttribute('data-editing', '1'); editingCid = conv.cascadeId;
      const inp = Object.assign(mk('input', 'ag-pp-ci'), { type: 'text', maxLength: 200, value: conv.title || '' }), box = mk('div', 'ag-pp-ce', null, null, [inp]);
      ap(wrap, box);
      let done = false;
      const onBlur = () => finish(true), stop = (e) => e.stopPropagation();
      const finish = (commit) => {
        if (done) return;
        done = true; inp.removeEventListener('blur', onBlur);
        const next = String(inp.value || '').trim().slice(0, 200);
        rmNode(box); wrap.removeAttribute('data-editing'); editingCid = '';
        if (commit && next && next !== conv.title) { titleEl.textContent = next; titleEl.setAttribute('title', next); runConvAct(host.renameConversation(conv.cascadeId, next)); }
        else schedRender(false);
      };
      for (const ev of ['click', 'dblclick', 'pointerdown']) on(inp, ev, stop);
      on(inp, 'keydown', (e) => { stop(e); if (!e.isComposing && e.keyCode !== 229 && (e.key === 'Enter' || e.key === 'Escape')) { e.preventDefault(); finish(e.key === 'Enter'); } });
      on(inp, 'blur', onBlur);
      setTimeout(() => { if (!done) safe(() => { inp.focus?.(); inp.select?.(); }); }, 0);
    }

    function archiveConv(conv) {
      const l = L(), title = conv.title || l.untitled;
      return runConvAct(host.archiveConversation(conv.cascadeId), (r) => {
        if (!r.silent) showToast(fmt(l.archivedToast, title), { actionLabel: l.undo, onAction: () => runConvAct(host.unarchiveConversation(conv.cascadeId)) });
      });
    }

    function openDelDlg(title, name, confirmLabel, onConfirm) {
      closeDlg(); closePopups();
      if (!doc?.body) return;
      const l = L();
      dlgEl = UI.openConfirmDialog(doc, { title, message: fmt(l.delConvMsg, name), confirmLabel, cancelLabel: l.cancel, danger: true, onConfirm, onClose: closeDlg });
    }

    function openConvMenu(conv, proj, wrap, anchor) {
      if (!doc?.body || !conv) return;
      const l = L(), cid = conv.cascadeId, run = (fn) => () => runConvAct(fn()), sep = { sep: true };
      const cp = (t, msg) => () => { if (host.copyText(t)) showToast(msg); };
      const sp = (m) => () => { const r = host.splitConversation(cid, m, proj?.id); if (!r?.ok && r?.unsupported) showToast(l.splitErr); };
      const items = [
        mi(conv.pinned ? 'unpin' : 'pin', conv.pinned ? l.unpinConv : l.pinConv, run(() => host.togglePinConversation(cid, !conv.pinned, conv.conversationGroupId))),
        mi('unread', conv.unread ? l.markRead : l.markUnread, run(() => host.setConversationUnread(cid, !conv.unread))),
        mi('edit', l.renameConv, () => startRename(conv, wrap)),
        mi('archive', l.archiveConv, () => archiveConv(conv)), sep,
        mi('copy', l.copyTitle, cp(conv.title || '', l.copiedTitle)),
        mi('copy', l.copyId, cp(cid, l.copiedId)),
        mi('split', l.splitRight, sp('right')), mi('splitDown', l.splitDown, sp('down')),
        ...(conv.running ? [mi('stop', l.stopConv, run(() => host.stopConversation(cid)))] : []),
        sep, mi('trash', l.deleteConv, () => openDelDlg(l.delConvTitle, conv.title || l.untitled, l.deleteConv, () => runConvAct(host.deleteConversation(conv.cascadeId))), { danger: true }),
      ];
      openPopup(anchor, 'ag-prism-part-popup ag-pp-cm', items, wrap);
    }

    function renderPartitions() {
      if (destroyed || !doc || editingCid) return;
      ensureCss();
      ensureLocateBtn();
      const listEl = qs(doc, SIDEBAR_SEL);
      if (!listEl) { lastSig = ''; host.syncScrollMargin(null, null); syncHideCss(); return; }
      const listChanged = obsList !== listEl; obsList = listEl;
      ensureAddBtn(listEl);

      const curRoot = qs(listEl, ROOT_SEL);
      if (!enabled || !state.partitions.length) {
        lastSig = ''; rmNode(curRoot); UI.syncProjectsHeaderPeer(doc, listEl, -1); host.syncScrollMargin(null, null); syncHideCss(); return;
      }

      const { projects } = host.readProjects();
      let hasNewProj = false, added = [];
      for (const p of projects) if (!knownPids.has(p.id)) { knownPids.add(p.id); hasNewProj = true; added.push(p.id); }
      if (dnd?.a(added)) return;
      if (listChanged || hasNewProj) host.captureAllNativeProjectCallbacks();

      const lang = curLang(), labels = L(), projConvs = host.readConversationsByProject(projects, labels.untitled), activeCid = host.getActiveCascadeId();
      const partProjs = new Map(state.partitions.map((p) => [p.id, []]));
      let assignedCount = 0;
      for (const p of projects) { const partId = getPartId(p.id); if (partId && partProjs.has(partId)) { partProjs.get(partId).push(p); assignedCount++; } }
      UI.syncProjectsHeaderPeer(doc, listEl, Math.max(0, projects.length - assignedCount));
      dnd?.s(partProjs);

      const renderSig = HOST.buildPartitionsRenderSig({ enabled, lang, nowLabel: labels.now, state, activeCid, projects, projectsByPart: partProjs, convsByProject: projConvs, showAllConvsFor: showAllPids, maxVisibleConvs: UI.MAX_VISIBLE_CONVS, formatRelativeTime: UI.formatRelativeTime });
      if (curRoot && curRoot.isConnected && renderSig === lastSig) { if (dnd) dnd.m(listEl, curRoot); host.syncScrollMargin(listEl, curRoot); syncHideCss(); return; }

      const openConv = (cid) => { host.navigateToConversation(cid); setTimeout(() => schedRender(false), 60); };
      const toggleAll = (pid, cur) => { cur ? showAllPids.delete(pid) : showAllPids.add(pid); schedRender(false); };
      const rootEl = curRoot || markOwned(mk('div', 'ag-prism-partitions-root', null, { 'data-ag-prism-partitions': '1' }));
      const items = state.partitions.map((part, pi) => {
        const pList = partProjs.get(part.id) || [], collapsed = !!part.collapsed;
        const toggleBtn = mk('button', 'ag-prism-part-sec-toggle', null, { 'aria-expanded': collapsed ? 'false' : 'true' }, [
          mk('span', 'ag-prism-part-sec-icon', null, null, [makeIcon(doc, 'partition', 14)]),
          mk('span', 'ag-prism-part-sec-title', part.name),
          mk('span', 'ag-prism-part-sec-count', String(pList.length)),
          mk('span', 'ag-prism-part-sec-chev', null, null, [makeIcon(doc, 'chevronRight', 13)]),
        ]);
        onClk(toggleBtn, () => togglePartitionCollapsed(part.id));
        const headRow = mk('div', 'ag-prism-part-sec-head', null, { 'data-ag-part-header': '1' }, [
          toggleBtn,
          mk('div', 'ag-prism-part-sec-actions', null, null, [makeIconBtn(doc, 'moreVert', 14, labels.partitionOptions, (b) => openPartMenu(part, pi, b))]),
        ]);
        const bodyInner = mk('div', 'ag-prism-part-grid-inner');
        if (!pList.length) ap(bodyInner, mk('div', 'ag-prism-part-empty', labels.emptyProjects));
        else for (const proj of pList) {
          const pid = proj.id;
          ap(bodyInner, UI.buildProjectBranch(doc, {
            proj, convs: projConvs.get(pid) || [], expanded: isProjExpanded(pid), activeCid,
            showAll: showAllPids.has(pid), labels, onToggleExpand: toggleProjectExpanded,
            onProjectOptions: openProjMenu, onNewConv: host.navigateToNewConversation,
            onOpenConv: openConv, onToggleShowAll: toggleAll,
            onConvArchive: archiveConv, onConvContextMenu: openConvMenu, onConvDblClick: startRename,
          }));
        }
        return mk('div', 'ag-prism-part-section', null, { 'data-part-id': part.id, 'data-collapsed': collapsed ? 'true' : 'false' }, [
          headRow, mk('div', 'ag-prism-part-grid', null, { 'data-collapsed': collapsed ? '1' : '0' }, [bodyInner]),
        ]);
      });

      if (isFn(rootEl.replaceChildren)) rootEl.replaceChildren(...items);
      else { while (rootEl.firstChild) rootEl.removeChild(rootEl.firstChild); ap(rootEl, ...items); }
      if (dnd) dnd.m(listEl, rootEl);
      else if (!curRoot) {
        if (listEl.firstChild && isFn(listEl.insertBefore)) listEl.insertBefore(rootEl, listEl.firstChild);
        else ap(listEl, rootEl);
      }
      lastSig = renderSig; host.syncScrollMargin(listEl, rootEl); syncHideCss();
    }

    let renderRafIsTimer = false, vtResumeOff = null, lastVtCycle = null, lastVtAt = -1;
    const VT_RESUME_EVENTS = ['ag-theme:vt-resume', 'ag-br:vt-resume'];
    function clrVtWait() { if (vtResumeOff) { safe(vtResumeOff); vtResumeOff = null; } }
    function cxlRaf() {
      clrVtWait();
      if (!renderRaf) return;
      const id = renderRaf, isT = renderRafIsTimer; renderRaf = 0; renderRafIsTimer = false;
      if (isT) safe(() => clearTimeout(id));
      else safe(() => (isFn(win?.cancelAnimationFrame) ? win.cancelAnimationFrame(id) : cancelAnimationFrame(id)));
    }
    const isVtBusy = () => {
      const h = docEl();
      return Boolean(
        h?.classList?.contains?.('ag-th-sw') ||
        ga(h, 'data-ag-theme-vt-freeze') === '1' ||
        ga(h, 'data-ag-br-vt-freeze') === '1'
      );
    };
    const isDupVtResume = (ev) => {
      const cid = ev?.detail?.cycleId;
      const now = Date.now();
      if (cid !== undefined && cid !== null && cid === lastVtCycle && lastVtAt >= 0 && now - lastVtAt < 50) return true;
      if ((cid === undefined || cid === null) && lastVtAt >= 0 && now - lastVtAt < 50) return true;
      lastVtCycle = cid !== undefined && cid !== null ? cid : null;
      lastVtAt = now;
      return false;
    };
    function schedRender(immediate = false) {
      if (destroyed) return;
      if (immediate) { cxlRaf(); safe(renderPartitions); return; }
      if (renderRaf) return;
      const bus = getDomBus(win), vt = isVtBusy();
      if (vt || bus?.isTransitionGuarded?.()) {
        let fired = false;
        const wake = (ev) => {
          if (fired) return;
          if (ev && isDupVtResume(ev)) return;
          fired = true;
          cxlRaf();
          if (!destroyed) schedRender(false);
        };
        if (vt && isFn(doc?.addEventListener)) {
          for (const evName of VT_RESUME_EVENTS) doc.addEventListener(evName, wake);
          vtResumeOff = () => { for (const evName of VT_RESUME_EVENTS) doc.removeEventListener?.(evName, wake); };
        }
        renderRafIsTimer = true; renderRaf = after(() => wake(null), vt ? 900 : 200);
        return;
      }
      let ran = 0;
      const raf = win?.requestAnimationFrame || ((fn) => setTimeout(fn, 16));
      renderRafIsTimer = !win?.requestAnimationFrame;
      renderRaf = raf(() => { ran = 1; renderRaf = 0; renderRafIsTimer = false; if (!destroyed) safe(renderPartitions); });
      if (ran) { renderRaf = 0; renderRafIsTimer = false; }
    }

    function recordProjectTriggerFromEvent(target) {
      const btn = target?.closest?.('button[aria-haspopup="menu"]'), dropRow = btn?.closest?.('[data-sidebar-section-drop-id]');
      const projectId = ga(dropRow, 'data-sidebar-section-drop-id') || '';
      if (!projectId || projectId === 'main-section-header' || projectId === 'standalone') return;
      const ph = qs(dropRow, '[data-testid="project-header"]');
      if (!ph) return;
      host.captureCallbacksFromRow(projectId, dropRow);
      trig = { projectId, projectName: ga(ph, 'data-project-label') || ph.textContent?.trim() || '', triggerId: btn.id || '', ts: Date.now() };
    }

    const isWantMenu = () => !!(trig && Date.now() - trig.ts < 2000);
    const SB_WATCH_SEL = SIDEBAR_SEL + ',[data-testid="sidebar-search-button"]';
    const missRoot = (m) => obsList && m?.target === obsList && state.partitions.length > 0 && !qs(obsList, ROOT_SEL);
    function scanAdded(added, wantMenu, inject) {
      let needSb = false;
      for (const n of added || []) {
        if (!n || n.nodeType !== 1 || isOwned(n)) continue;
        if (wantMenu && (n.matches?.('[role="menu"], .agy-overlay') || qs(n, '[role="menu"], .agy-overlay'))) { if (!inject) return true; tryInjectIntoNativeMenu(n); }
        if (n.matches?.(SB_WATCH_SEL) || qs(n, SB_WATCH_SEL)) { if (!inject) return true; needSb = true; }
      }
      return needSb;
    }

    function onDomMut(mutations) {
      if (destroyed || !enabled) return;
      if (natEl && natEl.isConnected === false) { natEl = null; closeSub(); }
      let needSb = false;
      const wantMenu = isWantMenu();
      for (const m of mutations || []) if (m?.type === 'childList' && (scanAdded(m.addedNodes, wantMenu, true) || missRoot(m))) needSb = true;
      if (needSb) schedRender(false);
    }

    let winBlurred = false;
    const isPollPaused = () => !!(destroyed || !enabled || doc?.hidden || winBlurred || ga(docEl(), 'data-ag-cs-win-blur') === '1');
    const stopPoll = () => { if (pollTm) { (win?.clearInterval || clearInterval)(pollTm); pollTm = 0; } };
    function pollTick() {
      if (isPollPaused()) { stopPoll(); return; }
      if (obsList?.isConnected && (!state.partitions.length || qs(obsList, ROOT_SEL))) return;
      const listEl = qs(doc, SIDEBAR_SEL);
      if (listEl && (obsList !== listEl || (state.partitions.length && !qs(listEl, ROOT_SEL)))) schedRender(false);
    }
    function startPoll() {
      if (isPollPaused()) { stopPoll(); return; }
      if (!pollTm) { pollTm = (win?.setInterval || setInterval)(pollTick, 8500); pollTm?.unref?.(); }
    }

    function init() {
      if (!doc || !win) return;
      if (opts.hasPersistedState && isObj(opts.initialState)) { state = normalizePartitionsState(opts.initialState); saveLs(); }
      else state = loadState();
      if (!enabled) return;

      const onPtr = (e) => {
        if (destroyed || !enabled) return;
        const target = e.target;
        recordProjectTriggerFromEvent(target);
        if (menuEl && !menuEl.contains?.(target) && (!subEl || !subEl.contains?.(target))) closeMenu();
        if (subEl && !subEl.contains?.(target) && !target?.closest?.('.ag-prism-part-menu-item')) closeSub();
      };
      const onKey = (e) => {
        if (destroyed || !enabled) return;
        if (e.key === 'Escape') { if (dlgEl) closeDlg(); else if (subEl) closeSub(); else if (menuEl) closeMenu(); return; }
        if (e.key === 'Enter' || e.key === ' ') recordProjectTriggerFromEvent(e.target);
      };
      const onStorage = (e) => { if (!destroyed && e?.key === STORAGE_KEY) { state = loadState(); schedRender(true); } };
      const onPop = () => { if (!destroyed && enabled) schedRender(false); };
      const onVis = (ev) => {
        if (ev?.type === 'blur') { winBlurred = true; stopPoll(); return; }
        if (ev?.type === 'focus') winBlurred = false;
        if (isPollPaused()) { stopPoll(); return; }
        if (!pollTm) { startPoll(); pollTick(); }
      };

      for (const [t, ev, fn, cap] of [[doc,'pointerdown',onPtr,true],[doc,'keydown',onKey,true],[doc,'visibilitychange',onVis],[win,'storage',onStorage],[win,'popstate',onPop],[win,'focus',onVis],[win,'blur',onVis]]) { on(t, ev, fn, cap); cleanups.push(() => t.removeEventListener?.(ev, fn, cap)); }

      const domBus = getDomBus(win, 1);
      if (domBus && isFn(domBus.subscribe)) {
        domBusUnsub = domBus.subscribe('project-partitions', onDomMut, {
          doc, win, priority: 'normal', observeOptions: { childList: true, subtree: true },
          filter: (m) => !destroyed && enabled && m?.type === 'childList' && ((natEl && natEl.isConnected === false) || missRoot(m) || scanAdded(m.addedNodes, isWantMenu(), false)),
        });
      } else {
        const MO = win.MutationObserver || G.MutationObserver;
        if (isFn(MO) && doc.body) { bodyMo = new MO(onDomMut); bodyMo.observe(doc.body, { childList: true, subtree: true }); }
      }

      dnd = (opts.dnd || win?.__agPrismPartitionsDnd || G.__agPrismPartitionsDnd)?.attach?.(win, doc, curLang, () => state, () => host.readProjects().projects, normKey, commitState, assignProjectToPartition, showToast, (lEl, rEl) => { host.syncScrollMargin(lEl, rEl); }) || null;
      ensureLocateBtn(); startPoll(); schedRender(true); requestDiskLoad();
    }

    function sync(nextCfg) {
      if (destroyed) return;
      const cfgObj = isObj(nextCfg) ? nextCfg : {};
      if (isStr(cfgObj.language)) cfgLang = cfgObj.language !== 'auto' ? cfgObj.language : '';
      enabled = cfgObj.projectPartitions === 'on' || cfgObj.projectPartitions === true;
      if (!enabled) { destroy(); return; }
      startPoll(); schedRender(true);
    }

    function destroy() {
      if (destroyed) return;
      destroyed = true; enabled = winBlurred = false; editingCid = lastSig = lastHideSig = '';
      knownPids.clear(); cxlRaf(); clearLocate();
      if (dnd) { safe(dnd.e); dnd = null; }
      stopPoll(); clrToastTms(); diskTm = clrTm(diskTm); clrSubTm(); closePopups(); closeDlg(); rmNode(toastEl);
      safe(domBusUnsub); domBusUnsub = null;
      safe(() => bodyMo?.disconnect()); bodyMo = null;
      host.syncScrollMargin(null, null); host.dispose();
      while (cleanups.length) safe(cleanups.pop());
      ra(docEl(), ROOT_ATTR);
      for (const id of [STYLE_ID, HIDE_STYLE_ID]) rmNode(doc?.getElementById?.(id));
      for (const n of qsa(doc, '[data-ag-pp-peer-header]')) ra(n, 'data-ag-pp-peer-header');
      for (const n of qsa(doc, '.ag-prism-partitions-root,.ag-prism-part-add-btn,.ag-prism-part-locate-btn,.ag-pp-nat-icon,.ag-pp-nat-count,.ag-prism-part-menu-item,.ag-prism-part-menu-sep,.ag-prism-part-popup,.ag-prism-part-dialog-backdrop,.ag-prism-part-toast')) rmNode(n);
    }

    init();

    return {
      sync, destroy, createPartition, renamePartition, deletePartition, movePartition, assignProjectToPartition,
      togglePartitionCollapsed, toggleProjectExpanded, tryInjectIntoNativeMenu, recordProjectTriggerFromEvent,
      renderPartitions, applyPersistedState, requestDiskLoad, locateActiveConversation,
      getState: () => JSON.parse(JSON.stringify(state)),
      getStatus: () => ({ status: destroyed ? 'destroyed' : enabled ? 'active' : 'off', mode: enabled ? 'on' : 'off', partitionCount: state.partitions.length, assignedCount: Object.keys(state.projectToPartition).length }),
      ...dnd?.api,
    };
  }

  function mountProjectPartitions(opts = {}) {
    const win = opts.root || G.window || G;
    if (isFn(win.__agPrismProjectPartitions?.destroy)) safe(() => win.__agPrismProjectPartitions.destroy());
    return (win.__agPrismProjectPartitions = createProjectPartitionsController(opts));
  }

  const factoryApi = {
    PARTITIONS_CSS: UI.PARTITIONS_CSS, I18N, resolveLang, STORAGE_KEY, STYLE_ID, HIDE_STYLE_ID, ROOT_ATTR,
    normalizeUriKey: HOST.normalizeUriKey, parseTsMs: HOST.parseTsMs, createProjectPartitionsController, mountProjectPartitions,
  };
  G.__agPrismProjectPartitionsFactory = factoryApi;
  if (typeof window !== 'undefined') window.__agPrismProjectPartitionsFactory = factoryApi;
  if (typeof module === 'object' && module.exports) module.exports = factoryApi;
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : null);
