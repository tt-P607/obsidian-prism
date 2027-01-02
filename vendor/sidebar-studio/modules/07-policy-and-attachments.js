// Sidebar Studio Channel 3 module: 07-policy-and-attachments.js
(function (root) {
  'use strict';
  const W = root || (typeof window !== 'undefined' ? window : globalThis);
  const parts = (W.__agPrismSidebarParts = W.__agPrismSidebarParts || Object.create(null));
  parts.registerPolicyAndAttachments = function registerPolicyAndAttachments(ctx) {
    const { S, F, host, hostCapabilities, DEFAULT_CHAT_POLICY, el, clearNode, makeMonoSvg, runGuarded } = ctx;
    function openChatPolicyModal(initialTab) {
      const draft = F.getEffectiveChatPolicy();
      let activeTab = initialTab === 'spark' ? 'spark' : 'pure';
      let catalogLoading = !hostCapabilities.loaded;

      const makeSwitchRow = (label, desc, checked, onToggle, tags, disabled) => {
        const row = el('div', 'ag-prism-switch-row');
        if (disabled) row.setAttribute('data-disabled', '1');
        const meta = el('div', 'ag-prism-switch-meta');
        const lblRow = el('div', 'ag-prism-switch-label');
        lblRow.appendChild(el('span', '', label));
        if (Array.isArray(tags)) {
          for (let i = 0; i < tags.length; i++) {
            const tg = tags[i];
            const pill = el('span', 'ag-prism-policy-tag', tg.text);
            if (tg.tone) pill.setAttribute('data-tone', tg.tone);
            lblRow.appendChild(pill);
          }
        }
        meta.appendChild(lblRow);
        if (desc) meta.appendChild(el('div', 'ag-prism-switch-desc', desc));
        const sw = el('span', 'ag-prism-switch');
        sw.setAttribute('data-checked', checked ? '1' : '0');
        row.appendChild(meta);
        row.appendChild(sw);
        row.addEventListener('click', () => {
          if (disabled) return;
          checked = !checked;
          sw.setAttribute('data-checked', checked ? '1' : '0');
          onToggle(checked);
        });
        return row;
      };

      const toggleInList = (list, value, enable) => {
        const lk = value.toLowerCase();
        const next = list.filter((x) => x.toLowerCase() !== lk);
        if (enable) next.push(value);
        return next;
      };

      F.openModal((box, close) => {
        box.classList.add('ag-prism-modal-wide');
        const head = el('div', 'ag-prism-modal-head');
        const headText = el('div', '');
        const titleWrap = el('div', 'ag-prism-switch-label');
        titleWrap.appendChild(el('h3', 'ag-prism-modal-title', F.T('polTitle')));
        titleWrap.appendChild(el('span', 'ag-prism-sb-beta-pill', 'Beta'));
        headText.appendChild(titleWrap);
        headText.appendChild(el('p', 'ag-prism-modal-sub', F.T('polSub')));
        const closeBtn = el('button', 'ag-prism-sb-icon-btn');
        closeBtn.type = 'button';
        closeBtn.title = F.T('close');
        closeBtn.appendChild(makeMonoSvg('x', 14));
        closeBtn.addEventListener('click', () => close());
        head.appendChild(headText);
        head.appendChild(closeBtn);
        box.appendChild(head);

        const tabs = el('div', 'ag-prism-policy-tabs');
        const pureTabBtn = el('button', 'ag-prism-policy-tab', F.T('polTabPure'));
        pureTabBtn.type = 'button';
        const sparkTabBtn = el('button', 'ag-prism-policy-tab', F.T('polTabSpark'));
        sparkTabBtn.type = 'button';
        tabs.appendChild(pureTabBtn);
        tabs.appendChild(sparkTabBtn);
        box.appendChild(tabs);

        const scrollBody = el('div', 'ag-prism-policy-scroll');
        box.appendChild(scrollBody);
        const secPlugins = el('div', 'ag-prism-policy-sec');
        const secMcp = el('div', 'ag-prism-policy-sec');

        const renderBody = () => {
          pureTabBtn.setAttribute('data-active', activeTab === 'pure' ? '1' : '0');
          sparkTabBtn.setAttribute('data-active', activeTab === 'spark' ? '1' : '0');
          clearNode(scrollBody);

          const isSpark = activeTab === 'spark';
          const cur = isSpark ? draft.spark : draft.pure;
          const zeroLocked = !isSpark && cur.zeroTools;

          const secCore = el('div', 'ag-prism-policy-sec');
          secCore.appendChild(
            el('div', 'ag-prism-policy-sec-title', isSpark ? F.T('polSecSpark') : F.T('polSecPure'))
          );

          if (!isSpark) {
            secCore.appendChild(
              makeSwitchRow(
                F.T('polWebLbl'),
                F.T('polWebDescPure'),
                cur.webSearch,
                (v) => { cur.webSearch = v; renderBody(); },
                null,
                zeroLocked
              )
            );
            secCore.appendChild(
              makeSwitchRow(
                F.T('polImgLbl'),
                F.T('polImgDescPure'),
                cur.imageAndFiles,
                (v) => { cur.imageAndFiles = v; renderBody(); },
                null,
                zeroLocked
              )
            );
            secCore.appendChild(
              makeSwitchRow(
                F.T('polRulesLbl'),
                F.T('polRulesDescPure'),
                cur.keepUserRules,
                (v) => { cur.keepUserRules = v; renderBody(); }
              )
            );
            secCore.appendChild(
              makeSwitchRow(
                F.T('polZeroLbl'),
                F.T('polZeroDesc'),
                cur.zeroTools,
                (v) => { cur.zeroTools = v; renderBody(); }
              )
            );
          } else {
            secCore.appendChild(
              makeSwitchRow(
                F.T('polFileLbl'),
                F.T('polFileDesc'),
                cur.fileAccess,
                (v) => { cur.fileAccess = v; renderBody(); }
              )
            );
            secCore.appendChild(
              makeSwitchRow(
                F.T('polSchedLbl'),
                F.T('polSchedDesc'),
                cur.schedule,
                (v) => { cur.schedule = v; renderBody(); }
              )
            );
            secCore.appendChild(
              makeSwitchRow(
                F.T('polWebLbl'),
                F.T('polWebDescSpark'),
                cur.webSearch,
                (v) => { cur.webSearch = v; renderBody(); }
              )
            );
            secCore.appendChild(
              makeSwitchRow(
                F.T('polImgLbl'),
                F.T('polImgDescSpark'),
                cur.imageAndFiles,
                (v) => { cur.imageAndFiles = v; renderBody(); }
              )
            );
            secCore.appendChild(
              makeSwitchRow(
                F.T('polRulesLbl'),
                F.T('polRulesDescSpark'),
                cur.keepUserRules,
                (v) => { cur.keepUserRules = v; renderBody(); }
              )
            );
            secCore.appendChild(
              makeSwitchRow(
                F.T('polSandLbl'),
                F.T('polSandDesc'),
                cur.sandbox,
                (v) => { cur.sandbox = v; renderBody(); }
              )
            );
          }
          scrollBody.appendChild(secCore);

          const secInstr = el('div', 'ag-prism-policy-sec');
          const title = F.T('polInstrTitle');
          const head = el('div', 'ag-prism-policy-sec-title', title);
          const count = el('span', 'ag-prism-policy-sec-cnt');
          head.appendChild(count);
          const input = el('textarea', 'ag-prism-modal-input');
          input.rows = 4;
          input.maxLength = 8000;
          input.placeholder = F.T('polInstrPh');
          input.setAttribute('aria-label', title);
          input.value = cur.instructions;
          const syncCount = () => { count.textContent = `${input.value.length} / 8000`; };
          const syncEnabled = (enabled) => {
            input.disabled = !enabled;
            if (enabled) input.classList.remove('ag-prism-policy-instr-off');
            else input.classList.add('ag-prism-policy-instr-off');
          };
          syncCount();
          syncEnabled(cur.instructionsEnabled);
          input.addEventListener('input', () => { cur.instructions = input.value; syncCount(); });
          secInstr.appendChild(head);
          secInstr.appendChild(makeSwitchRow(F.T('polInstrEnable'), '', cur.instructionsEnabled, (enabled) => {
            cur.instructionsEnabled = enabled;
            syncEnabled(enabled);
          }));
          secInstr.appendChild(input);
          scrollBody.appendChild(secInstr);
          scrollBody.appendChild(secPlugins);
          scrollBody.appendChild(secMcp);

          const secUi = el('div', 'ag-prism-policy-sec');
          secUi.appendChild(el('div', 'ag-prism-policy-sec-title', F.T('polUiSec')));
          secUi.appendChild(
            makeSwitchRow(
              F.T('polTelLbl'),
              F.T('polTelDesc'),
              draft.showTelemetryAboveComposer,
              (v) => { draft.showTelemetryAboveComposer = v; renderBody(); }
            )
          );
          secUi.appendChild(
            makeSwitchRow(
              F.T('polChipsLbl'),
              F.T('polChipsDesc'),
              draft.showStarterChips,
              (v) => { draft.showStarterChips = v; renderBody(); }
            )
          );
          scrollBody.appendChild(secUi);
          renderCatalog();
        };

        const renderCatalog = () => {
          const cur = draft[activeTab];
          const zeroLocked = activeTab === 'pure' && cur.zeroTools;
          clearNode(secPlugins);
          clearNode(secMcp);
          const pHead = el('div', 'ag-prism-policy-sec-title');
          pHead.appendChild(el('span', '', F.T('polPluginsHdr')));
          pHead.appendChild(
            el('span', 'ag-prism-policy-sec-cnt', F.T('polEnabledCnt', cur.allowedPlugins.length, hostCapabilities.plugins.length))
          );
          secPlugins.appendChild(pHead);
          if (catalogLoading) {
            secPlugins.appendChild(el('div', 'ag-prism-policy-empty', F.T('polPluginsLoading')));
          } else if (hostCapabilities.plugins.length === 0) {
            secPlugins.appendChild(el('div', 'ag-prism-policy-empty', F.T('polPluginsEmpty')));
          } else {
            const pSet = new Set(cur.allowedPlugins.map((x) => x.toLowerCase()));
            for (let i = 0; i < hostCapabilities.plugins.length; i++) {
              const p = hostCapabilities.plugins[i];
              const tags = [];
              if (p.isBuiltin) tags.push({ text: F.T('tagBuiltin') });
              if (p.disabled) tags.push({ text: F.T('tagDisabled') });
              if (p.hasRules) tags.push({ text: F.T('tagRules') });
              if (p.hasSkills) tags.push({ text: F.T('tagSkills') });
              if (p.hasMcp) tags.push({ text: F.T('tagHasTools') });
              if (p.hasHooks) tags.push({ text: F.T('tagHooksBlocked'), tone: 'warn' });
              secPlugins.appendChild(
                makeSwitchRow(
                  p.displayName,
                  p.description ? p.description.slice(0, 72) : p.name,
                  pSet.has(p.name.toLowerCase()),
                  (v) => {
                    cur.allowedPlugins = toggleInList(cur.allowedPlugins, p.name, v);
                    renderCatalog();
                  },
                  tags,
                  zeroLocked || p.disabled
                )
              );
            }
          }
          const mHead = el('div', 'ag-prism-policy-sec-title');
          mHead.appendChild(el('span', '', F.T('polMcpHdr')));
          mHead.appendChild(
            el('span', 'ag-prism-policy-sec-cnt', F.T('polEnabledCnt', cur.allowedMcps.length, hostCapabilities.mcps.length))
          );
          secMcp.appendChild(mHead);
          if (catalogLoading) {
            secMcp.appendChild(el('div', 'ag-prism-policy-empty', F.T('polMcpLoading')));
          } else if (hostCapabilities.mcps.length === 0) {
            secMcp.appendChild(el('div', 'ag-prism-policy-empty', F.T('polMcpEmpty')));
          } else {
            const mSet = new Set(cur.allowedMcps.map((x) => x.toLowerCase()));
            for (let i = 0; i < hostCapabilities.mcps.length; i++) {
              const m = hostCapabilities.mcps[i];
              const tags = [{ text: F.T('mcpToolCnt', m.toolCount) }];
              if (m.pluginName) tags.push({ text: m.pluginName });
              secMcp.appendChild(
                makeSwitchRow(
                  m.serverName,
                  m.status === 2 ? F.T('mcpReadyDesc') : F.T('mcpOnDemandDesc'),
                  mSet.has(m.serverName.toLowerCase()),
                  (v) => {
                    cur.allowedMcps = toggleInList(cur.allowedMcps, m.serverName, v);
                    renderCatalog();
                  },
                  tags,
                  zeroLocked
                )
              );
            }
          }
        };

        pureTabBtn.addEventListener('click', () => { activeTab = 'pure'; renderBody(); });
        sparkTabBtn.addEventListener('click', () => { activeTab = 'spark'; renderBody(); });

        const foot = el('div', 'ag-prism-modal-actions-row');
        const resetBtn = el('button', 'ag-prism-modal-btn', F.T('resetDefault'));
        resetBtn.type = 'button';
        resetBtn.setAttribute('data-variant', 'ghost');
        resetBtn.addEventListener('click', () => {
          draft.pure = { ...DEFAULT_CHAT_POLICY.pure, allowedPlugins: [], allowedMcps: [] };
          draft.spark = { ...DEFAULT_CHAT_POLICY.spark, allowedPlugins: [], allowedMcps: [] };
          draft.showTelemetryAboveComposer = true;
          draft.showStarterChips = true;
          renderBody();
        });
        const cancelBtn = el('button', 'ag-prism-modal-btn', F.T('cancel'));
        cancelBtn.type = 'button';
        cancelBtn.setAttribute('data-variant', 'ghost');
        cancelBtn.addEventListener('click', () => close());
        const saveBtn = el('button', 'ag-prism-modal-btn', F.T('saveAndApply'));
        saveBtn.type = 'button';
        saveBtn.setAttribute('data-variant', 'primary');
        saveBtn.addEventListener('click', async () => {
          saveBtn.disabled = true;
          try {
            const r = await F.callDaemonRpc('set-prefs', { patch: { chatPolicy: draft } });
            if (!r?.ok || box.parentElement !== S.activeModal) return;
            close();
            F.syncChatComposerChrome(false);
            F.showToast(F.T('savedToast'));
          } catch {


          } finally {
            saveBtn.disabled = false;
          }
        });
        foot.appendChild(resetBtn);
        foot.appendChild(cancelBtn);
        foot.appendChild(saveBtn);
        box.appendChild(foot);

        renderBody();
        void F.refreshHostCapabilities(true).then(() => {
          catalogLoading = false;
          if (box.parentElement === S.activeModal) renderCatalog();
        });
      });
    }

    function openSparkFencePopover(anchorEl) {
      const pop = el('div', 'ag-prism-sidebar-popover');
      const proj = (S.snapshot?.sparkProjects || []).find((p) => p.id === S.snapshot?.chatDraft?.sparkProjectId) || null;
      pop.appendChild(
        el(
          'div',
          'ag-prism-menu-note',
          proj && proj.sharedWithCode ? F.T('fenceSharedNote') : F.T('fenceSparkNote')
        )
      );
      pop.appendChild(el('div', 'ag-prism-menu-sep'));
      pop.appendChild(
        F.makeMenuItem('sliders', F.T('manageSparkCap'), () => {
          openChatPolicyModal('spark');
        })
      );
      F.mountPopover(pop, anchorEl, true);
    }

    function formatFileSize(bytes) {
      const n = Number(bytes) || 0;
      if (n < 1024) return `${n} B`;
      if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
      return `${(n / (1024 * 1024)).toFixed(1)} MB`;
    }

    function arrayBufferToBase64(buf) {
      const bytes = new Uint8Array(buf);
      let bin = '';
      const step = 0x8000;
      for (let i = 0; i < bytes.length; i += step) {
        bin += String.fromCharCode.apply(null, bytes.subarray(i, i + step));
      }
      return btoa(bin);
    }

    function clearPendingAttachments() {
      for (let i = 0; i < S.pendingAttachments.length; i++) {
        const a = S.pendingAttachments[i];
        if (a && a.previewUrl && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
          try { URL.revokeObjectURL(a.previewUrl); } catch {}
        }
      }
      S.pendingAttachments = [];
    }

    function renderPendingAttachments() {
      if (!host.chatHomeEl || !host.chatHomeEl._refs || !host.chatHomeEl._refs.attStrip) return;
      const strip = host.chatHomeEl._refs.attStrip;
      clearNode(strip);
      for (let i = 0; i < S.pendingAttachments.length; i++) {
        const att = S.pendingAttachments[i];
        const chip = el('div', 'ag-prism-att-chip');
        if (att.isImage && att.previewUrl) {
          const img = document.createElement('img');
          img.className = 'ag-prism-att-thumb';
          img.src = att.previewUrl;
          img.alt = att.name;
          chip.appendChild(img);
        } else {
          chip.appendChild(makeMonoSvg('file', 13));
        }
        chip.appendChild(el('span', 'ag-prism-att-name', att.name));
        const rm = el('button', 'ag-prism-att-rm');
        rm.type = 'button';
        rm.title = F.T('removeAtt');
        rm.appendChild(makeMonoSvg('x', 11));
        rm.addEventListener('click', (e) => {
          e.stopPropagation();
          if (att.previewUrl && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
            try { URL.revokeObjectURL(att.previewUrl); } catch {}
          }
          S.pendingAttachments = S.pendingAttachments.filter((x) => x.id !== att.id);
          renderPendingAttachments();
          F.renderChatHome();
        });
        chip.appendChild(rm);
        strip.appendChild(chip);
      }
      const ready = Boolean(S.composerText.trim() || S.pendingAttachments.length > 0);
      host.chatHomeEl._refs.sendBtn.setAttribute('data-ready', ready ? '1' : '0');
      host.chatHomeEl._refs.sendBtn.disabled = !ready;
    }

    async function addPendingAttachments(fileList) {
      const files = Array.from(fileList || []).filter(Boolean);
      if (files.length === 0) return;
      const textExtRe = /\.(txt|md|markdown|csv|json|xml|yaml|yml|html|htm|css|js|mjs|ts|tsx|py|java|go|rs|sql|log|ini|toml)$/i;
      let added = 0;
      for (let i = 0; i < files.length; i++) {
        if (S.pendingAttachments.length >= 6) {
          F.showToast(F.T('attMaxToast'));
          break;
        }
        const f = files[i];
        if (f.size > 10 * 1024 * 1024) {
          F.showToast(F.T('attTooLarge10', f.name));
          continue;
        }
        const mime = f.type || '';
        const isImage = mime.startsWith('image/');
        const isBinaryMedia = isImage || mime === 'application/pdf' || mime.startsWith('audio/') || mime.startsWith('video/');
        try {
          if (isBinaryMedia) {
            const ab = await f.arrayBuffer();
            const previewUrl =
              isImage && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function'
                ? URL.createObjectURL(f)
                : '';
            S.pendingAttachments.push({
              id: F.makeUuid(),
              name: f.name || (isImage ? `screenshot-${Date.now()}.png` : 'attachment'),
              mimeType: mime || 'application/octet-stream',
              size: f.size,
              isImage,
              bytes: new Uint8Array(ab),
              previewUrl,
            });
            added++;
          } else if (mime.startsWith('text/') || textExtRe.test(f.name || '')) {
            const txt = await f.text();
            S.pendingAttachments.push({
              id: F.makeUuid(),
              name: f.name || 'document.txt',
              mimeType: mime || 'text/plain',
              size: f.size,
              isImage: false,
              textContent: txt,
            });
            added++;
          } else {
            const ab = await f.arrayBuffer();
            S.pendingAttachments.push({
              id: F.makeUuid(),
              name: f.name || 'file',
              mimeType: mime || 'application/octet-stream',
              size: f.size,
              isImage: false,
              bytes: new Uint8Array(ab),
            });
            added++;
          }
        } catch {}
      }
      if (added > 0) {
        renderPendingAttachments();
        F.renderChatHome();
      }
    }

    async function importFilesToSpark(fileList, sparkProjectId) {
      const files = Array.from(fileList || []).filter(Boolean);
      if (!sparkProjectId || files.length === 0) return [];
      const imported = [];
      for (let i = 0; i < files.length; i++) {
        const f = files[i];
        if (f.size > 8 * 1024 * 1024) {
          F.showToast(F.T('attTooLarge8', f.name));
          continue;
        }
        try {
          const ab = await f.arrayBuffer();
          const b64 = arrayBufferToBase64(ab);
          const r = await F.callDaemonRpc('import-spark-file', {
            sparkProjectId,
            fileName: f.name || `file-${Date.now()}`,
            base64Data: b64,
          });
          if (r && r.ok && r.result && r.result.fileName) {
            imported.push(r.result.fileName);
          } else if (r && r.error && r.error.message) {
            F.showToast(r.error.message);
          }
        } catch {}
      }
      if (imported.length > 0) {
        const proj = (S.snapshot?.sparkProjects || []).find((p) => p.id === sparkProjectId);
        F.showToast(F.T('importedToast', imported.length, proj ? proj.name : 'Spark', imported[0]));
      }
      return imported;
    }

    function openChatFilePicker(importToSparkId) {
      const inp = document.createElement('input');
      inp.type = 'file';
      inp.multiple = true;
      inp.accept = importToSparkId
        ? '.pdf,.txt,.md,.csv,.json,.docx,.xlsx,.pptx,.png,.jpg,.jpeg,.webp,.html,.xml,.yaml,.yml'
        : 'image/*,.pdf,.txt,.md,.csv,.json,.xml,.yaml,.yml,.html,.css,.js,.ts,.py';
      inp.style.display = 'none';
      inp.addEventListener('change', async () => {
        const fl = inp.files;
        inp.remove();
        if (!fl || fl.length === 0) return;
        if (importToSparkId) {
          const names = await importFilesToSpark(fl, importToSparkId);
          if (names.length && host.chatHomeEl && host.chatHomeEl._refs) {
            const refStr = names.map((n) => `@${n}`).join(' ');
            S.composerText = S.composerText ? `${S.composerText} ${refStr}` : F.T('importPromptTpl', refStr);
            host.chatHomeEl._refs.input.textContent = S.composerText;
            F.renderChatHome();
          }
        } else {
          await addPendingAttachments(fl);
        }
      });
      document.body.appendChild(inp);
      inp.click();
    }

    function openSparkFilesPopover(anchorEl, sparkProjectId) {
      if (!sparkProjectId) {
        F.showToast(F.T('pickSparkFirst'));
        return;
      }
      const pop = el('div', 'ag-prism-sidebar-popover ag-prism-spark-files-pop');
      const proj = (S.snapshot?.sparkProjects || []).find((p) => p.id === sparkProjectId);
      pop.appendChild(el('div', 'ag-prism-menu-note', F.T('workFolderHdr', proj ? proj.name : 'Spark')));
      const listWrap = el('div', 'ag-prism-spark-files-list');
      listWrap.appendChild(el('div', 'ag-prism-policy-empty', F.T('loadingFiles')));
      pop.appendChild(listWrap);
      pop.appendChild(el('div', 'ag-prism-menu-sep'));
      pop.appendChild(
        F.makeMenuItem('upload', F.T('importLocalToDir'), () => {
          openChatFilePicker(sparkProjectId);
        })
      );
      pop.appendChild(
        F.makeMenuItem('external', F.T('openInSysFolder'), () => {
          void F.callDaemonRpc('reveal-spark-project', { sparkProjectId });
        })
      );
      F.mountPopover(pop, anchorEl, true);

      void F.callDaemonRpc('list-spark-files', { sparkProjectId }).then((res) => {
        if (!pop.isConnected) return;
        clearNode(listWrap);
        if (!res || !res.ok || !res.result) {
          listWrap.appendChild(el('div', 'ag-prism-policy-empty', F.T('cannotReadDir')));
          return;
        }
        const files = Array.isArray(res.result.files) ? res.result.files : [];
        if (files.length === 0) {
          listWrap.appendChild(el('div', 'ag-prism-policy-empty', F.T('emptyDirHint')));
          return;
        }
        for (let i = 0; i < files.length; i++) {
          const f = files[i];
          const row = el('button', 'ag-prism-menu-btn');
          row.type = 'button';
          const lead = el('span', 'ag-prism-menu-btn-lead');
          lead.appendChild(makeMonoSvg(f.isDir ? 'folder' : 'file', 13));
          lead.appendChild(el('span', 'ag-prism-sb-row-title', f.name));
          row.appendChild(lead);
          if (!f.isDir) row.appendChild(el('span', 'ag-prism-spark-file-size', formatFileSize(f.size)));
          row.addEventListener('click', (e) => {
            e.stopPropagation();
            F.closePopover();
            if (host.chatHomeEl && host.chatHomeEl._refs && host.chatHomeEl.getAttribute('data-visible') === '1') {
              S.composerText = S.composerText ? `${S.composerText} @${f.name} ` : F.T('fileRefPromptTpl', f.name);
              host.chatHomeEl._refs.input.textContent = S.composerText;
              F.renderChatHome();
              try { host.chatHomeEl._refs.input.focus(); } catch {}
            } else {
              if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
                void navigator.clipboard.writeText(`@${f.name}`).catch(() => {});
              }
              F.showToast(F.T('copiedFileRef', f.name));
            }
          });
          listWrap.appendChild(row);
        }
      });
    }

    function openChatPlusPopover(anchorEl) {
      const pop = el('div', 'ag-prism-sidebar-popover');
      pop.appendChild(
        F.makeMenuItem('paperclip', F.T('attachMediaMenu'), () => {
          openChatFilePicker(null);
        })
      );
      if (S.snapshot?.chatDraft?.kind === 'spark' && S.snapshot?.chatDraft?.sparkProjectId) {
        pop.appendChild(
          F.makeMenuItem('upload', F.T('importSparkMenu'), () => {
            openChatFilePicker(S.snapshot.chatDraft.sparkProjectId);
          })
        );
      }
      pop.appendChild(el('div', 'ag-prism-menu-sep'));
      pop.appendChild(
        F.makeMenuItem('sliders', F.T('chatCapExtMenu'), () => {
          openChatPolicyModal(F.resolveActiveChatKind());
        })
      );
      F.mountPopover(pop, anchorEl, true);
    }

    async function handleSendFirstMessage() {
      if (!S.snapshot || S.sendingFirst) return;
      const text = S.composerText.trim();
      if (!text && S.pendingAttachments.length === 0) return;
      const sendText = text || F.T('attDefaultPrompt');
      S.sendingFirst = true;
      host.pendingFirstAttachments = S.pendingAttachments.slice();
      if (host.chatHomeEl && host.chatHomeEl._refs) {
        host.chatHomeEl._refs.sendBtn.disabled = true;
      }
      try {
        if (!(await F.callDaemonRpc('get-state', {}))?.ok) return;
        if (F.doesDaemonNeedSync(F.getLiveCapabilities())) {
          await F.syncCatalogNow();
        }
        const res = await F.callDaemonRpc('send-chat-first', {
          message: sendText,
          draftRev: S.snapshot.draftRev,
          navRev: S.snapshot.navRev,
          modelId: S.selectedModel,
          effort: S.selectedEffort,
        });
        if (res && res.ok && res.result && res.result.status === 'succeeded') {
          S.composerText = '';
          clearPendingAttachments();
          if (host.chatHomeEl && host.chatHomeEl._refs) {
            runGuarded(() => {
              host.chatHomeEl._refs.input.textContent = '';
              renderPendingAttachments();
              host.chatHomeEl._refs.sendBtn.setAttribute('data-ready', '0');
            });
          }
          if (res.result.view) {
            F.navigateHostRoute(res.result.view);
            F.scheduleCatalogSync();
          }
        }
      } finally {
        host.pendingFirstAttachments = [];
        S.sendingFirst = false;
        F.renderChatHome();
      }
    }

    F.openChatPolicyModal = openChatPolicyModal;
    F.openSparkFencePopover = openSparkFencePopover;
    F.clearPendingAttachments = clearPendingAttachments;
    F.addPendingAttachments = addPendingAttachments;
    F.importFilesToSpark = importFilesToSpark;
    F.openSparkFilesPopover = openSparkFilesPopover;
    F.openChatPlusPopover = openChatPlusPopover;
    F.handleSendFirstMessage = handleSendFirstMessage;
  };
})(typeof window !== 'undefined' ? window : globalThis);
