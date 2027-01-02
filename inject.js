// Inject Obsidian Prism into Antigravity windows over CDP (--watch for daemon hot-reload).
'use strict';

const fs = require('fs');
const path = require('path');
let activeCdpMod = require('./cdp');
const getCdpMod = () => activeCdpMod;
const {
  serializeJsonForEval,
  applyRuntimeChannelsOnce,
} = require(path.join(__dirname, 'src', 'cdp', 'inject-broadcast-helpers.cjs'));
const {
  createFastConfigRefreshBroadcasterFactory,
  createInjectOnceFactory,
} = require(path.join(__dirname, 'src', 'cdp', 'cli-fast-refresh.cjs'));

const WATCH = process.argv.includes('--watch');
const LOG_FILE = path.join(__dirname, 'watch.log');
const NO_REPO_CACHE = !!process?.env?.NODE_TEST_CONTEXT || !!fs?.existsSync?.(path.join(__dirname, '.git'));
const PERIODIC_PICKER_CACHE_OPTS = Object.freeze(
  NO_REPO_CACHE ? { noDiskCache: true } : { cachePath: path.join(__dirname, '.bundle-cache.json') }
);

const SECRET_TOKEN_RE =
  /(sk-[A-Za-z0-9_\-]{6,}|AIza[A-Za-z0-9_\-]{12,}|xai-[A-Za-z0-9_\-]{8,}|ghp_[A-Za-z0-9]{12,}|github_pat_[A-Za-z0-9_]{12,}|Bearer\s+[A-Za-z0-9._\-]{8,})/gi;
const URL_SECRET_QUERY_RE = /([?&](?:token|auth|signature|key|secret)=)[^&\s#"']+/gi;

function sanitizeSecretText(t) {
  let o = String(t || '')
    .replace(/https?:\/\/[^/\s:@]+:[^/\s@]+@/gi, 'https://***@')
    .replace(URL_SECRET_QUERY_RE, '$1<REDACTED>')
    .replace(SECRET_TOKEN_RE, '***REDACTED***');
  const h = String(process.env?.USERPROFILE || process.env?.HOME || '').replace(/[\\/]+$/, '');
  if (h.length > 3) {
    o = o.replace(
      new RegExp(
        [...new Set([h.replace(/\//g, '\\'), h.replace(/\\/g, '/')])].map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'),
        process.platform === 'win32' ? 'gi' : 'g'
      ),
      '<USER_HOME>'
    );
  }
  return o;
}

function log(...a) {
  const l = sanitizeSecretText(a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' '));
  console.log(l);
  if (WATCH) {
    try {
      fs.appendFileSync(LOG_FILE, `[${new Date().toISOString()}] ${l}\n`, { encoding: 'utf8', mode: 0o600 });
    } catch {}
  }
}

const shortTitle = (p) => {
  const t = sanitizeSecretText(p.title || p.url || '');
  return t.length > 60 ? t.slice(0, 57) + '...' : t;
};

// 大载荷（>4 KiB）改走 V8 C++ JSON.parse 快速路径，避免渲染器主线程编译巨型对象字面量
const formatJsonArgForEval = (v) => {
  const safeJson = serializeJsonForEval(v);
  return safeJson.length > 4096 ? `JSON.parse(${serializeJsonForEval(safeJson)})` : safeJson;
};

function updateConfigBatch(entriesObj, cdpOverride = null) {
  const curCdp = cdpOverride || getCdpMod();
  if (!entriesObj || typeof entriesObj !== 'object' || Array.isArray(entriesObj)) return false;
  const patch = {};
  let count = 0;
  for (const [k, v] of Object.entries(entriesObj)) {
    if (curCdp.validateConfigEntry(k, v)) {
      patch[k] = v;
      count += 1;
    }
  }
  if (count === 0) return false;
  const reconciledPatch = typeof curCdp.reconcileConfigAliases === 'function' ? curCdp.reconcileConfigAliases(patch) : patch;
  const current = curCdp.readConfig();
  if (Object.prototype.hasOwnProperty.call(reconciledPatch, 'compatSeeded') && reconciledPatch.compatSeeded === true && current?.compatSeeded !== false) {
    return true;
  }
  const next = { ...current, ...reconciledPatch };
  curCdp.writeConfig(next);
  return true;
}

function updateConfigSetting(key, value, cdpOverride = null) {
  return updateConfigBatch({ [key]: value }, cdpOverride);
}

function isAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function acquireLock() {
  const curCdp = getCdpMod();
  try {
    const pid =
      typeof curCdp.readPidFromLockFile === 'function'
        ? curCdp.readPidFromLockFile(curCdp.PID_FILE)
        : parseInt(fs.readFileSync(curCdp.PID_FILE, 'utf8'), 10);
    if (pid && pid !== process.pid && isAlive(pid)) {
      const isDaemon = typeof curCdp.isExpectedDaemonProcess === 'function' ? curCdp.isExpectedDaemonProcess(pid) : true;
      if (isDaemon) {
        console.error(`[!] 守护进程已在运行 (PID ${pid})。如需重启请先运行 remove.js`);
        process.exit(1);
      }
    }
  } catch {}
  fs.writeFileSync(curCdp.PID_FILE, String(process.pid));
  const release = () => {
    const latestCdp = getCdpMod();
    try {
      if (latestCdp.readPidFromLockFile(latestCdp.PID_FILE) === process.pid) {
        fs.unlinkSync(latestCdp.PID_FILE);
      }
    } catch {}
  };
  process.on('exit', release);
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGBREAK']) {
    process.on(sig, () => process.exit(0));
  }
}

const createFastConfigRefreshBroadcaster = (broadcasterOpts, cdpOverride = null) =>
  createFastConfigRefreshBroadcasterFactory(cdpOverride || getCdpMod(), PERIODIC_PICKER_CACHE_OPTS)(broadcasterOpts);
const injectOnce = () =>
  createInjectOnceFactory({ cdpMod: getCdpMod(), periodicCacheOpts: PERIODIC_PICKER_CACHE_OPTS, log, shortTitle })();

async function watch(opts) {
  const { startWatchLoop } =
    opts && typeof opts.loadWatchLoop === 'function'
      ? await opts.loadWatchLoop()
      : await import('./src/daemon/cli-watch-loop.mjs');
  return startWatchLoop({
    rootDir: __dirname,
    cdpMod: getCdpMod(),
    logFile: LOG_FILE,
    isWatchFlag: WATCH,
    periodicCacheOpts: PERIODIC_PICKER_CACHE_OPTS,
    acquireLock,
    log,
    shortTitle,
    sanitizeSecretText,
    formatJsonArgForEval,
    updateConfigBatch,
    updateConfigSetting,
    createFastConfigRefreshBroadcaster,
    onCdpReloaded: (freshCdp) => {
      activeCdpMod = freshCdp;
    },
    fsImpl: fs,
    processObj: process,
    setIntervalFn: setInterval,
    setTimeoutFn: setTimeout,
    clearTimeoutFn: clearTimeout,
    cdpRequire: require,
  });
}

module.exports = {
  injectOnce,
  watch,
  updateConfigBatch,
  updateConfigSetting,
  _applyRuntimeChannelsOnce: applyRuntimeChannelsOnce,
  _createFastConfigRefreshBroadcaster: createFastConfigRefreshBroadcaster,
};

if (require.main === module) {
  (WATCH ? watch() : injectOnce()).catch((err) => {
    console.error(`[✗] ${err.message}`);
    process.exit(1);
  });
}
