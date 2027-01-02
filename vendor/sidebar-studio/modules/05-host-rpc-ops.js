// Sidebar Studio Channel 3 module: 05-host-rpc-ops.js
(function (root) {
  'use strict';
  const W = root || (typeof window !== 'undefined' ? window : globalThis);
  const parts = (W.__agPrismSidebarParts = W.__agPrismSidebarParts || Object.create(null));
  parts.registerHostRpcOps = function registerHostRpcOps(ctx) {
    const { W, S, F, SIDEBAR_STUDIO_CLIENT_V2, host, hostCapabilities, setBoundedMapEntry } = ctx;
    const AUTO_EXEC_DECODE = { 0: 'unspecified', 1: 'off', 2: 'auto', 3: 'eager', 4: 'sandbox' };
    const AUTO_EXEC_ENCODE = { unspecified: 0, off: 1, ask: 1, auto: 2, eager: 3, turbo: 3, sandbox: 4 };
    const FILE_ACCESS_DECODE = { 0: 'unspecified', 1: 'allow-all', 2: 'ask-outside', 3: 'deny-outside' };
    const FILE_ACCESS_ENCODE = {
      unspecified: 0,
      allow: 1,
      'allow-all': 1,
      'allow-workspace': 1,
      ask: 2,
      'ask-outside': 2,
      deny: 3,
      'deny-outside': 3,
    };
    const INTERNET_DECODE = { 0: 'unspecified', 1: 'allow', 2: 'ask', 3: 'deny' };
    const INTERNET_ENCODE = { unspecified: 0, allow: 1, ask: 2, deny: 3 };

    function fileUriToFsPath(rawUri) {
      if (typeof rawUri !== 'string') return '';
      const trimmed = rawUri.trim();
      if (!trimmed) return '';
      if (!/^file:\/\//i.test(trimmed)) return trimmed;
      try {
        let p = decodeURIComponent(trimmed.replace(/^file:\/\//i, ''));
        if (/^\/[a-zA-Z]:/.test(p)) p = p.slice(1);
        return p;
      } catch {
        return trimmed.replace(/^file:\/\//i, '');
      }
    }

    function fsPathToFileUri(rawPath) {
      if (typeof rawPath !== 'string') return '';
      const trimmed = rawPath.trim();
      if (!trimmed) return '';
      if (/^file:\/\//i.test(trimmed)) return trimmed;
      const slashPath = trimmed.replace(/\\/g, '/').replace(/\/+$/, '');
      const winMatch = slashPath.match(/^([a-zA-Z]):(.*)$/);
      if (winMatch) {
        const drive = winMatch[1].toLowerCase();
        const rest = winMatch[2]
          .split('/')
          .map((seg, idx) => (idx === 0 && !seg ? '' : encodeURIComponent(seg)))
          .join('/');
        return `file:///${drive}%3A${rest || '/'}`;
      }
      const prefixed = slashPath.startsWith('/') ? slashPath : `/${slashPath}`;
      const encoded = prefixed
        .split('/')
        .map((seg, idx) => (idx === 0 && !seg ? '' : encodeURIComponent(seg)))
        .join('/');
      return `file://${encoded}`;
    }

    function normalizePathKey(rawPath) {
      if (typeof rawPath !== 'string') return '';
      let s = fileUriToFsPath(rawPath).trim();
      if (!s) return '';
      if (s.startsWith('\\\\?\\')) s = s.slice(4);
      const wsl = s.match(/^\/mnt\/([a-zA-Z])(?:\/(.*))?$/);
      if (wsl) {
        const rest = String(wsl[2] || '').replace(/\/+$/g, '');
        return rest ? `${wsl[1].toLowerCase()}:/${rest.toLowerCase()}` : `${wsl[1].toLowerCase()}:/`;
      }
      s = s.replace(/\\/g, '/').replace(/\/+$/g, '');
      if (/^[a-zA-Z]:$/.test(s)) return `${s.toLowerCase()}/`;
      if (/^[a-zA-Z]:\//.test(s)) return s.toLowerCase();
      return s || '/';
    }

    function readHostProjects() {
      const result = [];
      try {
        const provider = host.services?.core?.projectManagementService?.projectsStateProvider;
        const list = provider && typeof provider.getState === 'function' ? provider.getState() : [];
        if (!Array.isArray(list)) return result;
        for (let i = 0; i < list.length; i++) {
          const entry = list[i];
          if (!entry || typeof entry !== 'object') continue;
          const proj = entry.project && typeof entry.project === 'object' ? entry.project : entry;
          const id = typeof proj.id === 'string' && proj.id.trim() ? proj.id.trim() : '';
          const name = typeof proj.name === 'string' ? proj.name : typeof proj.label === 'string' ? proj.label : '';
          const paths = [];
          const directDir = proj.path || proj.rootPath || proj.uri?.fsPath || entry.path || entry.rootPath || '';
          if (typeof directDir === 'string' && directDir.trim()) paths.push(fileUriToFsPath(directDir));
          const resources = proj?.projectResources?.resources;
          if (Array.isArray(resources)) {
            for (let r = 0; r < resources.length; r++) {
              const resVal = resources[r]?.type?.value;
              const uri = resVal?.folderUri || resVal?.uri || resVal?.path || '';
              if (typeof uri === 'string' && uri.trim()) {
                const fsP = fileUriToFsPath(uri);
                if (fsP && !paths.includes(fsP)) paths.push(fsP);
              }
            }
          }
          if (id || paths.length) {
            result.push({ id, name, path: paths[0] || '', paths });
          }
        }
      } catch {}
      return result;
    }

    function isRealNativePsp() {
      return Boolean(
        host.psp &&
          typeof host.psp.getProjectAutoExecutionPolicy === 'function' &&
          typeof host.psp.getProjectFileAccessPolicy === 'function'
      );
    }

    function resolveHostProjectId(scopeRef, dirPath) {
      const trimmedScope = typeof scopeRef === 'string' ? scopeRef.trim() : '';
      const projects = readHostProjects();
      if (trimmedScope && projects.some((p) => p.id === trimmedScope)) {
        return trimmedScope;
      }
      const targetKey = normalizePathKey(dirPath || '');
      if (targetKey) {
        for (let i = 0; i < projects.length; i++) {
          const p = projects[i];
          if (!p.id) continue;
          const allPaths = Array.isArray(p.paths) && p.paths.length ? p.paths : p.path ? [p.path] : [];
          for (let j = 0; j < allPaths.length; j++) {
            if (normalizePathKey(allPaths[j]) === targetKey) return p.id;
          }
        }
      }
      if (isRealNativePsp()) return null;
      return trimmedScope || null;
    }

    function getHostLsClient() {
      const pms = host.services?.core?.projectManagementService;
      if (pms && pms.lsClient && typeof pms.lsClient === 'object') return pms.lsClient;
      const core = host.services?.core;
      if (core && core.lsClient && typeof core.lsClient === 'object') return core.lsClient;
      return null;
    }

    function makeUuid() {
      try {
        if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
          return crypto.randomUUID();
        }
      } catch {}
      return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
        const r = (Math.random() * 16) | 0;
        return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
      });
    }

    function parseHostTsMs(raw) {
      if (raw === null || raw === undefined || raw === '') return 0;
      if (typeof raw === 'number') {
        if (!Number.isFinite(raw) || raw <= 0) return 0;
        return raw < 1e11 ? Math.floor(raw * 1000) : Math.floor(raw);
      }
      if (typeof raw === 'string') {
        const s = raw.trim();
        if (!s) return 0;
        if (/^\d+(?:\.\d+)?$/.test(s)) {
          const n = Number(s);
          if (!Number.isFinite(n) || n <= 0) return 0;
          return n < 1e11 ? Math.floor(n * 1000) : Math.floor(n);
        }
        const parsed = Date.parse(s);
        return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
      }
      if (typeof raw === 'object') {
        const sec = Number(raw.seconds ?? raw.sec);
        if (Number.isFinite(sec) && sec > 0) {
          const nanos = Number(raw.nanos || 0);
          return Math.floor(sec * 1000 + (Number.isFinite(nanos) ? nanos / 1e6 : 0));
        }
      }
      return 0;
    }

    function readLiveCatalogSnapshot() {
      const wsPaths = [];
      const projectById = new Map();
      const hostProjects = readHostProjects();
      for (let i = 0; i < hostProjects.length; i++) {
        const p = hostProjects[i];
        const allPaths = Array.isArray(p.paths) && p.paths.length ? p.paths : p.path ? [p.path] : [];
        for (let j = 0; j < allPaths.length; j++) {
          if (allPaths[j] && !wsPaths.includes(allPaths[j])) wsPaths.push(allPaths[j]);
        }
        if (p.id) projectById.set(p.id, { name: p.name || '', path: p.path || '' });
      }
      S.codeWorkspacePaths = wsPaths;

      if (!host.store || typeof host.store.getState !== 'function') {
        return { health: 'loading', items: [], codeWorkspacePaths: wsPaths, hostProjects };
      }
      try {
        const st = host.store.getState();
        const rawMap =
          st?.trajectorySummaries?.summaries ||
          st?.conversation?.summaries ||
          st?.conversations?.byId ||
          {};
        const indexes = st?.trajectorySummaries?.indexes || {};
        const capErrs = st?.remoteCapacityErrors?.byConversation || {};
        const items = [];
        const nextByCid = new Map();
        const entries = Object.entries(rawMap || {});
        for (let i = 0; i < entries.length; i++) {
          const [cid, s] = entries[i];
          if (!cid || !F.isTopLevelVisible(s, cid)) continue;
          const wsId = s.workspaceId || s.projectId || '';
          const proj = wsId ? projectById.get(String(wsId)) : null;
          const wsPath = s.workspacePath || (proj && proj.path) || '';
          const wsName = s.workspaceName || (proj && proj.name) || (wsPath ? wsPath.split(/[\\/]/).filter(Boolean).pop() : 'Standalone');
          const updatedAt = parseHostTsMs(s.lastModifiedTime) || parseHostTsMs(s.updatedAt) || parseHostTsMs(s.createdTime) || 0;
          const stRes = F.resolveSummaryConvState(s, cid, indexes, capErrs);
          const rec = {
            cascadeId: String(cid),
            title: String(s.annotations?.title || s.summary || s.title || cid).slice(0, 140),
            status: stRes.status,
            waitingKind: stRes.waitingKind,
            convState: stRes.convState,
            statusStartedAt: parseHostTsMs(s.statusUpdatedAt) || updatedAt,
            updatedAt,
            workspace: String(wsName || 'Standalone'),
            workspacePath: String(wsPath || ''),
            hidden: false,
            pinned: Boolean(s.annotations && s.annotations.pinned),
            archived: Boolean(s.annotations && s.annotations.archived),
            unread: stRes.unread,
          };
          items.push(rec);
          nextByCid.set(rec.cascadeId, rec);
        }
        items.sort((a, b) => b.updatedAt - a.updatedAt);
        S.catalogItems = items;
        F.catalogByCid.clear();
        nextByCid.forEach((v, k) => F.catalogByCid.set(k, v));
        return { health: 'ready', items, codeWorkspacePaths: wsPaths, hostProjects };
      } catch {
        return { health: 'loading', items: S.catalogItems, codeWorkspacePaths: wsPaths, hostProjects };
      }
    }

    function getHostConversationService() {
      const core = host.services && host.services.core;
      return (core && (core.conversationService || core.cascadeService)) || null;
    }

    function getLiveCapabilities() {
      const hasPsp = Boolean(
        host.psp &&
          typeof host.psp.setProjectAutoExecutionPolicy === 'function' &&
          typeof host.psp.setProjectFileAccessPolicy === 'function' &&
          (typeof host.psp.getProjectAutoExecutionPolicy === 'function' ||
            typeof host.psp.getProjectPermissionGrants === 'function')
      );
      const ls = getHostLsClient();
      const hasPerCascade = Boolean(
        ls && typeof ls.startCascade === 'function' && typeof ls.sendUserCascadeMessage === 'function'
      );
      const convSvc = getHostConversationService();
      const hasRebind = Boolean(
        convSvc &&
          (typeof convSvc.rebindWorkspace === 'function' ||
            typeof convSvc.rebindSession === 'function' ||
            typeof convSvc.setConversationWorkspace === 'function')
      );
      return {
        projectPermissions: hasPsp,
        perCascadeIsolation: hasPerCascade,
        sessionRebind: hasRebind,
        sandboxAvailable: Boolean(host.windowConfig && host.windowConfig.sandboxAvailable),
        wslAvailable: Boolean(host.windowConfig && host.windowConfig.wslAvailable),
        artifactsAvailable: true,
      };
    }

    function registerHostOps() {
      if (S.destroyed || S.currentCfg.sidebarStudio !== 'on') return;
      const rpcErr = (err) => ({ ok: false, error: String(err && err.message ? err.message : err) });
      const invokePspSetter = async (methodName, args) => {
        if (!host.psp || typeof host.psp[methodName] !== 'function') {
          return { ok: false, error: `psp.${methodName} unavailable` };
        }
        const nativeMode = isRealNativePsp();
        const targetId = resolveHostProjectId(args?.scopeRef, args?.dirPath);
        if (!targetId) {
          return { ok: false, error: 'host-project-id-not-found' };
        }
        let wireValue = args?.value;
        if (nativeMode) {
          if (methodName === 'setProjectAutoExecutionPolicy') {
            wireValue = AUTO_EXEC_ENCODE[String(args?.value ?? '')];
            if (wireValue === undefined) return { ok: false, error: `invalid-auto-exec-policy:${args?.value}` };
          } else if (methodName === 'setProjectFileAccessPolicy') {
            wireValue = FILE_ACCESS_ENCODE[String(args?.value ?? '')];
            if (wireValue === undefined) return { ok: false, error: `invalid-file-access-policy:${args?.value}` };
          } else if (methodName === 'setProjectInternetPolicy') {
            wireValue = INTERNET_ENCODE[String(args?.value ?? '')];
            if (wireValue === undefined) return { ok: false, error: `invalid-internet-policy:${args?.value}` };
          } else if (methodName === 'setProjectSandboxMode') {
            const rawVal = args?.value;
            wireValue =
              rawVal === true ||
              rawVal === 'enabled' ||
              rawVal === 'on' ||
              rawVal === 'enabled-if-supported' ||
              rawVal === 'wsl2';
          }
        }
        try {
          await host.psp[methodName](targetId, wireValue);
          return { ok: true };
        } catch (err) {
          return rpcErr(err);
        }
      };

      W.__agPrismSidebarHostOps = {
        version: SIDEBAR_STUDIO_CLIENT_V2,
        getCapabilities: () => getLiveCapabilities(),
        getCodeWorkspacePaths: () => S.codeWorkspacePaths.slice(),
        psp: {
          getProjectPermissionGrants: async (args) => {
            if (!host.psp) return { ok: false, error: 'psp-unavailable' };
            if (isRealNativePsp()) {
              const targetId = resolveHostProjectId(args?.scopeRef, args?.dirPath);
              if (!targetId) return { ok: false, error: 'host-project-id-not-found' };
              try {
                const rawAuto = await host.psp.getProjectAutoExecutionPolicy(targetId);
                const rawFile = await host.psp.getProjectFileAccessPolicy(targetId);
                const rawNet =
                  typeof host.psp.getProjectInternetPolicy === 'function'
                    ? await host.psp.getProjectInternetPolicy(targetId)
                    : 0;
                const rawSb =
                  typeof host.psp.getProjectSandboxMode === 'function'
                    ? await host.psp.getProjectSandboxMode(targetId)
                    : false;
                return {
                  ok: true,
                  grants: {
                    autoExecutionPolicy: AUTO_EXEC_DECODE[Number(rawAuto ?? 0)] || 'unspecified',
                    fileAccessPolicy: FILE_ACCESS_DECODE[Number(rawFile ?? 0)] || 'unspecified',
                    internetPolicy: INTERNET_DECODE[Number(rawNet ?? 0)] || 'unspecified',
                    sandboxMode: rawSb === true || rawSb === 'enabled' || rawSb === 'on' ? 'enabled' : 'off',
                  },
                };
              } catch (err) {
                return rpcErr(err);
              }
            }
            if (typeof host.psp.getProjectPermissionGrants !== 'function') {
              return { ok: false, error: 'psp.getProjectPermissionGrants unavailable' };
            }
            try {
              const raw = await host.psp.getProjectPermissionGrants(args.scopeRef);
              if (!raw || typeof raw !== 'object') return { ok: false, error: 'empty-grants' };
              return { ok: true, grants: { ...raw } };
            } catch (err) {
              return rpcErr(err);
            }
          },
          setProjectAutoExecutionPolicy: (args) => invokePspSetter('setProjectAutoExecutionPolicy', args),
          setProjectFileAccessPolicy: (args) => invokePspSetter('setProjectFileAccessPolicy', args),
          setProjectInternetPolicy: (args) => invokePspSetter('setProjectInternetPolicy', args),
          setProjectSandboxMode: (args) => invokePspSetter('setProjectSandboxMode', args),
        },
        verifyWslEnvironment: async () => ({
          ok: true,
          available: Boolean(host.windowConfig && host.windowConfig.wslAvailable),
        }),
        validateSessionRebind: async ({ cascadeId }) => {
          const item = S.catalogItems.find((x) => x.cascadeId === cascadeId);
          if (!item) return { ok: false, code: 'NOT_FOUND', message: 'Session not found' };
          if (item.status === 'running' || item.status === 'blocked') {
            return { ok: false, code: 'BUSY', message: `Session is ${item.status}` };
          }
          if (!getLiveCapabilities().sessionRebind) {
            return { ok: false, code: 'CAPABILITY_UNAVAILABLE', message: 'Host session rebind API unavailable' };
          }
          return { ok: true };
        },
        rebindSession: async ({ cascadeId, scopeRef, placement }) => {
          const item = S.catalogItems.find((x) => x.cascadeId === cascadeId);
          if (!item || item.status === 'running' || item.status === 'blocked') {
            return { ok: false };
          }
          const convSvc = getHostConversationService();
          const rebindFn =
            convSvc &&
            (convSvc.rebindWorkspace || convSvc.rebindSession || convSvc.setConversationWorkspace);
          if (typeof rebindFn !== 'function') {
            return { ok: false };
          }
          try {
            const out = await rebindFn.call(convSvc, { cascadeId, scopeRef, placement });
            if (out && out.ok === true && out.cascadeId === cascadeId && out.scopeRef === scopeRef) {
              return { ok: true, cascadeId, scopeRef };
            }
            return { ok: false };
          } catch {
            return { ok: false };
          }
        },
        reserveSession: async ({ idempotencyKey, scopeRef, kind, title, dirPath, modelId, effort }) => {
          if (host.reservedMap.has(idempotencyKey)) {
            return { ok: true, ...host.reservedMap.get(idempotencyKey), replayed: true };
          }
          const instructionArgs = F.getNewChatInstructions(kind);
          const convSvc = getHostConversationService();
          const reserveFn =
            convSvc &&
            (convSvc.reserveConversation || convSvc.createConversation || convSvc.reserveSession);
          if (typeof reserveFn === 'function') {
            try {
              const out = await reserveFn.call(convSvc, { idempotencyKey, scopeRef, kind, title, dirPath, modelId, effort, ...instructionArgs });
              const cid = typeof out?.cascadeId === 'string' ? out.cascadeId.trim() : '';
              if (!cid) return { ok: false, error: 'empty-reserved-cascade-id' };
              const knownIds = new Set(S.catalogItems.map((x) => x.cascadeId));
              if (knownIds.has(cid)) return { ok: false, error: 'reserved-id-already-visible' };
              const rec = { cascadeId: cid, hidden: out.hidden !== false };
              setBoundedMapEntry(host.reservedMap, idempotencyKey, rec);
              return { ok: true, ...rec, replayed: Boolean(out.replayed) };
            } catch (err) {
              return rpcErr(err);
            }
          }
          const ls = getHostLsClient();
          if (!ls || typeof ls.startCascade !== 'function') {
            return { ok: false, error: 'host-session-reservation-unavailable' };
          }
          try {
            const draftCid = makeUuid();
            const workspaceUris = kind === 'spark' && dirPath ? [fsPathToFileUri(dirPath)] : [];
            const requestedModel = F.resolveModelEnum(modelId || S.selectedModel, effort || S.selectedEffort);
            if (!hostCapabilities.loaded) {
              await F.refreshHostCapabilities(false);
            }
            const iso = F.buildChatIsolationBundle(kind, requestedModel, null, { dirPath, ...instructionArgs });
            const basePayload = {
              source: 1,
              cascadeId: draftCid,
              workspaceUris,
              ...(typeof requestedModel === 'number' ? { requestedModel } : {}),
            };
            let out;
            W.__agPrismSidebarLastStartFallback = null;
            const stageBuilders = [
              ['full-custom-agent', () => ({ ...basePayload, customAgentSpec: iso.customAgentSpec })],
              [
                'custom-agent-no-workspace',
                () => {
                  const { workspace: _omitWs, ...noWsSpec } = iso.customAgentSpec;
                  return { ...basePayload, customAgentSpec: noWsSpec };
                },
              ],
              [
                'legacy-config-only',
                () => ({
                  ...basePayload,
                  customAgentSpec: {
                    cascadeConfig: iso.cascadeConfig,
                    customizationConfig: iso.customizationConfig,
                  },
                }),
              ],
            ];
            const orderedStages = S.cachedStartCascadeStage
              ? [
                  ...stageBuilders.filter(([name]) => name === S.cachedStartCascadeStage),
                  ...stageBuilders.filter(([name]) => name !== S.cachedStartCascadeStage),
                ]
              : stageBuilders;
            let lastSpecErr = null;
            const fallbackNotes = [];
            for (let si = 0; si < orderedStages.length; si++) {
              const [stageName, makeArg] = orderedStages[si];
              try {
                out = await ls.startCascade(makeArg());
                S.cachedStartCascadeStage = stageName;
                W.__agPrismSidebarLastStartStage = stageName;
                lastSpecErr = null;
                break;
              } catch (specErr) {
                if (S.cachedStartCascadeStage === stageName) S.cachedStartCascadeStage = null;
                lastSpecErr = specErr;
                fallbackNotes.push(`stage${si + 1}:${String(specErr && specErr.message ? specErr.message : specErr)}`);
              }
            }
            if (fallbackNotes.length > 0) {
              W.__agPrismSidebarLastStartFallback = fallbackNotes.join(' | ');
            }
            if (lastSpecErr) {
              W.__agPrismSidebarLastStartStage = 'rejected-fail-closed';
              throw new Error(
                `chat-isolation-spec-rejected: ${String(lastSpecErr && lastSpecErr.message ? lastSpecErr.message : lastSpecErr)}`
              );
            }
            const finalCid =
              typeof out?.cascadeId === 'string' && out.cascadeId.trim() ? out.cascadeId.trim() : draftCid;
            const knownIds = new Set(S.catalogItems.map((x) => x.cascadeId));
            if (knownIds.has(finalCid)) return { ok: false, error: 'reserved-id-already-visible' };
            const rec = { cascadeId: finalCid, hidden: true };
            setBoundedMapEntry(host.reservedMap, idempotencyKey, rec);
            return { ok: true, ...rec, replayed: false };
          } catch (err) {
            const msg = String(err && err.message ? err.message : err);
            W.__agPrismSidebarLastSendError = `startCascade:${msg}`;
            return { ok: false, error: msg };
          }
        },
        deliverFirstMessage: async ({ idempotencyKey, cascadeId, message, scopeRef, kind, dirPath, modelId, effort }) => {
          if (host.deliveredMap.has(idempotencyKey)) {
            return { status: 'delivered', cascadeId, replayed: true };
          }
          const instructionArgs = F.getNewChatInstructions(kind);
          const convSvc = getHostConversationService();
          const sendFn = convSvc && (convSvc.deliverFirstMessage || convSvc.sendMessage);
          if (typeof sendFn === 'function') {
            try {
              const out = await sendFn.call(convSvc, {
                idempotencyKey,
                cascadeId,
                message,
                scopeRef,
                kind,
                dirPath,
                modelId,
                effort,
                ...instructionArgs,
              });
              if (out && out.status === 'delivered' && out.cascadeId === cascadeId) {
                setBoundedMapEntry(host.deliveredMap, idempotencyKey, { cascadeId });
                return { status: 'delivered', cascadeId, replayed: Boolean(out.replayed) };
              }
              if (out && out.status === 'not-received') {
                return { status: 'not-received', cascadeId };
              }
              return { status: 'ambiguous', cascadeId };
            } catch {
              return { status: 'ambiguous', cascadeId };
            }
          }
          const ls = getHostLsClient();
          if (ls && typeof ls.sendUserCascadeMessage === 'function') {
            try {
              const modelEnum = F.resolveModelEnum(modelId || S.selectedModel, effort || S.selectedEffort);
              if (typeof modelEnum === 'number' && host.store && typeof host.store.dispatch === 'function') {
                try {
                  host.store.dispatch({
                    type: 'modelSelection/modelPicked',
                    payload: { conversationId: cascadeId, model: modelEnum },
                  });
                } catch {}
              }
              const iso = F.buildChatIsolationBundle(kind, modelEnum, null, { dirPath, ...instructionArgs });
              const stagedAtts = Array.isArray(host.pendingFirstAttachments) ? host.pendingFirstAttachments.slice() : [];
              const textParts = [String(message)];
              const mediaList = [];
              for (let ai = 0; ai < stagedAtts.length; ai++) {
                const att = stagedAtts[ai];
                if (att && att.bytes instanceof Uint8Array && att.mimeType) {
                  mediaList.push({
                    mimeType: att.mimeType,
                    displayName: att.name || 'attachment',
                    payload: { case: 'inlineData', value: att.bytes },
                  });
                } else if (att && typeof att.textContent === 'string') {
                  textParts.push(`\n\n${F.T('attPrefix', att.name || 'file')}\n\`\`\`\n${att.textContent.slice(0, 24000)}\n\`\`\``);
                }
              }
              const sendBase = {
                cascadeId,
                items: [{ chunk: { case: 'text', value: textParts.join('') } }],
                ...(mediaList.length > 0 ? { media: mediaList } : {}),
                clientMessageId: String(idempotencyKey || ''),
                cascadeConfig: iso.cascadeConfig,
              };
              try {
                await ls.sendUserCascadeMessage(sendBase);
              } catch (sendWithCustomErr) {
                const scode = sendWithCustomErr && (sendWithCustomErr.code ?? sendWithCustomErr.rawCode);
                if (scode === 3 || scode === 'invalid_argument') {
                  const fallbackPlanner = { ...iso.cascadeConfig.plannerConfig };
                  delete fallbackPlanner.plannerTypeConfig;
                  W.__agPrismSidebarLastSendFallback = String(sendWithCustomErr?.message || sendWithCustomErr);
                  await ls.sendUserCascadeMessage({
                    ...sendBase,
                    cascadeConfig: {
                      ...iso.cascadeConfig,
                      plannerConfig: fallbackPlanner,
                    },
                  });
                } else {
                  throw sendWithCustomErr;
                }
              }
              host.pendingFirstAttachments = [];
              setBoundedMapEntry(host.deliveredMap, idempotencyKey, { cascadeId });
              return { status: 'delivered', cascadeId, replayed: false };
            } catch (err) {
              const msg = String(err && err.message ? err.message : err);
              const code = err && (err.code ?? err.rawCode);
              W.__agPrismSidebarLastSendError = `sendUserCascadeMessage:${code ?? ''}:${msg}`;
              if (code === 3 || code === 5 || code === 'invalid_argument' || code === 'not_found') {
                return { status: 'not-received', cascadeId };
              }
              return { status: 'ambiguous', cascadeId };
            }
          }
          const curPath =
            (host.router && host.router.state && host.router.state.location && host.router.state.location.pathname) ||
            (typeof W.location === 'object' && W.location ? W.location.pathname : '');
          const expectedPath = `/c/${encodeURIComponent(cascadeId)}`;
          if (curPath !== expectedPath && curPath !== `/c/${cascadeId}`) {
            return { status: 'not-received', cascadeId };
          }
          const nativeInput = document.querySelector('[data-testid="agent-input-box"] [contenteditable="true"], [data-testid="agent-input-box"] textarea');
          if (!nativeInput) {
            return { status: 'not-received', cascadeId };
          }
          try {
            nativeInput.focus();
            if (nativeInput.tagName === 'TEXTAREA') {
              nativeInput.value = message;
              nativeInput.dispatchEvent(new Event('input', { bubbles: true }));
            } else {
              nativeInput.textContent = message;
              nativeInput.dispatchEvent(new Event('input', { bubbles: true }));
            }
            const sendBtn = document.querySelector('[data-testid="send-button"], [data-testid="agent-input-box"] button[type="submit"]');
            if (sendBtn && !sendBtn.disabled) {
              sendBtn.click();
              setBoundedMapEntry(host.deliveredMap, idempotencyKey, { cascadeId });
              return { status: 'delivered', cascadeId, replayed: false };
            }
            return { status: 'ambiguous', cascadeId };
          } catch {
            return { status: 'ambiguous', cascadeId };
          }
        },
        checkDeliveryStatus: async ({ idempotencyKey, cascadeId }) => {
          if (host.deliveredMap.has(idempotencyKey)) {
            return { ok: true, delivered: true, confirmedNotReceived: false, cascadeId };
          }
          return { ok: true, delivered: false, confirmedNotReceived: false, cascadeId };
        },
        updateConversationAnnotations: async ({ cascadeId, annotations }) => {
          const ls = getHostLsClient();
          const wrap = host.lsWrapper;
          try {
            if (wrap && typeof wrap.updateConversationAnnotations === 'function') {
              await wrap.updateConversationAnnotations([cascadeId], annotations || {}, true);
              return { ok: true, cascadeId };
            }
            if (ls && typeof ls.updateConversationAnnotations === 'function') {
              await ls.updateConversationAnnotations({
                cascadeIds: [cascadeId],
                annotations: annotations || {},
                mergeAnnotations: true,
              });
              return { ok: true, cascadeId };
            }
            return { ok: false, error: 'host-annotations-api-unavailable' };
          } catch (err) {
            return rpcErr(err);
          }
        },
        deleteConversation: async ({ cascadeId }) => {
          const ls = getHostLsClient();
          const wrap = host.lsWrapper;
          try {
            if (wrap && typeof wrap.deleteCascadeTrajectory === 'function') {
              await wrap.deleteCascadeTrajectory(cascadeId);
              return { ok: true, cascadeId };
            }
            if (ls && typeof ls.deleteCascadeTrajectory === 'function') {
              await ls.deleteCascadeTrajectory({ cascadeId });
              return { ok: true, cascadeId };
            }
            return { ok: false, error: 'host-delete-api-unavailable' };
          } catch (err) {
            return rpcErr(err);
          }
        },
        cancelConversation: async ({ cascadeId }) => {
          const ls = getHostLsClient();
          const wrap = host.lsWrapper;
          try {
            if (wrap && typeof wrap.cancelCascadeInvocation === 'function') {
              await wrap.cancelCascadeInvocation({ cascadeId });
              return { ok: true, cascadeId };
            }
            if (ls && typeof ls.cancelCascadeInvocation === 'function') {
              await ls.cancelCascadeInvocation({ cascadeId });
              return { ok: true, cascadeId };
            }
            return { ok: false, error: 'host-cancel-api-unavailable' };
          } catch (err) {
            return rpcErr(err);
          }
        },
      };
    }

    F.fileUriToFsPath = fileUriToFsPath;
    F.getHostLsClient = getHostLsClient;
    F.makeUuid = makeUuid;
    F.readLiveCatalogSnapshot = readLiveCatalogSnapshot;
    F.getLiveCapabilities = getLiveCapabilities;
    F.registerHostOps = registerHostOps;
  };
})(typeof window !== 'undefined' ? window : globalThis);
