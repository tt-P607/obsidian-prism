#!/usr/bin/env node
// Stage 8 dev-only reproducible performance & structural baseline comparison tool (§10.3).
// Zero runtime dependencies, zero network calls, zero private user paths, never touches real user dirs.
// Explicitly distinguishes simulated Node structural/micro evidence from 300Hz hardware acceptance.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { buildAllChannels, isEsbuildAvailable } from './build-channels.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_ROOT = path.resolve(__dirname, '..');
const require = createRequire(import.meta.url);

export const DEVICE_ACCEPTANCE_BOUNDARY = 'simulated-node-not-300hz-hardware';
const PRIVATE_PATH_RE = /(?:[A-Z]:[\\/]Users[\\/]|\/(?:home|Users)\/)[\w.-]+[\\/]/i;

function roundMs(ms) {
  return Number(Number(ms).toFixed(3));
}

export function computePercentiles(samples) {
  const arr = [...samples].filter((n) => Number.isFinite(n)).sort((a, b) => a - b);
  if (arr.length === 0) {
    return { count: 0, minMs: 0, p50Ms: 0, p95Ms: 0, p99Ms: 0, maxMs: 0, meanMs: 0, totalMs: 0 };
  }
  const pick = (p) => {
    const idx = Math.min(arr.length - 1, Math.max(0, Math.ceil((p / 100) * arr.length) - 1));
    return roundMs(arr[idx]);
  };
  const total = arr.reduce((acc, v) => acc + v, 0);
  return {
    count: arr.length,
    minMs: roundMs(arr[0]),
    p50Ms: pick(50),
    p95Ms: pick(95),
    p99Ms: pick(99),
    maxMs: roundMs(arr[arr.length - 1]),
    meanMs: roundMs(total / arr.length),
    totalMs: roundMs(total),
  };
}

function readGitMeta(rootDir) {
  const runGit = (args) => {
    try {
      return execFileSync('git', ['--no-optional-locks', ...args], {
        cwd: rootDir,
        encoding: 'utf8',
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'ignore'],
      }).trim();
    } catch {
      return '';
    }
  };
  const head = runGit(['rev-parse', 'HEAD']);
  const branch = runGit(['branch', '--show-current']) || 'detached';
  const statusRaw = runGit(['status', '--porcelain']);
  const dirtyCount = statusRaw ? statusRaw.split(/\r?\n/).filter(Boolean).length : 0;
  return {
    available: Boolean(head),
    branch,
    headShort: head ? head.slice(0, 8) : 'unknown',
    dirtyCount,
  };
}

function summarizeTrack(buildResult) {
  if (!buildResult) return null;
  const { manifest } = buildResult;
  const ch1 = manifest.channels.find((c) => c.id === 'ch1');
  return {
    compiler: manifest.compiler,
    esbuildVersion: manifest.esbuildVersion,
    channelCount: manifest.channelCount,
    ch1Bytes: ch1 ? ch1.bytes : 0,
    ch1BudgetBytes: ch1 ? ch1.budgetBytes : 512000,
    ch1HeadroomBytes: ch1 ? ch1.headroomBytes : 0,
    ch1UsagePct: ch1 ? ch1.usagePct : 0,
    totalBytes: manifest.totals.precompiledBytes,
    legacyBytes: manifest.totals.legacyBytes,
    savedBytes: manifest.totals.savedBytes,
    savedPct: manifest.totals.savedPct,
    overBudgetCount: manifest.totals.overBudgetCount,
    softWarnCount: manifest.totals.softWarnCount,
    softWarnChannels: manifest.totals.softWarnChannels,
    timingsMs: manifest.timingsMs,
    channels: manifest.channels.map((c) => ({
      id: c.id,
      channelNumber: c.channelNumber,
      bytes: c.bytes,
      budgetBytes: c.budgetBytes,
      headroomBytes: c.headroomBytes,
      usagePct: c.usagePct,
      withinBudget: c.withinBudget,
    })),
  };
}

function createAllEnabledConfig(cdp) {
  return {
    ...cdp.DEFAULT_CONFIG,
    language: 'zh-CN',
    perfModeExplicit: true,
    themeId: 'classic',
    omniModule: 'on',
    sidebarStudio: 'on',
    hostLocalization: 'on',
    thoughtTranslate: 'ai',
    periodicModelPicker: 'on',
    mascot: 'crab',
    homeLayout: 'studio',
    telemetryModule: 'auto',
    effortSliderModule: 'on',
    contextMenu: true,
    sidebarNavFold: true,
    projectPartitions: 'on',
    userBubbleStyle: 'prism',
    permissionIconTone: 'duotone',
    scrollBottomMotion: 'on',
    sidebarRestyle: true,
    sidePanelVerticalTabs: 'on',
    customCss: 'on',
    promptEnhancer: 'on',
    contextGuard: 'on',
    composerDrafts: 'on',
    hostPerf: 'on',
    codexFlow: 'on',
    sideStage: 'on',
    nativeSkin: 'on',
    convReorder: 'on',
    holidaySnow: 'on',
  };
}

function measureDiskCacheComparison(rootDir) {
  const cdpPath = path.join(rootDir, 'cdp.js');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-perf-cache-'));
  try {
    // Load a fresh cdp facade so in-memory caches start strictly cold.
    delete require.cache[require.resolve(cdpPath)];
    const cdp = require(cdpPath);
    const cfg = createAllEnabledConfig(cdp);
    const cachePath = path.join(tmpDir, '.bundle-cache');
    const buildOpts = { cachePath, sharded: true };
    const sampleChannelIds = ['sidebar', 'prismDock'];

    cdp.resetBundleCacheStats();
    const tCold0 = performance.now();
    const coldCh1 = cdp.buildInjectExpression(cfg, buildOpts);
    const coldSecondary = sampleChannelIds.map((id) => String(cdp.findChannel(id)._buildForReport(cfg, buildOpts) || ''));
    cdp.flushPendingBundleCache();
    const coldMs = performance.now() - tCold0;
    const coldStats = cdp.getBundleCacheStats();

    // Reload a fresh cdp instance pointing at the same isolated temp cache to measure true warm disk hits.
    delete require.cache[require.resolve(cdpPath)];
    const cdpWarm = require(cdpPath);
    cdpWarm.resetBundleCacheStats();
    const tWarm0 = performance.now();
    const warmCh1 = cdpWarm.buildInjectExpression(cfg, buildOpts);
    const warmSecondary = sampleChannelIds.map((id) =>
      String(cdpWarm.findChannel(id)._buildForReport(cfg, buildOpts) || '')
    );
    const warmMs = performance.now() - tWarm0;
    const warmStats = cdpWarm.getBundleCacheStats();

    const secondaryIdentical = coldSecondary.every((expr, idx) => expr === warmSecondary[idx] && expr.length > 0);
    return {
      isolatedTempCache: true,
      channelsMeasured: ['ch1', ...sampleChannelIds],
      coldCompileMs: roundMs(coldMs),
      warmDiskHitMs: roundMs(warmMs),
      speedupRatio: warmMs > 0 ? Number((coldMs / warmMs).toFixed(2)) : null,
      ch1Bytes: Buffer.byteLength(coldCh1, 'utf8'),
      byteIdentical: coldCh1 === warmCh1 && secondaryIdentical,
      coldStats: {
        diskMisses: coldStats.diskMisses,
        diskWrites: coldStats.diskWrites,
        channelDiskMisses: coldStats.channelDiskMisses,
        channelCompileRuns: coldStats.channelCompileRuns,
        lastOutcome: coldStats.lastOutcome,
      },
      warmStats: {
        diskHits: warmStats.diskHits,
        diskMisses: warmStats.diskMisses,
        channelDiskHits: warmStats.channelDiskHits,
        channelDiskMisses: warmStats.channelDiskMisses,
        channelCompileRuns: warmStats.channelCompileRuns,
        lastOutcome: warmStats.lastOutcome,
      },
    };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

function createSimulatedDomHarness() {
  const liveMOs = new Set();
  const liveROs = new Set();
  const liveIOs = new Set();
  const activeTimers = new Map();
  const activeRafs = new Map();
  const winListeners = new Map();
  const docListeners = new Map();
  const elListeners = new Map();
  let timerSeq = 1;
  let rafSeq = 1;

  const trackAdd = (map, type, fn) => {
    let set = map.get(type);
    if (!set) {
      set = new Set();
      map.set(type, set);
    }
    set.add(fn);
  };
  const trackRemove = (map, type, fn) => {
    const set = map.get(type);
    if (!set) return;
    set.delete(fn);
    if (!set.size) map.delete(type);
  };
  const countListeners = (map) => {
    let total = 0;
    for (const set of map.values()) total += set.size;
    return total;
  };

  class SimMO {
    constructor(cb) {
      this.cb = cb;
    }
    observe() {
      liveMOs.add(this);
    }
    disconnect() {
      liveMOs.delete(this);
    }
    takeRecords() {
      return [];
    }
    trigger(records) {
      this.cb(records, this);
    }
  }
  class SimRO {
    constructor(cb) {
      this.cb = cb;
      this.observed = new Set();
    }
    observe(el) {
      this.observed.add(el);
      liveROs.add(this);
    }
    unobserve(el) {
      this.observed.delete(el);
      if (!this.observed.size) liveROs.delete(this);
    }
    disconnect() {
      this.observed.clear();
      liveROs.delete(this);
    }
    trigger(entries) {
      this.cb(entries, this);
    }
  }
  class SimIO {
    constructor(cb) {
      this.cb = cb;
      this.observed = new Set();
    }
    observe(el) {
      this.observed.add(el);
      liveIOs.add(this);
    }
    unobserve(el) {
      this.observed.delete(el);
      if (!this.observed.size) liveIOs.delete(this);
    }
    disconnect() {
      this.observed.clear();
      liveIOs.delete(this);
    }
    trigger(entries) {
      this.cb(entries, this);
    }
  }

  let elId = 0;
  const makeEl = (tag) => {
    const attrs = new Map();
    const id = ++elId;
    return {
      tagName: String(tag || 'div').toUpperCase(),
      nodeType: 1,
      isConnected: true,
      dataset: {},
      style: {},
      className: '',
      parentElement: null,
      parentNode: null,
      setAttribute(k, v) {
        attrs.set(k, String(v));
      },
      getAttribute(k) {
        return attrs.get(k) ?? null;
      },
      hasAttribute(k) {
        return attrs.has(k);
      },
      removeAttribute(k) {
        attrs.delete(k);
      },
      addEventListener(type, fn) {
        trackAdd(elListeners, `${type}:${id}`, fn);
      },
      removeEventListener(type, fn) {
        trackRemove(elListeners, `${type}:${id}`, fn);
      },
    };
  };

  const html = makeEl('html');
  const body = makeEl('body');
  const doc = {
    documentElement: html,
    body,
    addEventListener: (type, fn) => trackAdd(docListeners, type, fn),
    removeEventListener: (type, fn) => trackRemove(docListeners, type, fn),
  };
  const win = {
    document: doc,
    MutationObserver: SimMO,
    ResizeObserver: SimRO,
    IntersectionObserver: SimIO,
    CustomEvent: class CustomEvent {
      constructor(type, init) {
        this.type = type;
        this.detail = init?.detail;
      }
    },
    addEventListener: (type, fn) => trackAdd(winListeners, type, fn),
    removeEventListener: (type, fn) => trackRemove(winListeners, type, fn),
    dispatchEvent() {},
    requestAnimationFrame(fn) {
      const id = rafSeq++;
      activeRafs.set(id, fn);
      return id;
    },
    cancelAnimationFrame(id) {
      activeRafs.delete(id);
    },
    setTimeout(fn, ms) {
      const id = timerSeq++;
      activeTimers.set(id, { fn, ms });
      return id;
    },
    clearTimeout(id) {
      activeTimers.delete(id);
    },
  };
  doc.defaultView = win;

  return {
    win,
    doc,
    html,
    body,
    makeEl,
    liveMOs,
    liveROs,
    liveIOs,
    activeTimers,
    activeRafs,
    countWinListeners: () => countListeners(winListeners),
    countDocListeners: () => countListeners(docListeners),
    countElListeners: () => countListeners(elListeners),
  };
}

function measureDomBusCharacterData(rootDir, batches = 1000) {
  const domBus = require(path.join(rootDir, 'src', 'runtime', 'dom-bus.js'));
  const env = createSimulatedDomHarness();
  const bus = domBus.createInstance(env.doc, env.win);
  bus.attach(env.doc, env.win);

  let charCalls = 0;
  let childListCalls = 0;
  bus.subscribe('perf-char', () => {
    charCalls += 1;
  }, { characterData: true, subtree: true, immediate: true });
  bus.subscribe('perf-child', () => {
    childListCalls += 1;
  }, { childList: true, subtree: true, immediate: true });

  const textNode = { nodeType: 3, parentElement: env.body, data: 'token' };
  const activeMos = [...env.liveMOs];
  const samples = new Array(batches);

  // Warm up V8 JIT inline caches with 20 batches before sampling.
  for (let w = 0; w < 20; w += 1) {
    for (const mo of activeMos) {
      mo.trigger([{ type: 'characterData', target: textNode, addedNodes: [], removedNodes: [] }]);
    }
  }
  charCalls = 0;
  childListCalls = 0;

  for (let i = 0; i < batches; i += 1) {
    const t0 = performance.now();
    for (const mo of activeMos) {
      mo.trigger([{ type: 'characterData', target: textNode, addedNodes: [], removedNodes: [] }]);
    }
    samples[i] = performance.now() - t0;
  }

  bus.dispose(env.doc, env.win);
  const stats = computePercentiles(samples);
  return {
    batches,
    deliveredCount: charCalls,
    nonMatchingChildListCalls: childListCalls,
    hardThresholdEnforced: false,
    ...stats,
  };
}

function measureLifecycleLeakAudit100x(rootDir, cycles = 100) {
  const domBus = require(path.join(rootDir, 'src', 'runtime', 'dom-bus.js'));
  const env = createSimulatedDomHarness();
  const realSetTimeout = globalThis.setTimeout;
  const realClearTimeout = globalThis.clearTimeout;
  const globalTimers = new Set();

  globalThis.setTimeout = (fn, ms, ...args) => {
    const id = realSetTimeout(() => {
      globalTimers.delete(id);
      fn(...args);
    }, ms);
    globalTimers.add(id);
    return id;
  };
  globalThis.clearTimeout = (id) => {
    globalTimers.delete(id);
    return realClearTimeout(id);
  };

  const t0 = performance.now();
  try {
    for (let i = 0; i < cycles; i += 1) {
      const bus = domBus.createInstance(env.doc, env.win);
      bus.attach(env.doc, env.win);
      const elA = env.makeEl('div');
      const elB = env.makeEl('div');
      bus.subscribe(`sub-${i}`, () => {}, { childList: true, subtree: true, immediate: true });
      bus.observeSize(elA, () => {});
      bus.observeVisibility(elB, () => {}, { doc: env.doc });
      bus.applyPerformanceMode(i % 2 === 0 ? 'performance' : 'quality', env.doc, env.win);
      bus.setStreaming(true);
      bus.beginRouteTransition(150);
      bus.setDragResizing(true);
      bus.bumpScrollBusy(100);
      bus.measure(`m-${i}`, () => {});
      bus.mutate(`w-${i}`, () => {});
      bus.scheduleTask(`t-${i}`, () => {}, { priority: 'background' });
      for (const mo of [...env.liveMOs]) {
        mo.trigger([{ type: 'childList', target: env.body, addedNodes: [elA], removedNodes: [] }]);
      }
      bus.flushNow();
      bus.dispose(env.doc, env.win);
      bus.dispose(env.doc, env.win);
    }

    const residual = {
      leakedMutationObservers: env.liveMOs.size,
      leakedResizeObservers: env.liveROs.size,
      leakedIntersectionObservers: env.liveIOs.size,
      leakedWindowListeners: env.countWinListeners(),
      leakedDocumentListeners: env.countDocListeners(),
      leakedElementListeners: env.countElListeners(),
      leakedRafCallbacks: env.activeRafs.size,
      leakedTimers: globalTimers.size + env.activeTimers.size,
    };
    const totalResidualDelta = Object.values(residual).reduce((sum, v) => sum + v, 0);
    return {
      cycles,
      durationMs: roundMs(performance.now() - t0),
      ...residual,
      totalResidualDelta,
      passed: totalResidualDelta === 0,
    };
  } finally {
    for (const id of globalTimers) realClearTimeout(id);
    globalThis.setTimeout = realSetTimeout;
    globalThis.clearTimeout = realClearTimeout;
  }
}

export function computePerfDiff(current, prev) {
  if (!prev || typeof prev !== 'object') return null;
  const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const delta = (a, b) => (num(a) !== null && num(b) !== null ? Number((a - b).toFixed(3)) : null);
  return {
    baselineVersion: prev.meta?.version || 'unknown',
    baselineHead: prev.meta?.git?.headShort || 'unknown',
    ch1NativeBytesDelta: delta(current.channels?.nativeTrack?.ch1Bytes, prev.channels?.nativeTrack?.ch1Bytes),
    ch1EsbuildBytesDelta: delta(current.channels?.esbuildTrack?.ch1Bytes, prev.channels?.esbuildTrack?.ch1Bytes),
    totalNativeBytesDelta: delta(current.channels?.nativeTrack?.totalBytes, prev.channels?.nativeTrack?.totalBytes),
    totalEsbuildBytesDelta: delta(current.channels?.esbuildTrack?.totalBytes, prev.channels?.esbuildTrack?.totalBytes),
    overBudgetNativeDelta: delta(
      current.channels?.nativeTrack?.overBudgetCount,
      prev.channels?.nativeTrack?.overBudgetCount
    ),
    overBudgetEsbuildDelta: delta(
      current.channels?.esbuildTrack?.overBudgetCount,
      prev.channels?.esbuildTrack?.overBudgetCount
    ),
    coldCompileMsDelta: delta(current.diskCache?.coldCompileMs, prev.diskCache?.coldCompileMs),
    warmDiskHitMsDelta: delta(current.diskCache?.warmDiskHitMs, prev.diskCache?.warmDiskHitMs),
    domBusP50MsDelta: delta(current.domBusCharacterData?.p50Ms, prev.domBusCharacterData?.p50Ms),
    domBusP95MsDelta: delta(current.domBusCharacterData?.p95Ms, prev.domBusCharacterData?.p95Ms),
    domBusP99MsDelta: delta(current.domBusCharacterData?.p99Ms, prev.domBusCharacterData?.p99Ms),
    residualLeakDelta: delta(
      current.lifecycleLeakAudit100x?.totalResidualDelta,
      prev.lifecycleLeakAudit100x?.totalResidualDelta
    ),
  };
}

export async function runPerfBaselineCompare({
  rootDir = DEFAULT_ROOT,
  baseline = null,
  batches = 1000,
  cycles = 100,
} = {}) {
  const resolvedRoot = path.resolve(rootDir);
  const pkg = JSON.parse(fs.readFileSync(path.join(resolvedRoot, 'package.json'), 'utf8'));
  const hasEsbuild = isEsbuildAvailable(true);
  const nativeRes = await buildAllChannels({ rootDir: resolvedRoot, useEsbuild: false, write: false });
  const esbuildRes = hasEsbuild
    ? await buildAllChannels({ rootDir: resolvedRoot, useEsbuild: true, write: false })
    : null;
  const diskCache = measureDiskCacheComparison(resolvedRoot);
  const domBusCharacterData = measureDomBusCharacterData(resolvedRoot, batches);
  const lifecycleLeakAudit100x = measureLifecycleLeakAudit100x(resolvedRoot, cycles);

  const report = {
    schemaVersion: 1,
    deviceAcceptanceBoundary: DEVICE_ACCEPTANCE_BOUNDARY,
    acceptanceNote:
      'Simulated Node.js structural, bundle-budget, cache, and lifecycle-leak evidence only; NOT 300Hz physical GPU/OLED frame-time acceptance.',
    meta: {
      generatedAt: new Date().toISOString(),
      version: String(pkg.version || 'unknown'),
      git: readGitMeta(resolvedRoot),
      nodeVersion: process.version,
      platform: process.platform,
      arch: process.arch,
      deviceAcceptanceBoundary: DEVICE_ACCEPTANCE_BOUNDARY,
    },
    channels: {
      channelCount: nativeRes.manifest.channelCount,
      esbuildAvailable: hasEsbuild,
      nativeTrack: summarizeTrack(nativeRes),
      esbuildTrack: summarizeTrack(esbuildRes),
    },
    diskCache,
    domBusCharacterData,
    lifecycleLeakAudit100x,
    baselineDiff: null,
  };
  if (baseline) {
    report.baselineDiff = computePerfDiff(report, baseline);
  }
  return report;
}

export function formatChineseSummary(report) {
  const nat = report.channels.nativeTrack;
  const esb = report.channels.esbuildTrack;
  const dc = report.diskCache;
  const db = report.domBusCharacterData;
  const leak = report.lifecycleLeakAudit100x;
  const lines = [
    `[perf-compare] 版本 ${report.meta.version}@${report.meta.git.headShort} | 验收边界: ${report.deviceAcceptanceBoundary}（模拟 Node 结构与微基准，非 300Hz 真机硬件验收）`,
    `  1) 33 通道双轨包体：`,
    `     - native-fallback: Ch1=${nat.ch1Bytes} B (${nat.ch1UsagePct}%) | 总计=${nat.totalBytes} B | 超预算=${nat.overBudgetCount} | 编译=${nat.timingsMs.total}ms`,
    esb
      ? `     - esbuild+deflateB91@${esb.esbuildVersion}: Ch1=${esb.ch1Bytes} B (${esb.ch1UsagePct}%) | 总计=${esb.totalBytes} B (省 ${esb.savedPct}%) | 超预算=${esb.overBudgetCount} | 编译=${esb.timingsMs.total}ms`
      : '     - esbuild: 不可用（零 node_modules 降级路径）',
    `  2) 磁盘分片缓存（隔离临时目录，ch1+sidebar+prismDock）：冷编译=${dc.coldCompileMs}ms -> 热命中=${dc.warmDiskHitMs}ms（加速 ${dc.speedupRatio ?? 'n/a'}x，diskHits=${dc.warmStats.diskHits}，channelDiskHits=${dc.warmStats.channelDiskHits}，字节一致=${dc.byteIdentical}）`,
    `  3) dom-bus ${db.batches}x characterData 批处理耗时（仅记录分布，无慢机脆性硬阈值）：P50=${db.p50Ms}ms | P95=${db.p95Ms}ms | P99=${db.p99Ms}ms | mean=${db.meanMs}ms | 非匹配触发=${db.nonMatchingChildListCalls}`,
    `  4) ${leak.cycles} 轮挂载/销毁残留审计：净增=${leak.totalResidualDelta}（MO=${leak.leakedMutationObservers}, RO=${leak.leakedResizeObservers}, IO=${leak.leakedIntersectionObservers}, Win=${leak.leakedWindowListeners}, Doc=${leak.leakedDocumentListeners}, El=${leak.leakedElementListeners}, rAF=${leak.leakedRafCallbacks}, Timer=${leak.leakedTimers}）`,
  ];
  if (report.baselineDiff) {
    const d = report.baselineDiff;
    lines.push(
      `  5) 相较基线（${d.baselineVersion}@${d.baselineHead}）：Ch1(native)=${d.ch1NativeBytesDelta} B | Ch1(esbuild)=${d.ch1EsbuildBytesDelta} B | 总计(native)=${d.totalNativeBytesDelta} B | 总计(esbuild)=${d.totalEsbuildBytesDelta} B | 残留变化=${d.residualLeakDelta}`
    );
  }
  return `${lines.join('\n')}\n`;
}

function parseArgs(argv) {
  const opts = {
    rootDir: DEFAULT_ROOT,
    jsonOut: null,
    baselinePath: null,
    quiet: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--json' && argv[i + 1]) {
      opts.jsonOut = path.resolve(argv[++i]);
    } else if (arg === '--baseline' && argv[i + 1]) {
      opts.baselinePath = path.resolve(argv[++i]);
    } else if (arg === '--root' && argv[i + 1]) {
      opts.rootDir = path.resolve(argv[++i]);
    } else if (arg === '--quiet') {
      opts.quiet = true;
    } else {
      throw new Error(`Unknown or incomplete argument: ${arg}`);
    }
  }
  return opts;
}

const isCli =
  process.argv[1] && path.resolve(process.argv[1]).toLowerCase() === path.resolve(__filename).toLowerCase();

if (isCli) {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (err) {
    process.stderr.write(`[perf-compare] ERROR: ${err.message}\n`);
    process.exit(1);
  }

  let baseline = null;
  if (opts.baselinePath) {
    const baseLabel = path.basename(opts.baselinePath);
    if (!fs.existsSync(opts.baselinePath)) {
      process.stderr.write(`[perf-compare] ERROR: Baseline file not found (${baseLabel}).\n`);
      process.exit(1);
    }
    try {
      const parsed = JSON.parse(fs.readFileSync(opts.baselinePath, 'utf8'));
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('Baseline JSON root must be an object');
      }
      baseline = parsed;
    } catch (err) {
      process.stderr.write(`[perf-compare] ERROR: Failed to parse baseline JSON (${baseLabel}): ${err?.message || err}\n`);
      process.exit(1);
    }
  }

  runPerfBaselineCompare({ rootDir: opts.rootDir, baseline })
    .then((report) => {
      const jsonText = `${JSON.stringify(report, null, 2)}\n`;
      if (PRIVATE_PATH_RE.test(jsonText)) {
        process.stderr.write('[perf-compare] ERROR: Refusing to emit report containing private user path.\n');
        process.exit(2);
      }
      if (opts.jsonOut) {
        fs.mkdirSync(path.dirname(opts.jsonOut), { recursive: true });
        fs.writeFileSync(opts.jsonOut, jsonText, 'utf8');
      }
      if (!opts.quiet) {
        process.stdout.write(formatChineseSummary(report));
      }
      const overBudget =
        report.channels.nativeTrack.overBudgetCount > 0 ||
        Boolean(report.channels.esbuildTrack && report.channels.esbuildTrack.overBudgetCount > 0);
      if (overBudget || !report.lifecycleLeakAudit100x.passed || !report.diskCache.byteIdentical) {
        process.exit(1);
      }
    })
    .catch((err) => {
      process.stderr.write(`[perf-compare] ERROR: ${err?.message || err}\n`);
      process.exit(1);
    });
}
