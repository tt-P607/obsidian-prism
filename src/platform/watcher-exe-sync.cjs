// 独立 Windows Watcher 二进制原子同步工具（L0 纯 CJS，拒绝符号链接、兼容运行中 .exe 改名替换）
'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

function syncStandaloneWatcherExe(opts = {}, deps = {}) {
  const plat = opts.platformOverride || process.platform;
  if (plat !== 'win32') return { synced: false, reason: 'unsupported-platform' };
  const sourceDir = path.resolve(opts.sourceDir || path.resolve(__dirname, '..', '..'));
  const srcExe = path.join(sourceDir, 'dist', 'unsigned', 'obsidian-prism-watcher.exe');
  const assertNoLink = deps.assertNotSymbolicLink;
  const isProtected = deps.isProtectedUserDataPath;
  const safeUnlink = deps.safeUnlinkNoSymlink;
  const isTransient = deps.isTransientFsError || ((e) => Boolean(e && (e.code === 'EBUSY' || e.code === 'EPERM' || e.code === 'EACCES')));
  try {
    const srcStat = assertNoLink ? assertNoLink(srcExe, 'source watcher exe') : (fs.existsSync(srcExe) ? fs.lstatSync(srcExe) : null);
    if (!srcStat || srcStat.isSymbolicLink() || !srcStat.isFile() || srcStat.size === 0) {
      return { synced: false, reason: 'missing-source' };
    }
    const customDir = typeof opts.watcherDir === 'string' && opts.watcherDir.trim() ? path.resolve(opts.watcherDir.trim()) : null;
    const dstDir =
      customDir ||
      path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'obsidian-prism');
    if (isProtected && isProtected(dstDir)) return { synced: false, reason: 'protected-target' };
    if (assertNoLink) assertNoLink(dstDir, 'watcher install dir');
    fs.mkdirSync(dstDir, { recursive: true });
    if (assertNoLink) assertNoLink(dstDir, 'watcher install dir');
    const dstExe = path.join(dstDir, 'obsidian-prism-watcher.exe');
    if (assertNoLink) assertNoLink(dstExe, 'target watcher exe');
    const tmpExe = path.join(dstDir, `.obsidian-prism-watcher.exe.tmp.${process.pid}.${crypto.randomBytes(4).toString('hex')}`);
    fs.copyFileSync(srcExe, tmpExe);
    try {
      const oldBackup = `${dstExe}.old`;
      try {
        if (fs.existsSync(oldBackup)) {
          if (safeUnlink) safeUnlink(oldBackup, 'old watcher exe');
          else fs.unlinkSync(oldBackup);
        }
      } catch {}
      try {
        fs.renameSync(tmpExe, dstExe);
      } catch (err) {
        if (!isTransient(err) || !fs.existsSync(dstExe)) throw err;
        fs.renameSync(dstExe, oldBackup);
        try {
          fs.renameSync(tmpExe, dstExe);
        } catch (swapErr) {
          try { fs.renameSync(oldBackup, dstExe); } catch {}
          throw swapErr;
        }
        try { fs.unlinkSync(oldBackup); } catch {}
      }
      return { synced: true, targetPath: dstExe };
    } finally {
      try { if (fs.existsSync(tmpExe)) fs.unlinkSync(tmpExe); } catch {}
    }
  } catch (err) {
    return { synced: false, reason: err && err.code ? err.code : 'copy-failed', error: String(err?.message || err) };
  }
}

module.exports = { syncStandaloneWatcherExe };
