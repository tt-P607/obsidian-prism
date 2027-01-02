// Sidebar Studio Channel 3 module: 04-chat-isolation.js
(function (root) {
  'use strict';
  const W = root || (typeof window !== 'undefined' ? window : globalThis);
  const parts = (W.__agPrismSidebarParts = W.__agPrismSidebarParts || Object.create(null));
  parts.registerChatIsolation = function registerChatIsolation(ctx) {
    const { W, S, F, host, hostCapabilities, sessionModelOverrides, DEFAULT_CHAT_POLICY } = ctx;
    const catalogByCid = new Map();
    const hasInCol = (col, id) => Boolean(col && id && (typeof col.has === 'function' ? col.has(id) : Array.isArray(col) ? col.includes(id) : col[id]));
    const getConvBridge = () => W.__agPrismConvStateBridge || globalThis.__agPrismConvStateBridge;

    function resolveSummaryConvState(summary, cid, indexes, capErrs) {
      const id = String(cid || summary?.cascadeId || summary?.conversationId || '').trim();
      const unread = Boolean(summary?.hasUnread || summary?.annotations?.markedAsUnread || hasInCol(indexes?.serverUnread, id));
      const mk = (status, wk = '', cs = '', u = unread) => ({ status, waitingKind: wk, unread: u, convState: cs || wk || (status === 'idle' && u ? 'unread' : status) });
      const bridge = getConvBridge();
      if (id && typeof bridge?.resolve === 'function') {
        try {
          const br = bridge.resolve(id, summary);
          if (br) return mk(br.waiting ? 'blocked' : br.error ? 'error' : br.running ? 'running' : 'idle', br.waiting ? (br.waitingKind || 'approval') : '', br.state || '', Boolean(br.unread || unread));
        } catch {}
      }
      if (!summary || typeof summary !== 'object') return mk('idle', '', 'idle', false);
      let wk = '';
      if (Array.isArray(summary.waitingSteps)) for (const ws of summary.waitingSteps) {
        const inter = ws?.requestedInteraction?.interaction || ws?.interaction || ws;
        const k = String(inter?.case || ws?.interactionCase || ws?.kind || '').replace(/^requested_?interaction_?|_/gi, '').toLowerCase();
        const tn = String(ws?.toolName || ws?.tool?.name || ws?.name || '');
        const res = inter?.value?.resource || ws?.resource;
        const next = (k === 'askquestion' || /^ask_(?:user_)?question$|^request_user_input$/i.test(tn)) ? 'question'
          : (/^(?:(?:open|execute|capture|click|confirm)browser|browseraction)/.test(k) || (k === 'permission' && /^custom$/i.test(res?.action || '') && /^computer_confirm:/i.test(res?.target || ''))) ? 'takeover' : 'approval';
        if (next === 'takeover') { wk = 'takeover'; break; }
        if (next === 'question' || !wk) wk = next;
      }
      if (!wk && (hasInCol(indexes?.hasWaitingSteps, id) || Number(summary.openCardCount) > 0)) wk = 'approval';
      if (wk) return mk('blocked', wk, wk);
      const tr = summary.latestExecutorTerminationReason;
      if (tr === 1 || /ERROR$/.test(String(tr || '')) || summary.hasError || (id && capErrs?.[id])) return mk('error');
      if (!summary.killed && (summary.notFullyIdle || /^(?:2|4|BUSY)$|RUNNING$/.test(String(summary.status || '')) || summary.hasRunningSubagents || summary.hasActiveChildren)) {
        return (!summary.hasRunningSubagents && !summary.hasActiveChildren && F.isLiveAgentIdle(id)) ? mk('idle') : mk('running');
      }
      return mk('idle');
    }
    const computeStatus = (summary, cid, indexes, capErrs) => resolveSummaryConvState(summary, cid, indexes, capErrs).status;

    function isTopLevelVisible(summary, cascadeId) {
      if (!summary || typeof summary !== 'object') return false;
      const meta = summary.trajectoryMetadata || {};
      if (meta.parentConversationId || meta.isBattleModeFork) return false;
      if (meta.sourceMetadata && meta.sourceMetadata.hideFromConversationList) return false;
      const tt = summary.trajectoryType;
      if (tt === 'SIDE_QUESTION' || tt === 'COMMIT_MESSAGE_GENERATION' || tt === 2 || tt === 3) return false;
      if (summary.annotations && summary.annotations.archived === true) {
        return Boolean(cascadeId && S.snapshot && S.snapshot.assignments && Object.prototype.hasOwnProperty.call(S.snapshot.assignments, cascadeId));
      }
      return true;
    }

    function stripProtoMeta(val, depth) {
      const d = depth || 0;
      if (d > 10 || val === null || val === undefined) return val;
      if (typeof val !== 'object') return val;
      if (Array.isArray(val)) return val.map((x) => stripProtoMeta(x, d + 1));
      if (val instanceof Uint8Array || val instanceof Date) return val;
      const out = {};
      const keys = Object.keys(val);
      for (let i = 0; i < keys.length; i++) {
        const k = keys[i];
        if (k === '$typeName' || k === '$unknown') continue;
        const v = val[k];
        if (v !== undefined && typeof v !== 'function') {
          out[k] = stripProtoMeta(v, d + 1);
        }
      }
      return out;
    }

    function getEffectiveChatPolicy() {
      const raw = S.snapshot?.prefs?.chatPolicy;
      const readMode = (kind) => {
        const mode = { ...DEFAULT_CHAT_POLICY[kind] };
        const input = raw?.[kind];
        for (const key of Object.keys(mode)) {
          if (typeof input?.[key] === typeof mode[key]) mode[key] = input[key];
        }
        mode.allowedPlugins = Array.isArray(input?.allowedPlugins) ? input.allowedPlugins.slice() : [];
        mode.allowedMcps = Array.isArray(input?.allowedMcps) ? input.allowedMcps.slice() : [];
        return mode;
      };
      return {
        pure: readMode('pure'),
        spark: readMode('spark'),
        showTelemetryAboveComposer:
          typeof raw?.showTelemetryAboveComposer === 'boolean'
            ? raw.showTelemetryAboveComposer
            : DEFAULT_CHAT_POLICY.showTelemetryAboveComposer,
        showStarterChips:
          typeof raw?.showStarterChips === 'boolean'
            ? raw.showStarterChips
            : DEFAULT_CHAT_POLICY.showStarterChips,
      };
    }

    function getNewChatInstructions(kind) {
      const mode = getEffectiveChatPolicy()[kind === 'spark' ? 'spark' : 'pure'];
      const customInstructions = mode.instructions;
      return mode.instructionsEnabled && customInstructions.trim() ? { customInstructions } : {};
    }

    async function refreshHostCapabilities(force) {
      if (S.destroyed) return hostCapabilities;
      if (hostCapabilities.loading) return hostCapabilities.loading;
      const fresh = hostCapabilities.loaded && Date.now() - hostCapabilities.lastLoadedAt < 15000;
      if (!force && fresh) return hostCapabilities;
      const ls = F.getHostLsClient();
      if (!ls) return hostCapabilities;

      hostCapabilities.loading = (async () => {
        try {
          if (typeof ls.getAllPlugins === 'function') {
            const pr = await ls.getAllPlugins({});
            const rawList = Array.isArray(pr?.plugins)
              ? pr.plugins
              : Array.isArray(pr?.installedPlugins)
                ? pr.installedPlugins
                : [];
            const seen = new Set();
            const parsed = [];
            for (let i = 0; i < rawList.length; i++) {
              const p = rawList[i];
              const name = typeof p?.name === 'string' ? p.name.trim() : '';
              if (!name) continue;
              const lk = name.toLowerCase();
              if (seen.has(lk)) continue;
              seen.add(lk);
              const fsPath = typeof p.path === 'string' && p.path ? F.fileUriToFsPath(p.path) : '';
              parsed.push({
                name,
                displayName: typeof p.displayName === 'string' && p.displayName.trim() ? p.displayName.trim() : name,
                description: typeof p.description === 'string' ? p.description.trim() : '',
                path: fsPath,
                isBuiltin: Boolean(p.isBuiltin || p.builtin),
                disabled: Boolean(p.disabled || p.forceDisabled),
                hasHooks: Boolean(p.hooksJson && String(p.hooksJson).trim()),
                hasMcp: Array.isArray(p.mcpServers) && p.mcpServers.length > 0,
                hasRules: Array.isArray(p.rules) && p.rules.length > 0,
                hasSkills: Array.isArray(p.skills) && p.skills.length > 0,
                hasAgents: Array.isArray(p.agents) && p.agents.length > 0,
              });
            }
            parsed.sort((a, b) => {
              if (a.disabled !== b.disabled) return a.disabled ? 1 : -1;
              if (a.isBuiltin !== b.isBuiltin) return a.isBuiltin ? 1 : -1;
              return a.displayName.localeCompare(b.displayName, 'zh-CN');
            });
            hostCapabilities.plugins = parsed;
          }
        } catch {}

        try {
          if (typeof ls.getMcpServerStates === 'function') {
            const mr = await ls.getMcpServerStates({});
            const rawStates = Array.isArray(mr?.states)
              ? mr.states
              : Array.isArray(mr?.serverStates)
                ? mr.serverStates
                : [];
            const seen = new Set();
            const parsed = [];
            for (let i = 0; i < rawStates.length; i++) {
              const s = rawStates[i];
              const spec = s && s.spec && typeof s.spec === 'object' ? stripProtoMeta(s.spec) : null;
              const serverName =
                (spec && typeof spec.serverName === 'string' && spec.serverName.trim()) ||
                (typeof s?.serverName === 'string' && s.serverName.trim()) ||
                '';
              if (!serverName) continue;
              const lk = serverName.toLowerCase();
              if (seen.has(lk)) continue;
              seen.add(lk);
              const toolNames = Array.isArray(s?.tools)
                ? s.tools
                    .map((t) => (t && typeof t.name === 'string' ? t.name.trim() : ''))
                    .filter(Boolean)
                : [];
              parsed.push({
                serverName,
                pluginName: spec && typeof spec.pluginName === 'string' ? spec.pluginName.trim() : '',
                status: typeof s?.status === 'number' ? s.status : 0,
                toolCount: toolNames.length,
                toolNames,
                spec,
              });
            }
            parsed.sort((a, b) => a.serverName.localeCompare(b.serverName));
            hostCapabilities.mcps = parsed;
          }
        } catch {}

        hostCapabilities.loaded = true;
        hostCapabilities.lastLoadedAt = Date.now();
        hostCapabilities.loading = null;
        return hostCapabilities;
      })();
      return hostCapabilities.loading;
    }

    function buildChatIsolationBundle(kind, modelEnum, basePlanner, opts) {
      const isPure = kind !== 'spark';
      const policy = getEffectiveChatPolicy();
      const modePolicy = isPure ? policy.pure : policy.spark;
      const zeroTools = Boolean(isPure && modePolicy.zeroTools);
      const allowWeb = !zeroTools && Boolean(modePolicy.webSearch);
      const allowImage = !zeroTools && Boolean(modePolicy.imageAndFiles);
      const allowFiles = !isPure && Boolean(modePolicy.fileAccess);
      const allowSchedule = !isPure && Boolean(modePolicy.schedule);
      const allowSandbox = !isPure && Boolean(modePolicy.sandbox);

      const allowedPluginSet = new Set(
        zeroTools ? [] : (modePolicy.allowedPlugins || []).map((x) => String(x).toLowerCase())
      );
      const allowedMcpSet = new Set(
        zeroTools ? [] : (modePolicy.allowedMcps || []).map((x) => String(x).toLowerCase())
      );

      const allowedPluginPaths = [];
      const allowedBuiltinPlugins = [];
      for (let i = 0; i < hostCapabilities.plugins.length; i++) {
        const p = hostCapabilities.plugins[i];
        if (!allowedPluginSet.has(p.name.toLowerCase())) continue;
        if (p.isBuiltin) {
          allowedBuiltinPlugins.push(p.name);
        } else if (p.path) {
          allowedPluginPaths.push({ path: { case: 'absolute', value: p.path } });
        }
      }

      const allowedMcpSpecs = [];
      for (let i = 0; i < hostCapabilities.mcps.length; i++) {
        const m = hostCapabilities.mcps[i];
        if (!allowedMcpSet.has(m.serverName.toLowerCase())) continue;
        if (m.spec) {
          allowedMcpSpecs.push({ ...stripProtoMeta(m.spec), forceAllToolsEager: true });
        }
      }
      const allowMcp = !zeroTools && allowedMcpSpecs.length > 0;

      const customizationDiscoveryConfig = {
        hooks: { inheritUser: false, hooksPaths: [] },
        mcp: { inheritUser: false, servers: allowedMcpSpecs },
        plugins: {
          inheritUser: false,
          pluginsPaths: allowedPluginPaths,
          builtinPluginNames: allowedBuiltinPlugins,
        },
        agents: { inheritUser: false, builtinAgentNames: [], agents: [], agentsPaths: [] },
        skills: { inheritUser: false, skillsPaths: [], builtinSkillNames: [] },
        workflows: { inheritUser: false, workflowsPaths: [], builtinWorkflowNames: [] },
        rules: {
          inheritUser: Boolean(modePolicy.keepUserRules),
          rulesPaths: [],
          pluginPaths: allowedPluginPaths,
        },
      };

      const customizationConfig = {
        enableJsonHooks: false,
        enableTeamworkSubagent: false,
        mcpServers: allowedMcpSpecs,
        preInvocationHookNames: [],
        postInvocationHookNames: [],
        preToolHookNames: [],
        postToolHookNames: [],
        stopHookNames: [],
        customizationDiscoveryConfig,
      };

      const toolNames = [];
      if (!zeroTools) {
        if (allowWeb) {
          toolNames.push('search_web');
        }
        if (allowImage) {
          toolNames.push('generate_image');
        }
        if (allowFiles) {
          toolNames.push('read_file', 'write_file', 'edit_file');
        }
        if (allowSchedule) {
          toolNames.push('schedule');
        }
      }

      const capSummary = [];
      if (zeroTools) {
        capSummary.push(F.T('sysZeroTools'));
      } else {
        if (allowWeb) capSummary.push(F.T('sysAllowWeb'));
        if (allowImage) capSummary.push(F.T('sysAllowImg'));
        if (allowFiles) capSummary.push(F.T('sysAllowFiles'));
        if (allowSchedule) capSummary.push(F.T('sysAllowSchedule'));
        if (allowMcp) capSummary.push(F.T('sysAllowMcp', allowedMcpSpecs.length));
        if (allowedPluginPaths.length + allowedBuiltinPlugins.length > 0) {
          capSummary.push(F.T('sysAllowPlugins', allowedPluginPaths.length + allowedBuiltinPlugins.length));
        }
        if (capSummary.length === 0) capSummary.push(F.T('sysNoTools'));
      }

      const baseId = F.T(isPure ? 'sysPureId' : 'sysSparkId');
      const customInstr = opts?.customInstructions;
      const capEnd = isPure ? F.T('sysPureCapEnd') : allowSandbox ? F.T('sysSparkSandbox') : '';
      const systemPromptSections = [
        { title: 'identity', content: customInstr ? F.T('sysCustomHdr') + '\n' + customInstr + '\n\n' + baseId : baseId },
        { title: 'capabilities', content: F.T('sysCapTpl', capSummary.join(F.T('sysJoinSep'))) + capEnd },
      ];

      const customAgentConfig = {
        systemPromptSections,
        toolNames: Array.from(new Set(toolNames)),
        preInvocationHooks: [],
        postInvocationHooks: [],
        stopHooks: [],
        excludeDefaultComponents: true,
      };

      const baseTools = basePlanner && basePlanner.toolConfig && typeof basePlanner.toolConfig === 'object' ? basePlanner.toolConfig : {};
      const sharedRestrictedTools = {
        forceDisableToolCalling: zeroTools,
        mcp: { forceDisable: !allowMcp },
        invokeSubagent: { enabled: false },
        schedule: { enabled: allowSchedule, enableDaemon: allowSchedule },
        skillSearch: { enabled: false },
        listPluginAccounts: { enabled: allowMcp },
        antigravityBrowser: { enabled: false, enableBrowserSubagentWebview: false },
        runCommand: {
          ...(baseTools.runCommand && typeof baseTools.runCommand === 'object' ? baseTools.runCommand : {}),
          ...(isPure ? { forceDisable: true } : {}),
          enableTerminalSandbox: allowSandbox,
          disableSandboxBypass: true,
          autoCommandConfig: { autoExecutionPolicy: 1 },
        },
        searchWeb: { forceDisable: !allowWeb },
        readUrlContent: { forceDisable: !allowWeb },
        generateImage: { forceDisable: !allowImage },
        commandStatus: { forceDisable: true },
        code: { forceDisable: true },
        codeSearch: { forceDisable: true },
        grep: { forceDisable: true },
        find: { forceDisable: true },
        notebookEdit: { enabled: false },
        trajectorySearch: { forceDisable: true, conversationsEnabled: false, userActivitiesEnabled: false },
        disableSimpleResearchTools: true,
      };

      const fileToolsConfig = allowFiles
        ? {
            writeToFile: { forceDisable: false },
            viewFile: { forceDisable: false },
            listDir: { forceDisable: false },
            workspaceApi: { readOnly: false },
          }
        : {
            writeToFile: { forceDisable: true },
            viewFile: { forceDisable: true },
            listDir: { forceDisable: true },
            workspaceApi: { readOnly: true },
          };

      const plannerConfig = {
        ...(basePlanner && typeof basePlanner === 'object' ? basePlanner : {}),
        plannerTypeConfig: { case: 'customAgent', value: customAgentConfig },
        supportsLatexRendering: true,
        customizationDiscoveryConfig,
        customizationConfig,
        toolConfig: {
          ...baseTools,
          ...sharedRestrictedTools,
          ...fileToolsConfig,
        },
      };
      if (typeof modelEnum === 'number') {
        plannerConfig.planModel = modelEnum;
      }

      const dirPath = opts && typeof opts.dirPath === 'string' && opts.dirPath.trim() ? opts.dirPath.trim() : '';
      const customAgentSpec = {
        config: { case: 'customAgent', value: customAgentConfig },
        cascadeConfig: {
          plannerConfig,
          conversationHistoryConfig: {},
        },
        customizationConfig,
        mcpServers: allowedMcpSpecs,
        workspace: {
          case: 'workspacePaths',
          value: { absolutePaths: !isPure && dirPath ? [dirPath] : [] },
        },
      };

      return {
        customAgentConfig,
        customAgentSpec,
        allowedMcpSpecs,
        cascadeConfig: {
          plannerConfig,
          conversationHistoryConfig: {},
        },
        customizationConfig,
        customizationDiscoveryConfig,
      };
    }

    function isChatAssignedSession(cascadeId) {
      return Boolean(
        typeof cascadeId === 'string' &&
          cascadeId &&
          S.snapshot &&
          S.snapshot.assignments &&
          Object.prototype.hasOwnProperty.call(S.snapshot.assignments, cascadeId) &&
          S.snapshot.assignments[cascadeId] &&
          S.snapshot.assignments[cascadeId].mode === 'chat'
      );
    }

    function applyChatIsolationToSendArg(req) {
      if (!req || typeof req !== 'object') return req;
      const cid = typeof req.cascadeId === 'string' ? req.cascadeId : '';
      const assign =
        cid &&
        S.snapshot &&
        S.snapshot.assignments &&
        Object.prototype.hasOwnProperty.call(S.snapshot.assignments, cid)
          ? S.snapshot.assignments[cid]
          : null;
      if (!assign || assign.mode !== 'chat') return req;
      const kind = assign.placement && assign.placement.kind === 'spark' ? 'spark' : 'knowledge';
      const cleanReq = stripProtoMeta(req);
      const baseCfg = cleanReq.cascadeConfig && typeof cleanReq.cascadeConfig === 'object' ? cleanReq.cascadeConfig : {};
      const basePlanner = baseCfg.plannerConfig && typeof baseCfg.plannerConfig === 'object' ? baseCfg.plannerConfig : {};
      const override = sessionModelOverrides.get(cid);
      const effectiveModel = override && typeof override.modelEnum === 'number' ? override.modelEnum : basePlanner.planModel;
      const bundle = buildChatIsolationBundle(kind, effectiveModel, basePlanner, {
        customInstructions: typeof assign.instructionSnapshot === 'string' ? assign.instructionSnapshot : '',
      });
      cleanReq.cascadeConfig = {
        ...baseCfg,
        ...bundle.cascadeConfig,
        conversationHistoryConfig:
          baseCfg.conversationHistoryConfig && typeof baseCfg.conversationHistoryConfig === 'object'
            ? baseCfg.conversationHistoryConfig
            : {},
      };
      return cleanReq;
    }

    function invokeGuardedSend(orig, thisArg, args) {
      if (args.length > 0 && args[0] && typeof args[0] === 'object') {
        const req = args[0];
        if (isChatAssignedSession(req.cascadeId)) {
          let patched;
          try {
            patched = applyChatIsolationToSendArg(req);
          } catch (err) {
            const msg = String(err && err.message ? err.message : err);
            W.__agPrismSidebarLastSendError = `chatIsolationGuard:${msg}`;
            throw new Error(`Chat isolation failed (fail-closed): ${msg}`);
          }
          if (
            !patched ||
            typeof patched !== 'object' ||
            patched === req ||
            !patched.cascadeConfig ||
            typeof patched.cascadeConfig !== 'object' ||
            !patched.cascadeConfig.plannerConfig ||
            !patched.cascadeConfig.plannerConfig.toolConfig
          ) {
            W.__agPrismSidebarLastSendError = 'chatIsolationGuard:invalid-isolated-payload';
            throw new Error('Chat isolation failed (fail-closed): invalid isolated payload');
          }
          return orig.call(thisArg, patched, ...args.slice(1));
        }
      }
      return orig.apply(thisArg, args);
    }

    function installChatSendGuard() {
      if (S.destroyed || S.currentCfg.sidebarStudio !== 'on') return;
      if (host.lsWrapper && host.patchedWrapper !== host.lsWrapper && typeof host.lsWrapper.sendUserCascadeMessage === 'function') {
        const target = host.lsWrapper;
        const orig = target.sendUserCascadeMessage;
        host.patchedWrapper = target;
        host.origWrapperSend = orig;
        target.sendUserCascadeMessage = function (...args) {
          return invokeGuardedSend(orig, this, args);
        };
      }
      const rawLs = F.getHostLsClient();
      if (rawLs && rawLs !== host.lsWrapper && host.patchedRawLs !== rawLs && typeof rawLs.sendUserCascadeMessage === 'function') {
        const origRaw = rawLs.sendUserCascadeMessage;
        host.patchedRawLs = rawLs;
        host.origRawSend = origRaw;
        rawLs.sendUserCascadeMessage = function (...args) {
          return invokeGuardedSend(origRaw, this, args);
        };
      }
    }

    function uninstallChatSendGuard() {
      if (host.patchedWrapper && host.origWrapperSend) {
        try {
          host.patchedWrapper.sendUserCascadeMessage = host.origWrapperSend;
        } catch {}
      }
      host.patchedWrapper = null;
      host.origWrapperSend = null;
      if (host.patchedRawLs && host.origRawSend) {
        try {
          host.patchedRawLs.sendUserCascadeMessage = host.origRawSend;
        } catch {}
      }
      host.patchedRawLs = null;
      host.origRawSend = null;
    }

    F.resolveSummaryConvState = resolveSummaryConvState;
    F.isTopLevelVisible = isTopLevelVisible;
    F.getEffectiveChatPolicy = getEffectiveChatPolicy;
    F.getNewChatInstructions = getNewChatInstructions;
    F.refreshHostCapabilities = refreshHostCapabilities;
    F.buildChatIsolationBundle = buildChatIsolationBundle;
    F.installChatSendGuard = installChatSendGuard;
    F.uninstallChatSendGuard = uninstallChatSendGuard;
    F.catalogByCid = catalogByCid;
    F.getConvBridge = getConvBridge;
  };
})(typeof window !== 'undefined' ? window : globalThis);
