// Obsidian Prism 扩展底座本地磁盘检索、原子暂存提交与安全卸载模块

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ADDON_ID_RE, ADDONS_DIR_ENV_VAR } from './constants.mjs';
import {
  getDefaultAddonsDir,
  hasSymlinkInChain,
  isWithinDir,
  validateAddonsDir,
  validateSafeRelativePath,
} from './path-security.mjs';
import { validateAddonManifest } from './manifest-and-fetch.mjs';

export function resolveInitialAddonsDir(reg, addonsDir) {
  if (addonsDir !== null && addonsDir !== undefined) {
    const check = validateAddonsDir(addonsDir, {
      homeDir: reg.homeDir,
      tmpDir: reg.tmpDir,
      extraAllowedRoots: reg.extraAllowedRoots,
      requireOwnedSegment: false,
      lstatSyncFn: reg.lstatSyncFn,
    });
    if (!check.ok) {
      throw new Error(check.error);
    }
    return { addonsDir: check.dir, stopRoot: check.stopRoot, rejectedEnv: false };
  }

  const rawEnv = typeof reg.env?.[ADDONS_DIR_ENV_VAR] === 'string' ? reg.env[ADDONS_DIR_ENV_VAR].trim() : '';
  let rejectedEnv = false;
  if (rawEnv) {
    const envCheck = validateAddonsDir(rawEnv, {
      homeDir: reg.homeDir,
      tmpDir: reg.tmpDir,
      extraAllowedRoots: reg.extraAllowedRoots,
      requireOwnedSegment: true,
      lstatSyncFn: reg.lstatSyncFn,
    });
    if (envCheck.ok) {
      return { addonsDir: envCheck.dir, stopRoot: envCheck.stopRoot, rejectedEnv: false };
    }
    rejectedEnv = true;
  }

  const defDir = getDefaultAddonsDir(reg.homeDir);
  const defCheck = validateAddonsDir(defDir, {
    homeDir: reg.homeDir,
    tmpDir: reg.tmpDir,
    extraAllowedRoots: reg.extraAllowedRoots,
    requireOwnedSegment: false,
    lstatSyncFn: reg.lstatSyncFn,
  });
  return {
    addonsDir: defCheck.ok ? defCheck.dir : defDir,
    stopRoot: defCheck.ok ? defCheck.stopRoot : path.join(reg.homeDir, '.gemini'),
    rejectedEnv,
  };
}

export function checkBundledAddonLocal(reg, bundled) {
  const relCheck = validateSafeRelativePath(bundled.entry);
  if (!relCheck.ok) {
    return {
      id: bundled.id,
      kind: 'bundled',
      name: bundled.name || bundled.id,
      entry: bundled.entry,
      installed: false,
      available: false,
      removable: false,
      source: 'bundled',
    };
  }
  const entryAbs = path.resolve(reg.rootDir, ...relCheck.segments);
  let existsRegular = false;
  try {
    if (isWithinDir(entryAbs, reg.rootDir, false) && !hasSymlinkInChain(entryAbs, reg.rootDir, reg.lstatSyncFn)) {
      const st = reg.lstatSyncFn(entryAbs);
      if (st && !st.isSymbolicLink() && st.isFile()) {
        const realRoot = reg.realpathSyncFn(reg.rootDir);
        const realEntry = reg.realpathSyncFn(entryAbs);
        existsRegular = isWithinDir(realEntry, realRoot, false);
      }
    }
  } catch {
    existsRegular = false;
  }
  return {
    id: bundled.id,
    kind: 'bundled',
    name: bundled.name || bundled.id,
    entry: relCheck.normalized,
    installed: existsRegular,
    available: existsRegular,
    removable: false,
    source: 'bundled',
  };
}

export function assertAddonsDirChainSafe(reg, { createIfMissing = false } = {}) {
  const recheck = validateAddonsDir(reg.addonsDir, {
    homeDir: reg.homeDir,
    tmpDir: reg.tmpDir,
    extraAllowedRoots: reg.extraAllowedRoots,
    requireOwnedSegment: false,
    lstatSyncFn: reg.lstatSyncFn,
  });
  if (!recheck.ok) {
    throw new Error(recheck.error);
  }
  const stopRoot = recheck.stopRoot;

  if (createIfMissing && !fs.existsSync(reg.addonsDir)) {
    fs.mkdirSync(reg.addonsDir, { recursive: true, mode: 0o700 });
  }
  if (hasSymlinkInChain(reg.addonsDir, stopRoot, reg.lstatSyncFn)) {
    throw new Error('refused_symlink_addons_dir');
  }
  if (fs.existsSync(reg.addonsDir)) {
    const st = reg.lstatSyncFn(reg.addonsDir);
    if (!st || st.isSymbolicLink() || !st.isDirectory()) {
      throw new Error('refused_symlink_addons_dir');
    }
    const realStop = reg.realpathSyncFn(stopRoot);
    const realAddons = reg.realpathSyncFn(reg.addonsDir);
    if (!isWithinDir(realAddons, realStop, false)) {
      throw new Error('addons_dir_escaped_root');
    }
    return { realAddonsDir: realAddons, stopRoot };
  }
  return { realAddonsDir: null, stopRoot };
}

export function readInstalledAddonRecord(reg, addonId, realAddonsDir) {
  if (!ADDON_ID_RE.test(addonId) || reg._bundledMap.has(addonId)) return null;
  const addonDir = path.join(reg.addonsDir, addonId);
  if (!isWithinDir(addonDir, reg.addonsDir, false)) return null;
  let dirStat;
  try {
    dirStat = reg.lstatSyncFn(addonDir);
  } catch {
    return null;
  }
  if (!dirStat || dirStat.isSymbolicLink() || !dirStat.isDirectory()) return null;

  let realAddonDir;
  try {
    realAddonDir = reg.realpathSyncFn(addonDir);
  } catch {
    return null;
  }
  if (!isWithinDir(realAddonDir, realAddonsDir, false)) return null;

  const manifestPath = path.join(addonDir, 'manifest.json');
  let mStat;
  try {
    mStat = reg.lstatSyncFn(manifestPath);
  } catch {
    return null;
  }
  if (!mStat || mStat.isSymbolicLink() || !mStat.isFile() || mStat.size > reg.maxManifestBytes) {
    return null;
  }
  try {
    const realManifest = reg.realpathSyncFn(manifestPath);
    if (!isWithinDir(realManifest, realAddonDir, false)) return null;
    const raw = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    const check = validateAddonManifest(raw, { requireFileUrls: false });
    if (!check.ok || check.manifest.id !== addonId) return null;
    return {
      id: check.manifest.id,
      kind: 'addon',
      name: check.manifest.name,
      version: check.manifest.version,
      description: check.manifest.description,
      entry: check.manifest.entry || null,
      filesCount: check.manifest.files.length,
      installed: true,
      available: true,
      removable: true,
      source: 'installed',
      installedAt: typeof raw.installedAt === 'string' ? raw.installedAt : null,
    };
  } catch {
    return null;
  }
}

function writeVerifiedFilesToStaging(reg, stagingDir, realStagingDir, verifiedBuffers) {
  for (const { fileItem, buf } of verifiedBuffers) {
    const relCheck = validateSafeRelativePath(fileItem.path);
    if (!relCheck.ok) {
      throw new Error(relCheck.error);
    }
    const destFile = path.resolve(stagingDir, ...relCheck.segments);
    if (!isWithinDir(destFile, stagingDir, false)) {
      throw new Error('path_traversal_detected');
    }
    const destParent = path.dirname(destFile);
    fs.mkdirSync(destParent, { recursive: true, mode: 0o700 });
    if (hasSymlinkInChain(destParent, stagingDir, reg.lstatSyncFn)) {
      throw new Error('refused_symlink_staging');
    }
    const realParent = reg.realpathSyncFn(destParent);
    if (!isWithinDir(realParent, realStagingDir, true)) {
      throw new Error('path_traversal_detected');
    }
    const fd = fs.openSync(destFile, 'wx', 0o600);
    try {
      fs.writeFileSync(fd, buf);
      try { fs.fsyncSync(fd); } catch {}
    } finally {
      fs.closeSync(fd);
    }
    const fStat = reg.lstatSyncFn(destFile);
    if (!fStat || fStat.isSymbolicLink() || !fStat.isFile()) {
      throw new Error('refused_symlink_file');
    }
  }
}

function writePersistedManifestToStaging(stagingDir, manifest, actualManifestSha256) {
  const persistedManifest = {
    id: manifest.id,
    version: manifest.version,
    name: manifest.name,
    description: manifest.description,
    ...(manifest.entry ? { entry: manifest.entry } : {}),
    files: manifest.files.map((f) => ({
      path: f.path,
      sha256: f.sha256,
      ...(f.size !== undefined ? { size: f.size } : {}),
    })),
    manifestSha256: actualManifestSha256,
    installedAt: new Date().toISOString(),
  };
  const manifestDest = path.join(stagingDir, 'manifest.json');
  const mFd = fs.openSync(manifestDest, 'wx', 0o600);
  try {
    fs.writeFileSync(mFd, `${JSON.stringify(persistedManifest, null, 2)}\n`, 'utf8');
    try { fs.fsyncSync(mFd); } catch {}
  } finally {
    fs.closeSync(mFd);
  }
}

function inspectExistingTargetDir(reg, targetDir, realAddonsDir) {
  try {
    const tStat = reg.lstatSyncFn(targetDir);
    if (!tStat) return false;
    if (tStat.isSymbolicLink() || !tStat.isDirectory()) {
      throw new Error('refused_symlink_target');
    }
    const realTarget = reg.realpathSyncFn(targetDir);
    if (!isWithinDir(realTarget, realAddonsDir, false)) {
      throw new Error('refused_symlink_target');
    }
    return true;
  } catch (err) {
    if (err && err.code === 'ENOENT') return false;
    throw err;
  }
}

export function stageAndCommitAddon(reg, { manifest, actualManifestSha256, verifiedBuffers }) {
  let stagingDir = null;
  let backupDir = null;
  try {
    const { realAddonsDir, stopRoot } = reg._assertAddonsDirChainSafe({ createIfMissing: true });
    if (!realAddonsDir) {
      throw new Error('addons_dir_unavailable');
    }

    const targetDir = path.join(reg.addonsDir, manifest.id);
    if (!isWithinDir(targetDir, reg.addonsDir, false)) {
      throw new Error('path_traversal_detected');
    }
    const targetExists = inspectExistingTargetDir(reg, targetDir, realAddonsDir);

    const nonce = crypto.randomBytes(6).toString('hex');
    stagingDir = path.join(reg.addonsDir, `.staging-${manifest.id}-${process.pid}-${nonce}`);
    fs.mkdirSync(stagingDir, { mode: 0o700 });

    const stStat = reg.lstatSyncFn(stagingDir);
    if (!stStat || stStat.isSymbolicLink() || !stStat.isDirectory()) {
      throw new Error('refused_symlink_staging');
    }
    const realStagingDir = reg.realpathSyncFn(stagingDir);
    if (!isWithinDir(realStagingDir, realAddonsDir, false)) {
      throw new Error('refused_symlink_staging');
    }

    writeVerifiedFilesToStaging(reg, stagingDir, realStagingDir, verifiedBuffers);
    writePersistedManifestToStaging(stagingDir, manifest, actualManifestSha256);

    // 原子替换前再次复核父链与目标状态
    if (hasSymlinkInChain(reg.addonsDir, stopRoot, reg.lstatSyncFn)) {
      throw new Error('refused_symlink_addons_dir');
    }
    if (targetExists) {
      const tStatBeforeSwap = reg.lstatSyncFn(targetDir);
      if (!tStatBeforeSwap || tStatBeforeSwap.isSymbolicLink() || !tStatBeforeSwap.isDirectory()) {
        throw new Error('refused_symlink_target');
      }
      backupDir = path.join(reg.addonsDir, `.backup-${manifest.id}-${process.pid}-${nonce}`);
      fs.renameSync(targetDir, backupDir);
      try {
        fs.renameSync(stagingDir, targetDir);
        stagingDir = null;
      } catch (swapErr) {
        try { fs.renameSync(backupDir, targetDir); } catch {}
        backupDir = null;
        throw swapErr;
      }
      try { fs.rmSync(backupDir, { recursive: true, force: true }); } catch {}
      backupDir = null;
    } else {
      try {
        const lateStat = reg.lstatSyncFn(targetDir);
        if (lateStat && lateStat.isSymbolicLink()) {
          throw new Error('refused_symlink_target');
        }
      } catch (err) {
        if (!err || err.code !== 'ENOENT') throw err;
      }
      fs.renameSync(stagingDir, targetDir);
      stagingDir = null;
    }

    const finalRealTarget = reg.realpathSyncFn(targetDir);
    if (!isWithinDir(finalRealTarget, realAddonsDir, false)) {
      throw new Error('refused_symlink_target');
    }

    return {
      ok: true,
      id: manifest.id,
      version: manifest.version,
      name: manifest.name,
      filesCount: manifest.files.length,
      manifestSha256: actualManifestSha256,
      installDir: targetDir,
    };
  } catch (err) {
    return { ok: false, error: String(err?.message || 'addon_install_failed') };
  } finally {
    if (stagingDir) {
      try { fs.rmSync(stagingDir, { recursive: true, force: true }); } catch {}
    }
    if (backupDir) {
      try { fs.rmSync(backupDir, { recursive: true, force: true }); } catch {}
    }
  }
}

export function removeInstalledAddon(reg, addonId) {
  const id = typeof addonId === 'string' ? addonId.trim() : '';
  if (!ADDON_ID_RE.test(id)) {
    return { ok: false, error: 'invalid_addon_id' };
  }
  if (reg._bundledMap.has(id)) {
    return { ok: false, error: 'cannot_remove_bundled_addon' };
  }

  try {
    const { realAddonsDir } = reg._assertAddonsDirChainSafe({ createIfMissing: false });
    if (!realAddonsDir) {
      return { ok: true, id, removed: false };
    }

    const targetDir = path.join(reg.addonsDir, id);
    if (!isWithinDir(targetDir, reg.addonsDir, false)) {
      return { ok: false, error: 'path_traversal_detected' };
    }

    let st;
    try {
      st = reg.lstatSyncFn(targetDir);
    } catch (err) {
      if (err && err.code === 'ENOENT') {
        return { ok: true, id, removed: false };
      }
      throw err;
    }

    if (st.isSymbolicLink() || !st.isDirectory()) {
      return { ok: false, error: 'refused_symlink_target' };
    }
    const realTarget = reg.realpathSyncFn(targetDir);
    if (!isWithinDir(realTarget, realAddonsDir, false)) {
      return { ok: false, error: 'refused_symlink_target' };
    }

    fs.rmSync(targetDir, { recursive: true, force: true });
    return { ok: true, id, removed: true };
  } catch (err) {
    return { ok: false, error: String(err?.message || 'addon_remove_failed') };
  }
}
