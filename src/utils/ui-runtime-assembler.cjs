// Zero-overhead single-IIFE assembler for ui-runtime.js and src/runtime/ui-core/*.js.
// Keeps source files modular, readable, and Biome-clean while compiling Ch1 into one lexical IIFE
// with 0 cross-module object/destructuring overhead and preserved 300Hz V8 monomorphic .prop IC.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const DEFAULT_ROOT = path.resolve(__dirname, '..', '..');

const UI_CORE_PARTS = Object.freeze([
  'src/runtime/ui-core/dom-helpers.js',
  'src/runtime/ui-core/selectors.js',
  'src/runtime/ui-core/fiber-extract.js',
  'src/runtime/ui-core/config-store.js',
  'src/runtime/ui-core/controllers.js',
  'src/runtime/ui-core/theme-root.js',
  'src/runtime/ui-core/mascot-clearance.js',
  'src/runtime/ui-core/composer-sync.js',
  'src/runtime/ui-core/host-dom-patches.js',
  'src/runtime/ui-core/host-shell-bridges.js',
  'src/runtime/ui-core/dirty-classifier.js',
  'src/runtime/ui-core/sync-orchestrator.js',
  'src/runtime/ui-core/input-events.js',
  'src/runtime/ui-core/teardown.js',
]);

const INJECT_MARKER = '/* @ui-core:inject */';
const EXPORT_MARKER_RE = /\n?\/\* @ui-core:exports \*\/[\s\S]*$/m;

function stripUiCoreExportHint(src) {
  return String(src || '').replace(EXPORT_MARKER_RE, '');
}

function assembleUiRuntimeSource(rootDir = DEFAULT_ROOT, facadeSource = null) {
  const base =
    facadeSource !== null ? String(facadeSource) : fs.readFileSync(path.join(rootDir, 'ui-runtime.js'), 'utf8');
  if (!base.includes(INJECT_MARKER)) return base;
  const partsCode = UI_CORE_PARTS.map((rel) =>
    stripUiCoreExportHint(fs.readFileSync(path.join(rootDir, rel), 'utf8')).trimEnd()
  ).join('\n\n');
  const resolvedCjs = base.replace(
    /module\.exports\s*=\s*require\(['"]\.\/src\/utils\/ui-runtime-assembler\.cjs['"]\)\.compileUiRuntimeFactory\(\);/,
    'module.exports = factory;'
  );
  return resolvedCjs.replace(INJECT_MARKER, () => partsCode);
}

let cachedSig = '';
let cachedFactory = null;

function compileUiRuntimeFactory(rootDir = DEFAULT_ROOT) {
  const resolvedRoot = path.resolve(rootDir);
  const allFiles = ['ui-runtime.js', ...UI_CORE_PARTS];
  const sig = `${resolvedRoot}|${allFiles
    .map((rel) => {
      const st = fs.statSync(path.join(resolvedRoot, rel));
      return `${st.mtimeMs}:${st.size}`;
    })
    .join('|')}`;
  if (cachedFactory && cachedSig === sig) return cachedFactory;
  const assembled = assembleUiRuntimeSource(resolvedRoot);
  const mod = { exports: {} };
  const loader = vm.runInThisContext(`(function (module) {\n${assembled}\n})`, { filename: 'ui-runtime.js' });
  loader(mod);
  cachedSig = sig;
  cachedFactory = mod.exports;
  return cachedFactory;
}

module.exports = {
  UI_CORE_PARTS,
  INJECT_MARKER,
  assembleUiRuntimeSource,
  compileUiRuntimeFactory,
};
