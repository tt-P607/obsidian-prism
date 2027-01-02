// Sidebar Studio Channel 3 module: 10-list-renderer.js
(function (root) {
  'use strict';
  const W = root || (typeof window !== 'undefined' ? window : globalThis);
  const parts = (W.__agPrismSidebarParts = W.__agPrismSidebarParts || Object.create(null));
  parts.registerListRenderer = function registerListRenderer(ctx) {
    const { S, F, host, selectedBatchIds, el, clearNode, makeMonoSvg, runGuarded } = ctx;
    function bucketChatTimeGroup(item, nowMs) {
      if (item.pinned) return 'pinned';
      const ts = Number(item.updatedAt) || 0;
      if (ts <= 0) return 'earlier';
      const now = new Date(nowMs);
      const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
      const startYesterday = startToday - 86400000;
      const start7d = startToday - 6 * 86400000;
      if (ts >= startToday) return 'today';
      if (ts >= startYesterday) return 'yesterday';
      if (ts >= start7d) return 'week';
      return 'earlier';
    }

    function bindChatDropZone(targetEl, onDropCid) {
      targetEl.classList.add('ag-prism-sb-dropzone');
      targetEl.addEventListener('dragover', (e) => {
        if (!S.draggingCid) return;
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
        targetEl.setAttribute('data-drop-active', '1');
      });
      targetEl.addEventListener('dragleave', (e) => {
        if (!e.relatedTarget || !targetEl.contains(e.relatedTarget)) {
          targetEl.removeAttribute('data-drop-active');
        }
      });
      targetEl.addEventListener('drop', (e) => {
        targetEl.removeAttribute('data-drop-active');
        if (!S.draggingCid) return;
        e.preventDefault();
        e.stopPropagation();
        const cid = S.draggingCid;
        S.draggingCid = null;
        onDropCid(cid);
      });
    }

    function updateBatchBarUi() {
      if (!host.chatPaneRefs || !host.chatPaneRefs.batchBar) return;
      const refs = host.chatPaneRefs;
      refs.batchBar.style.display = S.multiSelectMode ? 'flex' : 'none';
      const n = selectedBatchIds.size;
      refs.batchCountLbl.textContent = F.T('batchSelected', n);
      refs.bMove.disabled = n === 0;
      refs.bArch.disabled = n === 0;
      refs.bDel.disabled = n === 0;
    }

    function resolveRowState(item) {
      const cid = item?.cascadeId || '', cat = cid ? F.catalogByCid.get(cid) : null, bridge = F.getConvBridge();
      let br = null;
      if (cid && typeof bridge?.get === 'function') { try { br = bridge.get(cid); } catch {} }
      const useBr = Boolean(br && (F.catalogByCid.has(cid) || (br.state && br.state !== 'idle')));
      const status = useBr ? (br.waiting ? 'blocked' : br.error ? 'error' : br.running ? 'running' : 'idle') : (item?.status && item.status !== 'idle' ? item.status : (cat?.status || item?.status || 'idle'));
      const waitingKind = useBr ? (br.waiting ? (br.waitingKind || 'approval') : '') : (status === 'blocked' ? (item?.waitingKind || cat?.waitingKind || 'approval') : '');
      const unread = Boolean(item?.unread || cat?.unread || (useBr && br.unread));
      const convState = (useBr && br.state) || item?.convState || (status === 'blocked' ? (waitingKind || 'approval') : status === 'error' ? 'error' : status === 'running' ? 'running' : unread ? 'unread' : 'idle');
      return { status, waitingKind, unread, convState };
    }

    function renderChatSessionRow(item, isActive) {
      const rowWrap = el('div', 'ag-prism-sb-row-wrap');
      const btn = el('button', 'ag-prism-sb-row');
      btn.type = 'button';
      btn.setAttribute('data-cascade-id', item.cascadeId);
      btn.setAttribute('data-active', isActive ? '1' : '0');
      if (item.archived) btn.setAttribute('data-archived', '1');
      const rs = resolveRowState(item);
      btn.setAttribute('data-ag-conv-state', rs.convState);
      if (rs.waitingKind) btn.setAttribute('data-ag-conv-waiting-kind', rs.waitingKind);

      const canBatch = S.multiSelectMode && !item.archived;
      if (canBatch) {
        const checked = selectedBatchIds.has(item.cascadeId);
        const ck = el('span', 'ag-prism-sb-check');
        ck.setAttribute('data-checked', checked ? '1' : '0');
        if (checked) ck.appendChild(makeMonoSvg('check', 10.5));
        btn.appendChild(ck);
      } else if (item.pinned) {
        const pm = el('span', 'ag-prism-sb-pin-mark');
        pm.appendChild(makeMonoSvg('pin', 11));
        btn.appendChild(pm);
      }

      btn.appendChild(el('span', 'ag-prism-sb-row-title', item.title || item.cascadeId));
      if (rs.status === 'running') {
        btn.appendChild(el('span', 'ag-prism-sb-spin'));
      } else if (rs.status === 'blocked') {
        const wb = el('span', rs.waitingKind === 'question' ? 'ag-prism-sb-amber ag-prism-sb-q' : 'ag-prism-sb-amber', rs.waitingKind === 'question' ? '?' : '');
        wb.setAttribute('data-kind', rs.waitingKind || 'approval');
        btn.appendChild(wb);
      } else if (rs.status === 'error') {
        btn.appendChild(el('span', 'ag-prism-sb-err'));
      } else if (rs.unread) {
        btn.appendChild(el('span', 'ag-prism-sb-unread'));
      }

      if (!S.multiSelectMode && !item.archived && item.placement?.kind === 'knowledge') {
        btn.draggable = true;
        btn.addEventListener('dragstart', (e) => {
          S.draggingCid = item.cascadeId;
          btn.setAttribute('data-dragging', '1');
          if (e.dataTransfer) {
            e.dataTransfer.effectAllowed = 'move';
            try { e.dataTransfer.setData('text/x-ag-prism-chat-cid', item.cascadeId); } catch {}
          }
          if (host.chatPaneRefs && host.chatPaneRefs.pinDropEl) {
            host.chatPaneRefs.pinDropEl.style.display = 'flex';
          }
        });
        btn.addEventListener('dragend', () => {
          S.draggingCid = null;
          btn.removeAttribute('data-dragging');
          if (host.chatPaneRefs && host.chatPaneRefs.pinDropEl) {
            host.chatPaneRefs.pinDropEl.style.display = 'none';
          }
        });
      }

      btn.addEventListener('click', () => {
        if (canBatch) {
          if (selectedBatchIds.has(item.cascadeId)) selectedBatchIds.delete(item.cascadeId);
          else selectedBatchIds.add(item.cascadeId);
          renderChatSidebarList();
          return;
        }
        const view = `/c/${encodeURIComponent(item.cascadeId)}`;
        void F.callDaemonRpc('navigate', { mode: 'chat', view, navRev: S.snapshot.navRev });
        F.navigateHostRoute(view);
      });
      btn.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        e.stopPropagation();
        F.openChatSessionMenu(item, btn);
      });

      const acts = el('div', 'ag-prism-sb-row-actions');
      if (!S.multiSelectMode) {
        const moreBtn = el('button', 'ag-prism-sb-act-btn');
        moreBtn.type = 'button';
        moreBtn.title = F.T('moreActions');
        moreBtn.appendChild(makeMonoSvg('more', 13));
        moreBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          F.openChatSessionMenu(item, moreBtn);
        });
        acts.appendChild(moreBtn);
      }

      rowWrap.appendChild(btn);
      rowWrap.appendChild(acts);
      return rowWrap;
    }

    function buildChatListRenderSig(activeCid, q, proj, dayKey) {
      const fmtItem = (it) => {
        const rs = resolveRowState(it);
        return `${it.cascadeId}|${it.title || ''}|${rs.status}|${rs.waitingKind}|${rs.convState}|${it.statusStartedAt || 0}|${it.pinned ? 1 : 0}|${it.archived ? 1 : 0}|${rs.unread ? 1 : 0}|${it.updatedAt || 0}|${it.workspace || ''}|${it.workspacePath || ''}`;
      };
      const selIds = S.multiSelectMode ? [...selectedBatchIds].sort().join(',') : '';
      const kRootSig = (proj.knowledge.rootItems || []).map(fmtItem).join(';');
      const kFoldersSig = (proj.knowledge.folders || [])
        .map((f) => `${f.id}|${f.name || ''}|${f.collapsed ? 1 : 0}:${(f.items || []).map(fmtItem).join(',')}`)
        .join(';');
      const sProjSig = (proj.spark.projects || [])
        .map((p) => `${p.id}|${p.name || ''}|${p.collapsed ? 1 : 0}|${p.sharedWithCode ? 1 : 0}:${(p.items || []).map(fmtItem).join(',')}`)
        .join(';');
      const archCount = Number(proj.archived?.totalCount ?? 0);
      const archSig = ((proj.archived && proj.archived.items) || []).map(fmtItem).join(';');
      return `${F.getCurrentLang()}#${dayKey}#${activeCid}#${q}#${S.multiSelectMode ? 1 : 0}#${selIds}#${S.inlineFolderOpen ? 1 : 0}#${S.inlineBoxOpen ? 1 : 0}#${S.archivedOpen ? 1 : 0}#${S.draggingCid || ''}#${kRootSig}#${kFoldersSig}#${sProjSig}#${archCount}:${archSig}`;
    }

    function renderChatSidebarList() {
      if (!host.chatPaneRefs || !S.snapshot || S.snapshot.activeMode !== 'chat') return;
      const activeEl = document.activeElement;
      if (activeEl && activeEl.classList && activeEl.classList.contains('ag-prism-sb-inline-input')) {
        return;
      }

      runGuarded(() => {
        const list = host.chatPaneRefs.list;
        const q = S.searchQuery.trim().toLowerCase();
        const activeView = S.snapshot.currentView || '/';
        const activeMatch = activeView.match(/^\/c\/([^/?#]+)/);
        const activeCid = activeMatch ? decodeURIComponent(activeMatch[1]) : '';
        const proj = S.snapshot.chatSidebar || { knowledge: { rootItems: [], folders: [] }, spark: { projects: [] }, archived: { items: [], totalCount: 0 } };
        const nowDate = new Date();
        const dayKey = `${nowDate.getFullYear()}-${nowDate.getMonth()}-${nowDate.getDate()}`;
        const renderSig = buildChatListRenderSig(activeCid, q, proj, dayKey);
        if (renderSig === S.lastChatListRenderSig && list.childElementCount > 0) {
          updateBatchBarUi();
          return;
        }
        S.lastChatListRenderSig = renderSig;

        const prevScrollTop = typeof list.scrollTop === 'number' ? list.scrollTop : 0;
        clearNode(list);
        updateBatchBarUi();

        const kTotal =
          (proj.knowledge.rootItems ? proj.knowledge.rootItems.length : 0) +
          (proj.knowledge.folders || []).reduce((acc, f) => acc + (f.items ? f.items.length : 0), 0);

        const kSec = el('div', 'ag-prism-sb-sec');
        const kLead = el('span', 'ag-prism-sb-sec-lead');
        kLead.appendChild(makeMonoSvg('sparkle', 12));
        kLead.appendChild(el('span', '', 'Pure'));
        kSec.appendChild(kLead);
        const kRight = el('span', 'ag-prism-sb-sec-right');
        kRight.appendChild(el('span', 'ag-prism-sb-cnt', String(kTotal)));
        const addF = el('button', 'ag-prism-sb-icon-btn');
        addF.type = 'button';
        addF.title = F.T('newSubfolder');
        addF.appendChild(makeMonoSvg('plus', 12));
        addF.addEventListener('click', () => {
          S.inlineFolderOpen = !S.inlineFolderOpen;
          renderChatSidebarList();
        });
        kRight.appendChild(addF);
        kSec.appendChild(kRight);
        bindChatDropZone(kSec, (cid) => {
          void F.callDaemonRpc('move-chat-session', { cascadeId: cid, placement: { kind: 'knowledge', folderId: null } });
          F.showToast(F.T('movedToPure'));
        });
        list.appendChild(kSec);



        const pinDropEl = el('div', 'ag-prism-sb-pin-drop');
        pinDropEl.style.display = S.draggingCid ? 'flex' : 'none';
        pinDropEl.appendChild(makeMonoSvg('pin', 11));
        pinDropEl.appendChild(el('span', '', F.T('dropToPin')));
        bindChatDropZone(pinDropEl, (cid) => {
          void F.callDaemonRpc('pin-chat-session', { cascadeId: cid, pinned: true });
          F.showToast(F.T('pinnedToast'));
        });
        host.chatPaneRefs.pinDropEl = pinDropEl;
        list.appendChild(pinDropEl);

        if (S.inlineFolderOpen) {
          const box = el('div', 'ag-prism-sb-inline-box');
          const inp = el('input', 'ag-prism-sb-inline-input');
          inp.type = 'text';
          inp.placeholder = F.T('newFolderPh');
          inp.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' && inp.value.trim()) {
              S.inlineFolderOpen = false;
              void F.callDaemonRpc('create-knowledge-folder', { name: inp.value.trim() });
            } else if (e.key === 'Escape') {
              S.inlineFolderOpen = false;
              renderChatSidebarList();
            }
          });
          box.appendChild(inp);
          list.appendChild(box);
          setTimeout(() => { if (typeof inp.focus === 'function') inp.focus(); }, 10);
        }

        const kRoot = (proj.knowledge.rootItems || []).filter((it) => !q || (it.title || '').toLowerCase().includes(q));
        if (kRoot.length > 0) {
          const nowMs = Date.now();
          const groupMeta = [
            { key: 'pinned', label: F.T('grpPinned') },
            { key: 'today', label: F.T('grpToday') },
            { key: 'yesterday', label: F.T('grpYesterday') },
            { key: 'week', label: F.T('grpWeek') },
            { key: 'earlier', label: F.T('grpEarlier') },
          ];
          const buckets = { pinned: [], today: [], yesterday: [], week: [], earlier: [] };
          for (let i = 0; i < kRoot.length; i++) {
            const gKey = bucketChatTimeGroup(kRoot[i], nowMs);
            buckets[gKey].push(kRoot[i]);
          }
          for (let gi = 0; gi < groupMeta.length; gi++) {
            const gm = groupMeta[gi];
            const items = buckets[gm.key];
            if (!items || items.length === 0) continue;
            const lbl = el('div', 'ag-prism-sb-time-lbl', gm.label);
            lbl.setAttribute('data-time-group', gm.key);
            if (gm.key === 'pinned') {
              bindChatDropZone(lbl, (cid) => {
                void F.callDaemonRpc('pin-chat-session', { cascadeId: cid, pinned: true });
                F.showToast(F.T('pinnedToast'));
              });
            }
            list.appendChild(lbl);
            for (let j = 0; j < items.length; j++) {
              list.appendChild(renderChatSessionRow(items[j], items[j].cascadeId === activeCid));
            }
          }
        }

        const kFolders = proj.knowledge.folders || [];
        for (let i = 0; i < kFolders.length; i++) {
          const f = kFolders[i];
          const fItems = (f.items || []).filter((it) => !q || (it.title || '').toLowerCase().includes(q));
          const gw = el('div', 'ag-prism-sb-group-wrap');
          bindChatDropZone(gw, (cid) => {
            void F.callDaemonRpc('move-chat-session', { cascadeId: cid, placement: { kind: 'knowledge', folderId: f.id } });
            F.showToast(F.T('movedToFolder', f.name));
          });
          const gh = el('button', 'ag-prism-sb-group-head');
          gh.type = 'button';
          gh.setAttribute('data-collapsed', f.collapsed ? '1' : '0');
          const ch = el('span', 'ag-prism-sb-chev');
          ch.appendChild(makeMonoSvg('chevron', 11));
          gh.appendChild(ch);
          gh.appendChild(makeMonoSvg('folder', 12.5));
          gh.appendChild(el('span', 'ag-prism-sb-row-title', f.name));
          gh.appendChild(el('span', 'ag-prism-sb-cnt', String(fItems.length)));

          const fGrid = el('div', 'ag-prism-sb-folder-grid');
          fGrid.setAttribute('data-collapsed', f.collapsed ? '1' : '0');
          const fOver = el('div', 'ag-prism-sb-folder-over');
          for (let j = 0; j < fItems.length; j++) {
            fOver.appendChild(renderChatSessionRow(fItems[j], fItems[j].cascadeId === activeCid));
          }
          fGrid.appendChild(fOver);

          gh.addEventListener('click', () => {
            const nextCollapsed = !f.collapsed;
            S.lastChatListRenderSig = '';
            gh.setAttribute('data-collapsed', nextCollapsed ? '1' : '0');
            fGrid.setAttribute('data-collapsed', nextCollapsed ? '1' : '0');
            void F.callDaemonRpc('set-knowledge-folder-collapsed', { folderId: f.id, collapsed: nextCollapsed });
          });
          gh.addEventListener('contextmenu', (e) => {
            e.preventDefault();
            e.stopPropagation();
            F.openKnowledgeFolderMenu(f, gh);
          });

          const fActs = el('div', 'ag-prism-sb-row-actions');
          const fNew = el('button', 'ag-prism-sb-act-btn');
          fNew.type = 'button';
          fNew.title = F.T('newChatInFolder');
          fNew.appendChild(makeMonoSvg('plus', 12));
          fNew.addEventListener('click', (e) => {
            e.stopPropagation();
            F.openNewChatDraft({ kind: 'knowledge', folderId: f.id, sparkProjectId: null });
          });
          const fMore = el('button', 'ag-prism-sb-act-btn');
          fMore.type = 'button';
          fMore.title = F.T('folderActions');
          fMore.appendChild(makeMonoSvg('more', 13));
          fMore.addEventListener('click', (e) => {
            e.stopPropagation();
            F.openKnowledgeFolderMenu(f, fMore);
          });
          fActs.appendChild(fNew);
          fActs.appendChild(fMore);

          gw.appendChild(gh);
          gw.appendChild(fActs);
          list.appendChild(gw);
          list.appendChild(fGrid);
        }
        if (kRoot.length === 0 && kFolders.length === 0) {
          list.appendChild(el('div', 'ag-prism-sb-empty', F.T('emptyChats')));
        }

        const sProjects = proj.spark.projects || [];
        const sSec = el('div', 'ag-prism-sb-sec');
        const sLead = el('span', 'ag-prism-sb-sec-lead');
        sLead.appendChild(makeMonoSvg('box', 12));
        sLead.appendChild(el('span', '', 'Spark'));
        sSec.appendChild(sLead);
        const sRight = el('span', 'ag-prism-sb-sec-right');
        sRight.appendChild(el('span', 'ag-prism-sb-cnt', String(sProjects.length)));
        const addBox = el('button', 'ag-prism-sb-icon-btn');
        addBox.type = 'button';
        addBox.title = F.T('newWorkFolder');
        addBox.appendChild(makeMonoSvg('plus', 12));
        addBox.addEventListener('click', () => {
          S.inlineBoxOpen = !S.inlineBoxOpen;
          renderChatSidebarList();
        });
        sRight.appendChild(addBox);
        sSec.appendChild(sRight);
        list.appendChild(sSec);

        if (S.inlineBoxOpen) {
          const box = el('div', 'ag-prism-sb-inline-box');
          const inp = el('input', 'ag-prism-sb-inline-input');
          inp.type = 'text';
          inp.placeholder = F.T('newWorkFolderPh');
          inp.addEventListener('keydown', async (e) => {
            if (e.key === 'Enter' && inp.value.trim()) {
              const nm = inp.value.trim();
              S.inlineBoxOpen = false;
              const created = await F.callDaemonRpc('create-spark-box', { name: nm });
              if (created && created.ok && created.result && created.result.selectionToken) {
                await F.callDaemonRpc('select-spark-project', {
                  selectionToken: created.result.selectionToken,
                  navRev: S.snapshot.navRev,
                  draftRev: S.snapshot.draftRev,
                });
              }
            } else if (e.key === 'Escape') {
              S.inlineBoxOpen = false;
              renderChatSidebarList();
            }
          });
          box.appendChild(inp);
          list.appendChild(box);
          setTimeout(() => { if (typeof inp.focus === 'function') inp.focus(); }, 10);
        }

        if (sProjects.length === 0) {
          list.appendChild(el('div', 'ag-prism-sb-empty', F.T('sparkEmptyHint')));
        } else {
          for (let i = 0; i < sProjects.length; i++) {
            const p = sProjects[i];
            const pItems = (p.items || []).filter((it) => !q || (it.title || '').toLowerCase().includes(q));
            const gw = el('div', 'ag-prism-sb-group-wrap');
            const gh = el('button', 'ag-prism-sb-group-head');
            gh.type = 'button';
            gh.setAttribute('data-collapsed', p.collapsed ? '1' : '0');
            const ch = el('span', 'ag-prism-sb-chev');
            ch.appendChild(makeMonoSvg('chevron', 11));
            gh.appendChild(ch);
            gh.appendChild(makeMonoSvg('folder', 12.5));
            gh.appendChild(el('span', 'ag-prism-sb-row-title', p.name));
            if (p.sharedWithCode) gh.appendChild(el('span', 'ag-prism-sb-row-tag', F.T('tagShared')));
            gh.appendChild(el('span', 'ag-prism-sb-cnt', String(pItems.length)));

            const pGrid = el('div', 'ag-prism-sb-folder-grid');
            pGrid.setAttribute('data-collapsed', p.collapsed ? '1' : '0');
            const pOver = el('div', 'ag-prism-sb-folder-over');
            for (let j = 0; j < pItems.length; j++) {
              pOver.appendChild(renderChatSessionRow(pItems[j], pItems[j].cascadeId === activeCid));
            }
            pGrid.appendChild(pOver);

            gh.addEventListener('click', () => {
              const nextCollapsed = !p.collapsed;
              S.lastChatListRenderSig = '';
              gh.setAttribute('data-collapsed', nextCollapsed ? '1' : '0');
              pGrid.setAttribute('data-collapsed', nextCollapsed ? '1' : '0');
              void F.callDaemonRpc('set-spark-project-collapsed', { sparkProjectId: p.id, collapsed: nextCollapsed });
            });
            gh.addEventListener('contextmenu', (e) => {
              e.preventDefault();
              e.stopPropagation();
              F.openSparkWorkspaceMenu(p, gh);
            });

            const pActs = el('div', 'ag-prism-sb-row-actions');
            const pNew = el('button', 'ag-prism-sb-act-btn');
            pNew.type = 'button';
            pNew.title = F.T('newChatInWs');
            pNew.appendChild(makeMonoSvg('plus', 12));
            pNew.addEventListener('click', (e) => {
              e.stopPropagation();
              F.openNewChatDraft({ kind: 'spark', folderId: null, sparkProjectId: p.id });
            });
            const pMore = el('button', 'ag-prism-sb-act-btn');
            pMore.type = 'button';
            pMore.title = F.T('wsActions');
            pMore.appendChild(makeMonoSvg('more', 13));
            pMore.addEventListener('click', (e) => {
              e.stopPropagation();
              F.openSparkWorkspaceMenu(p, pMore);
            });
            pActs.appendChild(pNew);
            pActs.appendChild(pMore);

            gw.appendChild(gh);
            gw.appendChild(pActs);
            list.appendChild(gw);
            list.appendChild(pGrid);
          }
        }

        const archivedItems = ((proj.archived && proj.archived.items) || []).filter(
          (it) => !q || (it.title || '').toLowerCase().includes(q)
        );
        if (archivedItems.length > 0 || S.archivedOpen) {
          const dock = el('div', 'ag-prism-sb-archive-dock');
          const ah = el('button', 'ag-prism-sb-group-head');
          ah.type = 'button';
          ah.setAttribute('data-collapsed', S.archivedOpen ? '0' : '1');
          const ach = el('span', 'ag-prism-sb-chev');
          ach.appendChild(makeMonoSvg('chevron', 11));
          ah.appendChild(ach);
          ah.appendChild(makeMonoSvg('archive', 12));
          ah.appendChild(el('span', 'ag-prism-sb-row-title', F.T('archivedSec')));
          ah.appendChild(el('span', 'ag-prism-sb-cnt', String(archivedItems.length)));

          const aGrid = el('div', 'ag-prism-sb-folder-grid');
          aGrid.setAttribute('data-collapsed', S.archivedOpen ? '0' : '1');
          const aOver = el('div', 'ag-prism-sb-folder-over');
          for (let i = 0; i < archivedItems.length; i++) {
            aOver.appendChild(renderChatSessionRow(archivedItems[i], archivedItems[i].cascadeId === activeCid));
          }
          aGrid.appendChild(aOver);

          ah.addEventListener('click', () => {
            S.archivedOpen = !S.archivedOpen;
            S.lastChatListRenderSig = '';
            ah.setAttribute('data-collapsed', S.archivedOpen ? '0' : '1');
            aGrid.setAttribute('data-collapsed', S.archivedOpen ? '0' : '1');
          });
          dock.appendChild(ah);
          dock.appendChild(aGrid);
          list.appendChild(dock);
        }

        if (prevScrollTop > 0) list.scrollTop = prevScrollTop;
      });
    }

    F.renderChatSidebarList = renderChatSidebarList;
  };
})(typeof window !== 'undefined' ? window : globalThis);
