// Obsidian Prism 壁纸本地回环媒体/场景/母带服务与三端 RPC 广播引擎（Tier 2，无原型 Mixin）
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { sanitizeSecretText } from '../../sidecars/daemon/redact.mjs';
import {
  DEFAULT_ROOT_DIR,
  defaultCdp,
  WALLPAPER_MAX_PAYLOAD_BYTES,
  WALLPAPER_ALLOWED_ACTIONS,
  WALLPAPER_MUTATING_ACTIONS,
} from './constants.mjs';
import { serializeJsonForEval } from './fs-atomic.mjs';
import {
  buildStudioMasterMeta,
  resolveStudioPortFromRpc,
  resolveStudioTokenFromRpc,
  mergeStudioMetaObj,
  readThemeOverrideFromConfig,
  detectActiveThemeFromConfig,
  detectActiveSkinFromConfig,
  attachStudioMetaToResult,
  pickTrustedHostEntry,
  buildStudioIframeSyncStatement,
  dispatchSetThemeAction,
} from './wallpaper-theme-rpc.mjs';

export {
  buildStudioMasterMeta, attachStudioMetaToResult, readThemeOverrideFromConfig,
  detectActiveThemeFromConfig, detectActiveSkinFromConfig, dispatchSetThemeAction,
};

const STUDIO_LOOPBACK_HOST = '127.0.0.1';
const LOOPBACK_HOST_HEADER_RE = /^(?:127\.0\.0\.1|localhost|\[::1\])(?::\d{1,5})?$/i;
const ALLOWED_STUDIO_ORIGIN_RE = /^(?:https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::\d{1,5})?|vscode-file:\/\/[a-z0-9._-]+|app:\/\/[a-z0-9._-]+|plugin:\/\/[a-z0-9._-]+)$/i;
const MEDIA_ROUTE_RE = /^\/api\/wallpaper\/(?:media\/(steam-thumb|steam-video|recent|local-thumb|slot-preview)\/([A-Za-z0-9_-]{1,64})|(steam-thumb|local-thumb)(?:\/([A-Za-z0-9_-]{1,64}))?)$/;
const MAX_TRACKED_CLIENT_SESSIONS = 32;
const MUTATION_SEQ_ACTIONS = new Set(['set-config', 'save-config', 'select-steam', 'select-recent', 'pick-media', 'clear-media', 'we-scene-switch-mode', 'we-scene-apply-baked']);
const WE_SCENE_ALLOWED_ACTIONS = new Set([
  'we-scene-env', 'we-scene-props-get', 'we-scene-props-set',
  'we-scene-props-sync-we', 'we-scene-props-reset',
  'we-scene-render', 'we-scene-render-status', 'we-scene-apply-baked', 'we-scene-switch-mode', 'we-scene-close', 'we-scene-viewport', 'we-scene-pause', 'we-scene-throttle',
]);
const isAllowedStudioAction = (act) => act === 'set-theme' || WALLPAPER_ALLOWED_ACTIONS.has(act) || WE_SCENE_ALLOWED_ACTIONS.has(act);
const API_SECURITY_CSP = "default-src 'none'; base-uri 'none'; form-action 'none'";

export const MASTER_ROUTE_TABLE = Object.freeze({
  '/masters/daylight-blinds.avif': Object.freeze({ file: 'daylight-blinds.avif', contentType: 'image/avif', maxBytes: 1024 * 1024 }),
  '/masters/daylight-blinds-depth.png': Object.freeze({ file: 'daylight-blinds-depth.png', contentType: 'image/png', maxBytes: 1024 * 1024 }),
});

export function extractRuntimeHashFromExpr(expr) {
  if (typeof expr !== 'string' || !expr) return '';
  const m = /\bconst\s+targetHash\s*=\s*"([^"]+)"/.exec(expr);
  return m ? m[1] : '';
}

export function getCurrentWallpaperRuntimeHash(rpc) {
  const cdp = rpc?.getCdp?.();
  if (!cdp) return '';
  if (typeof cdp.getWallpaperRuntimeHash === 'function') {
    try {
      const h = cdp.getWallpaperRuntimeHash();
      if (typeof h === 'string' && h) return h;
    } catch {}
  }
  if (typeof cdp.buildWallpaperRuntimeExpression === 'function') {
    try {
      return extractRuntimeHashFromExpr(cdp.buildWallpaperRuntimeExpression());
    } catch {}
  }
  return '';
}

export function needsWallpaperRuntimeMount(rpc, entry) {
  if (!entry || !entry.wallpaperRuntimeMounted) return true;
  const currentHash = getCurrentWallpaperRuntimeHash(rpc);
  return Boolean(currentHash && entry.wallpaperRuntimeHash !== currentHash);
}

async function isWallpaperDisabled(rpc) {
  try {
    const mainCfg = rpc?.getCdp?.()?.readConfig?.();
    if (mainCfg?.features?.wallpaper === false) return true;
    const orch = rpc?.channelOrchestrator;
    const svc = orch?.services?.wallpaperService;
    if (svc && typeof svc.getConfigSync === 'function') return svc.getConfigSync()?.enabled === false;
    if (typeof orch?.ensureWallpaperService === 'function') {
      const s = await orch.ensureWallpaperService().catch(() => null);
      const wpCfg = s?.getConfigSync?.() || (typeof s?.getConfig === 'function' ? await s.getConfig().catch(() => null) : null);
      if (wpCfg && typeof wpCfg === 'object') return wpCfg.enabled === false;
    }
    const wp = mainCfg?.wallpaper;
    return wp === false || wp?.enabled === false;
  } catch { return false; }
}

async function deliverWallpaperBundleToEntry(rpc, entry, ctxId, spec) {
  if (!entry || entry.session?.closed || entry.wallpaperSkipped) return { ok: false, error: 'entry_unavailable' };
  if (spec.tag === 'runtime' && await isWallpaperDisabled(rpc)) return { ok: true, skipped: true, reason: 'wallpaper_disabled' };
  const cdp = rpc.getCdp();
  if (typeof cdp?.[spec.builder] !== 'function') return { ok: false, error: `${spec.tag}_builder_unavailable` };
  const expr = cdp[spec.builder](...(spec.args || []));
  if (!expr) return { ok: false, error: `${spec.tag}_bundle_empty` };
  const exprHash = spec.tag === 'runtime' ? extractRuntimeHashFromExpr(expr) : '';
  const p = { expression: expr, returnByValue: true, awaitPromise: false };
  if (typeof ctxId === 'number') p.contextId = ctxId;
  else if (typeof entry.sidebarHostContextId === 'number') p.contextId = entry.sidebarHostContextId;
  try {
    const val = (await entry.session.send('Runtime.evaluate', p, 4500))?.result?.value;
    if (val && val.ok !== false) {
      if (val.status !== 'deferred') {
        entry[spec.flag] = true;
        if (spec.tag === 'runtime') {
          let curHash = '';
          if (typeof cdp.getWallpaperRuntimeHash === 'function') {
            try { curHash = String(cdp.getWallpaperRuntimeHash() || ''); } catch {}
          }
          entry.wallpaperRuntimeHash = (typeof val.codeHash === 'string' && val.codeHash) || exprHash || curHash || '';
        }
      }
      return val;
    }
    if (spec.tag === 'runtime') {
      entry.wallpaperRuntimeMounted = false;
      entry.wallpaperRuntimeHash = '';
    }
    return val || { ok: false, error: `${spec.tag}_eval_failed` };
  } catch (err) { return { ok: false, error: sanitizeSecretText(err?.message || err) }; }
}

export const deliverWallpaperRuntimeToEntry = (rpc, entry, executionContextId = undefined) =>
  deliverWallpaperBundleToEntry(rpc, entry, executionContextId, { builder: 'buildWallpaperRuntimeExpression', flag: 'wallpaperRuntimeMounted', tag: 'runtime' });

export const deliverWallpaperHudToEntry = (rpc, entry, executionContextId = undefined, opts = null) =>
  deliverWallpaperBundleToEntry(rpc, entry, executionContextId, { builder: 'buildWallpaperHudExpression', args: [null, { autoOpen: opts?.autoOpen !== false }], flag: 'wallpaperHudMounted', tag: 'hud' });

const DISPATCH_UI_ALLOWED_COMMANDS = new Set(['toggle-hud', 'open-hud', 'close-hud', 'set-peek', 'toggle-split', 'select-swatch', 'reset-curator']);

export async function dispatchWallpaperUiCommand(rpc, rawCmd = {}, { preferredEntry = null } = {}) {
  const inp = rawCmd && typeof rawCmd === 'object' && !Array.isArray(rawCmd) ? rawCmd : {};
  const cmd = typeof inp.command === 'string' ? inp.command.trim().toLowerCase() : '';
  const target = typeof inp.target === 'string' ? inp.target.trim().toLowerCase() : 'hud';
  if (cmd && !DISPATCH_UI_ALLOWED_COMMANDS.has(cmd)) return { ok: false, error: `Invalid dispatch-ui command: ${cmd}` };
  if (!cmd && target !== 'hud' && target !== 'settings') return { ok: false, error: `Invalid dispatch-ui target: ${target || 'empty'}` };
  const picked = pickTrustedHostEntry(rpc, preferredEntry);
  if (!picked) return { ok: false, error: 'no_active_host_window' };
  const { entry: chosen, ctxId } = picked;

  if (cmd) {
    if (!await isWallpaperDisabled(rpc) && needsWallpaperRuntimeMount(rpc, chosen)) await deliverWallpaperRuntimeToEntry(rpc, chosen, ctxId).catch(() => null);
    if ((cmd === 'toggle-hud' || cmd === 'open-hud' || cmd === 'close-hud') && !chosen.wallpaperHudMounted) {
      await deliverWallpaperHudToEntry(rpc, chosen, ctxId, { autoOpen: false }).catch(() => null);
    }
    const clean = { command: cmd };
    if (cmd === 'set-peek') clean.active = Boolean(inp.active);
    if (cmd === 'select-swatch') { const i = Number(inp.index); clean.index = Number.isFinite(i) ? Math.max(0, Math.min(3, Math.round(i))) : 0; }
    const cmdJson = serializeJsonForEval(clean);
    const expr = `(()=>{try{const c=${cmdJson},h=window.__agPrismWallpaperHud||globalThis.__agPrismWallpaperHud;if(c.command==='toggle-hud'&&h&&typeof h.toggle==='function')return{ok:true,command:c.command,open:Boolean(h.toggle())};if(c.command==='open-hud'&&h&&typeof h.open==='function'){h.open();return{ok:true,command:c.command,open:true};}if(c.command==='close-hud'&&h&&typeof h.close==='function'){h.close();return{ok:true,command:c.command,open:false};}const w=window.__agPrismWallpaper||globalThis.__agPrismWallpaper;if(w&&typeof w.handleCommand==='function'){const r=w.handleCommand(c);return{ok:true,command:c.command,result:r&&typeof r==='object'?r:{handled:Boolean(r)}};}return{ok:false,error:'wallpaper_client_unavailable'};}catch(e){return{ok:false,error:String(e&&e.message||e).slice(0,200)};}})()`;
    const p = { expression: expr, returnByValue: true, awaitPromise: false };
    if (typeof ctxId === 'number') p.contextId = ctxId;
    try {
      const val = (await chosen.session.send('Runtime.evaluate', p, 3000))?.result?.value;
      return val && typeof val === 'object' ? val : { ok: true, command: cmd };
    } catch (err) { return { ok: false, error: sanitizeSecretText(err?.message || err) }; }
  }

  if (target === 'hud') {
    const r = await deliverWallpaperHudToEntry(rpc, chosen, ctxId, { autoOpen: true });
    return { ok: Boolean(r && r.ok !== false), target: 'hud', status: r?.status || 'dispatched' };
  }
  const dockExpr = `(()=>{try{const d=window.__agPrismDock||globalThis.__agPrismDock;if(d&&typeof d.open==='function'){d.open({tab:'wallpaper'});return{ok:true,via:'prism-dock'};}const hasDock=Boolean(document.querySelector?.('[data-testid="ag-prism-dock-trigger"],[data-testid="ag-prism-dock-root"]')||window.__agPrismDockModules);const CE=window.CustomEvent||globalThis.CustomEvent;if(typeof window.dispatchEvent==='function'){window.dispatchEvent(CE?new CE('ag-prism-open-dock',{detail:{tab:'wallpaper'}}):{type:'ag-prism-open-dock',detail:{tab:'wallpaper'}});if(hasDock)return{ok:true,via:'prism-dock-event'};}}catch{}return{ok:false};})()`;
  const dockP = { expression: dockExpr, returnByValue: true, awaitPromise: false };
  if (typeof ctxId === 'number') dockP.contextId = ctxId;
  const dockRes = (await chosen.session.send('Runtime.evaluate', dockP, 2500).catch(() => null))?.result?.value;
  if (dockRes && dockRes.ok) return { ok: true, target: 'settings', via: dockRes.via || 'prism-dock' };
  await rpc.channelOrchestrator?.deliverSettingsChannelToEntry?.(chosen, ctxId)?.catch?.(() => null);
  const p = { expression: `(()=>{try{const s=document.querySelector?.('[data-testid="prism-wallpaper-settings"]')||document.getElementById?.('ag-cs-settings-sec');s?.scrollIntoView?.({behavior:'smooth',block:'center'});return{ok:true,found:Boolean(s)};}catch{return{ok:false};}})()`, returnByValue: true, awaitPromise: false };
  if (typeof ctxId === 'number') p.contextId = ctxId;
  await chosen.session.send('Runtime.evaluate', p, 2500).catch(() => {});
  return { ok: true, target: 'settings' };
}

export async function broadcastWallpaperConfigToWindows(rpc, latestCfg, { excludeEntry = null, includeEntry = null, includeContextId = undefined } = {}) {
  if (!latestCfg || typeof latestCfg !== 'object') return 0;
  const cdp = rpc.getCdp();
  const studioPort = resolveStudioPortFromRpc(rpc);
  const studioMeta = buildStudioMasterMeta(studioPort);
  const broadcastCfg = studioMeta.studioBaseUrl ? mergeStudioMetaObj(latestCfg, studioMeta) : latestCfg;
  const themeOverride = readThemeOverrideFromConfig(cdp);
  const activeTheme = detectActiveThemeFromConfig(cdp);
  const hostTheme = themeOverride === 'dark' || themeOverride === 'light' ? themeOverride : (rpc._lastHostTheme || activeTheme);
  const syncMsgJson = serializeJsonForEval({
    type: 'wallpaper-state-sync',
    payload: {
      ok: true, config: broadcastCfg, activeTheme, hostTheme, themeOverride,
      activeSkin: detectActiveSkinFromConfig(cdp),
      ...(studioMeta.studioBaseUrl ? studioMeta : {}),
    },
  });
  const iframeStmt = buildStudioIframeSyncStatement(syncMsgJson, studioPort);

  const cfgJson = serializeJsonForEval(broadcastCfg);
  const dockSyncStmt = `try{window.__agPrismDock?.syncWp?.(${cfgJson});}catch{}`;

  if (excludeEntry && !excludeEntry.session?.closed && !excludeEntry.wallpaperSkipped) {
    const t = rpc.resolveTrustedBroadcastContextId(excludeEntry);
    if (t.ok) {
      const p = { expression: `(()=>{${dockSyncStmt}${iframeStmt}})()`, returnByValue: true, awaitPromise: false };
      if (typeof t.contextId === 'number') p.contextId = t.contextId;
      await excludeEntry.session.send('Runtime.evaluate', p, 2000).catch(() => {});
    }
  }

  const peerExpr = `(()=>{try{window.__agPrismWallpaper?.applyConfig?.(${cfgJson});}catch{}${dockSyncStmt}${iframeStmt}})()`;

  const deliverOne = async (other, fallbackCtxId = undefined) => {
    if (!other || other === excludeEntry || other.session?.closed || other.wallpaperSkipped) return false;
    if (!other.sidebarHostVerified && other.verifyDirty) {
      let tid = null;
      const guard = new Promise((r) => { tid = setTimeout(() => r(null), 2500); });
      const verifyPromise = Promise.resolve()
        .then(() => rpc.invokeVerifyAndHealEntry(other, true))
        .catch(() => null);
      try {
        await Promise.race([verifyPromise, guard]);
      } finally {
        if (tid) clearTimeout(tid);
      }
    }
    let target = rpc.resolveTrustedBroadcastContextId(other);
    if (!target.ok && other === includeEntry && other.sidebarHostVerified === true && typeof fallbackCtxId === 'number') {
      target = { ok: true, contextId: fallbackCtxId };
    }
    if (!target.ok) return false;
    if (broadcastCfg.enabled && needsWallpaperRuntimeMount(rpc, other)) {
      await deliverWallpaperRuntimeToEntry(rpc, other, target.contextId).catch(() => null);
    }
    const p = { expression: peerExpr, returnByValue: true, awaitPromise: false };
    if (typeof target.contextId === 'number') p.contextId = target.contextId;
    return other.session.send('Runtime.evaluate', p, 2500).then(() => true).catch(() => false);
  };

  const targets = [];
  let sawInclude = false;
  for (const other of rpc.sessionRegistry?.sessions?.values?.() || []) {
    if (other === includeEntry) sawInclude = true;
    targets.push({ entry: other, fallbackCtxId: undefined });
  }
  if (includeEntry && !sawInclude) {
    targets.push({ entry: includeEntry, fallbackCtxId: includeContextId });
  }
  const results = await Promise.allSettled(
    targets.map(({ entry: other, fallbackCtxId }) => deliverOne(other, fallbackCtxId))
  );
  let delivered = 0;
  for (const r of results) {
    if (r.status === 'fulfilled' && r.value === true) delivered += 1;
  }
  return delivered;
}

export async function executeWallpaperRpc(rpc, action, actionPayload = {}, { entry = null, executionContextId = undefined, broadcastAll = false } = {}) {
  const act = typeof action === 'string' ? action.trim() : '';
  if (!isAllowedStudioAction(act)) return { ok: false, error: `Unknown wallpaper action: ${act || 'empty'}` };
  const safePayload = actionPayload && typeof actionPayload === 'object' && !Array.isArray(actionPayload) ? actionPayload : {};

  if (act === 'set-theme') return dispatchSetThemeAction(rpc, safePayload, { preferredEntry: entry });
  if (act === 'request-scene-bundle') return { ok: false, delivered: false, reason: 'scene-engine-removed' };
  if (act === 'request-runtime-bundle') {
    if (await isWallpaperDisabled(rpc)) return { ok: true, skipped: true, reason: 'wallpaper_disabled', mountedCount: 0 };
    if (entry) return deliverWallpaperRuntimeToEntry(rpc, entry, executionContextId);
    let mountedCount = 0;
    for (const item of rpc.sessionRegistry.sessions.values()) {
      const t = rpc.resolveTrustedBroadcastContextId(item);
      if (!t.ok || item.wallpaperSkipped) continue;
      const r = await deliverWallpaperRuntimeToEntry(rpc, item, t.contextId);
      if (r && r.ok !== false) mountedCount += 1;
    }
    return { ok: true, mountedCount };
  }
  if (act === 'request-hud-bundle') {
    return entry ? deliverWallpaperHudToEntry(rpc, entry, executionContextId, safePayload) : dispatchWallpaperUiCommand(rpc, { target: 'hud' });
  }
  if (act === 'dispatch-ui') return dispatchWallpaperUiCommand(rpc, safePayload, { preferredEntry: entry });

  let result, svc = null, hookBroadcasted = false;
  try {
    svc = await rpc.channelOrchestrator.ensureWallpaperService();
    const cdpT = rpc.getCdp();
    const resolveHookTheme = () => {
      const ov = cdpT?.readConfig?.()?.themeOverride;
      if ((!ov || ov === 'auto') && (rpc._lastHostTheme === 'light' || rpc._lastHostTheme === 'dark')) return rpc._lastHostTheme;
      return detectActiveThemeFromConfig(cdpT);
    };
    const svcHooks = {
      getActiveTheme: resolveHookTheme,
      onConfigChanged: (latestCfg) => {
        if (!latestCfg || typeof latestCfg !== 'object') return Promise.resolve(0);
        hookBroadcasted = true;
        return broadcastWallpaperConfigToWindows(rpc, latestCfg, { excludeEntry: null }).catch(() => 0);
      },
    };
    result = !svc || typeof svc.handleAction !== 'function'
      ? { ok: false, error: 'wallpaper_service_unavailable' }
      : await svc.handleAction(act, safePayload, svcHooks);
    if (
      act === 'get-state'
      && result
      && result.ok
      && result.steam?.authorized
      && result.steam?.authorizedRoot
      && !result.steam?.scanned
      && !(Array.isArray(result.steam?.items) && result.steam.items.length > 0)
      && typeof svc?.handleAction === 'function'
    ) {
      const scanRes = await svc.handleAction('scan-steam', {}).catch(() => null);
      if (scanRes && scanRes.ok) {
        const refreshed = await svc.handleAction(act, safePayload, svcHooks).catch(() => null);
        if (refreshed && refreshed.ok) result = refreshed;
        else {
          result = {
            ...result,
            steam: {
              ...result.steam,
              scanned: true,
              scannedAt: Date.now(),
              items: Array.isArray(scanRes.items) ? scanRes.items : [],
              ...(scanRes.stats ? { stats: scanRes.stats } : {}),
            },
          };
        }
      }
    }
  } catch (err) {
    result = { ok: false, error: sanitizeSecretText(err?.message || err) };
  }

  let studioPort = resolveStudioPortFromRpc(rpc);
  if (!studioPort) {
    const srv = rpc?.channelOrchestrator?.services?.wallpaperStudioServer
      || rpc?.channelOrchestrator?.wallpaperStudioServer
      || rpc?.wallpaperStudioServer || null;
    if (srv?._startingPromise) {
      await srv._startingPromise.catch(() => null);
      studioPort = resolveStudioPortFromRpc(rpc);
    } else if (typeof rpc?.channelOrchestrator?.services?.startWallpaperStudioServer === 'function') {
      await rpc.channelOrchestrator.services.startWallpaperStudioServer().catch(() => null);
      studioPort = resolveStudioPortFromRpc(rpc);
    }
  }
  const studioToken = resolveStudioTokenFromRpc(rpc);
  const cdp = rpc.getCdp();
  const themeOverride = readThemeOverrideFromConfig(cdp);
  const activeTheme = themeOverride === 'dark' || themeOverride === 'light'
    ? themeOverride
    : (result?.activeTheme || detectActiveThemeFromConfig(cdp));
  const hostTheme = themeOverride === 'dark' || themeOverride === 'light'
    ? themeOverride
    : (result?.hostTheme || rpc._lastHostTheme || activeTheme);
  if (result && result.ok && (act === 'get-state' || act === 'get-config')) {
    result = attachStudioMetaToResult(
      { ...result, activeTheme, hostTheme, themeOverride, activeSkin: result.activeSkin || detectActiveSkinFromConfig(cdp) },
      studioPort,
      { themeOverride, hostTheme, studioToken }
    );
  } else if (result && result.ok && studioPort > 0) {
    result = attachStudioMetaToResult(result, studioPort, { themeOverride, hostTheme, studioToken });
  }

  const shouldBroadcast = Boolean(
    !hookBroadcasted && result && result.ok && (
      WALLPAPER_MUTATING_ACTIONS.has(act)
      || act === 'we-scene-apply-baked'
      || (act === 'we-scene-render' && result.applied === true)
      || (act === 'we-scene-pause' && result.recovered === true)
    )
  );
  if (shouldBroadcast) {
    let latestCfg = result.config && typeof result.config === 'object' ? result.config : null;
    if (!latestCfg && svc) {
      try {
        if (typeof svc.getState === 'function') {
          const st = await svc.getState();
          if (st?.config && typeof st.config === 'object') latestCfg = st.config;
        } else if (typeof svc.getConfigSync === 'function') latestCfg = svc.getConfigSync();
      } catch {}
    }
    if (latestCfg && typeof latestCfg === 'object') {
      let justMountedSelfRuntime = false;
      if (latestCfg.enabled && entry && !entry.session?.closed && needsWallpaperRuntimeMount(rpc, entry)) {
        const mountRes = await deliverWallpaperRuntimeToEntry(rpc, entry, executionContextId).catch(() => null);
        if (mountRes && mountRes.ok !== false) justMountedSelfRuntime = true;
      }
      const shouldApplyToSelf = Boolean(broadcastAll || justMountedSelfRuntime);
      await broadcastWallpaperConfigToWindows(rpc, latestCfg, {
        excludeEntry: shouldApplyToSelf ? null : entry,
        ...(shouldApplyToSelf && entry ? { includeEntry: entry, includeContextId: executionContextId } : {}),
      });
    }
  }
  return result;
}

function parseValidStudioPort(val, { allowZero = false } = {}) {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(String(val).trim());
  if (!Number.isInteger(n)) return null;
  return allowZero && n === 0 ? 0 : (n >= 1024 && n <= 65535 ? n : null);
}

function readSafeRegularBuffer(filePath, maxBytes, expectedRootReal = '') {
  try {
    const st = fs.lstatSync(filePath);
    if (st.isSymbolicLink() || !st.isFile() || st.size > maxBytes) return null;
    const realFile = fs.realpathSync(filePath);
    if (expectedRootReal) {
      const pfx = expectedRootReal.endsWith(path.sep) ? expectedRootReal : expectedRootReal + path.sep;
      const ok = process.platform === 'win32' ? realFile.toLowerCase().startsWith(pfx.toLowerCase()) : realFile.startsWith(pfx);
      if (!ok) return null;
    }
    const rSt = fs.lstatSync(realFile);
    return rSt.isSymbolicLink() || !rSt.isFile() || rSt.size > maxBytes ? null : fs.readFileSync(realFile);
  } catch { return null; }
}

export class WallpaperStudioServer {
  constructor({
    rootDir = DEFAULT_ROOT_DIR, studioWebPort = null, studioUiToken = null,
    executeWallpaperRpc: rpcFn = null, ensureWallpaperService = null, cdp = null, log = () => {},
  } = {}) {
    this._rootDir = path.resolve(rootDir || DEFAULT_ROOT_DIR);
    this._explicitPort = studioWebPort;
    this._explicitToken = typeof studioUiToken === 'string' ? studioUiToken : null;
    this._autoToken = '';
    this._executeWallpaperRpc = rpcFn;
    this._ensureWallpaperService = ensureWallpaperService;
    this._cdp = cdp;
    this._log = log;
    this.server = null; this.port = 0; this._startingPromise = null;
    this._sockets = new Set(); this._lastForbiddenLogAt = 0; this._suppressedForbidden = 0;
    this._clientMutationSeqs = new Map();
  }

  setRootDir(dir) { if (dir) this._rootDir = path.resolve(dir); }
  getPort() { return this.port || 0; }
  getToken() { return this._resolveExpectedToken(); }
  _readThemeMeta() {
    const c = this._cdp || defaultCdp;
    const themeOverride = readThemeOverrideFromConfig(c);
    return { themeOverride, hostTheme: themeOverride === 'dark' || themeOverride === 'light' ? themeOverride : detectActiveThemeFromConfig(c), studioToken: this.getToken() };
  }
  _resolveTargetPort() {
    if (this._explicitPort !== null && this._explicitPort !== undefined && this._explicitPort !== '') {
      return parseValidStudioPort(this._explicitPort, { allowZero: true });
    }
    const rawEnv = process.env.ANTIGRAVITY_SIDECAR_WEB_PORT;
    if (rawEnv === undefined || rawEnv === null || String(rawEnv).trim() === '') return 0;
    return parseValidStudioPort(rawEnv, { allowZero: false });
  }
  _resolveExpectedToken() {
    if (this._explicitToken !== null) return this._explicitToken.trim();
    const envTok = String(process.env.ANTIGRAVITY_SIDECAR_UI_TOKEN || '').trim();
    if (envTok) return envTok;
    if (!this._autoToken) this._autoToken = crypto.randomBytes(24).toString('hex');
    return this._autoToken;
  }
  _hdr(req, k) { const v = req?.headers?.[k]; return typeof v === 'string' ? v.trim() : ''; }

  _logForbidden(reason, req, pathname = '') {
    const now = Date.now();
    if (now - this._lastForbiddenLogAt < 3000) { this._suppressedForbidden += 1; return; }
    const sup = this._suppressedForbidden; this._lastForbiddenLogAt = now; this._suppressedForbidden = 0;
    const m = String(req?.method || 'GET').toUpperCase();
    const p = sanitizeSecretText(pathname || String(req?.url || '/').split('?')[0].slice(0, 80));
    this._log(`[!] WallpaperStudioServer 403 ${reason} ${m} ${p} site=${this._hdr(req, 'sec-fetch-site') || '-'} dest=${this._hdr(req, 'sec-fetch-dest') || '-'} origin=${req?.headers?.origin ? 'yes' : 'no'}${sup ? ` (+${sup} suppressed)` : ''}`);
  }

  _verifyHostHeader(req) { const t = this._hdr(req, 'host'); return Boolean(t && t.length <= 64 && LOOPBACK_HOST_HEADER_RE.test(t)); }

  _verifyOriginHeader(req) {
    const raw = req?.headers?.origin;
    if (raw === undefined || raw === null || raw === '') return { ok: true, echoOrigin: '' };
    if (typeof raw !== 'string') return { ok: false, echoOrigin: '' };
    const t = raw.trim();
    return t && t.length <= 160 && ALLOWED_STUDIO_ORIGIN_RE.test(t) ? { ok: true, echoOrigin: t } : { ok: false, echoOrigin: '' };
  }

  _verifyFetchSiteHeader(req, echoOrigin = '', { pathname = '', method = '' } = {}) {
    const rawSite = req?.headers?.['sec-fetch-site'];
    if (rawSite === undefined || rawSite === null || rawSite === '') return true;
    if (typeof rawSite !== 'string') return false;
    const site = rawSite.trim().toLowerCase();
    if (!site || site === 'none' || site === 'same-origin' || site === 'same-site') return true;
    if (site !== 'cross-site') return false;
    if (echoOrigin && ALLOWED_STUDIO_ORIGIN_RE.test(echoOrigin)) return true;
    const isMaster = Object.prototype.hasOwnProperty.call(MASTER_ROUTE_TABLE, pathname);
    const isMedia = MEDIA_ROUTE_RE.test(pathname);
    if ((method === 'GET' || method === 'HEAD') && (isMaster || isMedia)) {
      const dest = this._hdr(req, 'sec-fetch-dest').toLowerCase();
      const ref = this._hdr(req, 'referer');
      const refOrigin = ref ? ((/^([a-z][a-z0-9+.-]*:\/\/[^/?#]+)/i.exec(ref) || [])[1] || '') : '';
      if (ref && (!refOrigin || !ALLOWED_STUDIO_ORIGIN_RE.test(refOrigin))) return false;
      if (dest === 'image' || (isMedia && dest === 'video') || (refOrigin && ALLOWED_STUDIO_ORIGIN_RE.test(refOrigin))) return true;
    }
    return false;
  }

  _verifyRequestToken(req, urlObj) {
    const expected = this._resolveExpectedToken();
    if (!expected) return false;
    const cand = this._hdr(req, 'x-sidecar-token') || this._hdr(req, 'x-antigravity-token') || (urlObj ? String(urlObj.searchParams.get('token') || '').trim() : '');
    if (!cand) return false;
    const eB = Buffer.from(expected, 'utf8'), cB = Buffer.from(cand, 'utf8');
    return eB.length > 0 && eB.length === cB.length && crypto.timingSafeEqual(eB, cB);
  }

  _checkAndRecordMutationSeq(action, body, payload) {
    if (!MUTATION_SEQ_ACTIONS.has(action)) return { stale: false };
    const sid = String(typeof payload?.clientSessionId === 'string' ? payload.clientSessionId : (typeof body?.clientSessionId === 'string' ? body.clientSessionId : '')).trim();
    const rawSeq = payload?.clientMutationSeq !== undefined ? payload.clientMutationSeq : body?.clientMutationSeq;
    const seq = typeof rawSeq === 'number' || (typeof rawSeq === 'string' && rawSeq.trim() !== '') ? Number(rawSeq) : NaN;
    if (!sid || sid.length > 64 || !Number.isInteger(seq) || seq <= 0) return { stale: false };
    const prev = this._clientMutationSeqs.get(sid) || 0;
    if (seq < prev) return { stale: true };
    if (this._clientMutationSeqs.has(sid)) this._clientMutationSeqs.delete(sid);
    else if (this._clientMutationSeqs.size >= MAX_TRACKED_CLIENT_SESSIONS) {
      const oldest = this._clientMutationSeqs.keys().next().value;
      if (oldest !== undefined) this._clientMutationSeqs.delete(oldest);
    }
    this._clientMutationSeqs.set(sid, seq);
    return { stale: false };
  }

  async _attachLatestConfig() {
    try {
      const meta = buildStudioMasterMeta(this.getPort());
      const svc = typeof this._ensureWallpaperService === 'function' ? await this._ensureWallpaperService() : null;
      let cfg = svc?.getConfigSync?.() || null;
      if (!cfg && typeof this._executeWallpaperRpc === 'function') {
        const st = await this._executeWallpaperRpc('get-state', {}, { broadcastAll: false });
        if (st?.config && typeof st.config === 'object') cfg = st.config;
      }
      return cfg ? (meta.studioBaseUrl ? mergeStudioMetaObj(cfg, meta) : cfg) : null;
    } catch { return null; }
  }

  _buildBaseHeaders(extra = {}, echoOrigin = '') {
    const h = {
      'Content-Security-Policy': API_SECURITY_CSP, 'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store', 'Cross-Origin-Resource-Policy': 'cross-origin', ...extra,
    };
    if (echoOrigin) {
      h['Access-Control-Allow-Origin'] = echoOrigin; h.Vary = 'Origin';
      h['Access-Control-Allow-Methods'] = 'GET, HEAD, POST, OPTIONS';
      h['Access-Control-Allow-Headers'] = 'Content-Type, X-Sidecar-Token, X-Antigravity-Token';
      h['Access-Control-Max-Age'] = '600';
    }
    return h;
  }

  _sendJson(res, code, payload, echoOrigin = '', headOnly = false) {
    const body = Buffer.from(JSON.stringify(payload), 'utf8');
    res.writeHead(code, this._buildBaseHeaders({ 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': String(body.length) }, echoOrigin));
    res.end(headOnly ? undefined : body);
  }

  _sendBuffer(res, code, mime, buf, echoOrigin = '', headOnly = false, extra = {}) {
    res.writeHead(code, this._buildBaseHeaders({ 'Content-Type': mime, 'Content-Length': String(buf.length), ...extra }, echoOrigin));
    res.end(headOnly ? undefined : buf);
  }

  _readDirAssetBuffer(subDir, fileName, maxBytes) {
    const dir = path.join(this._rootDir, 'vendor', 'wallpaper', subDir);
    try {
      const st = fs.lstatSync(dir);
      if (st.isSymbolicLink() || !st.isDirectory()) return null;
      const realDir = fs.realpathSync(dir);
      return readSafeRegularBuffer(path.join(realDir, fileName), maxBytes, realDir);
    } catch { return null; }
  }

  async _readJsonBody(req) {
    return new Promise((resolve) => {
      const chunks = [];
      let total = 0, tooLarge = false, settled = false;
      const finish = (v) => { if (!settled) { settled = true; resolve(v); } };
      req.on('data', (chunk) => {
        if (tooLarge || settled) return;
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), 'utf8');
        total += buf.length;
        if (total > WALLPAPER_MAX_PAYLOAD_BYTES) { tooLarge = true; chunks.length = 0; return; }
        chunks.push(buf);
      });
      req.on('end', () => {
        if (tooLarge) return finish({ ok: false, status: 413, error: 'payload_too_large' });
        if (total === 0) return finish({ ok: true, data: {} });
        try {
          const p = JSON.parse(Buffer.concat(chunks, total).toString('utf8'));
          return p && typeof p === 'object' && !Array.isArray(p) ? finish({ ok: true, data: p }) : finish({ ok: false, status: 400, error: 'invalid_json_object' });
        } catch { return finish({ ok: false, status: 400, error: 'invalid_json' }); }
      });
      req.on('error', () => finish({ ok: false, status: 400, error: 'request_stream_error' }));
    });
  }

  async _handleRequest(req, res) {
    const deny403 = (error, orig = '', head = false, p = '') => { this._logForbidden(error, req, p); return this._sendJson(res, 403, { ok: false, error }, orig, head); };
    if (!this._verifyHostHeader(req)) return deny403('forbidden_host');
    const originCheck = this._verifyOriginHeader(req);
    if (!originCheck.ok) return deny403('forbidden_origin');
    const echoOrigin = originCheck.echoOrigin;
    const method = String(req.method || 'GET').toUpperCase();
    const isGetOrHead = method === 'GET' || method === 'HEAD', headOnly = method === 'HEAD';
    const json = (code, data, h = false) => this._sendJson(res, code, data, echoOrigin, h);
    const err405 = () => json(405, { ok: false, error: 'method_not_allowed' });

    let urlObj;
    try { urlObj = new URL(String(req.url || '/'), `http://${STUDIO_LOOPBACK_HOST}`); } catch { return json(400, { ok: false, error: 'bad_url' }); }
    const pathname = urlObj.pathname;
    if (!this._verifyFetchSiteHeader(req, echoOrigin, { pathname, method })) return deny403('forbidden_fetch_site', '', false, pathname);
    if (method === 'OPTIONS') { res.writeHead(204, this._buildBaseHeaders({ 'Content-Length': '0' }, echoOrigin)); res.end(); return; }

    if (Object.prototype.hasOwnProperty.call(MASTER_ROUTE_TABLE, pathname)) {
      if (!isGetOrHead) return err405();
      const spec = MASTER_ROUTE_TABLE[pathname];
      const buf = this._readDirAssetBuffer('masters', spec.file, spec.maxBytes);
      if (!buf) return json(404, { ok: false, error: 'master_asset_not_found' }, headOnly);
      return this._sendBuffer(res, 200, spec.contentType, buf, echoOrigin, headOnly, {
        'Cross-Origin-Resource-Policy': 'cross-origin', 'Access-Control-Allow-Origin': echoOrigin || '*', Vary: 'Origin', 'Cache-Control': 'public, max-age=3600',
      });
    }

    if (pathname === '/api/wallpaper' || pathname.startsWith('/api/wallpaper/')) {
      if (!this._verifyRequestToken(req, urlObj)) return deny403('forbidden_token', echoOrigin, headOnly, pathname);
      if (pathname === '/api/wallpaper/state') {
        if (!isGetOrHead) return err405();
        if (typeof this._executeWallpaperRpc !== 'function') return json(503, { ok: false, error: 'wallpaper_rpc_unavailable' }, headOnly);
        const stateRes = await this._executeWallpaperRpc('get-state', {}, { broadcastAll: false });
        return json(200, attachStudioMetaToResult(stateRes, this.getPort(), this._readThemeMeta()) || { ok: false, error: 'empty_response' }, headOnly);
      }
      if (pathname === '/api/wallpaper') {
        if (method !== 'POST') return err405();
        const bodyRes = await this._readJsonBody(req);
        if (!bodyRes.ok) return json(bodyRes.status, { ok: false, error: bodyRes.error });
        const body = bodyRes.data, action = typeof body.action === 'string' ? body.action.trim() : '';
        if (!isAllowedStudioAction(action)) return json(400, { ok: false, error: `Unknown wallpaper action: ${action || 'empty'}` });
        const actionPayload = body.payload && typeof body.payload === 'object' && !Array.isArray(body.payload)
          ? body.payload : (body.input && typeof body.input === 'object' && !Array.isArray(body.input) ? body.input : {});
        if (this._checkAndRecordMutationSeq(action, body, actionPayload).stale) {
          const latestCfg = await this._attachLatestConfig();
          return json(200, attachStudioMetaToResult(latestCfg ? { ok: true, stale: true, config: latestCfg } : { ok: true, stale: true }, this.getPort(), this._readThemeMeta()));
        }
        if (typeof this._executeWallpaperRpc !== 'function') return json(503, { ok: false, error: 'wallpaper_rpc_unavailable' });
        const rpcRes = await this._executeWallpaperRpc(action, actionPayload, { broadcastAll: true });
        return json(200, attachStudioMetaToResult(rpcRes, this.getPort(), this._readThemeMeta()) || { ok: false, error: 'empty_response' });
      }

      const mediaMatch = MEDIA_ROUTE_RE.exec(pathname);
      if (mediaMatch) {
        if (!isGetOrHead) return err405();
        const svc = typeof this._ensureWallpaperService === 'function' ? await this._ensureWallpaperService() : null;
        if (!svc) return json(503, { ok: false, error: 'wallpaper_service_unavailable' }, headOnly);
        const hdr = { 'Cross-Origin-Resource-Policy': 'cross-origin', ...(echoOrigin ? { 'Access-Control-Allow-Origin': echoOrigin, Vary: 'Origin' } : {}) };
        const rawKind = mediaMatch[1] || mediaMatch[3];
        const kind = rawKind === 'local-thumb' ? 'recent' : rawKind;
        const mediaId = mediaMatch[2] || mediaMatch[4] || String(urlObj.searchParams.get('id') || '').trim();
        if (!mediaId || !/^[A-Za-z0-9_-]{1,64}$/.test(mediaId)) return json(400, { ok: false, error: 'invalid_media_id' }, headOnly);
        if (kind === 'steam-thumb' && typeof svc.serveSteamThumb === 'function') return svc.serveSteamThumb(req, res, mediaId, hdr);
        if (kind === 'steam-video' && typeof svc.serveSteamVideo === 'function') return svc.serveSteamVideo(req, res, mediaId, hdr);
        if (kind === 'recent' && typeof svc.serveRecentMedia === 'function') return svc.serveRecentMedia(req, res, mediaId, hdr);
        if (kind === 'slot-preview' && typeof svc.serveSlotPreview === 'function') return svc.serveSlotPreview(req, res, mediaId, hdr);
        return json(404, { ok: false, error: 'media_handler_unavailable' }, headOnly);
      }
    }
    return json(404, { ok: false, error: 'not_found' }, headOnly);
  }

  async start() {
    if (this.server?.listening) return { started: true, port: this.port };
    if (this._startingPromise) return this._startingPromise;
    const targetPort = this._resolveTargetPort();
    if (targetPort === null) return { started: false, port: 0, reason: 'no_sidecar_port' };

    this._startingPromise = (async () => {
      const srv = http.createServer((req, res) => {
        void this._handleRequest(req, res).catch(() => {
          if (!res.headersSent) this._sendJson(res, 500, { ok: false, error: 'internal_studio_error' });
          else { try { res.end(); } catch {} }
        });
      });
      srv.on('connection', (sock) => { this._sockets.add(sock); sock.on('close', () => this._sockets.delete(sock)); });
      const boundOk = await new Promise((resolve) => {
        const onError = (err) => { this._log(`[!] WallpaperStudioServer failed to bind ${STUDIO_LOOPBACK_HOST}:${targetPort}: ${err?.message || err}`); resolve(false); };
        srv.once('error', onError);
        srv.listen(targetPort, STUDIO_LOOPBACK_HOST, () => { srv.removeListener('error', onError); resolve(true); });
      });
      if (!boundOk) { try { srv.close(); } catch {} return { started: false, port: 0, reason: 'bind_failed' }; }
      const addr = srv.address();
      const actualPort = addr && typeof addr === 'object' && typeof addr.port === 'number' ? addr.port : targetPort;
      srv.unref?.(); this.server = srv; this.port = actualPort;
      this._log(`[✓] WallpaperStudioServer listening on http://${STUDIO_LOOPBACK_HOST}:${actualPort}`);
      return { started: true, port: actualPort };
    })();

    try { return await this._startingPromise; } finally { this._startingPromise = null; }
  }

  async stop() {
    if (this._startingPromise) await this._startingPromise.catch(() => null);
    const srv = this.server;
    this.server = null; this.port = 0; this._autoToken = ''; this._clientMutationSeqs.clear();
    for (const sock of this._sockets) { try { sock.destroy(); } catch {} }
    this._sockets.clear();
    if (!srv) return;
    await new Promise((resolve) => { try { srv.close(() => resolve()); } catch { resolve(); } });
  }
}
