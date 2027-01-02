// Obsidian Prism — Conversation archiver CLI argument parser & interactive command runner

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import _fa from '../../utils/fs-atomic.cjs';
import _sl from '../../utils/service-locale.cjs';
import _sm from '../../utils/service-messages-storage.cjs';
import {
  getDefaultArchiveDir,
  getDefaultConversationsDir,
} from '../../../sidecars/daemon/archive-lock-guard.mjs';
import {
  evaluateWindowsHostExitGateAsync,
  evaluateWindowsHostExitGateSync,
  isLanguageServerRunning,
} from '../../../sidecars/daemon/archive-process-gate.mjs';
import { archiveConversations } from './archive-ops.mjs';
import { saveCatalogIndex } from './catalog-index.mjs';
import {
  DEFAULT_KEEP_RECENT_MAIN,
  DEFAULT_MAIN_MAX_AGE_DAYS,
  DEFAULT_SUBAGENT_MAX_AGE_HOURS,
} from './constants-and-io.mjs';
import {
  validateBatchSelector,
  writeHelperScripts,
  writeLastArchiveResult,
} from './helper-scripts-and-state.mjs';
import { listArchiveBatches, restoreArchiveBatch } from './restore-ops.mjs';
import { scanConversationStorage } from './storage-scanner.mjs';
import { executeArchiveTaskSequence } from './sequence-orchestrator.mjs';

const { assertPathChainNoSymlinks } = _fa;
const { resolveServiceLocale } = _sl;
const { getStorageMessage: sMsg } = _sm;

const DEFAULT_CLI_SCRIPT_PATH = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  '..',
  'sidecars',
  'daemon',
  'conversation-archive.mjs'
);

async function fetchLiveSummariesViaClient() {
  try {
    const clientUrl = new URL('../../../vendor/pulse-dashboard/sidecars/panel/client.mjs', import.meta.url);
    const { AntigravityClient } = await import(clientUrl.href);
    const cli = new AntigravityClient();
    try {
      const res = await cli.call('GetAllCascadeTrajectories', { excludeSubtrajectories: false });
      return res?.trajectorySummaries || null;
    } finally {
      cli.dispose();
    }
  } catch {
    return null;
  }
}

async function waitForLanguageServerExit(timeoutMs = 120000, lang = 'en') {
  const isStillRunning = async () =>
    process.platform === 'win32' ? (await evaluateWindowsHostExitGateAsync()).running : isLanguageServerRunning();
  if (!(await isStillRunning())) return true;
  console.log(sMsg('cliWaitLs', lang));
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 1500));
    if (!(await isStillRunning())) {
      await new Promise((r) => setTimeout(r, 1500));
      if (!(await isStillRunning())) return true;
    }
  }
  return false;
}

function parseStrictCliNonNegativeNumber(flagName, rawValue, { integer = false } = {}) {
  if (typeof rawValue !== 'string' || rawValue.trim() === '') {
    throw new Error(`Invalid CLI option ${flagName}: expected a non-empty non-negative finite number`);
  }
  const n = Number(rawValue.trim());
  if (!Number.isFinite(n) || n < 0 || (integer && !Number.isInteger(n))) {
    throw new Error(
      `Invalid CLI option ${flagName}=${rawValue}: expected a non-negative finite ${integer ? 'integer' : 'number'}`
    );
  }
  return n;
}

export function parseCliArgs(argv) {
  const opts = {
    action: 'scan',
    mode: 'subagents',
    autoExit: false,
    subagentHours: DEFAULT_SUBAGENT_MAX_AGE_HOURS,
    mainDays: DEFAULT_MAIN_MAX_AGE_DAYS,
    keepRecentMain: DEFAULT_KEEP_RECENT_MAIN,
    dryRun: false,
    waitExit: false,
    json: false,
    restoreBatch: 'latest',
    runTaskFile: '',
    lang: '',
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--scan') opts.action = 'scan';
    else if (a === '--prepare') opts.action = 'prepare';
    else if (a === '--archive') opts.action = 'archive';
    else if (a === '--restore') {
      opts.action = 'restore';
      if (argv[i + 1] && !argv[i + 1].startsWith('--')) opts.restoreBatch = argv[++i];
    } else if (a === '--list-batches') opts.action = 'list';
    else if (a === '--run-task') throw new Error('Invalid CLI option --run-task: missing "=value"');
    else if (a.startsWith('--run-task=')) {
      const f = a.slice('--run-task='.length).trim();
      if (!f) throw new Error('Invalid CLI option --run-task: expected non-empty path');
      opts.action = 'run-task';
      opts.runTaskFile = f;
    } else if (a === '--include-old-main') opts.mode = 'subagents+old-main';
    else if (a === '--auto-exit') opts.autoExit = true;
    else if (a === '--dry-run') opts.dryRun = true;
    else if (a === '--wait-exit') opts.waitExit = true;
    else if (a === '--json') opts.json = true;
    else if (a === '--lang' && argv[i + 1] && !argv[i + 1].startsWith('--')) opts.lang = argv[++i].trim();
    else if (a.startsWith('--lang=')) opts.lang = a.slice('--lang='.length).trim();
    else if (a === '--subagent-hours' || a === '--main-days' || a === '--keep-main') {
      throw new Error(`Invalid CLI option ${a}: missing "=value"`);
    } else if (a.startsWith('--subagent-hours=')) {
      opts.subagentHours = parseStrictCliNonNegativeNumber('--subagent-hours', a.slice('--subagent-hours='.length));
    } else if (a.startsWith('--main-days=')) {
      opts.mainDays = parseStrictCliNonNegativeNumber('--main-days', a.slice('--main-days='.length));
    } else if (a.startsWith('--keep-main=')) {
      opts.keepRecentMain = parseStrictCliNonNegativeNumber('--keep-main', a.slice('--keep-main='.length), {
        integer: true,
      });
    }
  }
  return opts;
}

export async function executeCli(argv = process.argv.slice(2), deps = {}) {
  const opts = parseCliArgs(argv);
  const cliLang = resolveServiceLocale(
    { lang: opts.lang || deps.lang || '', env: deps.env, systemLocale: deps.systemLocale, detectSystem: true },
    'en'
  );
  const msg = (k, p = null) => sMsg(k, cliLang, p);
  const convDir = deps.convDir || getDefaultConversationsDir();
  const archiveDir = deps.archiveDir || getDefaultArchiveDir();
  const defaultWinGateCheck = () => evaluateWindowsHostExitGateSync().running;
  defaultWinGateCheck.__allowLoopThrottle = true;
  const checkRunning =
    typeof deps.isRunning === 'function'
      ? deps.isRunning
      : process.platform === 'win32'
        ? defaultWinGateCheck
        : isLanguageServerRunning;
  const waitExitFn = typeof deps.waitExit === 'function' ? deps.waitExit : (ms) => waitForLanguageServerExit(ms, cliLang);
  const logOut = typeof deps.log === 'function' ? deps.log : console.log;
  const logErr = typeof deps.error === 'function' ? deps.error : console.error;
  const setExitCode =
    typeof deps.setExitCode === 'function'
      ? deps.setExitCode
      : (c) => {
          process.exitCode = c;
        };

  if (opts.action === 'run-task') {
    const resolvedTask = path.resolve(opts.runTaskFile);
    const st = assertPathChainNoSymlinks(resolvedTask, 'archive task file');
    if (!st || !st.isFile() || st.size > 256 * 1024) throw new Error('Archive task file missing or invalid');
    const rawText = fs.readFileSync(resolvedTask, 'utf8');
    try {
      fs.unlinkSync(resolvedTask);
    } catch {}
    const res = await executeArchiveTaskSequence(JSON.parse(rawText));
    if (opts.json) logOut(JSON.stringify(res, null, 2));
    if (!res.ok) setExitCode(1);
    return res;
  }

  if (opts.action === 'list') {
    const batches = listArchiveBatches(archiveDir);
    if (opts.json) logOut(JSON.stringify(batches, null, 2));
    else logOut(batches.length ? batches : msg('cliNoBatches'));
    return batches;
  }

  if (opts.action === 'prepare' || opts.action === 'scan') {
    const liveSums =
      typeof deps.fetchLiveSummaries === 'function' ? await deps.fetchLiveSummaries() : await fetchLiveSummariesViaClient();
    if (liveSums) saveCatalogIndex(archiveDir, liveSums);
    const report = scanConversationStorage({
      convDir,
      archiveDir,
      summaries: liveSums,
      subagentMaxAgeHours: opts.subagentHours,
      mainMaxAgeDays: opts.mainDays,
      keepRecentMain: opts.keepRecentMain,
    });
    let helpers = null;
    if (opts.action === 'prepare') {
      helpers = writeHelperScripts({
        scriptPath: deps.entryScriptPath || DEFAULT_CLI_SCRIPT_PATH,
        archiveDir,
        mode: opts.mode,
        subagentMaxAgeHours: opts.subagentHours,
        mainDays: opts.mainDays,
        keepRecentMain: opts.keepRecentMain,
        lang: cliLang,
      });
    }
    if (opts.json) {
      const { archivableSubagents, archivableOldMain, ...summary } = report;
      logOut(JSON.stringify({ ...summary, helpers }, null, 2));
      return { ...summary, helpers };
    }
    logOut(msg('cliScanPath', { convDir: report.convDir }));
    logOut(
      msg('cliScanTotal', {
        totalMb: report.totalMb,
        count: report.conversationCount,
        mainCount: report.mainCount,
        mainMb: report.mainMb,
        subCount: report.subagentCount,
        subMb: report.subagentMb,
      })
    );
    logOut(
      msg('cliScanHint', {
        hours: opts.subagentHours,
        count: report.archivableSubagentCount,
        mb: report.archivableSubagentMb,
      })
    );
    if (helpers) {
      logOut(msg('cliReadyArchive', { path: helpers.archiveScriptPath }));
      logOut(msg('cliReadyRestore', { path: helpers.restoreScriptPath }));
    }
    return { report, helpers };
  }

  if (opts.action === 'archive') {
    if (!opts.dryRun && opts.waitExit && checkRunning()) {
      if (!(await waitExitFn(120000))) {
        logErr(`${msg('cliTagAbort')} ${msg('cliWaitTimeout')}`);
        setExitCode(1);
        return { ok: false, code: 'WAIT_EXIT_TIMEOUT' };
      }
    }
    const res = archiveConversations({
      convDir,
      archiveDir,
      mode: opts.mode,
      subagentMaxAgeHours: opts.subagentHours,
      mainMaxAgeDays: opts.mainDays,
      keepRecentMain: opts.keepRecentMain,
      dryRun: opts.dryRun,
      checkRunning,
      lang: cliLang,
    });
    if (!opts.dryRun) {
      writeLastArchiveResult(archiveDir, {
        ...res,
        action: opts.autoExit ? 'auto-exit-archive' : 'archive',
        mode: opts.autoExit ? 'auto-exit' : 'manual',
        relaunched: false,
      });
    }
    if (opts.json) logOut(JSON.stringify(res, null, 2));
    else if (!res.ok) {
      logErr(`${msg('cliTagDenied')} ${res.error}`);
      setExitCode(1);
    } else if (res.dryRun) {
      logOut(msg('cliDryRun', { count: res.candidateCount, mb: res.candidateMb, remainMb: res.remainingEstimatedMb }));
    } else {
      logOut(msg('cliArchiveDone', { count: res.movedCount, mb: res.movedMb, batchDir: res.batchDir }));
      logOut(msg('cliArchiveReopen', { remainMb: res.remainingEstimatedMb }));
    }
    return res;
  }

  if (opts.action === 'restore') {
    let safeBatch;
    try {
      safeBatch = validateBatchSelector(opts.restoreBatch);
    } catch (err) {
      const errRes = { ok: false, code: 'INVALID_BATCH', error: err?.message || 'Invalid archive batch name' };
      if (opts.json) logOut(JSON.stringify(errRes, null, 2));
      else logErr(`${msg('cliTagDenied')} ${errRes.error}`);
      setExitCode(1);
      return errRes;
    }
    if (opts.waitExit && checkRunning() && !(await waitExitFn(120000))) {
      const timeoutRes = { ok: false, code: 'WAIT_EXIT_TIMEOUT', error: msg('cliWaitTimeout') };
      if (opts.json) logOut(JSON.stringify(timeoutRes, null, 2));
      else logErr(`${msg('cliTagAbort')} ${timeoutRes.error}`);
      setExitCode(1);
      return timeoutRes;
    }
    const res = restoreArchiveBatch({ convDir, archiveDir, batchName: safeBatch, checkRunning, lang: cliLang });
    writeLastArchiveResult(archiveDir, { ...res, action: 'restore', mode: 'restore', relaunched: false });
    if (opts.json) logOut(JSON.stringify(res, null, 2));
    else if (!res.ok) {
      logErr(`${msg('cliTagFailed')} ${res.error}`);
      setExitCode(1);
    } else {
      logOut(msg('cliRestoreDone', { batchName: res.batchName, restored: res.restoredCount, skipped: res.skippedCount }));
    }
    return res;
  }
  return null;
}
