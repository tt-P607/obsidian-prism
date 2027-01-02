import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { builtinModules, createRequire, isBuiltin } from 'node:module';
import { execFileSync } from 'node:child_process';
import { assertCssHygiene } from '../helpers/mini-dom.mjs';

const require = createRequire(import.meta.url);

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const BUILTINS = new Set([...builtinModules, ...builtinModules.map((m) => `node:${m}`)]);
const isNodeBuiltin = (spec) => BUILTINS.has(spec) || (typeof isBuiltin === 'function' && isBuiltin(spec));

function listRepoFiles() {
  try {
    const tracked = execFileSync('git', ['ls-files'], {
      cwd: ROOT,
      encoding: 'utf8',
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const untracked = execFileSync('git', ['ls-files', '--others', '--exclude-standard'], {
      cwd: ROOT,
      encoding: 'utf8',
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    return [...new Set([...tracked.split(/\r?\n/), ...untracked.split(/\r?\n/)])]
      .map((s) => s.trim())
      .filter((s) => s && fs.existsSync(path.join(ROOT, s)))
      .sort();
  } catch {
    const out = [];
    const walk = (dir) => {
      for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
        if (ent.name === '.git' || ent.name === 'node_modules' || ent.name === 'dist') continue;
        const abs = path.join(dir, ent.name);
        if (ent.isDirectory()) walk(abs);
        else if (ent.isFile()) out.push(path.relative(ROOT, abs).replace(/\\/g, '/'));
      }
    };
    walk(ROOT);
    return out.sort();
  }
}

function stripJsComments(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:\\])\/\/[^\n]*/g, '$1');
}

function resolveLocalSpecifier(fromRel, spec) {
  if (!spec || !spec.startsWith('.')) return null;
  const base = path.resolve(path.dirname(path.join(ROOT, fromRel)), spec);
  for (const cand of [
    base,
    `${base}.js`,
    `${base}.mjs`,
    `${base}.cjs`,
    path.join(base, 'index.js'),
    path.join(base, 'index.mjs'),
  ]) {
    if (fs.existsSync(cand) && fs.statSync(cand).isFile()) {
      return path.relative(ROOT, cand).replace(/\\/g, '/');
    }
  }
  return null;
}

// Legacy monolith ratchet (Constitution Law 2 — ADR-015 readability-first governance):
// Structural cohesion is governed by line count (<= 800 lines for new/normal modules; legacy monoliths
// may shrink or stay flat in lines, NEVER grow). Raw-source byte ceilings are strictly generous
// anti-blob/anti-binary guards (128 KiB for normal modules; max(curLines * 160, 131072) on legacy
// non-CSS monoliths; explicit asset cap for static CSS/dictionaries/generated files) so readable
// formatting, descriptive identifiers, and JSDoc are NEVER penalized.
// Compiled/injected CDP payload byte limits remain strictly enforced by Law 4 (bundle-budget.test.mjs).
const NEW_FILE_MAX_LINES = 800;
const NEW_FILE_MAX_BYTES = 131072; // 128 KiB anti-blob ceiling (~160 B/line, never forces hand-golfing)
const LEGACY_READABILITY_BYTES_PER_LINE = 160;
const VERSION_LEN_SLACK_BYTES = 16;
const ANTI_OBFUSCATION_LINE_LEN = 500;
const ANTI_OBFUSCATION_MIN_SEMICOLONS = 4;

// Static dictionaries, stylesheets, embedded asset packs, and codegen outputs are classified separately
// from handwritten business logic so anti-hand-obfuscation checks never misflag pure static data.
const STATIC_ASSET_OR_GENERATED_RE =
  /(?:\.css$|\.g\.(?:cs|swift)$|^i18n-locales\.js$|^vendor\/host-i18n\/|^vendor\/prism-dock\/dock-i18n-|^vendor\/prism-dock\/dock-theme-covers\.js$|^vendor\/sidebar-studio\/modules\/01-assets-and-css\.js$|^vendor\/periodic-picker\/(?:model-catalog|bento-ui)\.js$|^vendor\/periodic-picker\/pbr-grain-assets|^src\/daemon\/dock-human-errors\.mjs$|^sidecars\/daemon\/storage-guard-i18n\.mjs$|^vendor\/thought-translator\/thought-settings-i18n-|^src\/utils\/service-messages-|^src\/runtime\/(?:i18n-ext-|mascot-bond-i18n)|-styles?\.js$|^vendor\/wallpaper\/optics-css|^vendor\/pulse-dashboard\/capsule-skin\.js$|^src\/runtime\/mascot-codex-theme\.js$)/;

const EMBEDDED_CONST_DECL_RE =
  /^(?:export\s+)?(?:const|let|var)\s+[A-Z0-9_]*(?:CSS|STYLE|SVG|HTML|TPL|TEMPLATE|I18N|DICT|STRINGS)\s*=\s*['"`]/;

function stripJsStringBodies(line) {
  let out = '';
  for (let i = 0; i < line.length; ) {
    const ch = line[i];
    if (ch !== "'" && ch !== '"' && ch !== '`') {
      out += ch;
      i += 1;
      continue;
    }
    const q = ch;
    out += q;
    i += 1;
    while (i < line.length) {
      if (line[i] === '\\') {
        i += 2;
        continue;
      }
      if (q === '`' && line[i] === '$' && line[i + 1] === '{') {
        out += '${';
        i += 2;
        for (let depth = 1; i < line.length && depth > 0; i += 1) {
          if (line[i] === '{') depth += 1;
          else if (line[i] === '}') depth -= 1;
          out += line[i];
        }
        continue;
      }
      if (line[i] === q) {
        i += 1;
        break;
      }
      i += 1;
    }
    out += q;
  }
  return out;
}

function isEmbeddedStringOrCssLine(line) {
  const t = line.trim();
  const isNamedConst = EMBEDDED_CONST_DECL_RE.test(t);
  const startsWithQuote = /^['"`]/.test(t);
  if (!isNamedConst && !startsWithQuote) return false;
  const skeleton = stripJsStringBodies(t).trim();
  if (startsWithQuote && !isNamedConst) {
    return /[{:};]/.test(t) && /^(?:''|""|``)(?:\s*\+\s*(?:''|""|``))*\s*[,+;]?$/.test(skeleton);
  }
  const withoutTrailingSemi = skeleton.replace(/;\s*$/, '');
  return (
    withoutTrailingSemi.length <= 240 &&
    !withoutTrailingSemi.includes(';') &&
    !/\b(?:function|class|eval|Function)\b/.test(withoutTrailingSemi)
  );
}

// Pre-ADR-015 legacy business files containing dense single lines (>500 chars & >=4 semicolons).
// Strictly non-growing ratchet: existing entries may only shrink or stay flat; ALL new or
// un-grandfathered non-asset business files must have 0 such hand-compressed lines (rely on esbuild).
const LEGACY_DENSE_LINE_RATCHET = Object.freeze({
  'context-menu-btw.js': 2,
  'sidecars/daemon/storage-guard-ui.mjs': 1,
  'src/cdp/cli-fast-refresh.cjs': 1,
  'src/channels/builder-holiday-snow.cjs': 1,
  'src/channels/builder-visual-accents.cjs': 3,
  'src/channels/builders-addons.cjs': 9,
  'src/channels/builders-ch25.cjs': 1,
  'src/channels/builders-ch26.cjs': 4,
  'src/channels/builders-ch30.cjs': 2,
  'src/channels/builders-mascot-bond.cjs': 2,
  'src/channels/builders-prism-dock.cjs': 1,
  'src/channels/builders-runtime.cjs': 3,
  'src/channels/builders-studio.cjs': 1,
  'src/channels/builders-telemetry.cjs': 1,
  'src/channels/external-telemetry-restore.cjs': 2,
  'src/channels/prism-dock-gallery-bundle.cjs': 1,
  'src/channels/teardown.cjs': 1,
  'src/compat/host-settings-bridge.cjs': 2,
  'src/compiler/css-pack.cjs': 1,
  'src/compiler/pack-deflate-b91.cjs': 1,
  'src/daemon/prism-dock-rpc.mjs': 2,
  'src/daemon/wallpaper-studio-server.mjs': 2,
  'src/runtime/home-studio-expand.js': 1,
  'src/runtime/home-studio-models-chart.js': 1,
  'src/runtime/orch-crystal-panel.js': 1,
  'src/runtime/ripple-worker.js': 5,
  'src/runtime/strict-input-focus.js': 3,
  'vendor/clawd-mascot/rig/02-sprite-atlas.js': 1,
  'vendor/clawd-mascot/rig/07-stage-crabs-and-render.js': 1,
  'vendor/conv-reorder/conv-reorder-client.js': 1,
  'vendor/custom-assets/custom-assets-client.js': 1,
  'vendor/omni-viewer/omni-artifact-polish.js': 4,
  'vendor/omni-viewer/omni-client.js': 2,
  'vendor/omni-viewer/omni-server.mjs': 1,
  'vendor/omni-viewer/workbench-page.mjs': 1,
  'vendor/periodic-picker/host-bridge.js': 2,
  'vendor/periodic-picker/periodic-2d-view.js': 2,
  'vendor/prism-dock/dock-bridges.js': 7,
  'vendor/prism-dock/dock-host-trigger.js': 10,
  'vendor/prism-dock/dock-shell.js': 12,
  'vendor/prism-dock/dock-tab-ai-profiles.js': 3,
  'vendor/prism-dock/dock-tab-ai.js': 6,
  'vendor/prism-dock/dock-tab-appearance.js': 6,
  'vendor/prism-dock/dock-tab-mascot.js': 2,
  'vendor/prism-dock/dock-tab-system-about.js': 1,
  'vendor/prism-dock/dock-tab-system-modules.js': 3,
  'vendor/prism-dock/dock-tab-system.js': 3,
  'vendor/prism-dock/dock-tab-themes.js': 3,
  'vendor/prism-dock/dock-tab-wallpaper-optics.js': 3,
  'vendor/prism-dock/dock-tab-wallpaper.js': 2,
  'vendor/prism-dock/dock-tab-workspace.js': 5,
  'vendor/prism-dock/dock-ui-kit.js': 2,
  'vendor/prism-dock/dock-wp-gallery-filter.js': 2,
  'vendor/prism-dock/dock-wp-gallery.js': 4,
  'vendor/project-partitions/partitions-dnd.js': 2,
  'vendor/project-partitions/partitions-host.js': 1,
  'vendor/pulse-dashboard/sidecars/panel/disk-statistics.mjs': 2,
  'vendor/pulse-dashboard/sidecars/panel/usage.mjs': 2,
  'vendor/sidebar-studio/modules/06-slots-and-chat-chrome.js': 2,
  'vendor/thought-translator/thought-settings-ui.js': 5,
  'vendor/wallpaper/live-scene-worker-src.js': 5,
  'vendor/wallpaper/runtime-curator.js': 1,
});

// Active legacy monoliths (>800 lines) and tightened split-facade ceilings (<=430 lines).
// Deleted ghosts and the 11 files already refactored <=800 lines have been graduated out.
const LEGACY_SIZE_RATCHET = Object.freeze({
  'cdp.js': { maxLines: 300, maxBytes: 15360 },
  'crystal-prism-core.js': { maxLines: 1203, maxBytes: 46570 },
  'dual-mascot-rig.js': { maxLines: 260, maxBytes: 22528 },
  'host-workbench-enhancer.js': { maxLines: 2136, maxBytes: 92160 },
  'i18n-locales.js': { maxLines: 1890, maxBytes: 125941, category: 'i18n-dictionary' },
  'inject.js': { maxLines: 200, maxBytes: 8192 },
  'installer/common/CdpClient.cs': { maxLines: 140, maxBytes: 8192 },
  'installer/macos/Common/CdpClient.swift': { maxLines: 2418, maxBytes: 121111 },
  'installer/macos/Setup/main.swift': { maxLines: 3216, maxBytes: 154603 },
  'installer/macos/Watcher/main.swift': { maxLines: 1556, maxBytes: 73129 },
  'installer/setup/Program.cs': { maxLines: 430, maxBytes: 26624 },
  'installer/watcher/Program.cs': { maxLines: 1843, maxBytes: 99905 },
  'ripple-core.js': { maxLines: 40, maxBytes: 2048 },
  'sidecars/daemon/addon-registry.mjs': { maxLines: 250, maxBytes: 10240 },
  'sidecars/daemon/conversation-archive.mjs': { maxLines: 200, maxBytes: 8192 },
  'sidecars/daemon/main.mjs': { maxLines: 180, maxBytes: 10240 },
  'stream-choreography.js': { maxLines: 1775, maxBytes: 73728 },
  'style.css': { maxLines: 960, maxBytes: 221184, category: 'css-asset' },
  'tools/install-plugin.cjs': { maxLines: 220, maxBytes: 12288 },
  'ui-runtime.js': { maxLines: 250, maxBytes: 10240 },
  'vendor/clawd-mascot/octopath-stage-webgl.js': { maxLines: 1920, maxBytes: 83926 },
  'vendor/effort-slider/upstream-client.js': { maxLines: 2525, maxBytes: 147456 },
  'vendor/host-i18n/host-i18n-runtime.js': { maxLines: 4060, maxBytes: 149504 },
  'vendor/host-i18n/swarm-i18n-runtime.js': { maxLines: 1117, maxBytes: 35924 },
  'vendor/omni-viewer/omni-client.js': { maxLines: 3240, maxBytes: 133430 },
  'vendor/omni-viewer/omni-server.mjs': { maxLines: 1413, maxBytes: 52674 },
  'vendor/omni-viewer/workbench-page.mjs': { maxLines: 2937, maxBytes: 117057 },
  'vendor/periodic-picker/bento-ui.js': { maxLines: 3138, maxBytes: 194699, category: 'ui-catalog' },
  'vendor/periodic-picker/host-bridge.js': { maxLines: 1761, maxBytes: 72885 },
  'vendor/periodic-picker/keyboard-3d-gl.js': { maxLines: 120, maxBytes: 6144 },
  'vendor/periodic-picker/model-catalog.js': { maxLines: 1796, maxBytes: 70612, category: 'i18n-dictionary' },
  'vendor/periodic-picker/oled-cyber-screen.js': { maxLines: 3174, maxBytes: 124737 },
  'vendor/periodic-picker/pbr-grain-assets.js': { maxLines: 120, maxBytes: 4096, category: 'static-asset' },
  'vendor/periodic-picker/periodic-picker.js': { maxLines: 160, maxBytes: 7168 },
  'vendor/prompt-suggester/suggester-client.js': { maxLines: 1409, maxBytes: 53927 },
  'vendor/pulse-dashboard/inline-fallback.js': { maxLines: 1317, maxBytes: 59912 },
  'vendor/pulse-dashboard/sidecars/panel/renderer-rpc-adapter.mjs': { maxLines: 1495, maxBytes: 75285 },
  'vendor/sidebar-studio/sidebar-client.js': { maxLines: 400, maxBytes: 16384 },
  'vendor/sidebar-studio/sidebar-service.mjs': { maxLines: 4294, maxBytes: 168999 },
  'vendor/sidebar-studio/state-machine.mjs': { maxLines: 2896, maxBytes: 104931 },
  'vendor/thought-translator/thought-client.js': { maxLines: 4314, maxBytes: 172032 },
  'vendor/thought-translator/thought-settings-ui.js': { maxLines: 2224, maxBytes: 110194 },
  'vendor/thought-translator/translator-service.mjs': { maxLines: 4453, maxBytes: 176883 },
  'vial-core.js': { maxLines: 1776, maxBytes: 74852 },
  'workbench/app.js': { maxLines: 4832, maxBytes: 224677, category: 'workbench-tool' },
  'workbench/replica.js': { maxLines: 1803, maxBytes: 95421, category: 'workbench-tool' },
  'workbench/server.cjs': { maxLines: 924, maxBytes: 32965, category: 'workbench-tool' },
  'workbench/studio.js': { maxLines: 3175, maxBytes: 136197, category: 'workbench-tool' },
  'workbench/styles/studio-preview.css': { maxLines: 2555, maxBytes: 67388, category: 'css-asset' },
  'workbench/styles/v2-components.css': { maxLines: 4319, maxBytes: 111849, category: 'css-asset' },
  'workbench/styles/workbench-shell.css': { maxLines: 940, maxBytes: 21186, category: 'css-asset' },
});

// Legacy CSS --_* and <=4-char short variables in style.css (Constitution Law 6: strictly non-growing).
const LEGACY_SHORT_OR_UNDERSCORE_CSS_VARS = new Set([
  '--_ab', '--_al', '--_aw', '--_aw2', '--_ax', '--_bg2', '--_bs', '--_cb', '--_cg', '--_cm',
  '--_cp', '--_cs', '--_cv', '--_cw', '--_cx', '--_d0', '--_d1', '--_d2', '--_d3', '--_d4',
  '--_d5', '--_d6', '--_d7', '--_d8', '--_d9', '--_db', '--_di', '--_dl', '--_dw2', '--_fa',
  '--_ffs', '--_fh', '--_fh2', '--_fl', '--_fr', '--_fs', '--_fs2', '--_fvl', '--_fw', '--_g0',
  '--_g1', '--_g2', '--_g3', '--_g4', '--_g5', '--_gs', '--_h1', '--_h2', '--_he', '--_k0',
  '--_k1', '--_k2', '--_kb', '--_kc', '--_kd', '--_kh', '--_ks', '--_ks2', '--_kw', '--_lm',
  '--_m', '--_ma', '--_na', '--_nd', '--_ng', '--_pd', '--_ps', '--_q0', '--_q5', '--_rb',
  '--_ro', '--_rr', '--_rs', '--_s1', '--_s2', '--_s3', '--_s8', '--_s9', '--_sa', '--_sb',
  '--_sb2', '--_sc', '--_sg', '--_sh', '--_sh2', '--_si', '--_sp', '--_sr', '--_ss', '--_st',
  '--_sv', '--_sy', '--_t1', '--_t2', '--_t3', '--_t4', '--_ta', '--_tb', '--_tc', '--_td',
  '--_tf', '--_tg', '--_ts', '--_tw', '--_wh', '--_x0', '--_x1', '--_x2', '--_x3', '--_x4',
  '--card', '--link',
]);

// Runtime innerHTML / outerHTML / insertAdjacentHTML write ratchet: permanently locked to 0 (Trusted Types safe).
const LEGACY_NON_EMPTY_HTML_WRITES = Object.freeze({});
const LEGACY_EMPTY_HTML_CLEARS = Object.freeze({});

const ROOT_NODE_SCRIPTS = new Set(['cdp.js', 'inject.js', 'remove.js']);

function getSrcInternalLayer(rel) {
  if (/^src\/(?:config|utils)\//.test(rel)) return 0;
  if (/^src\/(?:cdp|compat|compiler|channels|security)\//.test(rel)) return 1;
  if (/^src\/(?:platform|dlc)\//.test(rel)) return 2;
  if (/^src\/daemon\//.test(rel)) return 3;
  return -1;
}

function isBrowserOnlyModule(rel) {
  if (!rel.includes('/') && rel.endsWith('.js') && !ROOT_NODE_SCRIPTS.has(rel)) return true;
  if (rel.startsWith('src/runtime/') && rel.endsWith('.js')) return true;
  if (rel.startsWith('vendor/') && rel.endsWith('.js') && !rel.includes('/sidecars/')) return true;
  return false;
}

const ALL_FILES = listRepoFiles();

test('Law 1: Zero external runtime node_modules dependencies, 0 static/Worker cycles, and strict L0->L4 DAG layering', () => {
  // 1) Zero runtime dependencies in package.json (dev-only build/lint tooling is permitted in devDependencies
  //    strictly outside end-user synced/shipped plugin payloads)
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.equal(Object.keys(pkg.dependencies || {}).length, 0, 'package.json must declare 0 runtime dependencies');
  const declaredDevDeps = new Set(Object.keys(pkg.devDependencies || {}));
  const cdp = require(path.join(ROOT, 'cdp.js'));
  const shippedRootFiles = new Set(Array.isArray(cdp.SYNC_ROOT_FILES) ? cdp.SYNC_ROOT_FILES : []);
  const shippedSubdirs = new Set(Array.isArray(cdp.SYNC_SUBDIRS) ? cdp.SYNC_SUBDIRS : []);
  for (const devOnlyFile of ['biome.json', 'package-lock.json', 'node_modules']) {
    assert.equal(shippedRootFiles.has(devOnlyFile), false, `Dev-only artifact "${devOnlyFile}" must never be synced to end-user plugin`);
    assert.equal(shippedSubdirs.has(devOnlyFile), false, `Dev-only directory "${devOnlyFile}" must never be synced to end-user plugin`);
  }
  const DEV_ONLY_BUILD_IMPORTS = Object.freeze({
    'scripts/build-channels.mjs': new Set(['esbuild']),
  });

  // 2) Build full static dependency graph (import / export-from / require / dynamic import / new Worker(new URL(...)))
  const codeFiles = ALL_FILES.filter((f) => /\.(?:mjs|cjs|js)$/.test(f) && !f.startsWith('test/'));
  const importRe =
    /(?:import\s+(?:[\s\S]*?\s+from\s+)?|export\s+(?:[\s\S]*?\s+from\s+)?|import\s*\(|require\s*\()\s*['"]([^'"]+)['"]/g;
  const workerRe = /new\s+Worker\s*\(\s*new\s+URL\s*\(\s*['"]([^'"]+)['"]\s*,\s*import\.meta\.url\s*\)/g;

  const graph = new Map();
  const externalDeps = [];
  const layerViolations = [];
  const extViolations = [];

  for (const f of codeFiles) {
    // Enforce uniform src/ extension conventions (0 mixed extensions per subdir) & Node 22.0-22.11 CJS safety
    if (f.startsWith('src/')) {
      if (/^src\/(?:daemon|security|dlc)\//.test(f)) {
        if (!f.endsWith('.mjs')) {
          extViolations.push(`${f}: src/{daemon,security,dlc}/ modules must use .mjs (0 mixed extensions)`);
        }
      } else if (/^src\/(?:utils|config|cdp|compat|compiler|channels|platform)\//.test(f)) {
        if (!f.endsWith('.cjs')) {
          extViolations.push(`${f}: src/{utils,config,cdp,compat,compiler,channels,platform}/ modules must use .cjs`);
        }
      }
    }

    const clean = stripJsComments(fs.readFileSync(path.join(ROOT, f), 'utf8'));
    const deps = new Set();
    const browserOnly = isBrowserOnlyModule(f);
    const fSrcLayer = getSrcInternalLayer(f);

    for (const m of clean.matchAll(importRe)) {
      const spec = m[1];
      if (spec.startsWith('.')) {
        const target = resolveLocalSpecifier(f, spec);
        if (target) {
          deps.add(target);
          if (browserOnly && target.startsWith('sidecars/')) {
            layerViolations.push(`${f} (browser) -> ${target} (sidecars/)`);
          }
          if (f.startsWith('sidecars/') && /^(?:scripts|workbench|installer)\//.test(target)) {
            layerViolations.push(`${f} (L3 sidecar) -> ${target} (L4)`);
          }
          if (f.startsWith('tools/') && target.startsWith('workbench/')) {
            layerViolations.push(`${f} (tools) -> ${target} (workbench)`);
          }
          const tSrcLayer = getSrcInternalLayer(target);
          if (fSrcLayer >= 0 && tSrcLayer >= 0 && fSrcLayer < tSrcLayer) {
            layerViolations.push(`${f} (src L${fSrcLayer}) -> ${target} (src L${tSrcLayer}) reverse layer import forbidden`);
          }
          if ((f.endsWith('.cjs') || ROOT_NODE_SCRIPTS.has(f)) && m[0].trimStart().startsWith('require') && target.endsWith('.mjs')) {
            extViolations.push(`${f} synchronously require()s ESM module ${target} (breaks Node 22.0-22.11 ERR_REQUIRE_ESM)`);
          }
        }
      } else if (isNodeBuiltin(spec)) {
        if (browserOnly) {
          layerViolations.push(`${f} (browser) imports Node builtin "${spec}"`);
        }
      } else if (spec.startsWith('/') && f.startsWith('workbench/')) {
        // Browser HTTP ESM route served by workbench/server.cjs (e.g. /shared/sidebar-state-machine.mjs)
      } else if (!spec.includes('${') && !spec.startsWith('http://') && !spec.startsWith('https://')) {
        // Guard against real third-party npm imports (allowlisted build-time scripts may dynamically import declared devDependencies)
        const barePkg = spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0];
        const allowedDevSet = DEV_ONLY_BUILD_IMPORTS[f];
        if (allowedDevSet && allowedDevSet.has(barePkg) && declaredDevDeps.has(barePkg)) {
          // Permitted build-time-only optional devDependency (never bundled into shipped runtime payloads)
        } else if (!isNodeBuiltin(barePkg) && !spec.startsWith('file:')) {
          externalDeps.push(`${f} -> "${spec}"`);
        }
      }
    }

    for (const m of clean.matchAll(workerRe)) {
      const target = resolveLocalSpecifier(f, m[1]);
      if (target) deps.add(target);
    }

    graph.set(f, [...deps]);
  }

  assert.deepEqual(externalDeps, [], `Forbidden external runtime package imports detected:\n${externalDeps.join('\n')}`);
  assert.deepEqual(layerViolations, [], `L0->L4 / src internal layering violations detected:\n${layerViolations.join('\n')}`);
  assert.deepEqual(extViolations, [], `src/ extension uniformity & Node 22.0 CJS compatibility violations:\n${extViolations.join('\n')}`);

  // 3) Cycle detection via DFS (including Worker edges)
  const visited = new Set();
  const onStack = new Set();
  const stack = [];
  const cycles = [];

  function dfs(node) {
    visited.add(node);
    onStack.add(node);
    stack.push(node);
    for (const next of graph.get(node) || []) {
      if (!visited.has(next)) {
        dfs(next);
      } else if (onStack.has(next)) {
        cycles.push([...stack.slice(stack.indexOf(next)), next].join(' -> '));
      }
    }
    stack.pop();
    onStack.delete(node);
  }

  for (const node of graph.keys()) {
    if (!visited.has(node)) dfs(node);
  }
  assert.deepEqual(cycles, [], `Static/Worker circular dependencies detected:\n${cycles.join('\n')}`);
});

test('Law 2: Module structural cohesion, readability-first anti-obfuscation & monolith line ratchet (<= 800 L / 128 KiB anti-blob; curLines-based legacy ceiling)', () => {
  const violations = [];
  for (const ghost of Object.keys(LEGACY_SIZE_RATCHET)) {
    if (!fs.existsSync(path.join(ROOT, ghost))) {
      violations.push(`${ghost}: ghost entry in LEGACY_SIZE_RATCHET no longer exists on disk (remove stale exemption)`);
    }
  }
  for (const f of ALL_FILES) {
    if (!/\.(?:mjs|cjs|js|css|cs|swift)$/.test(f) || f.startsWith('test/')) continue;
    const buf = fs.readFileSync(path.join(ROOT, f));
    const text = buf.toString('utf8');
    const fileLines = text.split(/\r?\n/);
    const lines = fileLines.length;
    const bytes = buf.length;
    const baseline = LEGACY_SIZE_RATCHET[f];

    if (baseline) {
      if (lines > baseline.maxLines) {
        violations.push(`${f}: grew from ${baseline.maxLines} -> ${lines} lines (legacy monolith must not grow)`);
      }
      const isCssAsset = baseline.category === 'css-asset' || f.endsWith('.css');
      const legacyBlobCeiling = isCssAsset
        ? Math.max(baseline.maxBytes + VERSION_LEN_SLACK_BYTES, lines * LEGACY_READABILITY_BYTES_PER_LINE, NEW_FILE_MAX_BYTES)
        : Math.max(lines * LEGACY_READABILITY_BYTES_PER_LINE, NEW_FILE_MAX_BYTES);
      if (bytes > legacyBlobCeiling) {
        violations.push(`${f}: ${bytes} B exceeds curLines-based anti-blob ceiling ${legacyBlobCeiling} B (${lines} lines)`);
      }
    } else {
      if (lines > NEW_FILE_MAX_LINES || bytes > NEW_FILE_MAX_BYTES) {
        violations.push(
          `${f}: ${lines} lines / ${bytes} B exceeds module cap (${NEW_FILE_MAX_LINES} lines / ${NEW_FILE_MAX_BYTES} B anti-blob)`
        );
      }
    }

    // ADR-015 anti-hand-obfuscation ratchet for non-asset handwritten JS business source:
    // Block >500-char semicolon-dense lines (>=4 ';') in new/un-grandfathered files; rely on build-time esbuild.
    if (/\.(?:mjs|cjs|js)$/.test(f) && !f.startsWith('workbench/') && !STATIC_ASSET_OR_GENERATED_RE.test(f)) {
      let denseCount = 0;
      let firstDenseLine = 0;
      for (let idx = 0; idx < fileLines.length; idx += 1) {
        const line = fileLines[idx];
        if (
          line.length > ANTI_OBFUSCATION_LINE_LEN &&
          (line.match(/;/g) || []).length >= ANTI_OBFUSCATION_MIN_SEMICOLONS &&
          !isEmbeddedStringOrCssLine(line)
        ) {
          denseCount += 1;
          if (!firstDenseLine) firstDenseLine = idx + 1;
        }
      }
      const allowedDense = LEGACY_DENSE_LINE_RATCHET[f] || 0;
      if (denseCount > allowedDense) {
        violations.push(
          `${f}: ${denseCount} hand-compressed line(s) (>${ANTI_OBFUSCATION_LINE_LEN} chars & >=${ANTI_OBFUSCATION_MIN_SEMICOLONS} ';', first at L${firstDenseLine}; allowed <= ${allowedDense}) — write readable multi-line source and let build-time esbuild minify`
        );
      }
    }
  }
  assert.deepEqual(violations, [], `File size / readability ratchet violations:\n${violations.join('\n')}`);
});

test('Law 6a: style.css, src/theme/*.css, and vendor/**/*.css anti-rot gate (0 :has(, 100% ASCII, balanced delimiters, non-growing --_* / short CSS vars)', () => {
  const cssPath = path.join(ROOT, 'style.css');
  const cssText = fs.readFileSync(cssPath, 'utf8');
  assertCssHygiene(cssText, 'style.css');
  for (const rel of ALL_FILES) {
    if (!rel.endsWith('.css')) continue;
    if (rel.startsWith('src/theme/') || rel.startsWith('vendor/')) {
      assertCssHygiene(fs.readFileSync(path.join(ROOT, rel), 'utf8'), rel);
    }
  }
  const declaredVars = new Set([...cssText.matchAll(/(--[A-Za-z0-9_-]+)\s*:/g)].map((m) => m[1]));
  const badNewVars = [];
  for (const v of declaredVars) {
    const isUnderscore = v.startsWith('--_');
    const isTooShort = v.length - 2 <= 4;
    if ((isUnderscore || isTooShort) && !LEGACY_SHORT_OR_UNDERSCORE_CSS_VARS.has(v)) {
      badNewVars.push(v);
    }
  }
  assert.deepEqual(
    badNewVars,
    [],
    `Forbidden new --_* or <=4-char CSS custom properties in style.css (use --ag-prism-*): ${badNewVars.join(', ')}`
  );
});

test('Law 6b: Runtime innerHTML / outerHTML / insertAdjacentHTML write ratchet permanently locked to 0', () => {
  const violations = [];
  let coreNonEmptyTotal = 0;

  for (const f of ALL_FILES) {
    if (!/\.(?:mjs|cjs|js)$/.test(f)) continue;
    if (f.startsWith('test/') || f.startsWith('workbench/')) continue;
    const clean = stripJsComments(fs.readFileSync(path.join(ROOT, f), 'utf8'));
    let nonEmptyCount = 0;
    let emptyCount = 0;

    for (const line of clean.split(/\r?\n/)) {
      if (/\.\s*(?:innerHTML|outerHTML)\s*=\s*(?:''|"")\s*[;,]?/.test(line)) {
        emptyCount += 1;
      } else if (/\.\s*(?:innerHTML|outerHTML)\s*[+]?=(?!=)|\.\s*insertAdjacentHTML\s*\(/.test(line)) {
        nonEmptyCount += 1;
      }
    }

    const allowedNonEmpty = LEGACY_NON_EMPTY_HTML_WRITES[f] || 0;
    if (nonEmptyCount > allowedNonEmpty) {
      violations.push(`${f}: ${nonEmptyCount} non-empty innerHTML/outerHTML/insertAdjacentHTML write(s) (allowed <= ${allowedNonEmpty})`);
    }
    coreNonEmptyTotal += nonEmptyCount;

    const allowedEmpty = LEGACY_EMPTY_HTML_CLEARS[f] || 0;
    if (emptyCount > allowedEmpty) {
      violations.push(`${f}: ${emptyCount} empty innerHTML clear(s) (allowed <= ${allowedEmpty}; prefer replaceChildren())`);
    }
  }

  assert.equal(coreNonEmptyTotal, 0, `Runtime non-empty innerHTML writes must be 0 (got ${coreNonEmptyTotal})`);
  assert.deepEqual(violations, [], `Runtime HTML-sink ratchet violations:\n${violations.join('\n')}`);
});

test('Law 11: Zero prototype Mixin God Object (0 Object.assign(*.prototype, ...) across src/)', () => {
  const srcFiles = ALL_FILES.filter((f) => /^src\/.+\.(?:mjs|cjs|js)$/.test(f));
  const protoMixinRe = /\bObject\.assign\s*\(\s*[^,)]+\.prototype\b/g;
  const violations = [];
  for (const f of srcFiles) {
    const clean = stripJsComments(fs.readFileSync(path.join(ROOT, f), 'utf8'));
    if (protoMixinRe.test(clean)) {
      violations.push(`${f}: forbidden Object.assign(*.prototype, ...) prototype mixin detected`);
    }
    protoMixinRe.lastIndex = 0;
  }
  assert.deepEqual(violations, [], `Prototype Mixin God Object violations:\n${violations.join('\n')}`);
});

test('Law 12: Unique Channel SSOT (0 parallel channel tables; cache/stats/health-probe derived from CHANNEL_REGISTRY)', async () => {
  // 1) Deleted redundant parallel channel table files must never return
  for (const forbidden of [
    'src/daemon/runtime-channel-specs.mjs',
    'src/channels/inject-runtime-channels.cjs',
  ]) {
    assert.equal(
      fs.existsSync(path.join(ROOT, forbidden)),
      false,
      `Forbidden redundant parallel channel table resurrected: ${forbidden}`
    );
  }

  // 2) Forbid re-introducing parallel hardcoded channel tables in daemon / inject / packaging scripts
  const guardedFiles = [
    ...ALL_FILES.filter((f) => /^src\/daemon\/.+\.mjs$/.test(f)),
    'inject.js',
    'scripts/build-common.mjs',
  ];
  const forbiddenPatterns = [
    { label: 'RUNTIME_CHANNEL_SPECS', re: /\bRUNTIME_CHANNEL_SPECS\b/ },
    { label: 'INJECT_RUNTIME_CHANNELS', re: /\bINJECT_RUNTIME_CHANNELS\b/ },
    { label: 'hardcoded OFFLOADED_RUNTIME_TOP_FILES array', re: /\bOFFLOADED_RUNTIME_TOP_FILES\s*=\s*(?:Object\.freeze\s*\(\s*)?\[/ },
    { label: 'hardcoded STATIC_RUNTIME_CHANNEL_IDS array', re: /\bSTATIC_RUNTIME_CHANNEL_IDS\s*=\s*(?:Object\.freeze\s*\(\s*)?\[/ },
  ];
  const symbolViolations = [];
  for (const f of guardedFiles) {
    const clean = stripJsComments(fs.readFileSync(path.join(ROOT, f), 'utf8'));
    for (const { label, re } of forbiddenPatterns) {
      if (re.test(clean)) {
        symbolViolations.push(`${f}: forbidden parallel channel table pattern "${label}"`);
      }
    }
  }
  assert.deepEqual(symbolViolations, [], `Parallel channel table regressions:\n${symbolViolations.join('\n')}`);

  // 3) CHANNEL_CACHE_NAMES, channelHitsByName, and PAGE_HEALTH_PROBE_EXPRESSION strictly derive from CHANNEL_REGISTRY
  const cdp = require(path.join(ROOT, 'cdp.js'));
  const cacheValidate = require(path.join(ROOT, 'src', 'compiler', 'cache-validate.cjs'));
  const { PAGE_HEALTH_PROBE_EXPRESSION } = await import('../../src/daemon/session-heal-channels.mjs');

  const registryCacheKeys = cdp.CHANNEL_REGISTRY.map((ch) => ch.cacheKey);
  assert.deepEqual(
    [...cacheValidate.CHANNEL_CACHE_NAMES],
    registryCacheKeys,
    'src/compiler/cache-validate.cjs CHANNEL_CACHE_NAMES must stay 100% synced with CHANNEL_REGISTRY'
  );
  assert.deepEqual(
    Object.keys(cdp.getBundleCacheStats().channelHitsByName),
    registryCacheKeys,
    'bundle-cache channelHitsByName keys must stay 100% synced with CHANNEL_REGISTRY'
  );
  for (const ch of cdp.CHANNEL_REGISTRY) {
    if (ch.probeKey) {
      assert.ok(
        PAGE_HEALTH_PROBE_EXPRESSION.includes(`${ch.probeKey}:`),
        `PAGE_HEALTH_PROBE_EXPRESSION missing probeKey "${ch.probeKey}" for channel "${ch.id}"`
      );
    }
    if (ch.probeHashKey) {
      assert.ok(
        PAGE_HEALTH_PROBE_EXPRESSION.includes(`${ch.probeHashKey}:`),
        `PAGE_HEALTH_PROBE_EXPRESSION missing probeHashKey "${ch.probeHashKey}" for channel "${ch.id}"`
      );
    }
  }
});

test('Law 13: config.example.json 100% aligned with CONFIG_SCHEMA (all non-optional keys, defaults & validators)', () => {
  const cdp = require(path.join(ROOT, 'cdp.js'));
  const exampleCfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'config.example.json'), 'utf8'));
  const exampleKeys = Object.keys(exampleCfg).sort();
  const defaultKeys = Object.keys(cdp.DEFAULT_CONFIG).sort();
  const requiredSchemaKeys = Object.entries(cdp.CONFIG_SCHEMA)
    .filter(([, def]) => !def.optional)
    .map(([k]) => k)
    .sort();
  const validatorSchemaKeys = Object.entries(cdp.CONFIG_SCHEMA)
    .filter(([, def]) => !def.optional && def.inValidators !== false)
    .map(([k]) => k)
    .sort();

  assert.deepEqual(
    exampleKeys,
    requiredSchemaKeys,
    'config.example.json keys must match CONFIG_SCHEMA non-optional keys 100%'
  );
  assert.deepEqual(
    exampleKeys,
    defaultKeys,
    'config.example.json keys must match DEFAULT_CONFIG keys 100%'
  );
  assert.deepEqual(
    Object.keys(cdp.VALIDATORS).sort(),
    validatorSchemaKeys,
    'VALIDATORS keys must match CONFIG_SCHEMA entries where inValidators !== false'
  );
  for (const key of requiredSchemaKeys) {
    assert.deepEqual(
      exampleCfg[key],
      cdp.CONFIG_SCHEMA[key].default,
      `config.example.json.${key} must match CONFIG_SCHEMA.${key}.default`
    );
  }
});
