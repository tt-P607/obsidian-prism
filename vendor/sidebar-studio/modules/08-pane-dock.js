// Sidebar Studio Channel 3 module: 08-pane-dock.js
(function (root) {
  'use strict';
  const W = root || (typeof window !== 'undefined' ? window : globalThis);
  const parts = (W.__agPrismSidebarParts = W.__agPrismSidebarParts || Object.create(null));
  parts.registerPaneDock = function registerPaneDock(ctx) {
    const { W, S, F, markOwnedRoot, host, selectedBatchIds, el, makeMonoSvg } = ctx;
    function ensureModeDock(slots) {
      const { nav, headerSlot } = slots;
      const insertBeforeNode = headerSlot ? headerSlot.nextSibling : nav.firstChild;
      if (!host.modeDockEl || host.modeDockEl.parentElement !== nav) {
        if (host.modeDockEl) host.modeDockEl.remove();
        const dock = markOwnedRoot(el('div', 'ag-prism-mode-dock'));
        dock.setAttribute('data-testid', 'prism-bipolar-mode-dock');

        const seg = el('div', 'ag-prism-sb-seg');
        seg.setAttribute('role', 'tablist');
        seg.setAttribute('data-mode', 'code');
        seg.appendChild(el('span', 'ag-prism-sb-slider'));

        const mkBtn = (mode, iconName, label) => {
          const b = el('button', 'ag-prism-sb-mode-btn');
          b.type = 'button';
          b.setAttribute('data-mode-btn', mode);
          b.appendChild(makeMonoSvg(iconName, 12.5));
          b.appendChild(el('span', '', label));
          const dot = el('span', 'ag-prism-sb-dot');
          dot.style.display = 'none';
          dot.addEventListener('click', (e) => {
            e.stopPropagation();
            const badge = S.snapshot && S.snapshot.backgroundBadge;
            const first = badge && badge.targetMode === mode && badge.items && badge.items[0];
            if (first && first.cascadeId) {
              try { W.__agPrism?.suppressEntryMotion?.(1100); } catch {}
              F.triggerCanvasModeFade(mode === 'chat' ? 'to-chat' : 'to-code');
              void F.callDaemonRpc('open-background-task', {
                targetMode: mode,
                cascadeId: first.cascadeId,
                navRev: S.snapshot.navRev,
              }).then((r) => {
                if (r && r.ok && r.result && r.result.view) F.navigateHostRoute(r.result.view);
              });
            }
          });
          b.appendChild(dot);
          b.addEventListener('click', () => {
            if (S.snapshot && S.snapshot.activeMode !== mode) {
              try { W.__agPrism?.suppressEntryMotion?.(1100); } catch {}
              F.triggerCanvasModeFade(mode === 'chat' ? 'to-chat' : 'to-code');
              void F.callDaemonRpc('switch-mode', { to: mode, navRev: S.snapshot.navRev }).then((r) => {
                if (r && r.ok && r.result && r.result.view) F.navigateHostRoute(r.result.view);
              });
            }
          });
          return { btn: b, dot };
        };

        const codePair = mkBtn('code', 'code', 'Code');
        const chatPair = mkBtn('chat', 'chat', 'Chat');
        chatPair.btn.appendChild(el('span', 'ag-prism-sb-beta-pill', 'Beta'));
        seg.appendChild(codePair.btn);
        seg.appendChild(chatPair.btn);
        dock.appendChild(seg);

        nav.insertBefore(dock, insertBeforeNode);
        host.modeDockEl = dock;
        host.modeDockRefs = { seg, codeBtn: codePair.btn, codeDot: codePair.dot, chatBtn: chatPair.btn, chatDot: chatPair.dot };
      }

      const r = host.modeDockRefs;
      const mode = S.snapshot.activeMode === 'chat' ? 'chat' : 'code';
      r.seg.setAttribute('data-mode', mode);
      r.codeBtn.setAttribute('data-active', mode === 'code' ? '1' : '0');
      r.chatBtn.setAttribute('data-active', mode === 'chat' ? '1' : '0');

      const badge = S.snapshot.backgroundBadge;
      const updateDot = (dotEl, targetMode, label) => {
        if (badge && badge.targetMode === targetMode) {
          dotEl.style.display = '';
          dotEl.setAttribute('data-status', badge.status);
          dotEl.title = F.T('bgTaskTitle', label, badge.count);
        } else {
          dotEl.style.display = 'none';
        }
      };
      updateDot(r.codeDot, 'code', 'Code');
      updateDot(r.chatDot, 'chat', 'Chat');
    }

    function ensureChatPane(slots) {
      const { nav } = slots;
      const anchorAfterDock = host.modeDockEl ? host.modeDockEl.nextSibling : nav.firstChild;
      if (!host.chatPaneEl || host.chatPaneEl.parentElement !== nav) {
        if (host.chatPaneEl) host.chatPaneEl.remove();
        const pane = markOwnedRoot(el('div', 'ag-prism-chat-pane'));
        pane.setAttribute('data-testid', 'prism-bipolar-chat-pane');
        pane.setAttribute('data-active', '0');

        const head = el('div', 'ag-prism-sb-chat-head');
        const newBtn = el('button', 'ag-prism-sb-new-btn');
        newBtn.type = 'button';
        newBtn.appendChild(makeMonoSvg('plus', 14));
        const newBtnLbl = el('span', '', F.T('newChat'));
        newBtn.appendChild(newBtnLbl);
        newBtn.addEventListener('click', () => {
          S.greetingSeed = Math.floor(Math.random() * 100);
          void F.callDaemonRpc('navigate', { mode: 'chat', view: '/', navRev: S.snapshot.navRev });
          F.navigateHostRoute('/');
        });
        head.appendChild(newBtn);

        const searchBtn = el('button', 'ag-prism-sb-icon-btn');
        searchBtn.type = 'button';
        searchBtn.title = F.T('searchChats');
        searchBtn.appendChild(makeMonoSvg('search', 14));
        searchBtn.addEventListener('click', () => {
          S.searchOpen = !S.searchOpen;
          searchWrap.setAttribute('data-open', S.searchOpen ? '1' : '0');
          if (!S.searchOpen) {
            S.searchQuery = '';
            searchInput.value = '';
            F.renderChatSidebarList();
          } else {
            setTimeout(() => {
              if (typeof searchInput.focus === 'function') searchInput.focus();
            }, 40);
          }
        });
        head.appendChild(searchBtn);

        const batchBtn = el('button', 'ag-prism-sb-icon-btn');
        batchBtn.type = 'button';
        batchBtn.title = F.T('batchManage');
        batchBtn.setAttribute('data-testid', 'prism-sb-batch-toggle');
        batchBtn.appendChild(makeMonoSvg('checklist', 14));
        batchBtn.addEventListener('click', () => {
          S.multiSelectMode = !S.multiSelectMode;
          if (!S.multiSelectMode) selectedBatchIds.clear();
          batchBtn.style.color = S.multiSelectMode ? 'var(--ag-sb-active-anchor)' : '';
          F.renderChatSidebarList();
        });
        head.appendChild(batchBtn);
        pane.appendChild(head);

        const searchWrap = el('div', 'ag-prism-sb-search-wrap');
        searchWrap.setAttribute('data-open', '0');
        const searchOver = el('div', 'ag-prism-sb-search-over');
        const searchBox = el('div', 'ag-prism-sb-search');
        searchBox.appendChild(makeMonoSvg('search', 12.5));
        const searchInput = el('input', 'ag-prism-sb-search-input');
        searchInput.type = 'text';
        searchInput.placeholder = F.T('searchPh');
        searchInput.addEventListener('compositionstart', () => { S.searchComposing = true; });
        searchInput.addEventListener('compositionend', () => {
          S.searchComposing = false;
          S.searchQuery = searchInput.value;
          F.renderChatSidebarList();
        });
        searchInput.addEventListener('input', () => {
          S.searchQuery = searchInput.value;
          if (!S.searchComposing) F.renderChatSidebarList();
        });
        searchBox.appendChild(searchInput);
        searchOver.appendChild(searchBox);
        searchWrap.appendChild(searchOver);
        pane.appendChild(searchWrap);

        const list = el('div', 'ag-prism-sb-list');
        pane.appendChild(list);

        const batchBar = el('div', 'ag-prism-sb-batch-bar');
        batchBar.setAttribute('data-testid', 'prism-sb-batch-bar');
        batchBar.style.display = 'none';
        const batchTop = el('div', 'ag-prism-sb-batch-top');
        const batchCountLbl = el('span', '', F.T('batchSelected', 0));
        const batchExitBtn = el('button', 'ag-prism-sb-act-btn');
        batchExitBtn.type = 'button';
        batchExitBtn.title = F.T('exitBatch');
        batchExitBtn.appendChild(makeMonoSvg('x', 13));
        batchExitBtn.addEventListener('click', () => {
          S.multiSelectMode = false;
          selectedBatchIds.clear();
          batchBtn.style.color = '';
          F.renderChatSidebarList();
        });
        batchTop.appendChild(batchCountLbl);
        batchTop.appendChild(batchExitBtn);
        batchBar.appendChild(batchTop);

        const batchBtns = el('div', 'ag-prism-sb-batch-btns');
        const bMove = el('button', 'ag-prism-sb-batch-btn', F.T('batchMove'));
        bMove.type = 'button';
        const bArch = el('button', 'ag-prism-sb-batch-btn', F.T('batchArchive'));
        bArch.type = 'button';
        const bDel = el('button', 'ag-prism-sb-batch-btn', F.T('batchDelete'));
        bDel.type = 'button';
        bDel.setAttribute('data-danger', '1');

        bMove.addEventListener('click', (e) => {
          e.stopPropagation();
          const ids = Array.from(selectedBatchIds);
          if (ids.length === 0) return;
          const pop = el('div', 'ag-prism-sidebar-popover');
          pop.appendChild(el('div', 'ag-prism-menu-note', F.T('batchMoveTitle', ids.length)));
          pop.appendChild(
            F.makeMenuItem('folderMove', F.T('pureRoot'), () => {
              void F.runBatchChatOp('move', ids, { folderId: null });
            })
          );
          const folders = (S.snapshot && S.snapshot.knowledgeFolders) || [];
          for (let i = 0; i < folders.length; i++) {
            const f = folders[i];
            pop.appendChild(
              F.makeMenuItem('folder', f.name, () => {
                void F.runBatchChatOp('move', ids, { folderId: f.id });
              })
            );
          }
          F.mountPopover(pop, bMove, true);
        });
        bArch.addEventListener('click', () => {
          const ids = Array.from(selectedBatchIds);
          if (ids.length === 0) return;
          void F.runBatchChatOp('archive', ids, { archived: true });
        });
        bDel.addEventListener('click', () => {
          const ids = Array.from(selectedBatchIds);
          if (ids.length === 0) return;
          F.openModal((box, close) => {
            box.appendChild(el('h3', 'ag-prism-modal-title', F.T('batchDelTitle', ids.length)));
            box.appendChild(el('p', 'ag-prism-modal-body', F.T('batchDelBody')));
            const row = el('div', 'ag-prism-modal-actions-row');
            const cBtn = el('button', 'ag-prism-modal-btn', F.T('cancel'));
            cBtn.type = 'button';
            cBtn.setAttribute('data-variant', 'ghost');
            cBtn.addEventListener('click', () => close());
            const dBtn = el('button', 'ag-prism-modal-btn', F.T('permDelBtn', ids.length));
            dBtn.type = 'button';
            dBtn.setAttribute('data-variant', 'danger');
            dBtn.addEventListener('click', () => {
              close();
              void F.runBatchChatOp('delete', ids, {});
            });
            row.appendChild(cBtn);
            row.appendChild(dBtn);
            box.appendChild(row);
          });
        });

        batchBtns.appendChild(bMove);
        batchBtns.appendChild(bArch);
        batchBtns.appendChild(bDel);
        batchBar.appendChild(batchBtns);
        pane.appendChild(batchBar);

        const footerDock = el('div', 'ag-prism-sb-footer-dock');
        const policyBtn = el('button', 'ag-prism-sb-policy-btn');
        policyBtn.type = 'button';
        policyBtn.setAttribute('data-testid', 'prism-sb-policy-btn');
        policyBtn.appendChild(makeMonoSvg('sliders', 13.5));
        const policyLbl = el('span', 'ag-prism-sb-row-title', F.T('capExt'));
        policyBtn.appendChild(policyLbl);
        const policyCnt = el('span', 'ag-prism-sb-cnt', '');
        policyBtn.appendChild(policyCnt);
        policyBtn.addEventListener('click', () => {
          F.openChatPolicyModal(F.resolveActiveChatKind());
        });
        footerDock.appendChild(policyBtn);
        pane.appendChild(footerDock);

        nav.insertBefore(pane, anchorAfterDock);
        host.chatPaneEl = pane;
        host.chatPaneRefs = {
          list, searchWrap, searchInput, searchBtn, newBtnLbl, policyLbl, policyCnt,
          batchBtn, batchBar, batchCountLbl, batchExitBtn, bMove, bArch, bDel,
        };
      } else if (host.chatPaneRefs) {
        const r = host.chatPaneRefs;
        r.newBtnLbl.textContent = F.T('newChat');
        r.searchBtn.title = F.T('searchChats');
        r.batchBtn.title = F.T('batchManage');
        r.searchInput.placeholder = F.T('searchPh');
        r.batchExitBtn.title = F.T('exitBatch');
        r.bMove.textContent = F.T('batchMove');
        r.bArch.textContent = F.T('batchArchive');
        r.bDel.textContent = F.T('batchDelete');
        r.policyLbl.textContent = F.T('capExt');
      }
    }

    F.ensureModeDock = ensureModeDock;
    F.ensureChatPane = ensureChatPane;
  };
})(typeof window !== 'undefined' ? window : globalThis);
