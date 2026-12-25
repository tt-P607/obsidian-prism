import fs from 'node:fs';
import { redactProxySecrets } from './proxy-fetch.mjs';

export const DEFAULT_INSTALLER_QUICK_FAIL_MS = 1500;

export function getPendingInstallerResult(svc) {
  const p = svc?._pendingInstaller;
  return p ? { ok: true, applied: false, alreadyPending: true, scheduled: true, targetVersion: p.targetVersion || null, latestTag: p.latestTag || null } : null;
}

export async function watchWindowsInstallerChild({
  child,
  tmpDir,
  svc,
  auto,
  latestTag,
  targetVersion,
  quickFailMs = svc?.installerQuickFailMs ?? DEFAULT_INSTALLER_QUICK_FAIL_MS,
}) {
  let failRecorded = false;
  const pendingEntry = { latestTag, targetVersion, child, startedAt: svc?.nowFn?.() ?? Date.now() };
  const clearPending = () => {
    if (svc && svc._pendingInstaller === pendingEntry) {
      svc._pendingInstaller = null;
    }
  };
  const recordFailure = (reason) => {
    if (failRecorded) return;
    failRecorded = true;
    clearPending();
    const msg = redactProxySecrets(String(reason || 'installer_failed'));
    svc._lastError = msg;
    if (auto && latestTag) {
      svc._failedAutoTags.set(latestTag, svc.nowFn());
    }
    if (tmpDir) {
      try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
    }
  };

  let quickResult = null;
  if (typeof child?.once === 'function' && quickFailMs > 0) {
    quickResult = await new Promise((resolve) => {
      let settled = false;
      const finish = (val) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(val);
      };
      const timer = setTimeout(() => {
        if (svc) svc._pendingInstaller = pendingEntry;
        finish({ ok: true, pending: true });
      }, quickFailMs);
      // Keep timer ref'd until finish() clears it so Node 22 cannot exit mid-await when child.once never fires.
      child.once('error', (err) => {
        const msg = redactProxySecrets(String(err?.message || 'installer_spawn_failed'));
        recordFailure(msg);
        finish({ ok: false, error: msg });
      });
      child.once('exit', (code, signal) => {
        clearPending();
        if (code === 0) {
          finish({ ok: true, pending: false });
          return;
        }
        const msg = `installer_exit_${code ?? signal ?? 'unknown'}`;
        recordFailure(msg);
        finish({ ok: false, error: msg });
      });
    });
  } else {
    child?.on?.('error', (err) => recordFailure(err?.message || 'installer_spawn_failed'));
    child?.on?.('exit', (code, signal) => {
      clearPending();
      if (code !== 0) recordFailure(`installer_exit_${code ?? signal ?? 'unknown'}`);
    });
  }

  child?.unref?.();
  if (quickResult && quickResult.ok === false) {
    return {
      ok: false,
      applied: false,
      error: quickResult.error,
      targetVersion,
      latestTag,
    };
  }
  return null;
}
