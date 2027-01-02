// Obsidian Prism — Offline archive/restore task sequence orchestrator (graceful quit -> exit gate -> settle -> move -> relaunch)

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import _sl from '../../utils/service-locale.cjs';
import _sm from '../../utils/service-messages-storage.cjs';
import {
  getDefaultWindowsAppStoragePath,
  launchHostWithCdpFlag,
  normalizeExpectedBrowserWsPath,
  normalizeLoopbackCdpPort,
  requestGracefulHostQuit,
  suspendWindowsRunInBackgroundForQuit,
} from '../../../sidecars/daemon/archive-host-control.mjs';
import {
  clearActiveArchiveTask,
  getDefaultArchiveDir,
  getDefaultConversationsDir,
  writeActiveArchiveTask,
} from '../../../sidecars/daemon/archive-lock-guard.mjs';
import {
  POSIX_DESKTOP_MAIN_APP_RE,
  POSIX_ELECTRON_APP_RE,
  WIN_ANTIGRAVITY_EXE_RE,
  decodeWindowsConsoleOutput,
  evaluateWindowsFastLoopGuardSync,
  evaluateWindowsHostExitGateAsync,
  evaluateWindowsHostExitGateSync,
  inspectLanguageServerProcesses,
  isPidAliveSync,
  isWindowlessTasklistTitle,
  parseCsvFields,
  probeWindowsLockfileReleasedSync,
  resolveWindowsAntigravityLockfilePath,
} from '../../../sidecars/daemon/archive-process-gate.mjs';
import {
  checkDesktopHostAbsentAfterFailure,
  sampleStorageSettleSnapshot,
} from '../../../sidecars/daemon/archive-storage-probe.mjs';
import { archiveConversations } from './archive-ops.mjs';
import {
  AUTO_ARCHIVE_SUBAGENT_MAX_AGE_HOURS,
  DEFAULT_KEEP_RECENT_MAIN,
  DEFAULT_MAIN_MAX_AGE_DAYS,
  appendArchiveTrace,
} from './constants-and-io.mjs';
import {
  hasStorageSettleSnapshotDrift,
  readDaemonPidFromPluginDir,
  summarizeBlockersForResult,
  writeLastArchiveResult,
} from './helper-scripts-and-state.mjs';
import { restoreArchiveBatch } from './restore-ops.mjs';

const { resolveServiceLocale } = _sl;
const { getStorageMessage: sMsg } = _sm;

const DEFAULT_PLUGIN_ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

function isDesktopHostAbsentAfterTimeout(args) {
  return checkDesktopHostAbsentAfterFailure({
    ...args,
    deps: {
      isPidAliveSync,
      desktopMainAppRe: POSIX_DESKTOP_MAIN_APP_RE,
      electronAppRe: POSIX_ELECTRON_APP_RE,
      winAntigravityExeRe: WIN_ANTIGRAVITY_EXE_RE,
      isWindowlessTasklistTitle,
      probeWindowsLockfileReleasedSync,
      resolveWindowsAntigravityLockfilePath,
      decodeWindowsConsoleOutput,
      parseCsvFields,
    },
  });
}

// 离线归档/还原与可选重启编排器：温和退出 -> 等退出(含自有 Daemon 让位) -> 静置双检 -> 移动 -> 重启
export async function executeArchiveTaskSequence(task = {}, hooks = {}) {
  const action = String(task.action || 'archive-and-restart');
  const msgLang = resolveServiceLocale(task?.lang || hooks?.lang || task?.locale || hooks?.locale, 'en');
  const targetPlatform = hooks.platform || process.platform;
  const convDir = task.convDir ? path.resolve(String(task.convDir)) : getDefaultConversationsDir();
  const archiveDir = task.archiveDir ? path.resolve(String(task.archiveDir)) : getDefaultArchiveDir();
  const hostPid = Number(task.hostPid) || 0;
  const ownDaemonPid =
    Number.isInteger(Number(task.ownDaemonPid)) && Number(task.ownDaemonPid) > 0 ? Number(task.ownDaemonPid) : 0;
  const cdpPort = normalizeLoopbackCdpPort(task.cdpPort);
  const expectedBrowserWsPath = normalizeExpectedBrowserWsPath(task.cdpBrowserWsPath);
  const exePath = String(task.exePath || '').trim();
  const gracefulQuit = Boolean(task.gracefulQuit);
  const relaunch = Boolean(task.relaunch);
  const waitExitTimeoutMs = Math.max(500, Math.min(180000, Number(task.waitExitTimeoutMs) || 45000));
  const pollMs = Math.max(50, Math.min(3000, Number(task.pollMs) || 500));
  const settleMs = Math.max(0, Math.min(15000, Number(task.settleMs ?? 4000)));
  const recheckGapMs = Math.max(0, Math.min(5000, Number(task.recheckGapMs ?? 1500)));
  const relaunchDelayMs = Math.max(0, Math.min(5000, Number(task.relaunchDelayMs ?? 500)));

  const sleepFn = typeof hooks.sleep === 'function' ? hooks.sleep : (ms) => new Promise((r) => setTimeout(r, ms));
  const hasCustomInspect = typeof hooks.inspectProcesses === 'function';
  const hasCustomCheck = typeof hooks.checkRunning === 'function';
  const hasCustomGate = typeof hooks.evaluateExitGate === 'function';
  const killDaemonFn = typeof hooks.killFn === 'function' ? hooks.killFn : process.kill;
  const gateLockfilePath = hooks.lockfilePath !== undefined ? hooks.lockfilePath : task.lockfilePath;
  let lastInspect = { running: false, blockers: [], ignoredAcp: [], ignoredSidecars: [] };
  const recordInspect = (res) => {
    lastInspect = {
      running: Boolean(res?.running),
      blockers: Array.isArray(res?.blockers) ? res.blockers : [],
      ignoredAcp: Array.isArray(res?.ignoredAcp) ? res.ignoredAcp : [],
      ignoredSidecars: Array.isArray(res?.ignoredSidecars) ? res.ignoredSidecars : [],
      ...(res?.signals ? { signals: res.signals } : {}),
    };
    return lastInspect.running;
  };
  const buildWinGateBase = (gateOpts = {}) => ({
    hostPid,
    ownDaemonPid,
    convDir,
    ...(gateOpts?.ignoreConvDirSelfMtime ? { ignoreConvDirSelfMtime: true } : {}),
    ...(gateOpts?.ignoreFileNames ? { ignoreFileNames: gateOpts.ignoreFileNames } : {}),
    ...(gateOpts?.verifiedIsolatedAgyPids != null ? { verifiedIsolatedAgyPids: gateOpts.verifiedIsolatedAgyPids } : {}),
    ...(gateLockfilePath !== undefined ? { lockfilePath: gateLockfilePath } : {}),
    ...(typeof hooks.killFn === 'function' ? { killFn: hooks.killFn } : {}),
    ...(typeof hooks.tasklistCsv === 'string' || Buffer.isBuffer(hooks.tasklistCsv) ? { tasklistCsv: hooks.tasklistCsv } : {}),
    ...(typeof hooks.probeLockfileFn === 'function' ? { probeLockfileFn: hooks.probeLockfileFn } : {}),
    ...(typeof hooks.queryCommandLines === 'function' ? { queryCommandLines: hooks.queryCommandLines } : {}),
    ...(typeof hooks.probeStorageBusyFn === 'function' ? { probeStorageBusyFn: hooks.probeStorageBusyFn } : {}),
  });
  const safeIsRunningAsync = async (gateOpts = {}) => {
    try {
      if (hasCustomGate) return recordInspect(await hooks.evaluateExitGate());
      if (hasCustomInspect) return recordInspect(hooks.inspectProcesses());
      if (hasCustomCheck) {
        const r = Boolean(hooks.checkRunning());
        return recordInspect({ running: r, blockers: r ? [{ imageName: 'custom-hook', pid: 0 }] : [] });
      }
      if (targetPlatform === 'win32') {
        return recordInspect(
          await evaluateWindowsHostExitGateAsync({
            ...buildWinGateBase(gateOpts),
            cdpPort,
            ...(typeof hooks.execAsync === 'function' ? { execAsync: hooks.execAsync } : {}),
            ...(typeof hooks.probeCdpPortFn === 'function' ? { probeCdpPortFn: hooks.probeCdpPortFn } : {}),
          })
        );
      }
      return recordInspect(inspectLanguageServerProcesses({ platform: targetPlatform }));
    } catch {
      return recordInspect({ running: true, blockers: [{ imageName: 'exception', pid: 0 }] });
    }
  };
  const safeIsRunningSync = (gateOpts = {}) => {
    try {
      if (hasCustomInspect) return recordInspect(hooks.inspectProcesses());
      if (hasCustomCheck) {
        const r = Boolean(hooks.checkRunning());
        return recordInspect({ running: r, blockers: r ? [{ imageName: 'custom-hook', pid: 0 }] : [] });
      }
      if (targetPlatform === 'win32') {
        return recordInspect(evaluateWindowsHostExitGateSync({ ...buildWinGateBase(gateOpts), cdpAlreadyRefused: true }));
      }
      return recordInspect(inspectLanguageServerProcesses({ platform: targetPlatform }));
    } catch {
      return recordInspect({ running: true, blockers: [{ imageName: 'exception', pid: 0 }] });
    }
  };
  safeIsRunningSync.__allowLoopThrottle = !hasCustomCheck && !hasCustomInspect && !hasCustomGate;
  const quitHost =
    typeof hooks.requestGracefulQuit === 'function'
      ? hooks.requestGracefulQuit
      : (pid, exe, quitOpts) => requestGracefulHostQuit(pid, exe, targetPlatform, quitOpts);
  const launchHost =
    typeof hooks.launchHost === 'function' ? hooks.launchHost : () => launchHostWithCdpFlag(exePath, targetPlatform);
  const runArchive = typeof hooks.archiveFn === 'function' ? hooks.archiveFn : archiveConversations;
  const runRestore = typeof hooks.restoreFn === 'function' ? hooks.restoreFn : restoreArchiveBatch;

  const explicitAppStoragePath =
    typeof hooks.appStoragePath === 'string' && hooks.appStoragePath.trim()
      ? hooks.appStoragePath.trim()
      : typeof task.appStoragePath === 'string' && task.appStoragePath.trim()
        ? task.appStoragePath.trim()
        : '';
  const hasAnyTestHook = Boolean(
    typeof hooks.requestGracefulQuit === 'function' ||
      hasCustomCheck ||
      hasCustomInspect ||
      typeof hooks.launchHost === 'function' ||
      typeof hooks.archiveFn === 'function' ||
      typeof hooks.restoreFn === 'function' ||
      typeof hooks.sleep === 'function'
  );
  const explicitPluginDir =
    typeof hooks.pluginDir === 'string' && hooks.pluginDir.trim()
      ? path.resolve(hooks.pluginDir.trim())
      : typeof task.pluginDir === 'string' && task.pluginDir.trim()
        ? path.resolve(task.pluginDir.trim())
        : '';
  const effectivePluginDir = explicitPluginDir || (!hasAnyTestHook ? DEFAULT_PLUGIN_ROOT_DIR : '');
  const effectiveAppStoragePath =
    explicitAppStoragePath || (!hasAnyTestHook && targetPlatform === 'win32' ? getDefaultWindowsAppStoragePath() : '');

  const seqStartedAt = Date.now();
  let quitRequested = false;
  const trace = (event, detail = {}) => appendArchiveTrace(archiveDir, event, detail);
  const tryRescueHostRelaunch = async (traceEvent, blockers, extraTrace = null) => {
    if (!gracefulQuit || !relaunch || !quitRequested) return false;
    const hostAbsent = await isDesktopHostAbsentAfterTimeout({
      targetPlatform,
      hostPid,
      lastInspect,
      hooks,
      killFn: killDaemonFn,
      lockfilePath: gateLockfilePath,
      probeLockfileFn: hooks.probeLockfileFn,
    });
    if (!hostAbsent) return false;
    let rescued = false;
    try {
      rescued = Boolean(await launchHost(exePath, ['--remote-debugging-port=0']));
    } catch {
      rescued = false;
    }
    trace(traceEvent, { ...(extraTrace || {}), relaunched: rescued, blockers });
    return rescued;
  };
  const signaledDaemonPids = new Set();
  const tryYieldOwnDaemonBlockers = () => {
    const blockers = Array.isArray(lastInspect?.blockers) ? lastInspect.blockers : [];
    if (!lastInspect?.running || blockers.length === 0) return false;
    if (blockers.some((b) => /language_server/i.test(String(b?.imageName || '')))) return false;
    const ownPids = new Set();
    if (ownDaemonPid > 0 && ownDaemonPid !== process.pid && ownDaemonPid !== hostPid) ownPids.add(ownDaemonPid);
    const filePid = readDaemonPidFromPluginDir(effectivePluginDir);
    if (filePid > 0 && filePid !== process.pid && filePid !== hostPid) ownPids.add(filePid);
    if (ownPids.size === 0) return false;
    if (
      !blockers.every((b) => {
        const pid = Number(b?.pid);
        return Number.isInteger(pid) && pid > 0 && pid !== hostPid && pid !== process.pid && ownPids.has(pid);
      })
    ) {
      return false;
    }
    const toSignal = [];
    for (const b of blockers) {
      const pid = Number(b.pid);
      if (!signaledDaemonPids.has(pid)) {
        signaledDaemonPids.add(pid);
        toSignal.push(pid);
      }
    }
    if (toSignal.length === 0) return false;
    for (const pid of toSignal) {
      try {
        killDaemonFn(pid, 'SIGTERM');
      } catch {}
    }
    trace('OWN_DAEMON_YIELD_SIGTERM', { pids: toSignal });
    return true;
  };

  writeActiveArchiveTask(archiveDir, { action, pid: process.pid, ...(task.id ? { id: task.id } : {}), claimed: true });
  trace('TASK_START', { action, hostPid, exePath, gracefulQuit, relaunch, waitExitTimeoutMs, settleMs });
  try {
    let exited = !(await safeIsRunningAsync());
    let runInBgGuard = null;
    try {
      if (gracefulQuit && !exited) {
        if (targetPlatform === 'win32' && effectiveAppStoragePath) {
          runInBgGuard = suspendWindowsRunInBackgroundForQuit(effectiveAppStoragePath, {
            platform: targetPlatform,
            sleepFn,
            writeAtomicFn: hooks.writeAppStorageAtomicFn,
            readFileSyncFn: hooks.readAppStorageSyncFn,
          });
          trace('RUN_IN_BG_GUARD', { suspended: Boolean(runInBgGuard?.suspended), initialBlockers: lastInspect.blockers });
        }
        const firstQuit = await quitHost(hostPid, exePath, { cdpPort, expectedBrowserWsPath, attempt: 1, lang: msgLang });
        quitRequested = Boolean(firstQuit && (firstQuit === true || firstQuit.ok === true));
        trace('QUIT_REQUESTED', { ok: quitRequested });
      }

      // 等待 Antigravity 与 language_server 完全退出
      const deadline = Date.now() + waitExitTimeoutMs;
      exited = !(await safeIsRunningAsync());
      if (!exited) tryYieldOwnDaemonBlockers();
      let nudged = false;
      let pollIter = 0;
      let lastPollTraceAt = 0;
      const nudgeAt = Date.now() + Math.min(5000, Math.floor(waitExitTimeoutMs / 3));
      while (!exited && Date.now() <= deadline) {
        await sleepFn(pollMs);
        pollIter += 1;
        if (!(await safeIsRunningAsync())) {
          exited = true;
          break;
        }
        tryYieldOwnDaemonBlockers();
        const nowPoll = Date.now();
        if (pollIter === 1 || nowPoll - lastPollTraceAt >= 2500) {
          lastPollTraceAt = nowPoll;
          trace('WAIT_POLL', {
            elapsedMs: nowPoll - seqStartedAt,
            blockers: lastInspect.blockers,
            ignoredAcp: lastInspect.ignoredAcp,
            ignoredSidecars: lastInspect.ignoredSidecars,
          });
        }
        if (gracefulQuit && !nudged && nowPoll >= nudgeAt) {
          nudged = true;
          const retryOpts =
            targetPlatform === 'win32'
              ? cdpPort > 0
                ? { cdpPort, expectedBrowserWsPath, attempt: 2, lang: msgLang }
                : null
              : { cdpPort: 0, attempt: 2, lang: msgLang };
          if (retryOpts) {
            const retryQuit = await quitHost(hostPid, exePath, retryOpts);
            if (retryQuit && (retryQuit === true || retryQuit.ok === true)) quitRequested = true;
            trace('WAIT_NUDGE', { elapsedMs: Date.now() - seqStartedAt, ok: quitRequested, blockers: lastInspect.blockers });
          }
        }
      }
    } finally {
      if (runInBgGuard && runInBgGuard.suspended) {
        let restoredBg = false;
        try {
          restoredBg = Boolean(
            await runInBgGuard.restore({
              retries: 3,
              retryDelayMs: Number.isFinite(Number(hooks.appStorageRestoreDelayMs))
                ? Number(hooks.appStorageRestoreDelayMs)
                : 50,
              sleepFn,
            })
          );
        } catch {}
        trace('RUN_IN_BG_RESTORED', { restored: restoredBg });
      }
    }
    if (!exited) {
      const manualQuitRequired = Boolean(gracefulQuit && !quitRequested);
      const blockerSummary = summarizeBlockersForResult(lastInspect.blockers);
      const out = manualQuitRequired
        ? {
            ok: false,
            action,
            code: 'MANUAL_QUIT_REQUIRED',
            manualQuitRequired: true,
            error: sMsg('manualQuitNoMove', msgLang),
            relaunched: false,
            blockers: blockerSummary,
          }
        : {
            ok: false,
            action,
            code: 'HOST_EXIT_TIMEOUT',
            error: sMsg('hostExitTimeout', msgLang),
            relaunched: false,
            blockers: blockerSummary,
          };
      if (out.code === 'HOST_EXIT_TIMEOUT') {
        out.relaunched = await tryRescueHostRelaunch('HOST_EXIT_TIMEOUT_RELAUNCH', out.blockers);
      }
      trace(out.code, {
        elapsedMs: Date.now() - seqStartedAt,
        blockers: lastInspect.blockers,
        ignoredAcp: lastInspect.ignoredAcp,
        relaunched: out.relaunched,
      });
      writeLastArchiveResult(archiveDir, out);
      return out;
    }

    trace('HOST_EXITED', {
      elapsedMs: Date.now() - seqStartedAt,
      ignoredAcp: lastInspect.ignoredAcp,
      ignoredSidecars: lastInspect.ignoredSidecars,
      ...(lastInspect.signals ? { signals: lastInspect.signals } : {}),
    });

    const hadIsolatedNoStorageLockAgy =
      Array.isArray(lastInspect.ignoredAcp) && lastInspect.ignoredAcp.some((x) => Boolean(x?.isolatedNoStorageLock));
    const settleBaseline = hadIsolatedNoStorageLockAgy ? sampleStorageSettleSnapshot(convDir, hooks.fsImpl) : null;
    const abortSettle = async (phase, msgKey) => {
      const blockerSummary = summarizeBlockersForResult(lastInspect.blockers);
      const out = {
        ok: false,
        action,
        code: 'HOST_RESTARTED_DURING_SETTLE',
        error: sMsg(msgKey, msgLang),
        relaunched: false,
        blockers: blockerSummary,
      };
      out.relaunched = await tryRescueHostRelaunch('HOST_SETTLE_ABORT_RELAUNCH', blockerSummary, { phase });
      trace('HOST_RESTARTED_DURING_SETTLE', { phase, blockers: lastInspect.blockers, relaunched: out.relaunched });
      writeLastArchiveResult(archiveDir, out);
      return out;
    };

    // 静置 3~5 秒 + 双重 fail-closed 复检
    if (settleMs > 0) await sleepFn(settleMs);
    if (await safeIsRunningAsync()) return await abortSettle('settle-1', 'restartedDuringSettle');
    if (
      hadIsolatedNoStorageLockAgy &&
      hasStorageSettleSnapshotDrift(settleBaseline, sampleStorageSettleSnapshot(convDir, hooks.fsImpl))
    ) {
      return await abortSettle('settle-1-storage-drift', 'restartedDuringSettle');
    }
    if (recheckGapMs > 0) await sleepFn(recheckGapMs);
    if (await safeIsRunningAsync()) return await abortSettle('settle-2', 'restartedDuringRecheck');
    if (
      hadIsolatedNoStorageLockAgy &&
      hasStorageSettleSnapshotDrift(settleBaseline, sampleStorageSettleSnapshot(convDir, hooks.fsImpl))
    ) {
      return await abortSettle('settle-2-storage-drift', 'restartedDuringRecheck');
    }

    trace('SETTLE_PASSED', { settleMs, recheckGapMs, ignoredSidecars: lastInspect.ignoredSidecars });
    const loopSettleBaseline = sampleStorageSettleSnapshot(convDir, hooks.fsImpl);

    const shouldEnforceVerifiedAgyPids =
      targetPlatform === 'win32' &&
      !hasCustomGate &&
      !hasCustomInspect &&
      !hasCustomCheck &&
      typeof hooks.queryCommandLines !== 'function';
    const verifiedIsolatedAgyPids = shouldEnforceVerifiedAgyPids
      ? new Set(
          (lastInspect.ignoredAcp || [])
            .filter(
              (x) =>
                x &&
                (x.isolatedNoStorageLock || x.isolatedAcp) &&
                Number.isInteger(Number(x.pid)) &&
                Number(x.pid) > 0
            )
            .map((x) => Number(x.pid))
        )
      : null;

    let opRes;
    const restoredFileNames = new Set();
    restoredFileNames.__isLowerCaseSet = true;
    const useWinFastLoop = shouldEnforceVerifiedAgyPids && !Object.prototype.hasOwnProperty.call(hooks, 'tasklistCsv');
    const fastLoopLsState = { lastCheckedAt: 0, lastDriftCheckedAt: 0 };
    const syncOpCheck = hasCustomGate
      ? () => false
      : useWinFastLoop
        ? (checkOpts) =>
            recordInspect(
              evaluateWindowsFastLoopGuardSync({
                convDir,
                ...(gateLockfilePath !== undefined ? { lockfilePath: gateLockfilePath } : {}),
                ignoreConvDirSelfMtime: true,
                ...(restoredFileNames.size > 0 ? { ignoreFileNames: restoredFileNames } : {}),
                skipHubScan: false,
                settleBaseline: loopSettleBaseline,
                lsCheckState: fastLoopLsState,
                lsCheckIntervalMs: 500,
                driftCheckIntervalMs: 500,
                ...(checkOpts?.forceFullCheck ? { forceFullCheck: true } : {}),
                ...(typeof hooks.execSync === 'function' ? { exec: hooks.execSync } : {}),
                ...(typeof hooks.probeLockfileFn === 'function' ? { probeLockfileFn: hooks.probeLockfileFn } : {}),
                ...(typeof hooks.probeStorageBusySync === 'function'
                  ? { probeStorageBusyFn: hooks.probeStorageBusySync }
                  : {}),
                ...(typeof hooks.killFn === 'function' ? { killFn: hooks.killFn } : {}),
              })
            )
        : () =>
            safeIsRunningSync({
              ignoreConvDirSelfMtime: true,
              ...(restoredFileNames.size > 0 ? { ignoreFileNames: restoredFileNames } : {}),
              verifiedIsolatedAgyPids,
            });
    syncOpCheck.__allowLoopThrottle = useWinFastLoop ? false : safeIsRunningSync.__allowLoopThrottle;
    if (useWinFastLoop) syncOpCheck.__supportsForceFull = true;
    const brainOpt = hooks.brainDir || task.brainDir ? { brainDir: hooks.brainDir || task.brainDir } : {};
    const commonOp = {
      convDir,
      archiveDir,
      ...brainOpt,
      includeBrain: task.includeBrain !== false,
      checkRunning: syncOpCheck,
      lang: msgLang,
    };
    if (action === 'restore-and-restart' || action === 'restore') {
      opRes = runRestore({
        ...commonOp,
        batchName: task.batchName || 'latest',
        ...(runRestore === restoreArchiveBatch
          ? {
              onFileRestored: (fn, op) => {
                const key = String(fn || '').toLowerCase();
                if (key) {
                  if (op === 'remove') restoredFileNames.delete(key);
                  else restoredFileNames.add(key);
                }
              },
            }
          : {}),
      });
    } else {
      opRes = runArchive({
        ...commonOp,
        mode: task.mode === 'subagents+old-main' ? 'subagents+old-main' : 'subagents',
        subagentMaxAgeHours: Number.isFinite(Number(task.subagentMaxAgeHours))
          ? Number(task.subagentMaxAgeHours)
          : AUTO_ARCHIVE_SUBAGENT_MAX_AGE_HOURS,
        mainMaxAgeDays: Number.isFinite(Number(task.mainMaxAgeDays))
          ? Number(task.mainMaxAgeDays)
          : DEFAULT_MAIN_MAX_AGE_DAYS,
        keepRecentMain: Number.isInteger(Number(task.keepRecentMain))
          ? Number(task.keepRecentMain)
          : DEFAULT_KEEP_RECENT_MAIN,
      });
    }

    trace('ARCHIVE_OP_FINISHED', {
      ok: Boolean(opRes?.ok),
      code: opRes?.code || null,
      movedCount: opRes?.movedCount || 0,
      movedMb: opRes?.movedMb || 0,
      movedBrainCount: opRes?.movedBrainCount || 0,
      restoredCount: opRes?.restoredCount || 0,
      restoredBrainCount: opRes?.restoredBrainCount || 0,
      batchName: opRes?.batchName || '',
      error: opRes?.error || null,
    });

    let relaunched = false;
    const postOpGateOpts = {
      ignoreConvDirSelfMtime: true,
      ...(restoredFileNames.size > 0 ? { ignoreFileNames: restoredFileNames } : {}),
      verifiedIsolatedAgyPids,
    };
    if (relaunch && opRes?.code !== 'LANGUAGE_SERVER_RUNNING' && !(await safeIsRunningAsync(postOpGateOpts))) {
      if (relaunchDelayMs > 0) await sleepFn(relaunchDelayMs);
      if (!(await safeIsRunningAsync(postOpGateOpts))) {
        relaunched = Boolean(await launchHost(exePath, ['--remote-debugging-port=0']));
      }
    } else if (opRes?.code === 'LANGUAGE_SERVER_RUNNING') {
      relaunched = await tryRescueHostRelaunch(
        'MID_ARCHIVE_ABSENT_RELAUNCH',
        summarizeBlockersForResult(lastInspect.blockers)
      );
    }

    trace('TASK_DONE', { ok: Boolean(opRes?.ok), relaunched, totalElapsedMs: Date.now() - seqStartedAt });
    const finalOut = { ...opRes, action, relaunched };
    writeLastArchiveResult(archiveDir, finalOut);
    return finalOut;
  } finally {
    clearActiveArchiveTask(archiveDir, process.pid);
  }
}
