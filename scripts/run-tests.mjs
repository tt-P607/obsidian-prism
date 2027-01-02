#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const ROOT = path.resolve(import.meta.dirname, '..');

// Heavy integration / installer-build / long-timer suites skipped in --fast local dev loop
// and isolated into serial Stage 2 in full `npm test` and CI runs.
export const SLOW_INTEGRATION_TESTS = new Set([
  'auto-update.test.mjs',
  'borealis-transitions.test.mjs',
  'bundle.test.mjs',
  'inline-diff-rpc.test.mjs',
  'install-manifest-atomic.test.mjs',
  'installer.test.mjs',
  'macos-installer.test.mjs',
  'omni-server.test.mjs',
  'prompt-suggester.test.mjs',
  'security-daemon.test.mjs',
  'theme-decoupling-and-interop.test.mjs',
  'theme-pack.test.mjs',
  'uninstall-and-storage.test.mjs',
  'v107-beta2-thought-proxy.test.mjs',
  'v107-beta3-installer-hardening.test.mjs',
  'v107-beta3-update-resilience.test.mjs',
  'v107-wave3-daemon-perf.test.mjs',
  'v108-ls-memory-guard.test.mjs',
  'vendor-coexist.test.mjs',
]);

// Timing- / event-loop- / CPU-jitter-sensitive suites isolated into serial Stage 2
// so parallel compiler or bundler workloads never starve millisecond-level assertions.
export const TIMING_SENSITIVE_TESTS = new Set([
  'host-i18n.test.mjs',
  'model-selector-resilience.test.mjs',
  'motion-icons.test.mjs',
  'r2-coldstart-and-v8-pool.test.mjs',
  'telemetry-compact-refresh.test.mjs',
  'thought-and-settings.test.mjs',
  'v107-bundle-cache.test.mjs',
]);

function collectTests(dir, filterFn = () => true) {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isFile() && d.name.endsWith('.test.mjs') && filterFn(d.name))
    .map((d) => path.relative(ROOT, path.join(dir, d.name)))
    .sort();
}

export function resolveStage1Concurrency({ platform = process.platform, arch = process.arch, cpus } = {}) {
  const count = Number.isFinite(cpus)
    ? cpus
    : (typeof os.availableParallelism === 'function' ? os.availableParallelism() : 4);
  const cap = platform === 'darwin' && arch === 'x64' ? 2 : 4;
  return Math.min(cap, Math.max(1, count));
}

export function buildTestPlan(argv = process.argv.slice(2), envOpts = {}) {
  const args = new Set(argv);
  const allMode = args.has('--all');
  const fastMode = !allMode && args.has('--fast');
  const gatesOnly = !allMode && args.has('--gates');
  const skipGates = !allMode && args.has('--no-gates');
  const coverageMode = args.has('--coverage');

  const gateFiles = skipGates ? [] : collectTests(path.join(ROOT, 'test', 'gates'));
  const rootTestFiles = gatesOnly
    ? []
    : collectTests(path.join(ROOT, 'test'), (name) => !fastMode || !SLOW_INTEGRATION_TESTS.has(name));

  const stage1Root = [];
  const stage2Files = [];
  for (const rel of rootTestFiles) {
    const base = path.basename(rel);
    if (SLOW_INTEGRATION_TESTS.has(base) || TIMING_SENSITIVE_TESTS.has(base)) stage2Files.push(rel);
    else stage1Root.push(rel);
  }

  return {
    allMode,
    fastMode,
    gatesOnly,
    skipGates,
    coverageMode,
    stage1Concurrency: resolveStage1Concurrency(envOpts),
    stage1Files: [...gateFiles, ...stage1Root],
    stage2Files,
  };
}

function normalizeLcovPath(rawPath, rootDir) {
  const trimmed = String(rawPath || '').trim();
  if (!trimmed) return '';
  const abs = path.isAbsolute(trimmed) ? trimmed : path.resolve(rootDir, trimmed);
  const rel = path.relative(rootDir, abs).replace(/\\/g, '/');
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return '';
  if (rel.startsWith('test/') || rel.startsWith('node_modules/')) return '';
  return rel;
}

export function mergeLcovFiles(inputPaths, outputPath, rootDir = ROOT) {
  const files = new Map();
  const ensureRec = (sf) => {
    let rec = files.get(sf);
    if (!rec) {
      rec = { fn: new Map(), fnda: new Map(), da: new Map(), brda: new Map() };
      files.set(sf, rec);
    }
    return rec;
  };

  for (const inPath of inputPaths) {
    if (!inPath || !fs.existsSync(inPath)) continue;
    const text = fs.readFileSync(inPath, 'utf8');
    let cur = null;
    const definitions = new Map();
    for (const rawLine of text.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line) continue;
      if (line.startsWith('SF:')) {
        definitions.clear();
        const rel = normalizeLcovPath(line.slice(3), rootDir);
        cur = rel ? ensureRec(rel) : null;
      } else if (line === 'end_of_record') {
        cur = null;
      } else if (!cur) {
        continue;
      } else if (line.startsWith('FN:')) {
        const rest = line.slice(3);
        const comma = rest.indexOf(',');
        if (comma > 0) {
          const ln = Number(rest.slice(0, comma));
          const name = rest.slice(comma + 1);
          // Node emits one FNDA per definition in source order, including
          // repeated names in nested scopes. Keep each occurrence across stages.
          if (!Number.isSafeInteger(ln) || ln < 1 || !name) continue;
          if (!definitions.has(name)) definitions.set(name, { keys: [], next: 0, counts: new Map() });
          const group = definitions.get(name);
          const ordinal = (group.counts.get(ln) || 0) + 1;
          group.counts.set(ln, ordinal);
          const key = JSON.stringify([name, ln, ordinal]);
          group.keys.push(key);
          if (!cur.fn.has(key)) cur.fn.set(key, { name, ln, ordinal });
        }
      } else if (line.startsWith('FNDA:')) {
        const rest = line.slice(5);
        const comma = rest.indexOf(',');
        if (comma > 0) {
          const hits = Number(rest.slice(0, comma)) || 0;
          const name = rest.slice(comma + 1);
          const group = definitions.get(name);
          const key = group?.keys[group.next++];
          if (key) cur.fnda.set(key, (cur.fnda.get(key) || 0) + hits);
        }
      } else if (line.startsWith('DA:')) {
        const parts = line.slice(3).split(',');
        const ln = Number(parts[0]);
        const hits = Number(parts[1]) || 0;
        if (Number.isFinite(ln)) cur.da.set(ln, (cur.da.get(ln) || 0) + hits);
      } else if (line.startsWith('BRDA:')) {
        const parts = line.slice(5).split(',');
        if (parts.length >= 4) {
          const key = `${parts[0]},${parts[1]},${parts[2]}`;
          const prev = cur.brda.get(key);
          const val = parts[3] === '-' ? null : (Number(parts[3]) || 0);
          if (val === null) {
            if (prev === undefined) cur.brda.set(key, null);
          } else {
            cur.brda.set(key, (typeof prev === 'number' ? prev : 0) + val);
          }
        }
      }
    }
  }

  let totalLF = 0;
  let totalLH = 0;
  const outLines = [];
  for (const sf of [...files.keys()].sort()) {
    const rec = files.get(sf);
    outLines.push('TN:');
    outLines.push(`SF:${sf}`);
    const names = new Map();
    for (const { name } of rec.fn.values()) names.set(name, (names.get(name) || 0) + 1);
    const functions = [...rec.fn.entries()].sort((a, b) => a[1].ln - b[1].ln || a[1].ordinal - b[1].ordinal);
    const hitsByName = [];
    let fnh = 0;
    for (const [key, { name, ln, ordinal }] of functions) {
      const label = names.get(name) === 1 ? name : name + '@' + ln + '.' + ordinal;
      outLines.push('FN:' + ln + ',' + label);
      const hits = rec.fnda.get(key) || 0;
      if (hits > 0) fnh += 1;
      hitsByName.push('FNDA:' + hits + ',' + label);
    }
    outLines.push(...hitsByName);
    outLines.push(`FNF:${rec.fn.size}`);
    outLines.push(`FNH:${fnh}`);
    let brh = 0;
    for (const [key, val] of rec.brda.entries()) {
      if (typeof val === 'number' && val > 0) brh += 1;
      outLines.push(`BRDA:${key},${val === null ? '-' : val}`);
    }
    outLines.push(`BRF:${rec.brda.size}`);
    outLines.push(`BRH:${brh}`);
    let lh = 0;
    for (const [ln, hits] of [...rec.da.entries()].sort((a, b) => a[0] - b[0])) {
      if (hits > 0) lh += 1;
      outLines.push(`DA:${ln},${hits}`);
    }
    totalLF += rec.da.size;
    totalLH += lh;
    outLines.push(`LF:${rec.da.size}`);
    outLines.push(`LH:${lh}`);
    outLines.push('end_of_record');
  }

  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, `${outLines.join('\n')}${outLines.length ? '\n' : ''}`, 'utf8');
  return { fileCount: files.size, totalLF, totalLH };
}

function runStage(files, concurrency, lcovOutPath = '') {
  if (files.length === 0) return 0;
  const nodeArgs = ['--max-old-space-size=1536', '--test', `--test-concurrency=${concurrency}`];
  if (lcovOutPath) {
    fs.mkdirSync(path.dirname(lcovOutPath), { recursive: true });
    nodeArgs.push(
      '--experimental-test-coverage',
      '--test-reporter=spec',
      '--test-reporter-destination=stdout',
      '--test-reporter=lcov',
      `--test-reporter-destination=${lcovOutPath}`
    );
  }
  nodeArgs.push(...files);
  const res = spawnSync(process.execPath, nodeArgs, {
    cwd: ROOT,
    stdio: 'inherit',
  });
  return res.status ?? 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const argv = process.argv.slice(2);
  const plan = buildTestPlan(argv);
  if (plan.stage1Files.length === 0 && plan.stage2Files.length === 0) {
    console.error('No test files matched.');
    process.exit(1);
  }
  if (argv.includes('--plan')) {
    console.log(JSON.stringify(plan, null, 2));
    process.exit(0);
  }

  const covDir = path.join(ROOT, 'coverage');
  const s1Lcov = plan.coverageMode && plan.stage1Files.length > 0 ? path.join(covDir, 'lcov-stage1.info') : '';
  const s2Lcov = plan.coverageMode && plan.stage2Files.length > 0 ? path.join(covDir, 'lcov-stage2.info') : '';

  const s1 = runStage(plan.stage1Files, plan.stage1Concurrency, s1Lcov);
  if (s1 !== 0) process.exit(s1);

  const s2 = runStage(plan.stage2Files, 1, s2Lcov);
  if (plan.coverageMode) {
    const mergedPath = path.join(covDir, 'lcov.info');
    const summary = mergeLcovFiles([s1Lcov, s2Lcov].filter(Boolean), mergedPath, ROOT);
    for (const tmp of [s1Lcov, s2Lcov]) {
      if (tmp && fs.existsSync(tmp)) {
        try { fs.unlinkSync(tmp); } catch {}
      }
    }
    const pct = summary.totalLF > 0 ? ((100 * summary.totalLH) / summary.totalLF).toFixed(1) : '0.0';
    console.log(`[coverage] Wrote coverage/lcov.info (${summary.fileCount} files, ${summary.totalLH}/${summary.totalLF} lines = ${pct}%)`);
  }
  process.exit(s2);
}
