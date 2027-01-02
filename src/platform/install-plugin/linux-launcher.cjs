"use strict";

// Obsidian Prism — Linux lossless XDG .desktop launcher & procedural PNG icon generator

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const zlib = require("node:zlib");
const {
  ROOT_DIR,
  assertNoSymbolicLinkInChain,
  assertNotSymbolicLink,
  atomicWriteFileSync,
  diagSwallow,
  resolveDefaultPluginVersion,
  safeUnlinkNoSymlink,
} = require("./fs-and-paths.cjs");

const LINUX_LAUNCHER_DESKTOP_NAME = "antigravity-prism.desktop";
const LINUX_LAUNCHER_ICON_NAME = "obsidian-prism.png";

const PNG_CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    t[n] = c >>> 0;
  }
  return t;
})();

function pngCrc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = PNG_CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makePngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const combined = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(pngCrc32(combined), 0);
  return Buffer.concat([len, combined, crcBuf]);
}

function renderPrismIconPng(size = 256) {
  const dim = Math.max(16, Math.min(1024, Number(size) || 256));
  const rgba = Buffer.alloc(dim * dim * 4);
  const half = dim * 0.5;
  const maxR = dim * 0.4;
  for (let y = 0; y < dim; y++) {
    for (let x = 0; x < dim; x++) {
      const idx = (y * dim + x) * 4;
      const dx = (x + 0.5 - half) / maxR;
      const dy = (y + 0.5 - half) / maxR;
      const starMetric = Math.pow(Math.abs(dx), 0.62) + Math.pow(Math.abs(dy), 0.62);
      if (starMetric <= 1.04) {
        const edgeAlpha =
          starMetric <= 0.96
            ? 255
            : Math.max(0, Math.min(255, Math.round(((1.04 - starMetric) / 0.08) * 255)));
        let r;
        let g;
        let b;
        const diamond = Math.abs(dx) + Math.abs(dy);
        if (diamond <= 0.28) {
          r = 248;
          g = 250;
          b = 255;
        } else if (dx <= 0 && dy <= 0) {
          r = 66;
          g = 133;
          b = 244;
        } else if (dx > 0 && dy <= 0) {
          r = 234;
          g = 67;
          b = 53;
        } else if (dx > 0 && dy > 0) {
          r = 251;
          g = 188;
          b = 4;
        } else {
          r = 52;
          g = 168;
          b = 83;
        }
        rgba[idx] = r;
        rgba[idx + 1] = g;
        rgba[idx + 2] = b;
        rgba[idx + 3] = edgeAlpha;
      }
    }
  }
  const stride = dim * 4 + 1;
  const raw = Buffer.alloc(stride * dim);
  for (let y = 0; y < dim; y++) {
    raw[y * stride] = 0;
    rgba.copy(raw, y * stride + 1, y * dim * 4, (y + 1) * dim * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(dim, 0);
  ihdr.writeUInt32BE(dim, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    makePngChunk("IHDR", ihdr),
    makePngChunk("IDAT", idat),
    makePngChunk("IEND", Buffer.alloc(0)),
  ]);
}

function getDefaultLinuxXdgDataHome(opts = {}) {
  const home = opts.homeDir ? path.resolve(opts.homeDir) : os.homedir();
  const env = opts.env || process.env;
  const hasCustomHome = Boolean(opts.homeDir && path.resolve(opts.homeDir) !== path.resolve(os.homedir()));
  if (!hasCustomHome && env && typeof env.XDG_DATA_HOME === "string" && env.XDG_DATA_HOME.trim()) {
    return path.resolve(env.XDG_DATA_HOME.trim());
  }
  return path.join(home, ".local", "share");
}

function getDefaultLinuxLauncherDir(opts = {}) {
  if (typeof opts.launcherDir === "string" && opts.launcherDir.trim()) {
    return path.resolve(opts.launcherDir.trim());
  }
  if (typeof process.env.AG_PRISM_LAUNCHER_DIR === "string" && process.env.AG_PRISM_LAUNCHER_DIR.trim()) {
    return path.resolve(process.env.AG_PRISM_LAUNCHER_DIR.trim());
  }
  return path.join(getDefaultLinuxXdgDataHome(opts), "applications");
}

function getLinuxLauncherDesktopPath(opts = {}) {
  return path.join(getDefaultLinuxLauncherDir(opts), LINUX_LAUNCHER_DESKTOP_NAME);
}

function getLinuxLauncherIconPath(opts = {}) {
  if (typeof opts.iconDir === "string" && opts.iconDir.trim()) {
    return path.join(path.resolve(opts.iconDir.trim()), LINUX_LAUNCHER_ICON_NAME);
  }
  return path.join(getDefaultLinuxXdgDataHome(opts), "icons", "hicolor", "256x256", "apps", LINUX_LAUNCHER_ICON_NAME);
}

function formatDesktopExecArg(arg) {
  const s = String(arg || "").replace(/[\r\n]+/g, "").trim();
  if (!s) return "antigravity";
  if (/[\s"'`\\$<>~|&;()*?#]/.test(s)) {
    const escaped = s.replace(/([\\"`$])/g, "\\$1");
    return `"${escaped}"`;
  }
  return s;
}

function resolveLinuxLauncherTargetExe(opts = {}) {
  const existsFn = typeof opts.existsSync === "function" ? opts.existsSync : fs.existsSync;
  const explicit = String(opts.targetExe || "").trim();
  if (explicit) return explicit;
  const env = opts.env || process.env;
  if (env && typeof env.APPIMAGE === "string" && env.APPIMAGE.trim()) {
    return env.APPIMAGE.trim();
  }
  const home = opts.homeDir ? path.resolve(opts.homeDir) : os.homedir();
  const candidates = [
    "/usr/share/antigravity/antigravity",
    "/opt/Antigravity/antigravity",
    "/usr/bin/antigravity",
    path.join(home, ".local", "bin", "antigravity"),
  ];
  for (const cand of candidates) {
    try {
      if (existsFn(cand)) return cand;
    } catch (err) {
      diagSwallow("linux-launcher-probe-exe", err, { cand });
    }
  }
  return "antigravity";
}

function generateLinuxLauncherDesktop({
  targetExe = "antigravity",
  iconPath = "obsidian-prism",
  version = resolveDefaultPluginVersion(),
} = {}) {
  const safeIcon = String(iconPath || "obsidian-prism").replace(/[\r\n]+/g, "").trim() || "obsidian-prism";
  const fallbackVer = resolveDefaultPluginVersion();
  const safeVersion = String(version || fallbackVer).replace(/[\r\n]+/g, "").trim() || fallbackVer;
  const execToken = formatDesktopExecArg(targetExe);
  return [
    "[Desktop Entry]",
    "Version=1.0",
    "Type=Application",
    "Name=Antigravity Prism",
    "GenericName=Antigravity (Obsidian Prism)",
    "Comment=Launch Antigravity with Obsidian Prism optical bridge (--remote-debugging-port=0)",
    `Exec=${execToken} --remote-debugging-port=0 %U`,
    `Icon=${safeIcon}`,
    "Terminal=false",
    "Categories=Development;IDE;",
    "StartupNotify=true",
    "StartupWMClass=antigravity",
    "X-ObsidianPrism-Managed=true",
    `X-ObsidianPrism-Version=${safeVersion}`,
    "",
  ].join("\n");
}

function isManagedLinuxLauncherDesktop(desktopPath) {
  if (!desktopPath) return false;
  try {
    const st = fs.lstatSync(desktopPath);
    if (st.isSymbolicLink() || !st.isFile()) return false;
    const content = fs.readFileSync(desktopPath, "utf8");
    return /^\s*X-ObsidianPrism-Managed\s*=\s*true\s*$/im.test(content);
  } catch (err) {
    diagSwallow("linux-launcher-check-managed", err, { desktopPath });
    return false;
  }
}

function createLinuxLosslessLauncher(opts = {}) {
  const plat = opts.platformOverride || process.platform;
  if (plat !== "linux") {
    return { supported: false, created: false, desktopPath: null, appPath: null, iconPath: null, skippedReason: "non-linux" };
  }
  const appsDir = getDefaultLinuxLauncherDir(opts);
  const desktopPath = path.join(appsDir, LINUX_LAUNCHER_DESKTOP_NAME);
  const iconFilePath = getLinuxLauncherIconPath(opts);
  const iconDir = path.dirname(iconFilePath);
  const stopRoot = opts.stopRoot || opts.homeDir || null;

  assertNoSymbolicLinkInChain(appsDir, stopRoot, "Linux applications directory");
  const existingStat = assertNotSymbolicLink(desktopPath, "Linux launcher .desktop");
  const existedBefore = Boolean(existingStat);
  if (existingStat) {
    if (!existingStat.isFile() || !isManagedLinuxLauncherDesktop(desktopPath)) {
      throw new Error(`Refusing to overwrite unmanaged Linux desktop launcher: ${desktopPath}`);
    }
  }

  let version = opts.version || "";
  if (!version) {
    version = resolveDefaultPluginVersion(opts.sourceDir || ROOT_DIR);
  }

  let iconWritten = false;
  let iconRef = "obsidian-prism";
  try {
    assertNoSymbolicLinkInChain(iconDir, stopRoot, "Linux icons directory");
    assertNotSymbolicLink(iconFilePath, "Linux launcher icon");
    fs.mkdirSync(iconDir, { recursive: true });
    const iconBuf = Buffer.isBuffer(opts.iconBuffer) ? opts.iconBuffer : renderPrismIconPng(256);
    atomicWriteFileSync(iconFilePath, iconBuf, { encoding: null, mode: 0o644 });
    iconWritten = true;
    iconRef = iconFilePath;
  } catch (err) {
    if (err && /symbolic link/i.test(err.message)) throw err;
    diagSwallow("linux-launcher-write-icon", err, { iconFilePath });
  }

  fs.mkdirSync(appsDir, { recursive: true });
  assertNoSymbolicLinkInChain(appsDir, stopRoot, "Linux applications directory");
  const targetExe = resolveLinuxLauncherTargetExe(opts);
  const desktopContent = generateLinuxLauncherDesktop({ targetExe, iconPath: iconRef, version });
  atomicWriteFileSync(desktopPath, desktopContent, { encoding: "utf8", mode: 0o644 });

  return {
    supported: true,
    created: true,
    updated: existedBefore,
    managed: true,
    desktopPath,
    appPath: desktopPath,
    iconPath: iconWritten ? iconFilePath : null,
    iconWritten,
    targetExe,
  };
}

function removeLinuxLosslessLauncher(opts = {}) {
  const plat = opts.platformOverride || process.platform;
  if (plat !== "linux") {
    return { supported: false, removed: false, refused: false, desktopPath: null, appPath: null, skippedReason: "non-linux" };
  }
  const appsDir = getDefaultLinuxLauncherDir(opts);
  const desktopPath = path.join(appsDir, LINUX_LAUNCHER_DESKTOP_NAME);
  const iconFilePath = getLinuxLauncherIconPath(opts);
  const stopRoot = opts.stopRoot || opts.homeDir || null;

  let desktopStat = null;
  try {
    desktopStat = fs.lstatSync(desktopPath);
  } catch (err) {
    if (err && err.code === "ENOENT") {
      return { supported: true, removed: false, refused: false, desktopPath, appPath: desktopPath, skippedReason: "not-found" };
    }
    diagSwallow("linux-launcher-remove-lstat", err, { desktopPath });
    return { supported: true, removed: false, refused: true, reason: "stat-error", desktopPath, appPath: desktopPath };
  }

  try {
    assertNoSymbolicLinkInChain(appsDir, stopRoot, "Linux applications directory");
  } catch (err) {
    diagSwallow("linux-launcher-remove-symlink-chain", err, { appsDir });
    return { supported: true, removed: false, refused: true, reason: "symlink", desktopPath, appPath: desktopPath };
  }
  if (desktopStat.isSymbolicLink()) {
    return { supported: true, removed: false, refused: true, reason: "symlink", desktopPath, appPath: desktopPath };
  }
  if (!isManagedLinuxLauncherDesktop(desktopPath)) {
    return { supported: true, removed: false, refused: true, reason: "unmanaged-desktop", desktopPath, appPath: desktopPath };
  }

  fs.unlinkSync(desktopPath);
  let iconRemoved = false;
  try {
    assertNoSymbolicLinkInChain(path.dirname(iconFilePath), stopRoot, "Linux icons directory");
    if (safeUnlinkNoSymlink(iconFilePath, "Linux launcher icon")) {
      iconRemoved = true;
    }
  } catch (err) {
    diagSwallow("linux-launcher-remove-icon", err, { iconFilePath });
  }

  return {
    supported: true,
    removed: !fs.existsSync(desktopPath),
    iconRemoved,
    refused: false,
    desktopPath,
    appPath: desktopPath,
  };
}

module.exports = {
  LINUX_LAUNCHER_DESKTOP_NAME,
  LINUX_LAUNCHER_ICON_NAME,
  renderPrismIconPng,
  getDefaultLinuxXdgDataHome,
  getDefaultLinuxLauncherDir,
  getLinuxLauncherDesktopPath,
  getLinuxLauncherIconPath,
  formatDesktopExecArg,
  resolveLinuxLauncherTargetExe,
  generateLinuxLauncherDesktop,
  isManagedLinuxLauncherDesktop,
  createLinuxLosslessLauncher,
  removeLinuxLosslessLauncher,
};
