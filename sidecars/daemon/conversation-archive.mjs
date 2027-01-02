#!/usr/bin/env node
// Obsidian Prism — Safe Antigravity Conversation Storage Health & Archiver (thin facade & CLI entry)

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import _sl from '../../src/utils/service-locale.cjs';
import _sm from '../../src/utils/service-messages-storage.cjs';
import { executeCli as executeCliCore } from '../../src/daemon/archive/cli-runner.mjs';

export {
  ARCHIVE_LOCK_TTL_MS,
  isArchiveOwnerProcessAlive,
  getDefaultAntigravityDir,
  getDefaultConversationsDir,
  getDefaultArchiveDir,
  inspectActiveArchiveTask,
  writeActiveArchiveTask,
  clearActiveArchiveTask,
} from './archive-lock-guard.mjs';
export {
  sanitizeTitleForReport,
  WORKBENCH_SUPPORTED_LANGS,
  normalizeWorkbenchLang,
  getStorageWorkbenchLabels,
  formatStorageDetailReport,
} from './archive-workbench-i18n.mjs';
export {
  readWindowsUserGoMemLimitSync,
  getDefaultWindowsAppStoragePath,
  suspendWindowsRunInBackgroundForQuit,
  readLinuxEnvDGoMemLimit,
  resolveLinuxHostExecutable,
  requestCdpBrowserClose,
  requestGracefulHostQuit,
  launchHostWithCdpFlag,
  resolveArchiveNodeRuntime,
  spawnDetachedArchiveTask,
} from './archive-host-control.mjs';
export {
  isIsolatedExternalAgyCommandLine,
  isPosixPluginSidecarCommandLine,
  parseWindowsTasklistCsvDetailed,
  parseWindowsTasklistCsv,
  parsePosixProcessList,
  inspectLanguageServerProcesses,
  isLanguageServerRunning,
  createLoopRunningChecker,
  evaluateWindowsHostExitGateSync,
  evaluateWindowsHostExitGateAsync,
  evaluateWindowsFastLoopGuardSync,
  parseWindowsTasklistMemoryCsv,
  parseWindowsAgyFamilyMemoryCsv,
  parsePosixPsRss,
  getLanguageServerMemoryStatsAsync,
  getAgyFamilyMemoryStatsAsync,
  getCombinedMemoryStatsAsync,
} from './archive-process-gate.mjs';
export {
  getDefaultBrainDir,
  scanBrainStorageSync,
  scanBrainStorageAsync,
} from './brain-archive.mjs';
export {
  WARN_TOTAL_MB,
  WARN_SUBAGENT_MB,
  WARN_LS_MEMORY_MB,
  AUTO_ARCHIVE_SUBAGENT_MAX_AGE_HOURS,
  appendArchiveTrace,
} from '../../src/daemon/archive/constants-and-io.mjs';
export {
  extractCatalogIndexFromSummaries,
  awaitCatalogIndexQueueAsync,
  saveCatalogIndex,
  saveCatalogIndexAsync,
  loadCatalogIndex,
  loadCatalogIndexAsync,
} from '../../src/daemon/archive/catalog-index.mjs';
export {
  scanConversationStorage,
  scanConversationStorageAsync,
} from '../../src/daemon/archive/storage-scanner.mjs';
export { archiveConversations } from '../../src/daemon/archive/archive-ops.mjs';
export {
  listArchiveBatches,
  listArchiveBatchesAsync,
  restoreArchiveBatch,
} from '../../src/daemon/archive/restore-ops.mjs';
export {
  validateBatchSelector,
  writeHelperScripts,
  readLastArchiveResult,
  writeLastArchiveResult,
  writePendingArchiveTask,
  readPendingArchiveTask,
  clearPendingArchiveTask,
} from '../../src/daemon/archive/helper-scripts-and-state.mjs';
export { executeArchiveTaskSequence } from '../../src/daemon/archive/sequence-orchestrator.mjs';
export { parseCliArgs } from '../../src/daemon/archive/cli-runner.mjs';

const { detectSystemServiceLocale } = _sl;
const { getStorageMessage: sMsg } = _sm;

export async function executeCli(argv = process.argv.slice(2), deps = {}) {
  return executeCliCore(argv, {
    ...deps,
    entryScriptPath: deps.entryScriptPath || fileURLToPath(import.meta.url),
  });
}

async function runCli() {
  await executeCli(process.argv.slice(2));
}

function resolveRealpathForEntry(targetPath) {
  if (typeof fs.realpathSync.native === 'function') {
    try {
      return fs.realpathSync.native(targetPath);
    } catch (err) {
      if (err && (err.code === 'ENOENT' || err.code === 'ENOTDIR' || err.code === 'EACCES' || err.code === 'EPERM')) {
        return path.resolve(targetPath);
      }
    }
  }
  try {
    return fs.realpathSync(targetPath);
  } catch {
    return path.resolve(targetPath);
  }
}

/**
 * 判断当前模块是否作为 CLI 主入口直接启动。
 * 解析符号链接与 Windows Junction（例如 ~/.gemini 迁至其他盘符），并在 Win32 下归一化盘符大小写。
 */
export function isMainEntry(argv1, moduleUrl = import.meta.url) {
  if (!argv1 || !moduleUrl) return false;
  const modulePath = String(moduleUrl).startsWith('file:') ? fileURLToPath(moduleUrl) : String(moduleUrl);
  const resolvedArgv = resolveRealpathForEntry(argv1);
  const resolvedSelf = resolveRealpathForEntry(modulePath);
  if (process.platform === 'win32') {
    return (
      resolvedArgv.replace(/^\\\\\?\\/, '').toLowerCase() ===
      resolvedSelf.replace(/^\\\\\?\\/, '').toLowerCase()
    );
  }
  return resolvedArgv === resolvedSelf;
}

const isEntry = isMainEntry(process.argv[1], import.meta.url);

if (isEntry) {
  runCli().catch((err) => {
    const loc = detectSystemServiceLocale({ fallback: 'en' });
    console.error(sMsg('cliTagError', loc), err?.message || err);
    process.exitCode = 1;
  });
}
