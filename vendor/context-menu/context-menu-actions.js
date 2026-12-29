// Obsidian Prism -- Ch16 Restored Flat File/Link/Diff Actions (vendor/context-menu/context-menu-actions.js)
(function (root) {
  'use strict';
  const G = root || (typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : null);
  if (!G) return;

  const str = (v) => (typeof v === 'string' ? v.trim() : '');
  const ga = (e, k) => str(e?.getAttribute?.(k));
  const isFn = (v) => typeof v === 'function';
  const mk = (id, icon, label, run) => ({ id, icon, label, run });
  const getOmni = (win, env) => env?.omni || win?.__agPrismOmni || G.__agPrismOmni || null;
  const dispatchEv = (win, target, name, opts) => {
    const EV = win?.Event || (typeof Event === 'function' ? Event : null);
    if (EV && isFn(target?.dispatchEvent)) target.dispatchEvent(opts ? new EV(name, opts) : new EV(name));
  };
  function isSideStageReady(win, env) {
    const cv = env?.cfg?.sideStage ?? win?.__agPrism?.getState?.()?.cfg?.sideStage;
    if (cv === 'off' || cv === false) return false;
    const ss = win?.__agPrismSideStage || G.__agPrismSideStage;
    if (!ss || !isFn(ss.startCapture)) return false;
    const d = isFn(ss.getDebugState) ? ss.getDebugState() : null;
    return !(d && (d.enabled === false || d.dead === true));
  }

  function cleanFileRef(raw) {
    const s = str(raw);
    if (!s) return '';
    if (/^https?:\/\//i.test(s)) {
      try {
        const u = new (G?.URL || URL)(s);
        if ((u.hostname === '127.0.0.1' || u.hostname === 'localhost') && u.searchParams.get('path')) {
          return cleanFileRef(u.searchParams.get('path'));
        }
      } catch {}
      return '';
    }
    const m = s.match(/^(?:file:\/\/|vscode-file:\/\/(?:vscode-app)?|antigravity-ide:\/\/file\/?)/i);
    if (!m) return (/^(?:data|blob|javascript|mailto|ms-[a-z-]+):/i.test(s) ? '' : s);
    try {
      let p = decodeURIComponent(s.slice(m[0].length));
      if (/^\/[A-Za-z]:/.test(p)) p = p.slice(1);
      return p;
    } catch {
      return s.slice(m[0].length);
    }
  }

  function resolveTargetRef(ctx) {
    return str(ctx?.uri || ctx?.filePath || ctx?.href || ctx?.rawUri || ctx?.label);
  }

  function stripLineSuffix(p) {
    return String(p || '').replace(/(?::\d+(?::\d+)?|#L\d+(?:C\d+)?(?:-L?\d+(?:C\d+)?)?)$/i, '');
  }

  function computeFallbackRel(absPath, doc) {
    const clean = cleanFileRef(absPath).replace(/\\/g, '/');
    const rootAttr = str(doc?.documentElement?.getAttribute?.('data-workspace-root') || doc?.body?.getAttribute?.('data-workspace-root'));
    if (rootAttr) {
      const nr = rootAttr.replace(/\\/g, '/').replace(/\/+$/, '');
      if (clean.toLowerCase().startsWith(nr.toLowerCase() + '/')) return clean.slice(nr.length + 1);
    }
    return clean;
  }

  async function resolveAbsPath(rawRef, omni) {
    const raw = cleanFileRef(rawRef);
    if (!raw) return '';
    if (isFn(omni?.resolvePath)) {
      try {
        const res = await omni.resolvePath(stripLineSuffix(raw));
        const resolved = str(res?.resolvedPath || res?.path || (typeof res === 'string' ? res : ''));
        if (resolved) return resolved;
      } catch {}
    }
    return raw;
  }

  async function copyPath(ctx, mode, deps) {
    const { doc, win, env, t, copyWithToast } = deps;
    const omni = getOmni(win, env);
    const rawRef = resolveTargetRef(ctx);
    const abs = await resolveAbsPath(rawRef, omni);
    let out = abs;
    if (mode === 'rel') {
      if (isFn(omni?.toRelativePath)) {
        try { out = str(omni.toRelativePath(abs || rawRef)) || computeFallbackRel(abs || rawRef, doc); } catch { out = computeFallbackRel(abs || rawRef, doc); }
      } else {
        out = computeFallbackRel(abs || rawRef, doc);
      }
    }
    return copyWithToast(win, out, env, t('copied'), t('copyFailedToast'));
  }

  function openSidebarTarget(ctx, rawRef, omni) {
    if (isFn(omni?.openFile) && rawRef) return omni.openFile(rawRef, { mode: 'workbench' });
    if (isFn(ctx?.node?.click)) {
      ctx.node.setAttribute?.('data-ag-bypass-inline-diff', '1');
      try { ctx.node.click(); return true; } finally { ctx.node.removeAttribute?.('data-ag-bypass-inline-diff'); }
    }
    return false;
  }

  function mentionTarget(ctx, rawRef, omni, quoteToComposer, env, doc) {
    const clean = cleanFileRef(rawRef);
    if (isFn(omni?.insertFileMention) && clean) return !!omni.insertFileMention(stripLineSuffix(clean));
    return quoteToComposer(clean || ctx?.label || '', env, doc);
  }

  function buildFileTail(ctx, rawRef, clean, omni, deps) {
    const { doc, env, t, quoteToComposer } = deps;
    return [
      mk('revealFolder', 'revealFolder', t('revealFolder'), () => (omni?.revealInFolder ? omni.revealInFolder(stripLineSuffix(clean), ctx.rawUri || ctx.uri || rawRef) : openSidebarTarget(ctx, rawRef, omni))),
      { separator: true },
      mk('copyFilePath', 'copy', t('copyFilePath'), () => copyPath(ctx, 'abs', deps)),
      mk('copyRelPath', 'relPath', t('copyRelPath'), () => copyPath(ctx, 'rel', deps)),
      mk('mentionInChat', 'atSign', t('mentionInChat'), () => mentionTarget(ctx, rawRef, omni, quoteToComposer, env, doc)),
    ];
  }

  function buildFileChipFlatMenu(ctx, deps) {
    const { win, env, t } = deps;
    const omni = getOmni(win, env), rawRef = resolveTargetRef(ctx), clean = cleanFileRef(rawRef);
    return [
      mk('openInSidebar', 'sidebarPanel', t('openInSidebar'), () => openSidebarTarget(ctx, rawRef, omni)),
      mk('openExternalRun', 'play', t('openExternalRun'), () => (omni?.openExternal ? omni.openExternal(stripLineSuffix(clean)) : win?.open?.(ctx.uri || clean, '_blank', 'noopener,noreferrer'))),
      ...buildFileTail(ctx, rawRef, clean, omni, deps),
    ];
  }

  function buildDiffChipFlatMenu(ctx, deps) {
    const { win, env, t, openTurnAllDiffs } = deps;
    const omni = getOmni(win, env), rawRef = resolveTargetRef(ctx), clean = cleanFileRef(rawRef);
    return [
      mk('openTurnDiff', 'diff', t('openTurnDiff'), () => openTurnAllDiffs(ctx, env)),
      mk('toggleDiff', 'togglePreviewSource', ctx.isExpanded ? t('collapseDiff') : t('expandDiff'), () => ctx.node?.click?.()),
      mk('openInSidebar', 'sidebarPanel', t('openInSidebar'), () => openSidebarTarget(ctx, rawRef, omni)),
      ...buildFileTail(ctx, rawRef, clean, omni, deps),
    ];
  }

  function safeHttpUrl(raw) {
    const s = str(raw);
    if (!/^https?:\/\/\S/i.test(s)) return '';
    const UrlCtor = G?.URL || (typeof URL === 'function' ? URL : null);
    if (!UrlCtor) return s;
    try {
      const u = new UrlCtor(s);
      return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : '';
    } catch {
      return '';
    }
  }

  function buildWebLinkFlatMenu(ctx, deps) {
    const { win, env, t, copyWithToast } = deps;
    const omni = getOmni(win, env);
    const url = safeHttpUrl(ctx?.href || ctx?.uri || ctx?.label);
    if (!url) return [];
    const mdTitle = str(ctx?.label || ctx?.selectedText) || url;
    const cp = (v) => copyWithToast(win, v, env, t('copied'), t('copyFailedToast'));
    return [
      mk('openInBuiltinBrowser', 'globe', t('openInBuiltinBrowser'), () => (omni?.openInBuiltinBrowser ? omni.openInBuiltinBrowser(url) : (env.onAuxAction ? env.onAuxAction('open-link', ctx) : ctx.node?.click?.()))),
      mk('openInSystemBrowser', 'openExternal', t('openInSystemBrowser'), () => (omni?.openExternal ? omni.openExternal(url) : win?.open?.(url, '_blank', 'noopener,noreferrer'))),
      { separator: true },
      mk('copyLink', 'copy', t('copyLink'), () => cp(url)),
      mk('copyMarkdownLink', 'markdown', t('copyMarkdownLink'), () => cp('[' + mdTitle + '](' + url + ')')),
    ];
  }

  function findLexCmd(lex, name) {
    if (!isFn(lex?._commands?.keys)) return null;
    for (const k of lex._commands.keys()) { if (k && k.type === name) return k; }
    return null;
  }

  function restoreRangeIntoEditor(doc, win, ed, rng) {
    if (!rng || !ed) return false;
    const sel = doc?.getSelection?.() || win?.getSelection?.();
    if (!isFn(sel?.removeAllRanges) || !isFn(sel?.addRange)) return false;
    try {
      if (isFn(ed.contains) && !ed.contains(rng.startContainer)) return false;
      sel.removeAllRanges();
      sel.addRange(rng);
      dispatchEv(win, doc, 'selectionchange');
      return true;
    } catch { return false; }
  }

  function selectAllComposer(ctx, deps) {
    const { doc, win, strictFocus } = deps;
    const ed = ctx?.editor;
    if (!ed) return false;
    try { strictFocus?.allowReturnFocus?.(doc, ed, 280); } catch {}
    try { ed.focus?.({ preventScroll: true }); } catch { try { ed.focus?.(); } catch {} }
    if (ed.tagName === 'TEXTAREA' || ed.tagName === 'INPUT') {
      const len = String(ed.value || '').length;
      if (isFn(ed.setSelectionRange)) ed.setSelectionRange(0, len);
      else if (isFn(ed.select)) ed.select();
      else { ed.selectionStart = 0; ed.selectionEnd = len; }
      return true;
    }
    const lex = ed.__lexicalEditor;
    const selAllCmd = findLexCmd(lex, 'SELECT_ALL_COMMAND');
    if (isFn(lex?.dispatchCommand) && selAllCmd && lex.dispatchCommand(selAllCmd, null)) return true;
    if (isFn(doc?.createRange) && isFn(win?.getSelection)) {
      const r = doc.createRange();
      r.selectNodeContents?.(ed);
      const sel = win.getSelection();
      sel?.removeAllRanges?.();
      sel?.addRange?.(r);
      return true;
    }
    return !!doc?.execCommand?.('selectAll');
  }

  async function cutComposerSelection(ctx, deps) {
    const { doc, win, env, t, writeClipboard, draftDom, strictFocus } = deps;
    const ed = ctx?.editor;
    if (!ed) return false;
    const copy = async (text) => {
      if (!text) return false;
      if (await writeClipboard(win, text)) return true;
      env?.onToast?.(t('copyFailedToast'), 'warn');
      return false;
    };
    const finish = (deleted) => {
      env?.onToast?.(t(deleted ? 'cutDone' : 'copied'), 'ok');
      return deleted;
    };
    try { strictFocus?.allowReturnFocus?.(doc, ed, 280); } catch {}
    try { ed.focus?.({ preventScroll: true }); } catch {}
    if ((ed.tagName === 'TEXTAREA' || ed.tagName === 'INPUT') && typeof ed.selectionStart === 'number') {
      const v = String(ed.value || ''), a = ed.selectionStart, b = ed.selectionEnd || a;
      if (!await copy(v.slice(a, b))) return false;
      if (ed.isConnected === false || ed.value !== v || ed.selectionStart !== a || ed.selectionEnd !== b) return finish(false);
      if (isFn(ed.setRangeText)) {
        ed.setRangeText('', a, b, 'start');
        dispatchEv(win, ed, 'input', { bubbles: true });
      } else {
        const next = v.slice(0, a) + v.slice(b);
        if (isFn(draftDom?.writeEditorPlainText)) draftDom.writeEditorPlainText(win, doc, ed, next);
        else ed.value = next;
      }
      return finish(true);
    }
    if (ctx?.savedRange && !restoreRangeIntoEditor(doc, win, ed, ctx.savedRange)) return false;
    const selection = () => doc?.getSelection?.() || win?.getSelection?.();
    const before = selection();
    if (!before || before.isCollapsed) return false;
    const { anchorNode, anchorOffset, focusNode, focusOffset } = before;
    if (anchorNode && (!ed.contains(anchorNode) || !ed.contains(focusNode))) return false;
    // Chromium collapses indentation in Selection.toString(). Keep rendered line breaks across blocks.
    const range = before.rangeCount && before.getRangeAt?.(0);
    const rendered = before.toString(), content = ed.textContent;
    const text = range && range.startContainer === range.endContainer && range.startContainer?.nodeType === 3
      ? range.toString() : rendered;
    if (!await copy(text)) return false;
    const sel = selection();
    if (ed.isConnected === false || content !== ed.textContent || !sel || sel.isCollapsed ||
        sel.anchorNode !== anchorNode || sel.anchorOffset !== anchorOffset ||
        sel.focusNode !== focusNode || sel.focusOffset !== focusOffset || sel.toString() !== rendered ||
        (anchorNode && (!ed.contains(anchorNode) || !ed.contains(focusNode)))) return finish(false);
    const lex = ed.__lexicalEditor;
    const insCmd = findLexCmd(lex, 'CONTROLLED_TEXT_INSERTION_COMMAND');
    let deleted = false;
    if (isFn(lex?.dispatchCommand) && insCmd) {
      const runIns = () => { deleted = !!lex.dispatchCommand(insCmd, ''); };
      if (isFn(lex.update)) lex.update(runIns, { discrete: true }); else runIns();
    }
    if (!deleted) {
      // Preserve adjacent spaces when the browser normalizes a plain contenteditable deletion.
      const style = !lex && text !== rendered && ed.style, old = style?.whiteSpace;
      try {
        if (style) style.whiteSpace = 'pre-wrap';
        deleted = !!doc?.execCommand?.('delete');
      } catch {} finally { if (style) style.whiteSpace = old; }
    }
    if (!deleted && sel && !sel.isCollapsed) {
      try { sel.deleteFromDocument(); deleted = true; } catch {}
    }
    return finish(deleted);
  }

  function readFiberFileRef(el) {
    if (!el || typeof Object.keys !== 'function') return '';
    try {
      const key = Object.keys(el).find((k) => k.startsWith('__reactFiber$') || k.startsWith('__reactProps$'));
      let f = key ? el[key] : null;
      for (let i = 0; f && i < 8; i++, f = f.return) {
        const p = f.memoizedProps || f.pendingProps || f;
        for (const cand of [p?.fileUri, p?.filePath, p?.uri, p?.path, p?.tab?.fileUri, p?.tab?.filePath, p?.tab?.uri, p?.tab?.content?.fileUri, p?.tab?.content?.filePath, p?.tab?.content?.uri]) {
          if (typeof cand === 'string' && cand.trim()) return cand.trim();
        }
      }
    } catch {}
    return '';
  }

  function isTabElementActive(el, ctx) {
    if (!el) return false;
    if (el.getAttribute?.('aria-selected') === 'true' || el.getAttribute?.('data-active') === '1') return true;
    const tid = el.getAttribute?.('data-tab-id');
    if (tid && ctx?.stripEl) {
      const stripActive = ctx.stripEl.getAttribute?.('data-active-tab-id');
      if (stripActive && stripActive === tid) return true;
    }
    try {
      const fk = Object.keys(el).find((k) => k.startsWith('__reactFiber$'));
      let f = fk ? el[fk] : null;
      for (let i = 0; f && i < 5; i++, f = f.return) {
        if ((f.memoizedProps || f.pendingProps)?.isActive === true) return true;
      }
    } catch {}
    return false;
  }

  function resolveLocalPath(ctx, win, doc) {
    const candidates = [ctx?.filePath, ctx?.uri, ctx?.rawUri, ctx?.src];
    const el = ctx?.tabEl || ctx?.node || null;
    if (el && typeof el.getAttribute === 'function') {
      for (const a of ['data-uri', 'data-omni-path', 'data-omni-file', 'data-file-path', 'data-path', 'data-wb-path', 'src', 'href']) {
        candidates.push(el.getAttribute(a));
      }
      const tid = str(el.getAttribute('data-tab-id'));
      if (tid.startsWith('file__')) candidates.push(tid.slice(6));
      candidates.push(readFiberFileRef(el));
    }
    if (ctx?.kind === 'aux-tab' && isTabElementActive(el, ctx)) {
      const wbLayer = doc?.querySelector?.('.ag-omni-aux-layer[data-active-mode="workbench"]');
      if (wbLayer) candidates.push(wbLayer.getAttribute?.('data-wb-path'));
    }
    for (const raw of candidates) {
      const p = cleanFileRef(raw);
      if (!p || /^\/(?:static|stream|meta|api|sandbox-init)(?:[/?#]|$)/i.test(p)) continue;
      if (/^[A-Za-z]:[\\/]/.test(p) || (/^\/(?!\/)/.test(p) && !/[?#]/.test(p))) return stripLineSuffix(p);
    }
    return '';
  }

  function appendLocalFileActions(items, ctx, deps) {
    const { doc, win, env, t, copyWithToast } = deps;
    const localPath = resolveLocalPath(ctx, win, doc);
    if (!localPath) return '';
    const omni = getOmni(win, env);
    items.push(
      mk('revealFolder', 'revealFolder', t('revealFolder'), () => omni?.revealInFolder?.(localPath, ctx?.rawUri || ctx?.uri || ctx?.href || '')),
      mk('copyFilePath', 'copy', t('copyFilePath'), () => copyWithToast(win, localPath, env, t('copied'), t('copyFailedToast')))
    );
    return localPath;
  }

  function openImageInLightbox(ctx, doc, win, share, portal, lang) {
    if (ctx.thumbNode) { ctx.thumbNode.click?.(); return true; }
    const lb = win?.__agPrismGalleryLightbox || G.__agPrismGalleryLightbox;
    const mediaId = str(ctx.mediaId || ga(ctx.node, 'data-ag-cf-media-id'));
    const fullSrc = str(ctx.fullSrc || ga(ctx.node, 'data-ag-cf-full'));
    if (isFn(lb?.openSingle) && lb.openSingle({ src: fullSrc || ctx.src, alt: ctx.alt, node: ctx.node, mediaId, fullSrc, doc, win })) return true;
    return !!share?.openImageLightboxFallback?.({ src: fullSrc || ctx.src, alt: ctx.alt, doc, win, portal, lang });
  }

  function resolveAuxMarkdown(ctx, artApi) {
    const raw = str(ctx?.markdownText);
    if (raw) return raw;
    if (isFn(artApi?.extractMarkdown)) {
      const md = str(artApi.extractMarkdown(ctx?.bodyEl));
      if (md) return md;
    }
    return str(ctx?.previewText);
  }

  function resolveAuxFilename(ctx, artApi) {
    const fromPath = ctx?.filePath ? String(ctx.filePath).split(/[\\/]/).pop() : '';
    const base = str(ctx?.tabTitle) || str(artApi?.getTitle?.()) || fromPath || 'document';
    const clean = base.replace(/[\\/:*?"<>|]+/g, '_').replace(/\.+$/, '') || 'document';
    return /\.mdx?$/i.test(clean) ? clean : `${clean}.md`;
  }

  async function exportAuxMarkdownFile(ctx, env, doc, win, t, share, artApi, copyWithToast, writeClipboard) {
    const md = resolveAuxMarkdown(ctx, artApi);
    if (!md) { env?.onToast?.(t('copyFailedToast'), 'warn'); return { ok: false }; }
    const filename = resolveAuxFilename(ctx, artApi);
    let res = null;
    if (isFn(share?.saveCodeBlockToFile)) {
      res = await share.saveCodeBlockToFile(md, { lang: 'markdown', ext: 'md', filename, doc, win });
      if (res?.cancelled) return res;
    }
    if (!res?.ok) {
      const ok = await writeClipboard(win, md);
      if (!ok) { env?.onToast?.(t('copyFailedToast'), 'warn'); return { ok: false }; }
    }
    env?.onToast?.(t('exportMdFileToast'), 'ok');
    return { ok: true, filename };
  }

  function buildAuxZoneMenu(ctx, qa, items, deps) {
    const { doc, win, env, t, share, portal, btwTrigger, artApi, copyPayload, copyWithToast, quoteToComposer, writeClipboard } = deps;
    const auxAct = env.onAuxAction || win?.__agPrismOmni?.handleAuxAction;
    const cp = (v) => copyWithToast(win, v, env, t('copied'), t('copyFailedToast'));
    const maxPaneLabel = ga(doc?.querySelector?.('[data-testid="toggle-maximize-pane"]'), 'aria-label');
    const isFullscreen = !!(ctx.isFullscreen || doc?.querySelector?.('.agy-sheet[data-side-panel-maximized="true"]') || /\brestore\b|退出全屏|还原/i.test(maxPaneLabel));
    const fsItem = mk('toggleFullscreen', isFullscreen ? 'exitFullscreen' : 'maximize', isFullscreen ? t('exitFullscreen') : t('enterFullscreen'), () => { if (auxAct?.('toggle-fullscreen', ctx)) return true; doc?.querySelector?.('[data-testid="toggle-maximize-pane"]')?.click?.(); return true; });
    const isReview = !!ctx.isNativeReview;
    const isOmniSurf = !!(ctx.isWorkbenchMd || ctx.isCanvasMode || ctx.isOmniWorkbench || ctx.bodyEl?.querySelector?.('.ag-omni-aux-layer'));
    const wbHasPath = !isReview && !!(ctx.isWorkspaceFile || (ctx.filePath && !ctx.isArtifact));
    const canWidth = !isReview && !!(ctx.isWorkbenchMd ? ctx.canToggleWidth : artApi?.canToggleWidth?.());
    const widthMode = ctx.isWorkbenchMd ? (ctx.widthMode || 'centered') : (artApi?.getWidthMode?.() || 'centered');
    const canCapture = isSideStageReady(win, env);
    const pushCap = () => { if (canCapture) items.push(mk('startCapture', 'capture', t('captureAnnotate'), () => (win?.__agPrismSideStage || G.__agPrismSideStage)?.startCapture?.())); };
    const pushWidth = () => { if (canWidth) qa.push(mk('widthToggle', 'widthToggle', widthMode === 'full' ? t('narrowPreview') : t('widenPreview'), () => (ctx.isWorkbenchMd ? auxAct?.('toggle-width', ctx) : artApi?.toggleWidth?.()))); };
    const mkSrc = () => mk('togglePreviewSource', 'togglePreviewSource', t('togglePreviewSource'), () => auxAct?.('toggle-source', ctx));
    const mkExt = () => mk('openExternal', 'openExternal', t('openExternal'), () => auxAct?.('open-external', ctx));

    if (ctx.kind === 'aux-tab' || ctx.kind === 'aux-strip') {
      qa.push(mk('copy', 'copy', t('railCopy'), () => cp(ctx.tabTitle || copyPayload)), fsItem);
      if (ctx.kind === 'aux-tab') {
        const stripEl = ctx.stripEl || doc?.querySelector?.('[data-side-panel-strip]');
        const nativeTabs = stripEl?.querySelectorAll ? Array.from(stripEl.querySelectorAll('[data-tab-id], [role="tab"]')).filter((el) => el && ga(el, 'data-ag-ss-main-tab-btn') !== '1') : [];
        const tabIdx = ctx.tabEl ? nativeTabs.indexOf(ctx.tabEl) : (ctx.tabId ? nativeTabs.findIndex((el) => ga(el, 'data-tab-id') === ctx.tabId) : -1);
        if (ctx.tabEl || ctx.tabId || nativeTabs.length > 0) items.push({ id: 'closeTab', label: t('closeTab'), run: () => auxAct?.('close', ctx) });
        if (nativeTabs.length > 1) items.push({ id: 'closeOtherTabs', label: t('closeOtherTabs'), run: () => auxAct?.('close-others', ctx) });
        if (tabIdx >= 0 && tabIdx < nativeTabs.length - 1) items.push({ id: 'closeRightTabs', label: t('closeRightTabs'), run: () => auxAct?.('close-right', ctx) });
        appendLocalFileActions(items, ctx, deps);
      }
    } else if (ctx.kind === 'aux-image') {
      qa.push(fsItem);
      items.push(
        mk('copyImage', 'copy', t('copyImage'), () => share?.copyImageToClipboard?.(ctx.node, ctx.src, { doc, win, lang: deps.lang, onToast: env.onToast })),
        mk('saveImage', 'save', t('saveImage'), () => share?.saveImageToFile?.(ctx.node, ctx.src, ctx.alt, { doc, win, lang: deps.lang, onToast: env.onToast })),
        mk('openImageLightbox', 'eye', t('openImageLightbox'), () => openImageInLightbox(ctx, doc, win, share, portal, deps.lang))
      );
      pushCap();
      appendLocalFileActions(items, ctx, deps);
    } else if (ctx.kind === 'aux-link' && ctx.href) {
      items.push(...buildWebLinkFlatMenu(ctx, deps));
    } else if (ctx.kind === 'aux-code' && ctx.codeText) {
      qa.push(mk('copyCode', 'copy', t('copyCode'), () => cp(ctx.codeText)), fsItem);
      items.push(
        mk('quoteReply', 'quote', t('quoteReply'), () => quoteToComposer(ctx.codeText, env, doc)),
        mk('askBtw', 'btw', t('railAskBtw'), () => btwTrigger(ctx.selectedText || ctx.codeText, ctx.target)),
        mk('saveCodeBlock', 'save', t('saveCodeBlock'), () => share?.saveCodeBlockToFile?.(ctx.codeText, { lang: ctx.codeLang, doc, win })),
        mk('diffWithClipboard', 'diff', t('diffWithClipboard'), async () => { let clipText = ''; try { clipText = String((await win?.navigator?.clipboard?.readText?.()) || ''); } catch {} return share?.openClipboardDiffModal?.({ doc, win, portal, codeText: ctx.codeText, clipText, lang: deps.lang, onToast: env.onToast }); })
      );
    } else if (ctx.selectedText) {
      qa.push(mk('copySelection', 'copy', t('railCopy'), () => cp(ctx.selectedText)));
      pushWidth();
      qa.push(fsItem);
      items.push(
        mk('quoteReply', 'quote', t('quoteReply'), () => quoteToComposer(ctx.selectedText, env, doc)),
        mk('askBtw', 'btw', t('railAskBtw'), () => btwTrigger(ctx.selectedText, ctx.target)),
        mk('copyMarkdown', 'markdown', t('railCopyMd'), () => cp(ctx.selectedText))
      );
    } else if (ctx.isCanvasMode && (ctx.workbenchKind === 'html' || ctx.workbenchKind === 'svg' || ctx.workbenchKind === 'image')) {
      pushCap();
      if (ctx.workbenchKind !== 'image') items.push(mkSrc());
      if (ctx.workbenchKind === 'html') items.push(mk('reloadWb', 'refresh', t('reloadWb'), () => auxAct?.('reload', ctx)));
      else items.push(mk('copyText', 'copy', t('railCopy'), () => cp(ctx.markdownText || ctx.tabTitle || copyPayload)));
      if (wbHasPath) items.push(mkExt());
    } else if (isReview) {
      if (copyPayload) qa.push(mk('copy', 'copy', t('railCopy'), () => cp(copyPayload)));
      qa.push(fsItem);
      pushCap();
    } else {
      const isMd = !ctx.workbenchKind || ctx.workbenchKind === 'markdown';
      qa.push(mk('copyFullMarkdown', 'copy', isMd ? t('copyFullMarkdown') : t('railCopy'), () => cp(resolveAuxMarkdown(ctx, artApi) || copyPayload)));
      pushWidth();
      qa.push(fsItem);
      if (isMd) {
        items.push(
          mk('exportMarkdown', 'exportMd', t('exportMdFile'), () => exportAuxMarkdownFile(ctx, env, doc, win, t, share, artApi, copyWithToast, writeClipboard)),
          mk('openToc', 'toc', t('openToc'), () => (ctx.isWorkbenchMd ? auxAct?.('toggle-toc', ctx) : artApi?.toggleToc?.()))
        );
        pushCap();
      }
      if (wbHasPath && isOmniSurf) items.push(mkSrc(), mkExt());
    }
  }

  const api = {
    cleanFileRef, resolveTargetRef, safeHttpUrl, buildFileChipFlatMenu, buildDiffChipFlatMenu, buildWebLinkFlatMenu,
    selectAllComposer, cutComposerSelection, resolveLocalPath, appendLocalFileActions, buildAuxZoneMenu, openImageInLightbox,
  };
  G.__agPrismContextMenuActions = api;
  if (typeof window !== 'undefined' && window && window !== G) window.__agPrismContextMenuActions = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this);
