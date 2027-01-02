// Obsidian Prism 可插拔按需扩展底座兼容入口 (sidecars/daemon/addon-registry.mjs)

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ADDON_ID_RE,
  ADDONS_DIR_ENV_VAR,
  ADDONS_LAB_ENV_VAR,
  BUNDLED_ADDONS,
  GITHUB_REPO,
  MAX_ADDON_FILE_BYTES,
  MAX_ADDON_FILES,
  MAX_ADDON_TOTAL_BYTES,
  MAX_MANIFEST_BYTES,
  MAX_REDIRECTS,
  REDLINE_DIR_SEGMENTS,
  SHA256_HEX_RE,
  TRUSTED_ADDON_HOSTS,
  isLabEnabled,
  isValidSemver,
} from './addon-registry/constants.mjs';
import {
  getDefaultAddonsDir,
  hasRedlineSegment,
  hasSymlinkInChain,
  resolveSafeAddonsDir,
  validateAddonsDir,
  validateSafeRelativePath,
} from './addon-registry/path-security.mjs';
import {
  fetchAndVerifyAddonFiles,
  fetchAndVerifyAddonManifest,
  isTrustedAddonUrl,
  trustedFetch,
  validateAddonManifest,
} from './addon-registry/manifest-and-fetch.mjs';
import {
  assertAddonsDirChainSafe,
  checkBundledAddonLocal,
  readInstalledAddonRecord,
  removeInstalledAddon,
  resolveInitialAddonsDir,
  stageAndCommitAddon,
} from './addon-registry/install-ops.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_ROOT_DIR = path.resolve(__dirname, '..', '..');

export {
  GITHUB_REPO,
  ADDONS_LAB_ENV_VAR,
  ADDONS_DIR_ENV_VAR,
  MAX_MANIFEST_BYTES,
  MAX_ADDON_FILE_BYTES,
  MAX_ADDON_TOTAL_BYTES,
  MAX_ADDON_FILES,
  MAX_REDIRECTS,
  ADDON_ID_RE,
  SHA256_HEX_RE,
  TRUSTED_ADDON_HOSTS,
  REDLINE_DIR_SEGMENTS,
  BUNDLED_ADDONS,
  isLabEnabled,
  isLabEnabled as isAddonsLabEnabled,
  isValidSemver,
  hasRedlineSegment,
  hasSymlinkInChain,
  getDefaultAddonsDir,
  validateAddonsDir,
  resolveSafeAddonsDir,
  isTrustedAddonUrl,
  validateSafeRelativePath,
  validateAddonManifest,
};

export class AddonRegistry {
  constructor({
    rootDir = DEFAULT_ROOT_DIR,
    addonsDir = null,
    homeDir = os.homedir(),
    tmpDir = os.tmpdir(),
    extraAllowedRoots = [],
    env = process.env,
    fetchFn = globalThis.fetch,
    lstatSyncFn = fs.lstatSync,
    realpathSyncFn = fs.realpathSync,
    maxManifestBytes = MAX_MANIFEST_BYTES,
    maxFileBytes = MAX_ADDON_FILE_BYTES,
    maxTotalBytes = MAX_ADDON_TOTAL_BYTES,
    maxRedirects = MAX_REDIRECTS,
    timeoutMs = 20_000,
    bundledAddons = BUNDLED_ADDONS,
  } = {}) {
    this.rootDir = path.resolve(rootDir || DEFAULT_ROOT_DIR);
    this.homeDir = path.resolve(homeDir || os.homedir());
    this.tmpDir = path.resolve(tmpDir || os.tmpdir());
    this.extraAllowedRoots = Array.isArray(extraAllowedRoots) ? extraAllowedRoots : [];
    this.env = env || process.env;
    this.fetchFn = fetchFn;
    this.lstatSyncFn = typeof lstatSyncFn === 'function' ? lstatSyncFn : fs.lstatSync;
    this.realpathSyncFn = typeof realpathSyncFn === 'function' ? realpathSyncFn : fs.realpathSync;
    this.maxManifestBytes = Math.max(1024, Math.min(MAX_MANIFEST_BYTES, Number(maxManifestBytes) || MAX_MANIFEST_BYTES));
    this.maxFileBytes = Math.max(1024, Math.min(MAX_ADDON_FILE_BYTES, Number(maxFileBytes) || MAX_ADDON_FILE_BYTES));
    this.maxTotalBytes = Math.max(this.maxFileBytes, Number(maxTotalBytes) || MAX_ADDON_TOTAL_BYTES);
    this.maxRedirects = Math.max(0, Math.min(MAX_REDIRECTS, Number(maxRedirects ?? MAX_REDIRECTS)));
    this.timeoutMs = Math.max(500, Number(timeoutMs) || 20_000);

    const bundledList = Array.isArray(bundledAddons) ? bundledAddons : BUNDLED_ADDONS;
    this._bundledAddons = bundledList.map((b) => Object.freeze({ ...b, kind: 'bundled', removable: false }));
    this._bundledMap = new Map(this._bundledAddons.map((b) => [b.id, b]));

    const resolved = resolveInitialAddonsDir(this, addonsDir);
    this._rejectedEnvAddonsDir = resolved.rejectedEnv;
    this.addonsDir = resolved.addonsDir;
    this._addonsStopRoot = resolved.stopRoot;
  }

  isLabEnabled() {
    return isLabEnabled(this.env);
  }

  _checkBundledAddonLocal(bundled) {
    return checkBundledAddonLocal(this, bundled);
  }

  _assertAddonsDirChainSafe(opts = {}) {
    return assertAddonsDirChainSafe(this, opts);
  }

  _readInstalledAddonRecord(addonId, realAddonsDir) {
    return readInstalledAddonRecord(this, addonId, realAddonsDir);
  }

  /**
   * 列出全部内置模块与已安装扩展（纯本地检测，严格 0 网络请求）。
   */
  listAddons() {
    const addons = this._bundledAddons.map((b) => this._checkBundledAddonLocal(b));
    try {
      const { realAddonsDir } = this._assertAddonsDirChainSafe({ createIfMissing: false });
      if (realAddonsDir) {
        const entries = fs.readdirSync(this.addonsDir, { withFileTypes: true });
        for (const ent of entries) {
          if (!ent || !ent.name || ent.name.startsWith('.')) continue;
          if (typeof ent.isSymbolicLink === 'function' && ent.isSymbolicLink()) continue;
          if (!ADDON_ID_RE.test(ent.name)) continue;
          const rec = this._readInstalledAddonRecord(ent.name, realAddonsDir);
          if (rec) addons.push(rec);
        }
      }
    } catch {}
    return { ok: true, addonsDir: this.addonsDir, addons };
  }

  /**
   * 查询单个扩展状态（纯本地检测，严格 0 网络请求）。
   */
  getAddonStatus(addonId) {
    const id = typeof addonId === 'string' ? addonId.trim() : '';
    if (!ADDON_ID_RE.test(id)) {
      return { ok: false, error: 'invalid_addon_id' };
    }
    if (this._bundledMap.has(id)) {
      return { ok: true, addon: this._checkBundledAddonLocal(this._bundledMap.get(id)) };
    }
    try {
      const { realAddonsDir } = this._assertAddonsDirChainSafe({ createIfMissing: false });
      if (realAddonsDir) {
        const rec = this._readInstalledAddonRecord(id, realAddonsDir);
        if (rec) return { ok: true, addon: rec };
      }
    } catch (err) {
      return { ok: false, error: String(err?.message || 'addons_dir_error') };
    }
    return {
      ok: true,
      addon: { id, kind: 'addon', installed: false, available: false, removable: false, source: 'none' },
    };
  }

  async _trustedFetch(rawUrl, opts = {}, redirectCount = 0) {
    return trustedFetch(this, rawUrl, opts, redirectCount);
  }

  /**
   * 仅从白名单仓库拉取 manifest 与文件，全量在内存完成 SHA-256 校验后原子落盘至 addons/<id>/。
   */
  async install({ manifestUrl, expectedManifestSha256 = null, id: expectedId = null } = {}) {
    const manifestRes = await fetchAndVerifyAddonManifest(this, {
      manifestUrl,
      expectedManifestSha256,
      expectedId,
    });
    if (!manifestRes.ok) return manifestRes;

    const filesRes = await fetchAndVerifyAddonFiles(this, manifestRes.manifest);
    if (!filesRes.ok) return filesRes;

    return stageAndCommitAddon(this, {
      manifest: manifestRes.manifest,
      actualManifestSha256: manifestRes.actualManifestSha256,
      verifiedBuffers: filesRes.verifiedBuffers,
    });
  }

  /**
   * 安全卸载指定外部扩展（拒绝卸载内置 bundled 模块，拒绝删除 symlink/junction 目标）。
   */
  remove(addonId) {
    return removeInstalledAddon(this, addonId);
  }
}
