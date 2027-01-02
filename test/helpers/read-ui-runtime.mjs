import { createRequire } from 'node:module';
import path from 'node:path';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
const DEFAULT_ROOT = path.resolve(import.meta.dirname, '..', '..');
const { UI_CORE_PARTS, assembleUiRuntimeSource } = require(
  path.join(DEFAULT_ROOT, 'src', 'utils', 'ui-runtime-assembler.cjs')
);

export const UI_CORE_FILES = UI_CORE_PARTS;
export const UI_RUNTIME_BUNDLE_FILES = Object.freeze([...UI_CORE_PARTS, 'ui-runtime.js']);

/**
 * Read the assembled zero-overhead single-IIFE ui-runtime.js source (ui-core/* + ui-runtime.js).
 * Drop-in replacement for fs.readFileSync('ui-runtime.js', 'utf8') in both static and VM tests.
 */
export function readUiRuntimeSource(root = DEFAULT_ROOT) {
  return assembleUiRuntimeSource(root);
}

/**
 * Execute the assembled ui-runtime.js inside a VM sandbox or pre-created vm.Context.
 */
export function runUiRuntimeInVm(sandbox, opts = {}) {
  const { root = DEFAULT_ROOT, inContext = false } = opts;
  const code = assembleUiRuntimeSource(root);
  if (inContext) vm.runInContext(code, sandbox, { filename: 'ui-runtime.js' });
  else vm.runInNewContext(code, sandbox, { filename: 'ui-runtime.js' });
  return sandbox;
}
