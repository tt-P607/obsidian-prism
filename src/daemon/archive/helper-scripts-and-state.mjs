// Obsidian Prism — Archive helper scripts (0o700 POSIX / 0o600 Win), task state files & settle drift helpers

import fs from 'node:fs';
import path from 'node:path';
import _fa from '../../utils/fs-atomic.cjs';
import _sl from '../../utils/service-locale.cjs';
import _sm from '../../utils/service-messages-storage.cjs';
import { buildSafeArchiveTaskPayload } from '../../../sidecars/daemon/archive-host-control.mjs';
import {
  clearTaskFileIfMatches,
  getDefaultArchiveDir,
  readSafeJsonObjectSync,
} from '../../../sidecars/daemon/archive-lock-guard.mjs';
import { SECRET_TOKEN_RE } from '../../../sidecars/daemon/redact.mjs';
import {
  AUTO_ARCHIVE_SUBAGENT_MAX_AGE_HOURS,
  BATCH_NAME_RE,
  DEFAULT_KEEP_RECENT_MAIN,
  DEFAULT_MAIN_MAX_AGE_DAYS,
  LAST_ARCHIVE_RESULT_FILENAME,
  PENDING_ARCHIVE_TASK_FILENAME,
  normalizeNonNegativeThreshold,
} from './constants-and-io.mjs';

const {
  assertPathChainNoSymlinks,
  ensureSafeDir,
  atomicWriteTextExclusiveSync,
  atomicWriteJsonSync,
  assertSafeHelperPath,
} = _fa;
const { resolveServiceLocale } = _sl;
const { getStorageMessage: sMsg, sanitizeBatchEchoText } = _sm;

function escapeBatchArg(p) {
  return `"${p.replace(/%/g, '%%')}"`;
}

function escapePosixSingleQuoted(p) {
  return `'${p.replace(/'/g, "'\\''")}'`;
}

export function validateBatchSelector(batchName = 'latest') {
  const raw = String(batchName ?? 'latest').trim() || 'latest';
  if (raw === 'latest') return 'latest';
  if (BATCH_NAME_RE.test(raw)) return raw;
  throw new Error(`Invalid archive batch name: ${raw.slice(0, 64)}`);
}

export function writeHelperScripts({
  scriptPath,
  archiveDir = getDefaultArchiveDir(),
  nodeExecPath = process.execPath,
  mode = 'subagents',
  subagentMaxAgeHours = AUTO_ARCHIVE_SUBAGENT_MAX_AGE_HOURS,
  mainDays = DEFAULT_MAIN_MAX_AGE_DAYS,
  keepRecentMain = DEFAULT_KEEP_RECENT_MAIN,
  restoreBatch = 'latest',
  writeArchiveScript = true,
  writeRestoreScript = true,
  lang = '',
} = {}) {
  const safeArchive = ensureSafeDir(archiveDir);
  const absScript = assertSafeHelperPath(path.resolve(scriptPath), 'scriptPath');
  const isElectronHost = /^(?:antigravity|antigravity-app|agy)(?:\.exe)?$/i.test(path.basename(nodeExecPath || ''));
  const safeNodeExec = isElectronHost ? 'node' : assertSafeHelperPath(path.resolve(nodeExecPath), 'nodeExecPath');
  const safeMode = mode === 'subagents+old-main' ? 'subagents+old-main' : 'subagents';
  const safeSubHours = normalizeNonNegativeThreshold(subagentMaxAgeHours, AUTO_ARCHIVE_SUBAGENT_MAX_AGE_HOURS);
  const safeMainDays = normalizeNonNegativeThreshold(mainDays, DEFAULT_MAIN_MAX_AGE_DAYS, { integer: true });
  const safeKeepMain = normalizeNonNegativeThreshold(keepRecentMain, DEFAULT_KEEP_RECENT_MAIN, { integer: true });
  const safeRestoreBatch = validateBatchSelector(restoreBatch);
  const hasExplicitLang = typeof lang === 'string' && Boolean(lang.trim());
  const msgLang = resolveServiceLocale(hasExplicitLang ? lang : 'en', 'en');
  const langFlag = hasExplicitLang ? ` --lang=${msgLang}` : '';
  const archiveFlags =
    safeMode === 'subagents+old-main'
      ? `--archive --wait-exit --include-old-main --subagent-hours=${safeSubHours} --main-days=${safeMainDays} --keep-main=${safeKeepMain}${langFlag}`
      : `--archive --wait-exit --subagent-hours=${safeSubHours}${langFlag}`;
  const restoreFlags = `--restore ${safeRestoreBatch} --wait-exit${langFlag}`;

  if (process.platform === 'win32') {
    const nodeCmd = safeNodeExec === 'node' ? 'node' : escapeBatchArg(safeNodeExec);
    const scriptArg = escapeBatchArg(absScript);
    const archiveFilename = safeMode === 'subagents+old-main' ? 'archive-old-main.cmd' : 'archive-subagents.cmd';
    const restoreFilename =
      safeRestoreBatch === 'latest' ? 'restore-latest-archive.cmd' : `restore-${safeRestoreBatch}.cmd`;
    const archiveCmdPath = path.join(safeArchive, archiveFilename);
    const restoreCmdPath = path.join(safeArchive, restoreFilename);
    const quitReminder = sanitizeBatchEchoText(sMsg('cmdQuitReminder', msgLang));
    const buildWinCmd = (bannerText, flags) =>
      [
        '@echo off',
        'setlocal DisableDelayedExpansion',
        'chcp 65001 >nul',
        'echo ============================================================',
        `echo  ${sanitizeBatchEchoText(bannerText)}`,
        'echo ============================================================',
        `echo  ${quitReminder}`,
        'echo.',
        `${nodeCmd} ${scriptArg} ${flags}`,
        'echo.',
        'pause',
        '',
      ].join('\r\n');
    if (writeArchiveScript) {
      const archiveBanner =
        safeMode === 'subagents+old-main'
          ? sMsg('cmdArchiveOldMainTitle', msgLang, { days: safeMainDays, keep: safeKeepMain })
          : sMsg('cmdArchiveTitle', msgLang);
      atomicWriteTextExclusiveSync(archiveCmdPath, buildWinCmd(archiveBanner, archiveFlags), 0o600);
    }
    if (writeRestoreScript) {
      atomicWriteTextExclusiveSync(
        restoreCmdPath,
        buildWinCmd(sMsg('cmdRestoreTitle', msgLang, { batch: safeRestoreBatch }), restoreFlags),
        0o600
      );
    }
    return {
      archiveScriptPath: writeArchiveScript ? archiveCmdPath : '',
      restoreScriptPath: writeRestoreScript ? restoreCmdPath : '',
      archiveDir: safeArchive,
      mode: safeMode,
      restoreBatch: safeRestoreBatch,
    };
  }

  const ext = process.platform === 'darwin' ? '.command' : '.sh';
  const nodeCmd = safeNodeExec === 'node' ? 'node' : escapePosixSingleQuoted(safeNodeExec);
  const scriptArg = escapePosixSingleQuoted(absScript);
  const archiveShPath = path.join(
    safeArchive,
    safeMode === 'subagents+old-main' ? `archive-old-main${ext}` : `archive-subagents${ext}`
  );
  const restoreShPath = path.join(
    safeArchive,
    safeRestoreBatch === 'latest' ? `restore-latest-archive${ext}` : `restore-${safeRestoreBatch}${ext}`
  );
  const shHead = '#!/usr/bin/env bash\nset -euo pipefail\n';
  if (writeArchiveScript) {
    const archiveSh = `${shHead}${nodeCmd} ${scriptArg} ${archiveFlags}\n`;
    atomicWriteTextExclusiveSync(archiveShPath, archiveSh, 0o700);
  }
  if (writeRestoreScript) {
    const restoreSh = `${shHead}${nodeCmd} ${scriptArg} ${restoreFlags}\n`;
    atomicWriteTextExclusiveSync(restoreShPath, restoreSh, 0o700);
  }
  return {
    archiveScriptPath: writeArchiveScript ? archiveShPath : '',
    restoreScriptPath: writeRestoreScript ? restoreShPath : '',
    archiveDir: safeArchive,
    mode: safeMode,
    restoreBatch: safeRestoreBatch,
  };
}

export function readLastArchiveResult(archiveDir = getDefaultArchiveDir()) {
  try {
    const filePath = path.join(path.resolve(archiveDir), LAST_ARCHIVE_RESULT_FILENAME);
    const st = assertPathChainNoSymlinks(filePath, 'last archive result');
    if (!st || !st.isFile() || st.size > 256 * 1024) return null;
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function redactArchiveResultError(raw) {
  return String(raw || '')
    .replace(SECRET_TOKEN_RE, '[redacted]')
    .replace(/\b(?:Bearer\s+|ya29\.)[^\s,;'"<>]+/gi, '[redacted]')
    .slice(0, 400);
}

function normalizeArchiveResultMode(result = {}) {
  const m = String(result.mode || '').trim().toLowerCase();
  if (m === 'auto-exit' || m === 'manual' || m === 'restore') return m;
  const act = String(result.action || '').trim().toLowerCase();
  if (act === 'auto-exit-archive') return 'auto-exit';
  if (act === 'restore' || act === 'restore-and-restart') return 'restore';
  return 'manual';
}

export function summarizeBlockersForResult(blockers) {
  if (!Array.isArray(blockers)) return [];
  return blockers.slice(0, 16).map((b) => {
    const item = {
      imageName: String(b?.imageName || 'unknown'),
      pid: Number.isFinite(Number(b?.pid)) ? Number(b.pid) : 0,
    };
    if (b?.reason) item.reason = String(b.reason);
    if (Number.isFinite(Number(b?.cdpPort)) && Number(b.cdpPort) > 0) item.cdpPort = Number(b.cdpPort);
    if (b?.windowTitle || b?.hasWindowTitle === true) item.hasWindowTitle = true;
    return item;
  });
}

export function writeLastArchiveResult(archiveDir = getDefaultArchiveDir(), result = {}) {
  try {
    const safeArchive = ensureSafeDir(archiveDir);
    const filePath = path.join(safeArchive, LAST_ARCHIVE_RESULT_FILENAME);
    const recordedAt = new Date().toISOString();
    const payload = {
      schema: 1,
      recordedAt,
      timestamp: recordedAt,
      action: String(result.action || 'archive'),
      mode: normalizeArchiveResultMode(result),
      ok: Boolean(result.ok),
      code: result.code ? String(result.code) : '',
      error: result.error ? redactArchiveResultError(result.error) : '',
      movedCount: Number(result.movedCount || 0) || 0,
      movedBytes: Number(result.movedBytes || 0) || 0,
      movedMb: Number(result.movedMb || 0) || 0,
      restoredCount: Number(result.restoredCount || 0) || 0,
      batchName: result.batchName ? String(result.batchName) : '',
      relaunched: Boolean(result.relaunched),
      ...(result.catalogFallbackUsed ? { catalogFallbackUsed: true } : {}),
      ...(result.manualQuitRequired ? { manualQuitRequired: true } : {}),
      ...(result.onlineArchive ? { onlineArchive: true } : {}),
      ...(result.onlineRestore ? { onlineRestore: true } : {}),
      ...(Number(result.brainMovedCount) > 0 ? { brainMovedCount: Number(result.brainMovedCount) } : {}),
      ...(Number(result.brainMovedMb) > 0 ? { brainMovedMb: Number(result.brainMovedMb) } : {}),
      ...(Number(result.restoredBrainCount) > 0 ? { restoredBrainCount: Number(result.restoredBrainCount) } : {}),
      ...(Number(result.skippedCount) > 0 ? { skippedCount: Number(result.skippedCount) } : {}),
      ...(Number(result.skippedLockedCount) > 0 ? { skippedLockedCount: Number(result.skippedLockedCount) } : {}),
      ...(Array.isArray(result.blockers) ? { blockers: summarizeBlockersForResult(result.blockers) } : {}),
    };
    atomicWriteJsonSync(filePath, payload);
    return payload;
  } catch {
    return null;
  }
}

export function writePendingArchiveTask(archiveDir = getDefaultArchiveDir(), task = {}) {
  const safeArchive = ensureSafeDir(archiveDir);
  const filePath = path.join(safeArchive, PENDING_ARCHIVE_TASK_FILENAME);
  assertPathChainNoSymlinks(filePath, 'pending archive task');
  const payload = buildSafeArchiveTaskPayload(task, safeArchive);
  atomicWriteJsonSync(filePath, payload);
  return { filePath, payload };
}

export function readPendingArchiveTask(archiveDir = getDefaultArchiveDir()) {
  return readSafeJsonObjectSync(archiveDir, PENDING_ARCHIVE_TASK_FILENAME, 'pending archive task', 262144);
}

export function clearPendingArchiveTask(archiveDir = getDefaultArchiveDir(), expectedId = '') {
  return clearTaskFileIfMatches(
    archiveDir,
    PENDING_ARCHIVE_TASK_FILENAME,
    'pending archive task',
    expectedId ? (cur) => cur && cur.id && String(cur.id) !== String(expectedId) : null
  );
}

export function readDaemonPidFromPluginDir(pluginDir) {
  if (!pluginDir) return 0;
  try {
    const pidFile = path.join(path.resolve(pluginDir), '.daemon.pid');
    const st = assertPathChainNoSymlinks(pidFile, 'daemon pid');
    if (!st || !st.isFile() || st.size > 4096) return 0;
    const raw = fs.readFileSync(pidFile, 'utf8').trim();
    if (!raw) return 0;
    if (/^\d+$/.test(raw)) return parseInt(raw, 10) || 0;
    const n = Number(JSON.parse(raw)?.pid);
    return Number.isInteger(n) && n > 0 ? n : 0;
  } catch {
    return 0;
  }
}

export function hasStorageSettleSnapshotDrift(baseline, current) {
  if (!baseline || !current) return true;
  if (baseline.convDirMtimeMs !== current.convDirMtimeMs) return true;
  const checkBucket = (aMap = {}, bMap = {}) => {
    for (const k in aMap) {
      if (!Object.prototype.hasOwnProperty.call(aMap, k)) continue;
      if (!Object.prototype.hasOwnProperty.call(bMap, k)) return true;
      const a = aMap[k];
      const b = bMap[k];
      if (!a || !b || a.exists !== b.exists || a.size !== b.size || a.mtimeMs !== b.mtimeMs) return true;
      if (
        Object.prototype.hasOwnProperty.call(a, 'ino') &&
        Object.prototype.hasOwnProperty.call(b, 'ino') &&
        Number.isFinite(Number(a.ino)) &&
        Number.isFinite(Number(b.ino)) &&
        Number(a.ino) !== Number(b.ino)
      ) {
        return true;
      }
    }
    for (const k in bMap) {
      if (!Object.prototype.hasOwnProperty.call(bMap, k)) continue;
      if (!Object.prototype.hasOwnProperty.call(aMap, k)) return true;
    }
    return false;
  };
  return checkBucket(baseline.baseFiles, current.baseFiles) || checkBucket(baseline.convFiles, current.convFiles);
}
