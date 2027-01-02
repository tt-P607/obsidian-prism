// Sidebar Studio Channel 3 module: 09-modals-and-menus.js
(function (root) {
  'use strict';
  const W = root || (typeof window !== 'undefined' ? window : globalThis);
  const parts = (W.__agPrismSidebarParts = W.__agPrismSidebarParts || Object.create(null));
  parts.registerModalsAndMenus = function registerModalsAndMenus(ctx) {
    const { S, F, host, selectedBatchIds, el, makeMonoSvg } = ctx;
    function makeMenuItem(iconName, label, onClick, danger) {
      const btn = el('button', 'ag-prism-menu-btn');
      btn.type = 'button';
      if (danger) btn.setAttribute('data-danger', '1');
      const lead = el('span', 'ag-prism-menu-btn-lead');
      if (iconName) lead.appendChild(makeMonoSvg(iconName, 13));
      lead.appendChild(el('span', '', label));
      btn.appendChild(lead);
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        F.closePopover();
        onClick();
      });
      return btn;
    }

    function openRenameModal(titleText, initialValue, placeholder, onSubmit) {
      F.openModal((box, close) => {
        box.appendChild(el('h3', 'ag-prism-modal-title', titleText));
        const inp = el('input', 'ag-prism-modal-input');
        inp.type = 'text';
        inp.value = initialValue || '';
        inp.placeholder = placeholder || F.T('renamePhDef');
        box.appendChild(inp);
        const submit = () => {
          const v = inp.value.trim();
          if (!v) return;
          close();
          onSubmit(v);
        };
        inp.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') { e.preventDefault(); submit(); }
          else if (e.key === 'Escape') { e.preventDefault(); close(); }
        });
        const row = el('div', 'ag-prism-modal-actions-row');
        const cancelBtn = el('button', 'ag-prism-modal-btn', F.T('cancel'));
        cancelBtn.type = 'button';
        cancelBtn.setAttribute('data-variant', 'ghost');
        cancelBtn.addEventListener('click', () => close());
        const okBtn = el('button', 'ag-prism-modal-btn', F.T('save'));
        okBtn.type = 'button';
        okBtn.setAttribute('data-variant', 'primary');
        okBtn.addEventListener('click', submit);
        row.appendChild(cancelBtn);
        row.appendChild(okBtn);
        box.appendChild(row);
        setTimeout(() => {
          try { inp.focus(); inp.select(); } catch {}
        }, 20);
      });
    }

    function buildModalBtn(label, { variant = '', icon = '', onClick } = {}) {
      const btn = icon ? el('button', 'ag-prism-modal-btn') : el('button', 'ag-prism-modal-btn', label);
      btn.type = 'button';
      if (variant) btn.setAttribute('data-variant', variant);
      if (icon) {
        btn.appendChild(makeMonoSvg(icon, 13.5));
        btn.appendChild(el('span', '', label));
      }
      if (typeof onClick === 'function') btn.addEventListener('click', onClick);
      return btn;
    }

    function openDeleteSessionModal(item) {
      F.openModal((box, close) => {
        box.appendChild(el('h3', 'ag-prism-modal-title', F.T('delChatTitle')));
        box.appendChild(
          el('p', 'ag-prism-modal-body', F.T('delChatBody', item.title || item.cascadeId))
        );
        const actions = el('div', 'ag-prism-modal-actions');
        if (!item.archived) {
          actions.appendChild(
            buildModalBtn(F.T('switchToArchive'), {
              variant: 'primary',
              icon: 'archive',
              onClick: async () => {
                close();
                const r = await F.callDaemonRpc('archive-chat-session', { cascadeId: item.cascadeId, archived: true });
                if (r && r.ok) {
                  if (r.result?.navigatedFallback) F.navigateHostRoute('/');
                  F.showToast(F.T('archivedToast'));
                }
              },
            })
          );
        }
        actions.appendChild(
          buildModalBtn(F.T('delChatConfirm'), {
            variant: 'danger',
            icon: 'trash',
            onClick: async () => {
              close();
              const r = await F.callDaemonRpc('delete-chat-session', { cascadeId: item.cascadeId });
              if (r && r.ok) {
                if (r.result?.navigatedFallback) F.navigateHostRoute('/');
                F.showToast(F.T('delChatToast'));
                F.scheduleCatalogSync();
              }
            },
          })
        );
        actions.appendChild(buildModalBtn(F.T('cancel'), { variant: 'ghost', onClick: () => close() }));
        box.appendChild(actions);
      });
    }

    function openDeleteFolderModal(folder) {
      const count = Array.isArray(folder.items) ? folder.items.length : 0;
      const runDelete = async (childAction) => {
        const r = await F.callDaemonRpc('delete-knowledge-folder', { folderId: folder.id, childAction });
        if (r && r.ok) {
          if (r.result?.navigatedFallback) F.navigateHostRoute('/');
          F.showToast(
            childAction === 'delete'
              ? F.T('delFolderToastDel', count)
              : childAction === 'archive'
              ? F.T('delFolderToastArch', count)
              : F.T('delFolderToast')
          );
          F.scheduleCatalogSync();
        }
      };
      F.openModal((box, close) => {
        box.appendChild(el('h3', 'ag-prism-modal-title', F.T('delFolderTitle', folder.name)));
        if (count === 0) {
          box.appendChild(el('p', 'ag-prism-modal-body', F.T('delFolderEmpty')));
          const row = el('div', 'ag-prism-modal-actions-row');
          row.appendChild(buildModalBtn(F.T('cancel'), { variant: 'ghost', onClick: () => close() }));
          row.appendChild(
            buildModalBtn(F.T('delFolderBtn'), {
              variant: 'danger',
              onClick: () => {
                close();
                void runDelete('move-to-root');
              },
            })
          );
          box.appendChild(row);
          return;
        }
        box.appendChild(el('p', 'ag-prism-modal-body', F.T('delFolderHas', count)));
        const actions = el('div', 'ag-prism-modal-actions');
        actions.appendChild(
          buildModalBtn(F.T('delFolderOnly', count), {
            variant: 'primary',
            icon: 'folderMove',
            onClick: () => {
              close();
              void runDelete('move-to-root');
            },
          })
        );
        actions.appendChild(
          buildModalBtn(F.T('delFolderArchAll', count), {
            icon: 'archive',
            onClick: () => {
              close();
              void runDelete('archive');
            },
          })
        );
        actions.appendChild(
          buildModalBtn(F.T('delFolderDelAll', count), {
            variant: 'danger',
            icon: 'trash',
            onClick: () => {
              close();
              void runDelete('delete');
            },
          })
        );
        actions.appendChild(buildModalBtn(F.T('cancel'), { variant: 'ghost', onClick: () => close() }));
        box.appendChild(actions);
      });
    }

    function openDeleteSparkModal(project) {
      const count = Array.isArray(project.items) ? project.items.length : 0;
      const runUnlink = async (childAction) => {
        const r = await F.callDaemonRpc('unlink-spark-project', { sparkProjectId: project.id, childAction });
        if (r && r.ok) {
          if (r.result?.navigatedFallback) F.navigateHostRoute('/');
          F.showToast(
            childAction === 'delete'
              ? F.T('delWsToastDel', count)
              : childAction === 'archive'
              ? F.T('delWsToastArch', count)
              : F.T('delWsToast')
          );
          F.scheduleCatalogSync();
        }
      };
      F.openModal((box, close) => {
        box.appendChild(el('h3', 'ag-prism-modal-title', F.T('delWsTitle', project.name)));
        if (count === 0) {
          box.appendChild(el('p', 'ag-prism-modal-body', F.T('delWsEmpty')));
          box.appendChild(el('div', 'ag-prism-modal-note', F.T('delWsNoteEmpty')));
          const row = el('div', 'ag-prism-modal-actions-row');
          row.appendChild(buildModalBtn(F.T('cancel'), { variant: 'ghost', onClick: () => close() }));
          row.appendChild(
            buildModalBtn(F.T('confirmRemove'), {
              variant: 'danger',
              onClick: () => {
                close();
                void runUnlink('unbind');
              },
            })
          );
          box.appendChild(row);
          return;
        }
        box.appendChild(el('p', 'ag-prism-modal-body', F.T('delWsHas', count)));
        box.appendChild(el('div', 'ag-prism-modal-note', F.T('delWsNoteHas')));
        const actions = el('div', 'ag-prism-modal-actions');
        actions.appendChild(
          buildModalBtn(F.T('delWsUnbind', count), {
            variant: 'primary',
            icon: 'folderMove',
            onClick: () => {
              close();
              void runUnlink('unbind');
            },
          })
        );
        actions.appendChild(
          buildModalBtn(F.T('delWsArchAll', count), {
            icon: 'archive',
            onClick: () => {
              close();
              void runUnlink('archive');
            },
          })
        );
        actions.appendChild(
          buildModalBtn(F.T('delWsDelAll', count), {
            variant: 'danger',
            icon: 'trash',
            onClick: () => {
              close();
              void runUnlink('delete');
            },
          })
        );
        actions.appendChild(buildModalBtn(F.T('cancel'), { variant: 'ghost', onClick: () => close() }));
        box.appendChild(actions);
      });
    }

    async function exportChatMarkdown(item) {
      const ls = F.getHostLsClient();
      const wrap = host.lsWrapper;
      try {
        let res = null;
        if (wrap && typeof wrap.convertTrajectoryToMarkdown === 'function') {
          res = await wrap.convertTrajectoryToMarkdown({ cascadeId: item.cascadeId });
        } else if (ls && typeof ls.convertTrajectoryToMarkdown === 'function') {
          res = await ls.convertTrajectoryToMarkdown({ cascadeId: item.cascadeId });
        }
        const md = typeof res === 'string' ? res : typeof res?.markdown === 'string' ? res.markdown : '';
        if (!md) {
          F.showToast(F.T('exportEmpty'));
          return;
        }
        if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
          await navigator.clipboard.writeText(md).catch(() => {});
        }
        if (typeof Blob !== 'undefined' && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
          const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          const safeName = String(item.title || item.cascadeId).replace(/[\\/:*?"<>|]/g, '_').slice(0, 60);
          a.download = `${safeName}.md`;
          a.click();
          setTimeout(() => { try { URL.revokeObjectURL(url); } catch {} }, 1500);
        }
        F.showToast(F.T('exportOk'));
      } catch {
        F.showToast(F.T('exportFail'));
      }
    }

    function openChatSessionMenu(item, anchorEl) {
      const pop = el('div', 'ag-prism-sidebar-popover');
      if (item.status === 'running') {
        pop.appendChild(
          makeMenuItem('stop', F.T('stopRun'), () => {
            void F.callDaemonRpc('cancel-chat-session', { cascadeId: item.cascadeId }).then((r) => {
              if (r && r.ok) F.showToast(F.T('stopRequested'));
            });
          })
        );
        pop.appendChild(el('div', 'ag-prism-menu-sep'));
      }
      if (!item.archived) {
        pop.appendChild(
          makeMenuItem('pin', item.pinned ? F.T('unpinChat') : F.T('pinChat'), () => {
            void F.callDaemonRpc('pin-chat-session', { cascadeId: item.cascadeId, pinned: !item.pinned });
          })
        );
      }
      pop.appendChild(
        makeMenuItem('edit', F.T('renameChat'), () => {
          openRenameModal(F.T('renameChat'), item.title || '', F.T('renameChatPh'), (newTitle) => {
            void F.callDaemonRpc('rename-chat-session', { cascadeId: item.cascadeId, title: newTitle });
          });
        })
      );
      if (!item.archived && item.placement?.kind === 'knowledge') {
        const folders = (S.snapshot && S.snapshot.knowledgeFolders) || [];
        if (folders.length > 0 || item.placement?.folderId) {
          pop.appendChild(el('div', 'ag-prism-menu-sep'));
          if (item.placement?.folderId) {
            pop.appendChild(
              makeMenuItem('folderMove', F.T('moveToPure'), () => {
                void F.callDaemonRpc('move-chat-session', {
                  cascadeId: item.cascadeId,
                  placement: { kind: 'knowledge', folderId: null },
                });
              })
            );
          }
          for (let i = 0; i < folders.length; i++) {
            const f = folders[i];
            if (item.placement?.folderId === f.id) continue;
            pop.appendChild(
              makeMenuItem('folder', F.T('moveToFolder', f.name), () => {
                void F.callDaemonRpc('move-chat-session', {
                  cascadeId: item.cascadeId,
                  placement: { kind: 'knowledge', folderId: f.id },
                });
              })
            );
          }
        }
      }
      pop.appendChild(el('div', 'ag-prism-menu-sep'));
      pop.appendChild(
        makeMenuItem('download', F.T('exportMd'), () => {
          void exportChatMarkdown(item);
        })
      );
      pop.appendChild(
        makeMenuItem(item.archived ? 'restore' : 'archive', item.archived ? F.T('restoreChat') : F.T('archiveChat'), () => {
          void F.callDaemonRpc('archive-chat-session', {
            cascadeId: item.cascadeId,
            archived: !item.archived,
          }).then((r) => {
            if (r && r.ok) {
              if (r.result?.navigatedFallback) F.navigateHostRoute('/');
              F.showToast(item.archived ? F.T('restoredToast') : F.T('archivedToast'));
            }
          });
        })
      );
      pop.appendChild(
        makeMenuItem('trash', F.T('permDelete'), () => {
          openDeleteSessionModal(item);
        }, true)
      );
      F.mountPopover(pop, anchorEl, false);
    }

    function openNewChatDraft(draft) {
      S.greetingSeed = Math.floor(Math.random() * 100);
      void F.callDaemonRpc('navigate', { mode: 'chat', view: '/', navRev: S.snapshot.navRev }).then(() => {
        void F.callDaemonRpc('set-chat-draft', { draft, navRev: S.snapshot.navRev, draftRev: S.snapshot.draftRev });
      });
      F.navigateHostRoute('/');
    }

    function openKnowledgeFolderMenu(folder, anchorEl) {
      const pop = el('div', 'ag-prism-sidebar-popover');
      pop.appendChild(
        makeMenuItem('plus', F.T('newChatInFolder'), () => {
          openNewChatDraft({ kind: 'knowledge', folderId: folder.id, sparkProjectId: null });
        })
      );
      pop.appendChild(
        makeMenuItem('edit', F.T('renameFolder'), () => {
          openRenameModal(F.T('renameFolder'), folder.name, F.T('renameFolderPh'), (newName) => {
            void F.callDaemonRpc('rename-knowledge-folder', { folderId: folder.id, name: newName });
          });
        })
      );
      pop.appendChild(el('div', 'ag-prism-menu-sep'));
      pop.appendChild(
        makeMenuItem('trash', F.T('deleteFolderMenu'), () => {
          openDeleteFolderModal(folder);
        }, true)
      );
      F.mountPopover(pop, anchorEl, false);
    }

    function openSparkWorkspaceMenu(project, anchorEl) {
      const pop = el('div', 'ag-prism-sidebar-popover');
      pop.appendChild(
        makeMenuItem('plus', F.T('newChatInWs'), () => {
          openNewChatDraft({ kind: 'spark', folderId: null, sparkProjectId: project.id });
        })
      );
      pop.appendChild(
        makeMenuItem('edit', F.T('renameWs'), () => {
          openRenameModal(F.T('renameWsTitle'), project.name, F.T('renameWsPh'), (newName) => {
            void F.callDaemonRpc('rename-spark-project', { sparkProjectId: project.id, name: newName });
          });
        })
      );
      pop.appendChild(
        makeMenuItem('file', F.T('previewImportFiles'), () => {
          F.openSparkFilesPopover(anchorEl, project.id);
        })
      );
      pop.appendChild(
        makeMenuItem('external', F.T('openInFolder'), () => {
          void F.callDaemonRpc('reveal-spark-project', { sparkProjectId: project.id });
        })
      );
      pop.appendChild(el('div', 'ag-prism-menu-sep'));
      pop.appendChild(
        makeMenuItem('trash', F.T('delUnlinkWsMenu'), () => {
          openDeleteSparkModal(project);
        }, true)
      );
      F.mountPopover(pop, anchorEl, false);
    }

    async function runBatchChatOp(op, ids, extra) {
      const r = await F.callDaemonRpc('batch-chat-sessions', {
        op,
        cascadeIds: ids,
        ...(extra || {}),
      });
      if (r && r.ok && r.result) {
        const okN = Array.isArray(r.result.succeededIds) ? r.result.succeededIds.length : 0;
        const skN = Array.isArray(r.result.skippedIds) ? r.result.skippedIds.length : 0;
        if (r.result.navigatedFallback) F.navigateHostRoute('/');
        selectedBatchIds.clear();
        S.multiSelectMode = false;
        if (host.chatPaneRefs && host.chatPaneRefs.batchBtn) host.chatPaneRefs.batchBtn.style.color = '';
        const kDone = op === 'delete' ? 'batchDelDone' : op === 'archive' ? 'batchArchDone' : 'batchMoveDone';
        const kSkip = op === 'delete' ? 'batchDelSkip' : op === 'archive' ? 'batchArchSkip' : 'batchMoveSkip';
        F.showToast(skN > 0 ? F.T(kSkip, okN, skN) : F.T(kDone, okN));
        F.scheduleCatalogSync();
        F.renderChatSidebarList();
      }
    }

    F.makeMenuItem = makeMenuItem;
    F.openRenameModal = openRenameModal;
    F.exportChatMarkdown = exportChatMarkdown;
    F.openChatSessionMenu = openChatSessionMenu;
    F.openNewChatDraft = openNewChatDraft;
    F.openKnowledgeFolderMenu = openKnowledgeFolderMenu;
    F.openSparkWorkspaceMenu = openSparkWorkspaceMenu;
    F.runBatchChatOp = runBatchChatOp;
  };
})(typeof window !== 'undefined' ? window : globalThis);
