// Zero-overhead single-IIFE assembler for ripple-core.js and src/runtime/ripple-core/*.js.
// Keeps source files modular, readable, and Biome-clean while compiling Ch1 into one lexical IIFE
// with 0 cross-module overhead and preserved 300Hz V8 monomorphic .prop IC.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const DEFAULT_ROOT = path.resolve(__dirname, '..', '..');

const RIPPLE_CORE_PARTS = Object.freeze([
  'src/runtime/ripple-core/constants-and-noise.js',
  'src/runtime/ripple-core/wave-field.js',
  'src/runtime/ripple-core/field-shaders-and-gl-utils.js',
  'src/runtime/ripple-core/field-renderers.js',
  'src/runtime/ripple-core/glyph-field.js',
  'src/runtime/ripple-core/horizon-config-and-shader.js',
  'src/runtime/ripple-core/horizon-renderers.js',
  'src/runtime/ripple-core/horizon-mount-and-exports.js',
]);

const INJECT_MARKER = '/* @ripple-core:inject */';

function assembleRippleCoreSource(rootDir = DEFAULT_ROOT, facadeSource = null) {
  const base =
    facadeSource !== null ? String(facadeSource) : fs.readFileSync(path.join(rootDir, 'ripple-core.js'), 'utf8');
  if (!base.includes(INJECT_MARKER)) return base;
  const partsCode = RIPPLE_CORE_PARTS.map((rel) =>
    fs.readFileSync(path.join(rootDir, ...rel.split('/')), 'utf8').trimEnd()
  ).join('\n\n');
  const resolvedCjs = base.replace(
    /module\.exports\s*=\s*require\(['"]\.\/src\/utils\/ripple-core-assembler\.cjs['"]\)\.compileRippleCoreApi\(\);/,
    'module.exports = factory();'
  );
  return resolvedCjs.replace(INJECT_MARKER, () => partsCode);
}

let cachedSig = '';
let cachedApi = null;

function compileRippleCoreApi(rootDir = DEFAULT_ROOT) {
  const resolvedRoot = path.resolve(rootDir);
  const allFiles = ['ripple-core.js', ...RIPPLE_CORE_PARTS];
  const sig = `${resolvedRoot}|${allFiles
    .map((rel) => {
      const st = fs.statSync(path.join(resolvedRoot, ...rel.split('/')));
      return `${st.mtimeMs}:${st.size}`;
    })
    .join('|')}`;
  if (cachedApi && cachedSig === sig) return cachedApi;
  const assembled = assembleRippleCoreSource(resolvedRoot);
  const mod = { exports: {} };
  const loader = vm.runInThisContext(`(function (module) {\n${assembled}\n})`, { filename: 'ripple-core.js' });
  loader(mod);
  cachedSig = sig;
  cachedApi = mod.exports;
  return cachedApi;
}

module.exports = {
  RIPPLE_CORE_PARTS,
  INJECT_MARKER,
  assembleRippleCoreSource,
  compileRippleCoreApi,
};
