// Sidebar Studio Channel 3 module: 11-home-renderer.js
(function (root) {
  'use strict';
  const W = root || (typeof window !== 'undefined' ? window : globalThis);
  const parts = (W.__agPrismSidebarParts = W.__agPrismSidebarParts || Object.create(null));
  parts.registerHomeRenderer = function registerHomeRenderer(ctx) {
    const { W, S, F, markOwnedRoot, ROOT_ATTR, host, OFFICIAL_GEMINI_COLOR_SVG, OFFICIAL_ANTIGRAVITY_COLOR_SVG, CHAT_EFFORT_TIERS, el, clearNode, makeMonoSvg, makeBrandSvg, runGuarded, formatHero } = ctx;
    const CHAT_ROW_FILTER_STYLE_ID = 'ag-prism-chat-row-filter-css';
    const SAFE_CASCADE_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
    function resolveMainCanvasHost() {
      const split = document.querySelector('[data-testid="sidebar-split"]');
      if (split && split.children && split.children.length >= 2) {
        const rightPane = split.children[split.children.length - 1];
        if (rightPane && rightPane !== host.navEl) return rightPane;
      }
      return (
        document.querySelector('main') ||
        document.querySelector('[data-testid="conversation-view"]')?.parentElement ||
        document.querySelector('.agy-home')?.parentElement ||
        null
      );
    }

    function renderChatHome() {
      runGuarded(() => {
        const shouldShow = Boolean(host.engaged && S.snapshot && S.snapshot.activeMode === 'chat' && S.snapshot.currentView === '/');
        const mainHost = resolveMainCanvasHost();

        if (!mainHost) {
          if (host.chatHomeEl) host.chatHomeEl.setAttribute('data-visible', '0');
          return;
        }

        const detached = Boolean(host.chatHomeEl && host.chatHomeEl.isConnected === false);
        if (!host.chatHomeEl || detached || host.chatHomeHostEl !== mainHost) {
          if (host.chatHomeEl) host.chatHomeEl.remove();
          const container = markOwnedRoot(el('div', 'ag-prism-chat-home'));
          container.setAttribute('data-testid', 'prism-live-chat-home');
          container.setAttribute('data-visible', '0');

          const aura = el('div', 'ag-prism-chat-aura');
          aura.appendChild(el('div', 'ag-prism-aura-orb ag-prism-orb-a'));
          aura.appendChild(el('div', 'ag-prism-aura-orb ag-prism-orb-b'));
          container.appendChild(aura);

          const inner = el('div', 'ag-prism-chat-home-inner');
          const head = el('div', 'ag-prism-hero-head');
          const eyeRow = el('div', 'ag-prism-hero-eyebrow-row');
          const mark = el('span', 'ag-prism-hero-mark');
          const eyeTxt = el('span', 'ag-prism-hero-eyebrow');
          eyeRow.appendChild(mark);
          eyeRow.appendChild(eyeTxt);
          head.appendChild(eyeRow);
          const h1 = el('h1', 'ag-prism-hero-h1');
          head.appendChild(h1);
          inner.appendChild(head);

          const wrap = el('div', 'ag-prism-vessel-wrap');
          const vessel = el('div', 'ag-prism-vessel');
          const vesselHalo = el('div', 'ag-prism-vessel-halo');
          vesselHalo.setAttribute('aria-hidden', 'true');
          vessel.appendChild(vesselHalo);
          vessel.addEventListener('focusin', () => {
            wrap.setAttribute('data-focused', '1');
            aura.setAttribute('data-focused', '1');
          });
          vessel.addEventListener('focusout', (e) => {
            if (!e.relatedTarget || !vessel.contains(e.relatedTarget)) {
              wrap.setAttribute('data-focused', '0');
              aura.setAttribute('data-focused', '0');
            }
          });
          vessel.addEventListener('dragover', (e) => {
            if (e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files')) {
              e.preventDefault();
              e.dataTransfer.dropEffect = 'copy';
              wrap.setAttribute('data-drag-over', '1');
            }
          });
          vessel.addEventListener('dragleave', (e) => {
            if (!e.relatedTarget || !vessel.contains(e.relatedTarget)) {
              wrap.removeAttribute('data-drag-over');
            }
          });
          vessel.addEventListener('drop', async (e) => {
            wrap.removeAttribute('data-drag-over');
            const fl = e.dataTransfer && e.dataTransfer.files;
            if (!fl || fl.length === 0) return;
            e.preventDefault();
            e.stopPropagation();
            const isSpk = S.snapshot?.chatDraft?.kind === 'spark';
            const spkId = S.snapshot?.chatDraft?.sparkProjectId || null;
            if (isSpk && spkId) {
              const all = Array.from(fl);
              const imgs = all.filter((f) => (f.type || '').startsWith('image/'));
              const docs = all.filter((f) => !(f.type || '').startsWith('image/'));
              if (imgs.length > 0) await F.addPendingAttachments(imgs);
              if (docs.length > 0) {
                const names = await F.importFilesToSpark(docs, spkId);
                if (names.length > 0) {
                  const refsTxt = names.map((n) => `@${n}`).join(' ');
                  S.composerText = S.composerText ? `${S.composerText} ${refsTxt}` : F.T('dropPromptTpl', refsTxt);
                  input.textContent = S.composerText;
                  renderChatHome();
                }
              }
            } else {
              await F.addPendingAttachments(fl);
            }
          });

          const attStrip = el('div', 'ag-prism-att-strip');
          attStrip.setAttribute('data-testid', 'prism-chat-att-strip');
          vessel.appendChild(attStrip);

          const input = el('div', 'ag-prism-chat-input');
          input.setAttribute('contenteditable', 'true');
          input.addEventListener('paste', (e) => {
            const dt = e.clipboardData;
            if (!dt) return;
            const pastedFiles = [];
            if (dt.files && dt.files.length > 0) {
              for (let i = 0; i < dt.files.length; i++) pastedFiles.push(dt.files[i]);
            } else if (dt.items && dt.items.length > 0) {
              for (let i = 0; i < dt.items.length; i++) {
                if (dt.items[i].kind === 'file') {
                  const f = dt.items[i].getAsFile();
                  if (f) pastedFiles.push(f);
                }
              }
            }
            if (pastedFiles.length > 0) {
              e.preventDefault();
              void F.addPendingAttachments(pastedFiles);
            }
          });
          input.addEventListener('input', () => {
            S.composerText = input.textContent || '';
            const ready = Boolean(S.composerText.trim() || S.pendingAttachments.length > 0);
            sendBtn.setAttribute('data-ready', ready ? '1' : '0');
            sendBtn.disabled = !ready;
            const stRow = host.chatHomeEl && host.chatHomeEl._refs && host.chatHomeEl._refs.starterRow;
            if (stRow) {
              const showChips = F.getEffectiveChatPolicy().showStarterChips && !S.composerText.trim() && S.pendingAttachments.length === 0;
              stRow.setAttribute('data-hidden', showChips ? '0' : '1');
            }
          });
          input.addEventListener('keydown', (e) => {
            if (e.isComposing || e.keyCode === 229) return;
            if (e.key === 'Enter' && (!e.shiftKey && !e.altKey || e.ctrlKey || e.metaKey)) {
              e.preventDefault();
              void F.handleSendFirstMessage();
            }
          });
          vessel.appendChild(input);

          const bar = el('div', 'ag-prism-chat-bar');
          const left = el('div', 'ag-prism-chat-bar-g');
          const plusBtn = el('button', 'ag-prism-sb-icon-btn');
          plusBtn.type = 'button';
          plusBtn.title = F.T('plusBtnTitle');
          plusBtn.appendChild(makeMonoSvg('plus', 15));
          plusBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            F.openChatPlusPopover(plusBtn);
          });
          left.appendChild(plusBtn);

          const subSeg = el('div', 'ag-prism-subseg');
          subSeg.appendChild(el('span', 'ag-prism-subslider'));
          const kBtn = el('button', 'ag-prism-subbtn', 'Pure');
          kBtn.type = 'button';
          kBtn.addEventListener('click', () => {
            if (S.snapshot && S.snapshot.chatDraft.kind !== 'knowledge') {
              void F.callDaemonRpc('set-chat-draft', {
                draft: { kind: 'knowledge', folderId: null, sparkProjectId: null },
                navRev: S.snapshot.navRev,
                draftRev: S.snapshot.draftRev,
              });
            }
          });
          const sBtn = el('button', 'ag-prism-subbtn', 'Spark');
          sBtn.type = 'button';
          sBtn.addEventListener('click', () => {
            if (S.snapshot && S.snapshot.chatDraft.kind !== 'spark') {
              const firstId = S.snapshot.sparkProjects && S.snapshot.sparkProjects[0] ? S.snapshot.sparkProjects[0].id : null;
              void F.callDaemonRpc('set-chat-draft', {
                draft: { kind: 'spark', folderId: null, sparkProjectId: S.snapshot.chatDraft.sparkProjectId || firstId },
                navRev: S.snapshot.navRev,
                draftRev: S.snapshot.draftRev,
              });
            }
          });
          subSeg.appendChild(kBtn);
          subSeg.appendChild(sBtn);
          left.appendChild(subSeg);
          bar.appendChild(left);

          const right = el('div', 'ag-prism-chat-bar-g');
          const modelBtn = el('button', 'ag-prism-ghost-btn');
          modelBtn.type = 'button';
          modelBtn.appendChild(makeBrandSvg(OFFICIAL_GEMINI_COLOR_SVG, 13));
          const modelLbl = el('span', '', '');
          modelBtn.appendChild(modelLbl);
          modelBtn.appendChild(makeMonoSvg('chevronDown', 11));
          modelBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            F.openModelMenu(modelBtn);
          });
          right.appendChild(modelBtn);

          const sendBtn = el('button', 'ag-prism-send-btn');
          sendBtn.type = 'button';
          sendBtn.appendChild(makeMonoSvg('arrowUp', 15));
          sendBtn.addEventListener('click', () => void F.handleSendFirstMessage());
          right.appendChild(sendBtn);
          bar.appendChild(right);
          vessel.appendChild(bar);



          const trayGrid = el('div', 'ag-prism-tray-grid');
          const trayOver = el('div', 'ag-prism-tray-over');
          const trayBar = el('div', 'ag-prism-tray-bar');
          const trayLeft = el('div', 'ag-prism-chat-bar-g');

          const projBtn = el('button', 'ag-prism-ghost-btn');
          projBtn.type = 'button';
          projBtn.appendChild(makeMonoSvg('folder', 13));
          const projLbl = el('span', '', F.T('workFolder'));
          projBtn.appendChild(projLbl);
          projBtn.appendChild(makeMonoSvg('chevronDown', 11));
          projBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            F.openSparkProjectMenu(projBtn);
          });
          trayLeft.appendChild(projBtn);

          const filesBtn = el('button', 'ag-prism-ghost-btn');
          filesBtn.type = 'button';
          filesBtn.title = F.T('dirFilesTitle');
          filesBtn.appendChild(makeMonoSvg('file', 13));
          const filesBtnLbl = el('span', '', F.T('dirFiles'));
          filesBtn.appendChild(filesBtnLbl);
          filesBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            F.openSparkFilesPopover(filesBtn, S.snapshot?.chatDraft?.sparkProjectId);
          });
          trayLeft.appendChild(filesBtn);

          const fenceBtn = el('button', 'ag-prism-ghost-btn');
          fenceBtn.type = 'button';
          fenceBtn.appendChild(makeMonoSvg('shield', 13));
          const fenceLbl = el('span', '', F.T('safetyGuard'));
          fenceBtn.appendChild(fenceLbl);
          fenceBtn.appendChild(makeMonoSvg('chevronDown', 11));
          fenceBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            F.openSparkFencePopover(fenceBtn);
          });
          trayLeft.appendChild(fenceBtn);
          trayBar.appendChild(trayLeft);

          const infoBtn = el('button', 'ag-prism-sb-icon-btn');
          infoBtn.type = 'button';
          infoBtn.appendChild(makeMonoSvg('info', 13.5));
          infoBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            F.openSparkFencePopover(infoBtn);
          });
          trayBar.appendChild(infoBtn);

          trayOver.appendChild(trayBar);
          trayGrid.appendChild(trayOver);
          vessel.appendChild(trayGrid);
          wrap.appendChild(vessel);
          inner.appendChild(wrap);

          const starterRow = el('div', 'ag-prism-starter-chips');
          starterRow.setAttribute('data-testid', 'prism-chat-starter-chips');
          inner.appendChild(starterRow);
          container.appendChild(inner);

          container._refs = {
            aura, mark, eyeTxt, h1, wrap, attStrip, input, plusBtn, subSeg, kBtn, sBtn,
            modelLbl, sendBtn, projLbl, fenceLbl, filesBtn, filesBtnLbl, starterRow,
          };
          if (host.chatHomeHostEl && host.chatHomeHostPrevPos !== null) {
            host.chatHomeHostEl.style.position = host.chatHomeHostPrevPos;
            host.chatHomeHostPrevPos = null;
          }
          if (typeof getComputedStyle === 'function' && getComputedStyle(mainHost).position === 'static') {
            host.chatHomeHostPrevPos = mainHost.style.position || '';
            mainHost.style.position = 'relative';
          }
          mainHost.appendChild(container);
          host.chatHomeEl = container;
          host.chatHomeHostEl = mainHost;
        }

        const refs = host.chatHomeEl._refs;
        if (!shouldShow) {
          host.chatHomeEl.setAttribute('data-visible', '0');
          refs.aura.setAttribute('data-paused', '1');
          return;
        }

        const isSpark = S.snapshot.chatDraft && S.snapshot.chatDraft.kind === 'spark';
        const paused = document.hidden || S.currentCfg.motionLevel === 'off';
        host.chatHomeEl.setAttribute('data-visible', '1');
        refs.aura.setAttribute('data-kind', isSpark ? 'spark' : 'knowledge');
        refs.aura.setAttribute('data-paused', paused ? '1' : '0');
        refs.wrap.setAttribute('data-kind', isSpark ? 'spark' : 'knowledge');
        refs.wrap.setAttribute('data-spark-tray', isSpark ? '1' : '0');

        const wantBrand = isSpark ? 'antigravity' : 'gemini';
        if (refs.mark.getAttribute('data-brand') !== wantBrand) {
          clearNode(refs.mark);
          refs.mark.appendChild(makeBrandSvg(isSpark ? OFFICIAL_ANTIGRAVITY_COLOR_SVG : OFFICIAL_GEMINI_COLOR_SVG, 22));
          refs.mark.setAttribute('data-brand', wantBrand);
          refs.mark.setAttribute('data-pop', '0');
          if (typeof requestAnimationFrame === 'function') {
            requestAnimationFrame(() => refs.mark.setAttribute('data-pop', '1'));
          } else {
            refs.mark.setAttribute('data-pop', '1');
          }
        }

        const curLang = F.getCurrentLang();
        const hero = formatHero(curLang, F.getUserDisplayName(), S.greetingSeed);
        if (refs.eyeTxt.textContent !== hero.eyebrow) refs.eyeTxt.textContent = hero.eyebrow;
        if (refs.h1.textContent !== hero.headline) refs.h1.textContent = hero.headline;

        refs.input.setAttribute('data-placeholder', isSpark ? F.T('phSpark') : F.T('phAskHome'));
        if (refs.plusBtn) refs.plusBtn.title = F.T('plusBtnTitle');
        if (refs.filesBtn) refs.filesBtn.title = F.T('dirFilesTitle');
        if (refs.filesBtnLbl) refs.filesBtnLbl.textContent = F.T('dirFiles');
        if (document.activeElement !== refs.input && refs.input.textContent !== S.composerText) {
          refs.input.textContent = S.composerText;
        }
        refs.subSeg.setAttribute('data-submode', isSpark ? 'spark' : 'knowledge');
        refs.kBtn.setAttribute('data-active', isSpark ? '0' : '1');
        refs.sBtn.setAttribute('data-active', isSpark ? '1' : '0');

        const effTier = CHAT_EFFORT_TIERS.find((t) => t.id === S.selectedEffort) || CHAT_EFFORT_TIERS[2];
        refs.modelLbl.textContent = `${S.selectedModel} · ${F.T(effTier.lblKey)}`;
        const ready = Boolean(S.composerText.trim() || S.pendingAttachments.length > 0);
        refs.sendBtn.setAttribute('data-ready', ready ? '1' : '0');
        refs.sendBtn.disabled = !ready;

        const proj = (S.snapshot.sparkProjects || []).find((p) => p.id === S.snapshot.chatDraft?.sparkProjectId) || null;
        refs.projLbl.textContent = proj ? proj.name : F.T('workFolder');
        refs.fenceLbl.textContent = proj && proj.sharedWithCode ? F.T('sharedProtected') : F.T('safetyGuard');



        const policy = F.getEffectiveChatPolicy();
        const showChips = Boolean(policy.showStarterChips && !S.composerText.trim() && S.pendingAttachments.length === 0);
        refs.starterRow.setAttribute('data-hidden', showChips ? '0' : '1');
        const chipsKind = isSpark ? 'spark' : 'pure';
        const chipsSig = `${chipsKind}:${curLang}`;
        if (refs.starterRow.getAttribute('data-chips-kind') !== chipsSig) {
          refs.starterRow.setAttribute('data-chips-kind', chipsSig);
          clearNode(refs.starterRow);
          const preset = F.getStarterChips(chipsKind);
          for (let i = 0; i < preset.length; i++) {
            const item = preset[i];
            const cb = el('button', 'ag-prism-starter-chip', item.label);
            cb.type = 'button';
            cb.addEventListener('click', () => {
              S.composerText = item.prompt;
              refs.input.textContent = item.prompt;
              renderChatHome();
              try {
                refs.input.focus();
                const sel = W.getSelection && W.getSelection();
                const range = document.createRange && document.createRange();
                if (sel && range) {
                  range.selectNodeContents(refs.input);
                  range.collapse(false);
                  sel.removeAllRanges();
                  sel.addRange(range);
                }
              } catch {}
            });
            refs.starterRow.appendChild(cb);
          }
          const dismissBtn = el('button', 'ag-prism-starter-dismiss');
          dismissBtn.type = 'button';
          dismissBtn.title = F.T('dismissChipsTitle');
          dismissBtn.appendChild(makeMonoSvg('x', 11.5));
          dismissBtn.addEventListener('click', () => {
            void F.callDaemonRpc('set-prefs', { patch: { chatPolicy: { showStarterChips: false } } });
          });
          refs.starterRow.appendChild(dismissBtn);
        }
      });
    }

    function disconnectChatRowFilterObs() {
      if (host.chatRowFilterObs) {
        try { host.chatRowFilterObs.disconnect(); } catch {}
        host.chatRowFilterObs = null;
      }
      host.chatRowFilterTargetEl = null;
    }

    function removeChatRowFilterStyle() {
      try {
        if (host.chatRowFilterStyleEl && host.chatRowFilterStyleEl.remove) {
          host.chatRowFilterStyleEl.remove();
        }
      } catch {}
      try {
        const existing = document.getElementById(CHAT_ROW_FILTER_STYLE_ID);
        if (existing && existing.remove) existing.remove();
      } catch {}
      host.chatRowFilterStyleEl = null;
      S.lastChatFilterSig = '';
    }

    function clearCodeModeChatRowFilter() {
      disconnectChatRowFilterObs();
      removeChatRowFilterStyle();
      host.chatRowFilterIds = null;
      if (host.nativeListEl && typeof host.nativeListEl.querySelectorAll === 'function') {
        try {
          const rows = host.nativeListEl.querySelectorAll('.ag-prism-chat-row-hidden');
          for (let i = 0; i < rows.length; i++) {
            if (rows[i] && rows[i].classList) rows[i].classList.remove('ag-prism-chat-row-hidden');
          }
        } catch {}
      }
    }

    function syncChatFilterRowClass(row, chatIds) {
      if (!row || row.nodeType !== 1 || !row.classList) return;
      const cid = typeof row.getAttribute === 'function' ? row.getAttribute('data-cascade-id') || '' : '';
      const shouldHide = Boolean(cid && SAFE_CASCADE_ID_RE.test(cid) && chatIds && chatIds.has(cid));
      const hasCls = typeof row.classList.contains === 'function' ? row.classList.contains('ag-prism-chat-row-hidden') : false;
      if (shouldHide) {
        if (!hasCls) row.classList.add('ag-prism-chat-row-hidden');
      } else if (hasCls) {
        row.classList.remove('ag-prism-chat-row-hidden');
      }
    }

    function collectAddedSidebarRows(nodes, out) {
      if (!nodes || !nodes.length) return;
      for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i];
        if (!n || n.nodeType !== 1) continue;
        if (typeof n.getAttribute === 'function' && n.getAttribute('data-testid') === 'conversation-row-sidebar') {
          out.push(n);
          continue;
        }
        if (typeof n.querySelectorAll === 'function') {
          const nested = n.querySelectorAll('[data-testid="conversation-row-sidebar"]');
          for (let j = 0; j < nested.length; j++) out.push(nested[j]);
        }
      }
    }

    function ensureChatRowFilterObserver() {
      if (!host.nativeListEl) {
        disconnectChatRowFilterObs();
        return;
      }
      if (host.chatRowFilterObs && host.chatRowFilterTargetEl === host.nativeListEl) return;
      disconnectChatRowFilterObs();
      const MO = (W && typeof W.MutationObserver === 'function' && W.MutationObserver) || (typeof MutationObserver === 'function' ? MutationObserver : null);
      if (!MO) return;
      try {
        const obs = new MO((mutations) => {
          if (S.destroyed || !host.engaged || !S.snapshot || S.snapshot.activeMode === 'chat') return;
          const chatIds = host.chatRowFilterIds;
          if (!chatIds || chatIds.size === 0 || !mutations || !mutations.length) return;
          const addedRows = [];
          for (let i = 0; i < mutations.length; i++) {
            const m = mutations[i];
            if (m && m.addedNodes && m.addedNodes.length) collectAddedSidebarRows(m.addedNodes, addedRows);
          }
          if (!addedRows.length) return;
          runGuarded(() => {
            for (let i = 0; i < addedRows.length; i++) syncChatFilterRowClass(addedRows[i], chatIds);
          });
        });
        obs.observe(host.nativeListEl, { childList: true, subtree: true });
        host.chatRowFilterObs = obs;
        host.chatRowFilterTargetEl = host.nativeListEl;
      } catch {}
    }

    function applyCodeModeChatRowFilter() {
      if (!host.nativeListEl || !S.snapshot) {
        clearCodeModeChatRowFilter();
        return;
      }
      const rawKeys = Object.keys(S.snapshot.assignments || {});
      const validIds = [];
      for (let i = 0; i < rawKeys.length; i++) {
        const cid = rawKeys[i];
        if (SAFE_CASCADE_ID_RE.test(cid)) validIds.push(cid);
      }
      validIds.sort();

      if (validIds.length === 0) {
        clearCodeModeChatRowFilter();
        return;
      }

      const chatIds = new Set(validIds);
      host.chatRowFilterIds = chatIds;

      // Layer 1: declarative zero-flash CSS rule (attribute-only selector, strict ID allowlist)
      try {
        const parent = document.head || document.documentElement;
        if (parent) {
          const cssText =
            validIds
              .map((id) => `[data-testid="conversation-row-sidebar"][data-cascade-id="${id}"]`)
              .join(',') + '{display:none!important}';
          let st = document.getElementById(CHAT_ROW_FILTER_STYLE_ID);
          if (!st || st.isConnected === false) {
            st = document.createElement('style');
            st.id = CHAT_ROW_FILTER_STYLE_ID;
            if (typeof st.setAttribute === 'function') st.setAttribute(ROOT_ATTR, '1');
            parent.appendChild(st);
          }
          if (st.textContent !== cssText) st.textContent = cssText;
          host.chatRowFilterStyleEl = st;
          S.lastChatFilterSig = validIds.join(',');
        }
      } catch {}

      // Layer 2: sync currently mounted rows + incremental childList-only observer for virtual scrolling
      try {
        const rows = host.nativeListEl.querySelectorAll('[data-testid="conversation-row-sidebar"]');
        for (let i = 0; i < rows.length; i++) syncChatFilterRowClass(rows[i], chatIds);
      } catch {}
      ensureChatRowFilterObserver();
    }

    function renderSidebar() {
      const slots = F.canEngageStudioSidebar();
      if (!slots) {
        F.disengageStudioSidebar();
        return;
      }

      runGuarded(() => {
        F.ensureStyleSheet();
        F.ensureModeDock(slots);
        F.ensureChatPane(slots);
        host.engaged = true;

        const mode = S.snapshot.activeMode === 'chat' ? 'chat' : 'code';
        const modeJustChanged = mode !== S.lastRenderedMode;
        S.lastRenderedMode = mode;

        if (document.documentElement) {
          document.documentElement.setAttribute('data-ag-prism-mode', mode);
        }

        if (mode === 'code') {
          if (modeJustChanged) {
            try { W.__agPrism?.suppressEntryMotion?.(950); } catch {}
          }
          const returningNodes = host.parkedNativeNodes.slice();
          F.restoreNativeSidebarVisibility();
          if (modeJustChanged && S.currentCfg.motionLevel !== 'off') {
            for (let i = 0; i < returningNodes.length; i++) {
              const n = returningNodes[i];
              if (n && n.classList) n.classList.add('ag-prism-code-returning');
            }
            setTimeout(() => {
              runGuarded(() => {
                for (let i = 0; i < returningNodes.length; i++) {
                  const n = returningNodes[i];
                  if (n && n.classList) n.classList.remove('ag-prism-code-returning');
                }
              });
            }, 240);
          }
          applyCodeModeChatRowFilter();
          if (host.chatPaneEl) {
            host.chatPaneEl.setAttribute('data-active', '0');
            host.chatPaneEl.setAttribute('data-entering', '0');
          }
        } else {
          clearCodeModeChatRowFilter();
          const nextParked = [];
          for (let i = 0; i < slots.codeBodySlots.length; i++) {
            const node = slots.codeBodySlots[i];
            if (node && node.classList) {
              node.classList.add('ag-prism-sb-native-hidden');
              nextParked.push(node);
            }
          }
          host.parkedNativeNodes = nextParked;
          if (host.chatPaneEl) {
            host.chatPaneEl.setAttribute('data-active', '1');
            host.chatPaneEl.setAttribute('data-entering', modeJustChanged ? '1' : '0');
          }
          F.renderChatSidebarList();
        }
        if (modeJustChanged) {
          try { W.__agPrism?.sync?.(); } catch {}
        }
      });
    }

    function renderAll() {
      if (S.destroyed) return;
      renderSidebar();
      renderChatHome();
      F.syncChatComposerChrome(true);
    }

    function scheduleDiscovery() {
      if (S.destroyed || S.currentCfg.sidebarStudio !== 'on') return;
      const ok = F.discoverHostContexts();
      F.registerHostOps();
      if (ok) {
        F.scheduleCatalogSync();
        if (host.psp && host.services && host.router) return;
      }
      if (S.probeAttempts >= 10) return;
      S.probeAttempts++;
      if (S.probeTimer) clearTimeout(S.probeTimer);
      S.probeTimer = setTimeout(() => {
        S.probeTimer = null;
        scheduleDiscovery();
      }, 300 + S.probeAttempts * 250);
    }

    F.resolveMainCanvasHost = resolveMainCanvasHost;
    F.renderChatHome = renderChatHome;
    F.clearCodeModeChatRowFilter = clearCodeModeChatRowFilter;
    F.renderAll = renderAll;
    F.scheduleDiscovery = scheduleDiscovery;
  };
})(typeof window !== 'undefined' ? window : globalThis);
