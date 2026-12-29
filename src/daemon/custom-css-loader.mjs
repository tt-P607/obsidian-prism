// Obsidian Prism custom.css daemon helper, RPC handlers & zero-AV OS file opener (L3 ESM)
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { isAutomatedTestRuntime } from './pid-lock.mjs';

const require = createRequire(import.meta.url);
const {
  CUSTOM_CSS_FILENAME,
  MAX_CUSTOM_CSS_BYTES,
  DEFAULT_CUSTOM_CSS_TEMPLATE,
  resolveCustomCssPath,
  sanitizeCustomCssContent,
  readCustomCssSafe,
  createDefaultCustomCssTemplate,
  readCustomCssMetadata,
} = require('../channels/builders-ch18-ch19.cjs');
const {
  isPathStrictlyInside,
  isRemoteUncOrDevicePath,
  isSafeAbsoluteLocalPath,
} = require('../utils/custom-css-io.cjs');

export {
  CUSTOM_CSS_FILENAME,
  MAX_CUSTOM_CSS_BYTES,
  DEFAULT_CUSTOM_CSS_TEMPLATE,
  resolveCustomCssPath,
  sanitizeCustomCssContent,
  readCustomCssSafe,
  createDefaultCustomCssTemplate,
  readCustomCssMetadata,
};

const ALLOWED_OPEN_STATUSES = new Set(['active', 'empty']);

/**
 * Zero-AV OS file opener (Windows explorer.exe, macOS open, Linux xdg-open).
 * Uses child_process.spawn with detached:true, stdio:'ignore', windowsHide:true, .unref(), 0 shell:true.
 * Only opens verified regular .css files on local paths; suppresses real GUI spawn during automated tests.
 */
export function openExternalFileSafe(
  verifiedFilePath,
  { platform = process.platform, spawnFn = spawn, allowInTest = false } = {}
) {
  if (typeof verifiedFilePath !== 'string') return false;
  const targetPath = verifiedFilePath.trim();
  if (!isSafeAbsoluteLocalPath(targetPath, platform)) return false;
  if (path.extname(targetPath).toLowerCase() !== '.css') return false;
  if (platform === 'win32' && targetPath.includes(',')) return false;

  let realPath = '';
  try {
    const st = fs.lstatSync(targetPath);
    if (st.isSymbolicLink() || !st.isFile() || st.size > MAX_CUSTOM_CSS_BYTES) return false;
    realPath = fs.realpathSync(targetPath);
    if (!isSafeAbsoluteLocalPath(realPath, platform)) return false;
    if (path.extname(realPath).toLowerCase() !== '.css') return false;
    const realSt = fs.statSync(realPath);
    if (!realSt.isFile() || realSt.size > MAX_CUSTOM_CSS_BYTES) return false;
    if (platform === 'win32' && realPath.includes(',')) return false;
  } catch {
    return false;
  }

  if (spawnFn === spawn && !allowInTest && isAutomatedTestRuntime()) {
    return false;
  }

  try {
    const spawnOpts = { detached: true, stdio: 'ignore', windowsHide: true };
    let child;
    if (platform === 'win32') {
      const winPath = realPath.replace(/\//g, '\\');
      child = spawnFn('explorer.exe', [winPath], spawnOpts);
    } else if (platform === 'darwin') {
      child = spawnFn('open', ['--', realPath], spawnOpts);
    } else {
      child = spawnFn('xdg-open', [realPath], spawnOpts);
    }
    child?.on?.('error', () => {});
    child?.unref?.();
    return true;
  } catch {
    return false;
  }
}

export function resolvePluginRootFromRpc(rpc, deps = null) {
  if (typeof deps?.pluginRoot === 'string' && deps.pluginRoot.trim()) return deps.pluginRoot.trim();
  if (typeof deps?.rootDir === 'string' && deps.rootDir.trim()) return deps.rootDir.trim();
  const fromGetter = typeof rpc?.getRootDir === 'function' ? rpc.getRootDir() : '';
  if (typeof fromGetter === 'string' && fromGetter.trim()) return fromGetter.trim();
  if (typeof rpc?.rootDir === 'string' && rpc.rootDir.trim()) return rpc.rootDir.trim();
  const fromCh = rpc?.channelOrchestrator?._rootDir || rpc?.channelOrchestrator?.rootDir || '';
  if (typeof fromCh === 'string' && fromCh.trim()) return fromCh.trim();
  const cfgPath = rpc?.getCdp?.()?.CONFIG_PATH;
  if (typeof cfgPath === 'string' && cfgPath.trim()) return path.dirname(cfgPath);
  return '';
}

function verifyCustomCssForOpen(pluginRoot) {
  const info = readCustomCssSafe(pluginRoot);
  const status = info?.status || 'missing';
  const filePath = info?.filePath || '';
  const sizeBytes = Number(info?.rawBytes ?? info?.bytes ?? 0) || 0;
  const blockedImports = Number(info?.blockedImports) || 0;
  const blockedRemoteUrls = Number(info?.blockedRemoteUrls) || 0;
  const blockedDangerousExprs = Number(info?.blockedDangerousExprs) || 0;

  if (!ALLOWED_OPEN_STATUSES.has(status)) {
    return {
      allowed: false,
      status,
      blocked: status.startsWith('rejected-'),
      filePath,
      realPath: '',
      sizeBytes,
      blockedImports,
      blockedRemoteUrls,
      blockedDangerousExprs,
    };
  }

  try {
    const absRoot = path.resolve(pluginRoot);
    const rootStat = fs.lstatSync(absRoot);
    if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) {
      return {
        allowed: false,
        status: 'rejected-symlink',
        blocked: true,
        filePath,
        realPath: '',
        sizeBytes,
        blockedImports,
        blockedRemoteUrls,
        blockedDangerousExprs,
      };
    }
    const st = fs.lstatSync(filePath);
    if (st.isSymbolicLink()) {
      return {
        allowed: false,
        status: 'rejected-symlink',
        blocked: true,
        filePath,
        realPath: '',
        sizeBytes: Number(st.size) || sizeBytes,
        blockedImports,
        blockedRemoteUrls,
        blockedDangerousExprs,
      };
    }
    if (!st.isFile()) {
      return {
        allowed: false,
        status: 'rejected-non-file',
        blocked: true,
        filePath,
        realPath: '',
        sizeBytes: Number(st.size) || sizeBytes,
        blockedImports,
        blockedRemoteUrls,
        blockedDangerousExprs,
      };
    }
    if (st.size > MAX_CUSTOM_CSS_BYTES) {
      return {
        allowed: false,
        status: 'rejected-too-large',
        blocked: true,
        filePath,
        realPath: '',
        sizeBytes: st.size,
        blockedImports,
        blockedRemoteUrls,
        blockedDangerousExprs,
      };
    }
    const realRoot = fs.realpathSync(absRoot);
    const realPath = fs.realpathSync(filePath);
    if (
      isRemoteUncOrDevicePath(realRoot) ||
      isRemoteUncOrDevicePath(realPath) ||
      !isPathStrictlyInside(realRoot, realPath) ||
      path.basename(realPath).toLowerCase() !== CUSTOM_CSS_FILENAME
    ) {
      return {
        allowed: false,
        status: 'rejected-symlink',
        blocked: true,
        filePath,
        realPath: '',
        sizeBytes,
        blockedImports,
        blockedRemoteUrls,
        blockedDangerousExprs,
      };
    }
    return {
      allowed: true,
      status,
      blocked: false,
      filePath,
      realPath,
      sizeBytes,
      blockedImports,
      blockedRemoteUrls,
      blockedDangerousExprs,
    };
  } catch {
    return {
      allowed: false,
      status: 'error',
      blocked: false,
      filePath,
      realPath: '',
      sizeBytes,
      blockedImports,
      blockedRemoteUrls,
      blockedDangerousExprs,
    };
  }
}

async function invokeExternalOpener(verifiedRealPath, rpc, deps = null) {
  const customOpener =
    typeof deps?.openExternalFile === 'function'
      ? deps.openExternalFile
      : typeof rpc?.openExternalFile === 'function'
      ? rpc.openExternalFile
      : null;
  if (customOpener) {
    try {
      const res = await customOpener(verifiedRealPath);
      if (res === false) return false;
      if (res && typeof res === 'object' && (res.ok === false || res.opened === false)) return false;
      return true;
    } catch {
      return false;
    }
  }
  return openExternalFileSafe(verifiedRealPath);
}

function resolveChannelRefreshFn(rpc) {
  const ch = rpc?.channelOrchestrator || null;
  if (!ch) return null;
  if (typeof ch.refreshCustomAssetsChannel === 'function') {
    return (opts) => ch.refreshCustomAssetsChannel(opts);
  }
  if (typeof ch.refreshCustomStyleChannel === 'function') {
    return (opts) => ch.refreshCustomStyleChannel(opts);
  }
  return null;
}

export async function handleCustomCssOpen(rpc, deps = null) {
  const pluginRoot = resolvePluginRootFromRpc(rpc, deps);
  const check = verifyCustomCssForOpen(pluginRoot);
  if (!check.allowed) {
    return {
      ok: false,
      status: check.status,
      opened: false,
      blocked: check.blocked,
      filePath: check.filePath,
      sizeBytes: check.sizeBytes,
      blockedImports: check.blockedImports,
      blockedRemoteUrls: check.blockedRemoteUrls,
      blockedDangerousExprs: check.blockedDangerousExprs,
    };
  }
  const opened = await invokeExternalOpener(check.realPath, rpc, deps);
  return {
    ok: opened,
    status: check.status,
    opened,
    blocked: false,
    filePath: check.filePath,
    sizeBytes: check.sizeBytes,
    blockedImports: check.blockedImports,
    blockedRemoteUrls: check.blockedRemoteUrls,
    blockedDangerousExprs: check.blockedDangerousExprs,
  };
}

export async function handleCustomCssCreateTemplate(rpc, deps = null) {
  const pluginRoot = resolvePluginRootFromRpc(rpc, deps);
  const refreshFn = resolveChannelRefreshFn(rpc);
  const res = createDefaultCustomCssTemplate(pluginRoot);
  const status = res?.status || 'error';

  if (!res || !res.ok) {
    if (refreshFn) {
      await refreshFn({ forceEval: true }).catch(() => null);
    }
    return {
      ok: false,
      created: false,
      opened: false,
      blocked: status.startsWith('rejected-'),
      status,
    };
  }

  if (refreshFn) {
    await refreshFn({ forceEval: true });
  }

  const check = verifyCustomCssForOpen(pluginRoot);
  if (!check.allowed) {
    return {
      ok: false,
      created: false,
      opened: false,
      blocked: check.blocked,
      status: check.status,
    };
  }

  const opened = await invokeExternalOpener(check.realPath, rpc, deps);
  return {
    ok: true,
    created: Boolean(res.created),
    exists: Boolean(res.exists),
    status: check.status,
    opened,
    blocked: false,
    filePath: check.filePath,
    sizeBytes: check.sizeBytes,
    blockedImports: check.blockedImports,
    blockedRemoteUrls: check.blockedRemoteUrls,
    blockedDangerousExprs: check.blockedDangerousExprs,
  };
}

export async function handleCustomCssStatus(rpc, deps = null) {
  const pluginRoot = resolvePluginRootFromRpc(rpc, deps);
  const meta = readCustomCssMetadata(pluginRoot);
  const status = meta.status || 'missing';
  return {
    ok: true,
    status,
    exists: status !== 'missing',
    blocked: status.startsWith('rejected-'),
    fileName: meta.fileName || CUSTOM_CSS_FILENAME,
    filePath: meta.filePath || '',
    bytes: meta.bytes || 0,
    sizeBytes: meta.rawBytes || meta.bytes || 0,
    rawBytes: meta.rawBytes || 0,
    maxBytes: meta.maxBytes || MAX_CUSTOM_CSS_BYTES,
    sha256: meta.sha256 || '',
    blockedImports: meta.blockedImports || 0,
    blockedRemoteUrls: meta.blockedRemoteUrls || 0,
    blockedDangerousExprs: meta.blockedDangerousExprs || 0,
  };
}

export async function handleCustomCssSettingAction(rpc, action, deps = null) {
  if (action === 'custom-css-open') {
    return handleCustomCssOpen(rpc, deps);
  }
  if (action === 'custom-css-create-template') {
    return handleCustomCssCreateTemplate(rpc, deps);
  }
  if (action === 'custom-css-status') {
    return handleCustomCssStatus(rpc, deps);
  }
  if (action === 'custom-css-reload') {
    const refreshFn = resolveChannelRefreshFn(rpc);
    if (refreshFn) {
      return refreshFn({ forceEval: true });
    }
    return { ok: false, reason: 'channel-orchestrator-unavailable' };
  }
  return null;
}

const readFileMtimeSafe = (filePath) => {
  try { return fs.statSync(filePath).mtimeMs || 0; } catch { return 0; }
};

function readCustomCssWatchSig(dirPath) {
  try {
    const meta = readCustomCssMetadata(dirPath);
    const mt = meta.filePath ? readFileMtimeSafe(meta.filePath) : 0;
    return `${meta.status || 'missing'}|${meta.rawBytes || 0}|${mt}|${meta.sha256 || ''}`;
  } catch {
    return 'missing|0|0|';
  }
}

export function createConfigDirWatchHandler({
  watchTargetDir,
  configPath,
  aiWatchFiles,
  ch,
  getCdp,
  isRunning,
  scheduleAiReload,
  debounceMs = 120,
}) {
  const configBaseLower = path.basename(configPath).toLowerCase();
  let lastConfigMtimeMs = readFileMtimeSafe(configPath);
  let lastCustomCssSig = readCustomCssWatchSig(watchTargetDir);
  const lastAiMtimes = new Map();
  for (const name of aiWatchFiles) {
    lastAiMtimes.set(name, readFileMtimeSafe(path.join(watchTargetDir, name)));
  }
  let cssTimer = null;
  const clearCssTimer = () => {
    if (cssTimer) { clearTimeout(cssTimer); cssTimer = null; }
  };
  const scheduleCustomCssReload = () => {
    if (!isRunning()) return;
    clearCssTimer();
    cssTimer = setTimeout(() => {
      cssTimer = null;
      if (!isRunning()) return;
      const cfg = getCdp?.()?.readConfig?.() || {};
      if (cfg.customCss !== 'on' && cfg.customCss !== true) return;
      void ch?.refreshCustomAssetsChannel?.({ forceEval: true })?.catch?.(() => {});
    }, debounceMs);
    cssTimer?.unref?.();
  };
  const checkCustomCssChanged = () => {
    const nextSig = readCustomCssWatchSig(watchTargetDir);
    if (nextSig === lastCustomCssSig) return false;
    lastCustomCssSig = nextSig;
    scheduleCustomCssReload();
    return true;
  };
  const checkAiFilesChanged = () => {
    let changed = false;
    for (const name of aiWatchFiles) {
      const mt = readFileMtimeSafe(path.join(watchTargetDir, name));
      if (mt !== lastAiMtimes.get(name)) {
        lastAiMtimes.set(name, mt);
        changed = true;
      }
    }
    return changed;
  };
  return {
    handleNonDev(baseLower) {
      if (baseLower && aiWatchFiles.has(baseLower)) {
        lastAiMtimes.set(baseLower, readFileMtimeSafe(path.join(watchTargetDir, baseLower)));
        scheduleAiReload();
        return false;
      }
      if (baseLower === CUSTOM_CSS_FILENAME) {
        checkCustomCssChanged();
        return false;
      }
      if (!baseLower) {
        if (checkAiFilesChanged()) scheduleAiReload();
        checkCustomCssChanged();
        const nextMtime = readFileMtimeSafe(configPath);
        if (nextMtime === lastConfigMtimeMs && ch.isWatchedConfigUnchangedPeek(configPath)) return false;
        lastConfigMtimeMs = nextMtime;
        return !ch.isWatchedConfigUnchangedPeek(configPath);
      }
      if (baseLower !== configBaseLower) return false;
      lastConfigMtimeMs = readFileMtimeSafe(configPath);
      return !ch.isWatchedConfigUnchangedPeek(configPath);
    },
    dispose: clearCssTimer,
  };
}
