// Obsidian Prism 跨平台退出自动归档脱离派生协调器（零睡眠、纯原生派生）
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { isLocalWatcherAlive, resolveUsableOneShotWatcherExe } from './storage-guard-actions.mjs';

export function dispatchDetachedExitArchive(upd, arch, taskPayload, _testOverrides = null) {
  const archiveDir = taskPayload.archiveDir || arch.getDefaultArchiveDir();
  const pluginDir = _testOverrides?.pluginDir || upd?.rootDir || '';
  const targetPlatform = _testOverrides?.platform || process.platform;
  const fullPayload = {
    ...taskPayload,
    ...(pluginDir ? { pluginDir: path.resolve(pluginDir) } : {}),
    ownDaemonPid: Number.isInteger(Number(taskPayload?.ownDaemonPid)) && Number(taskPayload.ownDaemonPid) > 0
      ? Number(taskPayload.ownDaemonPid)
      : process.pid,
  };

  if (targetPlatform === 'win32') {
    if (isLocalWatcherAlive(_testOverrides) && typeof arch.writePendingArchiveTask === 'function') {
      try {
        const handed = arch.writePendingArchiveTask(archiveDir, fullPayload);
        arch.writeActiveArchiveTask?.(archiveDir, {
          action: fullPayload.action,
          pid: 0,
          handoff: true,
          id: handed.payload.id,
        });
        return {
          spawned: true,
          method: 'watcher-handoff',
          taskId: handed.payload.id,
          pendingFile: handed.filePath,
        };
      } catch {}
    }

    const hasExplicitWatcherExe = Boolean(_testOverrides?.watcherExePath || _testOverrides?.watcherExeExists === true);
    if (
      typeof arch.writePendingArchiveTask === 'function' &&
      (hasExplicitWatcherExe || typeof _testOverrides?.spawnHook !== 'function')
    ) {
      const watcherExe = resolveUsableOneShotWatcherExe(_testOverrides);
      if (watcherExe) {
        let handed = null;
        try {
          handed = arch.writePendingArchiveTask(archiveDir, fullPayload);
          arch.writeActiveArchiveTask?.(archiveDir, {
            action: fullPayload.action,
            pid: 0,
            handoff: true,
            id: handed.payload.id,
          });
          const args = ['--once-archive', '--archive-dir', path.resolve(archiveDir)];
          if (fullPayload.pluginDir) args.push('--plugin-dir', path.resolve(fullPayload.pluginDir));
          const spawnFn = typeof _testOverrides?.spawnFn === 'function' ? _testOverrides.spawnFn : spawn;
          const child = spawnFn(watcherExe, args, {
            cwd: path.dirname(watcherExe),
            detached: true,
            stdio: 'ignore',
            windowsHide: true,
          });
          if (!child) throw new Error('spawn returned null');
          if (typeof child.on === 'function') child.on('error', () => {});
          if (typeof child.unref === 'function') child.unref();
          return {
            spawned: true,
            method: 'watcher-oneshot-handoff',
            taskId: handed.payload.id,
            pendingFile: handed.filePath,
            watcherExe,
            pid: child.pid || null,
          };
        } catch {
          try {
            if (handed?.filePath && fs.existsSync(handed.filePath)) fs.unlinkSync(handed.filePath);
          } catch {}
          if (handed) {
            try { arch.clearActiveArchiveTask?.(archiveDir); } catch {}
          }
        }
      }
    }
  }

  const scriptPath = path.join(upd.rootDir, 'sidecars', 'daemon', 'conversation-archive.mjs');
  const res = arch.spawnDetachedArchiveTask(fullPayload, {
    scriptPath,
    platform: targetPlatform,
    spawnHook: _testOverrides?.spawnHook,
    spawnFn: _testOverrides?.spawnFn,
    nodeExecPath: _testOverrides?.nodeExecPath,
    whichSync: _testOverrides?.whichSync,
    existsSync: _testOverrides?.existsSync,
    env: _testOverrides?.env,
    disableWmiBreakaway: Boolean(_testOverrides?.disableWmiBreakaway),
  });
  return res && typeof res === 'object' ? res : { spawned: false, code: 'SPAWN_FAILED', error: 'spawn returned invalid result' };
}
