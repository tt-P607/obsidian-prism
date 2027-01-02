"use strict";

// Obsidian Prism — Installer structured diagnostics, path/redline guards, atomic file I/O & host registry sync

const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const ROOT_DIR = path.resolve(__dirname, "..", "..", "..");
const { PLUGIN_VERSION } = require(path.join(ROOT_DIR, "cdp.js"));
const im = require(path.join(ROOT_DIR, "src", "platform", "install-manifest.cjs"));

const INSTALLER_DIAG_MAX = 64;
const installerDiagnostics = [];

function diagSwallow(tag, err, detail = null) {
  const entry = {
    ts: new Date().toISOString(),
    tag: String(tag || "unknown"),
    code: err && err.code ? String(err.code) : "",
    message: err && err.message ? String(err.message) : String(err || ""),
    ...(detail && typeof detail === "object" ? { detail } : {}),
  };
  if (installerDiagnostics.length >= INSTALLER_DIAG_MAX) {
    installerDiagnostics.shift();
  }
  installerDiagnostics.push(entry);
  if (process.env.PRISM_DEBUG_INSTALLER === "1") {
    try {
      const codePart = entry.code ? `(${entry.code}) ` : "";
      process.stderr.write(`[Obsidian Prism InstallPlugin][diag:${entry.tag}] ${codePart}${entry.message}\n`);
    } catch {
      // Ignore stderr stream write failure when invoked without an active stderr pipe
    }
  }
  return entry;
}

function getInstallerDiagnostics() {
  return installerDiagnostics.slice();
}

let customVersionFallback = null;

function setDefaultPluginVersionFallback(fn) {
  customVersionFallback = typeof fn === "function" ? fn : null;
}

function resolveDefaultPluginVersion(sourceDir = ROOT_DIR) {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(sourceDir || ROOT_DIR, "package.json"), "utf8"));
    if (pkg && typeof pkg.version === "string" && pkg.version.trim()) return pkg.version.trim();
  } catch (err) {
    diagSwallow("resolve-version-package-json", err);
  }
  return customVersionFallback ? customVersionFallback() : PLUGIN_VERSION;
}

function isAutomatedTestRuntime() {
  if (process.env.NODE_ENV === "test") return true;
  if (process.env.NODE_TEST_CONTEXT) return true;
  return Array.isArray(process.execArgv) && process.execArgv.some((a) => a === "--test" || a.startsWith("--test-"));
}

function pathsEqual(a, b, platform = process.platform) {
  if (!a || !b) return false;
  const ra = path.resolve(a);
  const rb = path.resolve(b);
  return platform === "win32" ? ra.toLowerCase() === rb.toLowerCase() : ra === rb;
}

function getDefaultPluginTargetDir() {
  return path.join(os.homedir(), ".gemini", "config", "plugins", "obsidian-prism");
}

function getLegacyTempPluginDir(targetDir = getDefaultPluginTargetDir(), platform = process.platform) {
  const parent = path.dirname(path.resolve(targetDir));
  const candidate = path.join(parent, "antigravity-prism");
  if (pathsEqual(candidate, targetDir, platform)) {
    return null;
  }
  return candidate;
}

function resolveHostGeminiConfigDir(targetDir, explicitHostDir = null, platform = process.platform) {
  if (explicitHostDir) return path.resolve(explicitHostDir);
  if (process.env.AG_PRISM_GEMINI_CONFIG_DIR) {
    return path.resolve(process.env.AG_PRISM_GEMINI_CONFIG_DIR);
  }
  const defaultTarget = path.resolve(getDefaultPluginTargetDir());
  const resolvedTarget = path.resolve(targetDir || defaultTarget);
  if (pathsEqual(resolvedTarget, defaultTarget, platform)) {
    return path.join(os.homedir(), ".gemini", "config");
  }
  const parentDir = path.dirname(resolvedTarget);
  if (path.basename(parentDir).toLowerCase() === "plugins") {
    return path.dirname(parentDir);
  }
  return null;
}

function isSubPath(candidate, baseDir) {
  if (!candidate || !baseDir) return false;
  const normCand = path.resolve(candidate);
  const normBase = path.resolve(baseDir);
  const cmpCand = process.platform === "win32" ? normCand.toLowerCase() : normCand;
  const cmpBase = process.platform === "win32" ? normBase.toLowerCase() : normBase;
  const prefix = cmpBase.endsWith(path.sep) ? cmpBase : cmpBase + path.sep;
  return cmpCand.startsWith(prefix);
}

function isProtectedUserDataPath(dirPath) {
  if (!dirPath) return true;
  const resolved = path.resolve(dirPath);
  const parsed = path.parse(resolved);
  if (resolved === parsed.root) return true;
  const segments = resolved
    .split(/[\\/]+/)
    .filter(Boolean)
    .map((s) => s.toLowerCase());
  if (
    segments.includes("conversations_archive") ||
    segments.includes("antigravity-spark") ||
    segments.includes("prism-knowledge-space")
  ) {
    return true;
  }
  const home = path.resolve(os.homedir());
  const resolvedLower = resolved.toLowerCase();
  const redlineRoots = [
    path.join(home, ".gemini", "antigravity", "conversations_archive"),
    path.join(home, ".gemini", "antigravity", "prism-knowledge-space"),
    path.join(home, "Documents", "Antigravity-Spark"),
  ];
  for (const r of redlineRoots) {
    const rLower = r.toLowerCase();
    if (
      resolvedLower === rLower ||
      resolvedLower.startsWith(rLower + path.sep) ||
      rLower.startsWith(resolvedLower + path.sep)
    ) {
      return true;
    }
  }
  if (
    resolvedLower === home.toLowerCase() ||
    resolvedLower === path.join(home, ".gemini").toLowerCase() ||
    resolvedLower === path.join(home, ".gemini", "config").toLowerCase() ||
    resolvedLower === path.join(home, ".gemini", "antigravity").toLowerCase()
  ) {
    return true;
  }
  return false;
}

function isAllowedSidecarOverrideDir(candidatePath, hostConfigDir, requiredSegment) {
  if (!candidatePath) return false;
  const resolved = path.resolve(candidatePath);
  if (isProtectedUserDataPath(resolved)) return false;
  const home = path.resolve(os.homedir());
  const allowedRoots = [path.join(home, ".gemini"), os.tmpdir()];
  if (process.platform === "darwin") {
    allowedRoots.push("/tmp", "/private/tmp");
  }
  if (hostConfigDir) {
    const resolvedCfg = path.resolve(hostConfigDir);
    const parent = path.dirname(resolvedCfg);
    if (path.basename(parent).toLowerCase() === ".gemini") {
      allowedRoots.push(parent);
    }
  }
  const underAllowedRoot = allowedRoots.some((root) => isSubPath(resolved, root));
  if (!underAllowedRoot) return false;
  const segments = resolved
    .split(/[\\/]+/)
    .filter(Boolean)
    .map((s) => s.toLowerCase());
  return segments.includes(requiredSegment) || segments.includes("obsidian-prism");
}

function isAllowedTelemetryOverrideDir(candidatePath, hostConfigDir = null) {
  return isAllowedSidecarOverrideDir(candidatePath, hostConfigDir, "telemetry");
}

function resolveTelemetryDir(hostConfigDir, explicitTelemetryDir = null) {
  if (explicitTelemetryDir !== null && explicitTelemetryDir !== undefined) {
    const explicitStr = typeof explicitTelemetryDir === "string" ? explicitTelemetryDir.trim() : "";
    if (!explicitStr || !isAllowedTelemetryOverrideDir(explicitStr, hostConfigDir)) {
      return null;
    }
    return path.resolve(explicitStr);
  }
  if (process.env.AG_PRISM_TELEMETRY_DIR) {
    const envDir = process.env.AG_PRISM_TELEMETRY_DIR.trim();
    if (!envDir || !isAllowedTelemetryOverrideDir(envDir, hostConfigDir)) {
      return null;
    }
    return path.resolve(envDir);
  }
  if (!hostConfigDir) return null;
  const geminiRoot = path.dirname(path.resolve(hostConfigDir));
  return path.join(geminiRoot, "antigravity", "sidecar_data", "obsidian-prism", "telemetry");
}

function isAllowedAddonsOverrideDir(candidatePath, hostConfigDir = null) {
  return isAllowedSidecarOverrideDir(candidatePath, hostConfigDir, "addons");
}

function resolveAddonsDir(hostConfigDir, explicitAddonsDir = null) {
  if (explicitAddonsDir !== null && explicitAddonsDir !== undefined) {
    const explicitStr = typeof explicitAddonsDir === "string" ? explicitAddonsDir.trim() : "";
    if (!explicitStr || !isAllowedAddonsOverrideDir(explicitStr, hostConfigDir)) {
      return null;
    }
    return path.resolve(explicitStr);
  }
  if (process.env.AG_PRISM_ADDONS_DIR) {
    const envDir = process.env.AG_PRISM_ADDONS_DIR.trim();
    if (!envDir || !isAllowedAddonsOverrideDir(envDir, hostConfigDir)) {
      return null;
    }
    return path.resolve(envDir);
  }
  if (!hostConfigDir) return null;
  const geminiRoot = path.dirname(path.resolve(hostConfigDir));
  return path.join(geminiRoot, "antigravity", "sidecar_data", "obsidian-prism", "addons");
}

function isValidConfigJsonContent(raw) {
  try {
    const clean = String(raw || "").replace(/^\uFEFF/, "").trim();
    if (!clean) return false;
    const parsed = JSON.parse(clean);
    return Boolean(parsed && typeof parsed === "object" && !Array.isArray(parsed));
  } catch (err) {
    diagSwallow("validate-config-json", err);
    return false;
  }
}

function assertNotSymbolicLink(targetPath, label = "path") {
  try {
    const lst = fs.lstatSync(targetPath);
    if (lst.isSymbolicLink()) {
      throw new Error(`Refusing symbolic link ${label}: ${targetPath}`);
    }
    return lst;
  } catch (err) {
    if (err && err.code === "ENOENT") return null;
    throw err;
  }
}

function safeUnlinkNoSymlink(filePath, label = "file") {
  const st = assertNotSymbolicLink(filePath, label);
  if (st && st.isFile()) {
    fs.unlinkSync(filePath);
    return true;
  }
  return false;
}

function resolveSafeUsageCacheOverridePath(hostConfigDir, explicitPath = null) {
  const raw =
    typeof explicitPath === "string" && explicitPath.trim()
      ? explicitPath.trim()
      : typeof process.env.PRISM_USAGE_CACHE_PATH === "string"
        ? process.env.PRISM_USAGE_CACHE_PATH.trim()
        : "";
  if (!raw) return null;
  const resolved = path.resolve(raw);
  if (path.basename(resolved).toLowerCase() !== "obsidian-prism-usage-rollup-cache.json") {
    return null;
  }
  if (isProtectedUserDataPath(resolved)) return null;
  const parentDir = path.dirname(resolved);
  const rawGeminiRoot = hostConfigDir ? path.dirname(path.resolve(hostConfigDir)) : null;
  const geminiRoot =
    rawGeminiRoot && path.basename(rawGeminiRoot).toLowerCase() === ".gemini" ? rawGeminiRoot : null;
  const allowedRoots = [
    hostConfigDir ? path.resolve(hostConfigDir) : null,
    geminiRoot,
    path.join(os.homedir(), ".gemini"),
    os.tmpdir(),
  ].filter(Boolean);
  const norm = (p) => (process.platform === "win32" ? path.resolve(p).toLowerCase() : path.resolve(p));
  const parentNorm = norm(parentDir);
  const matchedRoot = allowedRoots.find((base) => {
    const baseNorm = norm(base);
    if (parentNorm === baseNorm) return true;
    const prefix = baseNorm.endsWith(path.sep) ? baseNorm : baseNorm + path.sep;
    return parentNorm.startsWith(prefix);
  });
  if (!matchedRoot) return null;
  try {
    assertNoSymbolicLinkInChain(parentDir, null, "usage cache directory");
  } catch {
    return null;
  }
  return resolved;
}

function normalizeMacosSystemRootPrefix(rawPath) {
  const trimmed = String(rawPath || "").trim();
  if (!trimmed) return "";
  const resolved = path.resolve(trimmed);
  if (process.platform === "darwin") {
    if (resolved === "/tmp") return "/private/tmp";
    if (resolved.startsWith("/tmp/")) return "/private" + resolved;
    if (resolved === "/var") return "/private/var";
    if (resolved.startsWith("/var/")) return "/private" + resolved;
  }
  return resolved;
}

function resolveLauncherChainStopRoot(dirPath, explicitStopRoot = null) {
  if (explicitStopRoot) return normalizeMacosSystemRootPrefix(explicitStopRoot);
  const norm = normalizeMacosSystemRootPrefix(dirPath);
  const home = normalizeMacosSystemRootPrefix(os.homedir());
  const tmp = normalizeMacosSystemRootPrefix(os.tmpdir());
  const cmp = (p) => (process.platform === "win32" ? p.toLowerCase() : p);
  const nCmp = cmp(norm);
  for (const cand of [home, tmp, "/private/tmp", "/private/var", "/Applications"].filter(Boolean)) {
    const cCmp = cmp(cand);
    const pfx = cCmp.endsWith(path.sep) ? cCmp : cCmp + path.sep;
    if (nCmp === cCmp || nCmp.startsWith(pfx)) {
      return cand;
    }
  }
  return path.parse(norm).root;
}

function assertNoSymbolicLinkInChain(targetPath, stopRoot = null, label = "path") {
  const normTarget = normalizeMacosSystemRootPrefix(targetPath);
  const normStop = resolveLauncherChainStopRoot(normTarget, stopRoot);
  if (!normTarget || !normStop) {
    throw new Error(`Refusing empty ${label}`);
  }
  const cmp = (p) => (process.platform === "win32" ? p.toLowerCase() : p);
  const stopCmp = cmp(normStop);
  let cur = normTarget;
  let reachedStop = false;
  for (let depth = 0; depth < 64; depth++) {
    try {
      const st = fs.lstatSync(cur);
      if (st.isSymbolicLink()) {
        throw new Error(`Refusing symbolic link in ${label} chain: ${cur}`);
      }
    } catch (err) {
      if (!err || err.code !== "ENOENT") {
        throw err;
      }
    }
    if (cmp(cur) === stopCmp) {
      reachedStop = true;
      break;
    }
    const parent = path.dirname(cur);
    if (!parent || parent === cur) break;
    cur = parent;
  }
  if (!reachedStop) {
    throw new Error(`Refusing unverified ${label} chain outside stop root: ${targetPath}`);
  }
}

const FS_RETRY_BACKOFFS_MS = [40, 80, 150, 250, 400];

function sleepSync(ms) {
  const duration = Math.max(1, Number(ms) || 1);
  try {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, duration);
  } catch {
    const end = Date.now() + duration;
    while (Date.now() < end) {
      // Fallback busy-wait only when SharedArrayBuffer is unavailable
    }
  }
}

function isTransientFsError(err) {
  if (!err || !err.code) return false;
  return err.code === "EBUSY" || err.code === "EPERM" || err.code === "EACCES";
}

function clearReadOnlyIfRegularFile(filePath, label = "target file") {
  const st = assertNotSymbolicLink(filePath, label);
  if (st && st.isFile()) {
    try {
      if (process.platform === "win32") {
        fs.chmodSync(filePath, 0o666);
      } else if ((st.mode & 0o200) === 0) {
        fs.chmodSync(filePath, (st.mode & 0o777) | 0o200);
      }
    } catch (err) {
      diagSwallow("clear-readonly-chmod", err, { filePath });
    }
  }
}

function atomicWriteFileSync(filePath, content, options = {}) {
  assertNotSymbolicLink(filePath, "target file");
  const dir = path.dirname(filePath);
  assertNotSymbolicLink(dir, "target directory");
  fs.mkdirSync(dir, { recursive: true });
  assertNotSymbolicLink(dir, "target directory");
  const encoding = options.encoding !== undefined ? options.encoding : "utf8";
  const mode = options.mode !== undefined ? options.mode : 0o600;
  const tmpPath = `${filePath}.tmp.${process.pid}.${crypto.randomBytes(8).toString("hex")}`;
  let fd = null;
  try {
    fd = fs.openSync(tmpPath, "wx", mode);
    if (Buffer.isBuffer(content) || encoding === null) {
      fs.writeFileSync(fd, content);
    } else {
      fs.writeFileSync(fd, content, encoding);
    }
    try {
      fs.fsyncSync(fd);
    } catch (err) {
      diagSwallow("atomic-write-fsync", err, { tmpPath });
    }
    fs.closeSync(fd);
    fd = null;
    try {
      fs.chmodSync(tmpPath, mode);
    } catch (err) {
      diagSwallow("atomic-write-chmod", err, { tmpPath });
    }

    let lastErr = null;
    for (let attempt = 0; attempt <= FS_RETRY_BACKOFFS_MS.length; attempt++) {
      assertNotSymbolicLink(dir, "target directory");
      assertNotSymbolicLink(filePath, "target file");
      clearReadOnlyIfRegularFile(filePath, "target file");
      try {
        fs.renameSync(tmpPath, filePath);
        lastErr = null;
        break;
      } catch (err) {
        if (!isTransientFsError(err) || attempt >= FS_RETRY_BACKOFFS_MS.length) {
          throw err;
        }
        lastErr = err;
        sleepSync(FS_RETRY_BACKOFFS_MS[attempt]);
      }
    }
    if (lastErr) throw lastErr;
  } catch (err) {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch (closeErr) {
        diagSwallow("atomic-write-close-cleanup", closeErr, { tmpPath });
      }
    }
    try {
      fs.unlinkSync(tmpPath);
    } catch (unlinkErr) {
      diagSwallow("atomic-write-unlink-cleanup", unlinkErr, { tmpPath });
    }
    throw err;
  }
}

function syncHostPluginRegistry(configDir, enable) {
  if (!configDir) return false;
  const hostConfigPath = path.join(configDir, "config.json");
  try {
    assertNoSymbolicLinkInChain(configDir, null, "host config directory");
    assertNotSymbolicLink(configDir, "host config directory");
    assertNotSymbolicLink(hostConfigPath, "host config.json");
    if (enable) {
      fs.mkdirSync(configDir, { recursive: true });
      let hostObj = {};
      if (fs.existsSync(hostConfigPath)) {
        const raw = fs.readFileSync(hostConfigPath, "utf8").replace(/^\uFEFF/, "").trim();
        if (raw.length > 0) {
          const parsed = JSON.parse(raw);
          if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return false;
          hostObj = parsed;
        }
      }
      hostObj.plugins =
        hostObj.plugins && typeof hostObj.plugins === "object" && !Array.isArray(hostObj.plugins) ? hostObj.plugins : {};
      const prevEntry = hostObj.plugins["obsidian-prism"];
      hostObj.plugins["obsidian-prism"] =
        prevEntry && typeof prevEntry === "object" && !Array.isArray(prevEntry)
          ? { ...prevEntry, enabled: true }
          : { enabled: true };
      if (hostObj.plugins["antigravity-prism"]) {
        delete hostObj.plugins["antigravity-prism"];
      }
      atomicWriteFileSync(hostConfigPath, JSON.stringify(hostObj, null, 2) + "\n", {
        encoding: "utf8",
        mode: 0o600,
      });
      return true;
    }

    if (fs.existsSync(hostConfigPath)) {
      const raw = fs.readFileSync(hostConfigPath, "utf8").replace(/^\uFEFF/, "").trim();
      if (raw.length > 0) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          let changed = false;
          if (parsed.plugins && typeof parsed.plugins === "object") {
            if ("obsidian-prism" in parsed.plugins) {
              delete parsed.plugins["obsidian-prism"];
              changed = true;
            }
            if ("antigravity-prism" in parsed.plugins) {
              delete parsed.plugins["antigravity-prism"];
              changed = true;
            }
          }
          if (parsed.sidecars && typeof parsed.sidecars === "object" && "obsidian-prism/daemon" in parsed.sidecars) {
            delete parsed.sidecars["obsidian-prism/daemon"];
            changed = true;
          }
          if (changed) {
            atomicWriteFileSync(hostConfigPath, JSON.stringify(parsed, null, 2) + "\n", {
              encoding: "utf8",
              mode: 0o600,
            });
          }
        }
      }
    }
    const cachePath = path.join(configDir, "obsidian-prism-thought-cache.json");
    const cacheStat = assertNotSymbolicLink(cachePath, "thought cache file");
    if (cacheStat && cacheStat.isFile()) {
      try {
        fs.unlinkSync(cachePath);
      } catch (unlinkErr) {
        diagSwallow("registry-unlink-thought-cache", unlinkErr, { cachePath });
      }
    }
    return true;
  } catch (err) {
    diagSwallow("sync-host-plugin-registry", err, { configDir, enable: Boolean(enable) });
    return false;
  }
}

function copyDirRecursiveSync(srcDir, dstDir, relPrefix = "", prot = im.PROTECTED_USER_PATHS, opts = null) {
  const st = assertNotSymbolicLink(srcDir, "source directory");
  if (!st) return 0;
  if (!st.isDirectory()) throw new Error(`Refusing non-directory source: ${srcDir}`);
  const dstSt = assertNotSymbolicLink(dstDir, "destination directory");
  if (dstSt && !dstSt.isDirectory()) throw new Error(`Refusing non-directory destination: ${dstDir}`);

  const mergedProt = im.mergeProtectedUserPaths(Array.isArray(prot) ? prot : []);
  const normPrefix = String(relPrefix || "").replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
  const stagedEntries = [];
  const extraProtectedForTarget = [...mergedProt];

  const collect = (curSrc, curDst, subPrefix) => {
    for (const e of fs.readdirSync(curSrc, { withFileTypes: true })) {
      const subRel = subPrefix ? `${subPrefix}/${e.name}` : e.name;
      const checkRel = normPrefix ? `${normPrefix}/${subRel}` : subRel;
      if (im.shouldExcludeSyncRelPath(checkRel) || im.shouldExcludeSyncRelPath(subRel)) continue;
      const s = path.join(curSrc, e.name);
      const d = path.join(curDst, e.name);
      if (e.isSymbolicLink()) throw new Error(`Refusing symbolic link entry: ${s}`);
      const es = assertNotSymbolicLink(s, "source");
      assertNotSymbolicLink(d, "destination");
      if (im.isProtectedUserPath(checkRel, mergedProt) || im.isProtectedUserPath(subRel, mergedProt)) {
        extraProtectedForTarget.push(subRel);
        continue;
      }
      if (e.isDirectory() || (es && es.isDirectory())) {
        collect(s, d, subRel);
      } else if (e.isFile() || (es && es.isFile())) {
        stagedEntries.push({ path: subRel, scope: "plugin", data: fs.readFileSync(s) });
      }
    }
  };

  collect(srcDir, dstDir, "");

  if (stagedEntries.length === 0) {
    fs.mkdirSync(dstDir, { recursive: true });
    assertNotSymbolicLink(dstDir, "destination directory");
    return 0;
  }

  const txManifest = im.buildInstallManifest({
    version: resolveDefaultPluginVersion(ROOT_DIR),
    entries: stagedEntries,
    obsoletePaths: opts && Array.isArray(opts.obsoletePaths) ? opts.obsoletePaths : [],
    extraProtectedPaths: extraProtectedForTarget,
  });
  const res = im.applyManifestAtomicUpgrade({
    targetDir: dstDir,
    stagedFiles: stagedEntries,
    manifest: txManifest,
    scope: "plugin",
    allowSeedProtected: false,
    _testHooks: opts && typeof opts === "object" ? opts._testHooks || null : null,
  });
  return res.appliedFiles.length;
}

module.exports = {
  ROOT_DIR,
  FS_RETRY_BACKOFFS_MS,
  diagSwallow,
  getInstallerDiagnostics,
  setDefaultPluginVersionFallback,
  resolveDefaultPluginVersion,
  isAutomatedTestRuntime,
  pathsEqual,
  getDefaultPluginTargetDir,
  getLegacyTempPluginDir,
  resolveHostGeminiConfigDir,
  isSubPath,
  isProtectedUserDataPath,
  isAllowedTelemetryOverrideDir,
  resolveTelemetryDir,
  isAllowedAddonsOverrideDir,
  resolveAddonsDir,
  isValidConfigJsonContent,
  assertNotSymbolicLink,
  safeUnlinkNoSymlink,
  resolveSafeUsageCacheOverridePath,
  normalizeMacosSystemRootPrefix,
  resolveLauncherChainStopRoot,
  assertNoSymbolicLinkInChain,
  sleepSync,
  isTransientFsError,
  clearReadOnlyIfRegularFile,
  atomicWriteFileSync,
  syncHostPluginRegistry,
  copyDirRecursiveSync,
};
